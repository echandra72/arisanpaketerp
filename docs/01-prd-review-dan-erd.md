# Arisan Paket ERP — Tinjauan PRD, Mitigasi Edge Case & ERD

Dokumen ini merupakan hasil audit arsitektur **Senior System Architect & PostgreSQL/Supabase Engineer** terhadap spesifikasi **Arisan Paket ERP (Multi-Tenant SaaS)** sebelum tahap pembangunan frontend Next.js PWA.

> **File SQL siap eksekusi:** [`supabase/001_arisan_paket_erp_schema.sql`](../supabase/001_arisan_paket_erp_schema.sql)

---

## 1. Hasil Tinjauan PRD & Daftar Edge Case yang Dijaga

### A. Isolasi Multi-Tenant & Keamanan Supabase (Anti-Bocoran Data)

| # | Celah / Risiko di PRD | Dampak Jika Tidak Dijaga | Mitigasi yang Diimplementasikan di SQL |
|---|---|---|---|
| 1 | **Cross-Tenant Foreign Key Leak** (FK hanya merujuk `id`) | Bug di backend/API bisa membuat kontrak di Tenant A merujuk `consumer_id`, `collector_id`, atau `package_id` milik Tenant B. | Seluruh tabel induk memiliki `UNIQUE (tenant_id, id)` dan seluruh tabel anak memakai **Composite Foreign Key** `FOREIGN KEY (tenant_id, parent_id) REFERENCES parent(tenant_id, id)`. Keterkaitan lintas-tenant mustahil di level engine DB. |
| 2 | **Supabase View Bypass RLS** (PostgreSQL default `security_invoker = false`) | Di Supabase (PostgreSQL 15+), `CREATE VIEW` standar berjalan sebagai pemilik view (`postgres`) sehingga **membocorkan data lintas tenant** saat diakses lewat PostgREST! | Seluruh 7 view menggunakan **`WITH (security_invoker = true)`** sehingga query view selalu tunduk penuh pada RLS user yang sedang login. |
| 3 | **Rekursi RLS pada `profiles`** | Policy RLS yang membaca `profiles` secara langsung memicu error `infinite recursion detected in policy for relation "profiles"`. | Dibuat schema khusus `app` berisi helper **`SECURITY DEFINER`** (`app.current_tenant_id()`, `app.current_role()`, `app.current_collector_id()`, `app.is_super_admin()`, `app.is_tenant_admin()`, `app.is_collector()`) dengan `SET search_path = public, pg_temp`. |
| 4 | **Privilege Escalation pada `profiles`** | User mencoba `UPDATE profiles SET role = 'super_admin'` atau memindahkan `tenant_id` miliknya lewat PostgREST. | Trigger `app.tg_protect_profile_escalation()` memblokir user non-`super_admin` mengubah `role`, `tenant_id`, atau `collector_id` miliknya sendiri, serta melarang `owner`/`admin` menaikkan siapa pun menjadi `super_admin`. |
| 5 | **Kebocoran Rahasia Dagang (HPP & Margin) ke Kolektor** | Jika kolektor bisa `SELECT * FROM products`, kolektor dapat melihat harga modal supplier (`current_cost_price`) dan margin bersih Owner. | `products`, `product_price_history`, dan `subscription_items` dibatasi RLS khusus `super_admin`/`owner`/`admin`. Kolektor membaca katalog paket via `packages` + `package_items` (menyimpan cache nama & satuan + harga jual, **tanpa harga modal**) dan melihat isi paket kontraknya via fungsi aman `rpc_get_subscription_items_safe()` (tanpa kolom HPP). |
| 6 | **Storage Bukti Transfer Publik / Tidak Terisolasi** | Foto struk transfer berisi nomor rekening & nama pribadi konsumen; kolektor bisa menghapus bukti transfer untuk menghilangkan jejak kecurangan. | Bucket `payment-proofs` bersifat **PRIVATE** (`public = false`, batas 5 MB, hanya JPEG/PNG/WebP/PDF). Policy `storage.objects` mewajibkan path `<tenant_id>/<collector_id>/<filename>`, menolak path traversal (`..`), dan melarang kolektor melakukan `UPDATE`/`DELETE` pada bukti yang sudah diunggah. |
| 7 | **Status Tenant Nonaktif (`suspended`/`archived`)** | Tenant yang dihentikan layanannya masih bisa menginput transaksi baru. | Tabel `tenants` punya kolom `status` (`active`, `suspended`, `archived`); seluruh RPC penulisan transaksi memverifikasi tenant berstatus `active`. |

