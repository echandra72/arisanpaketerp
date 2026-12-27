-- ============================================================================
-- MIGRATION 010: Pencatatan Riwayat Harga Barang Kapan Saja & Acuan Bunga Bank
-- ============================================================================
-- 1. Menambahkan `bank_interest_rate_annual` pada `public.app_settings`
--    (default 5.0% per tahun = 0.0500) sebagai acuan perbandingan bunga simpanan bank.
-- 2. Memperbarui trigger `app.tg_products_after_write()` agar mendukung
--    `app.price_change_at` (opsional) serta `app.skip_price_history_trigger`.
-- 3. Menambahkan RPC `public.rpc_record_product_price(...)` agar Admin/Owner/Super Admin
--    dapat mencatat riwayat harga pasar kapan saja (termasuk alasan/sumber & pencatatan
--    berkala walau harga stabil, serta backfill tanggal riwayat tanpa menimpa harga terkini).
-- ============================================================================

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS bank_interest_rate_annual NUMERIC(6,4) NOT NULL DEFAULT 0.0500;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_app_settings_bank_interest_range'
      AND conrelid = 'public.app_settings'::regclass
  ) THEN
    ALTER TABLE public.app_settings
      ADD CONSTRAINT chk_app_settings_bank_interest_range
      CHECK (bank_interest_rate_annual >= 0 AND bank_interest_rate_annual <= 0.5000);
  END IF;
END $$;

COMMENT ON COLUMN public.app_settings.bank_interest_rate_annual IS
  'Acuan suku bunga simpanan/deposito bank per tahun dalam rasio desimal (contoh 0.0500 = 5% p.a.).';

-- Perbarui trigger agar mendukung skip flag & custom timestamp dari RPC
CREATE OR REPLACE FUNCTION app.tg_products_after_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_skip TEXT := COALESCE(current_setting('app.skip_price_history_trigger', true), '');
  v_reason TEXT := NULLIF(current_setting('app.price_change_reason', true), '');
  v_at_txt TEXT := NULLIF(current_setting('app.price_change_at', true), '');
  v_at TIMESTAMPTZ := COALESCE(v_at_txt::timestamptz, now());
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_skip <> 'on' THEN
      INSERT INTO public.product_price_history (
        tenant_id, product_id, old_cost_price, new_cost_price,
        old_sell_price, new_sell_price, changed_by, reason, changed_at
      ) VALUES (
        NEW.tenant_id, NEW.id, NULL, NEW.current_cost_price,
        NULL, NEW.estimated_sell_price, auth.uid(),
        COALESCE(v_reason, 'Harga awal master barang'), v_at
      );
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF v_skip <> 'on' AND (
      OLD.current_cost_price IS DISTINCT FROM NEW.current_cost_price
      OR OLD.estimated_sell_price IS DISTINCT FROM NEW.estimated_sell_price
    ) THEN
      INSERT INTO public.product_price_history (
        tenant_id, product_id, old_cost_price, new_cost_price,
        old_sell_price, new_sell_price, changed_by, reason, changed_at
      ) VALUES (
        NEW.tenant_id, NEW.id, OLD.current_cost_price, NEW.current_cost_price,
        OLD.estimated_sell_price, NEW.estimated_sell_price, auth.uid(),
        v_reason, v_at
      );
    END IF;

    IF OLD.name IS DISTINCT FROM NEW.name OR OLD.unit IS DISTINCT FROM NEW.unit THEN
      UPDATE public.package_items
      SET product_name_cache = NEW.name,
          product_unit_cache = NEW.unit,
          updated_at = now()
      WHERE tenant_id = NEW.tenant_id
        AND product_id = NEW.id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- RPC Resmi untuk mencatat riwayat harga barang kapan saja (Admin/Owner/Super Admin)
CREATE OR REPLACE FUNCTION public.rpc_record_product_price(
  p_product_id     UUID,
  p_new_cost_price BIGINT,
  p_new_sell_price BIGINT DEFAULT NULL,
  p_reason         TEXT DEFAULT NULL,
  p_recorded_at    TIMESTAMPTZ DEFAULT NULL
)
RETURNS public.product_price_history
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_uid           UUID := auth.uid();
  v_prod          public.products%ROWTYPE;
  v_effective_at  TIMESTAMPTZ := COALESCE(p_recorded_at, now());
  v_latest_at     TIMESTAMPTZ;
  v_sell_price    BIGINT;
  v_reason_clean  TEXT;
  v_inserted      public.product_price_history%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  IF NOT (app.is_super_admin() OR app.is_tenant_admin()) THEN
    RAISE EXCEPTION 'Hanya Admin, Owner, atau Super Admin yang dapat mencatat riwayat harga barang.';
  END IF;

  SELECT * INTO v_prod
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Barang tidak ditemukan.';
  END IF;

  IF NOT app.is_super_admin() AND v_prod.tenant_id <> app.current_tenant_id() THEN
    RAISE EXCEPTION 'Anda tidak memiliki izin mengubah harga barang tenant lain.';
  END IF;

  IF p_new_cost_price IS NULL OR p_new_cost_price < 0 THEN
    RAISE EXCEPTION 'Harga modal (HPP) baru harus bernilai >= 0.';
  END IF;

  v_sell_price := COALESCE(p_new_sell_price, v_prod.estimated_sell_price);
  IF v_sell_price < 0 THEN
    RAISE EXCEPTION 'Harga jual estimasi baru harus bernilai >= 0.';
  END IF;

  v_reason_clean := COALESCE(NULLIF(trim(p_reason), ''), 'Pencatatan harga pasar');

  SELECT MAX(changed_at) INTO v_latest_at
  FROM public.product_price_history
  WHERE product_id = v_prod.id;

  -- Jika pencatatan adalah yang terbaru (atau belum ada riwayat), perbarui harga live di products
  IF v_latest_at IS NULL OR v_effective_at >= v_latest_at THEN
    PERFORM set_config('app.skip_price_history_trigger', 'on', true);
    UPDATE public.products
    SET current_cost_price = p_new_cost_price,
        estimated_sell_price = v_sell_price,
        updated_at = now()
    WHERE id = v_prod.id;
    PERFORM set_config('app.skip_price_history_trigger', 'off', true);
  END IF;

  INSERT INTO public.product_price_history (
    tenant_id,
    product_id,
    old_cost_price,
    new_cost_price,
    old_sell_price,
    new_sell_price,
    changed_by,
    reason,
    changed_at
  ) VALUES (
    v_prod.tenant_id,
    v_prod.id,
    v_prod.current_cost_price,
    p_new_cost_price,
    v_prod.estimated_sell_price,
    v_sell_price,
    v_uid,
    v_reason_clean,
    v_effective_at
  )
  RETURNING * INTO v_inserted;

  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_record_product_price(UUID, BIGINT, BIGINT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_record_product_price(UUID, BIGINT, BIGINT, TEXT, TIMESTAMPTZ) TO authenticated;
