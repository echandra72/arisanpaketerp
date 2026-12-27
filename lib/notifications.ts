import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AppMessage,
  Database,
  MessagePriority,
  MessageTargetScope,
  Payment,
  RewardPayout,
  VInstallmentAging,
} from '@/lib/types';

type Client = SupabaseClient<Database>;

export const MESSAGE_SCOPE_LABELS: Record<MessageTargetScope, string> = {
  all_tenants: 'Semua Tenant (Admin & Kolektor)',
  all_tenant_admins: 'Semua Admin Tenant',
  tenant_all: 'Seluruh Tenant (Admin & Kolektor)',
  tenant_admins: 'Admin Tenant',
  tenant_collectors: 'Semua Kolektor Tenant',
  collector: 'Kolektor Tertentu',
  super_admin: 'Super Admin (Pusat)',
};

export const MESSAGE_PRIORITY_LABELS: Record<MessagePriority, string> = {
  normal: 'Normal',
  important: 'Penting',
  urgent: 'Mendesak',
};

export const SOURCE_MODULE_LABELS: Record<string, string> = {
  notification_panel: 'Panel Notifikasi',
  pesan_page: 'Menu Pesan & Notifikasi',
  kolektor: 'Manajemen Kolektor',
  tenant: 'Tenant & Undangan',
  verifikasi_setoran: 'Verifikasi Setoran',
  reward: 'Reward Kolektor',
};

export interface SendAppMessageInput {
  targetScope: MessageTargetScope;
  targetTenantId?: string | null;
  targetCollectorId?: string | null;
  subject: string;
  body: string;
  priority?: MessagePriority;
  sourceModule?: string;
  parentId?: string | null;
  relatedUrl?: string | null;
}

export async function sendAppMessage(
  supabase: Client,
  input: SendAppMessageInput
): Promise<AppMessage> {
  const { data, error } = await supabase
    .from('app_messages')
    .insert({
      target_scope: input.targetScope,
      target_tenant_id: input.targetTenantId ?? null,
      target_collector_id: input.targetCollectorId ?? null,
      subject: input.subject.trim(),
      body: input.body.trim(),
      priority: input.priority ?? 'normal',
      source_module: input.sourceModule ?? 'notification_panel',
      parent_id: input.parentId ?? null,
      related_url: input.relatedUrl ?? null,
    })
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data;
}

export async function fetchAppMessages(
  supabase: Client,
  opts?: { limit?: number; tenantId?: string }
): Promise<AppMessage[]> {
  let q = supabase
    .from('app_messages')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(opts?.limit ?? 60);

  if (opts?.tenantId) {
    // Untuk filter tenant Super Admin: tampilkan pesan milik tenant tersebut + broadcast semua tenant
    q = q.or(
      `target_tenant_id.eq.${opts.tenantId},sender_tenant_id.eq.${opts.tenantId},target_scope.eq.all_tenants,target_scope.eq.all_tenant_admins`
    );
  }

  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function fetchReadMessageIds(
  supabase: Client,
  userId: string
): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('app_message_reads')
    .select('message_id')
    .eq('user_id', userId);

  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((r) => r.message_id));
}