---

### B. Anti-Selisih Uang, Pembulatan & Matematika Akuntansi

| # | Celah / Risiko di PRD | Dampak Jika Tidak Dijaga | Mitigasi yang Diimplementasikan di SQL |
|---|---|---|---|
| 8 | **Selisih Pembulatan Cicilan** | Contoh: Rp 650.000 / 12 = Rp 54.166,67 → jika dibulatkan biasa, total cicilan meleset Rp 4–Rp 8 dari harga kontrak. | Seluruh uang memakai **`BIGINT` (rupiah bulat)**. Pembuatan jadwal cicilan memakai pembagian integer: `base = sisa / tenor`, `remainder = sisa % tenor`, lalu **`remainder` dimasukkan ke cicilan terakhir** (`installment_no = tenor_months`). Dijamin `SUM(amount_due) = total_package_price` persis hingga Rp 0. |
| 9 | **Selisih Pembulatan Reward Kolektor (Cumulative Drift)** | Contoh: Kontrak Rp 1.000.000 (reward 7% = Rp 70.000) dicicil 12× (`11×83.333 + 83.337`). Hitung naif per pembayaran: `11×ROUND(5833.31) + ROUND(5833.59) = 69.997` (**kurang Rp 3!**). | Di `rpc_verify_payment`, reward dihitung secara **kumulatif exact**: `target_cum_reward = ROUND(cum_verified_base * reward_rate) - net_already_credited_on_subscription`. Pada cicilan terakhir, total reward yang dikreditkan **persis Rp 70.000 (selisih Rp 0)**, bahkan setelah partial payment atau reversal di tengah jalan! |
| 10 | **Salah Ketik Nominal (Fat-Finger Overpayment)** | Kolektor salah ketik `1.000.000` padahal seharusnya `100.000` (melebihi sisa seluruh kontrak). Jika dibiarkan atau dipotong diam-diam, kas fisik ≠ buku besar. | Pembayaran lintas-cicilan (`<=` sisa total kontrak) otomatis dialokasikan FIFO ke cicilan terlama via `payment_allocations`. Jika nominal **melebihi sisa total seluruh kontrak**, `rpc_verify_payment` **menolak secara default** (`p_allow_excess_as_credit = false`). Jika Admin sengaja menerima kelebihan bayar, aktifkan `p_allow_excess_as_credit = true` → kelebihan masuk `subscriptions.credit_balance` (saldo kredit/refund konsumen) dan **tidak** menghasilkan reward kolektor. |
| 11 | **Uang Muka (DP) & Pelunasan Dipercepat (Early Payoff)** | Di PRD belum didefinisikan bagaimana DP dan pelunasan awal memengaruhi jadwal, verifikasi bukti bayar, dan reward. | **Aturan Resmi:**<br>• **DP (`down_payment_amount >= 0`)**: Jika `> 0`, sistem membuat baris **`installment_no = 0` (`is_down_payment = true`, jatuh tempo `start_date`)**, lalu sisa `total_package_price - down_payment_amount` dibagi rata ke cicilan `1..tenor_months`. Dengan demikian DP tetap wajib lewat alur `payments` → verifikasi Admin, total `SUM(amount_due)` tetap persis `total_package_price`, dan reward DP hanya cair setelah diverifikasi.<br>• **Pelunasan Dipercepat**: Didukung otomatis oleh mesin alokasi FIFO `payment_allocations`. Satu pembayaran sebesar total sisa pokok (+ denda jatuh tempo jika ada) langsung melunasi semua cicilan tersisa (cicilan masa depan denda = Rp 0), mengubah `subscriptions.status = 'completed'`, dan mengkreditkan seluruh sisa reward pokok secara presisi. |
| 12 | **Desinkronisasi Status Cicilan vs Nominal Terbayar** | Bug mengubah `installments.status = 'paid'` saat `amount_paid < amount_due`. | `CHECK` constraint pada `installments` memaksa `amount_paid <= amount_due` serta konsistensi mutlak antara `status` (`unpaid`/`partial`/`paid`) dan `amount_paid`. `payments` juga punya `CHECK` wajib: saat `verified`, `principal_allocated + late_fee_allocated + unallocated_credit_amount = amount`. |

---

