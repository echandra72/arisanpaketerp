-- ============================================================================
-- MIGRATION 012: Sistem Role & Permission (Level Tenant & Kolektor) +
--                Manajemen User & Matriks CRUD Halaman Semua Menu
-- ============================================================================
-- Tujuan:
--   1. Tabel `public.app_roles` untuk mendefinisikan role berbasis level:
--      - `tenant`    (base_role: 'owner' | 'admin') -> akses semua kolektor & konsumen di bawah tenant tsb
--      - `collector` (base_role: 'collector')       -> akses hanya konsumen & setoran binaan sendiri (0% HPP)
--      Setiap role menyimpan matriks CRUD (`view`, `create`, `update`, `delete`) per menu di kolom `permissions` (JSONB).
--   2. Kolom tambahan pada `public.profiles` & `public.profile_invitations`:
--      - `email` (display cache tersinkron dari auth.users)
--      - `custom_role_id` (FK ke public.app_roles)
--      - `menu_permissions` (JSONB override CRUD per halaman khusus user)
--   3. Memperkuat trigger anti-eskalasi `app.tg_protect_profile_escalation()`
--      agar user tidak bisa menaikkan custom_role_id atau menu_permissions sendiri.
--   4. RLS ketat `TO authenticated` + indeks FK + publikasi Supabase Realtime.
-- ============================================================================

-- 1. Tabel public.app_roles
CREATE TABLE IF NOT EXISTS public.app_roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  code        TEXT NOT NULL CHECK (char_length(trim(code)) BETWEEN 2 AND 48),
  name        TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 80),
  description TEXT NULL,
  level       TEXT NOT NULL CHECK (level IN ('tenant', 'collector')),
  base_role   public.user_role_enum NOT NULL,
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_system   BOOLEAN NOT NULL DEFAULT FALSE,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_by  UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_app_roles_level_base_role CHECK (
    (level = 'tenant' AND base_role IN ('owner'::public.user_role_enum, 'admin'::public.user_role_enum))
    OR
    (level = 'collector' AND base_role = 'collector'::public.user_role_enum)
  ),
  CONSTRAINT chk_app_roles_permissions_object CHECK (jsonb_typeof(permissions) = 'object')
);

COMMENT ON TABLE public.app_roles IS
  'Master Role & Permission berbasis level Tenant (akses semua kolektor & konsumen tenant) dan level Kolektor (hanya binaan sendiri).';

-- Unique code untuk role global (tenant_id IS NULL) dan role per tenant
CREATE UNIQUE INDEX IF NOT EXISTS uq_app_roles_global_code
  ON public.app_roles (upper(trim(code)))
  WHERE tenant_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_app_roles_tenant_code
  ON public.app_roles (tenant_id, upper(trim(code)))
  WHERE tenant_id IS NOT NULL;

-- Indeks FK & filter
CREATE INDEX IF NOT EXISTS idx_app_roles_tenant_id
  ON public.app_roles (tenant_id)
  WHERE tenant_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_app_roles_created_by
  ON public.app_roles (created_by)
  WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_app_roles_level_active
  ON public.app_roles (level, is_active);

-- 2. Tambah kolom ke public.profiles & public.profile_invitations
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email TEXT NULL,
  ADD COLUMN IF NOT EXISTS custom_role_id UUID NULL REFERENCES public.app_roles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS menu_permissions JSONB NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_profiles_menu_permissions_object'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT chk_profiles_menu_permissions_object
      CHECK (menu_permissions IS NULL OR jsonb_typeof(menu_permissions) = 'object');
  END IF;
END $$;

ALTER TABLE public.profile_invitations
  ADD COLUMN IF NOT EXISTS custom_role_id UUID NULL REFERENCES public.app_roles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS menu_permissions JSONB NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_profile_invitations_menu_permissions_object'
      AND conrelid = 'public.profile_invitations'::regclass
  ) THEN
    ALTER TABLE public.profile_invitations
      ADD CONSTRAINT chk_profile_invitations_menu_permissions_object
      CHECK (menu_permissions IS NULL OR jsonb_typeof(menu_permissions) = 'object');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_profiles_custom_role_id
  ON public.profiles (custom_role_id)
  WHERE custom_role_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profile_invitations_custom_role_id
  ON public.profile_invitations (custom_role_id)
  WHERE custom_role_id IS NOT NULL;

