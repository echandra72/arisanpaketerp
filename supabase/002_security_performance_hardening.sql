-- ============================================================================
-- ARISAN PAKET ERP — MIGRATION 002: SECURITY & PERFORMANCE HARDENING
-- ============================================================================
-- Memperbaiki seluruh temuan Supabase Security & Performance Advisors:
--   1. [0011] Lock SET search_path pada 9 fungsi di schema app
--   2. [0028] REVOKE EXECUTE dari PUBLIC & anon pada seluruh 12 RPC SECURITY DEFINER
--             + khusus rpc_accrue_daily_late_fees hanya untuk service_role (cron)
--             + REVOKE akses tabel public dari role anon (ERP memerlukan login)
--   3. [0003] Optimasi RLS InitPlan (SELECT auth.uid()) pada public.profiles
--   4. [0006] Pisahkan policy FOR ALL -> FOR INSERT/UPDATE/DELETE pada 7 tabel
--   5. [0001] Tambah 8 index FK operasional untuk performa JOIN & reversal
-- 100% idempotent — aman dijalankan ulang kapan saja.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. LOCK search_path PADA 9 FUNGSI SCHEMA app (Fix lint 0011)
-- ----------------------------------------------------------------------------
ALTER FUNCTION app.wib_today()
  SET search_path = public, app, pg_temp;

ALTER FUNCTION app.is_service_bypass()
  SET search_path = public, app, pg_temp;

ALTER FUNCTION app.calculate_installment_late_fee(
  DATE, BIGINT, public.installment_status_enum, BIGINT, BOOLEAN, INTEGER,
  public.late_fee_type_enum, BIGINT, NUMERIC, BIGINT, DATE
)
  SET search_path = public, app, pg_temp;

ALTER FUNCTION app.tg_set_updated_at()
  SET search_path = public, app, pg_temp;

ALTER FUNCTION app.tg_subscriptions_lock_financials()
  SET search_path = public, app, pg_temp;

ALTER FUNCTION app.tg_block_mutation_immutable()
  SET search_path = public, app, pg_temp;

ALTER FUNCTION app.tg_payments_guard_mutation()
  SET search_path = public, app, pg_temp;

ALTER FUNCTION app.tg_installments_guard_mutation()
  SET search_path = public, app, pg_temp;

ALTER FUNCTION app.tg_reward_payouts_guard_mutation()
  SET search_path = public, app, pg_temp;

-- ----------------------------------------------------------------------------
-- 2. REVOKE EXECUTE FROM PUBLIC & anon PADA 12 RPC (Fix lint 0028)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.rpc_create_subscription(UUID, UUID, INTEGER, DATE, DATE, BIGINT, UUID, UUID, TEXT, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_submit_payment(UUID, BIGINT, public.payment_method_enum, TEXT, TIMESTAMPTZ, UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_verify_payment(UUID, BOOLEAN, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_reject_payment(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_reverse_payment(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_waive_installment_late_fee(UUID, BIGINT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_cancel_subscription(UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_request_reward_payout(BIGINT, UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_process_reward_payout(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_get_subscription_items_safe(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rpc_sync_my_pending_invitations() FROM PUBLIC, anon;

-- Cron harian: hanya service_role (bukan PUBLIC, anon, ataupun authenticated)
REVOKE ALL ON FUNCTION public.rpc_accrue_daily_late_fees(DATE) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.rpc_create_subscription(UUID, UUID, INTEGER, DATE, DATE, BIGINT, UUID, UUID, TEXT, TEXT, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_submit_payment(UUID, BIGINT, public.payment_method_enum, TEXT, TIMESTAMPTZ, UUID, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_verify_payment(UUID, BOOLEAN, TEXT, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_reject_payment(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_reverse_payment(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_waive_installment_late_fee(UUID, BIGINT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_cancel_subscription(UUID, TEXT, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_request_reward_payout(BIGINT, UUID, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_process_reward_payout(UUID, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_get_subscription_items_safe(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_sync_my_pending_invitations() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_accrue_daily_late_fees(DATE) TO service_role;

-- Cabut akses anon pada seluruh tabel & view di schema public (ERP khusus user login)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;

-- ----------------------------------------------------------------------------
-- 3. OPTIMASI RLS INITPLAN (SELECT auth.uid()) PADA profiles (Fix lint 0003)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS p_profiles_select ON public.profiles;
CREATE POLICY p_profiles_select ON public.profiles FOR SELECT TO authenticated
  USING (
    app.is_super_admin()
    OR id = (SELECT auth.uid())
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
  );

DROP POLICY IF EXISTS p_profiles_update_self_or_admin ON public.profiles;
CREATE POLICY p_profiles_update_self_or_admin ON public.profiles FOR UPDATE TO authenticated
  USING (
    app.is_super_admin()
    OR id = (SELECT auth.uid())
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id() AND role <> 'super_admin')
  )
  WITH CHECK (
    app.is_super_admin()
    OR id = (SELECT auth.uid())
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id() AND role <> 'super_admin')
  );

-- ----------------------------------------------------------------------------
-- 4. PISAHKAN POLICY FOR ALL -> INSERT/UPDATE/DELETE PADA 7 TABEL (Fix lint 0006)
-- ----------------------------------------------------------------------------

-- 4.1 tenants
DROP POLICY IF EXISTS p_tenants_manage ON public.tenants;
DROP POLICY IF EXISTS p_tenants_insert ON public.tenants;
DROP POLICY IF EXISTS p_tenants_update ON public.tenants;
DROP POLICY IF EXISTS p_tenants_delete ON public.tenants;
CREATE POLICY p_tenants_insert ON public.tenants FOR INSERT TO authenticated
  WITH CHECK (app.is_super_admin());
CREATE POLICY p_tenants_update ON public.tenants FOR UPDATE TO authenticated
  USING (app.is_super_admin())
  WITH CHECK (app.is_super_admin());
CREATE POLICY p_tenants_delete ON public.tenants FOR DELETE TO authenticated
  USING (app.is_super_admin());

-- 4.2 arisan_periods
DROP POLICY IF EXISTS p_arisan_periods_admin_write ON public.arisan_periods;
DROP POLICY IF EXISTS p_arisan_periods_insert ON public.arisan_periods;
DROP POLICY IF EXISTS p_arisan_periods_update ON public.arisan_periods;
DROP POLICY IF EXISTS p_arisan_periods_delete ON public.arisan_periods;
CREATE POLICY p_arisan_periods_insert ON public.arisan_periods FOR INSERT TO authenticated
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));
CREATE POLICY p_arisan_periods_update ON public.arisan_periods FOR UPDATE TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()))
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));
CREATE POLICY p_arisan_periods_delete ON public.arisan_periods FOR DELETE TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));

-- 4.3 app_settings
DROP POLICY IF EXISTS p_app_settings_admin_write ON public.app_settings;
DROP POLICY IF EXISTS p_app_settings_insert ON public.app_settings;
DROP POLICY IF EXISTS p_app_settings_update ON public.app_settings;
DROP POLICY IF EXISTS p_app_settings_delete ON public.app_settings;
CREATE POLICY p_app_settings_insert ON public.app_settings FOR INSERT TO authenticated
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));
CREATE POLICY p_app_settings_update ON public.app_settings FOR UPDATE TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()))
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));
CREATE POLICY p_app_settings_delete ON public.app_settings FOR DELETE TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));

-- 4.4 collectors
DROP POLICY IF EXISTS p_collectors_admin_write ON public.collectors;
DROP POLICY IF EXISTS p_collectors_insert ON public.collectors;
DROP POLICY IF EXISTS p_collectors_update ON public.collectors;
DROP POLICY IF EXISTS p_collectors_delete ON public.collectors;
CREATE POLICY p_collectors_insert ON public.collectors FOR INSERT TO authenticated
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));
CREATE POLICY p_collectors_update ON public.collectors FOR UPDATE TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()))
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));
CREATE POLICY p_collectors_delete ON public.collectors FOR DELETE TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));