### C. Kunci Harga (Snapshot), Analisa Kenaikan Harga & Pemenuhan Barang

| # | Celah / Risiko di PRD | Dampak Jika Tidak Dijaga | Mitigasi yang Diimplementasikan di SQL |
|---|---|---|---|
| 13 | **Perubahan Harga Master Mengubah Kontrak Lama** | Saat harga beras naik di bulan ke-8, tagihan atau HPP awal konsumen lama ikut berubah. | Saat `subscriptions` dibuat, trigger menyalin rincian barang ke **`subscription_items`** (`locked_unit_cost_price`, `locked_unit_sell_price`, `product_sku`, `product_name`, `product_unit`) dan mengunci `total_package_price`, `reward_rate`, serta `expected_reward_amount` pada `subscriptions` (sementara HPP terkunci tetap di `subscription_items` yang diproteksi RLS Admin-only agar tidak bocor ke kolektor). Trigger `tg_subscription_items_immutable` dan `tg_subscriptions_lock_financials` mencegah modifikasi harga kontrak selamanya. |
| 14 | **Risiko Kenaikan Harga pada Kontrak Lunas tapi Belum Dikirim** | Konsumen melunasi di bulan ke-10 (pelunasan dipercepat), namun paket sembako baru dibeli & dikirim saat Natal (bulan ke-12). Jika analisa margin hanya mengecek kontrak `active`, risiko rugi kontrak `completed` yang belum dibelikan barang tidak terdeteksi! | Ditambahkan kolom **`fulfillment_status`** (`pending`, `procured`, `delivered`) pada `subscriptions`. View `v_price_impact_analysis` dan `v_price_impact_by_package` memantau seluruh kontrak `status IN ('active', 'completed')` dengan `fulfillment_status <> 'delivered'`, sekaligus menandai flag `is_margin_negative` bila harga supplier saat ini membuat margin proyeksi minus! |
| 15 | **Satuan Qty Item Paket (`INTEGER` vs Pecahan)** | Harga kemasan eceran 500g ≠ 0.5 × harga kemasan 1kg, dan perkalian pecahan berpotensi menimbulkan selisih pembulatan sub-rupiah. | `qty` menggunakan `INTEGER CHECK (qty > 0)` agar setiap subtotal (`qty * price`) selalu `BIGINT` eksak tanpa pembulatan. Untuk kemasan berbeda (mis. gula 500g vs 1kg), daftarkan sebagai SKU terpisah di `products`. |

---

### D. Reward Kolektor Reversible, Anti-Fraud & Pencairan

