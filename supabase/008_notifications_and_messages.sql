-- ============================================================================
-- MIGRATION 008: Pusat Notifikasi & Pesan Realtime Multi-Tenant
-- ============================================================================
-- Mendukung komunikasi realtime 2 arah:
--   1. Super Admin -> Semua Tenant (Admin & Kolektor / Khusus Admin) atau Tenant/Kolektor tertentu
--   2. Owner/Admin Tenant -> Semua Kolektor di tenantnya, Kolektor tertentu, atau Super Admin
--   3. Kolektor -> Admin/Owner Tenantnya (saling kirim / balas pesan)
-- Keamanan:
--   - RLS aktif di semua tabel dengan policy eksplisit TO authenticated
--   - BEFORE INSERT trigger di schema private `app` memverifikasi identitas pengirim,
--     role, dan batas kepemilikan tenant/kolektor dari public.profiles (anti-spoofing)
--   - Terpublikasi ke `supabase_realtime` sehingga notifikasi & toast muncul instan
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.app_messages (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id           UUID NULL REFERENCES public.app_messages(id) ON DELETE SET NULL,
  sender_user_id      UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_name         TEXT NOT NULL DEFAULT '',
  sender_role         public.user_role_enum NOT NULL DEFAULT 'collector',
  sender_tenant_id    UUID NULL REFERENCES public.tenants(id) ON DELETE SET NULL,
  sender_collector_id UUID NULL REFERENCES public.collectors(id) ON DELETE SET NULL,
  target_scope        TEXT NOT NULL CHECK (
    target_scope IN (
      'all_tenants',
      'all_tenant_admins',
      'tenant_all',
      'tenant_admins',
      'tenant_collectors',
      'collector',
      'super_admin'
    )
  ),
  target_tenant_id    UUID NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  target_collector_id UUID NULL REFERENCES public.collectors(id) ON DELETE CASCADE,
  target_label        TEXT NOT NULL DEFAULT '',
  subject             TEXT NOT NULL CHECK (char_length(trim(subject)) BETWEEN 1 AND 160),
  body                TEXT NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 4000),
  priority            TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'important', 'urgent')),
  source_module       TEXT NOT NULL DEFAULT 'notification_panel',
  related_url         TEXT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.app_messages IS
  'Pesan & pengumuman realtime multi-tenant antar Super Admin, Admin Tenant, dan Kolektor.';

CREATE TABLE IF NOT EXISTS public.app_message_reads (
  message_id UUID NOT NULL REFERENCES public.app_messages(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  read_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id)
);

COMMENT ON TABLE public.app_message_reads IS
  'Status baca per pengguna untuk setiap pesan pada public.app_messages.';

