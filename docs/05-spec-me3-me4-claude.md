# Spesifikasi Teknis Final — Tugas 3 Phase 2 (ME-3 & ME-4)

**Arsitek:** Claude · **Tanggal:** 2026-12-28
**Basis telaah:** `supabase/001` (schema master), `002/003/004`, migrasi 005–016.
**Sifat:** perubahan **inti finansial + migrasi skema** → kelas risiko tertinggi. Semua SQL di bawah harus di-review + smoke-test live sebelum dipercaya (logika PL/pgSQL TIDAK tertangkap `tsc`/`build`).

---

## BAGIAN 1 — Penilaian Prioritas & Risiko

| Item | Rekomendasi | Alasan |
|---|---|---|
| **ME-3** | **Kerjakan sekarang.** Risiko terkendali. | Menutup celah korektness nyata (reverse tak membatalkan waiver). Pola sudah ada (reversal reward). Tabel waiver **tidak punya trigger immutability** → tidak ada guard yang perlu dilawan; RLS sudah memblokir tulis dari client. |
| **ME-4a (Refund saja + ledger)** | **Kerjakan sekarang.** Aditif & aman. | Refund = kas keluar bersih, satu ledger, tanpa menyentuh reward (kredit tak pernah menghasilkan reward — terbukti di baris 2010–2020). |
| **ME-4b (Apply kredit ke kontrak lain)** | **TUNDA.** | Memindah kredit ke kontrak lain = membuat "setoran sintetis" → risiko **double-counting kas masuk** di laporan + kompleksitas reward kontrak tujuan + waterfall. Tidak sepadan sekarang. Rancang terpisah bila benar dibutuhkan. |

**Fakta kunci yang menentukan desain (hasil telaah kode):**
1. Reward basis = `SUM(payment_allocations ... WHERE reversed_at IS NULL)` × `reward_rate` (kumulatif anti-pembulatan). **`unallocated_credit` TIDAK pernah jadi basis reward.** → refund/kredit **tidak** berdampak reward. (001 baris 2009–2047)
2. `installment_fee_waivers` **tanpa trigger immutable**, hanya RLS SELECT (tanpa write-policy). RPC `SECURITY DEFINER` bisa `UPDATE` bebas; client tidak bisa. (001 baris 431–448, 3456–3470)
3. Waiver manual (`rpc_waive_installment_late_fee`) menulis `payment_id IS NULL`. **Reverse hanya boleh menyentuh `payment_id = <payment yang di-reverse>`** → waiver manual & historis aman.
4. `payments` punya `UNIQUE (tenant_id, id)` → FK komposit `(tenant_id, payment_id)` valid (pola sama `payment_allocations`, 001 baris 523–525).
5. **Lock serialization:** semua operasi uang satu-kontrak (verify/reverse/cancel) meng-`FOR UPDATE` baris `subscriptions` → baris kontrak adalah titik serialisasi. Selama penambahan ME-3/ME-4 dilakukan **setelah** lock `subscriptions` diambil, tak ada deadlock baru.
6. `rpc_cancel_subscription` **tidak menyentuh `credit_balance`** → kontrak batal bisa menyisakan kredit yatim (ditangani di ME-4).

---

## BAGIAN 2 — Spesifikasi Final ME-3 (Rollback Waiver saat Reverse)

### 2.1 Migrasi skema — `supabase/017_me3_waiver_reversal.sql`

```sql
-- 017: ME-3 — jejak payment_id + status reversal pada waiver denda
ALTER TABLE public.installment_fee_waivers
  ADD COLUMN IF NOT EXISTS payment_id      UUID,
  ADD COLUMN IF NOT EXISTS reversed_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reversed_by     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reversal_reason TEXT;

-- FK komposit ke payments (pola sama payment_allocations). ON DELETE RESTRICT: payment tak pernah dihapus.
DO $$ BEGIN
  ALTER TABLE public.installment_fee_waivers
    ADD CONSTRAINT fk_fee_waivers_payment
    FOREIGN KEY (tenant_id, payment_id)
    REFERENCES public.payments(tenant_id, id) ON DELETE RESTRICT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Index untuk pencarian waiver aktif per payment saat reverse
CREATE INDEX IF NOT EXISTS idx_fee_waivers_tenant_payment_active
  ON public.installment_fee_waivers (tenant_id, payment_id)
  WHERE payment_id IS NOT NULL AND reversed_at IS NULL;
```

