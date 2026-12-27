-- ============================================================================
-- MIGRATION 013: Full Suite Pengadaan & Logistik Arisan Paket
--   1. Master Supplier & Purchase Order (Order & Pembelian Barang + GRN)
--   2. Persediaan Barang & Kartu Stok Permanen (Immutable Stock Ledger)
--   3. Penyerahan Paket Konsumen (BAST Digital & Batch Surat Jalan Kolektor)
--   4. View Stok & Kesiapan Paket (security_invoker = true)
--   5. Atomic RPCs + Private Storage Bucket `logistics-proofs` + RLS + Realtime
--   6. Sinkronisasi izin menu baru ke Role bawaan sistem (`app_roles`)
-- ============================================================================

-- 1. Tabel Master Supplier (Admin/Tenant only)
CREATE TABLE IF NOT EXISTS public.suppliers (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  supplier_code     TEXT NOT NULL DEFAULT '',
  name              TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  contact_name      TEXT NULL,
  phone             TEXT NULL,
  address           TEXT NULL,
  bank_name         TEXT NULL,
  bank_account_no   TEXT NULL,
  bank_account_name TEXT NULL,
  payment_terms     TEXT NOT NULL DEFAULT 'Tunai',
  notes             TEXT NULL,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_suppliers_tenant_code
  ON public.suppliers (tenant_id, upper(trim(supplier_code)));

CREATE INDEX IF NOT EXISTS idx_suppliers_tenant_active
  ON public.suppliers (tenant_id, is_active);

-- 2. Tabel Purchase Orders (Order & Pembelian Barang — Admin/Tenant only)
CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  po_number              TEXT NOT NULL DEFAULT '',
  supplier_id            UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  period_id              UUID NULL REFERENCES public.arisan_periods(id) ON DELETE SET NULL,
  order_date             DATE NOT NULL DEFAULT app.wib_today(),
  expected_delivery_date DATE NULL,
  status                 TEXT NOT NULL DEFAULT 'ordered' CHECK (
    status IN ('draft', 'ordered', 'partial', 'received', 'cancelled')
  ),
  payment_status         TEXT NOT NULL DEFAULT 'unpaid' CHECK (
    payment_status IN ('unpaid', 'partial', 'paid')
  ),
  paid_amount            BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  total_amount           BIGINT NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  received_amount        BIGINT NOT NULL DEFAULT 0 CHECK (received_amount >= 0),
  invoice_proof_path     TEXT NULL,
  notes                  TEXT NULL,
  created_by             UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_purchase_orders_tenant_number
  ON public.purchase_orders (tenant_id, upper(trim(po_number)));

CREATE INDEX IF NOT EXISTS idx_purchase_orders_tenant_status
  ON public.purchase_orders (tenant_id, status, order_date DESC);

CREATE INDEX IF NOT EXISTS idx_purchase_orders_supplier_id
  ON public.purchase_orders (supplier_id);

CREATE INDEX IF NOT EXISTS idx_purchase_orders_period_id
  ON public.purchase_orders (period_id)
  WHERE period_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_purchase_orders_created_by
  ON public.purchase_orders (created_by)
  WHERE created_by IS NOT NULL;

-- 3. Tabel Purchase Order Items
CREATE TABLE IF NOT EXISTS public.purchase_order_items (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  purchase_order_id   UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE,
  product_id          UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  qty_ordered         INTEGER NOT NULL CHECK (qty_ordered > 0),
  qty_received        INTEGER NOT NULL DEFAULT 0 CHECK (qty_received >= 0),
  unit_cost_estimated BIGINT NOT NULL CHECK (unit_cost_estimated >= 0),
  unit_cost_actual    BIGINT NULL CHECK (unit_cost_actual IS NULL OR unit_cost_actual >= 0),
  expiry_date         DATE NULL,
  notes               TEXT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_po_items_tenant_id
  ON public.purchase_order_items (tenant_id);

CREATE INDEX IF NOT EXISTS idx_po_items_po_id
  ON public.purchase_order_items (purchase_order_id);

CREATE INDEX IF NOT EXISTS idx_po_items_product_id
  ON public.purchase_order_items (product_id);

-- 4. Tabel Kartu Stok Permanen (Immutable Stock Ledger — Admin/Tenant only)
CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  product_id       UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  movement_type    TEXT NOT NULL CHECK (
    movement_type IN ('purchase_in', 'delivery_out', 'adjustment_in', 'adjustment_out', 'damage_out', 'return_out')
  ),
  qty_delta        INTEGER NOT NULL CHECK (qty_delta <> 0),
  unit_cost        BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  expiry_date      DATE NULL,
  reference_type   TEXT NOT NULL CHECK (
    reference_type IN ('purchase_order', 'package_delivery', 'stock_opname', 'manual')
  ),
  reference_id     UUID NULL,
  reference_number TEXT NOT NULL,
  notes            TEXT NULL,
  created_by       UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inv_movements_tenant_product_time
  ON public.inventory_movements (tenant_id, product_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inv_movements_product_id
  ON public.inventory_movements (product_id);

CREATE INDEX IF NOT EXISTS idx_inv_movements_created_by
  ON public.inventory_movements (created_by)
  WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_inv_movements_reference
  ON public.inventory_movements (reference_type, reference_id)
  WHERE reference_id IS NOT NULL;

-- 5. Tabel Penyerahan Paket Konsumen (BAST Digital & Batch Surat Jalan Kolektor)
-- Tidak menyimpan HPP/harga modal sama sekali agar aman diakses Kolektor pada kontrak binaannya sendiri.
CREATE TABLE IF NOT EXISTS public.package_deliveries (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  bast_number            TEXT NOT NULL DEFAULT '',
  batch_code             TEXT NULL,
  subscription_id        UUID NOT NULL UNIQUE REFERENCES public.subscriptions(id) ON DELETE CASCADE,
  collector_id           UUID NOT NULL REFERENCES public.collectors(id) ON DELETE RESTRICT,
  consumer_id            UUID NOT NULL REFERENCES public.consumers(id) ON DELETE RESTRICT,
  delivery_mode          TEXT NOT NULL DEFAULT 'direct' CHECK (delivery_mode IN ('direct', 'via_collector')),
  status                 TEXT NOT NULL DEFAULT 'packed' CHECK (
    status IN ('packed', 'handed_to_collector', 'delivered', 'cancelled')
  ),
  packed_at              TIMESTAMPTZ NULL DEFAULT now(),
  handed_to_collector_at TIMESTAMPTZ NULL,
  delivered_at           TIMESTAMPTZ NULL,
  recipient_name         TEXT NULL,
  recipient_relation     TEXT NULL,
  proof_photo_path       TEXT NULL,
  delivery_latitude      DOUBLE PRECISION NULL CHECK (
    delivery_latitude IS NULL OR (delivery_latitude BETWEEN -90 AND 90)
  ),
  delivery_longitude     DOUBLE PRECISION NULL CHECK (
    delivery_longitude IS NULL OR (delivery_longitude BETWEEN -180 AND 180)
  ),
  stock_deducted         BOOLEAN NOT NULL DEFAULT FALSE,
  notes                  TEXT NULL,
  created_by             UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  delivered_by           UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_package_deliveries_tenant_bast
  ON public.package_deliveries (tenant_id, upper(trim(bast_number)));

CREATE INDEX IF NOT EXISTS idx_package_deliveries_tenant_status
  ON public.package_deliveries (tenant_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_package_deliveries_collector_id
  ON public.package_deliveries (collector_id);

CREATE INDEX IF NOT EXISTS idx_package_deliveries_consumer_id
  ON public.package_deliveries (consumer_id);

CREATE INDEX IF NOT EXISTS idx_package_deliveries_created_by
  ON public.package_deliveries (created_by)
  WHERE created_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_package_deliveries_delivered_by
  ON public.package_deliveries (delivered_by)
  WHERE delivered_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_package_deliveries_batch_code
  ON public.package_deliveries (tenant_id, batch_code)
  WHERE batch_code IS NOT NULL;

-- ============================================================================
-- Triggers Auto-Code, Updated-At, & Immutable Guard
-- ============================================================================
CREATE OR REPLACE FUNCTION app.tg_suppliers_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_seq BIGINT;
BEGIN
  IF NEW.supplier_code IS NULL OR trim(NEW.supplier_code) = '' THEN
    v_seq := app.next_tenant_sequence(NEW.tenant_id, 'supplier');
    NEW.supplier_code := 'SUP-' || lpad(v_seq::text, 4, '0');
  ELSE
    NEW.supplier_code := upper(trim(NEW.supplier_code));
  END IF;
  NEW.name := trim(NEW.name);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_suppliers_before_insert ON public.suppliers;
CREATE TRIGGER trg_suppliers_before_insert
  BEFORE INSERT ON public.suppliers
  FOR EACH ROW EXECUTE FUNCTION app.tg_suppliers_before_insert();

DROP TRIGGER IF EXISTS trg_suppliers_updated_at ON public.suppliers;
CREATE TRIGGER trg_suppliers_updated_at
  BEFORE UPDATE ON public.suppliers
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

CREATE OR REPLACE FUNCTION app.tg_purchase_orders_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_seq BIGINT;
  v_ym  TEXT;
BEGIN
  IF NEW.po_number IS NULL OR trim(NEW.po_number) = '' THEN
    v_ym := to_char(app.wib_today(), 'YYYYMM');
    v_seq := app.next_tenant_sequence(NEW.tenant_id, 'po_' || v_ym);
    NEW.po_number := 'PO-' || v_ym || '-' || lpad(v_seq::text, 4, '0');
  ELSE
    NEW.po_number := upper(trim(NEW.po_number));
  END IF;
  IF NEW.created_by IS NULL THEN
    NEW.created_by := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_purchase_orders_before_insert ON public.purchase_orders;
CREATE TRIGGER trg_purchase_orders_before_insert
  BEFORE INSERT ON public.purchase_orders
  FOR EACH ROW EXECUTE FUNCTION app.tg_purchase_orders_before_insert();

DROP TRIGGER IF EXISTS trg_purchase_orders_updated_at ON public.purchase_orders;
CREATE TRIGGER trg_purchase_orders_updated_at
  BEFORE UPDATE ON public.purchase_orders
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_po_items_updated_at ON public.purchase_order_items;
CREATE TRIGGER trg_po_items_updated_at
  BEFORE UPDATE ON public.purchase_order_items
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

-- Kartu Stok bersifat immutable (tidak boleh di-UPDATE / di-DELETE)
DROP TRIGGER IF EXISTS trg_inventory_movements_immutable ON public.inventory_movements;
CREATE TRIGGER trg_inventory_movements_immutable
  BEFORE UPDATE OR DELETE ON public.inventory_movements
  FOR EACH ROW EXECUTE FUNCTION app.tg_block_mutation_immutable();

DROP TRIGGER IF EXISTS trg_package_deliveries_updated_at ON public.package_deliveries;
CREATE TRIGGER trg_package_deliveries_updated_at
  BEFORE UPDATE ON public.package_deliveries
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

-- ============================================================================
-- View Ringkasan Stok & Kesiapan Paket (security_invoker = true)
-- ============================================================================
CREATE OR REPLACE VIEW public.v_inventory_stock_summary
WITH (security_invoker = true)
AS
WITH mov AS (
  SELECT
    im.tenant_id,
    im.product_id,
    COALESCE(SUM(im.qty_delta), 0)::INTEGER AS stock_on_hand,
    COALESCE(SUM(CASE WHEN im.qty_delta > 0 THEN im.qty_delta ELSE 0 END), 0)::INTEGER AS stock_in_total,
    COALESCE(SUM(CASE WHEN im.qty_delta < 0 THEN abs(im.qty_delta) ELSE 0 END), 0)::INTEGER AS stock_out_total,
    CASE
      WHEN SUM(CASE WHEN im.movement_type = 'purchase_in' THEN im.qty_delta ELSE 0 END) > 0
      THEN ROUND(
        SUM(CASE WHEN im.movement_type = 'purchase_in' THEN (im.qty_delta::NUMERIC * im.unit_cost::NUMERIC) ELSE 0 END)
        / SUM(CASE WHEN im.movement_type = 'purchase_in' THEN im.qty_delta ELSE 0 END)
      )::BIGINT
      ELSE NULL
    END AS weighted_avg_cost,
    MIN(im.expiry_date) FILTER (WHERE im.qty_delta > 0 AND im.expiry_date IS NOT NULL) AS nearest_expiry_date,
    MAX(im.created_at) AS last_movement_at
  FROM public.inventory_movements im
  GROUP BY im.tenant_id, im.product_id
),
on_order AS (
  SELECT
    poi.tenant_id,
    poi.product_id,
    COALESCE(SUM(GREATEST(0, poi.qty_ordered - poi.qty_received)), 0)::INTEGER AS qty_on_order
  FROM public.purchase_order_items poi
  JOIN public.purchase_orders po ON po.id = poi.purchase_order_id
  WHERE po.status IN ('draft', 'ordered', 'partial')
  GROUP BY poi.tenant_id, poi.product_id
),
needed AS (
  SELECT
    s.tenant_id,
    si.product_id,
    COALESCE(SUM(si.qty), 0)::INTEGER AS qty_needed_contracts,
    COUNT(DISTINCT s.id)::INTEGER AS pending_contract_count
  FROM public.subscription_items si
  JOIN public.subscriptions s ON s.id = si.subscription_id
  WHERE s.status IN ('active', 'completed')
    AND s.fulfillment_status <> 'delivered'
  GROUP BY s.tenant_id, si.product_id
)
SELECT
  p.id AS product_id,
  p.tenant_id,
  p.sku,
  p.name,
  p.category,
  p.unit,
  p.current_cost_price,
  p.estimated_sell_price,
  p.image_path,
  p.is_active,
  COALESCE(m.stock_on_hand, 0) AS stock_on_hand,
  COALESCE(m.stock_in_total, 0) AS stock_in_total,
  COALESCE(m.stock_out_total, 0) AS stock_out_total,
  COALESCE(m.weighted_avg_cost, p.current_cost_price) AS avg_unit_cost,
  m.nearest_expiry_date,
  m.last_movement_at,
  COALESCE(o.qty_on_order, 0) AS qty_on_order,
  COALESCE(n.qty_needed_contracts, 0) AS qty_needed_contracts,
  COALESCE(n.pending_contract_count, 0) AS pending_contract_count,
  GREATEST(0, COALESCE(n.qty_needed_contracts, 0) - COALESCE(m.stock_on_hand, 0) - COALESCE(o.qty_on_order, 0))::INTEGER AS qty_shortage,
  (GREATEST(0, COALESCE(m.stock_on_hand, 0))::BIGINT * COALESCE(m.weighted_avg_cost, p.current_cost_price))::BIGINT AS stock_value
FROM public.products p
LEFT JOIN mov m ON m.product_id = p.id AND m.tenant_id = p.tenant_id
LEFT JOIN on_order o ON o.product_id = p.id AND o.tenant_id = p.tenant_id
LEFT JOIN needed n ON n.product_id = p.id AND n.tenant_id = p.tenant_id;

GRANT SELECT ON public.v_inventory_stock_summary TO authenticated;

-- ============================================================================
-- Enable RLS & Policies (Strict TO authenticated — 0 HPP leak ke Kolektor)
-- ============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON public.suppliers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.purchase_orders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.purchase_order_items TO authenticated;
GRANT SELECT ON public.inventory_movements TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.package_deliveries TO authenticated;

ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.package_deliveries ENABLE ROW LEVEL SECURITY;

-- Suppliers: Admin/Owner tenant & Super Admin only
DROP POLICY IF EXISTS p_suppliers_manage ON public.suppliers;
CREATE POLICY p_suppliers_manage
  ON public.suppliers
  FOR ALL
  TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
  )
  WITH CHECK (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
  );

-- Purchase Orders: Admin/Owner tenant & Super Admin only
DROP POLICY IF EXISTS p_purchase_orders_manage ON public.purchase_orders;
CREATE POLICY p_purchase_orders_manage
  ON public.purchase_orders
  FOR ALL
  TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
  )
  WITH CHECK (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
  );

-- Purchase Order Items: Admin/Owner tenant & Super Admin only
DROP POLICY IF EXISTS p_po_items_manage ON public.purchase_order_items;
CREATE POLICY p_po_items_manage
  ON public.purchase_order_items
  FOR ALL
  TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
  )
  WITH CHECK (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
  );

-- Inventory Movements: SELECT only for Admin/Owner/Super Admin (INSERT exclusively via atomic RPCs)
DROP POLICY IF EXISTS p_inv_movements_select ON public.inventory_movements;
CREATE POLICY p_inv_movements_select
  ON public.inventory_movements
  FOR SELECT
  TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
  );

-- Package Deliveries: Tenant Admin sees all in tenant; Collector sees ONLY own supervised contracts
DROP POLICY IF EXISTS p_package_deliveries_select ON public.package_deliveries;
CREATE POLICY p_package_deliveries_select
  ON public.package_deliveries
  FOR SELECT
  TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (
      app.is_collector()
      AND tenant_id = app.current_tenant_id()
      AND collector_id = app.current_collector_id()
    )
  );

