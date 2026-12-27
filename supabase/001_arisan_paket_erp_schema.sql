-- ============================================================================
-- ARISAN PAKET ERP — COMPLETE MULTI-TENANT SUPABASE POSTGRESQL SCHEMA
-- ============================================================================
-- Target Engine : Supabase (PostgreSQL 15+)
-- Architecture  : Multi-Tenant SaaS (Strict Row Level Security + Composite FKs)
-- Money Type    : BIGINT (Rupiah bulat, tanpa sen, ZERO float/real/double)
-- Timezone Ref  : Asia/Jakarta (WIB) untuk Aging Piutang & Denda Berbasis Waktu
-- Idempotency   : Aman dijalankan 1x atau berulang kali di Supabase SQL Editor
-- Consolidated  : File MASTER tunggal — hardening (eks-002) sudah menyatu di badan
--                 file (RLS/REVOKE/split-policy/initplan), dan audit fixes (eks-003)
--                 berada di SECTION 12 paling akhir. Re-run aman, hardening tak ter-undo.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- SECTION 0: PRIVATE APP SCHEMA (gen_random_uuid() built-in PostgreSQL 13+)
-- ----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS app;

-- Izin schema app agar policy RLS & RPC bisa memanggil helper dengan aman
GRANT USAGE ON SCHEMA app TO authenticated, anon, service_role;

