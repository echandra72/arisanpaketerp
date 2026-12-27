-- ============================================================================
-- MIGRATION 011: Upload Gambar Barang (public.products.image_path + bucket privat)
-- ============================================================================
-- 1. Menambahkan kolom opsional `image_path` pada `public.products`
-- 2. Membuat bucket privat `product-images` (maks 3 MB, JPG/PNG/WebP)
-- 3. Menerapkan kebijakan RLS `storage.objects` per tenant (TO authenticated)
--    Konvensi path: <tenant_id>/<uuid_atau_prefix>.<ext>
-- ============================================================================

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS image_path TEXT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_products_image_path_safe'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT chk_products_image_path_safe
      CHECK (
        image_path IS NULL
        OR (
          char_length(trim(image_path)) > 0
          AND image_path NOT LIKE '%..%'
          AND left(image_path, 1) <> '/'
        )
      );
  END IF;
END $$;

COMMENT ON COLUMN public.products.image_path IS
  'Path objek gambar barang di bucket privat Supabase Storage product-images (<tenant_id>/<filename>).';

-- Buat / perbarui bucket privat product-images (3 MB, JPG/PNG/WebP)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  false,
  3145728,
  ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Policy SELECT: Super Admin, Admin/Owner tenant, atau Kolektor tenant yang sama (hanya gambar, tanpa HPP)
DROP POLICY IF EXISTS p_storage_product_images_select ON storage.objects;
CREATE POLICY p_storage_product_images_select
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'product-images'
    AND name NOT LIKE '%..%'
    AND left(name, 1) <> '/'
    AND array_length(string_to_array(name, '/'), 1) >= 2
    AND (
      app.is_super_admin()
      OR (
        (app.is_tenant_admin() OR app.is_collector())
        AND (string_to_array(name, '/'))[1] = app.current_tenant_id()::text
      )
    )
  );

-- Policy INSERT: Hanya Super Admin atau Admin/Owner tenant bersangkutan
DROP POLICY IF EXISTS p_storage_product_images_insert ON storage.objects;
CREATE POLICY p_storage_product_images_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND name NOT LIKE '%..%'
    AND left(name, 1) <> '/'
    AND array_length(string_to_array(name, '/'), 1) >= 2
    AND (
      app.is_super_admin()
      OR (
        app.is_tenant_admin()
        AND (string_to_array(name, '/'))[1] = app.current_tenant_id()::text
      )
    )
  );

-- Policy UPDATE: Hanya Super Admin atau Admin/Owner tenant bersangkutan
DROP POLICY IF EXISTS p_storage_product_images_update ON storage.objects;
CREATE POLICY p_storage_product_images_update
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (
      app.is_super_admin()
      OR (
        app.is_tenant_admin()
        AND (string_to_array(name, '/'))[1] = app.current_tenant_id()::text
      )
    )
  )
  WITH CHECK (
    bucket_id = 'product-images'
    AND name NOT LIKE '%..%'
    AND left(name, 1) <> '/'
    AND array_length(string_to_array(name, '/'), 1) >= 2
    AND (
      app.is_super_admin()
      OR (
        app.is_tenant_admin()
        AND (string_to_array(name, '/'))[1] = app.current_tenant_id()::text
      )
    )
  );

-- Policy DELETE: Hanya Super Admin atau Admin/Owner tenant bersangkutan
DROP POLICY IF EXISTS p_storage_product_images_delete ON storage.objects;
CREATE POLICY p_storage_product_images_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (
      app.is_super_admin()
      OR (
        app.is_tenant_admin()
        AND (string_to_array(name, '/'))[1] = app.current_tenant_id()::text
      )
    )
  );
