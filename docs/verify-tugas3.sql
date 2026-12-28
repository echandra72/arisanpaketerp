-- =============================================================================
-- Verifikasi & Rollback Tugas 3 (ME-3 & ME-4)
-- Jalankan di SQL Editor project ARISAN-PAKET (bukan SPBU-BO-ERP).
-- =============================================================================

-- #############################################################################
-- LANGKAH 0 — SNAPSHOT ROLLBACK (jalankan SEBELUM apply, SIMPAN hasilnya)
--   Simpan 3 output ini ke file teks. Jika perlu rollback, jalankan kembali
--   teks CREATE OR REPLACE FUNCTION ... yang tersimpan ini.
-- #############################################################################
SELECT pg_get_functiondef('public.rpc_verify_payment(uuid,boolean,text,boolean)'::regprocedure);
SELECT pg_get_functiondef('public.rpc_reverse_payment(uuid,text)'::regprocedure);
SELECT pg_get_functiondef('public.rpc_cancel_subscription(uuid,text,boolean)'::regprocedure);


-- #############################################################################
-- LANGKAH VERIFIKASI — jalankan SETELAH apply 017 lalu 018
-- #############################################################################

-- V1. Kolom baru pada installment_fee_waivers (harus 4 baris)
SELECT column_name
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'installment_fee_waivers'
  AND column_name IN ('payment_id','reversed_at','reversed_by','reversal_reason')
ORDER BY column_name;

-- V2. FK + index baru waiver (masing-masing harus mengembalikan 1 baris)
SELECT conname FROM pg_constraint WHERE conname = 'fk_fee_waivers_payment';
SELECT indexname FROM pg_indexes WHERE indexname = 'idx_fee_waivers_tenant_payment_active';

-- V3. Enum baru (credit_movement_type_enum = 5 label, refund_method_enum = 4 label)
SELECT t.typname, e.enumlabel
FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
WHERE t.typname IN ('credit_movement_type_enum','refund_method_enum')
ORDER BY t.typname, e.enumsortorder;

-- V4. Tabel ledger: RLS aktif (t), policy SELECT ada, trigger immutable ada
SELECT relrowsecurity AS rls_on FROM pg_class WHERE relname = 'subscription_credit_movements';
SELECT polname FROM pg_policy WHERE polrelid = 'public.subscription_credit_movements'::regclass;
SELECT tgname FROM pg_trigger
WHERE tgrelid = 'public.subscription_credit_movements'::regclass AND NOT tgisinternal;

-- V5. RPC refund ada + hak akses (anon TIDAK boleh EXECUTE)
SELECT has_function_privilege('authenticated',
  'public.rpc_refund_credit_balance(uuid,bigint,public.refund_method_enum,text,text,text)', 'EXECUTE') AS auth_can_exec,
  has_function_privilege('anon',
  'public.rpc_refund_credit_balance(uuid,bigint,public.refund_method_enum,text,text,text)', 'EXECUTE') AS anon_can_exec;
-- Harapan: auth_can_exec = true, anon_can_exec = false

-- V6. Logika baru benar-benar ada di dalam badan fungsi (semua harus TRUE)
SELECT
  position('credit_in'        in pg_get_functiondef('public.rpc_verify_payment(uuid,boolean,text,boolean)'::regprocedure)) > 0  AS verify_has_credit_in,
  position('v_pay.id, v_net_fee_due' in pg_get_functiondef('public.rpc_verify_payment(uuid,boolean,text,boolean)'::regprocedure)) > 0 AS verify_waiver_has_payment_id,
  position('v_waivers_reversed' in pg_get_functiondef('public.rpc_reverse_payment(uuid,text)'::regprocedure)) > 0            AS reverse_has_waiver_rollback,
  position('credit_reversed'  in pg_get_functiondef('public.rpc_reverse_payment(uuid,text)'::regprocedure)) > 0             AS reverse_has_credit_reversed,
  position('credit_zeroed'    in pg_get_functiondef('public.rpc_cancel_subscription(uuid,text,boolean)'::regprocedure)) > 0 AS cancel_has_credit_zero;

-- V7. INVARIAN REKONSILIASI — credit_balance harus == SUM(ledger) untuk kontrak
--     yang mutasinya terjadi SETELAH 018. (Lihat CATATAN di bawah.)
SELECT s.id, s.contract_number, s.credit_balance,
       COALESCE((SELECT SUM(m.amount) FROM public.subscription_credit_movements m
                 WHERE m.subscription_id = s.id), 0) AS ledger_sum
FROM public.subscriptions s
WHERE s.credit_balance <> 0
   OR EXISTS (SELECT 1 FROM public.subscription_credit_movements m WHERE m.subscription_id = s.id);

-- CATATAN V7: Jika ADA kontrak yang sudah punya credit_balance > 0 SEBELUM 018
--   (dari verifikasi lama, saat ledger belum ada), baris itu akan menunjukkan
--   ledger_sum = 0 (mismatch) — ini WAJAR, bukan bug. Untuk merekonsiliasi,
--   catat saldo pembuka sebagai 1 baris 'adjustment' positif per kontrak:
--     INSERT INTO public.subscription_credit_movements
--       (tenant_id, subscription_id, movement_type, amount, reason, created_by)
--     SELECT tenant_id, id, 'adjustment', credit_balance,
--            'Saldo pembuka kredit sebelum ledger ME-4', NULL
--     FROM public.subscriptions WHERE credit_balance > 0;
--   (Jalankan HANYA bila memang ada saldo lama; di tenant uji kemungkinan tak ada.)
