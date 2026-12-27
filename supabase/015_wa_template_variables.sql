-- ============================================================================
-- Migration 015: Sistem Lengkap Kelola Variabel Template WhatsApp (Tambah/Kurang)
-- - wa_custom_variables: daftar variabel kustom per tenant [{key, label, value}]
-- - wa_hidden_system_vars: daftar key variabel sistem yang disembunyikan/dikurangkan
-- ============================================================================

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS wa_custom_variables JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS wa_hidden_system_vars TEXT[] NOT NULL DEFAULT ARRAY[]::text[];

ALTER TABLE public.app_settings
  DROP CONSTRAINT IF EXISTS chk_app_settings_wa_custom_variables_array;

ALTER TABLE public.app_settings
  ADD CONSTRAINT chk_app_settings_wa_custom_variables_array
  CHECK (jsonb_typeof(wa_custom_variables) = 'array');

COMMENT ON COLUMN public.app_settings.wa_custom_variables IS
  'Daftar variabel kustom template WhatsApp per tenant dalam format JSON array: [{"key":"rekening_transfer","label":"Rekening Transfer","value":"BCA 123456 a.n. Usaha"}].';

COMMENT ON COLUMN public.app_settings.wa_hidden_system_vars IS
  'Daftar token variabel sistem (mis. {hari_telat}) yang dikurangkan/disembunyikan oleh Admin dari daftar chip variabel aktif.';