-- 4.5 packages
DROP POLICY IF EXISTS p_packages_admin_write ON public.packages;
DROP POLICY IF EXISTS p_packages_insert ON public.packages;
DROP POLICY IF EXISTS p_packages_update ON public.packages;
DROP POLICY IF EXISTS p_packages_delete ON public.packages;
CREATE POLICY p_packages_insert ON public.packages FOR INSERT TO authenticated
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));
CREATE POLICY p_packages_update ON public.packages FOR UPDATE TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()))
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));
CREATE POLICY p_packages_delete ON public.packages FOR DELETE TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));

-- 4.6 package_items
DROP POLICY IF EXISTS p_package_items_admin_write ON public.package_items;
DROP POLICY IF EXISTS p_package_items_insert ON public.package_items;
DROP POLICY IF EXISTS p_package_items_update ON public.package_items;
DROP POLICY IF EXISTS p_package_items_delete ON public.package_items;
CREATE POLICY p_package_items_insert ON public.package_items FOR INSERT TO authenticated
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));
CREATE POLICY p_package_items_update ON public.package_items FOR UPDATE TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()))
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));
CREATE POLICY p_package_items_delete ON public.package_items FOR DELETE TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));

-- 4.7 subscriptions
DROP POLICY IF EXISTS p_subscriptions_admin_write ON public.subscriptions;
DROP POLICY IF EXISTS p_subscriptions_insert ON public.subscriptions;
DROP POLICY IF EXISTS p_subscriptions_update ON public.subscriptions;
DROP POLICY IF EXISTS p_subscriptions_delete ON public.subscriptions;
CREATE POLICY p_subscriptions_insert ON public.subscriptions FOR INSERT TO authenticated
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));
CREATE POLICY p_subscriptions_update ON public.subscriptions FOR UPDATE TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()))
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));
CREATE POLICY p_subscriptions_delete ON public.subscriptions FOR DELETE TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));

-- ----------------------------------------------------------------------------
-- 5. INDEX FK OPERASIONAL PENTING (Sebagian lint 0001)
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_app_settings_active_period     ON public.app_settings (tenant_id, active_period_id);
CREATE INDEX IF NOT EXISTS idx_profiles_tenant_collector      ON public.profiles (tenant_id, collector_id);
CREATE INDEX IF NOT EXISTS idx_profile_invitations_tenant_col ON public.profile_invitations (tenant_id, collector_id);
CREATE INDEX IF NOT EXISTS idx_fee_waivers_tenant_sub         ON public.installment_fee_waivers (tenant_id, subscription_id);
CREATE INDEX IF NOT EXISTS idx_payments_target_installment    ON public.payments (tenant_id, target_installment_id);
CREATE INDEX IF NOT EXISTS idx_reward_entries_tenant_payment  ON public.collector_reward_entries (tenant_id, payment_id);
CREATE INDEX IF NOT EXISTS idx_reward_entries_tenant_payout   ON public.collector_reward_entries (tenant_id, payout_id);
CREATE INDEX IF NOT EXISTS idx_reward_entries_tenant_ref      ON public.collector_reward_entries (tenant_id, reference_entry_id);
