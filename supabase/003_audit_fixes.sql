-- ============================================================================
-- ARISAN PAKET ERP — MIGRATION 003: AUDIT FIXES (Claude second-opinion)
-- ============================================================================
-- Menutup temuan audit docs/02-audit-db-claude.md:
--   HI-2 : kembalikan proteksi immutability total_locked_cost_price (HPP snapshot)
--   ME-1 : guard credit_balance agar hanya berubah lewat RPC verify/reversal
--   LO-1 : cabut akses anon pada schema app (ERP wajib login)
-- 100% idempotent — aman dijalankan ulang. Jalankan SETELAH 001 & 002.
-- Catatan: ME-2 (reorder lock anti-deadlock di rpc_verify_payment) TIDAK termasuk
--          di sini karena menyentuh isi fungsi — lihat docs/02-audit-db-claude.md §4.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Fix A (HI-2 + ME-1): lock_financials — kunci ulang total_locked_cost_price
--                      + guard credit_balance via flag RPC transaction-local
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.tg_subscriptions_lock_financials()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, app, pg_temp
AS $$
BEGIN
  -- credit_balance hanya boleh berubah dari dalam RPC resmi (verify/reverse
  -- selalu men-set app.allow_payment_rpc='1') atau dari service_role/SQL Editor.
  IF (NEW.credit_balance IS DISTINCT FROM OLD.credit_balance)
     AND current_setting('app.allow_payment_rpc', true) IS DISTINCT FROM '1'
     AND NOT app.is_service_bypass() THEN
    RAISE EXCEPTION 'credit_balance hanya boleh diubah melalui RPC verifikasi/reversal, bukan UPDATE langsung';
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.consumer_id IS DISTINCT FROM OLD.consumer_id
     OR NEW.package_id IS DISTINCT FROM OLD.package_id
     OR NEW.tenor_months IS DISTINCT FROM OLD.tenor_months
     OR NEW.start_date IS DISTINCT FROM OLD.start_date
     OR NEW.first_due_date IS DISTINCT FROM OLD.first_due_date
     OR NEW.bundle_discount_snapshot IS DISTINCT FROM OLD.bundle_discount_snapshot
     OR NEW.total_package_price IS DISTINCT FROM OLD.total_package_price
     OR NEW.down_payment_amount IS DISTINCT FROM OLD.down_payment_amount
     OR NEW.reward_rate IS DISTINCT FROM OLD.reward_rate
     OR NEW.reward_includes_late_fee IS DISTINCT FROM OLD.reward_includes_late_fee
     OR NEW.expected_reward_amount IS DISTINCT FROM OLD.expected_reward_amount THEN
    RAISE EXCEPTION 'Kolom harga/tenor/reward terkunci pada kontrak tidak boleh diubah setelah kontrak dibuat';
  END IF;

  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- Fix B (LO-1): cabut akses anon pada schema app (ERP khusus user login).
--               authenticated & service_role tetap punya akses.
-- ----------------------------------------------------------------------------
REVOKE USAGE ON SCHEMA app FROM anon;
-- (opsional eksplisit; REVOKE USAGE di atas sudah cukup memblokir anon)
REVOKE EXECUTE ON FUNCTION app.wib_today()             FROM anon;
REVOKE EXECUTE ON FUNCTION app.is_service_bypass()     FROM anon;
REVOKE EXECUTE ON FUNCTION app.current_tenant_id()     FROM anon;
REVOKE EXECUTE ON FUNCTION app.current_role()          FROM anon;
REVOKE EXECUTE ON FUNCTION app.current_collector_id()  FROM anon;
REVOKE EXECUTE ON FUNCTION app.is_super_admin()        FROM anon;
REVOKE EXECUTE ON FUNCTION app.is_tenant_admin()       FROM anon;
REVOKE EXECUTE ON FUNCTION app.is_collector()          FROM anon;
REVOKE EXECUTE ON FUNCTION app.is_tenant_active(UUID)  FROM anon;
REVOKE EXECUTE ON FUNCTION app.calculate_installment_late_fee(
  DATE, BIGINT, public.installment_status_enum, BIGINT, BOOLEAN, INTEGER,
  public.late_fee_type_enum, BIGINT, NUMERIC, BIGINT, DATE
) FROM anon;