-- 3. Trigger normalisasi & proteksi tabel public.app_roles
CREATE OR REPLACE FUNCTION app.tg_app_roles_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_system THEN
      RAISE EXCEPTION 'Role bawaan sistem tidak dapat dihapus.';
    END IF;
    RETURN OLD;
  END IF;

  NEW.code := upper(regexp_replace(trim(NEW.code), '[^A-Za-z0-9_]+', '_', 'g'));
  NEW.name := trim(NEW.name);

  IF TG_OP = 'INSERT' THEN
    IF NEW.created_by IS NULL THEN
      NEW.created_by := auth.uid();
    END IF;
    IF NOT app.is_super_admin() AND NOT app.is_service_bypass() THEN
      NEW.is_system := FALSE;
      NEW.tenant_id := app.current_tenant_id();
      IF app.current_role() = 'admin' AND NEW.base_role = 'owner' THEN
        RAISE EXCEPTION 'Admin tidak diizinkan membuat role dengan base_role Owner.';
      END IF;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NOT app.is_super_admin() AND NOT app.is_service_bypass() THEN
      IF OLD.is_system OR NEW.is_system THEN
        RAISE EXCEPTION 'Hanya Super Admin yang dapat mengubah role bawaan sistem.';
      END IF;
      IF OLD.tenant_id IS DISTINCT FROM app.current_tenant_id()
         OR NEW.tenant_id IS DISTINCT FROM app.current_tenant_id() THEN
        RAISE EXCEPTION 'Tidak diizinkan mengubah role milik tenant lain.';
      END IF;
      IF app.current_role() = 'admin' AND (OLD.base_role = 'owner' OR NEW.base_role = 'owner') THEN
        RAISE EXCEPTION 'Admin tidak diizinkan mengubah role dengan base_role Owner.';
      END IF;
    END IF;
    IF OLD.is_system AND (NEW.level IS DISTINCT FROM OLD.level OR NEW.base_role IS DISTINCT FROM OLD.base_role) THEN
      RAISE EXCEPTION 'Level dan base_role dari role bawaan sistem tidak dapat diubah.';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_app_roles_before_write ON public.app_roles;
CREATE TRIGGER trg_app_roles_before_write
  BEFORE INSERT OR UPDATE OR DELETE ON public.app_roles
  FOR EACH ROW
  EXECUTE FUNCTION app.tg_app_roles_before_write();

-- 4. Perkuat trigger anti-eskalasi profil agar custom_role_id & menu_permissions juga terlindungi
CREATE OR REPLACE FUNCTION app.tg_protect_profile_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role   public.user_role_enum := app.current_role();
  v_caller_tenant UUID := app.current_tenant_id();
BEGIN
  IF app.is_service_bypass() OR v_caller_role = 'super_admin' THEN
    RETURN NEW;
  END IF;

  -- User tidak boleh mengubah role, tenant_id, collector_id, is_active, custom_role_id, atau menu_permissions sendiri
  IF NEW.id = auth.uid() THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.collector_id IS DISTINCT FROM OLD.collector_id
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.custom_role_id IS DISTINCT FROM OLD.custom_role_id
       OR NEW.menu_permissions IS DISTINCT FROM OLD.menu_permissions THEN
      RAISE EXCEPTION 'Tidak diizinkan mengubah role, tenant, collector_id, hak akses menu, atau status aktif akun sendiri';
    END IF;
    RETURN NEW;
  END IF;

  -- Owner/Admin hanya boleh mengelola user non-super_admin di tenant sendiri
  IF v_caller_role IN ('owner', 'admin') THEN
    IF OLD.tenant_id IS DISTINCT FROM v_caller_tenant OR NEW.tenant_id IS DISTINCT FROM v_caller_tenant THEN
      RAISE EXCEPTION 'Tidak diizinkan mengubah profil di luar tenant Anda';
    END IF;
    IF NEW.role = 'super_admin' OR OLD.role = 'super_admin' THEN
      RAISE EXCEPTION 'Owner/Admin tidak diizinkan menetapkan atau mengubah role super_admin';
    END IF;
    IF v_caller_role = 'admin' AND (OLD.role = 'owner' OR NEW.role = 'owner') THEN
      RAISE EXCEPTION 'Admin tidak diizinkan mengubah atau mengangkat role owner';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Akses ditolak untuk mengubah profil';
END;
$$;

