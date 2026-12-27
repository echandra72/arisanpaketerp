# Arisan Paket ERP — Second-Opinion Audit Database (Claude)

Audit independen READ-ONLY atas struktur DB, trigger, RPC, view, RLS, dan Storage
berdasarkan file lokal `supabase/001_arisan_paket_erp_schema.sql` + `supabase/002_security_performance_hardening.sql`
(proyek live `<supabase-project-ref>` belum tersambung ke sesi audit, sehingga verifikasi live via MCP belum dilakukan — lihat §Catatan).

---

## 1. Verdict & Skor Kesiapan

**GO WITH MINOR FIXES.**

Mesin finansial inti **sudah sangat solid**: isolasi multi-tenant lewat composite FK, uang `BIGINT`, snapshot harga immutable, ledger reward append-only + reward kumulatif-exact, waterfall denda WIB, dan guard anti-bypass RPC semuanya benar secara desain. **Tidak ada temuan CRITICAL yang terkonfirmasi** — termasuk dugaan bypass guard-flag yang ternyata **tidak dapat dieksploitasi** lewat PostgREST (lihat H-1).

Yang menahan dari GO penuh: satu temuan **HIGH** integritas kolom finansial yang baru terbuka (HI-2), satu **gap fungsional** (refund/pemakaian `credit_balance`), dan potensi **deadlock** pada operasi paralel. (Catatan: HI-1 pada versi awal laporan — "001 belum sinkron dengan 002" — **DIBATALKAN**; verifikasi lanjutan menunjukkan `001` sudah melebur seluruh hardening `002`.)

---

## 2. Temuan (per keparahan)

### 🔴 CRITICAL
Tidak ada yang terkonfirmasi.

- **H-1 (dugaan CRITICAL dari prompt — DISANGGAH).** Kekhawatiran: user biasa memanggil `set_config('app.allow_payment_rpc','1',true)` lalu UPDATE `payments` untuk mem-bypass guard.
  **Hasil audit: TIDAK bisa dieksploitasi lewat PostgREST**, karena (a) `set_config` ada di `pg_catalog`, **tidak** diekspos sebagai RPC PostgREST, jadi klien tak bisa memanggilnya; (b) setiap request PostgREST = **1 transaksi terpisah**, sehingga GUC `app.allow_*` yang bersifat *transaction-local* mustahil dibawa ke request UPDATE lain; (c) guard dilapisi RLS — `collector` tak punya policy UPDATE `payments`, `admin` hanya boleh ubah kolom non-finansial. Flag hanya di-set dari dalam RPC `SECURITY DEFINER`.
  **Caveat (dokumentasikan):** proteksi ini runtuh jika kelak Anda mengekspos RPC generik "jalankan SQL", atau memakai koneksi DB langsung dengan role `authenticated`. Selama hanya PostgREST + RPC resmi → aman.

### 🟠 HIGH

- **HI-1 — DIBATALKAN (false positive).** Dugaan awal "`001` belum sinkron dengan `002`" **tidak benar**. Verifikasi katalog file menunjukkan `001` sudah melebur seluruh hardening `002`: `REVOKE ALL ON ALL TABLES ... FROM anon` ada, 12 `REVOKE ... FROM PUBLIC, anon` pada RPC ada, policy split `FOR INSERT/UPDATE/DELETE` ada (policy `FOR ALL` lama hanya tersisa sebagai `DROP POLICY IF EXISTS`, tidak dibuat ganda), dan optimasi InitPlan `id = (SELECT auth.uid())` ada. Jadi re-run `001` **tidak** merusak hardening. (Temuan ini sempat muncul karena grep verifikasi awal terpotong `head`.) Pada konsolidasi akhir, fix `003` juga sudah ikut dilebur ke `001` (SECTION 12), sehingga `001` menjadi satu file master mandiri.

- **HI-2 — `total_locked_cost_price` kehilangan proteksi immutability.**
  Edit terakhir `001` menghapus `total_locked_cost_price` dari daftar kolom terkunci di `app.tg_subscriptions_lock_financials()`. Kini `admin` bisa `UPDATE subscriptions SET total_locked_cost_price = ...` langsung (policy update admin mengizinkan). Kolom ini adalah **HPP snapshot** yang memberi makan `locked_net_margin` (generated) dan fallback di `v_price_impact_analysis`. Dimodifikasi = laporan margin & analisa dampak harga jadi bohong, tanpa jejak.
  **Perbaikan:** kembalikan ke daftar terkunci. → **Patch di `003` (Fix A).**