DROP POLICY IF EXISTS p_package_deliveries_admin_write ON public.package_deliveries;
DROP POLICY IF EXISTS p_package_deliveries_admin_insert ON public.package_deliveries;
CREATE POLICY p_package_deliveries_admin_insert
  ON public.package_deliveries
  FOR INSERT
  TO authenticated
  WITH CHECK (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
  );

DROP POLICY IF EXISTS p_package_deliveries_admin_update ON public.package_deliveries;
CREATE POLICY p_package_deliveries_admin_update
  ON public.package_deliveries
  FOR UPDATE
  TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
  )
  WITH CHECK (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
  );

DROP POLICY IF EXISTS p_package_deliveries_admin_delete ON public.package_deliveries;
CREATE POLICY p_package_deliveries_admin_delete
  ON public.package_deliveries
  FOR DELETE
  TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
  );

-- ============================================================================
-- Atomic Transactional RPCs
-- ============================================================================

-- RPC 1: Terima Barang (Goods Receipt / GRN) dari Purchase Order -> Tambah Stok + Opsional Update Harga Master
CREATE OR REPLACE FUNCTION public.rpc_receive_purchase_order(
  p_purchase_order_id  UUID,
  p_items              JSONB,
  p_update_product_cost BOOLEAN DEFAULT TRUE,
  p_invoice_proof_path TEXT DEFAULT NULL,
  p_notes              TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_uid           UUID := auth.uid();
  v_po            RECORD;
  v_elem          JSONB;
  v_item_id       UUID;
  v_qty_recv      INTEGER;
  v_actual_cost   BIGINT;
  v_expiry        DATE;
  v_poi           RECORD;
  v_total_recv_qty INTEGER := 0;
  v_remaining_qty  INTEGER := 0;
  v_received_amt   BIGINT := 0;
  v_new_status     TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  SELECT * INTO v_po
  FROM public.purchase_orders
  WHERE id = p_purchase_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Purchase Order tidak ditemukan.';
  END IF;

  IF NOT (app.is_super_admin() OR (app.is_tenant_admin() AND v_po.tenant_id = app.current_tenant_id())) THEN
    RAISE EXCEPTION 'Akses ditolak untuk menerima Purchase Order tenant ini.';
  END IF;

  IF v_po.status = 'cancelled' THEN
    RAISE EXCEPTION 'Purchase Order yang sudah dibatalkan tidak dapat diterima.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Daftar barang yang diterima tidak boleh kosong.';
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_item_id     := (v_elem->>'po_item_id')::UUID;
    v_qty_recv    := COALESCE((v_elem->>'qty_receive')::INTEGER, 0);
    v_actual_cost := NULLIF(v_elem->>'unit_cost_actual', '')::BIGINT;
    v_expiry      := NULLIF(trim(COALESCE(v_elem->>'expiry_date', '')), '')::DATE;

    IF v_qty_recv <= 0 THEN
      CONTINUE;
    END IF;

    SELECT * INTO v_poi
    FROM public.purchase_order_items
    WHERE id = v_item_id
      AND purchase_order_id = v_po.id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Item PO (%) tidak valid.', v_item_id;
    END IF;

    IF v_poi.qty_received + v_qty_recv > v_poi.qty_ordered THEN
      RAISE EXCEPTION 'Jumlah diterima melebihi jumlah dipesan untuk item PO (%).', v_item_id;
    END IF;

    v_actual_cost := COALESCE(v_actual_cost, v_poi.unit_cost_actual, v_poi.unit_cost_estimated);

    UPDATE public.purchase_order_items
    SET
      qty_received = qty_received + v_qty_recv,
      unit_cost_actual = v_actual_cost,
      expiry_date = COALESCE(v_expiry, expiry_date),
      updated_at = now()
    WHERE id = v_poi.id;

    -- Catat mutasi MASUK ke Kartu Stok Permanen
    INSERT INTO public.inventory_movements (
      tenant_id, product_id, movement_type, qty_delta, unit_cost,
      expiry_date, reference_type, reference_id, reference_number, notes, created_by
    ) VALUES (
      v_po.tenant_id,
      v_poi.product_id,
      'purchase_in',
      v_qty_recv,
      v_actual_cost,
      COALESCE(v_expiry, v_poi.expiry_date),
      'purchase_order',
      v_po.id,
      v_po.po_number,
      COALESCE(NULLIF(trim(p_notes), ''), 'Penerimaan barang PO ' || v_po.po_number),
      v_uid
    );

    -- Opsional: sinkronkan harga beli nyata ke Master Barang (otomatis memicu riwayat harga!)
    IF p_update_product_cost AND v_actual_cost > 0 THEN
      UPDATE public.products
      SET current_cost_price = v_actual_cost, updated_at = now()
      WHERE id = v_poi.product_id
        AND tenant_id = v_po.tenant_id
        AND current_cost_price IS DISTINCT FROM v_actual_cost;
    END IF;

    v_total_recv_qty := v_total_recv_qty + v_qty_recv;
  END LOOP;

  IF v_total_recv_qty <= 0 THEN
    RAISE EXCEPTION 'Isi minimal 1 item dengan jumlah diterima > 0.';
  END IF;

  SELECT
    COALESCE(SUM(GREATEST(0, qty_ordered - qty_received)), 0)::INTEGER,
    COALESCE(SUM(qty_received::BIGINT * COALESCE(unit_cost_actual, unit_cost_estimated)), 0)::BIGINT
  INTO v_remaining_qty, v_received_amt
  FROM public.purchase_order_items
  WHERE purchase_order_id = v_po.id;

  v_new_status := CASE WHEN v_remaining_qty = 0 THEN 'received' ELSE 'partial' END;

  UPDATE public.purchase_orders
  SET
    status = v_new_status,
    received_amount = v_received_amt,
    invoice_proof_path = COALESCE(NULLIF(trim(p_invoice_proof_path), ''), invoice_proof_path),
    notes = CASE
      WHEN NULLIF(trim(p_notes), '') IS NOT NULL
      THEN COALESCE(notes || E'\n', '') || '[GRN] ' || trim(p_notes)
      ELSE notes
    END,
    updated_at = now()
  WHERE id = v_po.id;

  RETURN jsonb_build_object(
    'purchase_order_id', v_po.id,
    'po_number', v_po.po_number,
    'received_qty', v_total_recv_qty,
    'remaining_qty', v_remaining_qty,
    'received_amount', v_received_amt,
    'status', v_new_status
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_receive_purchase_order(UUID, JSONB, BOOLEAN, TEXT, TEXT) TO authenticated;

-- RPC 2: Penyesuaian Stok / Stock Opname / Barang Rusak
CREATE OR REPLACE FUNCTION public.rpc_record_stock_adjustment(
  p_product_id    UUID,
  p_movement_type TEXT,
  p_qty           INTEGER,
  p_unit_cost     BIGINT DEFAULT NULL,
  p_expiry_date   DATE DEFAULT NULL,
  p_notes         TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_uid           UUID := auth.uid();
  v_prod          RECORD;
  v_curr_stock    INTEGER := 0;
  v_delta         INTEGER;
  v_seq           BIGINT;
  v_ref_no        TEXT;
  v_mov_id        UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  IF p_movement_type NOT IN ('adjustment_in', 'adjustment_out', 'damage_out', 'return_out') THEN
    RAISE EXCEPTION 'Jenis penyesuaian stok tidak valid.';
  END IF;

  IF p_qty IS NULL OR p_qty <= 0 THEN
    RAISE EXCEPTION 'Jumlah penyesuaian harus lebih dari 0.';
  END IF;

  SELECT * INTO v_prod
  FROM public.products
  WHERE id = p_product_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produk tidak ditemukan.';
  END IF;

  IF NOT (app.is_super_admin() OR (app.is_tenant_admin() AND v_prod.tenant_id = app.current_tenant_id())) THEN
    RAISE EXCEPTION 'Akses ditolak untuk mengubah stok tenant ini.';
  END IF;

  SELECT COALESCE(SUM(qty_delta), 0)::INTEGER INTO v_curr_stock
  FROM public.inventory_movements
  WHERE tenant_id = v_prod.tenant_id AND product_id = v_prod.id;

  v_delta := CASE WHEN p_movement_type = 'adjustment_in' THEN p_qty ELSE -p_qty END;

  IF v_delta < 0 AND (v_curr_stock + v_delta) < 0 THEN
    RAISE EXCEPTION 'Stok saat ini (% %) tidak mencukupi untuk pengurangan sebanyak %.', v_curr_stock, v_prod.unit, p_qty;
  END IF;

  v_seq := app.next_tenant_sequence(v_prod.tenant_id, 'opn_' || to_char(app.wib_today(), 'YYYYMM'));
  v_ref_no := 'OPN-' || to_char(app.wib_today(), 'YYYYMM') || '-' || lpad(v_seq::text, 4, '0');

  INSERT INTO public.inventory_movements (
    tenant_id, product_id, movement_type, qty_delta, unit_cost,
    expiry_date, reference_type, reference_id, reference_number, notes, created_by
  ) VALUES (
    v_prod.tenant_id,
    v_prod.id,
    p_movement_type,
    v_delta,
    COALESCE(p_unit_cost, v_prod.current_cost_price),
    p_expiry_date,
    'stock_opname',
    v_prod.id,
    v_ref_no,
    COALESCE(NULLIF(trim(p_notes), ''), 'Penyesuaian stok / opname gudang'),
    v_uid
  )
  RETURNING id INTO v_mov_id;

  RETURN v_mov_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_record_stock_adjustment(UUID, TEXT, INTEGER, BIGINT, DATE, TEXT) TO authenticated;

-- RPC 3: Siapkan Packing Paket / Serah Terima Batch Surat Jalan ke Kolektor
CREATE OR REPLACE FUNCTION public.rpc_prepare_package_deliveries(
  p_subscription_ids UUID[],
  p_delivery_mode    TEXT DEFAULT 'direct',
  p_notes            TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_uid        UUID := auth.uid();
  v_sub_id     UUID;
  v_sub        RECORD;
  v_existing   RECORD;
  v_ym         TEXT := to_char(app.wib_today(), 'YYYYMM');
  v_batch_code TEXT := NULL;
  v_bast_no    TEXT;
  v_seq        BIGINT;
  v_count      INTEGER := 0;
  v_first_tid  UUID := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  IF p_delivery_mode NOT IN ('direct', 'via_collector') THEN
    RAISE EXCEPTION 'Mode penyerahan harus direct atau via_collector.';
  END IF;

  IF p_subscription_ids IS NULL OR array_length(p_subscription_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Pilih minimal 1 kontrak konsumen.';
  END IF;

  FOREACH v_sub_id IN ARRAY p_subscription_ids
  LOOP
    SELECT * INTO v_sub
    FROM public.subscriptions
    WHERE id = v_sub_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Kontrak (%) tidak ditemukan.', v_sub_id;
    END IF;

    IF NOT (app.is_super_admin() OR (app.is_tenant_admin() AND v_sub.tenant_id = app.current_tenant_id())) THEN
      RAISE EXCEPTION 'Akses ditolak untuk memproses kontrak di luar tenant Anda.';
    END IF;

    IF v_sub.status = 'cancelled' THEN
      RAISE EXCEPTION 'Kontrak % sudah dibatalkan.', v_sub.contract_number;
    END IF;

    IF v_sub.fulfillment_status = 'delivered' THEN
      CONTINUE;
    END IF;

    IF v_first_tid IS NULL THEN
      v_first_tid := v_sub.tenant_id;
      IF p_delivery_mode = 'via_collector' THEN
        v_seq := app.next_tenant_sequence(v_first_tid, 'sj_' || v_ym);
        v_batch_code := 'SJ-' || v_ym || '-' || lpad(v_seq::text, 4, '0');
      END IF;
    ELSIF v_first_tid <> v_sub.tenant_id THEN
      RAISE EXCEPTION 'Semua kontrak dalam 1 proses batch harus berasal dari tenant yang sama.';
    END IF;

    SELECT * INTO v_existing
    FROM public.package_deliveries
    WHERE subscription_id = v_sub.id
    FOR UPDATE;

    IF FOUND THEN
      UPDATE public.package_deliveries
      SET
        delivery_mode = p_delivery_mode,
        status = CASE WHEN p_delivery_mode = 'via_collector' THEN 'handed_to_collector' ELSE 'packed' END,
        batch_code = COALESCE(v_batch_code, batch_code),
        handed_to_collector_at = CASE WHEN p_delivery_mode = 'via_collector' THEN now() ELSE handed_to_collector_at END,
        notes = COALESCE(NULLIF(trim(p_notes), ''), notes),
        updated_at = now()
      WHERE id = v_existing.id;
    ELSE
      v_seq := app.next_tenant_sequence(v_sub.tenant_id, 'bast_' || v_ym);
      v_bast_no := 'BAST-' || v_ym || '-' || lpad(v_seq::text, 4, '0');

      INSERT INTO public.package_deliveries (
        tenant_id, bast_number, batch_code, subscription_id, collector_id, consumer_id,
        delivery_mode, status, packed_at, handed_to_collector_at, notes, created_by
      ) VALUES (
        v_sub.tenant_id,
        v_bast_no,
        v_batch_code,
        v_sub.id,
        v_sub.collector_id,
        v_sub.consumer_id,
        p_delivery_mode,
        CASE WHEN p_delivery_mode = 'via_collector' THEN 'handed_to_collector' ELSE 'packed' END,
        now(),
        CASE WHEN p_delivery_mode = 'via_collector' THEN now() ELSE NULL END,
        NULLIF(trim(p_notes), ''),
        v_uid
      );
    END IF;

    -- Sinkronkan status logistik pada kontrak menjadi 'procured' (Sudah Siap / Di Kolektor)
    UPDATE public.subscriptions
    SET fulfillment_status = 'procured', updated_at = now()
    WHERE id = v_sub.id AND fulfillment_status = 'pending';

    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'processed_count', v_count,
    'delivery_mode', p_delivery_mode,
    'batch_code', v_batch_code
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_prepare_package_deliveries(UUID[], TEXT, TEXT) TO authenticated;

-- RPC 4: Konfirmasi Penyerahan Paket ke Konsumen (BAST Selesai + Foto + Otomatis Potong Stok Gudang)
-- Dapat dijalankan oleh Super Admin, Tenant Admin, ATAU Kolektor untuk kontrak binaannya sendiri!
CREATE OR REPLACE FUNCTION public.rpc_confirm_package_delivery(
  p_subscription_id    UUID,
  p_recipient_name     TEXT,
  p_recipient_relation TEXT DEFAULT 'Konsumen Ybs',
  p_proof_photo_path   TEXT DEFAULT NULL,
  p_deduct_stock       BOOLEAN DEFAULT TRUE,
  p_latitude           DOUBLE PRECISION DEFAULT NULL,
  p_longitude          DOUBLE PRECISION DEFAULT NULL,
  p_notes              TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_uid         UUID := auth.uid();
  v_sub         RECORD;
  v_del         RECORD;
  v_item        RECORD;
  v_ym          TEXT := to_char(app.wib_today(), 'YYYYMM');
  v_seq         BIGINT;
  v_bast_no     TEXT;
  v_deducted    INTEGER := 0;
  v_is_allowed  BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  IF p_recipient_name IS NULL OR char_length(trim(p_recipient_name)) < 2 THEN
    RAISE EXCEPTION 'Nama penerima paket wajib diisi (minimal 2 karakter).';
  END IF;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE id = p_subscription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kontrak konsumen tidak ditemukan.';
  END IF;

  v_is_allowed := (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND v_sub.tenant_id = app.current_tenant_id())
    OR (
      app.is_collector()
      AND v_sub.tenant_id = app.current_tenant_id()
      AND v_sub.collector_id = app.current_collector_id()
    )
  );

  IF NOT v_is_allowed THEN
    RAISE EXCEPTION 'Akses ditolak untuk mengonfirmasi penyerahan kontrak ini.';
  END IF;

  IF v_sub.status = 'cancelled' THEN
    RAISE EXCEPTION 'Kontrak yang sudah dibatalkan tidak dapat diserahkan.';
  END IF;

  SELECT * INTO v_del
  FROM public.package_deliveries
  WHERE subscription_id = v_sub.id
  FOR UPDATE;

  IF NOT FOUND THEN
    v_seq := app.next_tenant_sequence(v_sub.tenant_id, 'bast_' || v_ym);
    v_bast_no := 'BAST-' || v_ym || '-' || lpad(v_seq::text, 4, '0');

    INSERT INTO public.package_deliveries (
      tenant_id, bast_number, subscription_id, collector_id, consumer_id,
      delivery_mode, status, packed_at, delivered_at, recipient_name, recipient_relation,
      proof_photo_path, delivery_latitude, delivery_longitude, notes, created_by, delivered_by
    ) VALUES (
      v_sub.tenant_id,
      v_bast_no,
      v_sub.id,
      v_sub.collector_id,
      v_sub.consumer_id,
      CASE WHEN app.is_collector() THEN 'via_collector' ELSE 'direct' END,
      'delivered',
      now(),
      now(),
      trim(p_recipient_name),
      COALESCE(NULLIF(trim(p_recipient_relation), ''), 'Konsumen Ybs'),
      NULLIF(trim(p_proof_photo_path), ''),
      p_latitude,
      p_longitude,
      NULLIF(trim(p_notes), ''),
      v_uid,
      v_uid
    )
    RETURNING * INTO v_del;
  ELSE
    v_bast_no := v_del.bast_number;
    UPDATE public.package_deliveries
    SET
      status = 'delivered',
      delivered_at = COALESCE(delivered_at, now()),
      recipient_name = trim(p_recipient_name),
      recipient_relation = COALESCE(NULLIF(trim(p_recipient_relation), ''), recipient_relation, 'Konsumen Ybs'),
      proof_photo_path = COALESCE(NULLIF(trim(p_proof_photo_path), ''), proof_photo_path),
      delivery_latitude = COALESCE(p_latitude, delivery_latitude),
      delivery_longitude = COALESCE(p_longitude, delivery_longitude),
      notes = COALESCE(NULLIF(trim(p_notes), ''), notes),
      delivered_by = v_uid,
      updated_at = now()
    WHERE id = v_del.id
    RETURNING * INTO v_del;
  END IF;

  -- Potong stok gudang otomatis 1x saja sesuai rincian subscription_items
  IF p_deduct_stock AND NOT v_del.stock_deducted THEN
    FOR v_item IN
      SELECT product_id, qty, locked_unit_cost_price
      FROM public.subscription_items
      WHERE subscription_id = v_sub.id
    LOOP
      IF v_item.qty > 0 THEN
        INSERT INTO public.inventory_movements (
          tenant_id, product_id, movement_type, qty_delta, unit_cost,
          reference_type, reference_id, reference_number, notes, created_by
        ) VALUES (
          v_sub.tenant_id,
          v_item.product_id,
          'delivery_out',
          -v_item.qty,
          v_item.locked_unit_cost_price,
          'package_delivery',
          v_del.id,
          v_bast_no,
          'Penyerahan paket kontrak ' || v_sub.contract_number || ' kepada ' || trim(p_recipient_name),
          v_uid
        );
        v_deducted := v_deducted + 1;
      END IF;
    END LOOP;

    UPDATE public.package_deliveries
    SET stock_deducted = TRUE, updated_at = now()
    WHERE id = v_del.id;
  END IF;

  -- Perbarui status pengiriman di tabel kontrak utama
  UPDATE public.subscriptions
  SET
    fulfillment_status = 'delivered',
    delivered_at = COALESCE(delivered_at, now()),
    updated_at = now()
  WHERE id = v_sub.id;

  RETURN jsonb_build_object(
    'delivery_id', v_del.id,
    'bast_number', v_bast_no,
    'subscription_id', v_sub.id,
    'contract_number', v_sub.contract_number,
    'status', 'delivered',
    'stock_items_deducted', v_deducted
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_confirm_package_delivery(
  UUID, TEXT, TEXT, TEXT, BOOLEAN, DOUBLE PRECISION, DOUBLE PRECISION, TEXT
) TO authenticated;

-- ============================================================================
-- Private Storage Bucket `logistics-proofs` (Nota Supplier & Foto BAST)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'logistics-proofs',
  'logistics-proofs',
  FALSE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET
  public = FALSE,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

DROP POLICY IF EXISTS p_logistics_proofs_select ON storage.objects;
CREATE POLICY p_logistics_proofs_select
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'logistics-proofs'
    AND (
      app.is_super_admin()
      OR (
        app.is_tenant_admin()
        AND (storage.foldername(name))[1] = app.current_tenant_id()::text
      )
      OR (
        app.is_collector()
        AND (storage.foldername(name))[1] = app.current_tenant_id()::text
        AND (storage.foldername(name))[2] = 'bast'
      )
    )
  );

DROP POLICY IF EXISTS p_logistics_proofs_insert ON storage.objects;
CREATE POLICY p_logistics_proofs_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'logistics-proofs'
    AND (
      app.is_super_admin()
      OR (
        app.is_tenant_admin()
        AND (storage.foldername(name))[1] = app.current_tenant_id()::text
      )
      OR (
        app.is_collector()
        AND (storage.foldername(name))[1] = app.current_tenant_id()::text
        AND (storage.foldername(name))[2] = 'bast'
      )
    )
  );

DROP POLICY IF EXISTS p_logistics_proofs_update ON storage.objects;
CREATE POLICY p_logistics_proofs_update
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'logistics-proofs'
    AND (
      app.is_super_admin()
      OR (
        app.is_tenant_admin()
        AND (storage.foldername(name))[1] = app.current_tenant_id()::text
      )
      OR (
        app.is_collector()
        AND (storage.foldername(name))[1] = app.current_tenant_id()::text
        AND (storage.foldername(name))[2] = 'bast'
      )
    )
  )
  WITH CHECK (
    bucket_id = 'logistics-proofs'
    AND (
      app.is_super_admin()
      OR (
        app.is_tenant_admin()
        AND (storage.foldername(name))[1] = app.current_tenant_id()::text
      )
      OR (
        app.is_collector()
        AND (storage.foldername(name))[1] = app.current_tenant_id()::text
        AND (storage.foldername(name))[2] = 'bast'
      )
    )
  );

DROP POLICY IF EXISTS p_logistics_proofs_delete ON storage.objects;
CREATE POLICY p_logistics_proofs_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'logistics-proofs'
    AND (
      app.is_super_admin()
      OR (
        app.is_tenant_admin()
        AND (storage.foldername(name))[1] = app.current_tenant_id()::text
      )
    )
  );

-- ============================================================================
-- Sinkronisasi Menu Baru ke Role Bawaan Sistem (`public.app_roles`)
-- ============================================================================
UPDATE public.app_roles
SET permissions = permissions || '{
  "logistik_pembelian": {"view": true, "create": true, "update": true, "delete": true},
  "logistik_persediaan": {"view": true, "create": true, "update": true, "delete": true},
  "logistik_penyerahan": {"view": true, "create": true, "update": true, "delete": true}
}'::jsonb
WHERE tenant_id IS NULL AND code = 'OWNER_TENANT';

UPDATE public.app_roles
SET permissions = permissions || '{
  "logistik_pembelian": {"view": true, "create": true, "update": true, "delete": false},
  "logistik_persediaan": {"view": true, "create": true, "update": true, "delete": false},
  "logistik_penyerahan": {"view": true, "create": true, "update": true, "delete": false}
}'::jsonb
WHERE tenant_id IS NULL AND code = 'ADMIN_TENANT';