| # | Celah / Risiko di PRD | Dampak Jika Tidak Dijaga | Mitigasi yang Diimplementasikan di SQL |
|---|---|---|---|
| 16 | **Double-Click Verifikasi / Double-Reward** | Admin klik "Verifikasi" 2× cepat atau 2 admin verifikasi bersamaan → cicilan terbayar ganda & reward masuk 2×. | `rpc_verify_payment` mengunci baris `payments` dan `subscriptions` (`FOR UPDATE`), mengecek `status = 'pending'`, ditambah **`UNIQUE INDEX (payment_id) WHERE entry_type = 'credit'`** pada `collector_reward_entries`. |
| 17 | **Reversal Setelah Reward Sudah Dicairkan (Clawback)** | Transfer konsumen ternyata palsu/bounce setelah kolektor telanjur mencairkan reward. | `rpc_reverse_payment` mengembalikan alokasi cicilan & status kontrak, lalu menambah baris **`reversal` negatif** di `collector_reward_entries` (baris lama tidak pernah dihapus/diedit — dijaga trigger `tg_reward_entries_immutable`). Jika saldo menjadi minus, itu tercatat sah sebagai **clawback (hutang reward kolektor)** yang otomatis menahan pencairan berikutnya hingga tertutup kredit baru. |
| 18 | **Double Withdrawal Race Condition** | Kolektor punya saldo Rp 500.000 lalu mengirim 2 request pencairan Rp 500.000 bersamaan sebelum Admin menyetujui salah satunya. | `rpc_request_reward_payout` mengunci baris `collectors` (`FOR UPDATE`) dan menghitung `available_balance = ledger_balance - SUM(payouts WHERE status IN ('requested', 'approved'))`. Saat `rpc_process_reward_payout(..., 'pay')`, sistem kembali mengecek `ledger_balance >= payout.amount` (mengantisipasi reversal di tengah proses) sebelum mencatat `debit`. |
| 19 | **Bypass RPC Lewat PostgREST Direct Update** | Bug frontend memanggil `supabase.from('payments').update({ status: 'verified' })` secara langsung tanpa lewat RPC → cicilan & reward tidak sinkron. | Trigger penjaga (`tg_payments_guard_status_mutation`, `tg_installments_guard_mutation`, `tg_reward_payouts_guard_mutation`) memblokir mutasi kolom finansial/status di luar RPC resmi via transaction-local flag (`set_config(..., true)`). |
| 20 | **Double-Submit di PWA Sinyal Lemah (Mobile Kolektor)** | Kolektor menekan tombol kirim 2× saat sinyal 4G terputus → setoran atau kontrak ganda. | Kolom **`idempotency_key`** unik per tenant pada `subscriptions`, `payments`, dan `reward_payouts`. Pengiriman ulang dengan key sama aman mengembalikan ID transaksi asli. |
| 21 | **Alih Tugas Kolektor (Reassignment) di Tengah Kontrak** | Kolektor A berhenti di bulan ke-5, konsumen dialihkan ke Kolektor B. Siapa penerima reward bulan ke-6 dan siapa kena reversal bulan ke-4? | `payments.collector_id` menyimpan **kolektor aktual pengumpul setoran**. Reward selalu masuk ke `payments.collector_id`, dan reversal selalu memotong kolektor yang menerima kredit aslinya. |
| 22 | **Nomor HP Keluarga Dipakai Bersama oleh Konsumen** | Di lapangan, suami & istri sering mendaftar 2 paket dengan 1 nomor WA yang sama. Jika `consumers.phone` dibuat `UNIQUE`, pendaftaran terblokir. | `collectors.phone` dibuat **`UNIQUE (tenant_id, phone)`** sesuai PRD, sedangkan `consumers.phone` diindeks namun **tidak dibuat unique** (identitas unik konsumen dijaga oleh `UNIQUE (tenant_id, consumer_code)`). |

---

### E. Denda Berbasis Waktu (WIB), Keringanan Denda & Opsi `pg_cron`

| # | Celah / Risiko di PRD | Dampak Jika Tidak Dijaga | Mitigasi yang Diimplementasikan di SQL |
|---|---|---|---|
| 23 | **Timezone Server Supabase = UTC (Selisih 7 Jam)** | Memakai `CURRENT_DATE` mentah membuat tagihan jatuh tempo hari ini baru terhitung telat pukul 07:00 WIB. | Dibuat fungsi `app.wib_today()` menggunakan `(now() AT TIME ZONE 'Asia/Jakarta')::date` untuk seluruh view aging dan fungsi denda. |
| 24 | **Denda Tidak Konsisten antara Tampilan UI dan Saat Verifikasi** | UI menghitung denda di JavaScript sementara DB menghitung rumus lain → selisih angka. | Satu sumber kebenaran (**Single Source of Truth**): fungsi `app.calculate_installment_late_fee(...)` dipakai bersama oleh view `v_installment_aging` dan RPC `rpc_verify_payment`. Mendukung 4 mode (`fixed_per_installment`, `fixed_per_day`, `percent_of_installment`, `percent_per_day`) + `grace_period_days` + plafon maksimal `late_fee_max_amount`. |
| 25 | **Pembebasan Denda Tanpa Jejak Audit / Kolusi Kolektor** | Denda dihapus sepihak tanpa alasan atau kolektor membebaskan denda konsumen sendiri. | Pembebasan denda hanya boleh dilakukan `owner`/`admin`/`super_admin` via `rpc_waive_installment_late_fee(...)` (atau parameter `p_waive_late_fee` pada `rpc_verify_payment`), wajib menyertakan `reason`, dan tersimpan permanen di tabel **`installment_fee_waivers`**. |
| 26 | **Urutan Waterfall Pembayaran (Denda vs Pokok)** | Tidak jelas apakah pembayaran kurang bayar melunasi denda dulu atau pokok dulu. | **Aturan Eksplisit:** Jika denda aktif dan tidak dibebaskan, alokasi per cicilan tertua membayar **Denda jatuh tempo terlebih dahulu, lalu Pokok cicilan**. Reward dihitung ketat dari **pokok terverifikasi** (`reward_includes_late_fee = false` secara default, dapat diubah per tenant di `app_settings` dan di-snapshot pada kontrak). |
| 27 | **Opsi Persistensi Akrual Denda Harian (`pg_cron` / Edge Function)** | Secara default denda dihitung on-the-fly di View. Namun jika di masa depan bisnis membutuhkan "snapshot akrual denda harian" agar perubahan aturan denda di `app_settings` tidak mengubah denda hari-hari sebelumnya. | Tersedia fungsi siap pakai **`public.rpc_accrue_daily_late_fees()`** yang mengunci `installments.late_fee_assessed = GREATEST(late_fee_assessed, calculated_fee)` setiap hari. Dapat dijadwalkan pukul **00:05 WIB (`5 17 * * *` UTC)** via ekstensi `pg_cron` di Supabase (sudah disertakan contoh script-nya di bagian bawah file SQL) atau Supabase Scheduled Edge Function. |

