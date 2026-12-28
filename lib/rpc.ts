import type { SupabaseClient } from '@supabase/supabase-js';
import { generateUuid } from '@/lib/format';
import type {
  AdminActivateInvitationResult,
  AdminCreateUserResult,
  CancelSubscriptionResult,
  ConfirmPackageDeliveryResult,
  Database,
  InvitationPreviewResult,
  Json,
  PaymentMethod,
  PreparePackageDeliveriesResult,
  ProcessPayoutResult,
  ReceivePurchaseOrderResult,
  RefundCreditResult,
  RefundMethod,
  RejectPaymentResult,
  RescheduleInstallmentsResult,
  RescheduleMode,
  ReversePaymentResult,
  SafeSubscriptionItem,
  VerifyPaymentResult,
  WaiveLateFeeResult,
} from '@/lib/types';

function formatDbError(message: string | undefined, fallback: string): Error {
  if (!message) return new Error(fallback);
  if (message.includes('chk_payments_proof_non_cash')) {
    return new Error(
      'Metode Transfer Bank dan QRIS wajib melampirkan foto/file bukti pembayaran terlebih dahulu.'
    );
  }
  return new Error(message);
}

/**
 * 1. rpc_create_subscription — Buat kontrak baru (kunci harga/BOM & auto-generate cicilan anti-selisih).
 */