-- 5. Perbarui sinkronisasi undangan agar menyalin email, custom_role_id, dan menu_permissions
CREATE OR REPLACE FUNCTION app.tg_sync_auth_user_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_inv RECORD;
BEGIN
  IF NEW.email IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_inv
  FROM public.profile_invitations
  WHERE lower(trim(email)) = lower(trim(NEW.email))
    AND accepted_at IS NULL
  LIMIT 1;

  IF FOUND THEN
    INSERT INTO public.profiles (
      id, tenant_id, role, collector_id, full_name, phone, email,
      custom_role_id, menu_permissions, is_active
    )
    VALUES (
      NEW.id, v_inv.tenant_id, v_inv.role, v_inv.collector_id, v_inv.full_name, v_inv.phone,
      lower(trim(NEW.email)), v_inv.custom_role_id, v_inv.menu_permissions, TRUE
    )
    ON CONFLICT (id) DO NOTHING;

    UPDATE public.profile_invitations
    SET accepted_at = now(), updated_at = now()
    WHERE id = v_inv.id;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_sync_my_pending_invitations()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user RECORD;
  v_inv  RECORD;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT id, email INTO v_user FROM auth.users WHERE id = auth.uid();
  IF NOT FOUND OR v_user.email IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT * INTO v_inv
  FROM public.profile_invitations
  WHERE lower(trim(email)) = lower(trim(v_user.email))
    AND accepted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.profiles (
    id, tenant_id, role, collector_id, full_name, phone, email,
    custom_role_id, menu_permissions, is_active
  )
  VALUES (
    v_user.id, v_inv.tenant_id, v_inv.role, v_inv.collector_id, v_inv.full_name, v_inv.phone,
    lower(trim(v_user.email)), v_inv.custom_role_id, v_inv.menu_permissions, TRUE
  )
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.profile_invitations
  SET accepted_at = now(), updated_at = now()
  WHERE id = v_inv.id;

  RETURN TRUE;
END;
$$;