> **Catatan immutability (OPSIONAL, defense-in-depth):** Karena tabel ini kini perlu di-`UPDATE` (set `reversed_at`) dari RPC, **jangan** pasang `trg_block_mutation_immutable`. Jika ingin memblokir tulis langsung di luar RPC, pasang guard bergaya `installments` (izinkan `UPDATE/DELETE` hanya saat `current_setting('app.allow_payment_rpc',true)='1'` atau `app.is_service_bypass()`). **Tidak wajib** — RLS tanpa write-policy sudah memblokir client. Rekomendasi: cukup andalkan RLS, lewati trigger, agar permukaan perubahan minimal.

### 2.2 `rpc_verify_payment` — isi `payment_id` saat membuat waiver

Satu-satunya perubahan: pada `INSERT INTO public.installment_fee_waivers (...)` (001 baris 1912–1918), tambahkan kolom `payment_id` berisi `v_pay.id`.

```sql
      INSERT INTO public.installment_fee_waivers (
        tenant_id, installment_id, subscription_id, payment_id, waived_amount, reason, waived_by
      ) VALUES (
        v_pay.tenant_id, v_inst.id, v_pay.subscription_id, v_pay.id, v_net_fee_due,
        COALESCE(NULLIF(trim(p_waive_reason), ''), 'Pembebasan denda saat verifikasi setoran ' || v_pay.receipt_number),
        auth.uid()
      );
```

### 2.3 `rpc_reverse_payment` — rollback waiver (TAMBAHAN BARU)

Sisipkan blok berikut **setelah loop reversal alokasi** (001 setelah baris 2217) dan **sebelum** update status kontrak (baris 2219). Saat ini `subscriptions` sudah ter-`FOR UPDATE` (baris 2164) dan flag `app.allow_*` sudah di-set (baris 2181–2182), jadi aman.

```sql
  -- ME-3: Rollback keringanan denda (waiver) yang dipicu oleh setoran ini saja
  FOR v_waiver IN
    SELECT * FROM public.installment_fee_waivers
    WHERE tenant_id = v_pay.tenant_id
      AND payment_id = v_pay.id          -- HANYA waiver dari payment ini; manual (NULL) & historis aman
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
```

Tambahan di `DECLARE`: `v_waiver RECORD; v_waivers_reversed BIGINT := 0;`
Tambahan di `RETURN jsonb_build_object(...)`: `'late_fee_waiver_reversed', v_waivers_reversed`.

**Catatan `late_fee_assessed`:** biarkan apa adanya. Denda bersih dihitung ulang runtime oleh `app.calculate_installment_late_fee(...)` dan `GREATEST(0, gross - late_fee_waived - late_fee_paid)`. Begitu `late_fee_waived` dikurangi, denda otomatis "muncul lagi" dengan benar pada verifikasi berikutnya & `v_installment_aging`. Tidak perlu menyentuh `late_fee_assessed`.

### 2.4 Edge-case yang WAJIB diuji
- Reverse ganda: payment sudah `reversed` → ditolak oleh guard status existing (baris 2157). Waiver sudah `reversed_at` → tersaring `reversed_at IS NULL`. **Idempoten.**
- Waiver manual (`payment_id IS NULL`) & waiver historis pra-migrasi: **tak pernah** tersentuh (filter `payment_id = v_pay.id`).
- Clamp `GREATEST(0, ...)`: cegah `late_fee_waived` negatif bila ada interaksi tak terduga.

### 2.5 UI (frontend)
- `app/(admin)/admin/kontrak/[id]/page.tsx` & `app/(admin)/admin/cicilan/page.tsx`: pada tabel **Audit Log Keringanan Denda**, tampilkan badge **"Dibatalkan (Reversal)"** untuk baris `reversed_at IS NOT NULL` (+ tooltip `reversal_reason`). Baris aktif tetap tampil normal.
- Regenerasi `lib/database.types.ts` (kolom baru pada `installment_fee_waivers`).

---

## BAGIAN 3 — Spesifikasi Final ME-4 (Refund `credit_balance` + Ledger)