---

## 2. Diagram ERD (Mermaid)

```mermaid
erDiagram
    tenants ||--o{ arisan_periods : "memiliki"
    tenants ||--|| app_settings : "konfigurasi"
    tenants ||--o{ tenant_sequences : "penomoran"
    tenants ||--o{ profiles : "pengguna"
    tenants ||--o{ profile_invitations : "undangan"
    tenants ||--o{ collectors : "kolektor"
    tenants ||--o{ products : "master_barang"
    tenants ||--o{ product_price_history : "riwayat_harga"
    tenants ||--o{ packages : "katalog_paket"
    tenants ||--o{ package_items : "bom_paket"
    tenants ||--o{ consumers : "konsumen"
    tenants ||--o{ subscriptions : "kontrak"
    tenants ||--o{ subscription_items : "snapshot_bom"
    tenants ||--o{ installments : "jadwal_cicilan"
    tenants ||--o{ installment_fee_waivers : "keringanan_denda"
    tenants ||--o{ payments : "setoran"
    tenants ||--o{ payment_allocations : "alokasi_setoran"
    tenants ||--o{ collector_reward_entries : "ledger_reward"
    tenants ||--o{ reward_payouts : "pencairan_reward"

    arisan_periods ||--o{ app_settings : "periode_aktif"
    arisan_periods ||--o{ packages : "musim_paket"
    arisan_periods ||--o{ subscriptions : "musim_kontrak"

    collectors ||--o| profiles : "akun_login"
    collectors ||--o{ profile_invitations : "undangan_kolektor"
    collectors ||--o{ consumers : "merekrut"
    collectors ||--o{ subscriptions : "menangani"
    collectors ||--o{ payments : "menagih"
    collectors ||--o{ collector_reward_entries : "mutasi_reward"
    collectors ||--o{ reward_payouts : "ajukan_pencairan"

    products ||--o{ product_price_history : "catat_harga"
    products ||--o{ package_items : "komponen_bom"
    products ||--o{ subscription_items : "referensi_live_hpp"

    packages ||--o{ package_items : "rincian_isi"
    packages ||--o{ subscriptions : "dipilih_pada"

    consumers ||--o{ subscriptions : "memiliki_kontrak"

    subscriptions ||--o{ subscription_items : "kunci_harga_item"
    subscriptions ||--o{ installments : "auto_generate_cicilan"
    subscriptions ||--o{ payments : "riwayat_setoran"
    subscriptions ||--o{ payment_allocations : "alokasi"
    subscriptions ||--o{ installment_fee_waivers : "waiver_kontrak"
    subscriptions ||--o{ collector_reward_entries : "reward_kontrak"

    installments ||--o{ payment_allocations : "dibayar_oleh"
    installments ||--o{ installment_fee_waivers : "bebas_denda"
    installments ||--o{ payments : "target_opsional"

    payments ||--o{ payment_allocations : "rincian_fifo"
    payments ||--o{ collector_reward_entries : "credit_dan_reversal"

    reward_payouts ||--o{ collector_reward_entries : "debit_pencairan"
    collector_reward_entries ||--o| collector_reward_entries : "reference_reversal"

    tenants {
        uuid id PK
        text name
        text slug UK
        tenant_status_enum status
    }

    profiles {
        uuid id PK "FK auth.users"
        uuid tenant_id FK "NULL utk super_admin"
        user_role_enum role
        uuid collector_id FK "UK nullable"
        boolean is_active
    }

    app_settings {
        uuid tenant_id PK
        uuid active_period_id FK
        numeric default_reward_rate
        boolean reward_includes_late_fee
        int grace_period_days
        boolean late_fee_enabled
        late_fee_type_enum late_fee_type
        bigint late_fee_fixed_amount
        numeric late_fee_rate
        bigint late_fee_max_amount
    }

    products {
        uuid id PK
        uuid tenant_id FK "UK(tenant_id,sku)"
        text sku
        text name
        product_category_enum category
        product_unit_enum unit
        bigint current_cost_price
        bigint estimated_sell_price
    }

    product_price_history {
        uuid id PK
        uuid tenant_id FK
        uuid product_id FK
        bigint old_cost_price
        bigint new_cost_price
        bigint old_sell_price
        bigint new_sell_price
        timestamptz changed_at
    }

    packages {
        uuid id PK
        uuid tenant_id FK "UK(tenant_id,code)"
        uuid period_id FK
        text code
        text name
        bigint bundle_discount_amount
        boolean is_active
    }

    package_items {
        uuid id PK
        uuid tenant_id FK
        uuid package_id FK
        uuid product_id FK
        text product_name_cache
        int qty
        bigint unit_sell_price
    }

    collectors {
        uuid id PK
        uuid tenant_id FK "UK(tenant_id,phone)"
        text collector_code
        text full_name
        text phone
        numeric custom_reward_rate
        boolean is_active
    }

    consumers {
        uuid id PK
        uuid tenant_id FK "UK(tenant_id,consumer_code)"
        uuid collector_id FK
        text consumer_code
        text full_name
        text phone
    }

    subscriptions {
        uuid id PK
        uuid tenant_id FK "UK(tenant_id,contract_number)"
        uuid period_id FK
        uuid consumer_id FK
        uuid collector_id FK
        uuid package_id FK
        int tenor_months "10|11|12"
        date start_date
        date first_due_date
        bigint total_package_price
        bigint down_payment_amount
        numeric reward_rate
        bigint expected_reward_amount
        bigint credit_balance
        subscription_status_enum status
        fulfillment_status_enum fulfillment_status
    }

    subscription_items {
        uuid id PK
        uuid tenant_id FK
        uuid subscription_id FK
        uuid product_id FK
        int qty
        bigint locked_unit_cost_price
        bigint locked_unit_sell_price
        bigint locked_subtotal_cost
        bigint locked_subtotal_sell
    }

    installments {
        uuid id PK
        uuid tenant_id FK
        uuid subscription_id FK
        int installment_no "0=DP, 1..N"
        date due_date
        bigint amount_due
        bigint amount_paid
        bigint late_fee_assessed
        bigint late_fee_waived
        bigint late_fee_paid
        installment_status_enum status
    }

    installment_fee_waivers {
        uuid id PK
        uuid tenant_id FK
        uuid installment_id FK
        uuid subscription_id FK
        bigint waived_amount
        text reason
        uuid waived_by
    }

    payments {
        uuid id PK
        uuid tenant_id FK "UK(tenant_id,receipt_number)"
        uuid subscription_id FK
        uuid collector_id FK
        bigint amount
        payment_method_enum payment_method
        text proof_path
        payment_status_enum status
        bigint principal_allocated
        bigint late_fee_allocated
        bigint unallocated_credit_amount
    }

    payment_allocations {
        uuid id PK
        uuid tenant_id FK
        uuid payment_id FK
        uuid subscription_id FK
        uuid installment_id FK
        bigint principal_allocated
        bigint late_fee_allocated
        timestamptz reversed_at
    }

    collector_reward_entries {
        uuid id PK
        uuid tenant_id FK
        uuid collector_id FK
        uuid subscription_id FK
        uuid payment_id FK "UK on credit"
        uuid payout_id FK "UK on debit"
        uuid reference_entry_id FK
        reward_entry_type_enum entry_type
        bigint amount
        bigint base_amount
        numeric reward_rate_applied
    }

    reward_payouts {
        uuid id PK
        uuid tenant_id FK "UK(tenant_id,payout_number)"
        uuid collector_id FK
        bigint amount
        payout_status_enum status
        text proof_path
    }
```

