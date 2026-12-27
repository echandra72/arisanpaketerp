-- ============================================================================
-- MIGRATION 014: Onboarding User Mandiri (Opsi 1 + Opsi 2)
--   Opsi 1: Admin/Owner/Super Admin langsung buat akun aktif + kata sandi
--           atau mengaktifkan undangan pending / reset sandi dari Manajemen User
--   Opsi 2: Aktivasi akun undangan mandiri oleh user via tautan WA bertoken
--           rahasia 128-bit (`invite_token`, sekali pakai, kedaluwarsa 14 hari)
-- ============================================================================

-- 1. Tambah invite_token & expires_at pada public.profile_invitations
ALTER TABLE public.profile_invitations
  ADD COLUMN IF NOT EXISTS invite_token UUID NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS expires_at   TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '14 days');

CREATE UNIQUE INDEX IF NOT EXISTS uq_profile_invitations_token
  ON public.profile_invitations (invite_token);

-- ============================================================================
-- Helper internal (schema private `app`): buat akun auth.users + auth.identities
-- secara konsisten sesuai struktur GoTrue Supabase.
-- ============================================================================
CREATE OR REPLACE FUNCTION app.create_confirmed_auth_user(
  p_email     TEXT,
  p_password  TEXT,
  p_full_name TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, app, pg_temp
AS $$
DECLARE
  v_email TEXT := lower(trim(COALESCE(p_email, '')));
  v_uid   UUID := gen_random_uuid();
BEGIN
  IF v_email = '' OR position('@' IN v_email) < 2 THEN
    RAISE EXCEPTION 'Format alamat email tidak valid.';
  END IF;

  IF p_password IS NULL OR char_length(p_password) < 8 THEN
    RAISE EXCEPTION 'Kata sandi minimal 8 karakter.';
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_email) THEN
    RAISE EXCEPTION 'Email % sudah terdaftar di sistem autentikasi. Gunakan menu Ubah User atau Reset Sandi.', v_email;
  END IF;

  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, reauthentication_token, phone_change, phone_change_token,
    raw_app_meta_data, raw_user_meta_data, is_sso_user
  ) VALUES (
    v_uid,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    v_email,
    extensions.crypt(p_password, extensions.gen_salt('bf')),
    now(), now(), now(),
    '', '', '', '', '', '', '', '',
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('full_name', trim(COALESCE(p_full_name, ''))),
    FALSE
  );

  INSERT INTO auth.identities (
    id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) VALUES (
    gen_random_uuid(),
    v_uid,
    v_uid::text,
    jsonb_build_object(
      'sub', v_uid::text,
      'email', v_email,
      'email_verified', TRUE,
      'phone_verified', FALSE
    ),
    'email',
    now(), now(), now()
  );

  RETURN v_uid;
END;
$$;