**Keputusan ruang lingkup: REFUND SAJA (ME-4a) + ledger rekonsiliasi. Apply-ke-kontrak-lain (ME-4b) DITUNDA.**

### 3.1 Migrasi skema — `supabase/018_me4_credit_refund.sql`

```sql
-- Enum jenis mutasi (sertakan apply_out untuk masa depan; HANYA refund/credit yang diimplementasi kini)
DO $$ BEGIN
  CREATE TYPE public.credit_movement_type_enum AS ENUM
    ('credit_in', 'credit_reversed', 'refund_out', 'apply_out', 'adjustment');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.refund_method_enum AS ENUM ('cash', 'transfer', 'qris', 'other');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.subscription_credit_movements (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  subscription_id      UUID NOT NULL,
  payment_id           UUID,                 -- sumber untuk credit_in / credit_reversed
  target_subscription_id UUID,               -- untuk apply_out (masa depan)
  movement_type        public.credit_movement_type_enum NOT NULL,
  amount               BIGINT NOT NULL,       -- + masuk, - keluar
  refund_method        public.refund_method_enum,
  proof_path           TEXT,
  reason               TEXT,
  idempotency_key      TEXT,
  created_by           UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_credit_mov_tenant_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_credit_mov_subscription
    FOREIGN KEY (tenant_id, subscription_id) REFERENCES public.subscriptions(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_credit_mov_payment
    FOREIGN KEY (tenant_id, payment_id) REFERENCES public.payments(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_credit_mov_sign CHECK (
    (movement_type = 'credit_in'      AND amount > 0 AND payment_id IS NOT NULL) OR
    (movement_type = 'credit_reversed' AND amount < 0) OR
    (movement_type = 'refund_out'     AND amount < 0) OR
    (movement_type = 'apply_out'      AND amount < 0) OR
    (movement_type = 'adjustment'     AND amount <> 0)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_credit_mov_idempotency
  ON public.subscription_credit_movements (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_credit_mov_tenant_sub
  ON public.subscription_credit_movements (tenant_id, subscription_id, created_at DESC);

-- Append-only: tulis baris baru untuk koreksi, jangan pernah UPDATE/DELETE
DROP TRIGGER IF EXISTS trg_credit_mov_immutable ON public.subscription_credit_movements;
CREATE TRIGGER trg_credit_mov_immutable BEFORE UPDATE OR DELETE ON public.subscription_credit_movements
  FOR EACH ROW EXECUTE FUNCTION app.tg_block_mutation_immutable();

ALTER TABLE public.subscription_credit_movements ENABLE ROW LEVEL SECURITY;

-- RLS SELECT: Owner/Admin/Super Admin tenant; Kolektor hanya kontrak binaannya. Tabel ini TIDAK memuat HPP.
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
-- TANPA policy INSERT/UPDATE/DELETE → hanya RPC SECURITY DEFINER yang menulis.

GRANT SELECT ON public.subscription_credit_movements TO authenticated, service_role;
```

### 3.2 Rekonsiliasi: tulis ledger dari RPC existing (invarian `SUM(amount) = credit_balance`)

- **`rpc_verify_payment`** — di blok `IF v_remaining_cash > 0` (001 baris 1978–1981), setelah menambah `credit_balance`, INSERT `credit_in`:
```sql
    INSERT INTO public.subscription_credit_movements
      (tenant_id, subscription_id, payment_id, movement_type, amount, reason, created_by)
    VALUES (v_pay.tenant_id, v_sub.id, v_pay.id, 'credit_in', v_unallocated_credit,
            'Kelebihan bayar setoran ' || v_pay.receipt_number, auth.uid());
```
- **`rpc_reverse_payment`** — di blok pengurangan kredit (001 baris 2176–2178), INSERT `credit_reversed`:
```sql
    INSERT INTO public.subscription_credit_movements
      (tenant_id, subscription_id, payment_id, movement_type, amount, reason, created_by)
    VALUES (v_pay.tenant_id, v_sub.id, v_pay.id, 'credit_reversed', -v_pay.unallocated_credit_amount,
            'Reversal kelebihan bayar ' || v_pay.receipt_number, auth.uid());
```

### 3.3 RPC baru — `rpc_refund_credit_balance`