export async function createSubscriptionRpc(
  supabase: SupabaseClient<Database>,
  params: {
    p_consumer_id: string;
    p_package_id: string;
    p_tenor_months: 10 | 11 | 12;
    p_start_date?: string;
    p_first_due_date?: string;
    p_down_payment_amount?: number;
    p_collector_id?: string;
    p_period_id?: string;
    p_notes?: string;
    p_idempotency_key?: string;
    p_tenant_id?: string;
  }
): Promise<string> {
  const { data, error } = await supabase.rpc('rpc_create_subscription', {
    p_consumer_id: params.p_consumer_id,
    p_package_id: params.p_package_id,
    p_tenor_months: params.p_tenor_months,
    p_start_date: params.p_start_date,
    p_first_due_date: params.p_first_due_date,
    p_down_payment_amount: params.p_down_payment_amount ?? 0,
    p_collector_id: params.p_collector_id,
    p_period_id: params.p_period_id,
    p_notes: params.p_notes,
    p_idempotency_key: params.p_idempotency_key ?? generateUuid(),
    p_tenant_id: params.p_tenant_id,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal membuat kontrak baru.');
  }
  return data;
}

/**
 * 2. rpc_submit_payment — Catat setoran baru (selalu status 'pending', idempotent).
 */
export async function submitPaymentRpc(
  supabase: SupabaseClient<Database>,
  params: {
    p_subscription_id: string;
    p_amount: number;
    p_payment_method: PaymentMethod;
    p_proof_path?: string;
    p_paid_at?: string;
    p_target_installment_id?: string;
    p_notes?: string;
    p_idempotency_key?: string;
  }
): Promise<string> {
  const { data, error } = await supabase.rpc('rpc_submit_payment', {
    p_subscription_id: params.p_subscription_id,
    p_amount: Math.trunc(params.p_amount),
    p_payment_method: params.p_payment_method,
    p_proof_path: params.p_proof_path,
    p_paid_at: params.p_paid_at,
    p_target_installment_id: params.p_target_installment_id,
    p_notes: params.p_notes,
    p_idempotency_key: params.p_idempotency_key ?? generateUuid(),
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal mencatat setoran.');
  }
  return data;
}

/**
 * 3. rpc_verify_payment — Verifikasi setoran atomik (FIFO cicilan + denda + reward kumulatif).
 */
export async function verifyPaymentRpc(
  supabase: SupabaseClient<Database>,
  params: {
    p_payment_id: string;
    p_waive_late_fee?: boolean;
    p_waive_reason?: string;
    p_allow_excess_as_credit?: boolean;
  }
): Promise<VerifyPaymentResult> {
  const { data, error } = await supabase.rpc('rpc_verify_payment', {
    p_payment_id: params.p_payment_id,
    p_waive_late_fee: params.p_waive_late_fee ?? false,
    p_waive_reason: params.p_waive_reason,
    p_allow_excess_as_credit: params.p_allow_excess_as_credit ?? false,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal memverifikasi setoran.');
  }
  return data as unknown as VerifyPaymentResult;
}

/**
 * 4. rpc_reject_payment — Tolak setoran berstatus pending.
 */
export async function rejectPaymentRpc(
  supabase: SupabaseClient<Database>,
  params: { p_payment_id: string; p_reason: string }
): Promise<RejectPaymentResult> {
  const { data, error } = await supabase.rpc('rpc_reject_payment', {
    p_payment_id: params.p_payment_id,
    p_reason: params.p_reason,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal menolak setoran.');
  }
  return data as unknown as RejectPaymentResult;
}

/**
 * 5. rpc_reverse_payment — Balikkan setoran verified (alokasi cicilan & reward di-reverse).
 */
export async function reversePaymentRpc(
  supabase: SupabaseClient<Database>,
  params: { p_payment_id: string; p_reason: string }
): Promise<ReversePaymentResult> {
  const { data, error } = await supabase.rpc('rpc_reverse_payment', {
    p_payment_id: params.p_payment_id,
    p_reason: params.p_reason,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal membalikkan setoran.');
  }
  return data as unknown as ReversePaymentResult;
}

/**
 * 6. rpc_waive_installment_late_fee — Keringanan / pembebasan denda cicilan secara auditable.
 */
export async function waiveInstallmentLateFeeRpc(
  supabase: SupabaseClient<Database>,
  params: { p_installment_id: string; p_waive_amount: number; p_reason: string }
): Promise<WaiveLateFeeResult> {
  const { data, error } = await supabase.rpc('rpc_waive_installment_late_fee', {
    p_installment_id: params.p_installment_id,
    p_waive_amount: Math.trunc(params.p_waive_amount),
    p_reason: params.p_reason,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal memberikan keringanan denda.');
  }
  return data as unknown as WaiveLateFeeResult;
}

/**
 * 7. rpc_cancel_subscription — Batalkan kontrak aktif + opsi auto-reversal reward.
 */
export async function cancelSubscriptionRpc(
  supabase: SupabaseClient<Database>,
  params: { p_subscription_id: string; p_reason: string; p_reverse_rewards?: boolean }
): Promise<CancelSubscriptionResult> {
  const { data, error } = await supabase.rpc('rpc_cancel_subscription', {
    p_subscription_id: params.p_subscription_id,
    p_reason: params.p_reason,
    p_reverse_rewards: params.p_reverse_rewards ?? true,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal membatalkan kontrak.');
  }
  return data as unknown as CancelSubscriptionResult;
}

/**
 * 8. rpc_request_reward_payout — Ajukan pencairan reward kolektor (anti double-withdrawal).
 */
export async function requestRewardPayoutRpc(
  supabase: SupabaseClient<Database>,
  params: {
    p_amount: number;
    p_collector_id?: string;
    p_notes?: string;
    p_idempotency_key?: string;
  }
): Promise<string> {
  const { data, error } = await supabase.rpc('rpc_request_reward_payout', {
    p_amount: Math.trunc(params.p_amount),
    p_collector_id: params.p_collector_id,
    p_notes: params.p_notes,
    p_idempotency_key: params.p_idempotency_key ?? generateUuid(),
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal mengajukan pencairan reward.');
  }
  return data;
}

/**
 * 9. rpc_process_reward_payout — Proses pencairan oleh Admin ('approve' | 'pay' | 'reject').
 */
export async function processRewardPayoutRpc(
  supabase: SupabaseClient<Database>,
  params: {
    p_payout_id: string;
    p_action: 'approve' | 'pay' | 'reject';
    p_proof_path?: string;
    p_reason?: string;
  }
): Promise<ProcessPayoutResult> {
  const { data, error } = await supabase.rpc('rpc_process_reward_payout', {
    p_payout_id: params.p_payout_id,
    p_action: params.p_action,
    p_proof_path: params.p_proof_path,
    p_reason: params.p_reason,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal memproses pencairan reward.');
  }
  return data as unknown as ProcessPayoutResult;
}

/**
 * 10. rpc_get_subscription_items_safe — Ambil rincian item paket kontrak TANPA kolom HPP (aman untuk kolektor).
 */
export async function getSubscriptionItemsSafeRpc(
  supabase: SupabaseClient<Database>,
  subscriptionId: string
): Promise<SafeSubscriptionItem[]> {
  const { data, error } = await supabase.rpc('rpc_get_subscription_items_safe', {
    p_subscription_id: subscriptionId,
  });
  if (error) {
    throw formatDbError(error.message, 'Gagal memuat rincian isi paket kontrak.');
  }
  return data ?? [];
}

/**
 * 11. rpc_sync_my_pending_invitations — Klaim undangan profil setelah login.
 */
export async function syncMyPendingInvitationsRpc(
  supabase: SupabaseClient<Database>
): Promise<boolean> {
  const { data, error } = await supabase.rpc('rpc_sync_my_pending_invitations');
  if (error) {
    // Non-fatal saat login jika profil sudah tersinkron
    return false;
  }
  return Boolean(data);
}

/**
 * 12. rpc_record_product_price — Catat riwayat harga pasar barang kapan saja (Admin/Owner/Super Admin).
 * Otomatis memperbarui current_cost_price & estimated_sell_price bila merupakan catatan terbaru,
 * dan selalu menulis 1 baris immutable di public.product_price_history beserta alasan/sumbernya.
 */
export async function recordProductPriceRpc(
  supabase: SupabaseClient<Database>,
  params: {
    p_product_id: string;
    p_new_cost_price: number;
    p_new_sell_price?: number;
    p_reason?: string;
    p_recorded_at?: string;
  }
): Promise<Database['public']['Tables']['product_price_history']['Row']> {
  const { data, error } = await supabase.rpc('rpc_record_product_price', {
    p_product_id: params.p_product_id,
    p_new_cost_price: Math.trunc(params.p_new_cost_price),
    p_new_sell_price:
      params.p_new_sell_price !== undefined ? Math.trunc(params.p_new_sell_price) : undefined,
    p_reason: params.p_reason?.trim() || undefined,
    p_recorded_at: params.p_recorded_at || undefined,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal mencatat riwayat harga barang.');
  }
  return data;
}

/**
 * 13. rpc_receive_purchase_order — Terima barang dari PO (GRN) -> tambah stok + opsional update harga Master Barang.
 */
export async function receivePurchaseOrderRpc(
  supabase: SupabaseClient<Database>,
  params: {
    p_purchase_order_id: string;
    p_items: {
      po_item_id: string;
      qty_receive: number;
      unit_cost_actual: number;
      expiry_date?: string | null;
    }[];
    p_update_product_cost?: boolean;
    p_invoice_proof_path?: string;
    p_notes?: string;
  }
): Promise<ReceivePurchaseOrderResult> {
  const { data, error } = await supabase.rpc('rpc_receive_purchase_order', {
    p_purchase_order_id: params.p_purchase_order_id,
    p_items: params.p_items as unknown as Json,
    p_update_product_cost: params.p_update_product_cost ?? true,
    p_invoice_proof_path: params.p_invoice_proof_path,
    p_notes: params.p_notes?.trim() || undefined,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal memproses penerimaan barang PO.');
  }
  return data as unknown as ReceivePurchaseOrderResult;
}

/**
 * 14. rpc_record_stock_adjustment — Penyesuaian stok / Stock Opname / Barang rusak atau retur.
 */
export async function recordStockAdjustmentRpc(
  supabase: SupabaseClient<Database>,
  params: {
    p_product_id: string;
    p_movement_type: 'adjustment_in' | 'adjustment_out' | 'damage_out' | 'return_out';
    p_qty: number;
    p_unit_cost?: number;
    p_expiry_date?: string;
    p_notes?: string;
  }
): Promise<string> {
  const { data, error } = await supabase.rpc('rpc_record_stock_adjustment', {
    p_product_id: params.p_product_id,
    p_movement_type: params.p_movement_type,
    p_qty: Math.trunc(params.p_qty),
    p_unit_cost: params.p_unit_cost !== undefined ? Math.trunc(params.p_unit_cost) : undefined,
    p_expiry_date: params.p_expiry_date || undefined,
    p_notes: params.p_notes?.trim() || undefined,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal mencatat penyesuaian stok.');
  }
  return data;
}

/**
 * 15. rpc_prepare_package_deliveries — Packing paket (direct) atau buat Batch Surat Jalan Kolektor (via_collector).
 */
export async function preparePackageDeliveriesRpc(
  supabase: SupabaseClient<Database>,
  params: {
    p_subscription_ids: string[];
    p_delivery_mode: 'direct' | 'via_collector';
    p_notes?: string;
  }
): Promise<PreparePackageDeliveriesResult> {
  const { data, error } = await supabase.rpc('rpc_prepare_package_deliveries', {
    p_subscription_ids: params.p_subscription_ids,
    p_delivery_mode: params.p_delivery_mode,
    p_notes: params.p_notes?.trim() || undefined,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal menyiapkan paket / surat jalan.');
  }
  return data as unknown as PreparePackageDeliveriesResult;
}

/**
 * 16. rpc_confirm_package_delivery — Konfirmasi serah terima paket (BAST) + foto + potong stok otomatis.
 * Dapat dijalankan oleh Admin Tenant maupun Kolektor (untuk kontrak binaannya sendiri).
 */
export async function confirmPackageDeliveryRpc(
  supabase: SupabaseClient<Database>,
  params: {
    p_subscription_id: string;
    p_recipient_name: string;
    p_recipient_relation?: string;
    p_proof_photo_path?: string;
    p_deduct_stock?: boolean;
    p_latitude?: number;
    p_longitude?: number;
    p_notes?: string;
  }
): Promise<ConfirmPackageDeliveryResult> {
  const { data, error } = await supabase.rpc('rpc_confirm_package_delivery', {
    p_subscription_id: params.p_subscription_id,
    p_recipient_name: params.p_recipient_name.trim(),
    p_recipient_relation: params.p_recipient_relation?.trim() || 'Konsumen Ybs',
    p_proof_photo_path: params.p_proof_photo_path || undefined,
    p_deduct_stock: params.p_deduct_stock ?? true,
    p_latitude: params.p_latitude,
    p_longitude: params.p_longitude,
    p_notes: params.p_notes?.trim() || undefined,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal mengonfirmasi penyerahan paket.');
  }
  return data as unknown as ConfirmPackageDeliveryResult;
}

/**
 * 17. rpc_admin_create_user (Opsi 1) — Buat akun user aktif + kata sandi langsung dari Manajemen User.
 */
export async function adminCreateUserRpc(
  supabase: SupabaseClient<Database>,
  params: {
    p_tenant_id: string;
    p_email: string;
    p_password: string;
    p_full_name: string;
    p_phone?: string;
    p_custom_role_id: string;
    p_collector_id?: string | null;
    p_menu_permissions?: Json | null;
  }
): Promise<AdminCreateUserResult> {
  const { data, error } = await supabase.rpc('rpc_admin_create_user', {
    p_tenant_id: params.p_tenant_id,
    p_email: params.p_email.trim().toLowerCase(),
    p_password: params.p_password,
    p_full_name: params.p_full_name.trim(),
    p_phone: params.p_phone?.trim() || undefined,
    p_custom_role_id: params.p_custom_role_id,
    p_collector_id: params.p_collector_id || undefined,
    p_menu_permissions: params.p_menu_permissions ?? undefined,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal membuat akun pengguna baru.');
  }
  return data as unknown as AdminCreateUserResult;
}

/**
 * 18. rpc_admin_activate_invitation (Opsi 1) — Aktifkan undangan pending + tetapkan kata sandi awal.
 */
export async function adminActivateInvitationRpc(
  supabase: SupabaseClient<Database>,
  params: { p_invitation_id: string; p_password: string }
): Promise<AdminActivateInvitationResult> {
  const { data, error } = await supabase.rpc('rpc_admin_activate_invitation', {
    p_invitation_id: params.p_invitation_id,
    p_password: params.p_password,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal mengaktifkan undangan pengguna.');
  }
  return data as unknown as AdminActivateInvitationResult;
}

/**
 * 19. rpc_admin_reset_user_password (Opsi 1) — Reset kata sandi user oleh Super Admin / Owner / Admin Tenant.
 */
export async function adminResetUserPasswordRpc(
  supabase: SupabaseClient<Database>,
  params: { p_user_id: string; p_new_password: string }
): Promise<{ user_id: string; email: string; full_name: string; phone: string | null }> {
  const { data, error } = await supabase.rpc('rpc_admin_reset_user_password', {
    p_user_id: params.p_user_id,
    p_new_password: params.p_new_password,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal mereset kata sandi pengguna.');
  }
  return data as unknown as { user_id: string; email: string; full_name: string; phone: string | null };
}

/**
 * 20. rpc_preview_invitation (Opsi 2) — Validasi & pratinjau undangan via email + token rahasia 128-bit.
 */
export async function previewInvitationRpc(
  supabase: SupabaseClient<Database>,
  params: { p_email: string; p_token: string }
): Promise<InvitationPreviewResult> {
  const { data, error } = await supabase.rpc('rpc_preview_invitation', {
    p_email: params.p_email.trim().toLowerCase(),
    p_token: params.p_token.trim(),
  });
  if (error || !data) {
    return { valid: false };
  }
  return data as unknown as InvitationPreviewResult;
}

/**
 * 21. rpc_activate_invitation_with_token (Opsi 2) — Aktivasi mandiri akun undangan oleh user (pilih sandi sendiri).
 */
export async function activateInvitationWithTokenRpc(
  supabase: SupabaseClient<Database>,
  params: { p_email: string; p_token: string; p_password: string }
): Promise<{ user_id: string; email: string; full_name: string; role: string }> {
  const { data, error } = await supabase.rpc('rpc_activate_invitation_with_token', {
    p_email: params.p_email.trim().toLowerCase(),
    p_token: params.p_token.trim(),
    p_password: params.p_password,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal mengaktifkan akun undangan.');
  }
  return data as unknown as { user_id: string; email: string; full_name: string; role: string };
}

/**
 * 22. rpc_reschedule_installments — Ubah jadwal jatuh tempo cicilan belum lunas secara auditable.
 * Cicilan berstatus 'paid' terkunci permanen; setiap perubahan tercatat di installment_reschedule_logs.
 */
export async function rescheduleInstallmentsRpc(
  supabase: SupabaseClient<Database>,
  params: {
    p_subscription_id: string;
    p_mode: RescheduleMode;
    p_reason: string;
    p_installment_id?: string;
    p_new_due_date?: string;
    p_day_of_month?: number;
    p_from_installment_no?: number;
  }
): Promise<RescheduleInstallmentsResult> {
  const { data, error } = await supabase.rpc('rpc_reschedule_installments', {
    p_subscription_id: params.p_subscription_id,
    p_mode: params.p_mode,
    p_reason: params.p_reason.trim(),
    p_installment_id: params.p_installment_id,
    p_new_due_date: params.p_new_due_date,
    p_day_of_month: params.p_day_of_month,
    p_from_installment_no: params.p_from_installment_no,
  });
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal mengubah jadwal jatuh tempo cicilan.');
  }
  return data as unknown as RescheduleInstallmentsResult;
}

/**
 * 23. rpc_refund_credit_balance — Refund saldo kelebihan bayar konsumen (credit_balance) secara auditable & idempotent.
 */
export async function refundCreditBalanceRpc(
  supabase: SupabaseClient<Database>,
  params: {
    p_subscription_id: string;
    p_amount: number;
    p_refund_method?: RefundMethod;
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
  if (error || !data) {
    throw formatDbError(error?.message, 'Gagal me-refund saldo kredit.');
  }
  return data as unknown as RefundCreditResult;
}