-- 6. Enable RLS & Grants pada public.app_roles
GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_roles TO authenticated;
ALTER TABLE public.app_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_app_roles_select ON public.app_roles;
CREATE POLICY p_app_roles_select
  ON public.app_roles
  FOR SELECT
  TO authenticated
  USING (
    app.is_super_admin()
    OR tenant_id IS NULL
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR id = (SELECT p.custom_role_id FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS p_app_roles_insert ON public.app_roles;
CREATE POLICY p_app_roles_insert
  ON public.app_roles
  FOR INSERT
  TO authenticated
  WITH CHECK (
    app.is_super_admin()
    OR (
      app.is_tenant_admin()
      AND tenant_id = app.current_tenant_id()
      AND is_system = FALSE
    )
  );

DROP POLICY IF EXISTS p_app_roles_update ON public.app_roles;
CREATE POLICY p_app_roles_update
  ON public.app_roles
  FOR UPDATE
  TO authenticated
  USING (
    app.is_super_admin()
    OR (
      app.is_tenant_admin()
      AND tenant_id = app.current_tenant_id()
      AND is_system = FALSE
    )
  )
  WITH CHECK (
    app.is_super_admin()
    OR (
      app.is_tenant_admin()
      AND tenant_id = app.current_tenant_id()
      AND is_system = FALSE
    )
  );

DROP POLICY IF EXISTS p_app_roles_delete ON public.app_roles;
CREATE POLICY p_app_roles_delete
  ON public.app_roles
  FOR DELETE
  TO authenticated
  USING (
    (app.is_super_admin() AND is_system = FALSE)
    OR (
      app.is_tenant_admin()
      AND tenant_id = app.current_tenant_id()
      AND is_system = FALSE
    )
  );

-- 7. Seed 4 Role Bawaan Sistem (Global Template — tenant_id IS NULL)
INSERT INTO public.app_roles (tenant_id, code, name, description, level, base_role, permissions, is_system, is_active)
VALUES
(
  NULL,
  'OWNER_TENANT',
  'Owner Tenant',
  'Pemilik usaha tenant — akses penuh CRUD semua kolektor, konsumen, HPP/margin, verifikasi, reward, dan manajemen user di dalam tenant.',
  'tenant',
  'owner',
  '{
    "dashboard": {"view": true, "create": true, "update": true, "delete": true},
    "master_barang": {"view": true, "create": true, "update": true, "delete": true},
    "paket": {"view": true, "create": true, "update": true, "delete": true},
    "kolektor": {"view": true, "create": true, "update": true, "delete": true},
    "konsumen": {"view": true, "create": true, "update": true, "delete": true},
    "cicilan": {"view": true, "create": true, "update": true, "delete": true},
    "verifikasi_setoran": {"view": true, "create": true, "update": true, "delete": true},
    "reward": {"view": true, "create": true, "update": true, "delete": true},
    "laporan": {"view": true, "create": true, "update": true, "delete": true},
    "pesan": {"view": true, "create": true, "update": true, "delete": true},
    "pengaturan": {"view": true, "create": true, "update": true, "delete": true},
    "user_role_roles": {"view": true, "create": true, "update": true, "delete": true},
    "user_role_users": {"view": true, "create": true, "update": true, "delete": true}
  }'::jsonb,
  TRUE,
  TRUE
),
(
  NULL,
  'ADMIN_TENANT',
  'Admin Operasional Tenant',
  'Admin operasional di bawah tenant — mengakses semua data kolektor & konsumen tenant, verifikasi setoran, dan operasional harian.',
  'tenant',
  'admin',
  '{
    "dashboard": {"view": true, "create": true, "update": true, "delete": false},
    "master_barang": {"view": true, "create": true, "update": true, "delete": false},
    "paket": {"view": true, "create": true, "update": true, "delete": false},
    "kolektor": {"view": true, "create": true, "update": true, "delete": false},
    "konsumen": {"view": true, "create": true, "update": true, "delete": false},
    "cicilan": {"view": true, "create": true, "update": true, "delete": false},
    "verifikasi_setoran": {"view": true, "create": true, "update": true, "delete": false},
    "reward": {"view": true, "create": true, "update": true, "delete": false},
    "laporan": {"view": true, "create": false, "update": false, "delete": false},
    "pesan": {"view": true, "create": true, "update": true, "delete": false},
    "pengaturan": {"view": true, "create": false, "update": true, "delete": false},
    "user_role_roles": {"view": true, "create": true, "update": true, "delete": false},
    "user_role_users": {"view": true, "create": true, "update": true, "delete": false}
  }'::jsonb,
  TRUE,
  TRUE
),
(
  NULL,
  'STAF_KASIR_TENANT',
  'Staf Kasir & Verifikator Tenant',
  'Staf keuangan tenant — melihat seluruh kolektor & konsumen tenant, fokus verifikasi setoran & pemantauan cicilan tanpa ubah paket/pengaturan.',
  'tenant',
  'admin',
  '{
    "dashboard": {"view": true, "create": false, "update": false, "delete": false},
    "master_barang": {"view": false, "create": false, "update": false, "delete": false},
    "paket": {"view": true, "create": false, "update": false, "delete": false},
    "kolektor": {"view": true, "create": false, "update": false, "delete": false},
    "konsumen": {"view": true, "create": false, "update": false, "delete": false},
    "cicilan": {"view": true, "create": true, "update": false, "delete": false},
    "verifikasi_setoran": {"view": true, "create": true, "update": true, "delete": false},
    "reward": {"view": true, "create": false, "update": false, "delete": false},
    "laporan": {"view": true, "create": false, "update": false, "delete": false},
    "pesan": {"view": true, "create": true, "update": false, "delete": false},
    "pengaturan": {"view": false, "create": false, "update": false, "delete": false},
    "user_role_roles": {"view": false, "create": false, "update": false, "delete": false},
    "user_role_users": {"view": false, "create": false, "update": false, "delete": false}
  }'::jsonb,
  TRUE,
  TRUE
),
(
  NULL,
  'KOLEKTOR_LAPANGAN',
  'Kolektor Lapangan',
  'Koordinator lapangan — mengakses Mobile PWA khusus konsumen, kontrak, setoran, dan reward binaan sendiri (tanpa akses HPP/margin).',
  'collector',
  'collector',
  '{
    "kolektor_beranda": {"view": true, "create": false, "update": false, "delete": false},
    "kolektor_konsumen": {"view": true, "create": true, "update": true, "delete": false},
    "kolektor_setoran": {"view": true, "create": true, "update": false, "delete": false},
    "kolektor_reward": {"view": true, "create": true, "update": false, "delete": false},
    "kolektor_profil": {"view": true, "create": false, "update": true, "delete": false}
  }'::jsonb,
  TRUE,
  TRUE
)
ON CONFLICT DO NOTHING;

-- 8. Backfill email & custom_role_id pada public.profiles yang sudah ada
UPDATE public.profiles p
SET email = lower(trim(u.email))
FROM auth.users u
WHERE u.id = p.id
  AND (p.email IS NULL OR p.email = '')
  AND u.email IS NOT NULL;

UPDATE public.profiles p
SET custom_role_id = r.id
FROM public.app_roles r
WHERE p.custom_role_id IS NULL
  AND r.tenant_id IS NULL
  AND (
    (p.role = 'owner' AND r.code = 'OWNER_TENANT')
    OR (p.role = 'admin' AND r.code = 'ADMIN_TENANT')
    OR (p.role = 'collector' AND r.code = 'KOLEKTOR_LAPANGAN')
  );

-- 9. Publikasikan public.app_roles dan public.profiles ke Supabase Realtime
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'app_roles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.app_roles;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'profiles'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
  END IF;
END $$;
