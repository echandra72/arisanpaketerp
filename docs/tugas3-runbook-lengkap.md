# Tugas 3 (ME-3 & ME-4) — Runbook Finalisasi Lengkap

**Arsitek:** Claude · **Tanggal:** 2026-12-28
**Spesifikasi teknis:** `docs/05-spec-me3-me4-claude.md` · **Verifikasi SQL:** `docs/verify-tugas3.sql`

## Ringkasan & Ruang Lingkup
- **ME-3** — reversal setoran kini membatalkan keringanan denda (waiver) yang dipicunya.
- **ME-4a** — refund `credit_balance` konsumen + ledger mutasi kredit (`subscription_credit_movements`).
- **ME-4b** (apply kredit ke kontrak lain) — **DITUNDA**, tidak diimplementasikan.
- Bonus: perbaikan **bug laten** di `rpc_reverse_payment` (urutan `set_config` sebelum ubah `credit_balance`).

**Pembagian peran (final):**
| Peran | Siapa | Lingkup |
|---|---|---|
| Rancang + tulis SQL | Claude | `supabase/017_*.sql`, `supabase/018_*.sql` (selesai) |
| Jalankan SQL ke DB live | **Admin** | SQL Editor project Arisan-Paket |
| Frontend (types, RPC, UI) | **Gemini** | BAGIAN B di bawah |
| Smoke-test live | Claude + Admin | BAGIAN C |

Aturan tetap: operasi finansial via RPC `SECURITY DEFINER`; tanpa write-policy RLS untuk client; tanpa `service_role` di frontend; uang BIGINT rupiah (`Math.trunc`); HPP tak boleh tampil ke kolektor.

---

# BAGIAN A — Terapkan SQL ke DB live (Admin)

> Jalankan di **SQL Editor project Arisan-Paket** (bukan SPBU-BO-ERP). Urutan wajib: snapshot → 017 → 018 → verifikasi.

### A1. Snapshot rollback (simpan hasilnya ke file sebelum apapun)
```sql
SELECT pg_get_functiondef('public.rpc_verify_payment(uuid,boolean,text,boolean)'::regprocedure);
SELECT pg_get_functiondef('public.rpc_reverse_payment(uuid,text)'::regprocedure);
SELECT pg_get_functiondef('public.rpc_cancel_subscription(uuid,text,boolean)'::regprocedure);
```

### A2. Jalankan `017`
Salin seluruh isi `supabase/017_me3_waiver_reversal.sql` → tempel → Run. Harapan: *Success. No rows returned*. Bila error, **berhenti**, jangan lanjut ke 018.

### A3. Jalankan `018`
Salin seluruh isi `supabase/018_me4_credit_refund.sql` → tempel → Run. Harapan: *Success. No rows returned*.

### A4. Verifikasi (dari `docs/verify-tugas3.sql`)
- V1: kolom baru waiver = 4 baris.
- V2: FK `fk_fee_waivers_payment` + index `idx_fee_waivers_tenant_payment_active`.
- V3: enum `credit_movement_type_enum` (5) + `refund_method_enum` (4).
- V4: `rls_on=true`, policy `p_credit_mov_select`, trigger `trg_credit_mov_immutable`.
- V5: `auth_can_exec=true`, **`anon_can_exec=false`**.
- V6: kelima kolom `true`.
- V7: `credit_balance == ledger_sum` tiap kontrak (lihat catatan saldo lama di file).

---

# BAGIAN B — Prompt Gemini (FRONTEND SAJA)

> Serahkan teks di bawah ini ke Gemini **setelah** Bagian A tuntas & terverifikasi.

## ATURAN BATAS (jangan dilanggar)
1. **Kamu HANYA mengerjakan lapisan FRONTEND.** File `supabase/017_*.sql` & `supabase/018_*.sql` sudah ditulis Claude dan sudah diterapkan Admin. Kamu TIDAK membuat/menjalankan/mengubah SQL/RPC apa pun.
2. Jangan kerjakan ME-4b (apply kredit antar-kontrak).
3. RPC `SECURITY DEFINER`; tanpa write-policy RLS untuk client; tanpa `service_role` di frontend; uang BIGINT (`Math.trunc`); HPP tak tampil ke kolektor.
4. Kerjakan berurutan; jangan lanjut sebelum gerbang verifikasi fase lolos.

## FASE 0 — Prasyarat
Pastikan Admin sudah menerapkan 017 & 018 ke DB live. Jika belum, berhenti & minta konfirmasi (regen types & RPC baru hanya berhasil setelah migrasi ada di DB).

## FASE 1 — Regenerasi tipe + lapisan RPC
1. Regenerasi `lib/database.types.ts` dari DB live: memuat kolom baru `installment_fee_waivers` (`payment_id`, `reversed_at`, `reversed_by`, `reversal_reason`), tabel `subscription_credit_movements`, enum `credit_movement_type_enum` & `refund_method_enum`, fungsi `rpc_refund_credit_balance`.
2. Tambah wrapper di `lib/rpc.ts` (pola wrapper lain — `Math.trunc` rupiah, idempotency default `generateUuid()`, `formatDbError`):
```ts
export async function refundCreditBalanceRpc(
  supabase: SupabaseClient<Database>,
  params: {
    p_subscription_id: string;
    p_amount: number;
    p_refund_method?: 'cash' | 'transfer' | 'qris' | 'other';
    p_proof_path?: string;
    p_reason?: string;
    p_idempotency_key?: string;
  }
): Promise<RefundCreditResult> {
  const { data, error } = await supabase.rpc('rpc_refund_credit_balance', {
    p_subscription_id: params.p_subscription_id,
    p_amount: Math.trunc(params.p_amount),
    p_refund_method: params.p_refund_method ?? 'transfer',
    p_proof_path: params.p_proof_path,
    p_reason: params.p_reason?.trim() || undefined,
    p_idempotency_key: params.p_idempotency_key ?? generateUuid(),
  });
  if (error || !data) throw formatDbError(error?.message, 'Gagal me-refund saldo kredit.');
  return data as unknown as RefundCreditResult;
}
```
3. Tambah tipe di `lib/types.ts`:
```ts
export type RefundCreditResult = {
  status: 'refunded' | 'already_processed';
  subscription_id?: string;
  amount: number;
  credit_balance_after?: number;
  movement_id?: string;
};
```
Gerbang F1: `npx tsc --noEmit` exit 0.