```sql
CREATE OR REPLACE FUNCTION public.rpc_refund_credit_balance(
  p_subscription_id UUID,
  p_amount          BIGINT,
  p_refund_method   public.refund_method_enum DEFAULT 'transfer',
  p_proof_path      TEXT  DEFAULT NULL,
  p_reason          TEXT  DEFAULT NULL,
  p_idempotency_key TEXT  DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role public.user_role_enum := app.current_role();
  v_sub   RECORD;
  v_exist RECORD;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Nominal refund harus > 0';
  END IF;

  -- Idempotensi: kembalikan hasil lama bila key sudah dipakai
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_exist FROM public.subscription_credit_movements
    WHERE tenant_id = app.current_tenant_id() AND idempotency_key = p_idempotency_key LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('status','already_processed','movement_id',v_exist.id,'amount',-v_exist.amount);
    END IF;
  END IF;

  SELECT * INTO v_sub FROM public.subscriptions WHERE id = p_subscription_id FOR UPDATE; -- kontrak di-lock duluan
  IF NOT FOUND THEN RAISE EXCEPTION 'Kontrak tidak ditemukan'; END IF;

  IF NOT COALESCE(
    app.is_service_bypass() OR v_caller_role = 'super_admin'
    OR (v_caller_role IN ('owner','admin') AND v_sub.tenant_id = app.current_tenant_id()), FALSE
  ) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Owner/Admin tenant yang berhak me-refund saldo kredit';
  END IF;

  IF p_amount > v_sub.credit_balance THEN
    RAISE EXCEPTION 'Refund (Rp %) melebihi saldo kredit konsumen (Rp %)', p_amount, v_sub.credit_balance;
  END IF;
  IF p_refund_method <> 'cash' AND (p_proof_path IS NULL OR length(trim(p_proof_path)) = 0) THEN
    RAISE EXCEPTION 'Metode non-tunai wajib melampirkan bukti transfer';
  END IF;

  PERFORM set_config('app.allow_payment_rpc', '1', true);   -- lewati guard credit_balance (ME-1/003)
  UPDATE public.subscriptions SET credit_balance = credit_balance - p_amount WHERE id = v_sub.id;

  INSERT INTO public.subscription_credit_movements
    (tenant_id, subscription_id, movement_type, amount, refund_method, proof_path, reason, idempotency_key, created_by)
  VALUES (v_sub.tenant_id, v_sub.id, 'refund_out', -p_amount, p_refund_method, p_proof_path,
          COALESCE(NULLIF(trim(p_reason),''),'Refund saldo kredit konsumen'), p_idempotency_key, auth.uid());

  RETURN jsonb_build_object('status','refunded','subscription_id',v_sub.id,
                            'amount',p_amount,'credit_balance_after',v_sub.credit_balance - p_amount);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_refund_credit_balance(UUID,BIGINT,public.refund_method_enum,TEXT,TEXT,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_refund_credit_balance(UUID,BIGINT,public.refund_method_enum,TEXT,TEXT,TEXT) TO authenticated, service_role;
```

**Reward & kas:** refund **tidak** menyentuh reward (kredit tak pernah menghasilkan reward). Refund = kas keluar riil → `refund_out` adalah sumber data arus kas keluar; wajib bukti untuk non-tunai.

### 3.4 Edge-case pembatalan kontrak dengan kredit (WAJIB)

Di `rpc_cancel_subscription`, setelah set `cancelled` (001 baris 2412–2416), tambahkan: bila `v_sub.credit_balance > 0`, **nol-kan** kredit + catat ledger `adjustment` (kredit yatim jadi kewajiban refund manual, tercatat):
```sql
  IF v_sub.credit_balance > 0 THEN
    PERFORM set_config('app.allow_payment_rpc','1',true);
    INSERT INTO public.subscription_credit_movements
      (tenant_id, subscription_id, movement_type, amount, reason, created_by)
    VALUES (v_sub.tenant_id, v_sub.id, 'adjustment', -v_sub.credit_balance,
            'Kredit dinolkan karena pembatalan kontrak ' || v_sub.contract_number, auth.uid());
    UPDATE public.subscriptions SET credit_balance = 0 WHERE id = v_sub.id;
  END IF;
```
Alternatif lebih ketat (opsional): **tolak** cancel bila `credit_balance > 0` dan minta refund dulu. Pilih salah satu; rekomendasi: nol-kan + catat (di atas) agar operasional lancar.