---

## 3. Diagram ERD (ASCII Ringkas)

```text
                                 +--------------------+
                                 |   auth.users       |
                                 +---------+----------+
                                           | 1:1
                                           v
+----------------+  1:N          +---------+----------+
|    tenants     +-------------->|     profiles       |<---+ (nullable FK,
+--+--+--+--+--+-+               | (role, tenant_id,  |    |  role=collector)
   |  |  |  |  |                 |  collector_id)     |    |
   |  |  |  |  |                 +--------------------+    |
   |  |  |  |  |                                           |
   |  |  |  |  +--- 1:1 ---> [app_settings]                |
   |  |  |  |                (reward_rate, denda, WA tpl)  |
   |  |  |  |                                              |
   |  |  |  +------ 1:N ---> [arisan_periods]              |
   |  |  |                   (Natal/Tahun Baru, Lebaran)   |
   |  |  |                                                 |
   |  |  +--------- 1:N ---> [tenant_sequences]            |
   |  |                      (counter kode per tenant)     |
   |  |                                                    |
   |  +------------ 1:N ---> [collectors] -----------------+
   |                           |  |   |
   |                           |  |   +--- 1:N ---> [reward_payouts]
   |                           |  |                        | 1:1 (debit)
   |                           |  |                        v
   |                           |  +------- 1:N ---> [collector_reward_entries]
   |                           |                    (IMMUTABLE LEDGER:
   |                           |                     credit / debit / reversal)
   |                           |                           ^
   |                           v (1:N)                     | (credit / reversal
   |                      [consumers]                      |  via payment_id)
   |                      (tanpa login)                    |
   |                           |                           |
   |                           v (1:N)                     |
   |  [products]          [subscriptions] <----------------+
   |    |    |             ^  |  |  |
   |    |    | 1:N         |  |  |  +--- 1:N ---> [payments]
   |    |    v             |  |  |                (pending/verified/rejected/reversed)
   |    | [product_price   |  |  |                     |
   |    |  _history]       |  |  |                     v (1:N FIFO)
   |    |                  |  |  |                [payment_allocations]
   |    v (1:N)            |  |  |                     | (N:1)
   |  [package_items]      |  |  +--- 1:N ---> [installments] <---+
   |    ^ (1:N)            |  |                (0=DP, 1..10/11/12)|
   |    |                  |  |                        | 1:N      |
   +--> [packages] --------+  |                        v          |
                              |                [installment_fee_waivers]
                              |
                              +--- 1:N ---> [subscription_items]
                                            (IMMUTABLE SNAPSHOT BOM & HPP)
```