### 🟡 MEDIUM

- **ME-1 — `credit_balance` bisa di-tamper via UPDATE langsung.**
  `credit_balance` tidak ada di guard mana pun. `admin` dapat menaikkan/menurunkannya langsung → saldo kredit konsumen (uang) bisa dimanipulasi tanpa transaksi/jejak. RPC resmi (`rpc_verify_payment`, `rpc_reverse_payment`) sudah men-set flag `app.allow_payment_rpc='1'` sebelum menyentuh `credit_balance`, jadi bisa dibedakan dari UPDATE manual.
  **Perbaikan:** blok perubahan `credit_balance` kecuali flag RPC aktif / service_bypass. → **Patch di `003` (Fix A).**

- **ME-2 — Potensi DEADLOCK antar-RPC (urutan lock tidak konsisten).**
  `rpc_verify_payment` mengunci **payments → subscriptions** (SELECT payments FOR UPDATE lalu subscriptions FOR UPDATE). `rpc_cancel_subscription` mengunci **subscriptions → payments** (SELECT subscriptions FOR UPDATE lalu UPDATE payments pending). Dua transaksi paralel pada kontrak yang sama (verifikasi vs pembatalan) bisa saling tunggu → PostgreSQL membatalkan salah satu dengan error deadlock.
  **Perbaikan:** seragamkan urutan lock — **selalu kunci `subscriptions` lebih dulu, baru `payments`** di `rpc_verify_payment` (ambil `subscription_id` tanpa lock, `SELECT subscriptions ... FOR UPDATE`, baru `SELECT payments ... FOR UPDATE`). Lihat §4 (perlu edit fungsi, bukan di `003` otomatis).

- **ME-3 — Reversal tidak mengembalikan pembebasan denda.**
  Jika `rpc_verify_payment(..., p_waive_late_fee=true)` membuat baris `installment_fee_waivers` + menaikkan `installments.late_fee_waived`, lalu setoran itu di-`rpc_reverse_payment`, maka alokasi pokok/denda dikembalikan **tetapi waiver & `late_fee_waived` tetap tertinggal**. Akibatnya denda tampak "dibebaskan" permanen padahal pemicunya sudah dibatalkan. (`installment_fee_waivers` tak punya `payment_id`, jadi tak bisa ditautkan otomatis saat ini.)
  **Perbaikan:** keputusan kebijakan dulu — (a) anggap waiver sebagai keputusan admin yang tetap berlaku (dokumentasikan), atau (b) tambah kolom `payment_id` di `installment_fee_waivers` + logika pengembalian di reverse. Opsi (b) = perubahan skema → Fase berikutnya.

- **ME-4 — Gap fungsional: `credit_balance` tidak bisa dipakai/di-refund.**
  Kelebihan bayar masuk `subscriptions.credit_balance`, tapi **tidak ada RPC** untuk (a) memakai kredit itu untuk cicilan berikutnya, atau (b) me-refund ke konsumen secara auditable. Uang "mengendap" tanpa jalur keluar resmi.
  **Rekomendasi:** sediakan `rpc_apply_credit_to_installments(...)` dan/atau `rpc_refund_credit(...)` sebelum go-live bila kelebihan bayar diizinkan (lihat §3).

### 🟢 LOW

