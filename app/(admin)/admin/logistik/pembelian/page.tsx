'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Banknote,
  Building2,
  CheckCircle2,
  Edit3,
  Eye,
  FileText,
  MessageCircle,
  PackageCheck,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  Upload,
  Warehouse,
  XCircle,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchArisanPeriods,
  fetchInventoryStockSummary,
  fetchProducts,
  fetchPurchaseOrderItems,
  fetchPurchaseOrders,
  fetchSuppliers,
} from '@/lib/queries';
import { receivePurchaseOrderRpc } from '@/lib/rpc';
import { getSignedLogisticsProofUrl, uploadLogisticsProof } from '@/lib/storage';
import { rupiah, tanggalWIB, todayWibIso } from '@/lib/format';
import { normalizePhoneIndonesia } from '@/lib/wa';
import type {
  ArisanPeriod,
  Product,
  PurchaseOrder,
  PurchaseOrderItem,
  Supplier,
  VInventoryStockSummary,
} from '@/lib/types';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Input,
  Modal,
  Select,
  Spinner,
  Table,
  Tabs,
  Tbody,
  Td,
  Textarea,
  Th,
  Thead,
  Tr,
  useToast,
} from '@/components/ui';
import { MoneyInput } from '@/components/MoneyInput';
import { TenantBadge, useAdminTenant, useMenuPermission } from '@/components/AdminShell';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { useSupabaseRealtime } from '@/lib/useRealtime';

type MainTab = 'po' | 'mrp' | 'suppliers';

interface DraftPoLine {
  product_id: string;
  qty_ordered: number;
  unit_cost_estimated: number;
}

interface ReceiveLineInput {
  po_item_id: string;
  product_name: string;
  unit: string;
  qty_ordered: number;
  qty_received_before: number;
  qty_remaining: number;
  unit_cost_estimated: number;
  qty_receive: number;
  unit_cost_actual: number;
  expiry_date: string;
}

const PO_STATUS_MAP: Record<string, { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  ordered: { label: 'Dipesan', tone: 'info' },
  partial: { label: 'Diterima Sebagian', tone: 'warning' },
  received: { label: 'Selesai Diterima', tone: 'success' },
  cancelled: { label: 'Dibatalkan', tone: 'danger' },
};

const PAY_STATUS_MAP: Record<string, { label: string; tone: 'neutral' | 'warning' | 'success' }> = {
  unpaid: { label: 'Belum Bayar', tone: 'neutral' },
  partial: { label: 'DP / Sebagian', tone: 'warning' },
  paid: { label: 'Lunas', tone: 'success' },
};

/**
 * Modul Order & Pembelian Barang (/admin/logistik/pembelian)
 * Mencakup: Daftar Purchase Order (PO), Penerimaan Barang (GRN -> Stok Masuk & HPP),
 * Hitung Kebutuhan Belanja Otomatis (MRP dari Kontrak), dan Master Supplier.
 */
