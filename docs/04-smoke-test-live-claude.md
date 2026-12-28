# Smoke-Test Fungsional Live — Arisan Paket ERP

**Peninjau:** Claude · **Tanggal:** 2026-12-28 (WIB)
**Lingkungan:** dev server lokal (`next dev` :3000) → Supabase live (`<PROJECT_REF>`)
**Tenant uji:** Chezy Paket · **Admin:** Chezy Maukar (Owner Tenant)

## Hasil: **SEMUA LANGKAH LULUS** ✅

| # | Langkah | RPC | Hasil |
|---|---|---|---|
| 1 | **Kontrak** | `rpc_create_subscription` | ✅ KTR-2026-00006 (Yelita, Chezy Hemat Sembako, 10 bln × Rp 55.000). Jadwal cicilan anti-selisih otomatis (10×55.000 = 550.000). |
| 2 | **Setor** | `rpc_submit_payment` | ✅ PAY-2026-000012 Rp 55.000 (Tunai) → status *Menunggu Verifikasi*, belum memotong jadwal (benar). |
| 3 | **Verifikasi** | `rpc_verify_payment` | ✅ Atomik: Alokasi Pokok Rp 55.000 (FIFO cicilan tertua), Denda Rp 0, **Reward +Rp 4.125** dikreditkan ke kolektor. |
| 4 | **Penyerahan** | `rpc_confirm_package_delivery` | ✅ BAST-202612-0001 terbit, status *Diterima Konsumen*, **5 item dipotong dari stok** (`delivery_out`, anti potong-ganda), link WA tergenerate. |
| 5a | **Reward — accrual** | (lihat #3) | ✅ Tercatat di ledger immutable (`v_collector_reward_summary`), tag "Reward terverifikasi dari PAY-2026-000012". |
| 5b | **Reward — ajukan** | `rpc_request_reward_payout` | ✅ PO-2026-00002 Rp 5.000 → saldo di-*reserve* (Siap Cair 7.292 → 2.292), anti double-withdrawal. |
| 5c | **Reward — proses** | `rpc_process_reward_payout` | ✅ Approve → *Disetujui*; Bayar → *Dicairkan*, debit permanen −Rp 5.000 di ledger (Dicairkan 32.725 → 37.725, Reserved → 0). |

## Temuan Keamanan (positif)
- **RLS scoping kolektor tepat & aman.** Query di bawah sesi kolektor hanya mengembalikan data 1 kolektor (yang tertaut profilnya): `collectors` → hanya record sendiri; `v_collector_reward_summary` → hanya baris sendiri. Tidak ada kebocoran lintas-kolektor.
- **HPP tidak bocor ke kolektor.** PWA kolektor (beranda, reward, checklist BAST) tidak menampilkan kolom biaya/HPP sama sekali.
- **Realtime aktif** di semua halaman admin (Supabase Realtime).

## Catatan Non-Blocking

### 1. Reward rate per-KOLEKTOR (bukan bug)
Tarif reward di-snapshot ke kontrak dari **tarif kolektor** saat kontrak dibuat (schema baris 1251: `COALESCE(collector.custom_reward_rate, settings.default_reward_rate)`), bukan per-paket:
- Kolektor **COL-0002 (Siong Hui)** punya `custom_reward_rate = 7,5%` → KTR-2026-00006 dapat 7,5% (Rp 4.125 dari Rp 55.000)
- Kolektor **COL-001** pakai default tenant 7%
Label "7%" yang ter-hardcode di UI hanya generik. Konfirmasikan apakah 7,5% untuk Siong Hui memang disengaja.

### 2. ⚠️ Inkonsistensi DATA tenant uji (perlu dirapikan — bukan bug kode)
Akun kolektor uji (`kolektor-uji@example.test`) berprofil **"Siong Hui"** (role collector), tetapi `profiles.collector_id`-nya menunjuk ke **COL-001 = Siti Aminah**. Akibatnya login "Siong Hui" menampilkan konsumen & saldo reward milik Siti Aminah (Rp 7.292), bukan Siong Hui asli (COL-0002, Rp 4.125).
**Saran:** samakan `profiles.collector_id` dengan kolektor yang benar, atau perbaiki nama profil. Aplikasi + RLS sudah benar; ini murni pemetaan data seed.

## Data uji yang tercipta di tenant Chezy (untuk dibersihkan bila perlu)
- Kontrak **KTR-2026-00006** + 10 cicilan + pembayaran **PAY-2026-000012** (verified)
- **BAST-202612-0001** + mutasi stok keluar 5 item
- Payout **PO-2026-00002** Rp 5.000 (Dicairkan) + baris ledger reward terkait

## Kesimpulan
Alur inti end-to-end (kontrak → setor → verifikasi → penyerahan → reward request→proses) **berfungsi penuh di DB live**. Aplikasi siap lanjut ke deploy. Rapikan pemetaan profil↔kolektor di data uji sebelum demo.
