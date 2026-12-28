import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AppRole,
  AppSettings,
  ArisanPeriod,
  Collector,
  CollectorRewardEntry,
  Consumer,
  Database,
  InstallmentFeeWaiver,
  InstallmentRescheduleLog,
  InventoryMovement,
  Package,
  PackageDelivery,
  PackageItem,
  Payment,
  Product,
  ProductPriceHistory,
  Profile,
  ProfileInvitation,
  PurchaseOrder,
  PurchaseOrderItem,
  RewardPayout,
  SubscriptionCreditMovement,
  SubscriptionItem,
  Supplier,
  Tenant,
  VAgingSummaryByTenant,
  VCollectorRewardSummary,
  VInstallmentAging,
  VInventoryStockSummary,
  VPackageBomSummary,
  VPriceImpactAnalysis,
  VPriceImpactByPackage,
  VSubscriptionOverview,
} from '@/lib/types';

// ---- VIEWS (security_invoker = true, ter-scope otomatis oleh RLS) ----

export async function fetchAgingSummary(supabase: SupabaseClient<Database>): Promise<VAgingSummaryByTenant[]> {
  const { data, error } = await supabase.from('v_aging_summary_by_tenant').select('*');
  if (error) throw new Error(`Gagal memuat ringkasan aging: ${error.message}`);
  return data ?? [];
}

export async function fetchSubscriptionOverviews(
  supabase: SupabaseClient<Database>
): Promise<VSubscriptionOverview[]> {
  const { data, error } = await supabase
    .from('v_subscription_overview')
    .select('*')
    .order('start_date', { ascending: false });
  if (error) throw new Error(`Gagal memuat daftar kontrak: ${error.message}`);
  return data ?? [];
}

export async function fetchSubscriptionOverviewById(
  supabase: SupabaseClient<Database>,
  subscriptionId: string
): Promise<VSubscriptionOverview | null> {
  const { data, error } = await supabase
    .from('v_subscription_overview')
    .select('*')
    .eq('subscription_id', subscriptionId)
    .maybeSingle();
  if (error) throw new Error(`Gagal memuat detail kontrak: ${error.message}`);
  return data;
}

export async function fetchSubscriptionsByConsumer(
  supabase: SupabaseClient<Database>,
  consumerId: string
): Promise<VSubscriptionOverview[]> {
  const { data, error } = await supabase
    .from('v_subscription_overview')
    .select('*')
    .eq('consumer_id', consumerId)
    .order('start_date', { ascending: false })
    .order('contract_number', { ascending: false });
  if (error) throw new Error(`Gagal memuat riwayat kontrak konsumen: ${error.message}`);
  return data ?? [];
}

export async function fetchInstallmentAgingBySubscription(
  supabase: SupabaseClient<Database>,
  subscriptionId: string
): Promise<VInstallmentAging[]> {
  const { data, error } = await supabase
    .from('v_installment_aging')
    .select('*')
    .eq('subscription_id', subscriptionId)
    .order('installment_no', { ascending: true });
  if (error) throw new Error(`Gagal memuat kartu cicilan: ${error.message}`);
  return data ?? [];
}

export async function fetchUpcomingOrOverdueInstallments(
  supabase: SupabaseClient<Database>,
  limit = 20
): Promise<VInstallmentAging[]> {
  const { data, error } = await supabase
    .from('v_installment_aging')
    .select('*')
    .eq('subscription_status', 'active')
    .in('installment_status', ['unpaid', 'partial'])
    .order('due_date', { ascending: true })
    .limit(limit);
  if (error) throw new Error(`Gagal memuat jadwal cicilan jatuh tempo: ${error.message}`);
  return data ?? [];
}

export async function fetchCollectorRewardSummaries(
  supabase: SupabaseClient<Database>
): Promise<VCollectorRewardSummary[]> {
  const { data, error } = await supabase
    .from('v_collector_reward_summary')
    .select('*')
    .order('collector_name', { ascending: true });
  if (error) throw new Error(`Gagal memuat ringkasan reward kolektor: ${error.message}`);
  return data ?? [];
}

export async function fetchPackageBomSummaries(
  supabase: SupabaseClient<Database>
): Promise<VPackageBomSummary[]> {
  const { data, error } = await supabase
    .from('v_package_bom_summary')
    .select('*')
    .order('package_code', { ascending: true });
  if (error) throw new Error(`Gagal memuat ringkasan BOM paket: ${error.message}`);
  return data ?? [];
}

export async function fetchPriceImpactAnalysis(
  supabase: SupabaseClient<Database>
): Promise<VPriceImpactAnalysis[]> {
  const { data, error } = await supabase
    .from('v_price_impact_analysis')
    .select('*')
    .order('margin_erosion', { ascending: false });
  if (error) throw new Error(`Gagal memuat analisa dampak harga: ${error.message}`);
  return data ?? [];
}