export default function AdminLogistikPembelianPage() {
  const toast = useToast();
  const { session, isSuperAdmin, selectedTenantId, tenants } = useAdminTenant();
  const { canCreate, canUpdate } = useMenuPermission('logistik_pembelian');
  const callerTenantId = session?.profile.tenant_id ?? '';

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<MainTab>('po');
  const [showGuide, setShowGuide] = React.useState(false);

  const [suppliers, setSuppliers] = React.useState<Supplier[]>([]);
  const [orders, setOrders] = React.useState<PurchaseOrder[]>([]);
  const [orderItems, setOrderItems] = React.useState<PurchaseOrderItem[]>([]);
  const [products, setProducts] = React.useState<Product[]>([]);
  const [periods, setPeriods] = React.useState<ArisanPeriod[]>([]);
  const [stockSummary, setStockSummary] = React.useState<VInventoryStockSummary[]>([]);

  // Filters
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('all');
  const [selectedMrpIds, setSelectedMrpIds] = React.useState<Set<string>>(new Set());

  // Modal: Create PO
  const [poModalOpen, setPoModalOpen] = React.useState(false);
  const [poTenantId, setPoTenantId] = React.useState('');
  const [poSupplierId, setPoSupplierId] = React.useState('');
  const [poPeriodId, setPoPeriodId] = React.useState('');
  const [poOrderDate, setPoOrderDate] = React.useState(todayWibIso());
  const [poExpectedDate, setPoExpectedDate] = React.useState('');
  const [poNotes, setPoNotes] = React.useState('');
  const [poLines, setPoLines] = React.useState<DraftPoLine[]>([]);
  const [poSaving, setPoSaving] = React.useState(false);

  // Modal: Receive Goods (GRN)
  const [grnModalOpen, setGrnModalOpen] = React.useState(false);
  const [grnOrder, setGrnOrder] = React.useState<PurchaseOrder | null>(null);
  const [grnLines, setGrnLines] = React.useState<ReceiveLineInput[]>([]);
  const [grnUpdateCost, setGrnUpdateCost] = React.useState(true);
  const [grnProofFile, setGrnProofFile] = React.useState<File | null>(null);
  const [grnNotes, setGrnNotes] = React.useState('');
  const [grnSaving, setGrnSaving] = React.useState(false);

  // Modal: Payment to Supplier
  const [payModalOpen, setPayModalOpen] = React.useState(false);
  const [payOrder, setPayOrder] = React.useState<PurchaseOrder | null>(null);
  const [payAmount, setPayAmount] = React.useState(0);
  const [paySaving, setPaySaving] = React.useState(false);

  // Modal: Create / Edit Supplier
  const [supModalOpen, setSupModalOpen] = React.useState(false);
  const [editingSup, setEditingSup] = React.useState<Supplier | null>(null);
  const [supTenantId, setSupTenantId] = React.useState('');
  const [supCode, setSupCode] = React.useState('');
  const [supName, setSupName] = React.useState('');
  const [supContact, setSupContact] = React.useState('');
  const [supPhone, setSupPhone] = React.useState('');
  const [supAddress, setSupAddress] = React.useState('');
  const [supBank, setSupBank] = React.useState('');
  const [supAccNo, setSupAccNo] = React.useState('');
  const [supAccName, setSupAccName] = React.useState('');
  const [supTerms, setSupTerms] = React.useState('Tunai');
  const [supNotes, setSupNotes] = React.useState('');
  const [supSaving, setSupSaving] = React.useState(false);

  // Cancel PO confirm & Proof Viewer
  const [cancelTarget, setCancelTarget] = React.useState<PurchaseOrder | null>(null);
  const [cancelling, setCancelling] = React.useState(false);
  const [proofUrl, setProofUrl] = React.useState<string | null>(null);
  const [proofTitle, setProofTitle] = React.useState('');

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [supList, poList, poiList, prodList, perList, stkList] = await Promise.all([
        fetchSuppliers(supabase),
        fetchPurchaseOrders(supabase),
        fetchPurchaseOrderItems(supabase),
        fetchProducts(supabase),
        fetchArisanPeriods(supabase),
        fetchInventoryStockSummary(supabase),
      ]);
      setSuppliers(supList);
      setOrders(poList);
      setOrderItems(poiList);
      setProducts(prodList);
      setPeriods(perList);
      setStockSummary(stkList);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat modul pembelian.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load(false);
  }, [load]);

  useSupabaseRealtime(
    ['suppliers', 'purchase_orders', 'purchase_order_items', 'inventory_movements', 'products', 'subscriptions'],
    () => {
      void load(true);
    }
  );

  // Maps & tenant scoping
  const supplierMap = React.useMemo(() => {
    const m = new Map<string, Supplier>();
    for (const s of suppliers) m.set(s.id, s);
    return m;
  }, [suppliers]);

  const productMap = React.useMemo(() => {
    const m = new Map<string, Product>();
    for (const p of products) m.set(p.id, p);
    return m;
  }, [products]);

  const itemsByPo = React.useMemo(() => {
    const m = new Map<string, PurchaseOrderItem[]>();
    for (const it of orderItems) {
      const arr = m.get(it.purchase_order_id) ?? [];
      arr.push(it);
      m.set(it.purchase_order_id, arr);
    }
    return m;
  }, [orderItems]);

  const scopedOrders = React.useMemo(
    () => (selectedTenantId ? orders.filter((o) => o.tenant_id === selectedTenantId) : orders),
    [orders, selectedTenantId]
  );
  const scopedSuppliers = React.useMemo(
    () => (selectedTenantId ? suppliers.filter((s) => s.tenant_id === selectedTenantId) : suppliers),
    [suppliers, selectedTenantId]
  );
  const scopedStock = React.useMemo(
    () => (selectedTenantId ? stockSummary.filter((s) => s.tenant_id === selectedTenantId) : stockSummary),
    [stockSummary, selectedTenantId]
  );

  const mrpShortages = React.useMemo(
    () => scopedStock.filter((s) => (s.qty_shortage ?? 0) > 0),
    [scopedStock]
  );

  const filteredOrders = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedOrders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (q) {
        const supName = supplierMap.get(o.supplier_id)?.name ?? '';
        const hay = `${o.po_number} ${supName} ${o.notes ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedOrders, statusFilter, search, supplierMap]);

  // KPIs
  const openPoCount = scopedOrders.filter((o) => o.status === 'ordered' || o.status === 'partial').length;
  const totalPoValue = scopedOrders
    .filter((o) => o.status !== 'cancelled')
    .reduce((s, o) => s + o.total_amount, 0);
  const totalPayable = scopedOrders
    .filter((o) => o.status !== 'cancelled')
    .reduce((s, o) => s + Math.max(0, (o.received_amount > 0 ? o.received_amount : o.total_amount) - o.paid_amount), 0);
  const totalShortageCost = mrpShortages.reduce(
    (s, r) => s + (r.qty_shortage ?? 0) * (r.current_cost_price ?? 0),
    0
  );

  // === HANDLERS: CREATE PO ===
  const openCreatePoModal = (prefillItems?: VInventoryStockSummary[]) => {
    const targetTid =
      prefillItems?.[0]?.tenant_id ||
      (isSuperAdmin ? selectedTenantId || tenants[0]?.id || '' : callerTenantId);
    const tenantSups = suppliers.filter((s) => s.tenant_id === targetTid && s.is_active);
    const tenantProds = products.filter((p) => p.tenant_id === targetTid && p.is_active);

    setPoTenantId(targetTid);
    setPoSupplierId(tenantSups[0]?.id ?? '');
    setPoPeriodId('');
    setPoOrderDate(todayWibIso());
    setPoExpectedDate('');
    setPoNotes(prefillItems && prefillItems.length > 0 ? 'PO otomatis dari kebutuhan kekurangan kontrak (MRP)' : '');

    if (prefillItems && prefillItems.length > 0) {
      setPoLines(
        prefillItems
          .filter((x) => x.product_id && (x.qty_shortage ?? 0) > 0)
          .map((x) => ({
            product_id: x.product_id!,
            qty_ordered: x.qty_shortage ?? 1,
            unit_cost_estimated: x.current_cost_price ?? 0,
          }))
      );
    } else if (tenantProds[0]) {
      setPoLines([
        {
          product_id: tenantProds[0].id,
          qty_ordered: 10,
          unit_cost_estimated: tenantProds[0].current_cost_price,
        },
      ]);
    } else {
      setPoLines([]);
    }
    setPoModalOpen(true);
  };

  const poGrandTotal = poLines.reduce(
    (sum, l) => sum + Math.max(0, l.qty_ordered) * Math.max(0, l.unit_cost_estimated),
    0
  );

  const handleSavePo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!poTenantId) {
      toast.error('Tenant wajib dipilih');
      return;
    }
    if (!poSupplierId) {
      toast.error('Supplier wajib dipilih', 'Tambahkan supplier terlebih dahulu di tab Master Supplier.');
      return;
    }
    const validLines = poLines.filter((l) => l.product_id && l.qty_ordered > 0);
    if (validLines.length === 0) {
      toast.error('Minimal 1 barang wajib diisi pada PO');
      return;
    }

    setPoSaving(true);
    try {
      const supabase = createClient();
      const total = validLines.reduce((s, l) => s + l.qty_ordered * l.unit_cost_estimated, 0);

      const { data: createdPo, error: poErr } = await supabase
        .from('purchase_orders')
        .insert({
          tenant_id: poTenantId,
          supplier_id: poSupplierId,
          period_id: poPeriodId || null,
          order_date: poOrderDate,
          expected_delivery_date: poExpectedDate || null,
          status: 'ordered',
          payment_status: 'unpaid',
          total_amount: total,
          notes: poNotes.trim() || null,
        })
        .select('id, po_number')
        .single();
      if (poErr || !createdPo) throw new Error(poErr?.message ?? 'Gagal membuat header PO.');

      const { error: itemsErr } = await supabase.from('purchase_order_items').insert(
        validLines.map((l) => ({
          tenant_id: poTenantId,
          purchase_order_id: createdPo.id,
          product_id: l.product_id,
          qty_ordered: Math.trunc(l.qty_ordered),
          unit_cost_estimated: Math.trunc(l.unit_cost_estimated),
        }))
      );
      if (itemsErr) throw new Error(itemsErr.message);

      toast.success(
        `Purchase Order ${createdPo.po_number} dibuat`,
        `Total estimasi ${rupiah(total)} (${validLines.length} jenis barang).`
      );
      setPoModalOpen(false);
      setSelectedMrpIds(new Set());
      setTab('po');
      await load(true);
    } catch (err) {
      toast.error('Gagal menyimpan PO', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setPoSaving(false);
    }
  };

  // === HANDLERS: RECEIVE GOODS (GRN) ===
  const openGrnModal = (po: PurchaseOrder) => {
    const lines = itemsByPo.get(po.id) ?? [];
    setGrnOrder(po);
    setGrnLines(
      lines.map((it) => {
        const prod = productMap.get(it.product_id);
        const rem = Math.max(0, it.qty_ordered - it.qty_received);
        return {
          po_item_id: it.id,
          product_name: prod ? `${prod.name} (${prod.sku})` : it.product_id.slice(0, 8),
          unit: prod?.unit ?? 'pcs',
          qty_ordered: it.qty_ordered,
          qty_received_before: it.qty_received,
          qty_remaining: rem,
          unit_cost_estimated: it.unit_cost_estimated,
          qty_receive: rem,
          unit_cost_actual: it.unit_cost_actual ?? it.unit_cost_estimated,
          expiry_date: it.expiry_date ?? '',
        };
      })
    );
    setGrnUpdateCost(true);
    setGrnProofFile(null);
    setGrnNotes('');
    setGrnModalOpen(true);
  };

  const handleConfirmGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grnOrder) return;
    const toReceive = grnLines.filter((l) => l.qty_receive > 0);
    if (toReceive.length === 0) {
      toast.error('Isi minimal 1 barang dengan jumlah diterima > 0');
      return;
    }

    setGrnSaving(true);
    try {
      const supabase = createClient();
      let proofPath: string | undefined;
      if (grnProofFile) {
        proofPath = await uploadLogisticsProof(
          supabase,
          grnOrder.tenant_id,
          'po',
          grnProofFile,
          grnOrder.po_number
        );
      }

      const res = await receivePurchaseOrderRpc(supabase, {
        p_purchase_order_id: grnOrder.id,
        p_items: toReceive.map((l) => ({
          po_item_id: l.po_item_id,
          qty_receive: Math.trunc(l.qty_receive),
          unit_cost_actual: Math.trunc(l.unit_cost_actual),
          expiry_date: l.expiry_date || null,
        })),
        p_update_product_cost: grnUpdateCost,
        p_invoice_proof_path: proofPath,
        p_notes: grnNotes,
      });

      toast.success(
        `Penerimaan ${res.po_number} berhasil!`,
        `${res.received_qty} unit masuk ke Persediaan Gudang (${res.status === 'received' ? 'PO Selesai' : `sisa ${res.remaining_qty} unit`}).`
      );
      setGrnModalOpen(false);
      await load(true);
    } catch (err) {
      toast.error('Gagal memproses penerimaan barang', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setGrnSaving(false);
    }
  };

  // === HANDLERS: SUPPLIER PAYMENT ===
  const openPayModal = (po: PurchaseOrder) => {
    const targetAmt = po.received_amount > 0 ? po.received_amount : po.total_amount;
    setPayOrder(po);
    setPayAmount(Math.max(0, targetAmt - po.paid_amount));
    setPayModalOpen(true);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payOrder || payAmount <= 0) return;
    setPaySaving(true);
    try {
      const supabase = createClient();
      const nextPaid = payOrder.paid_amount + Math.trunc(payAmount);
      const targetAmt = payOrder.received_amount > 0 ? payOrder.received_amount : payOrder.total_amount;
      const nextStatus = nextPaid >= targetAmt ? 'paid' : 'partial';

      const { error: updErr } = await supabase
        .from('purchase_orders')
        .update({
          paid_amount: nextPaid,
          payment_status: nextStatus,
        })
        .eq('id', payOrder.id);
      if (updErr) throw new Error(updErr.message);

      toast.success(
        `Pembayaran ${payOrder.po_number} dicatat`,
        `Total dibayar: ${rupiah(nextPaid)} (${PAY_STATUS_MAP[nextStatus].label}).`
      );
      setPayModalOpen(false);
      await load(true);
    } catch (err) {
      toast.error('Gagal mencatat pembayaran', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setPaySaving(false);
    }
  };

  // === HANDLERS: CANCEL PO ===
  const handleCancelPo = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      const supabase = createClient();
      const { error: updErr } = await supabase
        .from('purchase_orders')
        .update({ status: 'cancelled' })
        .eq('id', cancelTarget.id);
      if (updErr) throw new Error(updErr.message);
      toast.info(`PO ${cancelTarget.po_number} dibatalkan`);
      setCancelTarget(null);
      await load(true);
    } catch (err) {
      toast.error('Gagal membatalkan PO', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setCancelling(false);
    }
  };

  // === HANDLERS: SUPPLIER CRUD ===
  const openCreateSupplier = () => {
    setEditingSup(null);
    setSupTenantId(isSuperAdmin ? selectedTenantId || tenants[0]?.id || '' : callerTenantId);
    setSupCode('');
    setSupName('');
    setSupContact('');
    setSupPhone('');
    setSupAddress('');
    setSupBank('');
    setSupAccNo('');
    setSupAccName('');
    setSupTerms('Tunai');
    setSupNotes('');
    setSupModalOpen(true);
  };

  const openEditSupplier = (s: Supplier) => {
    setEditingSup(s);
    setSupTenantId(s.tenant_id);
    setSupCode(s.supplier_code);
    setSupName(s.name);
    setSupContact(s.contact_name ?? '');
    setSupPhone(s.phone ?? '');
    setSupAddress(s.address ?? '');
    setSupBank(s.bank_name ?? '');
    setSupAccNo(s.bank_account_no ?? '');
    setSupAccName(s.bank_account_name ?? '');
    setSupTerms(s.payment_terms);
    setSupNotes(s.notes ?? '');
    setSupModalOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supTenantId || !supName.trim()) return;
    setSupSaving(true);
    try {
      const supabase = createClient();
      const payload = {
        name: supName.trim(),
        contact_name: supContact.trim() || null,
        phone: supPhone.trim() || null,
        address: supAddress.trim() || null,
        bank_name: supBank.trim() || null,
        bank_account_no: supAccNo.trim() || null,
        bank_account_name: supAccName.trim() || null,
        payment_terms: supTerms.trim() || 'Tunai',
        notes: supNotes.trim() || null,
      };
      if (editingSup) {
        const { error: updErr } = await supabase
          .from('suppliers')
          .update(payload)
          .eq('id', editingSup.id);
        if (updErr) throw new Error(updErr.message);
        toast.success('Supplier diperbarui', supName.trim());
      } else {
        const { error: insErr } = await supabase.from('suppliers').insert({
          tenant_id: supTenantId,
          supplier_code: supCode.trim().toUpperCase(),
          ...payload,
        });
        if (insErr) throw new Error(insErr.message);
        toast.success('Supplier baru ditambahkan', supName.trim());
      }
      setSupModalOpen(false);
      await load(true);
    } catch (err) {
      toast.error('Gagal menyimpan supplier', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSupSaving(false);
    }
  };

  const viewInvoiceProof = async (po: PurchaseOrder) => {
    if (!po.invoice_proof_path) return;
    try {
      const supabase = createClient();
      const url = await getSignedLogisticsProofUrl(supabase, po.invoice_proof_path, 120);
      setProofTitle(`Nota / Faktur Supplier — ${po.po_number}`);
      setProofUrl(url);
    } catch (err) {
      toast.error('Gagal membuka nota supplier', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    }
  };

  const buildSupplierWaLink = (po: PurchaseOrder) => {
    const sup = supplierMap.get(po.supplier_id);
    if (!sup?.phone) return '#';
    const lines = itemsByPo.get(po.id) ?? [];
    const itemText = lines
      .map((l, idx) => {
        const p = productMap.get(l.product_id);
        return `${idx + 1}. ${p?.name ?? 'Barang'} — ${l.qty_ordered} ${p?.unit ?? 'pcs'} @ ${rupiah(l.unit_cost_estimated)}`;
      })
      .join('\n');
    const msg = `Halo ${sup.contact_name || sup.name},\nKami mengajukan Purchase Order *${po.po_number}* (${tanggalWIB(po.order_date)}):\n\n${itemText}\n\nTotal Estimasi: *${rupiah(po.total_amount)}*.\nMohon konfirmasi ketersediaan & jadwal kirim. Terima kasih.`;
    return `https://wa.me/${normalizePhoneIndonesia(sup.phone)}?text=${encodeURIComponent(msg)}`;
  };

  if (loading) return <Spinner label="Memuat modul order & pembelian barang..." />;

  const poTenantSuppliers = suppliers.filter((s) => s.tenant_id === poTenantId && s.is_active);
  const poTenantProducts = products.filter((p) => p.tenant_id === poTenantId && p.is_active);
  const poTenantPeriods = periods.filter((p) => p.tenant_id === poTenantId);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 mb-1">
            <span>Pengadaan &amp; Logistik</span>
            <span>/</span>
            <span>Order &amp; Pembelian Barang</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Order &amp; Pembelian Barang (PO &amp; GRN)
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Kelola supplier, hitung kekurangan belanja kontrak (MRP), terbitkan Purchase Order, dan
            terima barang masuk langsung ke Persediaan Gudang.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <UsageGuideToggleButton open={showGuide} onToggle={() => setShowGuide((v) => !v)} />
          <Link href="/admin/logistik/persediaan">
            <Button variant="outline" size="md">
              <Warehouse className="h-4 w-4 text-blue-600" />
              Persediaan &amp; Stok
            </Button>
          </Link>
          {canCreate && (
            <>
              <Button variant="outline" size="md" onClick={openCreateSupplier}>
                <Building2 className="h-4 w-4 text-slate-600" />
                + Supplier
              </Button>
              <Button size="md" onClick={() => openCreatePoModal()}>
                <Plus className="h-4 w-4" />
                Buat PO Baru
              </Button>
            </>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load(false)} />}

      <UsageGuideBanner
        open={showGuide}
        onToggle={() => setShowGuide((v) => !v)}
        title="Petunjuk Pemakaian — Order & Pembelian Barang (Supplier, MRP, PO & GRN)"
        summary="Alur pengadaan sembako terintegrasi: dari deteksi kekurangan kontrak hingga penerimaan barang ke stok gudang"
        steps={[
          <>
            <strong>Langkah 1 — Siapkan Master Supplier:</strong> Buka tab <em>Master Supplier</em> atau klik{' '}
            <strong>+ Supplier</strong> untuk menyimpan distributor/grosir beserta kontak WhatsApp, nomor rekening, dan
            termin bayar (Tunai/DP/Tempo).
          </>,
          <>
            <strong>Langkah 2 — Cek Kebutuhan Belanja Otomatis (Tab MRP):</strong> Sistem menghitung otomatis{' '}
            <code>Kebutuhan Kontrak − Stok Gudang − Sedang Dipesan PO = Kekurangan</code>. Centang barang yang kurang
            lalu klik <strong>Buat PO dari Kekurangan</strong> untuk menerbitkan PO secara otomatis tanpa hitung manual.
          </>,
          <>
            <strong>Langkah 3 — Penerimaan Barang (GRN):</strong> Saat barang tiba dari supplier, klik ikon{' '}
            <strong>Terima Barang</strong> (<PackageCheck className="inline h-3.5 w-3.5 text-emerald-600" />) pada baris
            PO. Isi jumlah diterima (boleh bertahap/parsial), <strong>harga beli aktual</strong>, tanggal kedaluwarsa,
            dan unggah foto nota supplier. Stok gudang otomatis bertambah dan opsi <em>Perbarui HPP Master Barang</em>{' '}
            otomatis mencatat riwayat harga baru.
          </>,
          <>
            <strong>Langkah 4 — Catat Pembayaran &amp; Kirim WA:</strong> Gunakan tombol ikon{' '}
            <strong>Catat Bayar</strong> untuk melunasi/DP tagihan supplier dan tombol <strong>WA</strong> untuk
            mengirim daftar pesanan PO langsung ke WhatsApp supplier.
          </>,
        ]}
        noteLabel="Catatan Audit"
        note={
          <>
            Seluruh transaksi penerimaan barang (GRN) menulis mutasi permanen (<em>immutable</em>) ke{' '}
            <strong>Kartu Stok</strong> dan foto nota supplier disimpan aman di bucket privat Supabase Storage (diakses
            via Signed URL).
          </>
        }
      />

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500">PO Aktif Berjalan</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <ShoppingCart className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {openPoCount} <span className="text-xs font-medium text-slate-400">/ {scopedOrders.length} PO</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Menunggu pengiriman / parsial</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500">Total Nilai Pembelian</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <FileText className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold font-mono text-slate-900">{rupiah(totalPoValue)}</p>
          <p className="mt-1 text-[11px] text-slate-500">{scopedSuppliers.length} supplier terdaftar</p>
        </div>

        <div className="rounded-2xl border border-amber-200/80 bg-amber-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-amber-800">Sisa Hutang ke Supplier</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Banknote className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold font-mono text-amber-950">{rupiah(totalPayable)}</p>
          <p className="mt-1 text-[11px] text-amber-900/80">Tagihan PO belum dibayar penuh</p>
        </div>

        <div className="rounded-2xl border border-rose-200/80 bg-rose-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-rose-800">Kekurangan Belanja (MRP)</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-rose-950">{mrpShortages.length} Barang</p>
          <p className="mt-1 text-[11px] text-rose-800/80">
            Est. modal butuh {rupiah(totalShortageCost)}
          </p>
        </div>
      </div>

      {/* Main Tabs */}
      <Tabs
        value={tab}
        onChange={(v) => setTab(v as MainTab)}
        tabs={[
          { value: 'po', label: 'Daftar Purchase Order (PO)', count: scopedOrders.length },
          { value: 'mrp', label: 'Kebutuhan Belanja (MRP)', count: mrpShortages.length },
          { value: 'suppliers', label: 'Master Supplier', count: scopedSuppliers.length },
        ]}
      />

      {/* TAB 1: DAFTAR PURCHASE ORDER */}
      {tab === 'po' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: 'Semua' },
                { id: 'ordered', label: 'Dipesan' },
                { id: 'partial', label: 'Parsial' },
                { id: 'received', label: 'Selesai' },
                { id: 'cancelled', label: 'Batal' },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    statusFilter === st.id
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari no. PO atau supplier..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
            {filteredOrders.length === 0 ? (
              <EmptyState
                icon={<ShoppingCart className="h-6 w-6 text-slate-400" />}
                title="Belum ada Purchase Order"
                description="Buat PO baru manual atau klik tab Kebutuhan Belanja (MRP) untuk membuat PO otomatis dari kekurangan kontrak."
                action={
                  canCreate ? (
                    <Button size="sm" onClick={() => openCreatePoModal()}>
                      <Plus className="h-4 w-4" />
                      Buat PO Baru
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <Table>
                <Thead>
                  <Tr>
                    <Th className="px-2">No. PO &amp; Tanggal</Th>
                    <Th className="px-2">Supplier</Th>
                    <Th className="px-2">Rincian Item</Th>
                    <Th className="px-2 text-right">Nilai PO / Realisasi</Th>
                    <Th className="px-2">Pembayaran</Th>
                    <Th className="px-2">Status PO</Th>
                    <Th className="px-2 text-right">Aksi</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {filteredOrders.map((po) => {
                    const sup = supplierMap.get(po.supplier_id);
                    const lines = itemsByPo.get(po.id) ?? [];
                    const qtyOrd = lines.reduce((s, l) => s + l.qty_ordered, 0);
                    const qtyRec = lines.reduce((s, l) => s + l.qty_received, 0);
                    const poSt = PO_STATUS_MAP[po.status] ?? { label: po.status, tone: 'neutral' as const };
                    const paySt = PAY_STATUS_MAP[po.payment_status] ?? { label: po.payment_status, tone: 'neutral' as const };
                    const canReceive = (po.status === 'draft' || po.status === 'ordered' || po.status === 'partial') && canUpdate;
                    const canCancel = (po.status === 'draft' || po.status === 'ordered') && qtyRec === 0 && canUpdate;

                    return (
                      <Tr key={po.id}>
                        <Td className="px-2 align-top">
                          <p className="font-mono text-xs font-bold text-slate-900">{po.po_number}</p>
                          <p className="text-[11px] text-slate-500">{tanggalWIB(po.order_date)}</p>
                          {isSuperAdmin && (
                            <div className="mt-1">
                              <TenantBadge tenantId={po.tenant_id} />
                            </div>
                          )}
                        </Td>
                        <Td className="px-2 align-top">
                          <p className="text-xs font-bold text-slate-900">{sup?.name ?? '-'}</p>
                          <p className="text-[11px] text-slate-500">{sup?.payment_terms ?? 'Tunai'}</p>
                        </Td>
                        <Td className="px-2 align-top">
                          <p className="text-xs font-semibold text-slate-800">
                            {lines.length} jenis ({qtyRec}/{qtyOrd} unit)
                          </p>
                          <p className="text-[10.5px] text-slate-500 line-clamp-1 max-w-[200px]">
                            {lines.map((l) => productMap.get(l.product_id)?.name ?? 'Item').join(', ')}
                          </p>
                        </Td>
                        <Td className="px-2 align-top text-right font-mono">
                          <p className="text-xs font-bold text-slate-900">{rupiah(po.total_amount)}</p>
                          {po.received_amount > 0 && (
                            <p className="text-[10.5px] text-emerald-700">
                              Aktual: {rupiah(po.received_amount)}
                            </p>
                          )}
                        </Td>
                        <Td className="px-2 align-top">
                          <Badge tone={paySt.tone}>{paySt.label}</Badge>
                          <p className="mt-0.5 font-mono text-[10.5px] text-slate-500">
                            Bayar: {rupiah(po.paid_amount)}
                          </p>
                        </Td>
                        <Td className="px-2 align-top">
                          <Badge tone={poSt.tone}>{poSt.label}</Badge>
                        </Td>
                        <Td className="px-2 align-top text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {canReceive && (
                              <button
                                type="button"
                                onClick={() => openGrnModal(po)}
                                title="Terima Barang Masuk Gudang (GRN)"
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                              >
                                <PackageCheck className="h-3.5 w-3.5" />
                                <span>Terima</span>
                              </button>
                            )}
                            {po.status !== 'cancelled' && po.payment_status !== 'paid' && canUpdate && (
                              <button
                                type="button"
                                onClick={() => openPayModal(po)}
                                title="Catat Pembayaran ke Supplier"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 cursor-pointer"
                              >
                                <Banknote className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {po.invoice_proof_path && (
                              <button
                                type="button"
                                onClick={() => void viewInvoiceProof(po)}
                                title="Lihat Nota / Faktur Supplier"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {sup?.phone && po.status !== 'cancelled' && (
                              <a
                                href={buildSupplierWaLink(po)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Kirim Rincian PO ke WhatsApp Supplier"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-200 bg-white text-emerald-600 hover:bg-emerald-50"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                              </a>
                            )}
                            {canCancel && (
                              <button
                                type="button"
                                onClick={() => setCancelTarget(po)}
                                title="Batalkan PO"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </Td>
                      </Tr>
                    );
                  })}
                </Tbody>
              </Table>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: KEBUTUHAN BELANJA OTOMATIS (MRP) */}
      {tab === 'mrp' && (
        <div className="space-y-4">
          {selectedMrpIds.size > 0 && canCreate && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/80 px-4 py-3">
              <p className="text-xs font-semibold text-blue-900">
                <strong>{selectedMrpIds.size} barang kurang</strong> dipilih untuk dibuatkan Purchase
                Order otomatis.
              </p>
              <Button
                size="sm"
                onClick={() =>
                  openCreatePoModal(
                    mrpShortages.filter((x) => x.product_id && selectedMrpIds.has(x.product_id))
                  )
                }
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                Buat PO dari Pilihan ({selectedMrpIds.size})
              </Button>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
            {mrpShortages.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="h-6 w-6 text-emerald-500" />}
                title="Semua kebutuhan kontrak tercukupi!"
                description="Stok gudang ditambah pesanan PO berjalan sudah mencukupi seluruh kebutuhan kontrak aktif/lunas yang belum dikirim."
              />
            ) : (
              <Table>
                <Thead>
                  <Tr>
                    <Th className="px-2 w-8">
                      <input
                        type="checkbox"
                        checked={mrpShortages.length > 0 && selectedMrpIds.size === mrpShortages.length}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedMrpIds(
                              new Set(mrpShortages.map((x) => x.product_id!).filter(Boolean))
                            );
                          } else {
                            setSelectedMrpIds(new Set());
                          }
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                    </Th>
                    <Th className="px-2">SKU &amp; Nama Barang</Th>
                    <Th className="px-2 text-right">Kebutuhan Kontrak</Th>
                    <Th className="px-2 text-right">Stok Gudang</Th>
                    <Th className="px-2 text-right">Sedang Dipesan</Th>
                    <Th className="px-2 text-right">Harus Dibeli</Th>
                    <Th className="px-2 text-right">Est. Modal</Th>
                    <Th className="px-2 text-right">Aksi</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {mrpShortages.map((row) => {
                    const pid = row.product_id ?? '';
                    const estCost = (row.qty_shortage ?? 0) * (row.current_cost_price ?? 0);
                    return (
                      <Tr key={pid}>
                        <Td className="px-2">
                          <input
                            type="checkbox"
                            checked={selectedMrpIds.has(pid)}
                            onChange={() => {
                              setSelectedMrpIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(pid)) next.delete(pid);
                                else next.add(pid);
                                return next;
                              });
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600"
                          />
                        </Td>
                        <Td className="px-2">
                          <p className="text-xs font-bold text-slate-900">{row.name}</p>
                          <p className="font-mono text-[10.5px] text-slate-500">
                            {row.sku} • {row.pending_contract_count} kontrak
                          </p>
                          {isSuperAdmin && <TenantBadge tenantId={row.tenant_id} />}
                        </Td>
                        <Td className="px-2 text-right font-mono text-xs font-semibold text-slate-800">
                          {row.qty_needed_contracts} {row.unit}
                        </Td>
                        <Td className="px-2 text-right font-mono text-xs text-slate-700">
                          {row.stock_on_hand} {row.unit}
                        </Td>
                        <Td className="px-2 text-right font-mono text-xs text-blue-700">
                          {row.qty_on_order} {row.unit}
                        </Td>
                        <Td className="px-2 text-right font-mono text-xs font-bold text-rose-600">
                          {row.qty_shortage} {row.unit}
                        </Td>
                        <Td className="px-2 text-right font-mono text-xs font-semibold text-slate-900">
                          {rupiah(estCost)}
                        </Td>
                        <Td className="px-2 text-right">
                          {canCreate && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openCreatePoModal([row])}
                            >
                              <ShoppingCart className="h-3.5 w-3.5 text-blue-600" />
                              Buat PO
                            </Button>
                          )}
                        </Td>
                      </Tr>
                    );
                  })}
                </Tbody>
              </Table>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MASTER SUPPLIER */}
      {tab === 'suppliers' && (
        <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
          {scopedSuppliers.length === 0 ? (
            <EmptyState
              icon={<Building2 className="h-6 w-6 text-slate-400" />}
              title="Belum ada data Supplier"
              description="Tambahkan toko grosir atau distributor sembako untuk mulai menerbitkan Purchase Order."
              action={
                canCreate ? (
                  <Button size="sm" onClick={openCreateSupplier}>
                    <Plus className="h-4 w-4" />
                    Tambah Supplier
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <Table>
              <Thead>
                <Tr>
                  <Th className="px-2.5">Kode</Th>
                  <Th className="px-2.5">Nama Supplier &amp; Alamat</Th>
                  <Th className="px-2.5">PIC &amp; WhatsApp</Th>
                  <Th className="px-2.5">Rekening Bank</Th>
                  <Th className="px-2.5">Termin</Th>
                  <Th className="px-2.5">Status</Th>
                  <Th className="px-2.5 text-right">Aksi</Th>
                </Tr>
              </Thead>
              <Tbody>
                {scopedSuppliers.map((s) => (
                  <Tr key={s.id}>
                    <Td className="px-2.5 font-mono text-xs font-bold text-slate-900">
                      {s.supplier_code}
                      {isSuperAdmin && (
                        <div className="mt-1">
                          <TenantBadge tenantId={s.tenant_id} />
                        </div>
                      )}
                    </Td>
                    <Td className="px-2.5">
                      <p className="text-xs font-bold text-slate-900">{s.name}</p>
                      {s.address && <p className="text-[11px] text-slate-500">{s.address}</p>}
                    </Td>
                    <Td className="px-2.5 text-xs">
                      <p className="font-semibold text-slate-800">{s.contact_name || '-'}</p>
                      <p className="font-mono text-[11px] text-slate-500">{s.phone || '-'}</p>
                    </Td>
                    <Td className="px-2.5 text-xs text-slate-700">
                      {s.bank_name ? (
                        <>
                          <p className="font-semibold">
                            {s.bank_name} — {s.bank_account_no}
                          </p>
                          <p className="text-[11px] text-slate-500">{s.bank_account_name}</p>
                        </>
                      ) : (
                        '-'
                      )}
                    </Td>
                    <Td className="px-2.5">
                      <Badge tone="info">{s.payment_terms}</Badge>
                    </Td>
                    <Td className="px-2.5">
                      <Badge tone={s.is_active ? 'success' : 'neutral'}>
                        {s.is_active ? 'Aktif' : 'Nonaktif'}
                      </Badge>
                    </Td>
                    <Td className="px-2.5 text-right">
                      {canUpdate && (
                        <button
                          type="button"
                          onClick={() => openEditSupplier(s)}
                          title="Ubah Supplier"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          )}
        </div>
      )}

      {/* MODAL 1: BUAT PURCHASE ORDER BARU */}
      <Modal
        open={poModalOpen}
        onClose={() => !poSaving && setPoModalOpen(false)}
        maxWidth="2xl"
        headerTone="primary"
        title="Buat Purchase Order (PO) Baru"
        subtitle="Susun pesanan pembelian barang ke supplier; nomor PO dibuat otomatis."
        footer={
          <>
            <Button variant="outline" onClick={() => setPoModalOpen(false)} disabled={poSaving}>
              Batal
            </Button>
            <Button type="submit" form="form-create-po" loading={poSaving}>
              <ShoppingCart className="h-4 w-4" />
              Terbitkan PO ({rupiah(poGrandTotal)})
            </Button>
          </>
        }
      >
        <form id="form-create-po" onSubmit={handleSavePo} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {isSuperAdmin && (
              <Select
                label="Tenant"
                tone="tinted"
                required
                value={poTenantId}
                onChange={(e) => {
                  const nextTid = e.target.value;
                  setPoTenantId(nextTid);
                  const sups = suppliers.filter((s) => s.tenant_id === nextTid && s.is_active);
                  setPoSupplierId(sups[0]?.id ?? '');
                  setPoLines([]);
                }}
                options={tenants.map((t) => ({ value: t.id, label: t.name }))}
              />
            )}
            <Select
              label="Supplier / Distributor"
              tone="tinted"
              required
              placeholder="-- Pilih Supplier --"
              value={poSupplierId}
              onChange={(e) => setPoSupplierId(e.target.value)}
              options={poTenantSuppliers.map((s) => ({
                value: s.id,
                label: `${s.name} (${s.payment_terms})`,
              }))}
            />
            <Select
              label="Periode Arisan (Opsional)"
              tone="tinted"
              placeholder="-- Umum / Semua Periode --"
              value={poPeriodId}
              onChange={(e) => setPoPeriodId(e.target.value)}
              options={poTenantPeriods.map((p) => ({ value: p.id, label: p.name }))}
            />
            <Input
              label="Tanggal Order"
              tone="tinted"
              type="date"
              required
              value={poOrderDate}
              onChange={(e) => setPoOrderDate(e.target.value)}
            />
            <Input
              label="Target Tiba di Gudang"
              tone="tinted"
              type="date"
              value={poExpectedDate}
              onChange={(e) => setPoExpectedDate(e.target.value)}
            />
          </div>

          {/* Item Lines Builder */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800">Rincian Barang Dipesan</label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const firstProd = poTenantProducts[0];
                  setPoLines((prev) => [
                    ...prev,
                    {
                      product_id: firstProd?.id ?? '',
                      qty_ordered: 10,
                      unit_cost_estimated: firstProd?.current_cost_price ?? 0,
                    },
                  ]);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Baris Barang
              </Button>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              {poLines.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-3">
                  Klik &quot;Tambah Baris Barang&quot; untuk menambahkan item pembelian.
                </p>
              ) : (
                poLines.map((line, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end rounded-xl border border-slate-200/80 bg-white p-2.5"
                  >
                    <div className="sm:col-span-5">
                      <Select
                        label={idx === 0 ? 'Barang' : undefined}
                        tone="tinted"
                        value={line.product_id}
                        onChange={(e) => {
                          const pid = e.target.value;
                          const prod = productMap.get(pid);
                          setPoLines((prev) =>
                            prev.map((l, i) =>
                              i === idx
                                ? {
                                    ...l,
                                    product_id: pid,
                                    unit_cost_estimated: prod?.current_cost_price ?? l.unit_cost_estimated,
                                  }
                                : l
                            )
                          );
                        }}
                        options={poTenantProducts.map((p) => ({
                          value: p.id,
                          label: `${p.name} (${p.sku} • ${p.unit})`,
                        }))}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Input
                        label={idx === 0 ? 'Qty' : undefined}
                        tone="tinted"
                        type="number"
                        min={1}
                        value={String(line.qty_ordered)}
                        onChange={(e) => {
                          const v = Math.max(1, Number.parseInt(e.target.value || '1', 10));
                          setPoLines((prev) =>
                            prev.map((l, i) => (i === idx ? { ...l, qty_ordered: v } : l))
                          );
                        }}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <MoneyInput
                        label={idx === 0 ? 'Est. Harga Satuan' : undefined}
                        tone="tinted"
                        value={line.unit_cost_estimated}
                        onChange={(val) =>
                          setPoLines((prev) =>
                            prev.map((l, i) => (i === idx ? { ...l, unit_cost_estimated: val } : l))
                          )
                        }
                      />
                    </div>
                    <div className="sm:col-span-2 flex items-center justify-between gap-1 pb-1">
                      <span className="font-mono text-xs font-bold text-slate-800 truncate">
                        {rupiah(line.qty_ordered * line.unit_cost_estimated)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPoLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Hapus baris"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}

              <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 px-1">
                <span className="text-xs font-bold text-slate-700">Total Estimasi PO</span>
                <span className="font-mono text-base font-bold text-blue-700">
                  {rupiah(poGrandTotal)}
                </span>
              </div>
            </div>
          </div>

          <Textarea
            label="Catatan PO (Opsional)"
            tone="tinted"
            rows={2}
            placeholder="Instruksi pengiriman, syarat kemasan, atau catatan negosiasi..."
            value={poNotes}
            onChange={(e) => setPoNotes(e.target.value)}
          />
        </form>
      </Modal>

      {/* MODAL 2: PENERIMAAN BARANG (GRN) */}
      <Modal
        open={grnModalOpen}
        onClose={() => !grnSaving && setGrnModalOpen(false)}
        maxWidth="2xl"
        headerTone="primary"
        title={`Penerimaan Barang (GRN) — ${grnOrder?.po_number ?? ''}`}
        subtitle="Barang diterima otomatis menambah Persediaan Gudang & tercatat permanen di Kartu Stok."
        footer={
          <>
            <Button variant="outline" onClick={() => setGrnModalOpen(false)} disabled={grnSaving}>
              Batal
            </Button>
            <Button type="submit" form="form-grn" loading={grnSaving}>
              <PackageCheck className="h-4 w-4" />
              Sahkan Penerimaan ke Stok
            </Button>
          </>
        }
      >
        <form id="form-grn" onSubmit={handleConfirmGrn} className="space-y-4">
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-600">
                  <th className="px-3 py-2">Barang</th>
                  <th className="px-2 py-2 text-right">Sisa</th>
                  <th className="px-2 py-2 w-24">Terima Qty</th>
                  <th className="px-2 py-2 w-40">Harga Beli Aktual (Rp)</th>
                  <th className="px-2 py-2 w-36">Tgl Expired</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {grnLines.map((l, idx) => (
                  <tr key={l.po_item_id}>
                    <td className="px-3 py-2">
                      <p className="font-semibold text-slate-900">{l.product_name}</p>
                      <p className="text-[10.5px] text-slate-500">
                        Est. PO: {rupiah(l.unit_cost_estimated)}/{l.unit}
                      </p>
                    </td>
                    <td className="px-2 py-2 text-right font-mono font-semibold text-slate-700">
                      {l.qty_remaining} {l.unit}
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="number"
                        min={0}
                        max={l.qty_remaining}
                        disabled={l.qty_remaining === 0}
                        value={l.qty_receive}
                        onChange={(e) => {
                          const v = Math.max(
                            0,
                            Math.min(l.qty_remaining, Number.parseInt(e.target.value || '0', 10))
                          );
                          setGrnLines((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, qty_receive: v } : x))
                          );
                        }}
                        className="h-9 w-full rounded-lg border border-blue-200 bg-blue-50/40 px-2 text-right font-mono font-semibold"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <MoneyInput
                        tone="tinted"
                        value={l.unit_cost_actual}
                        onChange={(val) =>
                          setGrnLines((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, unit_cost_actual: val } : x))
                          )
                        }
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="date"
                        value={l.expiry_date}
                        onChange={(e) =>
                          setGrnLines((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, expiry_date: e.target.value } : x))
                          )
                        }
                        className="h-9 w-full rounded-lg border border-blue-200 bg-blue-50/40 px-2 text-xs"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Unggah Nota / Faktur Supplier (Opsional, JPG/PNG/PDF maks 5MB)
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-dashed border-blue-300 bg-blue-50/40 px-3 py-2.5 text-xs text-blue-800 cursor-pointer hover:bg-blue-50">
                <Upload className="h-4 w-4 text-blue-600 shrink-0" />
                <span className="truncate">
                  {grnProofFile ? grnProofFile.name : 'Pilih foto nota atau PDF faktur...'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="hidden"
                  onChange={(e) => setGrnProofFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>

            <div className="flex items-center">
              <label className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={grnUpdateCost}
                  onChange={(e) => setGrnUpdateCost(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-emerald-300 text-emerald-600"
                />
                <span>
                  <strong>Sinkronkan Harga Beli Aktual ke Master Barang</strong>
                  <span className="block text-[11px] text-emerald-800">
                    Otomatis memperbarui HPP terbaru &amp; menambah catatan di Riwayat Harga.
                  </span>
                </span>
              </label>
            </div>
          </div>

          <Input
            label="Catatan Penerimaan Gudang (Opsional)"
            tone="tinted"
            placeholder="Mis: Kondisi kemasan baik, diterima oleh staf gudang..."
            value={grnNotes}
            onChange={(e) => setGrnNotes(e.target.value)}
          />
        </form>
      </Modal>

      {/* MODAL 3: CATAT PEMBAYARAN SUPPLIER */}
      <Modal
        open={payModalOpen}
        onClose={() => !paySaving && setPayModalOpen(false)}
        maxWidth="md"
        headerTone="primary"
        title={`Pembayaran Supplier — ${payOrder?.po_number ?? ''}`}
        subtitle="Catat DP atau pelunasan pembelian ke supplier."
        footer={
          <>
            <Button variant="outline" onClick={() => setPayModalOpen(false)} disabled={paySaving}>
              Batal
            </Button>
            <Button type="submit" form="form-pay-po" loading={paySaving}>
              Simpan Pembayaran
            </Button>
          </>
        }
      >
        {payOrder && (
          <form id="form-pay-po" onSubmit={handleSavePayment} className="space-y-3.5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Total Tagihan PO:</span>
                <strong className="font-mono">
                  {rupiah(payOrder.received_amount > 0 ? payOrder.received_amount : payOrder.total_amount)}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Sudah Dibayar:</span>
                <strong className="font-mono text-emerald-700">{rupiah(payOrder.paid_amount)}</strong>
              </div>
            </div>
            <MoneyInput
              label="Nominal Pembayaran Sekarang (Rp)"
              tone="tinted"
              value={payAmount}
              onChange={setPayAmount}
            />
          </form>
        )}
      </Modal>

      {/* MODAL 4: TAMBAH / UBAH SUPPLIER */}
      <Modal
        open={supModalOpen}
        onClose={() => !supSaving && setSupModalOpen(false)}
        maxWidth="xl"
        headerTone="primary"
        title={editingSup ? `Ubah Supplier — ${editingSup.name}` : 'Tambah Supplier / Distributor Baru'}
        subtitle="Simpan data grosir/supplier untuk memudahkan penerbitan Purchase Order."
        footer={
          <>
            <Button variant="outline" onClick={() => setSupModalOpen(false)} disabled={supSaving}>
              Batal
            </Button>
            <Button type="submit" form="form-supplier" loading={supSaving}>
              Simpan Supplier
            </Button>
          </>
        }
      >
        <form id="form-supplier" onSubmit={handleSaveSupplier} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {isSuperAdmin && !editingSup && (
              <Select
                label="Tenant"
                tone="tinted"
                required
                value={supTenantId}
                onChange={(e) => setSupTenantId(e.target.value)}
                options={tenants.map((t) => ({ value: t.id, label: t.name }))}
              />
            )}
            <Input
              label="Kode Supplier (Kosongkan = Auto SUP-XXXX)"
              tone="tinted"
              disabled={Boolean(editingSup)}
              placeholder="Auto SUP-0001"
              value={supCode}
              onChange={(e) => setSupCode(e.target.value.toUpperCase())}
            />
            <Input
              label="Nama Toko / Distributor"
              tone="tinted"
              required
              placeholder="UD Grosir Sembako Jaya"
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
            />
            <Input
              label="Nama Kontak (PIC)"
              tone="tinted"
              placeholder="Bpk. Hendra"
              value={supContact}
              onChange={(e) => setSupContact(e.target.value)}
            />
            <Input
              label="No. Telp / WhatsApp"
              tone="tinted"
              placeholder="0812xxxxxxxx"
              value={supPhone}
              onChange={(e) => setSupPhone(e.target.value)}
            />
            <Select
              label="Termin Pembayaran"
              tone="tinted"
              value={supTerms}
              onChange={(e) => setSupTerms(e.target.value)}
              options={[
                { value: 'Tunai', label: 'Tunai / COD' },
                { value: 'DP 50%', label: 'DP 50% + Pelunasan Saat Tiba' },
                { value: 'Tempo 7 Hari', label: 'Tempo 7 Hari' },
                { value: 'Tempo 14 Hari', label: 'Tempo 14 Hari' },
                { value: 'Tempo 30 Hari', label: 'Tempo 30 Hari' },
              ]}
            />
          </div>
          <Input
            label="Alamat Gudang / Toko Supplier"
            tone="tinted"
            placeholder="Jl. Raya Pasar Induk..."
            value={supAddress}
            onChange={(e) => setSupAddress(e.target.value)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Nama Bank"
              tone="tinted"
              placeholder="BCA / BRI / Mandiri"
              value={supBank}
              onChange={(e) => setSupBank(e.target.value)}
            />
            <Input
              label="No. Rekening"
              tone="tinted"
              placeholder="1234567890"
              value={supAccNo}
              onChange={(e) => setSupAccNo(e.target.value)}
            />
            <Input
              label="Atas Nama Rekening"
              tone="tinted"
              placeholder="Nama pemilik rekening"
              value={supAccName}
              onChange={(e) => setSupAccName(e.target.value)}
            />
          </div>
          <Textarea
            label="Catatan Tambahan"
            tone="tinted"
            rows={2}
            value={supNotes}
            onChange={(e) => setSupNotes(e.target.value)}
          />
        </form>
      </Modal>

      {/* Proof Viewer Modal */}
      <Modal
        open={Boolean(proofUrl)}
        onClose={() => setProofUrl(null)}
        maxWidth="xl"
        title={proofTitle}
      >
        {proofUrl && (
          <div className="space-y-3">
            {proofUrl.toLowerCase().includes('.pdf') ? (
              <iframe src={proofUrl} className="h-[500px] w-full rounded-xl border border-slate-200" />
            ) : (
              <img
                src={proofUrl}
                alt={proofTitle}
                className="max-h-[520px] w-full rounded-xl object-contain bg-slate-50"
              />
            )}
          </div>
        )}
      </Modal>

      {/* Cancel PO Confirmation */}
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => !cancelling && setCancelTarget(null)}
        onConfirm={handleCancelPo}
        loading={cancelling}
        variant="danger"
        title={`Batalkan PO ${cancelTarget?.po_number ?? ''}?`}
        description="PO yang dibatalkan tidak lagi dihitung sebagai pesanan berjalan pada kebutuhan belanja (MRP)."
        confirmLabel="Ya, Batalkan PO"
      />
    </div>
  );
}