> **Catatan Isolasi:** Setiap tabel anak di atas membawa kolom `tenant_id NOT NULL` dan seluruh relasi antar-tabel memakai **Composite FK `(tenant_id, id)`** untuk memastikan integritas multi-tenant di level PostgreSQL.

---

## 4. Kontrak API / RPC untuk AI Frontend Coder

AI coder Next.js **wajib** memanggil RPC berikut untuk setiap operasi transaksi finansial (jangan `UPDATE` status `payments`/`installments`/`reward_payouts` secara langsung karena diblokir trigger pengaman):

| RPC Function | Siapa Boleh Panggil | Fungsi Utama |
|---|---|---|
| `rpc_create_subscription(...)` | `collector` (konsumen sendiri), `owner`, `admin`, `super_admin` | Buat kontrak, kunci harga & BOM ke `subscription_items`, auto-generate cicilan 0 (DP) + `1..tenor` anti-selisih. |
| `rpc_submit_payment(...)` | `collector` (kontrak sendiri), `owner`, `admin`, `super_admin` | Catat setoran baru status `pending` (wajib `proof_path` untuk `transfer`/`qris`, dukung `idempotency_key`). |
| `rpc_verify_payment(p_payment_id, p_waive_late_fee, p_waive_reason, p_allow_excess_as_credit)` | `owner`, `admin`, `super_admin` | Verifikasi atomik: hitung denda WIB, alokasi FIFO ke `payment_allocations`, update `installments`, lunaskan `subscriptions` jika semua lunas, kredit reward kumulatif exact ke ledger. |
| `rpc_reject_payment(p_payment_id, p_reason)` | `owner`, `admin`, `super_admin` | Tolak setoran `pending` (tidak menyentuh cicilan maupun reward). |
| `rpc_reverse_payment(p_payment_id, p_reason)` | `owner`, `admin`, `super_admin` | Batalkan/balikkan setoran `verified` (transfer bounce/salah): kembalikan alokasi cicilan, buka lagi status kontrak jika perlu, catat baris `reversal` negatif di ledger. |
| `rpc_waive_installment_late_fee(p_installment_id, p_waive_amount, p_reason)` | `owner`, `admin`, `super_admin` | Keringanan/pembebasan denda cicilan secara auditable di `installment_fee_waivers`. |
| `rpc_cancel_subscription(p_subscription_id, p_reason, p_reverse_rewards)` | `owner`, `admin`, `super_admin` | Batalkan kontrak aktif + otomatis reverse seluruh kredit reward yang belum di-reverse (jika `p_reverse_rewards = true`). |
| `rpc_request_reward_payout(p_amount, p_collector_id, p_notes, p_idempotency_key)` | `collector` (diri sendiri), `owner`, `admin`, `super_admin` | Ajukan pencairan reward dengan penguncian baris kolektor (`FOR UPDATE`) dan validasi `available_balance`. |
| `rpc_process_reward_payout(p_payout_id, p_action, p_proof_path, p_reason)` | `owner`, `admin`, `super_admin` | Proses pencairan (`approve` / `pay` / `reject`). Saat `pay`, validasi ulang `ledger_balance` dan tulis baris `debit` ke ledger. |
| `rpc_get_subscription_items_safe(p_subscription_id)` | `collector`, `owner`, `admin`, `super_admin` | Ambil rincian barang kontrak konsumen **tanpa** mengekspos kolom HPP (`locked_unit_cost_price`). |
| `rpc_accrue_daily_late_fees(p_as_of_date)` | `super_admin` / `service_role` (cron) | Opsional: jalankan via `pg_cron` pukul 00:05 WIB untuk mengunci akrual denda harian ke `installments.late_fee_assessed`. |

