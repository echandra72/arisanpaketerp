import type {
  CreditMovementType,
  FulfillmentStatus,
  InstallmentStatus,
  LateFeeType,
  PaymentMethod,
  PaymentStatus,
  PayoutStatus,
  ProductCategory,
  ProductUnit,
  RefundMethod,
  RewardEntryType,
  SubscriptionStatus,
  TenantStatus,
  UserRole,
} from '@/lib/types';

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  owner: 'Owner',
  admin: 'Admin',
  collector: 'Kolektor',
};

export const TENANT_STATUS_LABELS: Record<TenantStatus, string> = {
  active: 'Aktif',
  suspended: 'Ditangguhkan',
  archived: 'Diarsipkan',
};

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  'Sembako',
  'Minuman',
  'Kue/Snack',
  'Lainnya',
];

export const PRODUCT_UNITS: ProductUnit[] = [
  'kg',
  'karung',
  'botol',
  'dus',
  'pouch',
  'kaleng',
  'pcs',
];

export const TENOR_OPTIONS = [10, 11, 12] as const;

export const LATE_FEE_TYPE_LABELS: Record<LateFeeType, string> = {
  fixed_per_installment: 'Nominal Tetap per Cicilan',
  fixed_per_day: 'Nominal Tetap per Hari Telat',
  percent_of_installment: 'Persentase dari Cicilan',
  percent_per_day: 'Persentase per Hari Telat',
};

export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, string> = {
  active: 'Aktif',
  completed: 'Lunas',
  cancelled: 'Dibatalkan',
  defaulted: 'Macet (Write-Off)',
};

export const FULFILLMENT_STATUS_LABELS: Record<FulfillmentStatus, string> = {
  pending: 'Belum Dibeli',
  procured: 'Sudah Dibeli / Siap',
  delivered: 'Sudah Dikirim',
};

export const INSTALLMENT_STATUS_LABELS: Record<InstallmentStatus, string> = {
  unpaid: 'Belum Bayar',
  partial: 'Sebagian',
  paid: 'Lunas',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Tunai',
  transfer: 'Transfer Bank',
  qris: 'QRIS',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending: 'Menunggu Verifikasi',
  verified: 'Terverifikasi',
  rejected: 'Ditolak',
  reversed: 'Dibalikkan (Reversed)',
};

export const PAYOUT_STATUS_LABELS: Record<PayoutStatus, string> = {
  requested: 'Diajukan',
  approved: 'Disetujui',
  paid: 'Dicairkan',
  rejected: 'Ditolak',
};

export const REWARD_ENTRY_TYPE_LABELS: Record<RewardEntryType, string> = {
  credit: 'Kredit Reward',
  debit: 'Pencairan',
  reversal: 'Pembalikan (Reversal)',
  adjustment: 'Penyesuaian',
};

export const REFUND_METHOD_LABELS: Record<RefundMethod, string> = {
  cash: 'Tunai',
  transfer: 'Transfer Bank',
  qris: 'QRIS',
  other: 'Lainnya',
};

export const CREDIT_MOVEMENT_TYPE_LABELS: Record<CreditMovementType, string> = {
  credit_in: 'Kelebihan Bayar Masuk',
  credit_reversed: 'Reversal Kelebihan Bayar',
  refund_out: 'Refund ke Konsumen',
  apply_out: 'Dipakai ke Kontrak',
  adjustment: 'Penyesuaian / Pembatalan',
};

export const AGING_BUCKETS_ORDER = [
  'Belum Jatuh Tempo',
  '1-30 Hari',
  '31-60 Hari',
  '>60 Hari (Macet)',
] as const;

export const DEFAULT_BANK_OPTIONS = ['BCA', 'BRI', 'BNI', 'Mandiri', 'SulutGo'] as const;
