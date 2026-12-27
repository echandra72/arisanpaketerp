# Arisan Paket ERP (Multi-Tenant SaaS PWA)

Aplikasi **Arisan Paket ERP** — sistem Tabungan / Arisan / Pre-Order Cicilan Paket Sembako & Minuman multi-tenant berbasis **Next.js (App Router) + TypeScript + Tailwind CSS + Supabase (PostgreSQL 17, Auth, Storage, RLS)**.

## Fitur & Arsitektur Utama

- **Isolasi Multi-Tenant 2 Lapis (RLS + Composite FK):**
  - `super_admin` — kelola seluruh tenant & undangan profil (`/admin/tenant`)
  - `owner` / `admin` — back-office desktop penuh untuk tenant miliknya (`/admin/*`)
  - `collector` — mobile PWA khusus konsumen yang ia rekrut sendiri (`/kolektor/*`) — **HPP & margin Owner 100% tertutup dari kolektor**
  - Konsumen tidak memiliki akun login (data record dikelola kolektor/admin)
- **Anti-Selisih Uang (`BIGINT` Rupiah bulat):**
  - Semua transaksi finansial (kontrak, setoran, verifikasi, tolak, reverse, keringanan denda, pembatalan, pencairan reward) wajib melewati **RPC PostgreSQL atomik** di `lib/rpc.ts`.
  - Idempotency key (`crypto.randomUUID()`) pada `rpc_create_subscription`, `rpc_submit_payment`, dan `rpc_request_reward_payout` mencegah duplikasi akibat *double-tap* di sinyal lemah.
- **Kunci Harga (Snapshot) & Analisa Kenaikan Harga:**
  - Kontrak mengunci harga & BOM di `subscription_items`. Perubahan harga master otomatis tercatat di `product_price_history` dan dianalisis di `/admin/analisa-harga` tanpa mengubah tagihan konsumen lama.
- **Bukti Transfer Privat:**
  - Diunggah ke bucket privat `payment-proofs` (`<tenant_id>/<collector_id>/<uuid>.<ext>`) dan dilihat oleh Admin menggunakan **Signed URL (60 detik)**.
- **Pengingat WhatsApp 1-Klik (`wa.me`):**
  - Template dari `app_settings` diisi otomatis di sisi klien tanpa WhatsApp Business API.
- **PWA Installable:**
  - Dilengkapi `public/manifest.webmanifest`, ikon 192/512/maskable, dan `public/sw.js` yang hanya men-cache aset statis shell (tidak pernah men-cache data API/bukti sensitif).

---

## Cara Menjalankan Lokal

### 1. Prasyarat
- Node.js 20+ (teruji di Node 24)
- Proyek Supabase yang sudah menjalankan skema di `supabase/001_arisan_paket_erp_schema.sql`

### 2. Instalasi & Konfigurasi ENV
```bash
npm install
cp .env.local.example .env.local
```

Isi `.env.local` dengan kredensial **publik** Supabase Anda:
```env
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<supabase-anon-atau-publishable-key>
```

> **PERINGATAN KEAMANAN:** Jangan pernah menaruh `service_role` key di `.env.local` atau di variabel `NEXT_PUBLIC_*`. Aplikasi berjalan 100% dengan sesi `authenticated` + Row Level Security.

### 3. Jalankan Server Pengembangan
```bash
npm run dev
```
Buka `http://localhost:3000` di browser.

### 4. Akun Uji Cepat (Seed)
Setelah skema SQL dijalankan, buat akun uji berikut di **Supabase Dashboard → Authentication → Users** (trigger `trg_auth_users_sync_profile` otomatis menautkan ke `public.profiles` melalui `profile_invitations`):
- `owner@udricky.test` → Owner **Paket UD Ricky** (`/admin/dashboard`)
- `kolektor1@udricky.test` → Kolektor `COL-001` **Paket UD Ricky** (`/kolektor`)
- `owner@chezypaket.test` → Owner **Chezy Paket** (`/admin/dashboard`)
- `kolektor1@chezypaket.test` → Kolektor `COL-001` **Chezy Paket** (`/kolektor`)

*(Untuk membuat akun `super_admin` pertama, buat user di Supabase Auth lalu sisipkan baris ke `public.profiles` dengan `role = 'super_admin'`, `tenant_id = NULL`, `collector_id = NULL` via SQL Editor.)*

---

## Generate Ulang TypeScript Types dari Supabase

Jika ada perubahan skema di masa depan, perbarui `lib/database.types.ts` menggunakan Supabase CLI:
```bash
npx supabase gen types typescript --project-id <project-ref> --schema public > lib/database.types.ts
```

---

## Deploy ke Vercel

1. Push repository ke GitHub/GitLab dan impor proyek di **Vercel Dashboard**.
2. Di **Project Settings → Environment Variables**, tambahkan **2 variabel publik saja**:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   *(JANGAN menambahkan `SUPABASE_SERVICE_ROLE_KEY` ke frontend.)*
3. Biarkan **Build Command** default (`next build`) dan **Framework Preset** (`Next.js`).
4. Klik **Deploy**. Setelah live, tambahkan domain Vercel Anda ke **Supabase Dashboard → Authentication → URL Configuration (Site URL & Redirect URLs)**.

---

## Dokumen Referensi Proyek
- `docs/01-prd-review-dan-erd.md` — Audit PRD, 27 mitigasi edge case, ERD Mermaid & ASCII, kontrak RPC & View
- `docs/02-audit-db-claude.md` — Laporan audit second-opinion database
- `supabase/001_arisan_paket_erp_schema.sql` — Skema SQL master lengkap (idempotent + hardening + seed)