export async function markMessagesAsRead(
  supabase: Client,
  userId: string,
  messageIds: string[]
): Promise<void> {
  const uniqueIds = Array.from(new Set(messageIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const rows = uniqueIds.map((message_id) => ({
    message_id,
    user_id: userId,
    read_at: new Date().toISOString(),
  }));

  const { error } = await supabase
    .from('app_message_reads')
    .upsert(rows, { onConflict: 'message_id,user_id', ignoreDuplicates: true });

  if (error) throw new Error(error.message);
}

/**
 * Hitung apakah pesan dianggap "belum dibaca" bagi user yang sedang login.
 * Pesan yang dikirim sendiri oleh user tidak pernah dihitung belum dibaca.
 */
export function isMessageUnread(
  msg: AppMessage,
  currentUserId: string,
  readIds: Set<string>
): boolean {
  if (msg.sender_user_id === currentUserId) return false;
  return !readIds.has(msg.id);
}

export interface AdminPendingPaymentAlert {
  id: string;
  receipt_number: string;
  amount: number;
  paid_at: string;
  tenant_id: string;
  collector_id: string | null;
  subscription_id: string;
}

export interface AdminPendingPayoutAlert {
  id: string;
  payout_number: string;
  amount: number;
  requested_at: string;
  tenant_id: string;
  collector_id: string;
  status: RewardPayout['status'];
}

export interface AdminNotificationFeed {
  messages: AppMessage[];
  readIds: Set<string>;
  unreadMessageCount: number;
  pendingPayments: AdminPendingPaymentAlert[];
  pendingPaymentsTotal: number;
  pendingPayouts: AdminPendingPayoutAlert[];
  pendingPayoutsTotal: number;
  totalBadgeCount: number;
}

export async function fetchAdminNotificationFeed(
  supabase: Client,
  opts: {
    userId: string;
    isSuperAdmin: boolean;
    selectedTenantId?: string;
  }
): Promise<AdminNotificationFeed> {
  const tenantFilter = opts.isSuperAdmin && opts.selectedTenantId ? opts.selectedTenantId : undefined;

  let payListQ = supabase
    .from('payments')
    .select('id, receipt_number, amount, paid_at, tenant_id, collector_id, subscription_id', {
      count: 'exact',
    })
    .eq('status', 'pending')
    .order('paid_at', { ascending: false })
    .limit(10);
  if (tenantFilter) payListQ = payListQ.eq('tenant_id', tenantFilter);

  let payoutListQ = supabase
    .from('reward_payouts')
    .select('id, payout_number, amount, requested_at, tenant_id, collector_id, status', {
      count: 'exact',
    })
    .eq('status', 'requested')
    .order('requested_at', { ascending: false })
    .limit(10);
  if (tenantFilter) payoutListQ = payoutListQ.eq('tenant_id', tenantFilter);

  const [messages, readIds, payRes, payoutRes] = await Promise.all([
    fetchAppMessages(supabase, { limit: 40, tenantId: tenantFilter }),
    fetchReadMessageIds(supabase, opts.userId),
    payListQ,
    payoutListQ,
  ]);

  if (payRes.error) throw new Error(payRes.error.message);
  if (payoutRes.error) throw new Error(payoutRes.error.message);

  const pendingPayments = (payRes.data ?? []) as AdminPendingPaymentAlert[];
  const pendingPaymentsTotal = payRes.count ?? pendingPayments.length;
  const pendingPayouts = (payoutRes.data ?? []) as AdminPendingPayoutAlert[];
  const pendingPayoutsTotal = payoutRes.count ?? pendingPayouts.length;

  const unreadMessageCount = messages.filter((m) =>
    isMessageUnread(m, opts.userId, readIds)
  ).length;

  return {
    messages,
    readIds,
    unreadMessageCount,
    pendingPayments,
    pendingPaymentsTotal,
    pendingPayouts,
    pendingPayoutsTotal,
    totalBadgeCount: unreadMessageCount + pendingPaymentsTotal + pendingPayoutsTotal,
  };
}

export interface KolektorNotificationFeed {
  messages: AppMessage[];
  readIds: Set<string>;
  unreadMessageCount: number;
  overdueItems: VInstallmentAging[];
  overdueTotal: number;
  recentPayments: Pick<
    Payment,
    'id' | 'receipt_number' | 'amount' | 'status' | 'verified_at' | 'paid_at' | 'rejection_reason' | 'subscription_id'
  >[];
  recentPayouts: Pick<
    RewardPayout,
    'id' | 'payout_number' | 'amount' | 'status' | 'approved_at' | 'paid_at' | 'requested_at' | 'rejection_reason'
  >[];
  totalBadgeCount: number;
}

/**
 * Feed Notifikasi khusus Mobile PWA Kolektor — 100% BEBAS HPP!
 * Hanya mengambil: app_messages (RLS), v_installment_aging (overdue), payments, reward_payouts.
 */
export async function fetchKolektorNotificationFeed(
  supabase: Client,
  userId: string
): Promise<KolektorNotificationFeed> {
  const [messages, readIds, overdueRes, recentPayRes, recentPayoutRes] = await Promise.all([
    fetchAppMessages(supabase, { limit: 35 }),
    fetchReadMessageIds(supabase, userId),
    supabase
      .from('v_installment_aging')
      .select('*', { count: 'exact' })
      .eq('subscription_status', 'active')
      .in('installment_status', ['unpaid', 'partial'])
      .gt('days_overdue', 0)
      .order('days_overdue', { ascending: false })
      .limit(10),
    supabase
      .from('payments')
      .select('id, receipt_number, amount, status, verified_at, paid_at, rejection_reason, subscription_id')
      .in('status', ['verified', 'rejected'])
      .order('updated_at', { ascending: false })
      .limit(6),
    supabase
      .from('reward_payouts')
      .select('id, payout_number, amount, status, approved_at, paid_at, requested_at, rejection_reason')
      .in('status', ['approved', 'paid', 'rejected'])
      .order('updated_at', { ascending: false })
      .limit(5),
  ]);

  if (overdueRes.error) throw new Error(overdueRes.error.message);
  if (recentPayRes.error) throw new Error(recentPayRes.error.message);
  if (recentPayoutRes.error) throw new Error(recentPayoutRes.error.message);

  const overdueItems = (overdueRes.data ?? []) as VInstallmentAging[];
  const overdueTotal = overdueRes.count ?? overdueItems.length;
  const unreadMessageCount = messages.filter((m) =>
    isMessageUnread(m, userId, readIds)
  ).length;

  return {
    messages,
    readIds,
    unreadMessageCount,
    overdueItems,
    overdueTotal,
    recentPayments: recentPayRes.data ?? [],
    recentPayouts: recentPayoutRes.data ?? [],
    totalBadgeCount: unreadMessageCount + overdueTotal,
  };
}
