-- =============================================================================
-- Migrasi 018 — ME-4a: Refund credit_balance + Ledger Mutasi Kredit
-- Arsitek: Claude · 2026-12-28 · Basis: docs/05-spec-me3-me4-claude.md Bagian 3
--
-- URUTAN WAJIB: jalankan 017 lebih dulu, baru 018.
--
-- 018 menulis-ulang rpc_verify_payment & rpc_reverse_payment sebagai SUPERSET
-- (perubahan ME-3 dari 017 TETAP ADA + tambahan tulis ledger ME-4). Versi di
-- file inilah yang berlaku final.
--
-- Isi 018:
--   1. Enum credit_movement_type_enum + refund_method_enum
--   2. Tabel subscription_credit_movements (append-only) + RLS + GRANT
--   3. rpc_verify_payment  (superset: ME-3 payment_id + ME-4 credit_in)
--   4. rpc_reverse_payment (superset: ME-3 waiver rollback + ME-4 credit_reversed)
--   5. rpc_cancel_subscription (ME-4: nolkan kredit yatim saat batal)
--   6. rpc_refund_credit_balance (RPC baru)
--
-- ME-4b (apply kredit ke kontrak lain) SENGAJA TIDAK diimplementasikan.
--
-- Verifikasi:
--   SELECT SUM(amount) FROM public.subscription_credit_movements WHERE subscription_id = '<id>';
--   -- harus == subscriptions.credit_balance untuk kontrak itu.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Enum
-- -----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.credit_movement_type_enum AS ENUM
    ('credit_in', 'credit_reversed', 'refund_out', 'apply_out', 'adjustment');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.refund_method_enum AS ENUM ('cash', 'transfer', 'qris', 'other');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- -----------------------------------------------------------------------------