export async function fetchPriceImpactByPackage(
  supabase: SupabaseClient<Database>
): Promise<VPriceImpactByPackage[]> {
  const { data, error } = await supabase
    .from('v_price_impact_by_package')
    .select('*')
    .order('total_hpp_delta', { ascending: false });
  if (error) throw new Error(`Gagal memuat agregasi dampak harga per paket: ${error.message}`);
  return data ?? [];
}

// ---- TABLES ----

export async function fetchProducts(supabase: SupabaseClient<Database>): Promise<Product[]> {
  const { data, error } = await supabase.from('products').select('*').order('sku', { ascending: true });
  if (error) throw new Error(`Gagal memuat master barang: ${error.message}`);
  return data ?? [];
}

export async function fetchProductPriceHistory(
  supabase: SupabaseClient<Database>,
  productId?: string,
  limit = 400
): Promise<ProductPriceHistory[]> {
  let q = supabase
    .from('product_price_history')
    .select('*')
    .order('changed_at', { ascending: false })
    .limit(limit);
  if (productId) {
    q = q.eq('product_id', productId);
  }
  const { data, error } = await q;
  if (error) throw new Error(`Gagal memuat riwayat harga: ${error.message}`);
  return data ?? [];
}

export async function fetchPackages(supabase: SupabaseClient<Database>): Promise<Package[]> {
  const { data, error } = await supabase.from('packages').select('*').order('code', { ascending: true });
  if (error) throw new Error(`Gagal memuat katalog paket: ${error.message}`);
  return data ?? [];
}

export async function fetchPackageItems(
  supabase: SupabaseClient<Database>,
  packageId?: string
): Promise<PackageItem[]> {
  let q = supabase.from('package_items').select('*').order('product_name_cache', { ascending: true });
  if (packageId) q = q.eq('package_id', packageId);
  const { data, error } = await q;
  if (error) throw new Error(`Gagal memuat rincian barang paket: ${error.message}`);
  return data ?? [];
}

export async function fetchSubscriptionItemsAdmin(
  supabase: SupabaseClient<Database>,
  subscriptionId: string
): Promise<SubscriptionItem[]> {
  const { data, error } = await supabase
    .from('subscription_items')
    .select('*')
    .eq('subscription_id', subscriptionId)
    .order('product_name', { ascending: true });
  if (error) throw new Error(`Gagal memuat snapshot item kontrak: ${error.message}`);
  return data ?? [];
}

export async function fetchCollectors(supabase: SupabaseClient<Database>): Promise<Collector[]> {
  const { data, error } = await supabase
    .from('collectors')
    .select('*')
    .order('collector_code', { ascending: true });
  if (error) throw new Error(`Gagal memuat data kolektor: ${error.message}`);
  return data ?? [];
}

export async function fetchConsumers(supabase: SupabaseClient<Database>): Promise<Consumer[]> {
  const { data, error } = await supabase
    .from('consumers')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(`Gagal memuat data konsumen: ${error.message}`);
  return data ?? [];
}

export async function fetchPayments(
  supabase: SupabaseClient<Database>,
  options?: { status?: Payment['status']; subscriptionId?: string }
): Promise<Payment[]> {
  let q = supabase.from('payments').select('*').order('created_at', { ascending: false }).limit(300);
  if (options?.status) q = q.eq('status', options.status);
  if (options?.subscriptionId) q = q.eq('subscription_id', options.subscriptionId);
  const { data, error } = await q;
  if (error) throw new Error(`Gagal memuat data setoran: ${error.message}`);
  return data ?? [];
}

export async function fetchFeeWaiversBySubscription(
  supabase: SupabaseClient<Database>,
  subscriptionId: string
): Promise<InstallmentFeeWaiver[]> {
  const { data, error } = await supabase
    .from('installment_fee_waivers')
    .select(
      'id, tenant_id, installment_id, subscription_id, payment_id, waived_amount, reason, waived_by, waived_at, reversed_at, reversed_by, reversal_reason'
    )
    .eq('subscription_id', subscriptionId)
    .order('waived_at', { ascending: false });
  if (error) throw new Error(`Gagal memuat riwayat keringanan denda: ${error.message}`);
  return data ?? [];
}