## FASE 2 — UI ME-3 (badge reversal)
Di `app/(admin)/admin/kontrak/[id]/page.tsx` & `app/(admin)/admin/cicilan/page.tsx`, pada Audit Log Keringanan Denda (sumber `installment_fee_waivers`):
- `reversed_at != null` → badge **"Dibatalkan (Reversal)"** + tooltip `reversal_reason`.
- `reversed_at == null` → "Aktif".
- Query harus menyertakan kolom baru (`payment_id`, `reversed_at`, `reversal_reason`).
Gerbang F2: `npx tsc --noEmit` exit 0.

## FASE 3 — UI ME-4 (saldo kredit + Refund) di Detail Kontrak
Di `app/(admin)/admin/kontrak/[id]/page.tsx`:
1. Tampilkan Saldo Kredit (`subscriptions.credit_balance`, ada di `v_subscription_overview`).
2. Tombol **"Refund Saldo Kredit"** — muncul hanya bila `credit_balance > 0` & role admin. Modal: nominal (`MoneyInput`, `Math.trunc`, maks = saldo), metode (`refund_method_enum`), `ProofUploader` (wajib non-tunai, pola `lib/storage.ts`), alasan opsional → `refundCreditBalanceRpc(...)` → toast → `await load()`.
3. Riwayat Mutasi Kredit (`subscription_credit_movements`, urut `created_at DESC`): tanggal, jenis, nominal, metode, alasan.
4. Sisi kolektor: read-only (hanya tampil saldo, tanpa tombol), tanpa kolom HPP.
Gerbang F3: `npx tsc --noEmit` exit 0.

## FASE 4 — Verifikasi akhir
1. `npx tsc --noEmit` → exit 0.
2. `npm run build` → exit 0.
3. Laporkan file dibuat/diubah; konfirmasi: tak ada `service_role` di client, tak ada write tabel finansial langsung, tak ada HPP bocor ke kolektor.

## Kontrak RPC (jangan ubah tanda tangan)
- `rpc_refund_credit_balance(p_subscription_id UUID, p_amount BIGINT, p_refund_method refund_method_enum='transfer', p_proof_path TEXT, p_reason TEXT, p_idempotency_key TEXT) → JSONB`
- Return: `{ status:'refunded'|'already_processed', subscription_id, amount, credit_balance_after, movement_id? }`
- `refund_method_enum`: cash | transfer | qris | other
- `credit_movement_type_enum`: credit_in | credit_reversed | refund_out | apply_out | adjustment (apply_out tak dipakai)

## Yang TIDAK boleh
Menjalankan/mengubah SQL; mengubah logika `rpc_verify_payment`/`rpc_reverse_payment`/`rpc_cancel_subscription`; menambah write-policy RLS client; mengerjakan ME-4b.

---

# BAGIAN C — Checklist Smoke-Test LIVE (tenant uji)

**ME-3**
- [ ] Verifikasi setoran + "bebaskan denda" pada cicilan telat → baris `installment_fee_waivers` punya `payment_id`; `installments.late_fee_waived` naik.
- [ ] Reverse setoran itu → `late_fee_waived` turun lagi; `waiver.reversed_at` terisi; denda berjalan muncul kembali di `v_installment_aging`.
- [ ] Waiver manual (`rpc_waive_installment_late_fee`, `payment_id` NULL) → reverse setoran lain TIDAK menyentuhnya.
- [ ] Reverse ganda / payment non-verified → ditolak (idempoten).

**ME-4**
- [ ] Setoran berlebih + `p_allow_excess_as_credit=true` → `credit_balance` naik + 1 baris `credit_in`; `SUM(movements)=credit_balance`.
- [ ] Refund sebagian → saldo turun + `refund_out`; non-tunai tanpa bukti → ditolak; refund > saldo → ditolak; `idempotency_key` sama → `already_processed`.
- [ ] Reverse setoran sumber kredit → `credit_reversed`.
- [ ] Cancel kontrak bersisa kredit → kredit dinolkan + `adjustment`.
- [ ] **Reward tidak berubah** di semua langkah ME-4 (cek ledger reward).

---

# Daftar Artefak Tugas 3
- `supabase/017_me3_waiver_reversal.sql` — ME-3 lengkap
- `supabase/018_me4_credit_refund.sql` — ME-4 (versi final verify/reverse)
- `docs/05-spec-me3-me4-claude.md` — spesifikasi teknis
- `docs/verify-tugas3.sql` — snapshot rollback + verifikasi
- `docs/tugas3-runbook-lengkap.md` — dokumen ini
- `prompt-gemini-tugas3-final.(md|txt)` — prompt Gemini (duplikat Bagian B)