### Daftar Analytical & Operational Views (`security_invoker = true`)

| View | Kegunaan di Aplikasi | Akses Kolektor |
|---|---|---|
| `v_package_bom_summary` | BOM paket, total HPP live, total jual, alokasi reward, margin bersih | 0 baris (terproteksi RLS `products`) |
| `v_installment_aging` | Kartu cicilan, hari telat (WIB), bucket aging, denda dinamis & sisa bayar | Hanya kontrak milik kolektor sendiri |
| `v_aging_summary_by_tenant` | KPI Dashboard Admin: total piutang per bucket aging | Hanya agregat kontrak kolektor sendiri |
| `v_price_impact_analysis` | Analisa dampak kenaikan harga per kontrak (HPP terkunci vs HPP live & erosi margin) | 0 baris (terproteksi RLS `products`) |
| `v_price_impact_by_package` | Ringkasan dampak kenaikan harga per paket & periode | 0 baris (terproteksi RLS `products`) |
| `v_collector_reward_summary` | Saldo Reward per kolektor: **Pending**, **Tersedia**, **Dalam Proses Pencairan**, **Dicairkan** | Hanya baris milik kolektor sendiri |
| `v_subscription_overview` | Tabel Data Konsumen & Kartu Cicilan (filter Kolektor, Paket, Status, Tenor, Periode) | Hanya kontrak milik kolektor sendiri |

---

## 5. Panduan Uji Cepat Setelah Eksekusi SQL di Supabase

1. Buka **Supabase Dashboard → SQL Editor → New Query**.
2. Salin seluruh isi [`supabase/001_arisan_paket_erp_schema.sql`](../supabase/001_arisan_paket_erp_schema.sql) dan jalankan (**Run**).
3. Verifikasi **idempotency**: klik **Run** sekali lagi — seluruh script harus selesai tanpa error dan tanpa duplikasi seed data.
4. Buat akun uji di **Authentication → Users** (email berikut sudah di-seed di `profile_invitations`, sehingga saat dibuat otomatis terhubung ke `public.profiles` via trigger!):
   - `owner@udricky.test` → otomatis menjadi **Owner** tenant **Paket UD Ricky**
   - `kolektor1@udricky.test` → otomatis menjadi **Collector** (`COL-001` Budi Hartono) di **Paket UD Ricky**
   - `owner@chezypaket.test` → otomatis menjadi **Owner** tenant **Chezy Paket**
   - `kolektor1@chezypaket.test` → otomatis menjadi **Collector** (`COL-001` Siti Aminah) di **Chezy Paket**
5. Jika user sudah dibuat sebelum menjalankan SQL, jalankan:
   `SELECT public.rpc_sync_my_pending_invitations();` atau untuk admin SQL Editor: `SELECT app.sync_all_existing_auth_invitations();`.
