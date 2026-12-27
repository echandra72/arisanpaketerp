-- ============================================================================
-- ARISAN PAKET ERP — MIGRATION 004: FIX DEADLOCK LOCK ORDER (ME-2)
-- ============================================================================
-- Temuan audit docs/02-audit-db-claude.md (ME-2):
--   rpc_verify_payment mengunci payments -> subscriptions, sedangkan
--   rpc_cancel_subscription / rpc_reverse_payment mengunci subscriptions ->
--   payments. Urutan lock berlawanan => potensi DEADLOCK saat verifikasi &
--   pembatalan berjalan paralel pada kontrak yang sama.
--
-- Perbaikan: rpc_verify_payment kini mengambil payment TANPA lock dulu (hanya
-- untuk tahu subscription-nya), MENGUNCI kontrak lebih dulu, baru mengunci
-- payment. Urutan lock seluruh RPC menjadi seragam: subscriptions -> payments.
--
-- CREATE OR REPLACE FUNCTION mempertahankan privilege (ACL) yang sudah ada,
-- tapi REVOKE/GRANT di bawah ditulis ulang agar aman & eksplisit. Idempotent.
-- Jalankan SETELAH 001. (Sudah ikut dilebur ke 001 sebagai bagian fungsi.)
-- ============================================================================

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
  -- 1. Ambil payment TANPA lock dulu, hanya untuk tahu subscription-nya.
  SELECT * INTO v_pay
  FROM public.payments
  WHERE id = p_payment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Setoran tidak ditemukan';
  END IF;

  -- 1b. ANTI-DEADLOCK: kunci baris KONTRAK lebih dulu, baru baris PAYMENT.
  --      Urutan lock (subscriptions -> payments) kini seragam dengan
  --      rpc_cancel_subscription & rpc_reverse_payment, sehingga tidak ada
  --      siklus lock berlawanan arah yang memicu deadlock.
  PERFORM 1 FROM public.subscriptions
   WHERE tenant_id = v_pay.tenant_id AND id = v_pay.subscription_id
   FOR UPDATE;

  SELECT * INTO v_pay
  FROM public.payments
  WHERE id = p_payment_id
  FOR UPDATE;

  -- 2. Validasi RBAC & Tenant (COALESCE(..., FALSE) anti NULL 3-valued logic)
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

  -- 3. Kunci baris kontrak
  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE tenant_id = v_pay.tenant_id AND id = v_pay.subscription_id
  FOR UPDATE;

  IF v_sub.status <> 'active' THEN
    RAISE EXCEPTION 'Kontrak % tidak berstatus active (status: %)', v_sub.contract_number, v_sub.status;
  END IF;

  SELECT * INTO v_settings
  FROM public.app_settings
  WHERE tenant_id = v_pay.tenant_id;

  v_remaining_cash := v_pay.amount;
  PERFORM set_config('app.allow_installment_rpc', '1', true);
  PERFORM set_config('app.allow_payment_rpc', '1', true);

  -- 4. Alokasi FIFO ke cicilan terlama yang belum lunas (termasuk DP #0 jika ada)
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

    -- Hitung denda berbasis waktu WIB
    v_gross_fee := app.calculate_installment_late_fee(
      v_inst.due_date, v_inst.amount_due, v_inst.status, v_inst.late_fee_assessed,
      v_settings.late_fee_enabled, v_settings.grace_period_days, v_settings.late_fee_type,
      v_settings.late_fee_fixed_amount, v_settings.late_fee_rate, v_settings.late_fee_max_amount,
      v_today
    );
    v_net_fee_due := GREATEST(0, v_gross_fee - v_inst.late_fee_waived - v_inst.late_fee_paid);

    -- Opsi pembebasan denda oleh Admin saat verifikasi (auditable)
    IF p_waive_late_fee AND v_net_fee_due > 0 THEN
      INSERT INTO public.installment_fee_waivers (
        tenant_id, installment_id, subscription_id, waived_amount, reason, waived_by
      ) VALUES (
        v_pay.tenant_id, v_inst.id, v_pay.subscription_id, v_net_fee_due,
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

    -- Waterfall Prioritas 1: Denda jatuh tempo
    v_fee_alloc := LEAST(v_remaining_cash, v_net_fee_due);
    v_remaining_cash := v_remaining_cash - v_fee_alloc;

    -- Waterfall Prioritas 2: Pokok cicilan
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

  -- 5. Tangani kelebihan bayar melampaui seluruh sisa kontrak (anti salah ketik / fat-finger)
  IF v_remaining_cash > 0 THEN
    IF NOT p_allow_excess_as_credit THEN
      RAISE EXCEPTION 'Nominal setoran (Rp %) melebihi sisa seluruh tagihan kontrak sebesar Rp %. Koreksi nominal atau aktifkan p_allow_excess_as_credit=true untuk menyimpan kelebihan sebagai saldo kredit konsumen.',
        v_pay.amount, v_remaining_cash;
    END IF;
    v_unallocated_credit := v_remaining_cash;
    UPDATE public.subscriptions
    SET credit_balance = credit_balance + v_unallocated_credit
    WHERE id = v_sub.id;
  END IF;

  -- 6. Update status kontrak -> completed jika seluruh cicilan sudah paid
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

  -- 7. Finalisasi status payment -> verified
  UPDATE public.payments
  SET status                    = 'verified',
      principal_allocated       = v_total_principal,
      late_fee_allocated        = v_total_late_fee,
      unallocated_credit_amount = v_unallocated_credit,
      verified_by               = auth.uid(),
      verified_at               = now()
  WHERE id = v_pay.id;

  -- 8. Ledger Reward Kolektor: KUMULATIF EXACT ANTI-SELISIH PEMBULATAN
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
      v_pay.tenant_id,
      v_pay.collector_id,
      v_pay.subscription_id,
      v_pay.id,
      'credit',
      v_reward_delta,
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

REVOKE ALL ON FUNCTION public.rpc_verify_payment(UUID, BOOLEAN, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_verify_payment(UUID, BOOLEAN, TEXT, BOOLEAN) TO authenticated, service_role;