### 3.5 UI minimal (frontend)
- `app/(admin)/admin/kontrak/[id]/page.tsx`: tampilkan **Saldo Kredit** (`credit_balance`) + tombol **"Refund Saldo Kredit"** (muncul hanya bila `> 0` & role admin). Modal: nominal (`MoneyInput`, `Math.trunc`), metode (`refund_method_enum`), `ProofUploader` (wajib untuk non-tunai), alasan, `idempotency_key` otomatis.
- Riwayat mutasi kredit (`subscription_credit_movements`) sebagai tabel kecil di Detail Kontrak.
- Kolektor: **read-only** (hanya tampil saldo, tanpa tombol refund).
- `lib/rpc.ts`: tambah `refundCreditBalanceRpc`. Regen `lib/database.types.ts`.

---

## BAGIAN 4 — Instruksi Tindak Lanjut + Checklist Smoke-Test (siap-handoff ke Gemini)

### 4.1 Urutan eksekusi
1. **(Admin/manual)** Jalankan `supabase/017_me3_waiver_reversal.sql` di SQL Editor (live) + edit inline `rpc_verify_payment` & `rpc_reverse_payment` (Bagian 2.2–2.3). Verifikasi dengan `pg_get_functiondef`.
2. **(Admin/manual)** Jalankan `supabase/018_me4_credit_refund.sql` + tambahan ledger di `rpc_verify_payment`/`rpc_reverse_payment`/`rpc_cancel_subscription` (Bagian 3.2, 3.4) + RPC baru (3.3).
3. **(Gemini)** Regen `lib/database.types.ts`, tambah `refundCreditBalanceRpc` di `lib/rpc.ts`, implementasi UI (2.5 & 3.5). Jalankan `npx tsc --noEmit` + `npm run build` (harus exit 0).

### 4.2 Checklist smoke-test LIVE (tenant uji)

**ME-3:**
- [ ] Verifikasi setoran dengan "bebaskan denda" pada cicilan yang telat → baris `installment_fee_waivers` punya `payment_id` terisi; `installments.late_fee_waived` naik.
- [ ] Reverse setoran itu → `late_fee_waived` kembali turun; `waiver.reversed_at` terisi; denda berjalan muncul lagi di `v_installment_aging`.
- [ ] Buat waiver **manual** (`rpc_waive_installment_late_fee`) → `payment_id` NULL → reverse setoran lain **tidak** menyentuhnya.
- [ ] Reverse ganda / payment non-verified → ditolak (idempoten).

**ME-4:**
- [ ] Setoran berlebih + `p_allow_excess_as_credit=true` → `credit_balance` naik + 1 baris `credit_in`; `SUM(movements)=credit_balance`.
- [ ] Refund sebagian → `credit_balance` turun + `refund_out`; non-tunai tanpa bukti → ditolak; refund > saldo → ditolak; `idempotency_key` sama → `already_processed`.
- [ ] Reverse setoran sumber kredit → `credit_reversed`; guard saldo existing tetap jalan.
- [ ] Cancel kontrak yang masih punya kredit → kredit dinolkan + `adjustment`.
- [ ] **Reward tidak berubah** di semua langkah ME-4 (cek ledger reward).

### 4.3 Catatan keamanan (tetap)
- Semua tulis finansial via RPC `SECURITY DEFINER`; tak ada write-policy RLS baru untuk client.
- `service_role` tidak pernah di frontend; uang tetap BIGINT (`Math.trunc`).
- Jaga urutan lock: **selalu `FOR UPDATE subscriptions` lebih dulu** sebelum anak-barisnya.
- `rpc_refund_credit_balance` di-`REVOKE` dari `anon`/PUBLIC.

### 4.4 Ditunda eksplisit
- **ME-4b (apply kredit ke kontrak lain)** tidak dikerjakan. Bila nanti dibutuhkan: rancang sebagai `refund_out` di sumber + "pembayaran kredit" di tujuan memakai metode khusus yang **dikecualikan dari laporan kas masuk**, dengan reward kontrak tujuan dihitung normal. Spesifikasi terpisah.
