-- ============================================================================
-- Migration 016: Audit-Safe Penjadwalan Ulang (Reschedule) Cicilan Konsumen
-- - Tabel audit permanen (immutable): public.installment_reschedule_logs
-- - RPC resmi: public.rpc_reschedule_installments
--   * Hanya Owner/Admin Tenant & Super Admin
--   * Cicilan berstatus 'paid' (Lunas) TERKUNCI permanen — tidak pernah diubah
--   * Hanya mengubah due_date pada cicilan 'unpaid'/'partial' + wajib alasan audit
--   * Mendukung 3 mode: 'single', 'set_day_of_month', dan 'shift_from_date'
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.installment_reschedule_logs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  subscription_id UUID NOT NULL REFERENCES public.subscriptions(id) ON DELETE CASCADE,
  installment_id  UUID NOT NULL REFERENCES public.installments(id) ON DELETE CASCADE,
  installment_no  INTEGER NOT NULL,
  old_due_date    DATE NOT NULL,
  new_due_date    DATE NOT NULL,
  mode            TEXT NOT NULL CHECK (mode IN ('single', 'set_day_of_month', 'shift_from_date')),
  reason          TEXT NOT NULL CHECK (length(trim(reason)) >= 3),
  changed_by      UUID REFERENCES auth.users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_installment_reschedule_logs_sub
  ON public.installment_reschedule_logs (tenant_id, subscription_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_installment_reschedule_logs_inst
  ON public.installment_reschedule_logs (installment_id);

ALTER TABLE public.installment_reschedule_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_installment_reschedule_logs_select ON public.installment_reschedule_logs;
CREATE POLICY p_installment_reschedule_logs_select
  ON public.installment_reschedule_logs
  FOR SELECT
  TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (
      app.is_collector()
      AND tenant_id = app.current_tenant_id()
      AND EXISTS (
        SELECT 1
        FROM public.subscriptions s
        WHERE s.id = installment_reschedule_logs.subscription_id
          AND s.tenant_id = installment_reschedule_logs.tenant_id
          AND s.collector_id = app.current_collector_id()
      )
    )
  );

-- Tidak ada policy INSERT/UPDATE/DELETE untuk authenticated: log hanya ditulis via RPC resmi (immutable).

