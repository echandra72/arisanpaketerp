-- 006_add_bank_options.sql
-- Tambah daftar pilihan bank dropdown per tenant pada public.app_settings

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS bank_options TEXT[]
  NOT NULL
  DEFAULT ARRAY['BCA', 'BRI', 'BNI', 'Mandiri', 'SulutGo']::TEXT[];

COMMENT ON COLUMN public.app_settings.bank_options IS 'Daftar pilihan bank untuk dropdown rekening kolektor (dapat ditambah manual di Pengaturan)';