-- 2. Tabel ledger mutasi kredit (append-only)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_credit_movements (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  subscription_id        UUID NOT NULL,
  payment_id             UUID,                 -- sumber untuk credit_in / credit_reversed
  target_subscription_id UUID,                 -- untuk apply_out (masa depan)
  movement_type          public.credit_movement_type_enum NOT NULL,
  amount                 BIGINT NOT NULL,       -- + masuk, - keluar
  refund_method          public.refund_method_enum,
  proof_path             TEXT,
  reason                 TEXT,
  idempotency_key        TEXT,
  created_by             UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_credit_mov_tenant_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_credit_mov_subscription
    FOREIGN KEY (tenant_id, subscription_id) REFERENCES public.subscriptions(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_credit_mov_payment
    FOREIGN KEY (tenant_id, payment_id) REFERENCES public.payments(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_credit_mov_sign CHECK (
    (movement_type = 'credit_in'       AND amount > 0 AND payment_id IS NOT NULL) OR
    (movement_type = 'credit_reversed' AND amount < 0) OR
    (movement_type = 'refund_out'      AND amount < 0) OR
    (movement_type = 'apply_out'       AND amount < 0) OR
    (movement_type = 'adjustment'      AND amount <> 0)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_credit_mov_idempotency
  ON public.subscription_credit_movements (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_credit_mov_tenant_sub
  ON public.subscription_credit_movements (tenant_id, subscription_id, created_at DESC);

-- Append-only: koreksi dilakukan dengan baris baru, bukan UPDATE/DELETE.
DROP TRIGGER IF EXISTS trg_credit_mov_immutable ON public.subscription_credit_movements;
CREATE TRIGGER trg_credit_mov_immutable BEFORE UPDATE OR DELETE ON public.subscription_credit_movements
  FOR EACH ROW EXECUTE FUNCTION app.tg_block_mutation_immutable();

ALTER TABLE public.subscription_credit_movements ENABLE ROW LEVEL SECURITY;

-- RLS SELECT: Owner/Admin/Super Admin tenant; Kolektor hanya kontrak binaannya.
-- Tabel ini TIDAK memuat kolom HPP. TANPA policy write → hanya RPC yang menulis.
DROP POLICY IF EXISTS p_credit_mov_select ON public.subscription_credit_movements;
CREATE POLICY p_credit_mov_select ON public.subscription_credit_movements FOR SELECT TO authenticated
USING (
  app.is_super_admin()
  OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
  OR EXISTS (
       SELECT 1 FROM public.subscriptions s
       WHERE s.tenant_id = subscription_credit_movements.tenant_id
         AND s.id = subscription_credit_movements.subscription_id
         AND s.collector_id = app.current_collector_id()
     )
);

GRANT SELECT ON public.subscription_credit_movements TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. rpc_verify_payment — SUPERSET (ME-3 payment_id + ME-4 credit_in ledger)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_verify_payment(
  p_payment_id             UUID,
  p_waive_late_fee         BOOLEAN DEFAULT FALSE,
  p_waive_reason           TEXT DEFAULT NULL,
  p_allow_excess_as_credit BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role         public.user_role_enum := app.current_role();
  v_pay                 RECORD;
  v_sub                 RECORD;
  v_settings            RECORD;
  v_inst                RECORD;
  v_today               DATE := app.wib_today();
  v_remaining_cash      BIGINT;
  v_total_principal     BIGINT := 0;
  v_total_late_fee      BIGINT := 0;
  v_unallocated_credit  BIGINT := 0;
  v_gross_fee           BIGINT;
  v_net_fee_due         BIGINT;
  v_fee_alloc           BIGINT;
  v_principal_due       BIGINT;
  v_principal_alloc     BIGINT;
  v_new_amount_paid     BIGINT;
  v_new_status          public.installment_status_enum;
  v_unpaid_count        INTEGER;
  v_cum_verified_base   BIGINT;
  v_already_credited    BIGINT;
  v_target_cum_reward   BIGINT;
  v_reward_delta        BIGINT := 0;
  v_sub_status          public.subscription_status_enum;
BEGIN
  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Setoran tidak ditemukan';
  END IF;

  -- ANTI-DEADLOCK: kunci baris KONTRAK lebih dulu, baru baris PAYMENT.
  PERFORM 1 FROM public.subscriptions
   WHERE tenant_id = v_pay.tenant_id AND id = v_pay.subscription_id
   FOR UPDATE;

  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;

  IF NOT COALESCE(
    app.is_service_bypass()
    OR v_caller_role = 'super_admin'
    OR (v_caller_role IN ('owner', 'admin') AND v_pay.tenant_id = app.current_tenant_id()),
    FALSE
  ) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Owner/Admin tenant yang berhak memverifikasi setoran';
  END IF;

  IF NOT app.is_tenant_active(v_pay.tenant_id) THEN
    RAISE EXCEPTION 'Tenant tidak aktif';
  END IF;

  IF v_pay.status <> 'pending' THEN
    RAISE EXCEPTION 'Setoran % tidak berstatus pending (status saat ini: %)', v_pay.receipt_number, v_pay.status;
  END IF;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE tenant_id = v_pay.tenant_id AND id = v_pay.subscription_id
  FOR UPDATE;

  IF v_sub.status <> 'active' THEN
    RAISE EXCEPTION 'Kontrak % tidak berstatus active (status: %)', v_sub.contract_number, v_sub.status;
  END IF;

  SELECT * INTO v_settings FROM public.app_settings WHERE tenant_id = v_pay.tenant_id;

  v_remaining_cash := v_pay.amount;
  PERFORM set_config('app.allow_installment_rpc', '1', true);
  PERFORM set_config('app.allow_payment_rpc', '1', true);

  FOR v_inst IN
    SELECT *
    FROM public.installments
    WHERE tenant_id = v_pay.tenant_id
      AND subscription_id = v_pay.subscription_id
      AND status IN ('unpaid', 'partial')
    ORDER BY installment_no ASC
    FOR UPDATE
  LOOP
    EXIT WHEN v_remaining_cash <= 0;

    v_gross_fee := app.calculate_installment_late_fee(
      v_inst.due_date, v_inst.amount_due, v_inst.status, v_inst.late_fee_assessed,
      v_settings.late_fee_enabled, v_settings.grace_period_days, v_settings.late_fee_type,
      v_settings.late_fee_fixed_amount, v_settings.late_fee_rate, v_settings.late_fee_max_amount,
      v_today
    );
    v_net_fee_due := GREATEST(0, v_gross_fee - v_inst.late_fee_waived - v_inst.late_fee_paid);

    IF p_waive_late_fee AND v_net_fee_due > 0 THEN
      -- ME-3: payment_id = v_pay.id
      INSERT INTO public.installment_fee_waivers (
        tenant_id, installment_id, subscription_id, payment_id, waived_amount, reason, waived_by
      ) VALUES (
        v_pay.tenant_id, v_inst.id, v_pay.subscription_id, v_pay.id, v_net_fee_due,
        COALESCE(NULLIF(trim(p_waive_reason), ''), 'Pembebasan denda saat verifikasi setoran ' || v_pay.receipt_number),
        auth.uid()
      );

      UPDATE public.installments
      SET late_fee_assessed = GREATEST(late_fee_assessed, v_gross_fee),
          late_fee_waived   = late_fee_waived + v_net_fee_due
      WHERE id = v_inst.id;

      v_inst.late_fee_assessed := GREATEST(v_inst.late_fee_assessed, v_gross_fee);
      v_inst.late_fee_waived   := v_inst.late_fee_waived + v_net_fee_due;
      v_net_fee_due            := 0;
    END IF;

    v_fee_alloc := LEAST(v_remaining_cash, v_net_fee_due);
    v_remaining_cash := v_remaining_cash - v_fee_alloc;

    v_principal_due   := v_inst.amount_due - v_inst.amount_paid;
    v_principal_alloc := LEAST(v_remaining_cash, v_principal_due);
    v_remaining_cash  := v_remaining_cash - v_principal_alloc;

    IF (v_fee_alloc + v_principal_alloc) > 0 THEN
      INSERT INTO public.payment_allocations (
        tenant_id, payment_id, subscription_id, installment_id,
        principal_allocated, late_fee_allocated
      ) VALUES (
        v_pay.tenant_id, v_pay.id, v_pay.subscription_id, v_inst.id,
        v_principal_alloc, v_fee_alloc
      );

      v_new_amount_paid := v_inst.amount_paid + v_principal_alloc;
      v_new_status := CASE
        WHEN v_new_amount_paid = v_inst.amount_due THEN 'paid'::public.installment_status_enum
        WHEN v_new_amount_paid > 0                 THEN 'partial'::public.installment_status_enum
        ELSE 'unpaid'::public.installment_status_enum
      END;

      UPDATE public.installments
      SET amount_paid       = v_new_amount_paid,
          late_fee_paid     = late_fee_paid + v_fee_alloc,
          late_fee_assessed = CASE
                                WHEN v_new_status = 'paid' OR v_fee_alloc > 0
                                  THEN GREATEST(late_fee_assessed, v_gross_fee)
                                ELSE late_fee_assessed
                              END,
          status            = v_new_status,
          paid_at           = CASE WHEN v_new_status = 'paid' THEN now() ELSE paid_at END
      WHERE id = v_inst.id;

      v_total_principal := v_total_principal + v_principal_alloc;
      v_total_late_fee  := v_total_late_fee + v_fee_alloc;
    END IF;
  END LOOP;

  -- 5. Kelebihan bayar -> saldo kredit
  IF v_remaining_cash > 0 THEN
    IF NOT p_allow_excess_as_credit THEN
      RAISE EXCEPTION 'Nominal setoran (Rp %) melebihi sisa seluruh tagihan kontrak sebesar Rp %. Koreksi nominal atau aktifkan p_allow_excess_as_credit=true untuk menyimpan kelebihan sebagai saldo kredit konsumen.',
        v_pay.amount, v_remaining_cash;
    END IF;
    v_unallocated_credit := v_remaining_cash;
    UPDATE public.subscriptions
    SET credit_balance = credit_balance + v_unallocated_credit
    WHERE id = v_sub.id;

    -- >>> ME-4: catat mutasi kredit masuk ke ledger <<<
    INSERT INTO public.subscription_credit_movements
      (tenant_id, subscription_id, payment_id, movement_type, amount, reason, created_by)
    VALUES (v_pay.tenant_id, v_sub.id, v_pay.id, 'credit_in', v_unallocated_credit,
            'Kelebihan bayar setoran ' || v_pay.receipt_number, auth.uid());
  END IF;

  SELECT count(*) INTO v_unpaid_count
  FROM public.installments
  WHERE tenant_id = v_pay.tenant_id
    AND subscription_id = v_pay.subscription_id
    AND status <> 'paid';

  v_sub_status := v_sub.status;
  IF v_unpaid_count = 0 THEN
    v_sub_status := 'completed';
    UPDATE public.subscriptions
    SET status = 'completed', completed_at = now()
    WHERE id = v_sub.id;
  END IF;

  UPDATE public.payments
  SET status                    = 'verified',
      principal_allocated       = v_total_principal,
      late_fee_allocated        = v_total_late_fee,
      unallocated_credit_amount = v_unallocated_credit,
      verified_by               = auth.uid(),
      verified_at               = now()
  WHERE id = v_pay.id;

  -- 8. Ledger Reward Kolektor: kumulatif exact
  SELECT COALESCE(SUM(
    CASE
      WHEN v_sub.reward_includes_late_fee THEN pa.principal_allocated + pa.late_fee_allocated
      ELSE pa.principal_allocated
    END
  ), 0)
  INTO v_cum_verified_base
  FROM public.payment_allocations pa
  WHERE pa.tenant_id = v_pay.tenant_id
    AND pa.subscription_id = v_pay.subscription_id
    AND pa.reversed_at IS NULL;

  SELECT COALESCE(SUM(cre.amount), 0)
  INTO v_already_credited
  FROM public.collector_reward_entries cre
  WHERE cre.tenant_id = v_pay.tenant_id
    AND cre.subscription_id = v_pay.subscription_id
    AND cre.entry_type IN ('credit', 'reversal');

  v_target_cum_reward := ROUND(v_cum_verified_base::NUMERIC * v_sub.reward_rate)::BIGINT;
  v_reward_delta      := GREATEST(0, v_target_cum_reward - v_already_credited);

  IF v_reward_delta > 0 THEN
    INSERT INTO public.collector_reward_entries (
      tenant_id, collector_id, subscription_id, payment_id,
      entry_type, amount, base_amount, reward_rate_applied, notes, created_by
    ) VALUES (
      v_pay.tenant_id, v_pay.collector_id, v_pay.subscription_id, v_pay.id,
      'credit', v_reward_delta,
      CASE WHEN v_sub.reward_includes_late_fee THEN v_total_principal + v_total_late_fee ELSE v_total_principal END,
      v_sub.reward_rate,
      'Reward terverifikasi dari setoran ' || v_pay.receipt_number,
      auth.uid()
    );
  END IF;

  RETURN jsonb_build_object(
    'payment_id',                v_pay.id,
    'receipt_number',            v_pay.receipt_number,
    'status',                    'verified',
    'principal_allocated',       v_total_principal,
    'late_fee_allocated',        v_total_late_fee,
    'unallocated_credit_amount', v_unallocated_credit,
    'reward_credited',           v_reward_delta,
    'subscription_status',       v_sub_status
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. rpc_reverse_payment — SUPERSET (ME-3 waiver rollback + ME-4 credit_reversed)
--    Juga memuat perbaikan urutan set_config (vs 001).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_reverse_payment(
  p_payment_id UUID,
  p_reason     TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role      public.user_role_enum := app.current_role();
  v_pay              RECORD;
  v_sub              RECORD;
  v_alloc            RECORD;
  v_inst             RECORD;
  v_credit_entry     RECORD;
  v_new_amount_paid  BIGINT;
  v_new_fee_paid     BIGINT;
  v_new_status       public.installment_status_enum;
  v_reversed_reward  BIGINT := 0;
  v_waiver           RECORD;          -- ME-3
  v_waivers_reversed BIGINT := 0;    -- ME-3
BEGIN
  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'Alasan reversal (p_reason) wajib diisi';
  END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Setoran tidak ditemukan';
  END IF;

  IF NOT COALESCE(
    app.is_service_bypass()
    OR v_caller_role = 'super_admin'
    OR (v_caller_role IN ('owner', 'admin') AND v_pay.tenant_id = app.current_tenant_id()),
    FALSE
  ) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Owner/Admin tenant yang berhak membalikkan (reverse) setoran';
  END IF;

  IF v_pay.status <> 'verified' THEN
    RAISE EXCEPTION 'Hanya setoran berstatus verified yang dapat di-reverse (status saat ini: %)', v_pay.status;
  END IF;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE tenant_id = v_pay.tenant_id AND id = v_pay.subscription_id
  FOR UPDATE;

  IF v_sub.fulfillment_status = 'delivered' THEN
    RAISE EXCEPTION 'Setoran pada kontrak yang paketnya sudah dikirim (delivered) tidak dapat di-reverse secara otomatis';
  END IF;

  -- Set flag RPC SEBELUM mengubah credit_balance (perbaikan urutan vs 001).
  PERFORM set_config('app.allow_installment_rpc', '1', true);
  PERFORM set_config('app.allow_payment_rpc', '1', true);

  -- Cek saldo kredit overpayment sebelum ditarik balik
  IF v_pay.unallocated_credit_amount > 0 THEN
    IF v_sub.credit_balance < v_pay.unallocated_credit_amount THEN
      RAISE EXCEPTION 'Saldo kredit konsumen (Rp %) lebih kecil dari kelebihan bayar yang akan di-reverse (Rp %)',
        v_sub.credit_balance, v_pay.unallocated_credit_amount;
    END IF;
    UPDATE public.subscriptions
    SET credit_balance = credit_balance - v_pay.unallocated_credit_amount
    WHERE id = v_sub.id;

    -- >>> ME-4: catat mutasi kredit dibalik ke ledger <<<
    INSERT INTO public.subscription_credit_movements
      (tenant_id, subscription_id, payment_id, movement_type, amount, reason, created_by)
    VALUES (v_pay.tenant_id, v_sub.id, v_pay.id, 'credit_reversed', -v_pay.unallocated_credit_amount,
            'Reversal kelebihan bayar ' || v_pay.receipt_number, auth.uid());
  END IF;

  -- Kembalikan setiap alokasi cicilan
  FOR v_alloc IN
    SELECT *
    FROM public.payment_allocations
    WHERE tenant_id = v_pay.tenant_id
      AND payment_id = v_pay.id
      AND reversed_at IS NULL
    ORDER BY id DESC
    FOR UPDATE
  LOOP
    SELECT * INTO v_inst
    FROM public.installments
    WHERE tenant_id = v_pay.tenant_id AND id = v_alloc.installment_id
    FOR UPDATE;

    v_new_amount_paid := GREATEST(0, v_inst.amount_paid - v_alloc.principal_allocated);
    v_new_fee_paid    := GREATEST(0, v_inst.late_fee_paid - v_alloc.late_fee_allocated);
    v_new_status := CASE
      WHEN v_new_amount_paid = v_inst.amount_due THEN 'paid'::public.installment_status_enum
      WHEN v_new_amount_paid > 0                 THEN 'partial'::public.installment_status_enum
      ELSE 'unpaid'::public.installment_status_enum
    END;

    UPDATE public.installments
    SET amount_paid   = v_new_amount_paid,
        late_fee_paid = v_new_fee_paid,
        status        = v_new_status,
        paid_at       = CASE WHEN v_new_status = 'paid' THEN paid_at ELSE NULL END
    WHERE id = v_inst.id;

    UPDATE public.payment_allocations
    SET reversed_at = now()
    WHERE id = v_alloc.id;
  END LOOP;

  -- ME-3: Rollback keringanan denda (waiver) yang DIPICU oleh setoran ini saja.
  FOR v_waiver IN
    SELECT * FROM public.installment_fee_waivers
    WHERE tenant_id = v_pay.tenant_id
      AND payment_id = v_pay.id
      AND reversed_at IS NULL
    FOR UPDATE
  LOOP
    UPDATE public.installments
    SET late_fee_waived = GREATEST(0, late_fee_waived - v_waiver.waived_amount)
    WHERE tenant_id = v_pay.tenant_id AND id = v_waiver.installment_id;

    UPDATE public.installment_fee_waivers
    SET reversed_at     = now(),
        reversed_by     = auth.uid(),
        reversal_reason = 'Dibatalkan oleh reversal setoran ' || v_pay.receipt_number || ': ' || trim(p_reason)
    WHERE id = v_waiver.id;

    v_waivers_reversed := v_waivers_reversed + v_waiver.waived_amount;
  END LOOP;

  IF v_sub.status = 'completed' AND EXISTS (
    SELECT 1 FROM public.installments
    WHERE tenant_id = v_pay.tenant_id
      AND subscription_id = v_sub.id
      AND status <> 'paid'
  ) THEN
    UPDATE public.subscriptions
    SET status = 'active', completed_at = NULL
    WHERE id = v_sub.id;
  END IF;

  UPDATE public.payments
  SET status          = 'reversed',
      reversed_by     = auth.uid(),
      reversed_at     = now(),
      reversal_reason = trim(p_reason)
  WHERE id = v_pay.id;

  SELECT * INTO v_credit_entry
  FROM public.collector_reward_entries
  WHERE tenant_id = v_pay.tenant_id
    AND payment_id = v_pay.id
    AND entry_type = 'credit'
  LIMIT 1;

  IF FOUND AND NOT EXISTS (
    SELECT 1 FROM public.collector_reward_entries
    WHERE reference_entry_id = v_credit_entry.id AND entry_type = 'reversal'
  ) THEN
    INSERT INTO public.collector_reward_entries (
      tenant_id, collector_id, subscription_id, payment_id, reference_entry_id,
      entry_type, amount, base_amount, reward_rate_applied, notes, created_by
    ) VALUES (
      v_credit_entry.tenant_id, v_credit_entry.collector_id, v_credit_entry.subscription_id,
      v_credit_entry.payment_id, v_credit_entry.id,
      'reversal', -v_credit_entry.amount, v_credit_entry.base_amount, v_credit_entry.reward_rate_applied,
      'Reversal setoran ' || v_pay.receipt_number || ': ' || trim(p_reason),
      auth.uid()
    );
    v_reversed_reward := v_credit_entry.amount;
  END IF;

  RETURN jsonb_build_object(
    'payment_id',               v_pay.id,
    'receipt_number',           v_pay.receipt_number,
    'status',                   'reversed',
    'reward_reversed',          v_reversed_reward,
    'late_fee_waiver_reversed', v_waivers_reversed,   -- ME-3
    'reason',                   trim(p_reason)
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. rpc_cancel_subscription — ME-4: nolkan kredit yatim saat kontrak dibatalkan
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_cancel_subscription(
  p_subscription_id UUID,
  p_reason          TEXT,
  p_reverse_rewards BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role           public.user_role_enum := app.current_role();
  v_sub                   RECORD;
  v_credit                RECORD;
  v_total_reversed_reward BIGINT := 0;
  v_rejected_pending      INTEGER := 0;
  v_credit_zeroed         BIGINT := 0;   -- ME-4
BEGIN
  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'Alasan pembatalan kontrak wajib diisi';
  END IF;

  SELECT * INTO v_sub FROM public.subscriptions WHERE id = p_subscription_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kontrak tidak ditemukan';
  END IF;

  IF NOT COALESCE(
    app.is_service_bypass()
    OR v_caller_role = 'super_admin'
    OR (v_caller_role IN ('owner', 'admin') AND v_sub.tenant_id = app.current_tenant_id()),
    FALSE
  ) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Owner/Admin tenant yang berhak membatalkan kontrak';
  END IF;

  IF v_sub.status = 'cancelled' THEN
    RAISE EXCEPTION 'Kontrak % sudah dibatalkan sebelumnya', v_sub.contract_number;
  END IF;
  IF v_sub.fulfillment_status = 'delivered' THEN
    RAISE EXCEPTION 'Kontrak % tidak dapat dibatalkan karena paket sudah dikirim (delivered)', v_sub.contract_number;
  END IF;

  -- Tolak otomatis semua setoran pending pada kontrak ini
  PERFORM set_config('app.allow_payment_rpc', '1', true);
  WITH rej AS (
    UPDATE public.payments
    SET status           = 'rejected',
        rejected_by      = auth.uid(),
        rejected_at      = now(),
        rejection_reason = 'Otomatis ditolak karena kontrak dibatalkan: ' || trim(p_reason)
    WHERE tenant_id = v_sub.tenant_id
      AND subscription_id = v_sub.id
      AND status = 'pending'
    RETURNING id
  )
  SELECT count(*) INTO v_rejected_pending FROM rej;

  UPDATE public.subscriptions
  SET status              = 'cancelled',
      cancelled_at        = now(),
      cancellation_reason = trim(p_reason)
  WHERE id = v_sub.id;

  -- >>> ME-4: nolkan saldo kredit yang tersisa (jadi kewajiban refund manual,
  --     tercatat sebagai 'adjustment' agar SUM(movements) = credit_balance). <<<
  IF v_sub.credit_balance > 0 THEN
    INSERT INTO public.subscription_credit_movements
      (tenant_id, subscription_id, movement_type, amount, reason, created_by)
    VALUES (v_sub.tenant_id, v_sub.id, 'adjustment', -v_sub.credit_balance,
            'Kredit dinolkan karena pembatalan kontrak ' || v_sub.contract_number || ': ' || trim(p_reason),
            auth.uid());
    v_credit_zeroed := v_sub.credit_balance;
    UPDATE public.subscriptions SET credit_balance = 0 WHERE id = v_sub.id;
  END IF;

  -- Reverse seluruh kredit reward yang belum pernah di-reverse
  IF p_reverse_rewards THEN
    FOR v_credit IN
      SELECT c.*
      FROM public.collector_reward_entries c
      WHERE c.tenant_id = v_sub.tenant_id
        AND c.subscription_id = v_sub.id
        AND c.entry_type = 'credit'
        AND NOT EXISTS (
          SELECT 1 FROM public.collector_reward_entries r
          WHERE r.reference_entry_id = c.id AND r.entry_type = 'reversal'
        )
    LOOP
      INSERT INTO public.collector_reward_entries (
        tenant_id, collector_id, subscription_id, payment_id, reference_entry_id,
        entry_type, amount, base_amount, reward_rate_applied, notes, created_by
      ) VALUES (
        v_credit.tenant_id, v_credit.collector_id, v_credit.subscription_id, v_credit.payment_id, v_credit.id,
        'reversal', -v_credit.amount, v_credit.base_amount, v_credit.reward_rate_applied,
        'Reversal otomatis pembatalan kontrak ' || v_sub.contract_number || ': ' || trim(p_reason),
        auth.uid()
      );
      v_total_reversed_reward := v_total_reversed_reward + v_credit.amount;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'subscription_id',         v_sub.id,
    'contract_number',         v_sub.contract_number,
    'status',                  'cancelled',
    'rejected_pending_count',  v_rejected_pending,
    'total_reward_reversed',   v_total_reversed_reward,
    'credit_zeroed',           v_credit_zeroed   -- ME-4
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. rpc_refund_credit_balance — RPC BARU (refund saldo kredit konsumen)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rpc_refund_credit_balance(
  p_subscription_id UUID,
  p_amount          BIGINT,
  p_refund_method   public.refund_method_enum DEFAULT 'transfer',
  p_proof_path      TEXT  DEFAULT NULL,
  p_reason          TEXT  DEFAULT NULL,
  p_idempotency_key TEXT  DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role public.user_role_enum := app.current_role();
  v_sub         RECORD;
  v_exist       RECORD;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Nominal refund harus > 0';
  END IF;

  SELECT * INTO v_sub FROM public.subscriptions WHERE id = p_subscription_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kontrak tidak ditemukan';
  END IF;

  IF NOT COALESCE(
    app.is_service_bypass()
    OR v_caller_role = 'super_admin'
    OR (v_caller_role IN ('owner', 'admin') AND v_sub.tenant_id = app.current_tenant_id()),
    FALSE
  ) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Owner/Admin tenant yang berhak me-refund saldo kredit';
  END IF;

  -- Idempotensi (scoped ke tenant kontrak): kembalikan hasil lama bila key sudah dipakai
  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT * INTO v_exist FROM public.subscription_credit_movements
    WHERE tenant_id = v_sub.tenant_id AND idempotency_key = trim(p_idempotency_key) LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('status', 'already_processed', 'movement_id', v_exist.id, 'amount', -v_exist.amount);
    END IF;
  END IF;

  IF p_amount > v_sub.credit_balance THEN
    RAISE EXCEPTION 'Refund (Rp %) melebihi saldo kredit konsumen (Rp %)', p_amount, v_sub.credit_balance;
  END IF;
  IF p_refund_method <> 'cash' AND (p_proof_path IS NULL OR length(trim(p_proof_path)) = 0) THEN
    RAISE EXCEPTION 'Metode non-tunai wajib melampirkan bukti transfer';
  END IF;

  PERFORM set_config('app.allow_payment_rpc', '1', true);   -- lewati guard credit_balance
  UPDATE public.subscriptions SET credit_balance = credit_balance - p_amount WHERE id = v_sub.id;

  INSERT INTO public.subscription_credit_movements
    (tenant_id, subscription_id, movement_type, amount, refund_method, proof_path, reason, idempotency_key, created_by)
  VALUES (v_sub.tenant_id, v_sub.id, 'refund_out', -p_amount, p_refund_method, NULLIF(trim(p_proof_path), ''),
          COALESCE(NULLIF(trim(p_reason), ''), 'Refund saldo kredit konsumen'),
          NULLIF(trim(p_idempotency_key), ''), auth.uid());

  RETURN jsonb_build_object(
    'status',               'refunded',
    'subscription_id',      v_sub.id,
    'amount',               p_amount,
    'credit_balance_after', v_sub.credit_balance - p_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_refund_credit_balance(UUID, BIGINT, public.refund_method_enum, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_refund_credit_balance(UUID, BIGINT, public.refund_method_enum, TEXT, TEXT, TEXT) TO authenticated, service_role;