-- ----------------------------------------------------------------------------
-- SECTION 1: ENUM TYPES (IDEMPOTENT GUARD)
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.tenant_status_enum AS ENUM ('active', 'suspended', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.user_role_enum AS ENUM ('super_admin', 'owner', 'admin', 'collector');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.product_category_enum AS ENUM ('Sembako', 'Minuman', 'Kue/Snack', 'Lainnya');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.product_unit_enum AS ENUM ('kg', 'karung', 'botol', 'dus', 'pouch', 'kaleng', 'pcs');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.late_fee_type_enum AS ENUM (
    'fixed_per_installment',
    'fixed_per_day',
    'percent_of_installment',
    'percent_per_day'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.subscription_status_enum AS ENUM ('active', 'completed', 'cancelled', 'defaulted');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.fulfillment_status_enum AS ENUM ('pending', 'procured', 'delivered');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.installment_status_enum AS ENUM ('unpaid', 'partial', 'paid');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_method_enum AS ENUM ('cash', 'transfer', 'qris');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_status_enum AS ENUM ('pending', 'verified', 'rejected', 'reversed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.reward_entry_type_enum AS ENUM ('credit', 'debit', 'reversal', 'adjustment');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payout_status_enum AS ENUM ('requested', 'approved', 'paid', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- SECTION 2: CORE TABLES (TOPOLOGICAL ORDER, COMPOSITE TENANT FKs, BIGINT MONEY)
-- ----------------------------------------------------------------------------

-- 2.1 Tenants (Grup Usaha)
CREATE TABLE IF NOT EXISTS public.tenants (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                TEXT NOT NULL CHECK (length(trim(name)) > 0),
  slug                TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  status              public.tenant_status_enum NOT NULL DEFAULT 'active',
  owner_contact_name  TEXT,
  owner_contact_phone TEXT,
  address             TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2.2 Arisan Periods (Musim / Periode per Tenant, mis. Natal & Tahun Baru, Lebaran)
CREATE TABLE IF NOT EXISTS public.arisan_periods (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  code                 TEXT NOT NULL CHECK (length(trim(code)) > 0),
  name                 TEXT NOT NULL CHECK (length(trim(name)) > 0),
  start_date           DATE NOT NULL,
  target_delivery_date DATE,
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_arisan_periods_tenant_id   UNIQUE (tenant_id, id),
  CONSTRAINT uq_arisan_periods_tenant_code UNIQUE (tenant_id, code),
  CONSTRAINT chk_arisan_periods_dates      CHECK (target_delivery_date IS NULL OR target_delivery_date >= start_date)
);

-- 2.3 App Settings (1 baris konfigurasi per Tenant)
CREATE TABLE IF NOT EXISTS public.app_settings (
  tenant_id                UUID PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  active_period_id         UUID,
  default_reward_rate      NUMERIC(5,4) NOT NULL DEFAULT 0.0700 CHECK (default_reward_rate >= 0 AND default_reward_rate <= 0.5000),
  reward_includes_late_fee BOOLEAN NOT NULL DEFAULT FALSE,
  grace_period_days        INTEGER NOT NULL DEFAULT 3 CHECK (grace_period_days >= 0 AND grace_period_days <= 60),
  late_fee_enabled         BOOLEAN NOT NULL DEFAULT FALSE,
  late_fee_type            public.late_fee_type_enum NOT NULL DEFAULT 'fixed_per_installment',
  late_fee_fixed_amount    BIGINT NOT NULL DEFAULT 0 CHECK (late_fee_fixed_amount >= 0),
  late_fee_rate            NUMERIC(5,4) NOT NULL DEFAULT 0.0000 CHECK (late_fee_rate >= 0 AND late_fee_rate <= 1.0000),
  late_fee_max_amount      BIGINT CHECK (late_fee_max_amount IS NULL OR late_fee_max_amount >= 0),
  wa_reminder_template     TEXT NOT NULL DEFAULT 'Halo {nama_konsumen}, pengingat cicilan ke-{cicilan_ke} paket {nama_paket} sebesar Rp {nominal_tagihan} jatuh tempo {jatuh_tempo}. Terima kasih.',
  wa_overdue_template      TEXT NOT NULL DEFAULT 'Halo {nama_konsumen}, cicilan ke-{cicilan_ke} paket {nama_paket} telah melewati jatuh tempo ({hari_telat} hari). Total tagihan + denda: Rp {total_tagihan}. Mohon segera diselesaikan.',
  wa_receipt_template      TEXT NOT NULL DEFAULT 'Terima kasih {nama_konsumen}, setoran Rp {nominal_bayar} (No. {no_kwitansi}) untuk paket {nama_paket} telah diverifikasi. Sisa tagihan: Rp {sisa_tagihan}.',
  updated_by               UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_app_settings_active_period
    FOREIGN KEY (tenant_id, active_period_id)
    REFERENCES public.arisan_periods(tenant_id, id)
    ON DELETE SET NULL
);

-- 2.4 Per-Tenant Atomic Sequences (Penomoran kode KTR/KSM/PAY/PO per tenant)
CREATE TABLE IF NOT EXISTS public.tenant_sequences (
  tenant_id  UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  seq_key    TEXT NOT NULL CHECK (length(trim(seq_key)) > 0),
  last_value BIGINT NOT NULL DEFAULT 0 CHECK (last_value >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq_key)
);

-- 2.5 Collectors (Kolektor / Koordinator Lapangan per Tenant)
CREATE TABLE IF NOT EXISTS public.collectors (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  collector_code     TEXT NOT NULL CHECK (length(trim(collector_code)) > 0),
  full_name          TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
  phone              TEXT NOT NULL CHECK (length(trim(phone)) >= 6),
  address            TEXT,
  bank_name          TEXT,
  bank_account_no    TEXT,
  bank_account_name  TEXT,
  custom_reward_rate NUMERIC(5,4) CHECK (custom_reward_rate IS NULL OR (custom_reward_rate >= 0 AND custom_reward_rate <= 0.5000)),
  is_active          BOOLEAN NOT NULL DEFAULT TRUE,
  joined_at          DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Jakarta')::date),
  notes              TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_collectors_tenant_id    UNIQUE (tenant_id, id),
  CONSTRAINT uq_collectors_tenant_code  UNIQUE (tenant_id, collector_code),
  CONSTRAINT uq_collectors_tenant_phone UNIQUE (tenant_id, phone)
);

-- 2.6 Profiles (Pemetaan auth.users.id -> {tenant_id, role, collector_id}, Fondasi RLS)
CREATE TABLE IF NOT EXISTS public.profiles (
  id           UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tenant_id    UUID REFERENCES public.tenants(id) ON DELETE RESTRICT,
  role         public.user_role_enum NOT NULL,
  collector_id UUID,
  full_name    TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
  phone        TEXT,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_profiles_collector
    FOREIGN KEY (tenant_id, collector_id)
    REFERENCES public.collectors(tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT chk_profiles_role_binding CHECK (
    (role = 'super_admin' AND collector_id IS NULL) OR
    (role IN ('owner', 'admin') AND tenant_id IS NOT NULL AND collector_id IS NULL) OR
    (role = 'collector' AND tenant_id IS NOT NULL AND collector_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_collector_id
  ON public.profiles (collector_id)
  WHERE collector_id IS NOT NULL;

-- 2.7 Profile Invitations (Pre-provisioning mapping email -> role/tenant/collector)
CREATE TABLE IF NOT EXISTS public.profile_invitations (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  email        TEXT NOT NULL CHECK (length(trim(email)) > 3),
  role         public.user_role_enum NOT NULL CHECK (role IN ('owner', 'admin', 'collector')),
  collector_id UUID,
  full_name    TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
  phone        TEXT,
  invited_by   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_profile_invitations_collector
    FOREIGN KEY (tenant_id, collector_id)
    REFERENCES public.collectors(tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT chk_profile_invitations_role CHECK (
    (role IN ('owner', 'admin') AND collector_id IS NULL) OR
    (role = 'collector' AND collector_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_profile_invitations_email_lower
  ON public.profile_invitations (lower(trim(email)));

-- 2.8 Products (Master Barang per Tenant — HPP rahasia untuk Owner/Admin)
CREATE TABLE IF NOT EXISTS public.products (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  sku                  TEXT NOT NULL CHECK (length(trim(sku)) > 0),
  name                 TEXT NOT NULL CHECK (length(trim(name)) > 0),
  category             public.product_category_enum NOT NULL,
  unit                 public.product_unit_enum NOT NULL,
  current_cost_price   BIGINT NOT NULL CHECK (current_cost_price >= 0),
  estimated_sell_price BIGINT NOT NULL CHECK (estimated_sell_price >= 0),
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,
  notes                TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_products_tenant_id  UNIQUE (tenant_id, id),
  CONSTRAINT uq_products_tenant_sku UNIQUE (tenant_id, sku)
);

-- 2.9 Product Price History (Append-Only Audit Log Harga Modal & Jual)
CREATE TABLE IF NOT EXISTS public.product_price_history (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  product_id     UUID NOT NULL,
  old_cost_price BIGINT CHECK (old_cost_price IS NULL OR old_cost_price >= 0),
  new_cost_price BIGINT NOT NULL CHECK (new_cost_price >= 0),
  old_sell_price BIGINT CHECK (old_sell_price IS NULL OR old_sell_price >= 0),
  new_sell_price BIGINT NOT NULL CHECK (new_sell_price >= 0),
  changed_by     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reason         TEXT,
  changed_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_price_history_product
    FOREIGN KEY (tenant_id, product_id)
    REFERENCES public.products(tenant_id, id)
    ON DELETE RESTRICT
);

-- 2.10 Packages (Master Paket Bundling per Tenant)
CREATE TABLE IF NOT EXISTS public.packages (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  period_id              UUID,
  code                   TEXT NOT NULL CHECK (length(trim(code)) > 0),
  name                   TEXT NOT NULL CHECK (length(trim(name)) > 0),
  description            TEXT,
  bundle_discount_amount BIGINT NOT NULL DEFAULT 0 CHECK (bundle_discount_amount >= 0),
  is_active              BOOLEAN NOT NULL DEFAULT TRUE,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_packages_tenant_id   UNIQUE (tenant_id, id),
  CONSTRAINT uq_packages_tenant_code UNIQUE (tenant_id, code),
  CONSTRAINT fk_packages_period
    FOREIGN KEY (tenant_id, period_id)
    REFERENCES public.arisan_periods(tenant_id, id)
    ON DELETE SET NULL
);

-- 2.11 Package Items (BOM Paket — cache nama/satuan agar Kolektor bisa baca tanpa akses HPP)
CREATE TABLE IF NOT EXISTS public.package_items (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  package_id         UUID NOT NULL,
  product_id         UUID NOT NULL,
  product_name_cache TEXT NOT NULL DEFAULT '',
  product_unit_cache public.product_unit_enum NOT NULL DEFAULT 'pcs',
  qty                INTEGER NOT NULL CHECK (qty > 0),
  unit_sell_price    BIGINT NOT NULL CHECK (unit_sell_price >= 0),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_package_items_pkg_prod UNIQUE (tenant_id, package_id, product_id),
  CONSTRAINT fk_package_items_package
    FOREIGN KEY (tenant_id, package_id)
    REFERENCES public.packages(tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_package_items_product
    FOREIGN KEY (tenant_id, product_id)
    REFERENCES public.products(tenant_id, id)
    ON DELETE RESTRICT
);

-- 2.12 Consumers (Konsumen — TANPA akun login, dikelola oleh Kolektor/Admin)
CREATE TABLE IF NOT EXISTS public.consumers (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  collector_id  UUID NOT NULL,
  consumer_code TEXT NOT NULL CHECK (length(trim(consumer_code)) > 0),
  full_name     TEXT NOT NULL CHECK (length(trim(full_name)) > 0),
  phone         TEXT NOT NULL CHECK (length(trim(phone)) >= 6),
  address       TEXT,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  notes         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_consumers_tenant_id   UNIQUE (tenant_id, id),
  CONSTRAINT uq_consumers_tenant_code UNIQUE (tenant_id, consumer_code),
  CONSTRAINT fk_consumers_collector
    FOREIGN KEY (tenant_id, collector_id)
    REFERENCES public.collectors(tenant_id, id)
    ON DELETE RESTRICT
);

-- 2.13 Subscriptions (Kontrak Cicilan Paket — Harga & Reward Rate DIKUNCI saat dibuat)
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  period_id                UUID,
  contract_number          TEXT NOT NULL CHECK (length(trim(contract_number)) > 0),
  consumer_id              UUID NOT NULL,
  collector_id             UUID NOT NULL,
  package_id               UUID NOT NULL,
  package_name_snapshot    TEXT NOT NULL CHECK (length(trim(package_name_snapshot)) > 0),
  tenor_months             INTEGER NOT NULL CHECK (tenor_months IN (10, 11, 12)),
  start_date               DATE NOT NULL,
  first_due_date           DATE NOT NULL,
  bundle_discount_snapshot BIGINT NOT NULL DEFAULT 0 CHECK (bundle_discount_snapshot >= 0),
  total_package_price      BIGINT NOT NULL CHECK (total_package_price > 0),
  down_payment_amount      BIGINT NOT NULL DEFAULT 0 CHECK (down_payment_amount >= 0 AND down_payment_amount < total_package_price),
  reward_rate              NUMERIC(5,4) NOT NULL CHECK (reward_rate >= 0 AND reward_rate <= 0.5000),
  reward_includes_late_fee BOOLEAN NOT NULL DEFAULT FALSE,
  expected_reward_amount   BIGINT NOT NULL CHECK (expected_reward_amount >= 0),
  credit_balance           BIGINT NOT NULL DEFAULT 0 CHECK (credit_balance >= 0),
  status                   public.subscription_status_enum NOT NULL DEFAULT 'active',
  fulfillment_status       public.fulfillment_status_enum NOT NULL DEFAULT 'pending',
  completed_at             TIMESTAMPTZ,
  delivered_at             TIMESTAMPTZ,
  cancelled_at             TIMESTAMPTZ,
  cancellation_reason      TEXT,
  idempotency_key          TEXT,
  notes                    TEXT,
  created_by               UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_subscriptions_tenant_id       UNIQUE (tenant_id, id),
  CONSTRAINT uq_subscriptions_tenant_contract UNIQUE (tenant_id, contract_number),
  CONSTRAINT chk_subscriptions_dates          CHECK (first_due_date >= start_date),
  CONSTRAINT fk_subscriptions_period
    FOREIGN KEY (tenant_id, period_id)
    REFERENCES public.arisan_periods(tenant_id, id)
    ON DELETE SET NULL,
  CONSTRAINT fk_subscriptions_consumer
    FOREIGN KEY (tenant_id, consumer_id)
    REFERENCES public.consumers(tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_subscriptions_collector
    FOREIGN KEY (tenant_id, collector_id)
    REFERENCES public.collectors(tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_subscriptions_package
    FOREIGN KEY (tenant_id, package_id)
    REFERENCES public.packages(tenant_id, id)
    ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_subscriptions_tenant_idempotency
  ON public.subscriptions (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 2.14 Subscription Items (Immutable Snapshot BOM & HPP saat Kontrak Dibuat)
CREATE TABLE IF NOT EXISTS public.subscription_items (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  subscription_id        UUID NOT NULL,
  product_id             UUID NOT NULL,
  product_sku            TEXT NOT NULL,
  product_name           TEXT NOT NULL,
  product_unit           public.product_unit_enum NOT NULL,
  qty                    INTEGER NOT NULL CHECK (qty > 0),
  locked_unit_cost_price BIGINT NOT NULL CHECK (locked_unit_cost_price >= 0),
  locked_unit_sell_price BIGINT NOT NULL CHECK (locked_unit_sell_price >= 0),
  locked_subtotal_cost   BIGINT GENERATED ALWAYS AS (qty::BIGINT * locked_unit_cost_price) STORED,
  locked_subtotal_sell   BIGINT GENERATED ALWAYS AS (qty::BIGINT * locked_unit_sell_price) STORED,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_subscription_items_sub_prod UNIQUE (tenant_id, subscription_id, product_id),
  CONSTRAINT fk_subscription_items_subscription
    FOREIGN KEY (tenant_id, subscription_id)
    REFERENCES public.subscriptions(tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_subscription_items_product
    FOREIGN KEY (tenant_id, product_id)
    REFERENCES public.products(tenant_id, id)
    ON DELETE RESTRICT
);

-- 2.15 Installments (Jadwal Cicilan Auto-Generate Anti-Selisih: 0=DP, 1..N=Bulanan)
CREATE TABLE IF NOT EXISTS public.installments (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  subscription_id   UUID NOT NULL,
  installment_no    INTEGER NOT NULL CHECK (installment_no >= 0 AND installment_no <= 12),
  is_down_payment   BOOLEAN GENERATED ALWAYS AS (installment_no = 0) STORED,
  due_date          DATE NOT NULL,
  amount_due        BIGINT NOT NULL CHECK (amount_due > 0),
  amount_paid       BIGINT NOT NULL DEFAULT 0 CHECK (amount_paid >= 0 AND amount_paid <= amount_due),
  late_fee_assessed BIGINT NOT NULL DEFAULT 0 CHECK (late_fee_assessed >= 0),
  late_fee_waived   BIGINT NOT NULL DEFAULT 0 CHECK (late_fee_waived >= 0),
  late_fee_paid     BIGINT NOT NULL DEFAULT 0 CHECK (late_fee_paid >= 0),
  status            public.installment_status_enum NOT NULL DEFAULT 'unpaid',
  paid_at           TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_installments_tenant_id     UNIQUE (tenant_id, id),
  CONSTRAINT uq_installments_sub_no        UNIQUE (tenant_id, subscription_id, installment_no),
  CONSTRAINT chk_installments_status_match CHECK (
    (status = 'unpaid'  AND amount_paid = 0) OR
    (status = 'partial' AND amount_paid > 0 AND amount_paid < amount_due) OR
    (status = 'paid'    AND amount_paid = amount_due)
  ),
  CONSTRAINT fk_installments_subscription
    FOREIGN KEY (tenant_id, subscription_id)
    REFERENCES public.subscriptions(tenant_id, id)
    ON DELETE CASCADE
);

-- 2.16 Installment Fee Waivers (Audit Trail Keringanan / Pembebasan Denda oleh Admin)
CREATE TABLE IF NOT EXISTS public.installment_fee_waivers (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  installment_id  UUID NOT NULL,
  subscription_id UUID NOT NULL,
  waived_amount   BIGINT NOT NULL CHECK (waived_amount > 0),
  reason          TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  waived_by       UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  waived_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_fee_waivers_installment
    FOREIGN KEY (tenant_id, installment_id)
    REFERENCES public.installments(tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_fee_waivers_subscription
    FOREIGN KEY (tenant_id, subscription_id)
    REFERENCES public.subscriptions(tenant_id, id)
    ON DELETE CASCADE
);

-- 2.17 Payments (Setoran dari Kolektor -> Pending -> Verified / Rejected / Reversed)
CREATE TABLE IF NOT EXISTS public.payments (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                 UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  receipt_number            TEXT NOT NULL CHECK (length(trim(receipt_number)) > 0),
  subscription_id           UUID NOT NULL,
  collector_id              UUID NOT NULL,
  target_installment_id     UUID,
  amount                    BIGINT NOT NULL CHECK (amount > 0),
  payment_method            public.payment_method_enum NOT NULL,
  paid_at                   TIMESTAMPTZ NOT NULL DEFAULT now(),
  proof_path                TEXT,
  notes                     TEXT,
  status                    public.payment_status_enum NOT NULL DEFAULT 'pending',
  principal_allocated       BIGINT NOT NULL DEFAULT 0 CHECK (principal_allocated >= 0),
  late_fee_allocated        BIGINT NOT NULL DEFAULT 0 CHECK (late_fee_allocated >= 0),
  unallocated_credit_amount BIGINT NOT NULL DEFAULT 0 CHECK (unallocated_credit_amount >= 0),
  submitted_by              UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_by               UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at               TIMESTAMPTZ,
  rejected_by               UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  rejected_at               TIMESTAMPTZ,
  rejection_reason          TEXT,
  reversed_by               UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reversed_at               TIMESTAMPTZ,
  reversal_reason           TEXT,
  idempotency_key           TEXT,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_payments_tenant_id      UNIQUE (tenant_id, id),
  CONSTRAINT uq_payments_tenant_receipt UNIQUE (tenant_id, receipt_number),
  CONSTRAINT chk_payments_proof_non_cash CHECK (
    payment_method = 'cash' OR (proof_path IS NOT NULL AND length(trim(proof_path)) > 0)
  ),
  CONSTRAINT chk_payments_verified_balance CHECK (
    status <> 'verified' OR (principal_allocated + late_fee_allocated + unallocated_credit_amount = amount)
  ),
  CONSTRAINT chk_payments_rejected_reason CHECK (
    status <> 'rejected' OR (rejection_reason IS NOT NULL AND length(trim(rejection_reason)) > 0)
  ),
  CONSTRAINT chk_payments_reversed_reason CHECK (
    status <> 'reversed' OR (reversal_reason IS NOT NULL AND length(trim(reversal_reason)) > 0)
  ),
  CONSTRAINT fk_payments_subscription
    FOREIGN KEY (tenant_id, subscription_id)
    REFERENCES public.subscriptions(tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_payments_collector
    FOREIGN KEY (tenant_id, collector_id)
    REFERENCES public.collectors(tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_payments_target_installment
    FOREIGN KEY (tenant_id, target_installment_id)
    REFERENCES public.installments(tenant_id, id)
    ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_tenant_idempotency
  ON public.payments (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 2.18 Payment Allocations (Pemecahan FIFO ke Cicilan untuk Partial, Lintas-Cicilan, Pelunasan Awal & Reversal)
CREATE TABLE IF NOT EXISTS public.payment_allocations (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  payment_id          UUID NOT NULL,
  subscription_id     UUID NOT NULL,
  installment_id      UUID NOT NULL,
  principal_allocated BIGINT NOT NULL DEFAULT 0 CHECK (principal_allocated >= 0),
  late_fee_allocated  BIGINT NOT NULL DEFAULT 0 CHECK (late_fee_allocated >= 0),
  reversed_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_payment_allocations_positive CHECK (principal_allocated + late_fee_allocated > 0),
  CONSTRAINT fk_payment_allocations_payment
    FOREIGN KEY (tenant_id, payment_id)
    REFERENCES public.payments(tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_payment_allocations_subscription
    FOREIGN KEY (tenant_id, subscription_id)
    REFERENCES public.subscriptions(tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_payment_allocations_installment
    FOREIGN KEY (tenant_id, installment_id)
    REFERENCES public.installments(tenant_id, id)
    ON DELETE RESTRICT
);

-- 2.19 Reward Payouts (Pengajuan & Pencairan Reward Kolektor: requested -> approved -> paid / rejected)
CREATE TABLE IF NOT EXISTS public.reward_payouts (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                 UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  payout_number             TEXT NOT NULL CHECK (length(trim(payout_number)) > 0),
  collector_id              UUID NOT NULL,
  amount                    BIGINT NOT NULL CHECK (amount > 0),
  status                    public.payout_status_enum NOT NULL DEFAULT 'requested',
  bank_name_snapshot        TEXT,
  bank_account_no_snapshot  TEXT,
  bank_account_name_snapshot TEXT,
  proof_path                TEXT,
  notes                     TEXT,
  requested_by              UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  requested_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_by               UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at               TIMESTAMPTZ,
  paid_by                   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  paid_at                   TIMESTAMPTZ,
  rejected_by               UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  rejected_at               TIMESTAMPTZ,
  rejection_reason          TEXT,
  idempotency_key           TEXT,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_reward_payouts_tenant_id     UNIQUE (tenant_id, id),
  CONSTRAINT uq_reward_payouts_tenant_number UNIQUE (tenant_id, payout_number),
  CONSTRAINT chk_reward_payouts_rejected     CHECK (
    status <> 'rejected' OR (rejection_reason IS NOT NULL AND length(trim(rejection_reason)) > 0)
  ),
  CONSTRAINT fk_reward_payouts_collector
    FOREIGN KEY (tenant_id, collector_id)
    REFERENCES public.collectors(tenant_id, id)
    ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_reward_payouts_tenant_idempotency
  ON public.reward_payouts (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 2.20 Collector Reward Entries (IMMUTABLE APPEND-ONLY LEDGER — TIDAK PERNAH DIHAPUS/DIUBAH)
CREATE TABLE IF NOT EXISTS public.collector_reward_entries (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  collector_id        UUID NOT NULL,
  subscription_id     UUID,
  payment_id          UUID,
  payout_id           UUID,
  reference_entry_id  UUID,
  entry_type          public.reward_entry_type_enum NOT NULL,
  amount              BIGINT NOT NULL,
  base_amount         BIGINT NOT NULL DEFAULT 0 CHECK (base_amount >= 0),
  reward_rate_applied NUMERIC(5,4) CHECK (reward_rate_applied IS NULL OR (reward_rate_applied >= 0 AND reward_rate_applied <= 0.5000)),
  notes               TEXT,
  created_by          UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_reward_entries_tenant_id UNIQUE (tenant_id, id),
  CONSTRAINT chk_reward_entries_sign CHECK (
    (entry_type = 'credit'     AND amount > 0  AND payment_id IS NOT NULL) OR
    (entry_type = 'debit'      AND amount < 0  AND payout_id IS NOT NULL)  OR
    (entry_type = 'reversal'   AND amount <> 0 AND reference_entry_id IS NOT NULL) OR
    (entry_type = 'adjustment' AND amount <> 0)
  ),
  CONSTRAINT fk_reward_entries_collector
    FOREIGN KEY (tenant_id, collector_id)
    REFERENCES public.collectors(tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_reward_entries_subscription
    FOREIGN KEY (tenant_id, subscription_id)
    REFERENCES public.subscriptions(tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_reward_entries_payment
    FOREIGN KEY (tenant_id, payment_id)
    REFERENCES public.payments(tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_reward_entries_payout
    FOREIGN KEY (tenant_id, payout_id)
    REFERENCES public.reward_payouts(tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_reward_entries_reference
    FOREIGN KEY (tenant_id, reference_entry_id)
    REFERENCES public.collector_reward_entries(tenant_id, id)
    ON DELETE RESTRICT
);

-- Anti-Double-Reward & Anti-Double-Reversal & Anti-Double-Debit
CREATE UNIQUE INDEX IF NOT EXISTS uq_reward_entries_credit_payment
  ON public.collector_reward_entries (payment_id)
  WHERE entry_type = 'credit' AND payment_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_reward_entries_reversal_reference
  ON public.collector_reward_entries (reference_entry_id)
  WHERE entry_type = 'reversal' AND reference_entry_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_reward_entries_debit_payout
  ON public.collector_reward_entries (payout_id)
  WHERE entry_type = 'debit' AND payout_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- SECTION 3: PERFORMANCE & MULTI-TENANT INDEXES
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_profiles_tenant_role            ON public.profiles (tenant_id, role);
CREATE INDEX IF NOT EXISTS idx_arisan_periods_tenant_active    ON public.arisan_periods (tenant_id, is_active);
CREATE INDEX IF NOT EXISTS idx_products_tenant_category_active ON public.products (tenant_id, category, is_active);
CREATE INDEX IF NOT EXISTS idx_price_history_tenant_prod_date  ON public.product_price_history (tenant_id, product_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_packages_tenant_period_active   ON public.packages (tenant_id, period_id, is_active);
CREATE INDEX IF NOT EXISTS idx_package_items_tenant_package    ON public.package_items (tenant_id, package_id);
CREATE INDEX IF NOT EXISTS idx_package_items_tenant_product    ON public.package_items (tenant_id, product_id);
CREATE INDEX IF NOT EXISTS idx_collectors_tenant_active        ON public.collectors (tenant_id, is_active);
CREATE INDEX IF NOT EXISTS idx_consumers_tenant_collector      ON public.consumers (tenant_id, collector_id);
CREATE INDEX IF NOT EXISTS idx_consumers_tenant_phone          ON public.consumers (tenant_id, phone);
CREATE INDEX IF NOT EXISTS idx_subscriptions_tenant_collector  ON public.subscriptions (tenant_id, collector_id, status);
CREATE INDEX IF NOT EXISTS idx_subscriptions_tenant_consumer   ON public.subscriptions (tenant_id, consumer_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_tenant_package    ON public.subscriptions (tenant_id, package_id, status);
CREATE INDEX IF NOT EXISTS idx_subscriptions_tenant_period     ON public.subscriptions (tenant_id, period_id, status);
CREATE INDEX IF NOT EXISTS idx_subscriptions_tenant_tenor      ON public.subscriptions (tenant_id, tenor_months);
CREATE INDEX IF NOT EXISTS idx_sub_items_tenant_subscription   ON public.subscription_items (tenant_id, subscription_id);
CREATE INDEX IF NOT EXISTS idx_sub_items_tenant_product        ON public.subscription_items (tenant_id, product_id);
CREATE INDEX IF NOT EXISTS idx_installments_tenant_due_status  ON public.installments (tenant_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_installments_tenant_sub_no      ON public.installments (tenant_id, subscription_id, installment_no);
CREATE INDEX IF NOT EXISTS idx_fee_waivers_tenant_installment  ON public.installment_fee_waivers (tenant_id, installment_id);
CREATE INDEX IF NOT EXISTS idx_payments_tenant_status_date     ON public.payments (tenant_id, status, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_tenant_collector       ON public.payments (tenant_id, collector_id, status);
CREATE INDEX IF NOT EXISTS idx_payments_tenant_subscription    ON public.payments (tenant_id, subscription_id);
CREATE INDEX IF NOT EXISTS idx_allocations_tenant_payment      ON public.payment_allocations (tenant_id, payment_id);
CREATE INDEX IF NOT EXISTS idx_allocations_tenant_subscription ON public.payment_allocations (tenant_id, subscription_id) WHERE reversed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_allocations_tenant_installment  ON public.payment_allocations (tenant_id, installment_id) WHERE reversed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_reward_entries_tenant_collector ON public.collector_reward_entries (tenant_id, collector_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reward_entries_tenant_sub       ON public.collector_reward_entries (tenant_id, subscription_id);
CREATE INDEX IF NOT EXISTS idx_reward_entries_tenant_payment   ON public.collector_reward_entries (tenant_id, payment_id);
CREATE INDEX IF NOT EXISTS idx_reward_entries_tenant_payout    ON public.collector_reward_entries (tenant_id, payout_id);
CREATE INDEX IF NOT EXISTS idx_reward_entries_tenant_ref       ON public.collector_reward_entries (tenant_id, reference_entry_id);
CREATE INDEX IF NOT EXISTS idx_reward_payouts_tenant_collector ON public.reward_payouts (tenant_id, collector_id, status);
CREATE INDEX IF NOT EXISTS idx_app_settings_active_period      ON public.app_settings (tenant_id, active_period_id);
CREATE INDEX IF NOT EXISTS idx_profiles_tenant_collector       ON public.profiles (tenant_id, collector_id);
CREATE INDEX IF NOT EXISTS idx_profile_invitations_tenant_col  ON public.profile_invitations (tenant_id, collector_id);
CREATE INDEX IF NOT EXISTS idx_fee_waivers_tenant_sub          ON public.installment_fee_waivers (tenant_id, subscription_id);
CREATE INDEX IF NOT EXISTS idx_payments_target_installment     ON public.payments (tenant_id, target_installment_id);

-- ----------------------------------------------------------------------------
-- SECTION 4: SECURITY DEFINER RLS HELPERS & DOMAIN UTILITY FUNCTIONS
-- ----------------------------------------------------------------------------

-- 4.1 WIB Calendar Date (Asia/Jakarta = UTC+7)
CREATE OR REPLACE FUNCTION app.wib_today()
RETURNS DATE
LANGUAGE sql
STABLE
SET search_path = public, app, pg_temp
AS $$
  SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date;
$$;

-- 4.2 Service/SQL Editor Bypass Helper (STRICT BOOLEAN — NEVER NULL, kebal di dalam SECURITY DEFINER)
CREATE OR REPLACE FUNCTION app.is_service_bypass()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = public, app, pg_temp
AS $$
  SELECT COALESCE(
    (
      COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
      OR COALESCE(current_setting('role', true), '') = 'service_role'
      OR (
        auth.uid() IS NULL
        AND COALESCE(current_setting('role', true), 'none') IN ('none', 'postgres', 'supabase_admin')
        AND session_user IN ('postgres', 'supabase_admin')
      )
    ),
    FALSE
  );
$$;

-- 4.3 Current Authenticated User's Tenant ID (ANTI-REKURSI RLS)
CREATE OR REPLACE FUNCTION app.current_tenant_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.tenant_id
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.is_active = TRUE
  LIMIT 1;
$$;

-- 4.4 Current Authenticated User's Role (ANTI-REKURSI RLS)
CREATE OR REPLACE FUNCTION app.current_role()
RETURNS public.user_role_enum
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.role
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.is_active = TRUE
  LIMIT 1;
$$;

-- 4.5 Current Authenticated User's Collector ID (ANTI-REKURSI RLS)
CREATE OR REPLACE FUNCTION app.current_collector_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.collector_id
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.is_active = TRUE
  LIMIT 1;
$$;

-- 4.6 Convenience Role Predicates (STRICT BOOLEAN — NEVER NULL)
CREATE OR REPLACE FUNCTION app.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
  SELECT COALESCE(app.current_role() = 'super_admin'::public.user_role_enum, FALSE);
$$;

CREATE OR REPLACE FUNCTION app.is_tenant_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
  SELECT COALESCE(app.current_role() IN ('owner'::public.user_role_enum, 'admin'::public.user_role_enum), FALSE);
$$;

CREATE OR REPLACE FUNCTION app.is_collector()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
  SELECT COALESCE(app.current_role() = 'collector'::public.user_role_enum, FALSE);
$$;

CREATE OR REPLACE FUNCTION app.is_tenant_active(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.tenants t
    WHERE t.id = p_tenant_id AND t.status = 'active'
  );
$$;

-- 4.7 Atomic Per-Tenant Sequence Generator
CREATE OR REPLACE FUNCTION app.next_tenant_sequence(p_tenant_id UUID, p_seq_key TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_next BIGINT;
BEGIN
  INSERT INTO public.tenant_sequences (tenant_id, seq_key, last_value, updated_at)
  VALUES (p_tenant_id, p_seq_key, 1, now())
  ON CONFLICT (tenant_id, seq_key)
  DO UPDATE SET
    last_value = public.tenant_sequences.last_value + 1,
    updated_at = now()
  RETURNING last_value INTO v_next;

  RETURN v_next;
END;
$$;

-- 4.8 Single Source of Truth: Perhitungan Denda Berbasis Waktu (WIB)
CREATE OR REPLACE FUNCTION app.calculate_installment_late_fee(
  p_due_date              DATE,
  p_amount_due            BIGINT,
  p_status                public.installment_status_enum,
  p_late_fee_assessed     BIGINT,
  p_late_fee_enabled      BOOLEAN,
  p_grace_period_days     INTEGER,
  p_late_fee_type         public.late_fee_type_enum,
  p_late_fee_fixed_amount BIGINT,
  p_late_fee_rate         NUMERIC,
  p_late_fee_max_amount   BIGINT,
  p_as_of_date            DATE DEFAULT NULL
)
RETURNS BIGINT
LANGUAGE plpgsql
STABLE
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_today          DATE := COALESCE(p_as_of_date, app.wib_today());
  v_days_overdue   INTEGER;
  v_billable_days  INTEGER;
  v_computed       BIGINT := 0;
BEGIN
  -- Jika cicilan sudah lunas, gunakan denda yang sudah terkunci saat pelunasan
  IF p_status = 'paid' THEN
    RETURN COALESCE(p_late_fee_assessed, 0);
  END IF;

  IF NOT COALESCE(p_late_fee_enabled, FALSE) THEN
    RETURN COALESCE(p_late_fee_assessed, 0);
  END IF;

  v_days_overdue  := GREATEST(0, v_today - p_due_date);
  v_billable_days := GREATEST(0, v_days_overdue - COALESCE(p_grace_period_days, 0));

  IF v_billable_days <= 0 THEN
    RETURN COALESCE(p_late_fee_assessed, 0);
  END IF;

  CASE p_late_fee_type
    WHEN 'fixed_per_installment' THEN
      v_computed := COALESCE(p_late_fee_fixed_amount, 0);
    WHEN 'fixed_per_day' THEN
      v_computed := COALESCE(p_late_fee_fixed_amount, 0) * v_billable_days::BIGINT;
    WHEN 'percent_of_installment' THEN
      v_computed := ROUND(p_amount_due::NUMERIC * COALESCE(p_late_fee_rate, 0))::BIGINT;
    WHEN 'percent_per_day' THEN
      v_computed := ROUND(p_amount_due::NUMERIC * COALESCE(p_late_fee_rate, 0) * v_billable_days::NUMERIC)::BIGINT;
    ELSE
      v_computed := 0;
  END CASE;

  IF p_late_fee_max_amount IS NOT NULL THEN
    v_computed := LEAST(v_computed, p_late_fee_max_amount);
  END IF;

  RETURN GREATEST(COALESCE(p_late_fee_assessed, 0), GREATEST(0, v_computed));
END;
$$;

-- 4.9 Sync Auth Users with Pre-Provisioned Invitations (Helper untuk onboarding & seed)
CREATE OR REPLACE FUNCTION app.sync_all_existing_auth_invitations()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  WITH matched AS (
    INSERT INTO public.profiles (id, tenant_id, role, collector_id, full_name, phone, is_active)
    SELECT
      u.id,
      inv.tenant_id,
      inv.role,
      inv.collector_id,
      inv.full_name,
      inv.phone,
      TRUE
    FROM auth.users u
    JOIN public.profile_invitations inv
      ON lower(trim(inv.email)) = lower(trim(u.email))
    WHERE inv.accepted_at IS NULL
    ON CONFLICT (id) DO NOTHING
    RETURNING id
  )
  SELECT count(*) INTO v_count FROM matched;

  UPDATE public.profile_invitations inv
  SET accepted_at = now(), updated_at = now()
  FROM auth.users u
  JOIN public.profiles p ON p.id = u.id
  WHERE lower(trim(inv.email)) = lower(trim(u.email))
    AND inv.accepted_at IS NULL;

  RETURN v_count;
END;
$$;

-- Grant execute permissions on safe helper functions
GRANT EXECUTE ON FUNCTION app.wib_today() TO authenticated, anon, service_role;
GRANT EXECUTE ON FUNCTION app.is_service_bypass() TO authenticated, anon, service_role;
GRANT EXECUTE ON FUNCTION app.current_tenant_id() TO authenticated, anon, service_role;
GRANT EXECUTE ON FUNCTION app.current_role() TO authenticated, anon, service_role;
GRANT EXECUTE ON FUNCTION app.current_collector_id() TO authenticated, anon, service_role;
GRANT EXECUTE ON FUNCTION app.is_super_admin() TO authenticated, anon, service_role;
GRANT EXECUTE ON FUNCTION app.is_tenant_admin() TO authenticated, anon, service_role;
GRANT EXECUTE ON FUNCTION app.is_collector() TO authenticated, anon, service_role;
GRANT EXECUTE ON FUNCTION app.is_tenant_active(UUID) TO authenticated, anon, service_role;
GRANT EXECUTE ON FUNCTION app.calculate_installment_late_fee(
  DATE, BIGINT, public.installment_status_enum, BIGINT, BOOLEAN, INTEGER,
  public.late_fee_type_enum, BIGINT, NUMERIC, BIGINT, DATE
) TO authenticated, anon, service_role;

-- ----------------------------------------------------------------------------
-- SECTION 5: TRIGGER FUNCTIONS & TRIGGERS
-- ----------------------------------------------------------------------------

-- 5.1 Auto updated_at
CREATE OR REPLACE FUNCTION app.tg_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, app, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 5.2 Anti-Privilege-Escalation pada profiles
CREATE OR REPLACE FUNCTION app.tg_protect_profile_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role   public.user_role_enum := app.current_role();
  v_caller_tenant UUID := app.current_tenant_id();
BEGIN
  IF app.is_service_bypass() OR v_caller_role = 'super_admin' THEN
    RETURN NEW;
  END IF;

  -- User tidak boleh mengubah role, tenant_id, collector_id, atau is_active miliknya sendiri
  IF NEW.id = auth.uid() THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.collector_id IS DISTINCT FROM OLD.collector_id
       OR NEW.is_active IS DISTINCT FROM OLD.is_active THEN
      RAISE EXCEPTION 'Tidak diizinkan mengubah role, tenant, collector_id, atau status aktif akun sendiri';
    END IF;
    RETURN NEW;
  END IF;

  -- Owner/Admin hanya boleh mengelola user non-super_admin di tenant sendiri
  IF v_caller_role IN ('owner', 'admin') THEN
    IF OLD.tenant_id IS DISTINCT FROM v_caller_tenant OR NEW.tenant_id IS DISTINCT FROM v_caller_tenant THEN
      RAISE EXCEPTION 'Tidak diizinkan mengubah profil di luar tenant Anda';
    END IF;
    IF NEW.role = 'super_admin' OR OLD.role = 'super_admin' THEN
      RAISE EXCEPTION 'Owner/Admin tidak diizinkan menetapkan atau mengubah role super_admin';
    END IF;
    IF v_caller_role = 'admin' AND (OLD.role = 'owner' OR NEW.role = 'owner') THEN
      RAISE EXCEPTION 'Admin tidak diizinkan mengubah atau mengangkat role owner';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Akses ditolak untuk mengubah profil';
END;
$$;

-- 5.3 Auto-bind auth.users baru terhadap profile_invitations
CREATE OR REPLACE FUNCTION app.tg_sync_auth_user_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_inv RECORD;
BEGIN
  IF NEW.email IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_inv
  FROM public.profile_invitations
  WHERE lower(trim(email)) = lower(trim(NEW.email))
    AND accepted_at IS NULL
  LIMIT 1;

  IF FOUND THEN
    INSERT INTO public.profiles (id, tenant_id, role, collector_id, full_name, phone, is_active)
    VALUES (NEW.id, v_inv.tenant_id, v_inv.role, v_inv.collector_id, v_inv.full_name, v_inv.phone, TRUE)
    ON CONFLICT (id) DO NOTHING;

    UPDATE public.profile_invitations
    SET accepted_at = now(), updated_at = now()
    WHERE id = v_inv.id;
  END IF;

  RETURN NEW;
END;
$$;

-- 5.4 Auto-code untuk collectors & consumers bila kosong
CREATE OR REPLACE FUNCTION app.tg_collectors_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_candidate TEXT;
BEGIN
  IF NEW.collector_code IS NULL OR length(trim(NEW.collector_code)) = 0 THEN
    LOOP
      v_candidate := 'COL-' || lpad(app.next_tenant_sequence(NEW.tenant_id, 'collector')::TEXT, 4, '0');
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.collectors WHERE tenant_id = NEW.tenant_id AND collector_code = v_candidate
      );
    END LOOP;
    NEW.collector_code := v_candidate;
  END IF;
  NEW.phone := trim(NEW.phone);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION app.tg_consumers_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_candidate TEXT;
BEGIN
  IF NEW.consumer_code IS NULL OR length(trim(NEW.consumer_code)) = 0 THEN
    LOOP
      v_candidate := 'KSM-' || lpad(app.next_tenant_sequence(NEW.tenant_id, 'consumer')::TEXT, 5, '0');
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.consumers WHERE tenant_id = NEW.tenant_id AND consumer_code = v_candidate
      );
    END LOOP;
    NEW.consumer_code := v_candidate;
  END IF;
  NEW.phone := trim(NEW.phone);
  RETURN NEW;
END;
$$;

-- 5.5 Auto Price History + Sync Cache Nama/Satuan di package_items saat products berubah
CREATE OR REPLACE FUNCTION app.tg_products_after_write()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.product_price_history (
      tenant_id, product_id, old_cost_price, new_cost_price,
      old_sell_price, new_sell_price, changed_by, reason
    ) VALUES (
      NEW.tenant_id, NEW.id, NULL, NEW.current_cost_price,
      NULL, NEW.estimated_sell_price, auth.uid(), 'Harga awal master barang'
    );
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.current_cost_price IS DISTINCT FROM NEW.current_cost_price
       OR OLD.estimated_sell_price IS DISTINCT FROM NEW.estimated_sell_price THEN
      INSERT INTO public.product_price_history (
        tenant_id, product_id, old_cost_price, new_cost_price,
        old_sell_price, new_sell_price, changed_by, reason
      ) VALUES (
        NEW.tenant_id, NEW.id, OLD.current_cost_price, NEW.current_cost_price,
        OLD.estimated_sell_price, NEW.estimated_sell_price, auth.uid(),
        NULLIF(current_setting('app.price_change_reason', true), '')
      );
    END IF;

    IF OLD.name IS DISTINCT FROM NEW.name OR OLD.unit IS DISTINCT FROM NEW.unit THEN
      UPDATE public.package_items
      SET product_name_cache = NEW.name,
          product_unit_cache = NEW.unit,
          updated_at = now()
      WHERE tenant_id = NEW.tenant_id
        AND product_id = NEW.id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 5.6 Auto-fill product_name_cache & product_unit_cache pada package_items
CREATE OR REPLACE FUNCTION app.tg_package_items_fill_cache()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prod RECORD;
BEGIN
  SELECT name, unit, estimated_sell_price
  INTO v_prod
  FROM public.products
  WHERE tenant_id = NEW.tenant_id AND id = NEW.product_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produk tidak ditemukan di tenant ini';
  END IF;

  NEW.product_name_cache := v_prod.name;
  NEW.product_unit_cache := v_prod.unit;
  IF NEW.unit_sell_price IS NULL THEN
    NEW.unit_sell_price := v_prod.estimated_sell_price;
  END IF;

  RETURN NEW;
END;
$$;

-- 5.7 Subscriptions BEFORE INSERT: Kunci Harga, HPP, Reward Rate, Nomor Kontrak (Anti-Tamper)
CREATE OR REPLACE FUNCTION app.tg_subscriptions_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_pkg              RECORD;
  v_settings         RECORD;
  v_collector        RECORD;
  v_item_count       INTEGER;
  v_total_cost       BIGINT;
  v_total_gross_sell BIGINT;
  v_total_price      BIGINT;
  v_caller_role      public.user_role_enum := app.current_role();
BEGIN
  IF NOT app.is_tenant_active(NEW.tenant_id) THEN
    RAISE EXCEPTION 'Tenant tidak aktif, tidak dapat membuat kontrak baru';
  END IF;

  -- Pastikan paket valid & aktif milik tenant yang sama
  SELECT * INTO v_pkg
  FROM public.packages
  WHERE tenant_id = NEW.tenant_id AND id = NEW.package_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Paket tidak ditemukan di tenant ini';
  END IF;
  IF NOT v_pkg.is_active THEN
    RAISE EXCEPTION 'Paket % sudah tidak aktif', v_pkg.name;
  END IF;

  -- Hitung total HPP & harga jual langsung dari master package_items + products (snapshot terkunci)
  SELECT
    count(*),
    COALESCE(SUM(pi.qty::BIGINT * p.current_cost_price), 0),
    COALESCE(SUM(pi.qty::BIGINT * pi.unit_sell_price), 0)
  INTO v_item_count, v_total_cost, v_total_gross_sell
  FROM public.package_items pi
  JOIN public.products p
    ON p.tenant_id = pi.tenant_id AND p.id = pi.product_id
  WHERE pi.tenant_id = NEW.tenant_id
    AND pi.package_id = NEW.package_id;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'Paket % belum memiliki rincian barang (BOM kosong)', v_pkg.name;
  END IF;

  v_total_price := v_total_gross_sell - COALESCE(v_pkg.bundle_discount_amount, 0);
  IF v_total_price <= 0 THEN
    RAISE EXCEPTION 'Total harga jual paket harus lebih besar dari Rp 0 (saat ini: %)', v_total_price;
  END IF;

  -- Ambil konfigurasi tenant
  SELECT * INTO v_settings
  FROM public.app_settings
  WHERE tenant_id = NEW.tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengaturan tenant (app_settings) belum tersedia';
  END IF;

  -- Ambil data kolektor (cek custom_reward_rate)
  SELECT * INTO v_collector
  FROM public.collectors
  WHERE tenant_id = NEW.tenant_id AND id = NEW.collector_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kolektor tidak ditemukan di tenant ini';
  END IF;

  -- Normalisasi tanggal & DP
  NEW.down_payment_amount := COALESCE(NEW.down_payment_amount, 0);
  IF NEW.down_payment_amount < 0 OR NEW.down_payment_amount >= v_total_price THEN
    RAISE EXCEPTION 'Uang muka (DP) harus >= 0 dan lebih kecil dari total harga paket (Rp %)', v_total_price;
  END IF;

  IF (v_total_price - NEW.down_payment_amount) < NEW.tenor_months THEN
    RAISE EXCEPTION 'Sisa nominal cicilan (Rp %) terlalu kecil untuk dibagi tenor % bulan',
      (v_total_price - NEW.down_payment_amount), NEW.tenor_months;
  END IF;

  NEW.start_date := COALESCE(NEW.start_date, app.wib_today());
  IF NEW.first_due_date IS NULL THEN
    NEW.first_due_date := CASE
      WHEN NEW.down_payment_amount > 0 THEN (NEW.start_date + INTERVAL '1 month')::DATE
      ELSE NEW.start_date
    END;
  END IF;

  -- Kunci semua nilai finansial dari master (anti-tampering oleh kolektor!)
  -- Catatan: HPP terkunci disimpan khusus di subscription_items (RLS Admin-only) agar tidak terekspos ke kolektor
  NEW.period_id                := COALESCE(NEW.period_id, v_pkg.period_id, v_settings.active_period_id);
  NEW.package_name_snapshot    := v_pkg.name;
  NEW.bundle_discount_snapshot := COALESCE(v_pkg.bundle_discount_amount, 0);
  NEW.total_package_price      := v_total_price;

  IF v_caller_role = 'collector' OR NEW.reward_rate IS NULL THEN
    NEW.reward_rate := COALESCE(v_collector.custom_reward_rate, v_settings.default_reward_rate);
  END IF;

  IF v_caller_role = 'collector' OR NEW.reward_includes_late_fee IS NULL THEN
    NEW.reward_includes_late_fee := v_settings.reward_includes_late_fee;
  END IF;

  NEW.expected_reward_amount := ROUND(NEW.total_package_price::NUMERIC * NEW.reward_rate)::BIGINT;
  NEW.credit_balance         := 0;
  NEW.status                 := COALESCE(NEW.status, 'active');
  NEW.fulfillment_status     := COALESCE(NEW.fulfillment_status, 'pending');
  NEW.created_by             := COALESCE(NEW.created_by, auth.uid());

  IF NEW.contract_number IS NULL OR length(trim(NEW.contract_number)) = 0 THEN
    LOOP
      NEW.contract_number := 'KTR-' || to_char(NEW.start_date, 'YYYY') || '-' ||
                             lpad(app.next_tenant_sequence(NEW.tenant_id, 'subscription')::TEXT, 5, '0');
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.subscriptions
        WHERE tenant_id = NEW.tenant_id AND contract_number = NEW.contract_number
      );
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

-- 5.8 Subscriptions AFTER INSERT: Auto-Snapshot subscription_items + Auto-Generate Installments ANTI-SELISIH
CREATE OR REPLACE FUNCTION app.tg_subscriptions_after_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_financed_amount BIGINT;
  v_base_amount     BIGINT;
  v_remainder       BIGINT;
  v_idx             INTEGER;
BEGIN
  -- 1. Salin rincian paket ke subscription_items (SNAPSHOT HARGA TERKUNCI)
  INSERT INTO public.subscription_items (
    tenant_id, subscription_id, product_id,
    product_sku, product_name, product_unit,
    qty, locked_unit_cost_price, locked_unit_sell_price
  )
  SELECT
    NEW.tenant_id,
    NEW.id,
    p.id,
    p.sku,
    p.name,
    p.unit,
    pi.qty,
    p.current_cost_price,
    pi.unit_sell_price
  FROM public.package_items pi
  JOIN public.products p
    ON p.tenant_id = pi.tenant_id AND p.id = pi.product_id
  WHERE pi.tenant_id = NEW.tenant_id
    AND pi.package_id = NEW.package_id;

  -- 2. Generate cicilan DP (installment_no = 0) jika down_payment_amount > 0
  PERFORM set_config('app.allow_installment_rpc', '1', true);

  IF NEW.down_payment_amount > 0 THEN
    INSERT INTO public.installments (
      tenant_id, subscription_id, installment_no, due_date, amount_due
    ) VALUES (
      NEW.tenant_id, NEW.id, 0, NEW.start_date, NEW.down_payment_amount
    );
  END IF;

  -- 3. Generate cicilan 1..tenor_months dengan pembagian integer & sisa modulo ke cicilan TERAKHIR
  --    Dijamin SUM(installments.amount_due) = subscriptions.total_package_price PERSIS!
  v_financed_amount := NEW.total_package_price - NEW.down_payment_amount;
  v_base_amount     := v_financed_amount / NEW.tenor_months;
  v_remainder       := v_financed_amount % NEW.tenor_months;

  FOR v_idx IN 1..NEW.tenor_months LOOP
    INSERT INTO public.installments (
      tenant_id, subscription_id, installment_no, due_date, amount_due
    ) VALUES (
      NEW.tenant_id,
      NEW.id,
      v_idx,
      (NEW.first_due_date + make_interval(months => v_idx - 1))::DATE,
      CASE
        WHEN v_idx = NEW.tenor_months THEN v_base_amount + v_remainder
        ELSE v_base_amount
      END
    );
  END LOOP;

  RETURN NEW;
END;
$$;

-- 5.9 Lock Immutable Financial Columns on subscriptions
CREATE OR REPLACE FUNCTION app.tg_subscriptions_lock_financials()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, app, pg_temp
AS $$
BEGIN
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

-- 5.10 Immutability Guards (subscription_items, product_price_history, collector_reward_entries)
CREATE OR REPLACE FUNCTION app.tg_block_mutation_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, app, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Tabel %.% bersifat append-only/immutable dan tidak boleh diubah atau dihapus', TG_TABLE_SCHEMA, TG_TABLE_NAME;
END;
$$;

-- 5.11 Payments BEFORE INSERT: Auto receipt_number & anti-tamper status
CREATE OR REPLACE FUNCTION app.tg_payments_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_sub RECORD;
BEGIN
  IF NOT app.is_tenant_active(NEW.tenant_id) THEN
    RAISE EXCEPTION 'Tenant tidak aktif, tidak dapat mencatat setoran';
  END IF;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE tenant_id = NEW.tenant_id AND id = NEW.subscription_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kontrak tidak ditemukan di tenant ini';
  END IF;

  IF v_sub.status <> 'active' THEN
    RAISE EXCEPTION 'Setoran hanya dapat dicatat untuk kontrak berstatus active (status saat ini: %)', v_sub.status;
  END IF;

  -- Setoran baru WAJIB mulai dari pending (verifikasi hanya melalui rpc_verify_payment)
  IF NEW.status <> 'pending' THEN
    RAISE EXCEPTION 'Setoran baru harus berstatus pending; gunakan rpc_verify_payment untuk verifikasi';
  END IF;

  NEW.principal_allocated       := 0;
  NEW.late_fee_allocated        := 0;
  NEW.unallocated_credit_amount := 0;
  NEW.verified_by               := NULL;
  NEW.verified_at               := NULL;
  NEW.submitted_by              := COALESCE(NEW.submitted_by, auth.uid());
  NEW.paid_at                   := COALESCE(NEW.paid_at, now());

  IF NEW.receipt_number IS NULL OR length(trim(NEW.receipt_number)) = 0 THEN
    LOOP
      NEW.receipt_number := 'PAY-' || to_char((NEW.paid_at AT TIME ZONE 'Asia/Jakarta')::DATE, 'YYYY') || '-' ||
                            lpad(app.next_tenant_sequence(NEW.tenant_id, 'payment')::TEXT, 6, '0');
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.payments
        WHERE tenant_id = NEW.tenant_id AND receipt_number = NEW.receipt_number
      );
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

-- 5.12 Guard Direct Financial Mutations Outside Atomic RPCs (payments, installments, reward_payouts)
CREATE OR REPLACE FUNCTION app.tg_payments_guard_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, app, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Data setoran (payments) tidak boleh dihapus; gunakan rpc_reject_payment atau rpc_reverse_payment';
  END IF;

  IF current_setting('app.allow_payment_rpc', true) IS DISTINCT FROM '1' THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.subscription_id IS DISTINCT FROM OLD.subscription_id
       OR NEW.collector_id IS DISTINCT FROM OLD.collector_id
       OR NEW.principal_allocated IS DISTINCT FROM OLD.principal_allocated
       OR NEW.late_fee_allocated IS DISTINCT FROM OLD.late_fee_allocated
       OR NEW.unallocated_credit_amount IS DISTINCT FROM OLD.unallocated_credit_amount
       OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
       OR NEW.verified_at IS DISTINCT FROM OLD.verified_at THEN
      RAISE EXCEPTION 'Perubahan status/nominal setoran hanya diizinkan melalui RPC resmi (rpc_verify_payment / rpc_reject_payment / rpc_reverse_payment)';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION app.tg_installments_guard_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, app, pg_temp
AS $$
BEGIN
  IF current_setting('app.allow_installment_rpc', true) IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'Jadwal & saldo cicilan (installments) hanya boleh dimutasi oleh sistem/RPC resmi';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE OR REPLACE FUNCTION app.tg_reward_payouts_guard_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, app, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Data pencairan reward (reward_payouts) tidak boleh dihapus';
  END IF;

  IF current_setting('app.allow_payout_rpc', true) IS DISTINCT FROM '1' THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.collector_id IS DISTINCT FROM OLD.collector_id
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
      RAISE EXCEPTION 'Perubahan status pencairan reward hanya diizinkan melalui rpc_process_reward_payout';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Attach Triggers (Idempotent DROP + CREATE)
DROP TRIGGER IF EXISTS trg_tenants_updated_at ON public.tenants;
CREATE TRIGGER trg_tenants_updated_at BEFORE UPDATE ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_arisan_periods_updated_at ON public.arisan_periods;
CREATE TRIGGER trg_arisan_periods_updated_at BEFORE UPDATE ON public.arisan_periods
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_app_settings_updated_at ON public.app_settings;
CREATE TRIGGER trg_app_settings_updated_at BEFORE UPDATE ON public.app_settings
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_collectors_before_insert ON public.collectors;
CREATE TRIGGER trg_collectors_before_insert BEFORE INSERT ON public.collectors
  FOR EACH ROW EXECUTE FUNCTION app.tg_collectors_before_insert();

DROP TRIGGER IF EXISTS trg_collectors_updated_at ON public.collectors;
CREATE TRIGGER trg_collectors_updated_at BEFORE UPDATE ON public.collectors
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_profiles_protect_escalation ON public.profiles;
CREATE TRIGGER trg_profiles_protect_escalation BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION app.tg_protect_profile_escalation();

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_profile_invitations_updated_at ON public.profile_invitations;
CREATE TRIGGER trg_profile_invitations_updated_at BEFORE UPDATE ON public.profile_invitations
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

-- Auto-bind auth.users -> public.profiles saat user baru dibuat di Supabase Auth
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'auth' AND table_name = 'users') THEN
    DROP TRIGGER IF EXISTS trg_auth_users_sync_profile ON auth.users;
    CREATE TRIGGER trg_auth_users_sync_profile
      AFTER INSERT ON auth.users
      FOR EACH ROW EXECUTE FUNCTION app.tg_sync_auth_user_profile();
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Lewati pembuatan trigger pada auth.users (insufficient_privilege); gunakan app.sync_all_existing_auth_invitations() secara manual.';
END $$;

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_products_after_write ON public.products;
CREATE TRIGGER trg_products_after_write AFTER INSERT OR UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION app.tg_products_after_write();

DROP TRIGGER IF EXISTS trg_price_history_immutable ON public.product_price_history;
CREATE TRIGGER trg_price_history_immutable BEFORE UPDATE OR DELETE ON public.product_price_history
  FOR EACH ROW EXECUTE FUNCTION app.tg_block_mutation_immutable();

DROP TRIGGER IF EXISTS trg_packages_updated_at ON public.packages;
CREATE TRIGGER trg_packages_updated_at BEFORE UPDATE ON public.packages
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_package_items_fill_cache ON public.package_items;
CREATE TRIGGER trg_package_items_fill_cache BEFORE INSERT OR UPDATE OF product_id ON public.package_items
  FOR EACH ROW EXECUTE FUNCTION app.tg_package_items_fill_cache();

DROP TRIGGER IF EXISTS trg_package_items_updated_at ON public.package_items;
CREATE TRIGGER trg_package_items_updated_at BEFORE UPDATE ON public.package_items
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_consumers_before_insert ON public.consumers;
CREATE TRIGGER trg_consumers_before_insert BEFORE INSERT ON public.consumers
  FOR EACH ROW EXECUTE FUNCTION app.tg_consumers_before_insert();

DROP TRIGGER IF EXISTS trg_consumers_updated_at ON public.consumers;
CREATE TRIGGER trg_consumers_updated_at BEFORE UPDATE ON public.consumers
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_subscriptions_before_insert ON public.subscriptions;
CREATE TRIGGER trg_subscriptions_before_insert BEFORE INSERT ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION app.tg_subscriptions_before_insert();

DROP TRIGGER IF EXISTS trg_subscriptions_after_insert ON public.subscriptions;
CREATE TRIGGER trg_subscriptions_after_insert AFTER INSERT ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION app.tg_subscriptions_after_insert();

DROP TRIGGER IF EXISTS trg_subscriptions_lock_financials ON public.subscriptions;
CREATE TRIGGER trg_subscriptions_lock_financials BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION app.tg_subscriptions_lock_financials();

DROP TRIGGER IF EXISTS trg_subscriptions_updated_at ON public.subscriptions;
CREATE TRIGGER trg_subscriptions_updated_at BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_subscription_items_immutable ON public.subscription_items;
CREATE TRIGGER trg_subscription_items_immutable BEFORE UPDATE OR DELETE ON public.subscription_items
  FOR EACH ROW EXECUTE FUNCTION app.tg_block_mutation_immutable();

DROP TRIGGER IF EXISTS trg_installments_guard_mutation ON public.installments;
CREATE TRIGGER trg_installments_guard_mutation BEFORE UPDATE OR DELETE ON public.installments
  FOR EACH ROW EXECUTE FUNCTION app.tg_installments_guard_mutation();

DROP TRIGGER IF EXISTS trg_installments_updated_at ON public.installments;
CREATE TRIGGER trg_installments_updated_at BEFORE UPDATE ON public.installments
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_payments_before_insert ON public.payments;
CREATE TRIGGER trg_payments_before_insert BEFORE INSERT ON public.payments
  FOR EACH ROW EXECUTE FUNCTION app.tg_payments_before_insert();

DROP TRIGGER IF EXISTS trg_payments_guard_mutation ON public.payments;
CREATE TRIGGER trg_payments_guard_mutation BEFORE UPDATE OR DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION app.tg_payments_guard_mutation();

DROP TRIGGER IF EXISTS trg_payments_updated_at ON public.payments;
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_reward_payouts_guard_mutation ON public.reward_payouts;
CREATE TRIGGER trg_reward_payouts_guard_mutation BEFORE UPDATE OR DELETE ON public.reward_payouts
  FOR EACH ROW EXECUTE FUNCTION app.tg_reward_payouts_guard_mutation();

DROP TRIGGER IF EXISTS trg_reward_payouts_updated_at ON public.reward_payouts;
CREATE TRIGGER trg_reward_payouts_updated_at BEFORE UPDATE ON public.reward_payouts
  FOR EACH ROW EXECUTE FUNCTION app.tg_set_updated_at();

DROP TRIGGER IF EXISTS trg_reward_entries_immutable ON public.collector_reward_entries;
CREATE TRIGGER trg_reward_entries_immutable BEFORE UPDATE OR DELETE ON public.collector_reward_entries
  FOR EACH ROW EXECUTE FUNCTION app.tg_block_mutation_immutable();

-- ----------------------------------------------------------------------------
-- SECTION 6: TRANSACTIONAL RPC FUNCTIONS (ATOMIC, RBAC-CHECKED, ANTI-RACE)
-- ----------------------------------------------------------------------------

-- 6.1 RPC: Buat Kontrak Baru (Atomic Snapshot + Auto-Generate Installments)
CREATE OR REPLACE FUNCTION public.rpc_create_subscription(
  p_consumer_id         UUID,
  p_package_id          UUID,
  p_tenor_months        INTEGER,
  p_start_date          DATE DEFAULT NULL,
  p_first_due_date      DATE DEFAULT NULL,
  p_down_payment_amount BIGINT DEFAULT 0,
  p_collector_id        UUID DEFAULT NULL,
  p_period_id           UUID DEFAULT NULL,
  p_notes               TEXT DEFAULT NULL,
  p_idempotency_key     TEXT DEFAULT NULL,
  p_tenant_id           UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role    public.user_role_enum := app.current_role();
  v_tenant_id      UUID;
  v_collector_id   UUID;
  v_consumer       RECORD;
  v_existing_id    UUID;
  v_new_id         UUID;
BEGIN
  IF app.is_service_bypass() OR v_caller_role = 'super_admin' THEN
    v_tenant_id := COALESCE(p_tenant_id, (SELECT tenant_id FROM public.consumers WHERE id = p_consumer_id));
  ELSIF v_caller_role IN ('owner', 'admin', 'collector') THEN
    v_tenant_id := app.current_tenant_id();
  ELSE
    RAISE EXCEPTION 'Akses ditolak: pengguna tidak memiliki peran yang sah';
  END IF;

  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id tidak dapat ditentukan';
  END IF;

  -- Cek idempotency key (aman untuk double-tap PWA)
  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT id INTO v_existing_id
    FROM public.subscriptions
    WHERE tenant_id = v_tenant_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing_id;
    END IF;
  END IF;

  SELECT * INTO v_consumer
  FROM public.consumers
  WHERE tenant_id = v_tenant_id AND id = p_consumer_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Konsumen tidak ditemukan di tenant ini';
  END IF;

  IF v_caller_role = 'collector' THEN
    v_collector_id := app.current_collector_id();
    IF v_consumer.collector_id <> v_collector_id THEN
      RAISE EXCEPTION 'Kolektor hanya boleh membuat kontrak untuk konsumen yang direkrutnya sendiri';
    END IF;
  ELSE
    v_collector_id := COALESCE(p_collector_id, v_consumer.collector_id);
  END IF;

  INSERT INTO public.subscriptions (
    tenant_id, period_id, consumer_id, collector_id, package_id,
    tenor_months, start_date, first_due_date, down_payment_amount,
    notes, idempotency_key, created_by
  ) VALUES (
    v_tenant_id, p_period_id, p_consumer_id, v_collector_id, p_package_id,
    p_tenor_months, COALESCE(p_start_date, app.wib_today()), p_first_due_date,
    COALESCE(p_down_payment_amount, 0), p_notes, NULLIF(trim(p_idempotency_key), ''), auth.uid()
  )
  RETURNING id INTO v_new_id;

  RETURN v_new_id;
END;
$$;

-- 6.2 RPC: Catat Setoran Baru (Status selalu pending; dukung idempotency_key PWA)
CREATE OR REPLACE FUNCTION public.rpc_submit_payment(
  p_subscription_id       UUID,
  p_amount                BIGINT,
  p_payment_method        public.payment_method_enum,
  p_proof_path            TEXT DEFAULT NULL,
  p_paid_at               TIMESTAMPTZ DEFAULT NULL,
  p_target_installment_id UUID DEFAULT NULL,
  p_notes                 TEXT DEFAULT NULL,
  p_idempotency_key       TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role  public.user_role_enum := app.current_role();
  v_sub          RECORD;
  v_collector_id UUID;
  v_existing_id  UUID;
  v_new_id       UUID;
BEGIN
  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE id = p_subscription_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kontrak tidak ditemukan';
  END IF;

  -- Cek RBAC & Tenant Isolation
  IF app.is_service_bypass() OR v_caller_role = 'super_admin' THEN
    v_collector_id := v_sub.collector_id;
  ELSIF v_caller_role IN ('owner', 'admin') THEN
    IF v_sub.tenant_id <> app.current_tenant_id() THEN
      RAISE EXCEPTION 'Akses ditolak: kontrak milik tenant lain';
    END IF;
    v_collector_id := v_sub.collector_id;
  ELSIF v_caller_role = 'collector' THEN
    v_collector_id := app.current_collector_id();
    IF v_sub.tenant_id <> app.current_tenant_id() OR v_sub.collector_id <> v_collector_id THEN
      RAISE EXCEPTION 'Akses ditolak: kolektor hanya boleh mencatat setoran kontrak miliknya sendiri';
    END IF;
  ELSE
    RAISE EXCEPTION 'Akses ditolak';
  END IF;

  -- Idempotency check
  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT id INTO v_existing_id
    FROM public.payments
    WHERE tenant_id = v_sub.tenant_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing_id;
    END IF;
  END IF;

  INSERT INTO public.payments (
    tenant_id, subscription_id, collector_id, target_installment_id,
    amount, payment_method, paid_at, proof_path, notes, status,
    idempotency_key, submitted_by
  ) VALUES (
    v_sub.tenant_id, v_sub.id, v_collector_id, p_target_installment_id,
    p_amount, p_payment_method, COALESCE(p_paid_at, now()),
    NULLIF(trim(p_proof_path), ''), p_notes, 'pending',
    NULLIF(trim(p_idempotency_key), ''), auth.uid()
  )
  RETURNING id INTO v_new_id;

  RETURN v_new_id;
END;
$$;

-- 6.3 RPC: Verifikasi Setoran Atomik (FIFO Allocation + Denda + Pelunasan + Reward Kumulatif Exact)
CREATE OR REPLACE FUNCTION public.rpc_verify_payment(
  p_payment_id             UUID,
  p_waive_late_fee         BOOLEAN DEFAULT FALSE,
  p_waive_reason           TEXT DEFAULT NULL,
  p_allow_excess_as_credit BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role         public.user_role_enum := app.current_role();
  v_pay                 RECORD;
  v_sub                 RECORD;
  v_settings            RECORD;
  v_inst                RECORD;
  v_today               DATE := app.wib_today();
  v_remaining_cash      BIGINT;
  v_total_principal     BIGINT := 0;
  v_total_late_fee      BIGINT := 0;
  v_unallocated_credit  BIGINT := 0;
  v_gross_fee           BIGINT;
  v_net_fee_due         BIGINT;
  v_fee_alloc           BIGINT;
  v_principal_due       BIGINT;
  v_principal_alloc     BIGINT;
  v_new_amount_paid     BIGINT;
  v_new_status          public.installment_status_enum;
  v_unpaid_count        INTEGER;
  v_cum_verified_base   BIGINT;
  v_already_credited    BIGINT;
  v_target_cum_reward   BIGINT;
  v_reward_delta        BIGINT := 0;
  v_sub_status          public.subscription_status_enum;
BEGIN
  -- 1. Ambil payment TANPA lock dulu, hanya untuk tahu subscription-nya.
  SELECT * INTO v_pay
  FROM public.payments
  WHERE id = p_payment_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Setoran tidak ditemukan';
  END IF;

  -- 1b. ANTI-DEADLOCK: kunci baris KONTRAK lebih dulu, baru baris PAYMENT.
  --      Urutan lock (subscriptions -> payments) kini seragam dengan
  --      rpc_cancel_subscription & rpc_reverse_payment, sehingga tidak ada
  --      siklus lock berlawanan arah yang memicu deadlock.
  PERFORM 1 FROM public.subscriptions
   WHERE tenant_id = v_pay.tenant_id AND id = v_pay.subscription_id
   FOR UPDATE;

  SELECT * INTO v_pay
  FROM public.payments
  WHERE id = p_payment_id
  FOR UPDATE;

  -- 2. Validasi RBAC & Tenant (COALESCE(..., FALSE) anti NULL 3-valued logic)
  IF NOT COALESCE(
    app.is_service_bypass()
    OR v_caller_role = 'super_admin'
    OR (v_caller_role IN ('owner', 'admin') AND v_pay.tenant_id = app.current_tenant_id()),
    FALSE
  ) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Owner/Admin tenant yang berhak memverifikasi setoran';
  END IF;

  IF NOT app.is_tenant_active(v_pay.tenant_id) THEN
    RAISE EXCEPTION 'Tenant tidak aktif';
  END IF;

  IF v_pay.status <> 'pending' THEN
    RAISE EXCEPTION 'Setoran % tidak berstatus pending (status saat ini: %)', v_pay.receipt_number, v_pay.status;
  END IF;

  -- 3. Kunci baris kontrak
  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE tenant_id = v_pay.tenant_id AND id = v_pay.subscription_id
  FOR UPDATE;

  IF v_sub.status <> 'active' THEN
    RAISE EXCEPTION 'Kontrak % tidak berstatus active (status: %)', v_sub.contract_number, v_sub.status;
  END IF;

  SELECT * INTO v_settings
  FROM public.app_settings
  WHERE tenant_id = v_pay.tenant_id;

  v_remaining_cash := v_pay.amount;
  PERFORM set_config('app.allow_installment_rpc', '1', true);
  PERFORM set_config('app.allow_payment_rpc', '1', true);

  -- 4. Alokasi FIFO ke cicilan terlama yang belum lunas (termasuk DP #0 jika ada)
  FOR v_inst IN
    SELECT *
    FROM public.installments
    WHERE tenant_id = v_pay.tenant_id
      AND subscription_id = v_pay.subscription_id
      AND status IN ('unpaid', 'partial')
    ORDER BY installment_no ASC
    FOR UPDATE
  LOOP
    EXIT WHEN v_remaining_cash <= 0;

    -- Hitung denda berbasis waktu WIB
    v_gross_fee := app.calculate_installment_late_fee(
      v_inst.due_date, v_inst.amount_due, v_inst.status, v_inst.late_fee_assessed,
      v_settings.late_fee_enabled, v_settings.grace_period_days, v_settings.late_fee_type,
      v_settings.late_fee_fixed_amount, v_settings.late_fee_rate, v_settings.late_fee_max_amount,
      v_today
    );
    v_net_fee_due := GREATEST(0, v_gross_fee - v_inst.late_fee_waived - v_inst.late_fee_paid);

    -- Opsi pembebasan denda oleh Admin saat verifikasi (auditable)
    IF p_waive_late_fee AND v_net_fee_due > 0 THEN
      INSERT INTO public.installment_fee_waivers (
        tenant_id, installment_id, subscription_id, waived_amount, reason, waived_by
      ) VALUES (
        v_pay.tenant_id, v_inst.id, v_pay.subscription_id, v_net_fee_due,
        COALESCE(NULLIF(trim(p_waive_reason), ''), 'Pembebasan denda saat verifikasi setoran ' || v_pay.receipt_number),
        auth.uid()
      );

      UPDATE public.installments
      SET late_fee_assessed = GREATEST(late_fee_assessed, v_gross_fee),
          late_fee_waived   = late_fee_waived + v_net_fee_due
      WHERE id = v_inst.id;

      v_inst.late_fee_assessed := GREATEST(v_inst.late_fee_assessed, v_gross_fee);
      v_inst.late_fee_waived   := v_inst.late_fee_waived + v_net_fee_due;
      v_net_fee_due            := 0;
    END IF;

    -- Waterfall Prioritas 1: Denda jatuh tempo
    v_fee_alloc := LEAST(v_remaining_cash, v_net_fee_due);
    v_remaining_cash := v_remaining_cash - v_fee_alloc;

    -- Waterfall Prioritas 2: Pokok cicilan
    v_principal_due   := v_inst.amount_due - v_inst.amount_paid;
    v_principal_alloc := LEAST(v_remaining_cash, v_principal_due);
    v_remaining_cash  := v_remaining_cash - v_principal_alloc;

    IF (v_fee_alloc + v_principal_alloc) > 0 THEN
      INSERT INTO public.payment_allocations (
        tenant_id, payment_id, subscription_id, installment_id,
        principal_allocated, late_fee_allocated
      ) VALUES (
        v_pay.tenant_id, v_pay.id, v_pay.subscription_id, v_inst.id,
        v_principal_alloc, v_fee_alloc
      );

      v_new_amount_paid := v_inst.amount_paid + v_principal_alloc;
      v_new_status := CASE
        WHEN v_new_amount_paid = v_inst.amount_due THEN 'paid'::public.installment_status_enum
        WHEN v_new_amount_paid > 0                 THEN 'partial'::public.installment_status_enum
        ELSE 'unpaid'::public.installment_status_enum
      END;

      UPDATE public.installments
      SET amount_paid       = v_new_amount_paid,
          late_fee_paid     = late_fee_paid + v_fee_alloc,
          late_fee_assessed = CASE
                                WHEN v_new_status = 'paid' OR v_fee_alloc > 0
                                  THEN GREATEST(late_fee_assessed, v_gross_fee)
                                ELSE late_fee_assessed
                              END,
          status            = v_new_status,
          paid_at           = CASE WHEN v_new_status = 'paid' THEN now() ELSE paid_at END
      WHERE id = v_inst.id;

      v_total_principal := v_total_principal + v_principal_alloc;
      v_total_late_fee  := v_total_late_fee + v_fee_alloc;
    END IF;
  END LOOP;

  -- 5. Tangani kelebihan bayar melampaui seluruh sisa kontrak (anti salah ketik / fat-finger)
  IF v_remaining_cash > 0 THEN
    IF NOT p_allow_excess_as_credit THEN
      RAISE EXCEPTION 'Nominal setoran (Rp %) melebihi sisa seluruh tagihan kontrak sebesar Rp %. Koreksi nominal atau aktifkan p_allow_excess_as_credit=true untuk menyimpan kelebihan sebagai saldo kredit konsumen.',
        v_pay.amount, v_remaining_cash;
    END IF;
    v_unallocated_credit := v_remaining_cash;
    UPDATE public.subscriptions
    SET credit_balance = credit_balance + v_unallocated_credit
    WHERE id = v_sub.id;
  END IF;

  -- 6. Update status kontrak -> completed jika seluruh cicilan sudah paid
  SELECT count(*) INTO v_unpaid_count
  FROM public.installments
  WHERE tenant_id = v_pay.tenant_id
    AND subscription_id = v_pay.subscription_id
    AND status <> 'paid';

  v_sub_status := v_sub.status;
  IF v_unpaid_count = 0 THEN
    v_sub_status := 'completed';
    UPDATE public.subscriptions
    SET status = 'completed', completed_at = now()
    WHERE id = v_sub.id;
  END IF;

  -- 7. Finalisasi status payment -> verified
  UPDATE public.payments
  SET status                    = 'verified',
      principal_allocated       = v_total_principal,
      late_fee_allocated        = v_total_late_fee,
      unallocated_credit_amount = v_unallocated_credit,
      verified_by               = auth.uid(),
      verified_at               = now()
  WHERE id = v_pay.id;

  -- 8. Ledger Reward Kolektor: KUMULATIF EXACT ANTI-SELISIH PEMBULATAN
  SELECT COALESCE(SUM(
    CASE
      WHEN v_sub.reward_includes_late_fee THEN pa.principal_allocated + pa.late_fee_allocated
      ELSE pa.principal_allocated
    END
  ), 0)
  INTO v_cum_verified_base
  FROM public.payment_allocations pa
  WHERE pa.tenant_id = v_pay.tenant_id
    AND pa.subscription_id = v_pay.subscription_id
    AND pa.reversed_at IS NULL;

  SELECT COALESCE(SUM(cre.amount), 0)
  INTO v_already_credited
  FROM public.collector_reward_entries cre
  WHERE cre.tenant_id = v_pay.tenant_id
    AND cre.subscription_id = v_pay.subscription_id
    AND cre.entry_type IN ('credit', 'reversal');

  v_target_cum_reward := ROUND(v_cum_verified_base::NUMERIC * v_sub.reward_rate)::BIGINT;
  v_reward_delta      := GREATEST(0, v_target_cum_reward - v_already_credited);

  IF v_reward_delta > 0 THEN
    INSERT INTO public.collector_reward_entries (
      tenant_id, collector_id, subscription_id, payment_id,
      entry_type, amount, base_amount, reward_rate_applied, notes, created_by
    ) VALUES (
      v_pay.tenant_id,
      v_pay.collector_id,
      v_pay.subscription_id,
      v_pay.id,
      'credit',
      v_reward_delta,
      CASE WHEN v_sub.reward_includes_late_fee THEN v_total_principal + v_total_late_fee ELSE v_total_principal END,
      v_sub.reward_rate,
      'Reward terverifikasi dari setoran ' || v_pay.receipt_number,
      auth.uid()
    );
  END IF;

  RETURN jsonb_build_object(
    'payment_id',                v_pay.id,
    'receipt_number',            v_pay.receipt_number,
    'status',                    'verified',
    'principal_allocated',       v_total_principal,
    'late_fee_allocated',        v_total_late_fee,
    'unallocated_credit_amount', v_unallocated_credit,
    'reward_credited',           v_reward_delta,
    'subscription_status',       v_sub_status
  );
END;
$$;

-- 6.4 RPC: Tolak Setoran Pending (Tidak menyentuh cicilan maupun ledger reward)
CREATE OR REPLACE FUNCTION public.rpc_reject_payment(
  p_payment_id UUID,
  p_reason     TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role public.user_role_enum := app.current_role();
  v_pay         RECORD;
BEGIN
  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'Alasan penolakan (p_reason) wajib diisi';
  END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Setoran tidak ditemukan';
  END IF;

  IF NOT COALESCE(
    app.is_service_bypass()
    OR v_caller_role = 'super_admin'
    OR (v_caller_role IN ('owner', 'admin') AND v_pay.tenant_id = app.current_tenant_id()),
    FALSE
  ) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Owner/Admin tenant yang berhak menolak setoran';
  END IF;

  IF v_pay.status <> 'pending' THEN
    RAISE EXCEPTION 'Hanya setoran berstatus pending yang dapat ditolak (status saat ini: %)', v_pay.status;
  END IF;

  PERFORM set_config('app.allow_payment_rpc', '1', true);

  UPDATE public.payments
  SET status           = 'rejected',
      rejected_by      = auth.uid(),
      rejected_at      = now(),
      rejection_reason = trim(p_reason)
  WHERE id = v_pay.id;

  RETURN jsonb_build_object(
    'payment_id', v_pay.id,
    'receipt_number', v_pay.receipt_number,
    'status', 'rejected',
    'reason', trim(p_reason)
  );
END;
$$;

-- 6.5 RPC: Reversal Setoran Terverifikasi (Transfer Bounce / Salah Verifikasi — Reversible 100%)
CREATE OR REPLACE FUNCTION public.rpc_reverse_payment(
  p_payment_id UUID,
  p_reason     TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role     public.user_role_enum := app.current_role();
  v_pay             RECORD;
  v_sub             RECORD;
  v_alloc           RECORD;
  v_inst            RECORD;
  v_credit_entry    RECORD;
  v_new_amount_paid BIGINT;
  v_new_fee_paid    BIGINT;
  v_new_status      public.installment_status_enum;
  v_reversed_reward BIGINT := 0;
BEGIN
  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'Alasan reversal (p_reason) wajib diisi';
  END IF;

  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Setoran tidak ditemukan';
  END IF;

  IF NOT COALESCE(
    app.is_service_bypass()
    OR v_caller_role = 'super_admin'
    OR (v_caller_role IN ('owner', 'admin') AND v_pay.tenant_id = app.current_tenant_id()),
    FALSE
  ) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Owner/Admin tenant yang berhak membalikkan (reverse) setoran';
  END IF;

  IF v_pay.status <> 'verified' THEN
    RAISE EXCEPTION 'Hanya setoran berstatus verified yang dapat di-reverse (status saat ini: %)', v_pay.status;
  END IF;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE tenant_id = v_pay.tenant_id AND id = v_pay.subscription_id
  FOR UPDATE;

  IF v_sub.fulfillment_status = 'delivered' THEN
    RAISE EXCEPTION 'Setoran pada kontrak yang paketnya sudah dikirim (delivered) tidak dapat di-reverse secara otomatis';
  END IF;

  -- Cek saldo kredit overpayment sebelum ditarik balik
  IF v_pay.unallocated_credit_amount > 0 THEN
    IF v_sub.credit_balance < v_pay.unallocated_credit_amount THEN
      RAISE EXCEPTION 'Saldo kredit konsumen (Rp %) lebih kecil dari kelebihan bayar yang akan di-reverse (Rp %)',
        v_sub.credit_balance, v_pay.unallocated_credit_amount;
    END IF;
    UPDATE public.subscriptions
    SET credit_balance = credit_balance - v_pay.unallocated_credit_amount
    WHERE id = v_sub.id;
  END IF;

  PERFORM set_config('app.allow_installment_rpc', '1', true);
  PERFORM set_config('app.allow_payment_rpc', '1', true);

  -- Kembalikan setiap alokasi cicilan
  FOR v_alloc IN
    SELECT *
    FROM public.payment_allocations
    WHERE tenant_id = v_pay.tenant_id
      AND payment_id = v_pay.id
      AND reversed_at IS NULL
    ORDER BY id DESC
    FOR UPDATE
  LOOP
    SELECT * INTO v_inst
    FROM public.installments
    WHERE tenant_id = v_pay.tenant_id AND id = v_alloc.installment_id
    FOR UPDATE;

    v_new_amount_paid := GREATEST(0, v_inst.amount_paid - v_alloc.principal_allocated);
    v_new_fee_paid    := GREATEST(0, v_inst.late_fee_paid - v_alloc.late_fee_allocated);
    v_new_status := CASE
      WHEN v_new_amount_paid = v_inst.amount_due THEN 'paid'::public.installment_status_enum
      WHEN v_new_amount_paid > 0                 THEN 'partial'::public.installment_status_enum
      ELSE 'unpaid'::public.installment_status_enum
    END;

    UPDATE public.installments
    SET amount_paid   = v_new_amount_paid,
        late_fee_paid = v_new_fee_paid,
        status        = v_new_status,
        paid_at       = CASE WHEN v_new_status = 'paid' THEN paid_at ELSE NULL END
    WHERE id = v_inst.id;

    UPDATE public.payment_allocations
    SET reversed_at = now()
    WHERE id = v_alloc.id;
  END LOOP;

  -- Jika kontrak tadinya completed namun kini ada cicilan belum paid, kembalikan ke active
  IF v_sub.status = 'completed' AND EXISTS (
    SELECT 1 FROM public.installments
    WHERE tenant_id = v_pay.tenant_id
      AND subscription_id = v_sub.id
      AND status <> 'paid'
  ) THEN
    UPDATE public.subscriptions
    SET status = 'active', completed_at = NULL
    WHERE id = v_sub.id;
  END IF;

  -- Tandai payment sebagai reversed (tidak pernah dihapus)
  UPDATE public.payments
  SET status          = 'reversed',
      reversed_by     = auth.uid(),
      reversed_at     = now(),
      reversal_reason = trim(p_reason)
  WHERE id = v_pay.id;

  -- Buat baris reversal negatif di ledger reward (jika sebelumnya ada credit yang belum di-reverse)
  SELECT * INTO v_credit_entry
  FROM public.collector_reward_entries
  WHERE tenant_id = v_pay.tenant_id
    AND payment_id = v_pay.id
    AND entry_type = 'credit'
  LIMIT 1;

  IF FOUND AND NOT EXISTS (
    SELECT 1 FROM public.collector_reward_entries
    WHERE reference_entry_id = v_credit_entry.id AND entry_type = 'reversal'
  ) THEN
    INSERT INTO public.collector_reward_entries (
      tenant_id, collector_id, subscription_id, payment_id, reference_entry_id,
      entry_type, amount, base_amount, reward_rate_applied, notes, created_by
    ) VALUES (
      v_credit_entry.tenant_id,
      v_credit_entry.collector_id,
      v_credit_entry.subscription_id,
      v_credit_entry.payment_id,
      v_credit_entry.id,
      'reversal',
      -v_credit_entry.amount,
      v_credit_entry.base_amount,
      v_credit_entry.reward_rate_applied,
      'Reversal setoran ' || v_pay.receipt_number || ': ' || trim(p_reason),
      auth.uid()
    );
    v_reversed_reward := v_credit_entry.amount;
  END IF;

  RETURN jsonb_build_object(
    'payment_id',      v_pay.id,
    'receipt_number',  v_pay.receipt_number,
    'status',          'reversed',
    'reward_reversed', v_reversed_reward,
    'reason',          trim(p_reason)
  );
END;
$$;

-- 6.6 RPC: Pembebasan / Keringanan Denda Cicilan oleh Admin (Auditable)
CREATE OR REPLACE FUNCTION public.rpc_waive_installment_late_fee(
  p_installment_id UUID,
  p_waive_amount   BIGINT,
  p_reason         TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role public.user_role_enum := app.current_role();
  v_inst        RECORD;
  v_settings    RECORD;
  v_gross_fee   BIGINT;
  v_net_fee_due BIGINT;
BEGIN
  IF p_waive_amount IS NULL OR p_waive_amount <= 0 THEN
    RAISE EXCEPTION 'Nominal keringanan denda harus > 0';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'Alasan keringanan denda wajib diisi';
  END IF;

  SELECT * INTO v_inst FROM public.installments WHERE id = p_installment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cicilan tidak ditemukan';
  END IF;

  IF NOT COALESCE(
    app.is_service_bypass()
    OR v_caller_role = 'super_admin'
    OR (v_caller_role IN ('owner', 'admin') AND v_inst.tenant_id = app.current_tenant_id()),
    FALSE
  ) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Owner/Admin tenant yang berhak membebaskan denda';
  END IF;

  SELECT * INTO v_settings FROM public.app_settings WHERE tenant_id = v_inst.tenant_id;

  v_gross_fee := app.calculate_installment_late_fee(
    v_inst.due_date, v_inst.amount_due, v_inst.status, v_inst.late_fee_assessed,
    v_settings.late_fee_enabled, v_settings.grace_period_days, v_settings.late_fee_type,
    v_settings.late_fee_fixed_amount, v_settings.late_fee_rate, v_settings.late_fee_max_amount,
    app.wib_today()
  );

  v_net_fee_due := GREATEST(0, v_gross_fee - v_inst.late_fee_waived - v_inst.late_fee_paid);
  IF p_waive_amount > v_net_fee_due THEN
    RAISE EXCEPTION 'Nominal keringanan (Rp %) melebihi sisa denda berjalan (Rp %)', p_waive_amount, v_net_fee_due;
  END IF;

  PERFORM set_config('app.allow_installment_rpc', '1', true);

  INSERT INTO public.installment_fee_waivers (
    tenant_id, installment_id, subscription_id, waived_amount, reason, waived_by
  ) VALUES (
    v_inst.tenant_id, v_inst.id, v_inst.subscription_id, p_waive_amount, trim(p_reason), auth.uid()
  );

  UPDATE public.installments
  SET late_fee_assessed = GREATEST(late_fee_assessed, v_gross_fee),
      late_fee_waived   = late_fee_waived + p_waive_amount
  WHERE id = v_inst.id;

  RETURN jsonb_build_object(
    'installment_id',    v_inst.id,
    'waived_amount',     p_waive_amount,
    'remaining_fee_due', v_net_fee_due - p_waive_amount
  );
END;
$$;

-- 6.7 RPC: Pembatalan Kontrak + Auto-Reversal Reward Kolektor
CREATE OR REPLACE FUNCTION public.rpc_cancel_subscription(
  p_subscription_id UUID,
  p_reason          TEXT,
  p_reverse_rewards BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role           public.user_role_enum := app.current_role();
  v_sub                   RECORD;
  v_credit                RECORD;
  v_total_reversed_reward BIGINT := 0;
  v_rejected_pending      INTEGER := 0;
BEGIN
  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
    RAISE EXCEPTION 'Alasan pembatalan kontrak wajib diisi';
  END IF;

  SELECT * INTO v_sub FROM public.subscriptions WHERE id = p_subscription_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kontrak tidak ditemukan';
  END IF;

  IF NOT COALESCE(
    app.is_service_bypass()
    OR v_caller_role = 'super_admin'
    OR (v_caller_role IN ('owner', 'admin') AND v_sub.tenant_id = app.current_tenant_id()),
    FALSE
  ) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Owner/Admin tenant yang berhak membatalkan kontrak';
  END IF;

  IF v_sub.status = 'cancelled' THEN
    RAISE EXCEPTION 'Kontrak % sudah dibatalkan sebelumnya', v_sub.contract_number;
  END IF;
  IF v_sub.fulfillment_status = 'delivered' THEN
    RAISE EXCEPTION 'Kontrak % tidak dapat dibatalkan karena paket sudah dikirim (delivered)', v_sub.contract_number;
  END IF;

  -- Tolak otomatis semua setoran pending pada kontrak ini agar tidak diverifikasi belakangan
  PERFORM set_config('app.allow_payment_rpc', '1', true);
  WITH rej AS (
    UPDATE public.payments
    SET status           = 'rejected',
        rejected_by      = auth.uid(),
        rejected_at      = now(),
        rejection_reason = 'Otomatis ditolak karena kontrak dibatalkan: ' || trim(p_reason)
    WHERE tenant_id = v_sub.tenant_id
      AND subscription_id = v_sub.id
      AND status = 'pending'
    RETURNING id
  )
  SELECT count(*) INTO v_rejected_pending FROM rej;

  UPDATE public.subscriptions
  SET status              = 'cancelled',
      cancelled_at        = now(),
      cancellation_reason = trim(p_reason)
  WHERE id = v_sub.id;

  -- Reverse seluruh kredit reward yang belum pernah di-reverse
  IF p_reverse_rewards THEN
    FOR v_credit IN
      SELECT c.*
      FROM public.collector_reward_entries c
      WHERE c.tenant_id = v_sub.tenant_id
        AND c.subscription_id = v_sub.id
        AND c.entry_type = 'credit'
        AND NOT EXISTS (
          SELECT 1 FROM public.collector_reward_entries r
          WHERE r.reference_entry_id = c.id AND r.entry_type = 'reversal'
        )
    LOOP
      INSERT INTO public.collector_reward_entries (
        tenant_id, collector_id, subscription_id, payment_id, reference_entry_id,
        entry_type, amount, base_amount, reward_rate_applied, notes, created_by
      ) VALUES (
        v_credit.tenant_id, v_credit.collector_id, v_credit.subscription_id, v_credit.payment_id, v_credit.id,
        'reversal', -v_credit.amount, v_credit.base_amount, v_credit.reward_rate_applied,
        'Reversal otomatis pembatalan kontrak ' || v_sub.contract_number || ': ' || trim(p_reason),
        auth.uid()
      );
      v_total_reversed_reward := v_total_reversed_reward + v_credit.amount;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'subscription_id',         v_sub.id,
    'contract_number',         v_sub.contract_number,
    'status',                  'cancelled',
    'rejected_pending_count',  v_rejected_pending,
    'total_reward_reversed',   v_total_reversed_reward
  );
END;
$$;

-- 6.8 RPC: Ajukan Pencairan Reward Kolektor (Anti Double-Withdrawal Race Condition)
CREATE OR REPLACE FUNCTION public.rpc_request_reward_payout(
  p_amount          BIGINT,
  p_collector_id    UUID DEFAULT NULL,
  p_notes           TEXT DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role     public.user_role_enum := app.current_role();
  v_collector       RECORD;
  v_ledger_balance  BIGINT;
  v_reserved_amount BIGINT;
  v_available       BIGINT;
  v_existing_id     UUID;
  v_payout_no       TEXT;
  v_new_id          UUID;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Nominal pencairan harus lebih besar dari Rp 0';
  END IF;

  -- Tentukan kolektor & kunci baris collectors (FOR UPDATE -> serialize concurrent requests!)
  IF v_caller_role = 'collector' THEN
    SELECT * INTO v_collector
    FROM public.collectors
    WHERE tenant_id = app.current_tenant_id()
      AND id = app.current_collector_id()
    FOR UPDATE;
  ELSIF app.is_service_bypass() OR v_caller_role = 'super_admin' THEN
    SELECT * INTO v_collector
    FROM public.collectors
    WHERE id = p_collector_id
    FOR UPDATE;
  ELSIF v_caller_role IN ('owner', 'admin') THEN
    SELECT * INTO v_collector
    FROM public.collectors
    WHERE tenant_id = app.current_tenant_id()
      AND id = p_collector_id
    FOR UPDATE;
  ELSE
    RAISE EXCEPTION 'Akses ditolak';
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kolektor tidak ditemukan';
  END IF;

  IF NOT app.is_tenant_active(v_collector.tenant_id) THEN
    RAISE EXCEPTION 'Tenant tidak aktif';
  END IF;

  -- Idempotency check
  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT id INTO v_existing_id
    FROM public.reward_payouts
    WHERE tenant_id = v_collector.tenant_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing_id;
    END IF;
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_ledger_balance
  FROM public.collector_reward_entries
  WHERE tenant_id = v_collector.tenant_id AND collector_id = v_collector.id;

  SELECT COALESCE(SUM(amount), 0) INTO v_reserved_amount
  FROM public.reward_payouts
  WHERE tenant_id = v_collector.tenant_id
    AND collector_id = v_collector.id
    AND status IN ('requested', 'approved');

  v_available := v_ledger_balance - v_reserved_amount;

  IF p_amount > v_available THEN
    RAISE EXCEPTION 'Saldo reward tersedia tidak mencukupi (tersedia: Rp %, diajukan: Rp %)', v_available, p_amount;
  END IF;

  v_payout_no := 'PO-' || to_char(app.wib_today(), 'YYYY') || '-' ||
                 lpad(app.next_tenant_sequence(v_collector.tenant_id, 'payout')::TEXT, 5, '0');

  INSERT INTO public.reward_payouts (
    tenant_id, payout_number, collector_id, amount, status,
    bank_name_snapshot, bank_account_no_snapshot, bank_account_name_snapshot,
    notes, requested_by, idempotency_key
  ) VALUES (
    v_collector.tenant_id, v_payout_no, v_collector.id, p_amount, 'requested',
    v_collector.bank_name, v_collector.bank_account_no, v_collector.bank_account_name,
    p_notes, auth.uid(), NULLIF(trim(p_idempotency_key), '')
  )
  RETURNING id INTO v_new_id;

  RETURN v_new_id;
END;
$$;

-- 6.9 RPC: Proses Pencairan Reward oleh Admin (approve / pay / reject)
CREATE OR REPLACE FUNCTION public.rpc_process_reward_payout(
  p_payout_id  UUID,
  p_action     TEXT,
  p_proof_path TEXT DEFAULT NULL,
  p_reason     TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role    public.user_role_enum := app.current_role();
  v_payout         RECORD;
  v_ledger_balance BIGINT;
BEGIN
  IF p_action NOT IN ('approve', 'pay', 'reject') THEN
    RAISE EXCEPTION 'Aksi tidak dikenal: % (gunakan approve, pay, atau reject)', p_action;
  END IF;

  SELECT * INTO v_payout FROM public.reward_payouts WHERE id = p_payout_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengajuan pencairan tidak ditemukan';
  END IF;

  IF NOT COALESCE(
    app.is_service_bypass()
    OR v_caller_role = 'super_admin'
    OR (v_caller_role IN ('owner', 'admin') AND v_payout.tenant_id = app.current_tenant_id()),
    FALSE
  ) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Owner/Admin tenant yang berhak memproses pencairan reward';
  END IF;

  -- Kunci baris collector untuk mencegah race dengan reversal/payout lain
  PERFORM 1 FROM public.collectors WHERE id = v_payout.collector_id FOR UPDATE;
  PERFORM set_config('app.allow_payout_rpc', '1', true);

  IF p_action = 'approve' THEN
    IF v_payout.status <> 'requested' THEN
      RAISE EXCEPTION 'Hanya pengajuan berstatus requested yang dapat di-approve (status: %)', v_payout.status;
    END IF;
    UPDATE public.reward_payouts
    SET status = 'approved', approved_by = auth.uid(), approved_at = now()
    WHERE id = v_payout.id;

    RETURN jsonb_build_object('payout_id', v_payout.id, 'payout_number', v_payout.payout_number, 'status', 'approved');

  ELSIF p_action = 'reject' THEN
    IF v_payout.status NOT IN ('requested', 'approved') THEN
      RAISE EXCEPTION 'Hanya pengajuan berstatus requested/approved yang dapat ditolak (status: %)', v_payout.status;
    END IF;
    IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN
      RAISE EXCEPTION 'Alasan penolakan pencairan wajib diisi';
    END IF;
    UPDATE public.reward_payouts
    SET status = 'rejected', rejected_by = auth.uid(), rejected_at = now(), rejection_reason = trim(p_reason)
    WHERE id = v_payout.id;

    RETURN jsonb_build_object('payout_id', v_payout.id, 'payout_number', v_payout.payout_number, 'status', 'rejected');

  ELSIF p_action = 'pay' THEN
    IF v_payout.status NOT IN ('requested', 'approved') THEN
      RAISE EXCEPTION 'Hanya pengajuan berstatus requested/approved yang dapat dibayarkan (status: %)', v_payout.status;
    END IF;

    -- Re-check ledger balance (antisipasi jika ada reversal setoran di tengah proses pencairan!)
    SELECT COALESCE(SUM(amount), 0) INTO v_ledger_balance
    FROM public.collector_reward_entries
    WHERE tenant_id = v_payout.tenant_id AND collector_id = v_payout.collector_id;

    IF v_ledger_balance < v_payout.amount THEN
      RAISE EXCEPTION 'Saldo ledger kolektor saat ini (Rp %) tidak lagi mencukupi pencairan (Rp %), kemungkinan terjadi reversal setoran',
        v_ledger_balance, v_payout.amount;
    END IF;

    UPDATE public.reward_payouts
    SET status      = 'paid',
        approved_by = COALESCE(approved_by, auth.uid()),
        approved_at = COALESCE(approved_at, now()),
        paid_by     = auth.uid(),
        paid_at     = now(),
        proof_path  = COALESCE(NULLIF(trim(p_proof_path), ''), proof_path)
    WHERE id = v_payout.id;

    INSERT INTO public.collector_reward_entries (
      tenant_id, collector_id, payout_id, entry_type, amount, base_amount, notes, created_by
    ) VALUES (
      v_payout.tenant_id, v_payout.collector_id, v_payout.id, 'debit',
      -v_payout.amount, v_payout.amount,
      'Pencairan reward ' || v_payout.payout_number, auth.uid()
    );

    RETURN jsonb_build_object(
      'payout_id',     v_payout.id,
      'payout_number', v_payout.payout_number,
      'status',        'paid',
      'debited_amount', v_payout.amount
    );
  END IF;

  RETURN jsonb_build_object('error', 'unreachable');
END;
$$;

-- 6.10 RPC Aman untuk Kolektor Melihat Rincian Barang Kontrak TANPA Ekspos Harga Modal (HPP)
CREATE OR REPLACE FUNCTION public.rpc_get_subscription_items_safe(p_subscription_id UUID)
RETURNS TABLE (
  id                     UUID,
  subscription_id        UUID,
  product_sku            TEXT,
  product_name           TEXT,
  product_unit           public.product_unit_enum,
  qty                    INTEGER,
  locked_unit_sell_price BIGINT,
  locked_subtotal_sell   BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_caller_role public.user_role_enum := app.current_role();
  v_sub         RECORD;
BEGIN
  SELECT s.tenant_id, s.collector_id INTO v_sub
  FROM public.subscriptions s
  WHERE s.id = p_subscription_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF NOT COALESCE(
    app.is_service_bypass()
    OR v_caller_role = 'super_admin'
    OR (v_caller_role IN ('owner', 'admin') AND v_sub.tenant_id = app.current_tenant_id())
    OR (v_caller_role = 'collector' AND v_sub.tenant_id = app.current_tenant_id() AND v_sub.collector_id = app.current_collector_id()),
    FALSE
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    si.id, si.subscription_id, si.product_sku, si.product_name, si.product_unit,
    si.qty, si.locked_unit_sell_price, si.locked_subtotal_sell
  FROM public.subscription_items si
  WHERE si.tenant_id = v_sub.tenant_id
    AND si.subscription_id = p_subscription_id
  ORDER BY si.product_name ASC;
END;
$$;

-- 6.11 RPC Opsional untuk Akrual Denda Harian (dipanggil pg_cron / Scheduled Edge Function 00:05 WIB)
CREATE OR REPLACE FUNCTION public.rpc_accrue_daily_late_fees(p_as_of_date DATE DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app, pg_temp
AS $$
DECLARE
  v_today   DATE := COALESCE(p_as_of_date, app.wib_today());
  v_updated INTEGER := 0;
BEGIN
  IF NOT COALESCE(app.is_service_bypass() OR app.is_super_admin(), FALSE) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya service_role atau super_admin yang dapat menjalankan akrual denda harian';
  END IF;

  PERFORM set_config('app.allow_installment_rpc', '1', true);

  WITH calc AS (
    SELECT
      i.id,
      app.calculate_installment_late_fee(
        i.due_date, i.amount_due, i.status, i.late_fee_assessed,
        st.late_fee_enabled, st.grace_period_days, st.late_fee_type,
        st.late_fee_fixed_amount, st.late_fee_rate, st.late_fee_max_amount,
        v_today
      ) AS new_assessed
    FROM public.installments i
    JOIN public.subscriptions s ON s.tenant_id = i.tenant_id AND s.id = i.subscription_id
    JOIN public.app_settings st ON st.tenant_id = i.tenant_id
    JOIN public.tenants t ON t.id = i.tenant_id
    WHERE t.status = 'active'
      AND s.status = 'active'
      AND i.status IN ('unpaid', 'partial')
      AND st.late_fee_enabled = TRUE
      AND i.due_date < v_today
  ),
  upd AS (
    UPDATE public.installments i
    SET late_fee_assessed = calc.new_assessed
    FROM calc
    WHERE i.id = calc.id
      AND calc.new_assessed > i.late_fee_assessed
    RETURNING i.id
  )
  SELECT count(*) INTO v_updated FROM upd;

  RETURN v_updated;
END;
$$;

-- 6.12 RPC Self-Sync Undangan (jika user baru login dan ingin memastikan profile tersinkron)
CREATE OR REPLACE FUNCTION public.rpc_sync_my_pending_invitations()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user RECORD;
  v_inv  RECORD;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT id, email INTO v_user FROM auth.users WHERE id = auth.uid();
  IF NOT FOUND OR v_user.email IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT * INTO v_inv
  FROM public.profile_invitations
  WHERE lower(trim(email)) = lower(trim(v_user.email))
    AND accepted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.profiles (id, tenant_id, role, collector_id, full_name, phone, is_active)
  VALUES (v_user.id, v_inv.tenant_id, v_inv.role, v_inv.collector_id, v_inv.full_name, v_inv.phone, TRUE)
  ON CONFLICT (id) DO NOTHING;

  UPDATE public.profile_invitations
  SET accepted_at = now(), updated_at = now()
  WHERE id = v_inv.id;

  RETURN TRUE;
END;
$$;

-- Izin Eksekusi RPC (cabut dari PUBLIC & anon dulu, lalu beri hanya ke role yang sah)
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

-- ----------------------------------------------------------------------------
-- SECTION 7: ANALYTICAL & OPERATIONAL VIEWS (WITH security_invoker = true!)
-- ----------------------------------------------------------------------------
-- PENTING: Seluruh view WAJIB memakai WITH (security_invoker = true) agar RLS
-- multi-tenant & role kolektor tetap ditegakkan saat diakses lewat PostgREST!

-- 7.1 View Ringkasan BOM Paket, HPP Live & Margin Bersih (Setelah Alokasi Reward)
CREATE OR REPLACE VIEW public.v_package_bom_summary
WITH (security_invoker = true)
AS
WITH item_totals AS (
  SELECT
    pi.tenant_id,
    pi.package_id,
    COUNT(*)::INTEGER                                 AS item_count,
    COALESCE(SUM(pi.qty), 0)::INTEGER                 AS total_units,
    COALESCE(SUM(pi.qty::BIGINT * p.current_cost_price), 0)::BIGINT AS total_live_hpp,
    COALESCE(SUM(pi.qty::BIGINT * pi.unit_sell_price), 0)::BIGINT   AS total_gross_sell_price
  FROM public.package_items pi
  JOIN public.products p
    ON p.tenant_id = pi.tenant_id AND p.id = pi.product_id
  GROUP BY pi.tenant_id, pi.package_id
)
SELECT
  pkg.id                                                           AS package_id,
  pkg.tenant_id,
  pkg.period_id,
  pkg.code                                                         AS package_code,
  pkg.name                                                         AS package_name,
  pkg.is_active,
  COALESCE(it.item_count, 0)                                       AS item_count,
  COALESCE(it.total_units, 0)                                      AS total_units,
  COALESCE(it.total_live_hpp, 0)::BIGINT                           AS total_live_hpp,
  COALESCE(it.total_gross_sell_price, 0)::BIGINT                   AS total_gross_sell_price,
  pkg.bundle_discount_amount,
  GREATEST(0, COALESCE(it.total_gross_sell_price, 0) - pkg.bundle_discount_amount)::BIGINT AS package_sell_price,
  st.default_reward_rate,
  ROUND(
    GREATEST(0, COALESCE(it.total_gross_sell_price, 0) - pkg.bundle_discount_amount)::NUMERIC * st.default_reward_rate
  )::BIGINT                                                        AS estimated_reward_allocation,
  (
    GREATEST(0, COALESCE(it.total_gross_sell_price, 0) - pkg.bundle_discount_amount)
    - COALESCE(it.total_live_hpp, 0)
    - ROUND(
        GREATEST(0, COALESCE(it.total_gross_sell_price, 0) - pkg.bundle_discount_amount)::NUMERIC * st.default_reward_rate
      )::BIGINT
  )::BIGINT                                                        AS estimated_net_margin,
  CASE
    WHEN GREATEST(0, COALESCE(it.total_gross_sell_price, 0) - pkg.bundle_discount_amount) > 0 THEN
      ROUND(
        (
          GREATEST(0, COALESCE(it.total_gross_sell_price, 0) - pkg.bundle_discount_amount)
          - COALESCE(it.total_live_hpp, 0)
          - ROUND(
              GREATEST(0, COALESCE(it.total_gross_sell_price, 0) - pkg.bundle_discount_amount)::NUMERIC * st.default_reward_rate
            )::BIGINT
        )::NUMERIC * 100.0
        / GREATEST(0, COALESCE(it.total_gross_sell_price, 0) - pkg.bundle_discount_amount)::NUMERIC,
        2
      )
    ELSE 0::NUMERIC(6,2)
  END                                                              AS estimated_net_margin_pct
FROM public.packages pkg
JOIN public.app_settings st ON st.tenant_id = pkg.tenant_id
LEFT JOIN item_totals it
  ON it.tenant_id = pkg.tenant_id AND it.package_id = pkg.id
WHERE app.is_service_bypass() OR app.is_super_admin() OR app.is_tenant_admin();

-- 7.2 View Aging Piutang & Denda Berbasis Waktu (Patokan WIB Asia/Jakarta)
CREATE OR REPLACE VIEW public.v_installment_aging
WITH (security_invoker = true)
AS
WITH base AS (
  SELECT
    i.id                                                  AS installment_id,
    i.tenant_id,
    i.subscription_id,
    s.period_id,
    s.contract_number,
    s.status                                              AS subscription_status,
    s.fulfillment_status,
    s.consumer_id,
    c.consumer_code,
    c.full_name                                           AS consumer_name,
    c.phone                                               AS consumer_phone,
    s.collector_id,
    col.collector_code,
    col.full_name                                         AS collector_name,
    s.package_id,
    s.package_name_snapshot                               AS package_name,
    s.tenor_months,
    i.installment_no,
    i.is_down_payment,
    i.due_date,
    i.amount_due,
    i.amount_paid,
    (i.amount_due - i.amount_paid)::BIGINT                AS remaining_principal,
    i.status                                              AS installment_status,
    i.paid_at,
    CASE
      WHEN i.status = 'paid' THEN 0
      ELSE GREATEST(0, app.wib_today() - i.due_date)
    END                                                   AS days_overdue,
    app.calculate_installment_late_fee(
      i.due_date, i.amount_due, i.status, i.late_fee_assessed,
      st.late_fee_enabled, st.grace_period_days, st.late_fee_type,
      st.late_fee_fixed_amount, st.late_fee_rate, st.late_fee_max_amount,
      app.wib_today()
    )                                                     AS gross_late_fee,
    i.late_fee_waived,
    i.late_fee_paid
  FROM public.installments i
  JOIN public.subscriptions s
    ON s.tenant_id = i.tenant_id AND s.id = i.subscription_id
  JOIN public.consumers c
    ON c.tenant_id = s.tenant_id AND c.id = s.consumer_id
  JOIN public.collectors col
    ON col.tenant_id = s.tenant_id AND col.id = s.collector_id
  JOIN public.app_settings st
    ON st.tenant_id = i.tenant_id
)
SELECT
  b.*,
  CASE
    WHEN b.installment_status = 'paid' THEN 'Lunas'
    WHEN b.days_overdue = 0            THEN 'Belum Jatuh Tempo'
    WHEN b.days_overdue <= 30          THEN '1-30 Hari'
    WHEN b.days_overdue <= 60          THEN '31-60 Hari'
    ELSE '>60 Hari (Macet)'
  END                                                                 AS aging_bucket,
  GREATEST(0, b.gross_late_fee - b.late_fee_waived - b.late_fee_paid)::BIGINT AS net_late_fee_due,
  (
    b.remaining_principal + GREATEST(0, b.gross_late_fee - b.late_fee_waived - b.late_fee_paid)
  )::BIGINT                                                           AS total_amount_outstanding
FROM base b;

-- 7.3 View Ringkasan Aging Piutang per Tenant (Dashboard Eksekutif Admin)
CREATE OR REPLACE VIEW public.v_aging_summary_by_tenant
WITH (security_invoker = true)
AS
SELECT
  a.tenant_id,
  a.aging_bucket,
  COUNT(*)::INTEGER                                    AS installment_count,
  COUNT(DISTINCT a.subscription_id)::INTEGER           AS subscription_count,
  COALESCE(SUM(a.remaining_principal), 0)::BIGINT      AS total_remaining_principal,
  COALESCE(SUM(a.net_late_fee_due), 0)::BIGINT         AS total_late_fee_due,
  COALESCE(SUM(a.total_amount_outstanding), 0)::BIGINT AS total_outstanding
FROM public.v_installment_aging a
WHERE a.subscription_status = 'active'
  AND a.installment_status IN ('unpaid', 'partial')
GROUP BY a.tenant_id, a.aging_bucket;

-- 7.4 View Analisa Dampak Kenaikan Harga per Kontrak (HPP Terkunci vs HPP Live)
--     Mencakup kontrak active & completed yang paketnya BELUM delivered!
CREATE OR REPLACE VIEW public.v_price_impact_analysis
WITH (security_invoker = true)
AS
WITH sub_cost_compare AS (
  SELECT
    si.tenant_id,
    si.subscription_id,
    COALESCE(SUM(si.locked_subtotal_cost), 0)::BIGINT                         AS locked_hpp_total,
    COALESCE(SUM(si.qty::BIGINT * p.current_cost_price), 0)::BIGINT           AS live_hpp_total
  FROM public.subscription_items si
  JOIN public.products p
    ON p.tenant_id = si.tenant_id AND p.id = si.product_id
  GROUP BY si.tenant_id, si.subscription_id
)
SELECT
  s.id                                                                        AS subscription_id,
  s.tenant_id,
  s.period_id,
  s.contract_number,
  s.consumer_id,
  c.full_name                                                                 AS consumer_name,
  s.collector_id,
  s.package_id,
  s.package_name_snapshot                                                     AS package_name,
  s.status                                                                    AS subscription_status,
  s.fulfillment_status,
  s.total_package_price,
  s.expected_reward_amount,
  sc.locked_hpp_total                                                         AS locked_hpp_total,
  sc.live_hpp_total                                                           AS live_hpp_total,
  (sc.live_hpp_total - sc.locked_hpp_total)::BIGINT                           AS hpp_delta,
  (s.total_package_price - sc.locked_hpp_total - s.expected_reward_amount)::BIGINT AS locked_net_margin,
  (s.total_package_price - sc.live_hpp_total - s.expected_reward_amount)::BIGINT   AS projected_live_net_margin,
  (sc.live_hpp_total - sc.locked_hpp_total)::BIGINT                           AS margin_erosion,
  ((s.total_package_price - sc.live_hpp_total - s.expected_reward_amount) < 0) AS is_margin_negative
FROM public.subscriptions s
JOIN public.consumers c
  ON c.tenant_id = s.tenant_id AND c.id = s.consumer_id
JOIN sub_cost_compare sc
  ON sc.tenant_id = s.tenant_id AND sc.subscription_id = s.id
WHERE (app.is_service_bypass() OR app.is_super_admin() OR app.is_tenant_admin())
  AND s.status IN ('active', 'completed')
  AND s.fulfillment_status <> 'delivered';

-- 7.5 View Agregasi Dampak Kenaikan Harga per Paket & Periode
CREATE OR REPLACE VIEW public.v_price_impact_by_package
WITH (security_invoker = true)
AS
SELECT
  pia.tenant_id,
  pia.period_id,
  pia.package_id,
  pia.package_name,
  COUNT(*)::INTEGER                                                        AS unfulfilled_contract_count,
  COALESCE(SUM(pia.total_package_price), 0)::BIGINT                        AS total_contract_revenue,
  COALESCE(SUM(pia.expected_reward_amount), 0)::BIGINT                     AS total_expected_reward,
  COALESCE(SUM(pia.locked_hpp_total), 0)::BIGINT                           AS total_locked_hpp,
  COALESCE(SUM(pia.live_hpp_total), 0)::BIGINT                             AS total_live_hpp,
  COALESCE(SUM(pia.hpp_delta), 0)::BIGINT                                  AS total_hpp_delta,
  COALESCE(SUM(pia.locked_net_margin), 0)::BIGINT                          AS total_locked_net_margin,
  COALESCE(SUM(pia.projected_live_net_margin), 0)::BIGINT                  AS total_projected_live_net_margin,
  COALESCE(SUM(CASE WHEN pia.is_margin_negative THEN 1 ELSE 0 END), 0)::INTEGER AS negative_margin_contract_count
FROM public.v_price_impact_analysis pia
GROUP BY pia.tenant_id, pia.period_id, pia.package_id, pia.package_name;

-- 7.6 View Ringkasan Saldo Reward per Kolektor (Pending / Tersedia / Dalam Proses / Dicairkan)
--     Anti-Fan-Out: setiap tabel anak diagregasi di CTE terpisah sebelum JOIN!
CREATE OR REPLACE VIEW public.v_collector_reward_summary
WITH (security_invoker = true)
AS
WITH ledger_agg AS (
  SELECT
    cre.tenant_id,
    cre.collector_id,
    COALESCE(SUM(CASE WHEN cre.entry_type = 'credit'     THEN cre.amount      ELSE 0 END), 0)::BIGINT AS total_credited_reward,
    COALESCE(SUM(CASE WHEN cre.entry_type = 'reversal'   THEN ABS(cre.amount) ELSE 0 END), 0)::BIGINT AS total_reversed_reward,
    COALESCE(SUM(CASE WHEN cre.entry_type = 'adjustment' THEN cre.amount      ELSE 0 END), 0)::BIGINT AS total_adjustment_reward,
    COALESCE(SUM(CASE WHEN cre.entry_type = 'debit'      THEN ABS(cre.amount) ELSE 0 END), 0)::BIGINT AS total_paid_out_reward,
    COALESCE(SUM(cre.amount), 0)::BIGINT                                                              AS ledger_balance
  FROM public.collector_reward_entries cre
  GROUP BY cre.tenant_id, cre.collector_id
),
payout_agg AS (
  SELECT
    rp.tenant_id,
    rp.collector_id,
    COALESCE(SUM(CASE WHEN rp.status IN ('requested', 'approved') THEN rp.amount ELSE 0 END), 0)::BIGINT AS payout_reserved_amount,
    COUNT(*) FILTER (WHERE rp.status IN ('requested', 'approved'))::INTEGER                              AS open_payout_request_count
  FROM public.reward_payouts rp
  GROUP BY rp.tenant_id, rp.collector_id
),
pending_pay_agg AS (
  SELECT
    p.tenant_id,
    p.collector_id,
    COUNT(*)::INTEGER                                                                        AS pending_payment_count,
    COALESCE(SUM(p.amount), 0)::BIGINT                                                       AS pending_payment_amount,
    COALESCE(SUM(ROUND(p.amount::NUMERIC * s.reward_rate)::BIGINT), 0)::BIGINT               AS pending_reward_estimate
  FROM public.payments p
  JOIN public.subscriptions s
    ON s.tenant_id = p.tenant_id AND s.id = p.subscription_id
  WHERE p.status = 'pending'
  GROUP BY p.tenant_id, p.collector_id
)
SELECT
  col.id                                                                            AS collector_id,
  col.tenant_id,
  col.collector_code,
  col.full_name                                                                     AS collector_name,
  col.phone                                                                         AS collector_phone,
  col.is_active,
  COALESCE(pp.pending_payment_count, 0)                                             AS pending_payment_count,
  COALESCE(pp.pending_payment_amount, 0)::BIGINT                                    AS pending_payment_amount,
  COALESCE(pp.pending_reward_estimate, 0)::BIGINT                                   AS pending_reward_amount,
  COALESCE(la.total_credited_reward, 0)::BIGINT                                     AS total_credited_reward,
  COALESCE(la.total_reversed_reward, 0)::BIGINT                                     AS total_reversed_reward,
  COALESCE(la.total_adjustment_reward, 0)::BIGINT                                   AS total_adjustment_reward,
  COALESCE(la.total_paid_out_reward, 0)::BIGINT                                     AS paid_out_reward_amount,
  COALESCE(la.ledger_balance, 0)::BIGINT                                            AS ledger_balance,
  COALESCE(pa.payout_reserved_amount, 0)::BIGINT                                    AS payout_reserved_amount,
  COALESCE(pa.open_payout_request_count, 0)                                         AS open_payout_request_count,
  (COALESCE(la.ledger_balance, 0) - COALESCE(pa.payout_reserved_amount, 0))::BIGINT AS available_balance,
  GREATEST(0, COALESCE(la.ledger_balance, 0) - COALESCE(pa.payout_reserved_amount, 0))::BIGINT AS withdrawable_balance
FROM public.collectors col
LEFT JOIN ledger_agg la
  ON la.tenant_id = col.tenant_id AND la.collector_id = col.id
LEFT JOIN payout_agg pa
  ON pa.tenant_id = col.tenant_id AND pa.collector_id = col.id
LEFT JOIN pending_pay_agg pp
  ON pp.tenant_id = col.tenant_id AND pp.collector_id = col.id;

-- 7.7 View Ringkasan Kontrak / Kartu Cicilan (Untuk Filter Halaman Data Konsumen & Kolektor)
CREATE OR REPLACE VIEW public.v_subscription_overview
WITH (security_invoker = true)
AS
WITH inst_agg AS (
  SELECT
    a.tenant_id,
    a.subscription_id,
    COUNT(*)::INTEGER                                                             AS total_installments,
    COUNT(*) FILTER (WHERE a.installment_status = 'paid')::INTEGER                AS paid_installments,
    COALESCE(SUM(a.amount_paid), 0)::BIGINT                                       AS total_principal_paid,
    COALESCE(SUM(a.remaining_principal), 0)::BIGINT                               AS total_remaining_principal,
    COALESCE(SUM(a.net_late_fee_due), 0)::BIGINT                                  AS total_late_fee_due,
    COALESCE(MAX(CASE WHEN a.installment_status <> 'paid' THEN a.days_overdue ELSE 0 END), 0)::INTEGER AS max_days_overdue,
    MIN(a.due_date) FILTER (WHERE a.installment_status <> 'paid')                 AS next_due_date
  FROM public.v_installment_aging a
  GROUP BY a.tenant_id, a.subscription_id
)
SELECT
  s.id                                                                            AS subscription_id,
  s.tenant_id,
  s.period_id,
  s.contract_number,
  s.consumer_id,
  c.consumer_code,
  c.full_name                                                                     AS consumer_name,
  c.phone                                                                         AS consumer_phone,
  s.collector_id,
  col.collector_code,
  col.full_name                                                                   AS collector_name,
  s.package_id,
  s.package_name_snapshot                                                         AS package_name,
  s.tenor_months,
  s.start_date,
  s.first_due_date,
  s.total_package_price,
  s.down_payment_amount,
  s.credit_balance,
  s.status                                                                        AS subscription_status,
  s.fulfillment_status,
  COALESCE(ia.total_installments, 0)                                              AS total_installments,
  COALESCE(ia.paid_installments, 0)                                               AS paid_installments,
  COALESCE(ia.total_principal_paid, 0)::BIGINT                                    AS total_principal_paid,
  COALESCE(ia.total_remaining_principal, s.total_package_price)::BIGINT           AS total_remaining_principal,
  COALESCE(ia.total_late_fee_due, 0)::BIGINT                                      AS total_late_fee_due,
  COALESCE(ia.max_days_overdue, 0)                                                AS max_days_overdue,
  ia.next_due_date,
  CASE
    WHEN s.status = 'completed'            THEN 'Lunas'
    WHEN s.status = 'cancelled'            THEN 'Dibatalkan'
    WHEN s.status = 'defaulted'            THEN 'Macet (Write-Off)'
    WHEN COALESCE(ia.max_days_overdue, 0) = 0  THEN 'Lancar'
    WHEN COALESCE(ia.max_days_overdue, 0) <= 30 THEN '1-30 Hari'
    WHEN COALESCE(ia.max_days_overdue, 0) <= 60 THEN '31-60 Hari'
    ELSE '>60 Hari (Macet)'
  END                                                                             AS contract_aging_status
FROM public.subscriptions s
JOIN public.consumers c
  ON c.tenant_id = s.tenant_id AND c.id = s.consumer_id
JOIN public.collectors col
  ON col.tenant_id = s.tenant_id AND col.id = s.collector_id
LEFT JOIN inst_agg ia
  ON ia.tenant_id = s.tenant_id AND ia.subscription_id = s.id;

GRANT SELECT ON public.v_package_bom_summary     TO authenticated, service_role;
GRANT SELECT ON public.v_installment_aging       TO authenticated, service_role;
GRANT SELECT ON public.v_aging_summary_by_tenant TO authenticated, service_role;
GRANT SELECT ON public.v_price_impact_analysis   TO authenticated, service_role;
GRANT SELECT ON public.v_price_impact_by_package TO authenticated, service_role;
GRANT SELECT ON public.v_collector_reward_summary TO authenticated, service_role;
GRANT SELECT ON public.v_subscription_overview   TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- SECTION 8: ROW LEVEL SECURITY (RLS 2 LAPIS MULTI-TENANT) — SEMUA 20 TABEL
-- ----------------------------------------------------------------------------

-- Aktifkan RLS pada seluruh tabel di schema public
ALTER TABLE public.tenants                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arisan_periods           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_settings             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_sequences         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collectors               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profile_invitations      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_price_history    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.packages                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.package_items            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consumers                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_items       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.installments             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.installment_fee_waivers  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_allocations      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reward_payouts           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collector_reward_entries ENABLE ROW LEVEL SECURITY;

-- Cabut akses anon pada seluruh tabel & view public (ERP khusus pengguna login)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;

-- 8.1 tenants
DROP POLICY IF EXISTS p_tenants_select ON public.tenants;
CREATE POLICY p_tenants_select ON public.tenants FOR SELECT TO authenticated
  USING (app.is_super_admin() OR id = app.current_tenant_id());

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

-- 8.2 arisan_periods
DROP POLICY IF EXISTS p_arisan_periods_select ON public.arisan_periods;
CREATE POLICY p_arisan_periods_select ON public.arisan_periods FOR SELECT TO authenticated
  USING (app.is_super_admin() OR tenant_id = app.current_tenant_id());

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

-- 8.3 app_settings (collector boleh baca template WA & aturan denda tenant sendiri)
DROP POLICY IF EXISTS p_app_settings_select ON public.app_settings;
CREATE POLICY p_app_settings_select ON public.app_settings FOR SELECT TO authenticated
  USING (app.is_super_admin() OR tenant_id = app.current_tenant_id());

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

-- 8.4 tenant_sequences (hanya super_admin boleh inspeksi; mutasi eksklusif via SECURITY DEFINER)
DROP POLICY IF EXISTS p_tenant_sequences_select ON public.tenant_sequences;
CREATE POLICY p_tenant_sequences_select ON public.tenant_sequences FOR SELECT TO authenticated
  USING (app.is_super_admin());

-- 8.5 profiles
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

DROP POLICY IF EXISTS p_profiles_insert_super_admin ON public.profiles;
CREATE POLICY p_profiles_insert_super_admin ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (app.is_super_admin());

-- 8.6 profile_invitations
DROP POLICY IF EXISTS p_profile_invitations_manage ON public.profile_invitations;
CREATE POLICY p_profile_invitations_manage ON public.profile_invitations FOR ALL TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()))
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));

-- 8.7 collectors (collector hanya melihat data dirinya sendiri)
DROP POLICY IF EXISTS p_collectors_select ON public.collectors;
CREATE POLICY p_collectors_select ON public.collectors FOR SELECT TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (app.is_collector() AND tenant_id = app.current_tenant_id() AND id = app.current_collector_id())
  );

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

-- 8.8 products (HANYA Owner/Admin/Super Admin — HPP rahasia dagang tidak terbuka ke Kolektor)
DROP POLICY IF EXISTS p_products_admin_all ON public.products;
CREATE POLICY p_products_admin_all ON public.products FOR ALL TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()))
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));

-- 8.9 product_price_history (HANYA Owner/Admin/Super Admin, read-only dari client)
DROP POLICY IF EXISTS p_price_history_admin_select ON public.product_price_history;
CREATE POLICY p_price_history_admin_select ON public.product_price_history FOR SELECT TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));

-- 8.10 packages (collector hanya membaca paket aktif di tenant-nya)
DROP POLICY IF EXISTS p_packages_select ON public.packages;
CREATE POLICY p_packages_select ON public.packages FOR SELECT TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (app.is_collector() AND tenant_id = app.current_tenant_id() AND is_active = TRUE)
  );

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

-- 8.11 package_items (tanpa kolom HPP -> aman dibaca kolektor untuk katalog isi paket)
DROP POLICY IF EXISTS p_package_items_select ON public.package_items;
CREATE POLICY p_package_items_select ON public.package_items FOR SELECT TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (app.is_collector() AND tenant_id = app.current_tenant_id())
  );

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

-- 8.12 consumers (kolektor hanya kelola konsumen yang ia rekrut sendiri)
DROP POLICY IF EXISTS p_consumers_select ON public.consumers;
CREATE POLICY p_consumers_select ON public.consumers FOR SELECT TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (app.is_collector() AND tenant_id = app.current_tenant_id() AND collector_id = app.current_collector_id())
  );

DROP POLICY IF EXISTS p_consumers_insert ON public.consumers;
CREATE POLICY p_consumers_insert ON public.consumers FOR INSERT TO authenticated
  WITH CHECK (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (app.is_collector() AND tenant_id = app.current_tenant_id() AND collector_id = app.current_collector_id())
  );

DROP POLICY IF EXISTS p_consumers_update ON public.consumers;
CREATE POLICY p_consumers_update ON public.consumers FOR UPDATE TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (app.is_collector() AND tenant_id = app.current_tenant_id() AND collector_id = app.current_collector_id())
  )
  WITH CHECK (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (app.is_collector() AND tenant_id = app.current_tenant_id() AND collector_id = app.current_collector_id())
  );

DROP POLICY IF EXISTS p_consumers_delete_admin ON public.consumers;
CREATE POLICY p_consumers_delete_admin ON public.consumers FOR DELETE TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));

-- 8.13 subscriptions (pembuatan direkomendasikan via rpc_create_subscription; kolektor hanya lihat miliknya)
DROP POLICY IF EXISTS p_subscriptions_select ON public.subscriptions;
CREATE POLICY p_subscriptions_select ON public.subscriptions FOR SELECT TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (app.is_collector() AND tenant_id = app.current_tenant_id() AND collector_id = app.current_collector_id())
  );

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

-- 8.14 subscription_items (memuat HPP terkunci -> HANYA Owner/Admin/Super Admin; kolektor pakai rpc_get_subscription_items_safe)
DROP POLICY IF EXISTS p_subscription_items_admin_select ON public.subscription_items;
CREATE POLICY p_subscription_items_admin_select ON public.subscription_items FOR SELECT TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));

-- 8.15 installments (read-only bagi client; mutasi hanya via trigger/RPC)
DROP POLICY IF EXISTS p_installments_select ON public.installments;
CREATE POLICY p_installments_select ON public.installments FOR SELECT TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (
      app.is_collector()
      AND tenant_id = app.current_tenant_id()
      AND EXISTS (
        SELECT 1 FROM public.subscriptions s
        WHERE s.tenant_id = installments.tenant_id
          AND s.id = installments.subscription_id
          AND s.collector_id = app.current_collector_id()
      )
    )
  );

-- 8.16 installment_fee_waivers (read-only audit log)
DROP POLICY IF EXISTS p_fee_waivers_select ON public.installment_fee_waivers;
CREATE POLICY p_fee_waivers_select ON public.installment_fee_waivers FOR SELECT TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (
      app.is_collector()
      AND tenant_id = app.current_tenant_id()
      AND EXISTS (
        SELECT 1 FROM public.subscriptions s
        WHERE s.tenant_id = installment_fee_waivers.tenant_id
          AND s.id = installment_fee_waivers.subscription_id
          AND s.collector_id = app.current_collector_id()
      )
    )
  );

-- 8.17 payments (kolektor hanya lihat setoran miliknya/kontraknya & hanya insert status='pending')
DROP POLICY IF EXISTS p_payments_select ON public.payments;
CREATE POLICY p_payments_select ON public.payments FOR SELECT TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (
      app.is_collector()
      AND tenant_id = app.current_tenant_id()
      AND (
        collector_id = app.current_collector_id()
        OR EXISTS (
          SELECT 1 FROM public.subscriptions s
          WHERE s.tenant_id = payments.tenant_id
            AND s.id = payments.subscription_id
            AND s.collector_id = app.current_collector_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS p_payments_insert ON public.payments;
CREATE POLICY p_payments_insert ON public.payments FOR INSERT TO authenticated
  WITH CHECK (
    status = 'pending'
    AND verified_by IS NULL
    AND verified_at IS NULL
    AND (
      app.is_super_admin()
      OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
      OR (
        app.is_collector()
        AND tenant_id = app.current_tenant_id()
        AND collector_id = app.current_collector_id()
        AND EXISTS (
          SELECT 1 FROM public.subscriptions s
          WHERE s.tenant_id = payments.tenant_id
            AND s.id = payments.subscription_id
            AND s.collector_id = app.current_collector_id()
        )
      )
    )
  );

-- Admin boleh edit catatan non-finansial pada payments (status/amount tetap dijaga trigger)
DROP POLICY IF EXISTS p_payments_admin_update_notes ON public.payments;
CREATE POLICY p_payments_admin_update_notes ON public.payments FOR UPDATE TO authenticated
  USING (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()))
  WITH CHECK (app.is_super_admin() OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id()));

-- 8.18 payment_allocations (read-only bagi client; mutasi eksklusif via RPC)
DROP POLICY IF EXISTS p_payment_allocations_select ON public.payment_allocations;
CREATE POLICY p_payment_allocations_select ON public.payment_allocations FOR SELECT TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (
      app.is_collector()
      AND tenant_id = app.current_tenant_id()
      AND EXISTS (
        SELECT 1 FROM public.subscriptions s
        WHERE s.tenant_id = payment_allocations.tenant_id
          AND s.id = payment_allocations.subscription_id
          AND s.collector_id = app.current_collector_id()
      )
    )
  );

-- 8.19 reward_payouts (read-only bagi client; insert & proses eksklusif via RPC)
DROP POLICY IF EXISTS p_reward_payouts_select ON public.reward_payouts;
CREATE POLICY p_reward_payouts_select ON public.reward_payouts FOR SELECT TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (app.is_collector() AND tenant_id = app.current_tenant_id() AND collector_id = app.current_collector_id())
  );

-- 8.20 collector_reward_entries (immutable ledger — read-only bagi client)
DROP POLICY IF EXISTS p_reward_entries_select ON public.collector_reward_entries;
CREATE POLICY p_reward_entries_select ON public.collector_reward_entries FOR SELECT TO authenticated
  USING (
    app.is_super_admin()
    OR (app.is_tenant_admin() AND tenant_id = app.current_tenant_id())
    OR (app.is_collector() AND tenant_id = app.current_tenant_id() AND collector_id = app.current_collector_id())
  );

-- ----------------------------------------------------------------------------
-- SECTION 9: SUPABASE STORAGE BUCKET & RLS POLICIES (BUKTI TRANSFER PRIVATE)
-- ----------------------------------------------------------------------------
-- Konvensi path WAJIB: <tenant_id>/<collector_id>/<filename>
-- Contoh: 11111111-.../c1111111-.../pay-2026-000001.jpg
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'payment-proofs',
      'payment-proofs',
      FALSE,
      5242880, -- 5 MB
      ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
    )
    ON CONFLICT (id) DO UPDATE SET
      public             = EXCLUDED.public,
      file_size_limit    = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects') THEN
    -- SELECT bukti transfer
    DROP POLICY IF EXISTS p_storage_payment_proofs_select ON storage.objects;
    CREATE POLICY p_storage_payment_proofs_select ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'payment-proofs'
        AND name NOT LIKE '%..%'
        AND left(name, 1) <> '/'
        AND (
          app.is_super_admin()
          OR (
            app.is_tenant_admin()
            AND (string_to_array(name, '/'))[1] = app.current_tenant_id()::TEXT
          )
          OR (
            app.is_collector()
            AND (string_to_array(name, '/'))[1] = app.current_tenant_id()::TEXT
            AND (string_to_array(name, '/'))[2] = app.current_collector_id()::TEXT
          )
        )
      );

    -- INSERT (upload) bukti transfer: path wajib minimal <tenant_id>/<collector_id>/<file>
    DROP POLICY IF EXISTS p_storage_payment_proofs_insert ON storage.objects;
    CREATE POLICY p_storage_payment_proofs_insert ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'payment-proofs'
        AND name NOT LIKE '%..%'
        AND left(name, 1) <> '/'
        AND array_length(string_to_array(name, '/'), 1) >= 3
        AND (
          app.is_super_admin()
          OR (
            app.is_tenant_admin()
            AND (string_to_array(name, '/'))[1] = app.current_tenant_id()::TEXT
          )
          OR (
            app.is_collector()
            AND (string_to_array(name, '/'))[1] = app.current_tenant_id()::TEXT
            AND (string_to_array(name, '/'))[2] = app.current_collector_id()::TEXT
          )
        )
      );

    -- UPDATE & DELETE: HANYA Owner/Admin/Super Admin (Kolektor DILARANG menimpa/menghapus bukti!)
    DROP POLICY IF EXISTS p_storage_payment_proofs_update ON storage.objects;
    CREATE POLICY p_storage_payment_proofs_update ON storage.objects
      FOR UPDATE TO authenticated
      USING (
        bucket_id = 'payment-proofs'
        AND (
          app.is_super_admin()
          OR (app.is_tenant_admin() AND (string_to_array(name, '/'))[1] = app.current_tenant_id()::TEXT)
        )
      )
      WITH CHECK (
        bucket_id = 'payment-proofs'
        AND name NOT LIKE '%..%'
        AND (
          app.is_super_admin()
          OR (app.is_tenant_admin() AND (string_to_array(name, '/'))[1] = app.current_tenant_id()::TEXT)
        )
      );

    DROP POLICY IF EXISTS p_storage_payment_proofs_delete ON storage.objects;
    CREATE POLICY p_storage_payment_proofs_delete ON storage.objects
      FOR DELETE TO authenticated
      USING (
        bucket_id = 'payment-proofs'
        AND (
          app.is_super_admin()
          OR (app.is_tenant_admin() AND (string_to_array(name, '/'))[1] = app.current_tenant_id()::TEXT)
        )
      );
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Lewati policy storage.objects (insufficient_privilege); konfigurasikan policy bucket payment-proofs melalui Supabase Dashboard Storage -> Policies.';
END $$;

-- ----------------------------------------------------------------------------
-- SECTION 10: SEED DATA MINIMAL UNTUK UJI CEPAT (100% IDEMPOTENT)
-- ----------------------------------------------------------------------------
-- 2 Tenant Terisolasi:
--   1. Paket UD Ricky (slug: paket-ud-ricky)
--   2. Chezy Paket    (slug: chezy-paket)
-- Keduanya sengaja memakai kode SKU, kode paket, dan kode kolektor yang sama
-- (BRS-5KG, PKT-HMT, COL-001) untuk membuktikan uniqueness per-tenant bekerja!

-- 10.1 Tenants
INSERT INTO public.tenants (id, name, slug, status, owner_contact_name, owner_contact_phone, address)
VALUES
  (
    '11111111-1111-4111-8111-111111111111',
    'Paket UD Ricky',
    'paket-ud-ricky',
    'active',
    'Ricky Santoso',
    '081200001111',
    'Jl. Raya Pasar Besar No. 12, Surabaya'
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    'Chezy Paket',
    'chezy-paket',
    'active',
    'Chezy Wijaya',
    '081200002222',
    'Jl. Sudirman No. 45, Semarang'
  )
ON CONFLICT (id) DO NOTHING;

-- 10.2 Arisan Periods (Natal & Tahun Baru 2026/2027)
INSERT INTO public.arisan_periods (id, tenant_id, code, name, start_date, target_delivery_date, is_active)
VALUES
  (
    '11111111-aaaa-4111-8111-000000000001',
    '11111111-1111-4111-8111-111111111111',
    'NATARU-2026',
    'Natal & Tahun Baru 2026/2027',
    '2026-01-15',
    '2026-12-20',
    TRUE
  ),
  (
    '22222222-aaaa-4222-8222-000000000001',
    '22222222-2222-4222-8222-222222222222',
    'NATARU-2026',
    'Natal & Tahun Baru 2026/2027',
    '2026-01-15',
    '2026-12-20',
    TRUE
  )
ON CONFLICT (id) DO NOTHING;

-- 10.3 App Settings (1 baris per Tenant — aturan denda berbeda untuk uji isolasi)
INSERT INTO public.app_settings (
  tenant_id, active_period_id, default_reward_rate, reward_includes_late_fee,
  grace_period_days, late_fee_enabled, late_fee_type,
  late_fee_fixed_amount, late_fee_rate, late_fee_max_amount
)
VALUES
  (
    '11111111-1111-4111-8111-111111111111',
    '11111111-aaaa-4111-8111-000000000001',
    0.0700, FALSE, 3, TRUE, 'fixed_per_installment', 10000, 0.0000, NULL
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    '22222222-aaaa-4222-8222-000000000001',
    0.0700, FALSE, 5, TRUE, 'percent_of_installment', 0, 0.0200, 25000
  )
ON CONFLICT (tenant_id) DO NOTHING;

-- 10.4 Collectors (masing-masing 1 kolektor per tenant, sama-sama COL-001)
INSERT INTO public.collectors (
  id, tenant_id, collector_code, full_name, phone, address,
  bank_name, bank_account_no, bank_account_name, is_active
)
VALUES
  (
    '11111111-cccc-4111-8111-000000000001',
    '11111111-1111-4111-8111-111111111111',
    'COL-001',
    'Budi Hartono',
    '081234560001',
    'Kel. Wonokromo, Surabaya',
    'BCA', '1234567890', 'Budi Hartono', TRUE
  ),
  (
    '22222222-cccc-4222-8222-000000000001',
    '22222222-2222-4222-8222-222222222222',
    'COL-001',
    'Siti Aminah',
    '081299990001',
    'Kec. Banyumanik, Semarang',
    'BRI', '0987654321001', 'Siti Aminah', TRUE
  )
ON CONFLICT (id) DO NOTHING;

-- 10.5 Pre-Provisioned Invitations (1 Owner + 1 Kolektor per Tenant)
--      Begitu akun email ini dibuat di Supabase Auth Dashboard, trigger otomatis mengisi public.profiles!
INSERT INTO public.profile_invitations (id, tenant_id, email, role, collector_id, full_name, phone)
VALUES
  (
    '11111111-dddd-4111-8111-000000000001',
    '11111111-1111-4111-8111-111111111111',
    'owner@udricky.test', 'owner', NULL, 'Ricky Santoso', '081200001111'
  ),
  (
    '11111111-dddd-4111-8111-000000000002',
    '11111111-1111-4111-8111-111111111111',
    'kolektor1@udricky.test', 'collector', '11111111-cccc-4111-8111-000000000001', 'Budi Hartono', '081234560001'
  ),
  (
    '22222222-dddd-4222-8222-000000000001',
    '22222222-2222-4222-8222-222222222222',
    'owner@chezypaket.test', 'owner', NULL, 'Chezy Wijaya', '081200002222'
  ),
  (
    '22222222-dddd-4222-8222-000000000002',
    '22222222-2222-4222-8222-222222222222',
    'kolektor1@chezypaket.test', 'collector', '22222222-cccc-4222-8222-000000000001', 'Siti Aminah', '081299990001'
  )
ON CONFLICT (id) DO NOTHING;

-- Jika akun-akun di atas kebetulan sudah ada di auth.users, sinkronkan sekarang juga
SELECT app.sync_all_existing_auth_invitations();

-- 10.6 Master Products (Sembako, Minuman, Kue/Snack per Tenant)
INSERT INTO public.products (id, tenant_id, sku, name, category, unit, current_cost_price, estimated_sell_price)
VALUES
  -- Tenant 1: Paket UD Ricky
  ('11111111-1001-4111-8111-000000000001', '11111111-1111-4111-8111-111111111111', 'BRS-5KG', 'Beras Premium 5kg',        'Sembako',   'karung', 68000, 80000),
  ('11111111-1001-4111-8111-000000000002', '11111111-1111-4111-8111-111111111111', 'MYK-2L',  'Minyak Goreng 2L',         'Sembako',   'pouch',  34000, 40000),
  ('11111111-1001-4111-8111-000000000003', '11111111-1111-4111-8111-111111111111', 'GLA-1KG', 'Gula Pasir 1kg',           'Sembako',   'kg',     16500, 20000),
  ('11111111-1001-4111-8111-000000000004', '11111111-1111-4111-8111-111111111111', 'SRP-BTL', 'Sirup Cocopandan 630ml',   'Minuman',   'botol',  18000, 25000),
  ('11111111-1001-4111-8111-000000000005', '11111111-1111-4111-8111-111111111111', 'MNM-DUS', 'Minuman Soda Kaleng 1 Dus','Minuman',   'dus',    78000, 95000),
  ('11111111-1001-4111-8111-000000000006', '11111111-1111-4111-8111-111111111111', 'KUE-KLG', 'Biskuit Kaleng Assorted',  'Kue/Snack', 'kaleng', 42000, 55000),
  -- Tenant 2: Chezy Paket (SKU sama dengan Tenant 1 -> uji uniqueness per-tenant!)
  ('22222222-1001-4222-8222-000000000001', '22222222-2222-4222-8222-222222222222', 'BRS-5KG', 'Beras Pulen 5kg',          'Sembako',   'karung', 66000, 78000),
  ('22222222-1001-4222-8222-000000000002', '22222222-2222-4222-8222-222222222222', 'MYK-2L',  'Minyak Goreng Sawit 2L',   'Sembako',   'pouch',  33000, 39000),
  ('22222222-1001-4222-8222-000000000003', '22222222-2222-4222-8222-222222222222', 'GLA-1KG', 'Gula Pasir Putih 1kg',     'Sembako',   'kg',     16000, 19500),
  ('22222222-1001-4222-8222-000000000004', '22222222-2222-4222-8222-222222222222', 'SRP-BTL', 'Sirup Melon 600ml',        'Minuman',   'botol',  17500, 24000),
  ('22222222-1001-4222-8222-000000000005', '22222222-2222-4222-8222-222222222222', 'KUE-KLG', 'Wafer Roll Kaleng',        'Kue/Snack', 'kaleng', 38000, 50000)
ON CONFLICT (id) DO NOTHING;

-- 10.7 Packages (2 Paket per Tenant)
INSERT INTO public.packages (id, tenant_id, period_id, code, name, description, bundle_discount_amount, is_active)
VALUES
  -- Tenant 1: Paket UD Ricky
  (
    '11111111-2001-4111-8111-000000000001',
    '11111111-1111-4111-8111-111111111111',
    '11111111-aaaa-4111-8111-000000000001',
    'PKT-HMT', 'Paket Hemat Nataru',
    'Paket sembako & minuman ekonomis untuk keluarga kecil (Total Rp 650.000)', 0, TRUE
  ),
  (
    '11111111-2001-4111-8111-000000000002',
    '11111111-1111-4111-8111-111111111111',
    '11111111-aaaa-4111-8111-000000000001',
    'PKT-PRM', 'Paket Keluarga Premium',
    'Paket lengkap sembako, minuman dus, dan kue kaleng (Total Rp 1.250.000)', 0, TRUE
  ),
  -- Tenant 2: Chezy Paket
  (
    '22222222-2001-4222-8222-000000000001',
    '22222222-2222-4222-8222-222222222222',
    '22222222-aaaa-4222-8222-000000000001',
    'PKT-HMT', 'Chezy Hemat Sembako',
    'Paket harian hemat untuk persiapan akhir tahun (Total Rp 550.000)', 0, TRUE
  ),
  (
    '22222222-2001-4222-8222-000000000002',
    '22222222-2222-4222-8222-222222222222',
    '22222222-aaaa-4222-8222-000000000001',
    'PKT-KLR', 'Chezy Keluarga Spesial',
    'Paket jumbo sembako + sirup + wafer kaleng (Total Rp 1.000.000)', 2000, TRUE
  )
ON CONFLICT (id) DO NOTHING;

-- 10.8 Package Items (BOM)
INSERT INTO public.package_items (tenant_id, package_id, product_id, qty, unit_sell_price)
VALUES
  -- Tenant 1 - Paket Hemat Nataru (Total Jual = 240k + 120k + 80k + 100k + 110k = Rp 650.000, HPP = Rp 528.000)
  ('11111111-1111-4111-8111-111111111111', '11111111-2001-4111-8111-000000000001', '11111111-1001-4111-8111-000000000001', 3, 80000),
  ('11111111-1111-4111-8111-111111111111', '11111111-2001-4111-8111-000000000001', '11111111-1001-4111-8111-000000000002', 3, 40000),
  ('11111111-1111-4111-8111-111111111111', '11111111-2001-4111-8111-000000000001', '11111111-1001-4111-8111-000000000003', 4, 20000),
  ('11111111-1111-4111-8111-111111111111', '11111111-2001-4111-8111-000000000001', '11111111-1001-4111-8111-000000000004', 4, 25000),
  ('11111111-1111-4111-8111-111111111111', '11111111-2001-4111-8111-000000000001', '11111111-1001-4111-8111-000000000006', 2, 55000),
  -- Tenant 1 - Paket Keluarga Premium (Total Jual = 480k + 240k + 120k + 95k + 150k + 165k = Rp 1.250.000, HPP = Rp 1.023.000)
  ('11111111-1111-4111-8111-111111111111', '11111111-2001-4111-8111-000000000002', '11111111-1001-4111-8111-000000000001', 6, 80000),
  ('11111111-1111-4111-8111-111111111111', '11111111-2001-4111-8111-000000000002', '11111111-1001-4111-8111-000000000002', 6, 40000),
  ('11111111-1111-4111-8111-111111111111', '11111111-2001-4111-8111-000000000002', '11111111-1001-4111-8111-000000000003', 6, 20000),
  ('11111111-1111-4111-8111-111111111111', '11111111-2001-4111-8111-000000000002', '11111111-1001-4111-8111-000000000005', 1, 95000),
  ('11111111-1111-4111-8111-111111111111', '11111111-2001-4111-8111-000000000002', '11111111-1001-4111-8111-000000000004', 6, 25000),
  ('11111111-1111-4111-8111-111111111111', '11111111-2001-4111-8111-000000000002', '11111111-1001-4111-8111-000000000006', 3, 55000),
  -- Tenant 2 - Chezy Hemat Sembako (Total Jual = 234k + 117k + 78k + 72k + 49k = Rp 550.000)
  ('22222222-2222-4222-8222-222222222222', '22222222-2001-4222-8222-000000000001', '22222222-1001-4222-8222-000000000001', 3, 78000),
  ('22222222-2222-4222-8222-222222222222', '22222222-2001-4222-8222-000000000001', '22222222-1001-4222-8222-000000000002', 3, 39000),
  ('22222222-2222-4222-8222-222222222222', '22222222-2001-4222-8222-000000000001', '22222222-1001-4222-8222-000000000003', 4, 19500),
  ('22222222-2222-4222-8222-222222222222', '22222222-2001-4222-8222-000000000001', '22222222-1001-4222-8222-000000000004', 3, 24000),
  ('22222222-2222-4222-8222-222222222222', '22222222-2001-4222-8222-000000000001', '22222222-1001-4222-8222-000000000005', 1, 49000),
  -- Tenant 2 - Chezy Keluarga Spesial (Gross = 390k + 195k + 117k + 144k + 156k = Rp 1.002.000; diskon 2.000 -> Rp 1.000.000)
  ('22222222-2222-4222-8222-222222222222', '22222222-2001-4222-8222-000000000002', '22222222-1001-4222-8222-000000000001', 5, 78000),
  ('22222222-2222-4222-8222-222222222222', '22222222-2001-4222-8222-000000000002', '22222222-1001-4222-8222-000000000002', 5, 39000),
  ('22222222-2222-4222-8222-222222222222', '22222222-2001-4222-8222-000000000002', '22222222-1001-4222-8222-000000000003', 6, 19500),
  ('22222222-2222-4222-8222-222222222222', '22222222-2001-4222-8222-000000000002', '22222222-1001-4222-8222-000000000004', 6, 24000),
  ('22222222-2222-4222-8222-222222222222', '22222222-2001-4222-8222-000000000002', '22222222-1001-4222-8222-000000000005', 3, 52000)
ON CONFLICT (tenant_id, package_id, product_id) DO NOTHING;

-- 10.9 Sample Konsumen & Kontrak Awal (1 per Tenant — langsung menguji trigger snapshot & anti-selisih!)
INSERT INTO public.consumers (id, tenant_id, collector_id, consumer_code, full_name, phone, address)
VALUES
  (
    '11111111-3001-4111-8111-000000000001',
    '11111111-1111-4111-8111-111111111111',
    '11111111-cccc-4111-8111-000000000001',
    'KSM-00001', 'Ibu Maria Susanti', '081355550001', 'Jl. Diponegoro No. 8, Surabaya'
  ),
  (
    '22222222-3001-4222-8222-000000000001',
    '22222222-2222-4222-8222-222222222222',
    '22222222-cccc-4222-8222-000000000001',
    'KSM-00001', 'Bapak Hendra Kusuma', '081377770001', 'Jl. Pandanaran No. 21, Semarang'
  )
ON CONFLICT (id) DO NOTHING;

-- Kontrak 1 (UD Ricky): Paket Hemat Rp 650.000 tenor 12 bln -> 11 x Rp 54.166 + Rp 54.174 = Rp 650.000 PERSIS
-- Kontrak 2 (Chezy)   : Chezy Keluarga Rp 1.000.000 tenor 12 bln -> 11 x Rp 83.333 + Rp 83.337 = Rp 1.000.000 PERSIS
INSERT INTO public.subscriptions (
  id, tenant_id, period_id, contract_number, consumer_id, collector_id, package_id,
  tenor_months, start_date, down_payment_amount, notes
)
VALUES
  (
    '11111111-4001-4111-8111-000000000001',
    '11111111-1111-4111-8111-111111111111',
    '11111111-aaaa-4111-8111-000000000001',
    'KTR-2026-00001',
    '11111111-3001-4111-8111-000000000001',
    '11111111-cccc-4111-8111-000000000001',
    '11111111-2001-4111-8111-000000000001',
    12, '2026-01-15', 0, 'Kontrak uji cepat Paket UD Ricky'
  ),
  (
    '22222222-4001-4222-8222-000000000001',
    '22222222-2222-4222-8222-222222222222',
    '22222222-aaaa-4222-8222-000000000001',
    'KTR-2026-00001',
    '22222222-3001-4222-8222-000000000001',
    '22222222-cccc-4222-8222-000000000001',
    '22222222-2001-4222-8222-000000000002',
    12, '2026-01-15', 0, 'Kontrak uji cepat Chezy Paket'
  )
ON CONFLICT (id) DO NOTHING;

-- Sinkronisasi counter sequence per-tenant agar nomor auto-generate berikutnya tidak bentrok dengan seed
INSERT INTO public.tenant_sequences (tenant_id, seq_key, last_value)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'collector',    1),
  ('11111111-1111-4111-8111-111111111111', 'consumer',     1),
  ('11111111-1111-4111-8111-111111111111', 'subscription', 1),
  ('22222222-2222-4222-8222-222222222222', 'collector',    1),
  ('22222222-2222-4222-8222-222222222222', 'consumer',     1),
  ('22222222-2222-4222-8222-222222222222', 'subscription', 1)
ON CONFLICT (tenant_id, seq_key) DO UPDATE
  SET last_value = GREATEST(public.tenant_sequences.last_value, EXCLUDED.last_value),
      updated_at = now();

-- ----------------------------------------------------------------------------
-- SECTION 11: CATATAN OPSIONAL PG_CRON (PERSISTENSI AKRUAL DENDA HARIAN)
-- ----------------------------------------------------------------------------
-- Secara default, denda & aging dihitung real-time (on-the-fly) di v_installment_aging
-- dengan patokan tanggal WIB (Asia/Jakarta).
-- Jika Anda ingin akrual denda dipersist setiap hari pukul 00:05 WIB (17:05 UTC):
--
--   CREATE EXTENSION IF NOT EXISTS pg_cron;
--   SELECT cron.schedule(
--     'arisan-accrue-daily-late-fees',
--     '5 17 * * *', -- 17:05 UTC = 00:05 WIB
--     $$SELECT public.rpc_accrue_daily_late_fees();$$
--   );
--
-- Alternatif lain: panggil RPC public.rpc_accrue_daily_late_fees() dari Supabase
-- Scheduled Edge Function memakai service_role key setiap pukul 00:05 WIB.
-- ============================================================================


-- ############################################################################
-- SECTION 12: AUDIT FIXES (diserap dari migration 003 — Claude second-opinion)
--   HI-2 kunci ulang total_locked_cost_price | ME-1 guard credit_balance
--   LO-1 cabut akses anon pada schema app. Idempotent, selalu di akhir file.
-- ############################################################################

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
