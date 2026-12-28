import type { Database, Enums, Json, Tables, TablesInsert, TablesUpdate } from '@/lib/database.types';

export type { Database, Enums, Json, Tables, TablesInsert, TablesUpdate };

// Enum types
export type UserRole = Enums<'user_role_enum'>;
export type TenantStatus = Enums<'tenant_status_enum'>;
export type ProductCategory = Enums<'product_category_enum'>;
export type ProductUnit = Enums<'product_unit_enum'>;
export type LateFeeType = Enums<'late_fee_type_enum'>;
export type SubscriptionStatus = Enums<'subscription_status_enum'>;
export type FulfillmentStatus = Enums<'fulfillment_status_enum'>;
export type InstallmentStatus = Enums<'installment_status_enum'>;
export type PaymentMethod = Enums<'payment_method_enum'>;
export type PaymentStatus = Enums<'payment_status_enum'>;
export type RewardEntryType = Enums<'reward_entry_type_enum'>;
export type PayoutStatus = Enums<'payout_status_enum'>;
export type CreditMovementType = Enums<'credit_movement_type_enum'>;
export type RefundMethod = Enums<'refund_method_enum'>;

// Table Row types
export type Tenant = Tables<'tenants'>;
export type ArisanPeriod = Tables<'arisan_periods'>;
export type AppSettings = Tables<'app_settings'>;
export type Profile = Tables<'profiles'>;
export type ProfileInvitation = Tables<'profile_invitations'>;
export type Collector = Tables<'collectors'>;
export type Product = Tables<'products'>;
export type ProductPriceHistory = Tables<'product_price_history'>;
export type Package = Tables<'packages'>;
export type PackageItem = Tables<'package_items'>;
export type Consumer = Tables<'consumers'>;
export type Subscription = Tables<'subscriptions'>;
export type SubscriptionItem = Tables<'subscription_items'>;
export type Installment = Tables<'installments'>;
export type InstallmentFeeWaiver = Tables<'installment_fee_waivers'>;
export type InstallmentRescheduleLog = Tables<'installment_reschedule_logs'>;
export type SubscriptionCreditMovement = Tables<'subscription_credit_movements'>;
export type Payment = Tables<'payments'>;
export type PaymentAllocation = Tables<'payment_allocations'>;
export type RewardPayout = Tables<'reward_payouts'>;
export type CollectorRewardEntry = Tables<'collector_reward_entries'>;
export type AppMessage = Tables<'app_messages'>;
export type AppMessageRead = Tables<'app_message_reads'>;
export type AppRole = Tables<'app_roles'>;
export type Supplier = Tables<'suppliers'>;
export type PurchaseOrder = Tables<'purchase_orders'>;
export type PurchaseOrderItem = Tables<'purchase_order_items'>;
export type InventoryMovement = Tables<'inventory_movements'>;
export type PackageDelivery = Tables<'package_deliveries'>;

export type MessageTargetScope =
  | 'all_tenants'
  | 'all_tenant_admins'
  | 'tenant_all'
  | 'tenant_admins'
  | 'tenant_collectors'
  | 'collector'
  | 'super_admin';

export type MessagePriority = 'normal' | 'important' | 'urgent';

// View Row types
export type VPackageBomSummary = Tables<'v_package_bom_summary'>;
export type VInstallmentAging = Tables<'v_installment_aging'>;
export type VAgingSummaryByTenant = Tables<'v_aging_summary_by_tenant'>;
export type VPriceImpactAnalysis = Tables<'v_price_impact_analysis'>;
export type VPriceImpactByPackage = Tables<'v_price_impact_by_package'>;
export type VCollectorRewardSummary = Tables<'v_collector_reward_summary'>;
export type VSubscriptionOverview = Tables<'v_subscription_overview'>;
export type VInventoryStockSummary = Tables<'v_inventory_stock_summary'>;

// Safe subscription item returned by rpc_get_subscription_items_safe (NO HPP)
export type SafeSubscriptionItem =
  Database['public']['Functions']['rpc_get_subscription_items_safe']['Returns'][number];

// Structured JSONB return types from transactional RPCs
export interface VerifyPaymentResult {
  payment_id: string;
  receipt_number: string;
  status: 'verified';
  principal_allocated: number;
  late_fee_allocated: number;
  unallocated_credit_amount: number;
  reward_credited: number;
  subscription_status: SubscriptionStatus;
}

export interface RejectPaymentResult {
  payment_id: string;
  receipt_number: string;
  status: 'rejected';
  reason: string;
}

export interface ReversePaymentResult {
  payment_id: string;
  receipt_number: string;
  status: 'reversed';
  reward_reversed: number;
  late_fee_waiver_reversed?: number;
  reason: string;
}

export interface WaiveLateFeeResult {
  installment_id: string;
  waived_amount: number;
  remaining_fee_due: number;
}

export interface CancelSubscriptionResult {
  subscription_id: string;
  contract_number: string;
  status: 'cancelled';
  rejected_pending_count: number;
  total_reward_reversed: number;
  credit_zeroed?: number;
}

export type RefundCreditResult = {
  status: 'refunded' | 'already_processed';
  subscription_id?: string;
  amount: number;
  credit_balance_after?: number;
  movement_id?: string;
};

export interface ProcessPayoutResult {
  payout_id: string;
  payout_number: string;
  status: PayoutStatus;
  debited_amount?: number;
}

export interface ReceivePurchaseOrderResult {
  purchase_order_id: string;
  po_number: string;
  received_qty: number;
  remaining_qty: number;
  received_amount: number;
  status: 'partial' | 'received';
}

export interface PreparePackageDeliveriesResult {
  processed_count: number;
  delivery_mode: 'direct' | 'via_collector';
  batch_code: string | null;
}

export interface ConfirmPackageDeliveryResult {
  delivery_id: string;
  bast_number: string;
  subscription_id: string;
  contract_number: string;
  status: 'delivered';
  stock_items_deducted: number;
}

export interface AdminCreateUserResult {
  user_id: string;
  email: string;
  full_name: string;
  role: UserRole;
  role_name: string;
  tenant_id: string;
}

export interface AdminActivateInvitationResult {
  user_id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: UserRole;
}

export interface InvitationPreviewResult {
  valid: boolean;
  email?: string;
  full_name?: string;
  tenant_name?: string;
  role?: UserRole;
  role_name?: string;
}

export type RescheduleMode = 'single' | 'set_day_of_month' | 'shift_from_date';

export interface RescheduleInstallmentsResult {
  subscription_id: string;
  contract_number: string;
  mode: RescheduleMode;
  updated_count: number;
  skipped_paid_count: number;
  reason: string;
}

export interface SessionProfile {
  userId: string;
  email: string;
  profile: Profile;
  tenantName: string | null;
  customRole: AppRole | null;
  effectivePermissions: Record<
    string,
    { view: boolean; create: boolean; update: boolean; delete: boolean }
  >;
}