CREATE OR REPLACE FUNCTION public.rpc_reschedule_installments(
  p_subscription_id     UUID,
  p_mode                TEXT,
  p_reason              TEXT,
  p_installment_id      UUID DEFAULT NULL,
  p_new_due_date        DATE DEFAULT NULL,
  p_day_of_month        INTEGER DEFAULT NULL,
  p_from_installment_no INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_uid           UUID := auth.uid();
  v_caller_role   public.user_role_enum := app.current_role();
  v_sub           RECORD;
  v_inst          RECORD;
  v_reason        TEXT := trim(COALESCE(p_reason, ''));
  v_target_date   DATE;
  v_month_start   DATE;
  v_month_last    INTEGER;
  v_step          INTEGER := 0;
  v_updated       INTEGER := 0;
  v_skipped_paid  INTEGER := 0;
  v_from_no       INTEGER := GREATEST(1, COALESCE(p_from_installment_no, 1));
BEGIN
  IF v_uid IS NULL AND NOT app.is_service_bypass() THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.';
  END IF;

  IF p_mode NOT IN ('single', 'set_day_of_month', 'shift_from_date') THEN
    RAISE EXCEPTION 'Mode ubah jadwal tidak valid. Gunakan single, set_day_of_month, atau shift_from_date.';
  END IF;

  IF length(v_reason) < 3 THEN
    RAISE EXCEPTION 'Alasan perubahan jadwal wajib diisi (minimal 3 karakter) untuk keperluan audit.';
  END IF;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE id = p_subscription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kontrak konsumen tidak ditemukan.';
  END IF;

  IF NOT COALESCE(
    app.is_service_bypass()
    OR v_caller_role = 'super_admin'
    OR (v_caller_role IN ('owner', 'admin') AND v_sub.tenant_id = app.current_tenant_id()),
    FALSE
  ) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Super Admin atau Owner/Admin tenant yang berhak mengubah jadwal cicilan.';
  END IF;

  IF v_sub.status <> 'active' THEN
    RAISE EXCEPTION 'Jadwal cicilan hanya dapat diubah pada kontrak berstatus Aktif.';
  END IF;

  PERFORM set_config('app.allow_installment_rpc', '1', true);

  IF p_mode = 'single' THEN
    IF p_installment_id IS NULL OR p_new_due_date IS NULL THEN
      RAISE EXCEPTION 'Pilih bulan cicilan dan tanggal jatuh tempo baru.';
    END IF;

    SELECT * INTO v_inst
    FROM public.installments
    WHERE id = p_installment_id
      AND subscription_id = v_sub.id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Baris cicilan tidak ditemukan pada kontrak ini.';
    END IF;

    IF v_inst.status = 'paid' THEN
      RAISE EXCEPTION 'Cicilan Bulan ke-% sudah Lunas dan terkunci untuk audit — tidak dapat diubah jadwalnya.', v_inst.installment_no;
    END IF;

    IF v_inst.due_date IS DISTINCT FROM p_new_due_date THEN
      UPDATE public.installments
      SET due_date = p_new_due_date,
          updated_at = now()
      WHERE id = v_inst.id;

      INSERT INTO public.installment_reschedule_logs (
        tenant_id, subscription_id, installment_id, installment_no,
        old_due_date, new_due_date, mode, reason, changed_by
      ) VALUES (
        v_sub.tenant_id, v_sub.id, v_inst.id, v_inst.installment_no,
        v_inst.due_date, p_new_due_date, p_mode, v_reason, v_uid
      );

      v_updated := 1;
    END IF;

  ELSIF p_mode = 'set_day_of_month' THEN
    IF p_day_of_month IS NULL OR p_day_of_month < 1 OR p_day_of_month > 31 THEN
      RAISE EXCEPTION 'Tanggal rutin bulanan harus antara 1 sampai 31.';
    END IF;

    FOR v_inst IN
      SELECT *
      FROM public.installments
      WHERE subscription_id = v_sub.id
        AND installment_no >= v_from_no
      ORDER BY installment_no ASC
      FOR UPDATE
    LOOP
      IF v_inst.status = 'paid' THEN
        v_skipped_paid := v_skipped_paid + 1;
        CONTINUE;
      END IF;

      v_month_start := date_trunc('month', v_inst.due_date)::DATE;
      v_month_last  := EXTRACT(DAY FROM (v_month_start + INTERVAL '1 month - 1 day'))::INTEGER;
      v_target_date := (v_month_start + (LEAST(p_day_of_month, v_month_last) - 1) * INTERVAL '1 day')::DATE;

      IF v_inst.due_date IS DISTINCT FROM v_target_date THEN
        UPDATE public.installments
        SET due_date = v_target_date,
            updated_at = now()
        WHERE id = v_inst.id;

        INSERT INTO public.installment_reschedule_logs (
          tenant_id, subscription_id, installment_id, installment_no,
          old_due_date, new_due_date, mode, reason, changed_by
        ) VALUES (
          v_sub.tenant_id, v_sub.id, v_inst.id, v_inst.installment_no,
          v_inst.due_date, v_target_date, p_mode, v_reason, v_uid
        );

        v_updated := v_updated + 1;
      END IF;
    END LOOP;

  ELSIF p_mode = 'shift_from_date' THEN
    IF p_new_due_date IS NULL THEN
      RAISE EXCEPTION 'Tanggal jatuh tempo awal baru wajib diisi.';
    END IF;

    FOR v_inst IN
      SELECT *
      FROM public.installments
      WHERE subscription_id = v_sub.id
        AND installment_no >= v_from_no
      ORDER BY installment_no ASC
      FOR UPDATE
    LOOP
      IF v_inst.status = 'paid' THEN
        v_skipped_paid := v_skipped_paid + 1;
        CONTINUE;
      END IF;

      v_target_date := (p_new_due_date + (v_step || ' months')::INTERVAL)::DATE;
      v_step := v_step + 1;

      IF v_inst.due_date IS DISTINCT FROM v_target_date THEN
        UPDATE public.installments
        SET due_date = v_target_date,
            updated_at = now()
        WHERE id = v_inst.id;

        INSERT INTO public.installment_reschedule_logs (
          tenant_id, subscription_id, installment_id, installment_no,
          old_due_date, new_due_date, mode, reason, changed_by
        ) VALUES (
          v_sub.tenant_id, v_sub.id, v_inst.id, v_inst.installment_no,
          v_inst.due_date, v_target_date, p_mode, v_reason, v_uid
        );

        v_updated := v_updated + 1;
      END IF;
    END LOOP;
  END IF;

  IF v_updated = 0 THEN
    RAISE EXCEPTION 'Tidak ada jadwal cicilan belum lunas yang berubah. Periksa kembali tanggal yang dipilih.';
  END IF;

  RETURN jsonb_build_object(
    'subscription_id',    v_sub.id,
    'contract_number',    v_sub.contract_number,
    'mode',               p_mode,
    'updated_count',      v_updated,
    'skipped_paid_count', v_skipped_paid,
    'reason',             v_reason
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_reschedule_installments(UUID, TEXT, TEXT, UUID, DATE, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_reschedule_installments(UUID, TEXT, TEXT, UUID, DATE, INTEGER, INTEGER) TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'installment_reschedule_logs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.installment_reschedule_logs;
  END IF;
END $$;
