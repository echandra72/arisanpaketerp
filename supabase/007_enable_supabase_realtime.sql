-- 007_enable_supabase_realtime.sql
-- Mengaktifkan publikasi Supabase Realtime (postgres_changes) secara idempoten pada 16 tabel bisnis ber-RLS.
-- Tabel internal (tenant_sequences, payment_allocations, subscription_items, profiles) sengaja tidak dipublikasikan.

DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY[
    'payments',
    'installments',
    'installment_fee_waivers',
    'subscriptions',
    'consumers',
    'collectors',
    'products',
    'product_price_history',
    'packages',
    'package_items',
    'reward_payouts',
    'collector_reward_entries',
    'app_settings',
    'arisan_periods',
    'tenants',
    'profile_invitations'
  ];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;

  FOREACH v_table IN ARRAY v_tables LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
END $$;