UPDATE public.app_roles
SET permissions = permissions || '{
  "logistik_pembelian": {"view": false, "create": false, "update": false, "delete": false},
  "logistik_persediaan": {"view": true, "create": false, "update": false, "delete": false},
  "logistik_penyerahan": {"view": true, "create": false, "update": false, "delete": false}
}'::jsonb
WHERE tenant_id IS NULL AND code = 'STAF_KASIR_TENANT';

UPDATE public.app_roles
SET permissions = permissions || '{
  "kolektor_penyerahan": {"view": true, "create": true, "update": true, "delete": false}
}'::jsonb
WHERE tenant_id IS NULL AND code = 'KOLEKTOR_LAPANGAN';

-- ============================================================================
-- Publikasikan Tabel Logistik ke Supabase Realtime
-- ============================================================================
DO $$
DECLARE
  v_tbl TEXT;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'suppliers',
    'purchase_orders',
    'purchase_order_items',
    'inventory_movements',
    'package_deliveries'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
    END IF;
  END LOOP;
END $$;

-- Hardening: cabut hak EXECUTE dari PUBLIC & anon untuk seluruh RPC logistik
REVOKE ALL ON FUNCTION public.rpc_receive_purchase_order(UUID, JSONB, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_receive_purchase_order(UUID, JSONB, BOOLEAN, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_record_stock_adjustment(UUID, TEXT, INTEGER, BIGINT, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_record_stock_adjustment(UUID, TEXT, INTEGER, BIGINT, DATE, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_prepare_package_deliveries(UUID[], TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_prepare_package_deliveries(UUID[], TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_confirm_package_delivery(UUID, TEXT, TEXT, TEXT, BOOLEAN, DOUBLE PRECISION, DOUBLE PRECISION, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_confirm_package_delivery(UUID, TEXT, TEXT, TEXT, BOOLEAN, DOUBLE PRECISION, DOUBLE PRECISION, TEXT) TO authenticated;