- **LO-1 — `anon` masih bisa EXECUTE helper `app.*`.** `001` baris 17 & 922–930 tetap `GRANT ... TO anon` (helper + `USAGE` schema `app`); `002` tidak mencabutnya. Tak berbahaya (helper mengembalikan NULL tanpa profil & `anon` tak punya akses tabel), tapi sebaiknya ditutup. → **Patch di `003` (Fix B).**
- **LO-2 — Reversal out-of-order bisa menyisakan drift reward ≤ Rp 1.** Reversal menegasikan entri credit spesifik (`-target_i`), sedangkan `rpc_verify_payment` memakai top-up kumulatif `GREATEST(0, target - already)`. Setelah reversal di luar urutan, saldo bisa meleset ≤ Rp 1 dari `ROUND(sisa_base × rate)` dan tidak terkoreksi turun (karena `GREATEST(0,…)`). Dampak material ~nol; opsional tambah entri `adjustment`.
- **LO-3 — Produk nonaktif tetap terjual.** `tg_subscriptions_before_insert` memeriksa `packages.is_active` tetapi **tidak** `products.is_active`; produk ber-`is_active=false` yang masih ada di `package_items` tetap dihitung di BOM kontrak baru. Rekomendasi: cegah/peringatkan di level RPC atau frontend.
- **LO-4 — `v_collector_reward_summary.pending_reward_amount` adalah estimasi kasar** (`ROUND(payments.amount × reward_rate)`), mengabaikan pemisahan pokok vs denda dan sisa tagihan. Beri label "estimasi" di UI.
- **LO-5 — `collector_id` kontrak bisa di-reassign admin tanpa jejak audit** (`collector_id` tidak terkunci — ini memang disengaja untuk alih-tugas). Reward tetap benar (mengikuti `payments.collector_id`), tapi tidak ada log reassignment. Opsional: tabel audit.

---

## 3. RPC / View Tambahan Sebelum Coding Frontend

**Wajib sekarang (bila kelebihan bayar & kredit diizinkan):**
- `rpc_apply_credit_to_installments(p_subscription_id, ...)` — pakai `credit_balance` untuk melunasi cicilan (auditable, lewat flag RPC).
- `rpc_refund_credit(p_subscription_id, p_amount, p_reason)` — keluarkan kredit + kurangi `credit_balance` dengan jejak.

**Opsional Fase 2:**
- `rpc_reassign_collector(p_subscription_id, p_new_collector_id, p_reason)` — alih-tugas auditable (gantikan UPDATE langsung).
- `rpc_set_fulfillment_status(...)` — ubah `fulfillment_status`/`delivered_at` auditable.
- View/RPC **rekap kebutuhan pengadaan barang** ke supplier menjelang Natal (agregasi `subscription_items` kontrak belum `delivered`).
- `installment_fee_waivers.payment_id` + pengembalian waiver saat reverse (ME-3 opsi b).

---

## 4. Patch

- **`supabase/003_audit_fixes.sql`** (idempotent, aman) menutup **HI-2** dan **ME-1** (re-lock `total_locked_cost_price` + guard `credit_balance`) serta **LO-1** (cabut `anon` dari schema `app`).
- **ME-2 (deadlock)** sengaja TIDAK diotomatiskan karena menyentuh isi `rpc_verify_payment`. Perubahan yang disarankan: di awal fungsi, ganti urutan menjadi —
  1. `SELECT subscription_id INTO v_sid FROM payments WHERE id = p_payment_id;` (tanpa lock)
  2. `SELECT * INTO v_sub FROM subscriptions WHERE id = v_sid FOR UPDATE;`
  3. `SELECT * INTO v_pay FROM payments WHERE id = p_payment_id FOR UPDATE;`
  sehingga semua RPC mengunci `subscriptions` lebih dulu, lalu `payments`.

---

## 5. Aspek yang Sudah Solid

1. **Isolasi multi-tenant** via composite FK `(tenant_id, id)` — cross-tenant reference mustahil di level engine.
2. **Reward kumulatif-exact** + ledger immutable + reversal — anti double-count & anti-drift pembulatan.
3. **Snapshot harga/BOM** terkunci (`subscription_items` immutable) → kontrak lama kebal perubahan harga master.
4. **Guard anti-bypass RPC** (flag transaction-local) efektif di bawah model ancaman PostgREST (H-1).
5. **View `security_invoker = true`** di semua 7 view → RLS tetap tegak lewat PostgREST.
6. **Denda WIB satu sumber kebenaran** (`app.calculate_installment_late_fee`) dipakai konsisten di view, verify, waive, cron.
7. **Hardening `002`** menutup Advisors (search_path, revoke anon tabel/RPC, split policy, index FK, InitPlan).

---

## Catatan
Audit ini berbasis file lokal. Untuk konfirmasi kondisi **live** (apakah `002` benar-benar sudah ter-apply dan `001` live == file), jalankan verifikasi baca via MCP/SQL Editor: hitung policy per tabel (deteksi policy ganda `FOR ALL` + split), cek grant `anon`, dan bandingkan definisi `tg_subscriptions_lock_financials` live.