export async function fetchRescheduleLogsBySubscription(
  supabase: SupabaseClient<Database>,
  subscriptionId: string
): Promise<InstallmentRescheduleLog[]> {
  const { data, error } = await supabase
    .from('installment_reschedule_logs')
    .select('*')
    .eq('subscription_id', subscriptionId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(`Gagal memuat audit log ubah jadwal: ${error.message}`);
  return data ?? [];
}

export async function fetchCreditMovementsBySubscription(
  supabase: SupabaseClient<Database>,
  subscriptionId: string
): Promise<SubscriptionCreditMovement[]> {
  const { data, error } = await supabase
    .from('subscription_credit_movements')
    .select('*')
    .eq('subscription_id', subscriptionId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(`Gagal memuat riwayat mutasi saldo kredit: ${error.message}`);
  return data ?? [];
}

export async function fetchRewardPayouts(supabase: SupabaseClient<Database>): Promise<RewardPayout[]> {
  const { data, error } = await supabase
    .from('reward_payouts')
    .select('*')
    .order('requested_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(`Gagal memuat data pencairan reward: ${error.message}`);
  return data ?? [];
}

export async function fetchRewardEntries(
  supabase: SupabaseClient<Database>,
  collectorId?: string
): Promise<CollectorRewardEntry[]> {
  let q = supabase
    .from('collector_reward_entries')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);
  if (collectorId) q = q.eq('collector_id', collectorId);
  const { data, error } = await q;
  if (error) throw new Error(`Gagal memuat mutasi ledger reward: ${error.message}`);
  return data ?? [];
}

export async function fetchAppSettings(supabase: SupabaseClient<Database>): Promise<AppSettings[]> {
  const { data, error } = await supabase.from('app_settings').select('*');
  if (error) throw new Error(`Gagal memuat pengaturan tenant: ${error.message}`);
  return data ?? [];
}

export async function fetchArisanPeriods(supabase: SupabaseClient<Database>): Promise<ArisanPeriod[]> {
  const { data, error } = await supabase
    .from('arisan_periods')
    .select('*')
    .order('start_date', { ascending: false });
  if (error) throw new Error(`Gagal memuat periode arisan: ${error.message}`);
  return data ?? [];
}

export async function fetchTenants(supabase: SupabaseClient<Database>): Promise<Tenant[]> {
  const { data, error } = await supabase.from('tenants').select('*').order('name', { ascending: true });
  if (error) throw new Error(`Gagal memuat daftar tenant: ${error.message}`);
  return data ?? [];
}

export async function fetchProfileInvitations(
  supabase: SupabaseClient<Database>
): Promise<ProfileInvitation[]> {
  const { data, error } = await supabase
    .from('profile_invitations')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(`Gagal memuat daftar undangan profil: ${error.message}`);
  return data ?? [];
}

export async function fetchAppRoles(supabase: SupabaseClient<Database>): Promise<AppRole[]> {
  const { data, error } = await supabase
    .from('app_roles')
    .select('*')
    .order('is_system', { ascending: false })
    .order('level', { ascending: false })
    .order('name', { ascending: true });
  if (error) throw new Error(`Gagal memuat daftar role & permission: ${error.message}`);
  return data ?? [];
}

export async function fetchProfiles(supabase: SupabaseClient<Database>): Promise<Profile[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: true });
  if (error) throw new Error(`Gagal memuat daftar pengguna: ${error.message}`);
  return data ?? [];
}

// ---- PENGADAAN & LOGISTIK (Supplier, PO, Stok, Penyerahan BAST) ----

export async function fetchSuppliers(supabase: SupabaseClient<Database>): Promise<Supplier[]> {
  const { data, error } = await supabase
    .from('suppliers')
    .select('*')
    .order('is_active', { ascending: false })
    .order('name', { ascending: true });
  if (error) throw new Error(`Gagal memuat daftar supplier: ${error.message}`);
  return data ?? [];
}

export async function fetchPurchaseOrders(
  supabase: SupabaseClient<Database>
): Promise<PurchaseOrder[]> {
  const { data, error } = await supabase
    .from('purchase_orders')
    .select('*')
    .order('order_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(300);
  if (error) throw new Error(`Gagal memuat daftar Purchase Order: ${error.message}`);
  return data ?? [];
}

export async function fetchPurchaseOrderItems(
  supabase: SupabaseClient<Database>,
  purchaseOrderId?: string
): Promise<PurchaseOrderItem[]> {
  let q = supabase
    .from('purchase_order_items')
    .select('*')
    .order('created_at', { ascending: true });
  if (purchaseOrderId) q = q.eq('purchase_order_id', purchaseOrderId);
  const { data, error } = await q.limit(2000);
  if (error) throw new Error(`Gagal memuat rincian item PO: ${error.message}`);
  return data ?? [];
}

export async function fetchInventoryStockSummary(
  supabase: SupabaseClient<Database>
): Promise<VInventoryStockSummary[]> {
  const { data, error } = await supabase
    .from('v_inventory_stock_summary')
    .select('*')
    .order('qty_shortage', { ascending: false })
    .order('name', { ascending: true });
  if (error) throw new Error(`Gagal memuat ringkasan persediaan stok: ${error.message}`);
  return data ?? [];
}

export async function fetchInventoryMovements(
  supabase: SupabaseClient<Database>,
  productId?: string,
  limit = 300
): Promise<InventoryMovement[]> {
  let q = supabase
    .from('inventory_movements')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (productId) q = q.eq('product_id', productId);
  const { data, error } = await q;
  if (error) throw new Error(`Gagal memuat kartu stok barang: ${error.message}`);
  return data ?? [];
}

export async function fetchPackageDeliveries(
  supabase: SupabaseClient<Database>
): Promise<PackageDelivery[]> {
  const { data, error } = await supabase
    .from('package_deliveries')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(500);
  if (error) throw new Error(`Gagal memuat data penyerahan paket (BAST): ${error.message}`);
  return data ?? [];
}