REVOKE ALL ON FUNCTION app.create_confirmed_auth_user(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- RPC 1 (Opsi 1): Buat Akun User Aktif + Kata Sandi Langsung dari Manajemen User
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rpc_admin_create_user(
  p_tenant_id        UUID,
  p_email            TEXT,
  p_password         TEXT,
  p_full_name        TEXT,
  p_phone            TEXT DEFAULT NULL,
  p_custom_role_id   UUID DEFAULT NULL,
  p_collector_id     UUID DEFAULT NULL,
  p_menu_permissions JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, app, pg_temp
AS $$
DECLARE
  v_caller_uid    UUID := auth.uid();
  v_caller_role   public.user_role_enum := app.current_role();
  v_caller_tenant UUID := app.current_tenant_id();
  v_email         TEXT := lower(trim(COALESCE(p_email, '')));
  v_role_row      RECORD;
  v_target_role   public.user_role_enum;
  v_target_tid    UUID;
  v_new_uid       UUID;
BEGIN
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  IF v_caller_role NOT IN ('super_admin', 'owner', 'admin') THEN
    RAISE EXCEPTION 'Hanya Super Admin, Owner, atau Admin Tenant yang dapat membuat akun pengguna.';
  END IF;

  v_target_tid := CASE WHEN v_caller_role = 'super_admin' THEN p_tenant_id ELSE v_caller_tenant END;
  IF v_target_tid IS NULL THEN
    RAISE EXCEPTION 'Tenant tujuan wajib dipilih.';
  END IF;

  IF p_full_name IS NULL OR char_length(trim(p_full_name)) < 2 THEN
    RAISE EXCEPTION 'Nama lengkap user minimal 2 karakter.';
  END IF;

  IF p_custom_role_id IS NULL THEN
    RAISE EXCEPTION 'Role wajib dipilih dari daftar Role & Permission.';
  END IF;

  SELECT * INTO v_role_row
  FROM public.app_roles
  WHERE id = p_custom_role_id AND is_active = TRUE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Role yang dipilih tidak ditemukan atau tidak aktif.';
  END IF;

  IF v_role_row.tenant_id IS NOT NULL AND v_role_row.tenant_id <> v_target_tid THEN
    RAISE EXCEPTION 'Role tidak sesuai dengan tenant tujuan.';
  END IF;

  v_target_role := v_role_row.base_role;

  IF v_target_role = 'super_admin' THEN
    RAISE EXCEPTION 'Tidak diizinkan membuat role super_admin dari form ini.';
  END IF;

  IF v_caller_role = 'admin' AND v_target_role = 'owner' THEN
    RAISE EXCEPTION 'Admin tidak diizinkan membuat akun dengan level Owner.';
  END IF;

  IF v_target_role = 'collector' THEN
    IF p_collector_id IS NULL THEN
      RAISE EXCEPTION 'Role Level Kolektor wajib ditautkan ke data kolektor.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.collectors WHERE id = p_collector_id AND tenant_id = v_target_tid
    ) THEN
      RAISE EXCEPTION 'Data kolektor tidak ditemukan di tenant tujuan.';
    END IF;
  END IF;

  -- Buat baris audit undangan terlebih dahulu agar trigger tg_sync_auth_user_profile
  -- otomatis menautkan profil secara atomik dan menandai accepted_at = now()
  DELETE FROM public.profile_invitations
  WHERE lower(trim(email)) = v_email AND accepted_at IS NULL;

  INSERT INTO public.profile_invitations (
    tenant_id, email, role, collector_id, full_name, phone,
    invited_by, custom_role_id, menu_permissions
  ) VALUES (
    v_target_tid,
    v_email,
    v_target_role,
    CASE WHEN v_target_role = 'collector' THEN p_collector_id ELSE NULL END,
    trim(p_full_name),
    NULLIF(trim(COALESCE(p_phone, '')), ''),
    v_caller_uid,
    v_role_row.id,
    p_menu_permissions
  );

  v_new_uid := app.create_confirmed_auth_user(v_email, p_password, p_full_name);

  -- Pastikan profil ada bila trigger tidak menemukan atau sudah ada
  INSERT INTO public.profiles (
    id, tenant_id, role, collector_id, full_name, phone, email,
    custom_role_id, menu_permissions, is_active
  ) VALUES (
    v_new_uid,
    v_target_tid,
    v_target_role,
    CASE WHEN v_target_role = 'collector' THEN p_collector_id ELSE NULL END,
    trim(p_full_name),
    NULLIF(trim(COALESCE(p_phone, '')), ''),
    v_email,
    v_role_row.id,
    p_menu_permissions,
    TRUE
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN jsonb_build_object(
    'user_id', v_new_uid,
    'email', v_email,
    'full_name', trim(p_full_name),
    'role', v_target_role,
    'role_name', v_role_row.name,
    'tenant_id', v_target_tid
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_create_user(UUID, TEXT, TEXT, TEXT, TEXT, UUID, UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_create_user(UUID, TEXT, TEXT, TEXT, TEXT, UUID, UUID, JSONB) TO authenticated;

-- ============================================================================
-- RPC 2 (Opsi 1): Aktifkan Undangan Pending + Tetapkan Kata Sandi Langsung
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rpc_admin_activate_invitation(
  p_invitation_id UUID,
  p_password      TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, app, pg_temp
AS $$
DECLARE
  v_caller_uid    UUID := auth.uid();
  v_caller_role   public.user_role_enum := app.current_role();
  v_caller_tenant UUID := app.current_tenant_id();
  v_inv           RECORD;
  v_new_uid       UUID;
BEGIN
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;
  IF v_caller_role NOT IN ('super_admin', 'owner', 'admin') THEN
    RAISE EXCEPTION 'Akses ditolak.';
  END IF;

  SELECT * INTO v_inv
  FROM public.profile_invitations
  WHERE id = p_invitation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data undangan tidak ditemukan.';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Undangan untuk % sudah diaktifkan sebelumnya.', v_inv.email;
  END IF;
  IF v_caller_role <> 'super_admin' AND v_inv.tenant_id <> v_caller_tenant THEN
    RAISE EXCEPTION 'Tidak diizinkan mengaktifkan undangan di luar tenant Anda.';
  END IF;
  IF v_caller_role = 'admin' AND v_inv.role = 'owner' THEN
    RAISE EXCEPTION 'Admin tidak diizinkan mengaktifkan akun Owner.';
  END IF;

  v_new_uid := app.create_confirmed_auth_user(v_inv.email, p_password, v_inv.full_name);

  -- Trigger tg_sync_auth_user_profile otomatis membuat profiles & set accepted_at,
  -- namun pastikan fallback aman bila diperlukan.
  INSERT INTO public.profiles (
    id, tenant_id, role, collector_id, full_name, phone, email,
    custom_role_id, menu_permissions, is_active
  ) VALUES (
    v_new_uid, v_inv.tenant_id, v_inv.role, v_inv.collector_id, v_inv.full_name, v_inv.phone,
    lower(trim(v_inv.email)), v_inv.custom_role_id, v_inv.menu_permissions, TRUE
  )
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.profile_invitations
  SET accepted_at = COALESCE(accepted_at, now()), updated_at = now()
  WHERE id = v_inv.id;

  RETURN jsonb_build_object(
    'user_id', v_new_uid,
    'email', lower(trim(v_inv.email)),
    'full_name', v_inv.full_name,
    'phone', v_inv.phone,
    'role', v_inv.role
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_activate_invitation(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_activate_invitation(UUID, TEXT) TO authenticated;

-- ============================================================================
-- RPC 3 (Opsi 1): Reset Kata Sandi User oleh Super Admin / Owner / Admin Tenant
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rpc_admin_reset_user_password(
  p_user_id      UUID,
  p_new_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, app, pg_temp
AS $$
DECLARE
  v_caller_uid    UUID := auth.uid();
  v_caller_role   public.user_role_enum := app.current_role();
  v_caller_tenant UUID := app.current_tenant_id();
  v_target        RECORD;
BEGIN
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;
  IF v_caller_role NOT IN ('super_admin', 'owner', 'admin') THEN
    RAISE EXCEPTION 'Akses ditolak.';
  END IF;
  IF p_new_password IS NULL OR char_length(p_new_password) < 8 THEN
    RAISE EXCEPTION 'Kata sandi baru minimal 8 karakter.';
  END IF;

  SELECT * INTO v_target
  FROM public.profiles
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil pengguna tidak ditemukan.';
  END IF;

  IF v_caller_role <> 'super_admin' THEN
    IF v_target.tenant_id IS DISTINCT FROM v_caller_tenant THEN
      RAISE EXCEPTION 'Tidak diizinkan mereset kata sandi user di luar tenant Anda.';
    END IF;
    IF v_target.role = 'super_admin' THEN
      RAISE EXCEPTION 'Tidak diizinkan mereset kata sandi Super Admin.';
    END IF;
    IF v_caller_role = 'admin' AND v_target.role = 'owner' THEN
      RAISE EXCEPTION 'Admin tidak diizinkan mereset kata sandi Owner.';
    END IF;
  END IF;

  UPDATE auth.users
  SET
    encrypted_password = extensions.crypt(p_new_password, extensions.gen_salt('bf')),
    email_confirmed_at = COALESCE(email_confirmed_at, now()),
    updated_at = now()
  WHERE id = v_target.id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Akun autentikasi user tidak ditemukan.';
  END IF;

  RETURN jsonb_build_object(
    'user_id', v_target.id,
    'email', v_target.email,
    'full_name', v_target.full_name,
    'phone', v_target.phone
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_admin_reset_user_password(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_admin_reset_user_password(UUID, TEXT) TO authenticated;

-- ============================================================================
-- RPC 4 (Opsi 2): Pratinjau Undangan Valid (Wajib Cocok Email + Token 128-bit)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rpc_preview_invitation(
  p_email TEXT,
  p_token UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email TEXT := lower(trim(COALESCE(p_email, '')));
  v_inv   RECORD;
  v_tname TEXT;
  v_rname TEXT;
BEGIN
  IF v_email = '' OR p_token IS NULL THEN
    RETURN jsonb_build_object('valid', FALSE);
  END IF;

  SELECT * INTO v_inv
  FROM public.profile_invitations
  WHERE lower(trim(email)) = v_email
    AND invite_token = p_token
    AND accepted_at IS NULL
    AND expires_at > now()
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', FALSE);
  END IF;

  SELECT name INTO v_tname FROM public.tenants WHERE id = v_inv.tenant_id;
  IF v_inv.custom_role_id IS NOT NULL THEN
    SELECT name INTO v_rname FROM public.app_roles WHERE id = v_inv.custom_role_id;
  END IF;

  RETURN jsonb_build_object(
    'valid', TRUE,
    'email', v_email,
    'full_name', v_inv.full_name,
    'tenant_name', COALESCE(v_tname, 'Tenant'),
    'role', v_inv.role,
    'role_name', COALESCE(v_rname, v_inv.role::text)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_preview_invitation(TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_preview_invitation(TEXT, UUID) TO anon, authenticated;

-- ============================================================================
-- RPC 5 (Opsi 2): Aktivasi Mandiri Akun Undangan oleh User dengan Token WA
-- ============================================================================
CREATE OR REPLACE FUNCTION public.rpc_activate_invitation_with_token(
  p_email    TEXT,
  p_token    UUID,
  p_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, app, pg_temp
AS $$
DECLARE
  v_email   TEXT := lower(trim(COALESCE(p_email, '')));
  v_inv     RECORD;
  v_new_uid UUID;
BEGIN
  IF v_email = '' OR p_token IS NULL THEN
    RAISE EXCEPTION 'Tautan aktivasi tidak valid atau sudah kedaluwarsa.';
  END IF;

  IF p_password IS NULL OR char_length(p_password) < 8 THEN
    RAISE EXCEPTION 'Kata sandi baru minimal 8 karakter.';
  END IF;

  SELECT * INTO v_inv
  FROM public.profile_invitations
  WHERE lower(trim(email)) = v_email
    AND invite_token = p_token
    AND accepted_at IS NULL
    AND expires_at > now()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tautan aktivasi tidak valid, sudah digunakan, atau telah kedaluwarsa. Minta Admin mengirim ulang tautan baru.';
  END IF;

  v_new_uid := app.create_confirmed_auth_user(v_email, p_password, v_inv.full_name);

  INSERT INTO public.profiles (
    id, tenant_id, role, collector_id, full_name, phone, email,
    custom_role_id, menu_permissions, is_active
  ) VALUES (
    v_new_uid, v_inv.tenant_id, v_inv.role, v_inv.collector_id, v_inv.full_name, v_inv.phone,
    v_email, v_inv.custom_role_id, v_inv.menu_permissions, TRUE
  )
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.profile_invitations
  SET accepted_at = COALESCE(accepted_at, now()), updated_at = now()
  WHERE id = v_inv.id;

  RETURN jsonb_build_object(
    'user_id', v_new_uid,
    'email', v_email,
    'full_name', v_inv.full_name,
    'role', v_inv.role
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_activate_invitation_with_token(TEXT, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_activate_invitation_with_token(TEXT, UUID, TEXT) TO anon, authenticated;