-- ============================================================================
-- Indeks performa untuk query inbox, filter tenant/kolektor & RLS
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_app_messages_created_at
  ON public.app_messages (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_app_messages_sender_created
  ON public.app_messages (sender_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_app_messages_target_tenant_created
  ON public.app_messages (target_tenant_id, created_at DESC)
  WHERE target_tenant_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_app_messages_target_collector_created
  ON public.app_messages (target_collector_id, created_at DESC)
  WHERE target_collector_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_app_messages_parent_id
  ON public.app_messages (parent_id)
  WHERE parent_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_app_messages_sender_tenant_id
  ON public.app_messages (sender_tenant_id)
  WHERE sender_tenant_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_app_messages_sender_collector_id
  ON public.app_messages (sender_collector_id)
  WHERE sender_collector_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_app_message_reads_user_id
  ON public.app_message_reads (user_id, message_id);

-- ============================================================================
-- Trigger BEFORE INSERT: Anti-spoofing identitas pengirim & validasi scope tenant
-- ============================================================================
CREATE OR REPLACE FUNCTION app.tg_app_messages_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_uid           UUID;
  v_prof          RECORD;
  v_tenant_name   TEXT;
  v_col           RECORD;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan untuk mengirim pesan.';
  END IF;

  SELECT id, full_name, role, tenant_id, collector_id, is_active
  INTO v_prof
  FROM public.profiles
  WHERE id = v_uid;

  IF NOT FOUND OR NOT v_prof.is_active THEN
    RAISE EXCEPTION 'Profil pengguna tidak aktif atau tidak ditemukan.';
  END IF;

  -- Paksa metadata pengirim dari profil terverifikasi (anti-spoofing)
  NEW.sender_user_id      := v_uid;
  NEW.sender_name         := COALESCE(NULLIF(trim(v_prof.full_name), ''), 'Pengguna');
  NEW.sender_role         := v_prof.role;
  NEW.sender_tenant_id    := v_prof.tenant_id;
  NEW.sender_collector_id := v_prof.collector_id;
  NEW.subject             := trim(NEW.subject);
  NEW.body                := trim(NEW.body);
  NEW.source_module       := COALESCE(NULLIF(trim(NEW.source_module), ''), 'notification_panel');

  -- Validasi aturan scope berdasarkan role pengirim
  IF v_prof.role = 'super_admin' THEN
    IF NEW.target_scope IN ('all_tenants', 'all_tenant_admins') THEN
      NEW.target_tenant_id    := NULL;
      NEW.target_collector_id := NULL;
      NEW.target_label        := CASE
        WHEN NEW.target_scope = 'all_tenants' THEN 'Semua Tenant (Admin & Kolektor)'
        ELSE 'Semua Admin Tenant'
      END;

    ELSIF NEW.target_scope IN ('tenant_all', 'tenant_admins', 'tenant_collectors') THEN
      IF NEW.target_tenant_id IS NULL THEN
        RAISE EXCEPTION 'Tenant tujuan wajib dipilih.';
      END IF;
      SELECT name INTO v_tenant_name FROM public.tenants WHERE id = NEW.target_tenant_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Tenant tujuan tidak ditemukan.';
      END IF;
      NEW.target_collector_id := NULL;
      NEW.target_label        := CASE
        WHEN NEW.target_scope = 'tenant_all'        THEN v_tenant_name || ' (Admin & Kolektor)'
        WHEN NEW.target_scope = 'tenant_admins'     THEN 'Admin ' || v_tenant_name
        ELSE 'Semua Kolektor • ' || v_tenant_name
      END;

    ELSIF NEW.target_scope = 'collector' THEN
      IF NEW.target_collector_id IS NULL THEN
        RAISE EXCEPTION 'Kolektor tujuan wajib dipilih.';
      END IF;
      SELECT c.id, c.tenant_id, c.full_name, c.collector_code, t.name AS tenant_name
      INTO v_col
      FROM public.collectors c
      JOIN public.tenants t ON t.id = c.tenant_id
      WHERE c.id = NEW.target_collector_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Kolektor tujuan tidak ditemukan.';
      END IF;
      NEW.target_tenant_id := v_col.tenant_id;
      NEW.target_label     := v_col.full_name || ' (' || v_col.collector_code || ' • ' || v_col.tenant_name || ')';

    ELSE
      RAISE EXCEPTION 'Scope tujuan pesan tidak valid untuk Super Admin.';
    END IF;

  ELSIF v_prof.role IN ('owner', 'admin') THEN
    IF v_prof.tenant_id IS NULL THEN
      RAISE EXCEPTION 'Akun admin tidak terikat pada tenant.';
    END IF;
    SELECT name INTO v_tenant_name FROM public.tenants WHERE id = v_prof.tenant_id;
    NEW.target_tenant_id := v_prof.tenant_id;

    IF NEW.target_scope = 'tenant_collectors' THEN
      NEW.target_collector_id := NULL;
      NEW.target_label        := 'Semua Kolektor • ' || COALESCE(v_tenant_name, 'Tenant');

    ELSIF NEW.target_scope = 'collector' THEN
      IF NEW.target_collector_id IS NULL THEN
        RAISE EXCEPTION 'Kolektor tujuan wajib dipilih.';
      END IF;
      SELECT c.id, c.tenant_id, c.full_name, c.collector_code
      INTO v_col
      FROM public.collectors c
      WHERE c.id = NEW.target_collector_id
        AND c.tenant_id = v_prof.tenant_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Kolektor tujuan tidak berada di bawah tenant Anda.';
      END IF;
      NEW.target_label := v_col.full_name || ' (' || v_col.collector_code || ')';

    ELSIF NEW.target_scope = 'super_admin' THEN
      NEW.target_collector_id := NULL;
      NEW.target_label        := 'Super Admin (Pusat)';

    ELSIF NEW.target_scope = 'tenant_admins' THEN
      NEW.target_collector_id := NULL;
      NEW.target_label        := 'Tim Admin • ' || COALESCE(v_tenant_name, 'Tenant');

    ELSE
      RAISE EXCEPTION 'Admin Tenant hanya dapat mengirim pesan ke kolektor tenant sendiri atau Super Admin.';
    END IF;

  ELSIF v_prof.role = 'collector' THEN
    IF v_prof.tenant_id IS NULL OR v_prof.collector_id IS NULL THEN
      RAISE EXCEPTION 'Akun kolektor tidak terikat pada tenant atau profil kolektor.';
    END IF;
    IF NEW.target_scope <> 'tenant_admins' THEN
      RAISE EXCEPTION 'Kolektor hanya dapat mengirim pesan ke Admin Tenant.';
    END IF;
    SELECT name INTO v_tenant_name FROM public.tenants WHERE id = v_prof.tenant_id;
    NEW.target_tenant_id    := v_prof.tenant_id;
    NEW.target_collector_id := NULL;
    NEW.target_label        := 'Admin ' || COALESCE(v_tenant_name, 'Tenant');

  ELSE
    RAISE EXCEPTION 'Role pengguna tidak diizinkan mengirim pesan.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_app_messages_before_insert ON public.app_messages;
CREATE TRIGGER trg_app_messages_before_insert
  BEFORE INSERT ON public.app_messages
  FOR EACH ROW
  EXECUTE FUNCTION app.tg_app_messages_before_insert();

-- ============================================================================
-- Hak akses Data API & Row-Level Security (RLS)
-- ============================================================================
REVOKE ALL ON public.app_messages FROM PUBLIC, anon;
REVOKE ALL ON public.app_message_reads FROM PUBLIC, anon;

GRANT SELECT, INSERT ON public.app_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_message_reads TO authenticated;

ALTER TABLE public.app_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_message_reads ENABLE ROW LEVEL SECURITY;

-- Policy SELECT app_messages (sekaligus dipakai otomatis oleh Supabase Realtime!)
DROP POLICY IF EXISTS p_app_messages_select ON public.app_messages;
CREATE POLICY p_app_messages_select
  ON public.app_messages
  FOR SELECT
  TO authenticated
  USING (
    app.is_super_admin()
    OR sender_user_id = (SELECT auth.uid())
    OR (
      app.is_tenant_admin()
      AND (
        target_scope IN ('all_tenants', 'all_tenant_admins')
        OR (
          target_tenant_id = app.current_tenant_id()
          AND target_scope IN ('tenant_all', 'tenant_admins', 'tenant_collectors', 'collector', 'super_admin')
        )
      )
    )
    OR (
      app.is_collector()
      AND (
        target_scope = 'all_tenants'
        OR (
          target_tenant_id = app.current_tenant_id()
          AND (
            target_scope IN ('tenant_all', 'tenant_collectors')
            OR (target_scope = 'collector' AND target_collector_id = app.current_collector_id())
          )
        )
      )
    )
  );

-- Policy INSERT app_messages (trigger BEFORE INSERT sudah memvalidasi & mengunci kolom pengirim/tujuan)
DROP POLICY IF EXISTS p_app_messages_insert ON public.app_messages;
CREATE POLICY p_app_messages_insert
  ON public.app_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_user_id = (SELECT auth.uid())
    AND (
      app.is_super_admin()
      OR (
        app.is_tenant_admin()
        AND target_tenant_id = app.current_tenant_id()
        AND target_scope IN ('tenant_collectors', 'collector', 'super_admin', 'tenant_admins')
      )
      OR (
        app.is_collector()
        AND target_tenant_id = app.current_tenant_id()
        AND target_scope = 'tenant_admins'
      )
    )
  );

-- Policy app_message_reads (ketat per user)
DROP POLICY IF EXISTS p_app_message_reads_select ON public.app_message_reads;
CREATE POLICY p_app_message_reads_select
  ON public.app_message_reads
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS p_app_message_reads_insert ON public.app_message_reads;
CREATE POLICY p_app_message_reads_insert
  ON public.app_message_reads
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.app_messages m WHERE m.id = message_id
    )
  );

DROP POLICY IF EXISTS p_app_message_reads_update ON public.app_message_reads;
CREATE POLICY p_app_message_reads_update
  ON public.app_message_reads
  FOR UPDATE
  TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS p_app_message_reads_delete ON public.app_message_reads;
CREATE POLICY p_app_message_reads_delete
  ON public.app_message_reads
  FOR DELETE
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- ============================================================================
-- Publikasikan ke Supabase Realtime (idempoten)
-- ============================================================================
DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY['app_messages', 'app_message_reads'];
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
END
$$;
