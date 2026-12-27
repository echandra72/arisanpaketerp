'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Boxes,
  CalendarClock,
  Download,
  History,
  ImageIcon,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Warehouse,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchInventoryMovements,
  fetchInventoryStockSummary,
  fetchProducts,
} from '@/lib/queries';
import { recordStockAdjustmentRpc } from '@/lib/rpc';
import { getSignedProductImageUrls } from '@/lib/storage';
import { exportToCsv, rupiah, tanggalJamWIB, tanggalWIB } from '@/lib/format';
import type { InventoryMovement, Product, VInventoryStockSummary } from '@/lib/types';
import {
  Badge,
  Button,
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

type StockTab = 'summary' | 'ledger';
type StockFilter = 'all' | 'shortage' | 'empty' | 'ready' | 'expiring';

const MOVEMENT_META: Record<
  string,
  { label: string; tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral' }
> = {
  purchase_in: { label: 'Pembelian Masuk (PO)', tone: 'success' },
  delivery_out: { label: 'Penyerahan Paket (BAST)', tone: 'info' },
  adjustment_in: { label: 'Opname / Koreksi Masuk', tone: 'success' },
  adjustment_out: { label: 'Opname / Koreksi Keluar', tone: 'warning' },
  damage_out: { label: 'Rusak / Bocor / Susut', tone: 'danger' },
  return_out: { label: 'Retur ke Supplier', tone: 'neutral' },
};

function daysUntilDate(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T00:00:00+07:00`).getTime();
  if (Number.isNaN(target)) return null;
  const now = Date.now();
  return Math.ceil((target - now) / (1000 * 60 * 60 * 24));
}

/**
 * Modul Persediaan Barang & Kartu Stok Permanen (/admin/logistik/persediaan)
 * Menampilkan stok fisik gudang, pesanan berjalan (PO), kebutuhan kontrak, kekurangan (shortage),
 * peringatan kedaluwarsa, kartu stok immutable, dan Stock Opname.
 */
export default function AdminLogistikPersediaanPage() {
  const toast = useToast();
  const { isSuperAdmin, selectedTenantId } = useAdminTenant();
  const { canCreate, canUpdate } = useMenuPermission('logistik_persediaan');

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<StockTab>('summary');
  const [showGuide, setShowGuide] = React.useState(false);

  const [summary, setSummary] = React.useState<VInventoryStockSummary[]>([]);
  const [movements, setMovements] = React.useState<InventoryMovement[]>([]);
  const [products, setProducts] = React.useState<Product[]>([]);
  const [thumbMap, setThumbMap] = React.useState<Map<string, string>>(new Map());

  // Filters
  const [search, setSearch] = React.useState('');
  const [stockFilter, setStockFilter] = React.useState<StockFilter>('all');
  const [ledgerProductId, setLedgerProductId] = React.useState('');
  const [ledgerType, setLedgerType] = React.useState('all');

  // Modal Stock Opname / Penyesuaian
  const [opnameOpen, setOpnameOpen] = React.useState(false);
  const [opProductId, setOpProductId] = React.useState('');
  const [opType, setOpType] = React.useState<
    'adjustment_in' | 'adjustment_out' | 'damage_out' | 'return_out'
  >('adjustment_in');
  const [opQty, setOpQty] = React.useState('1');
  const [opUnitCost, setOpUnitCost] = React.useState(0);
  const [opExpiry, setOpExpiry] = React.useState('');
  const [opNotes, setOpNotes] = React.useState('');
  const [opSaving, setOpSaving] = React.useState(false);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [sumList, movList, prodList] = await Promise.all([
        fetchInventoryStockSummary(supabase),
        fetchInventoryMovements(supabase, undefined, 400),
        fetchProducts(supabase),
      ]);
      setSummary(sumList);
      setMovements(movList);
      setProducts(prodList);

      const signed = await getSignedProductImageUrls(
        supabase,
        sumList.map((s) => s.image_path)
      );
      setThumbMap(signed);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat persediaan stok.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load(false);
  }, [load]);

  useSupabaseRealtime(
    ['inventory_movements', 'purchase_orders', 'purchase_order_items', 'package_deliveries', 'products'],
    () => {
      void load(true);
    }
  );

  const productMap = React.useMemo(() => {
    const m = new Map<string, Product>();
    for (const p of products) m.set(p.id, p);
    return m;
  }, [products]);

  const scopedSummary = React.useMemo(
    () => (selectedTenantId ? summary.filter((s) => s.tenant_id === selectedTenantId) : summary),
    [summary, selectedTenantId]
  );

  const scopedMovements = React.useMemo(
    () => (selectedTenantId ? movements.filter((m) => m.tenant_id === selectedTenantId) : movements),
    [movements, selectedTenantId]
  );

  const filteredSummary = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedSummary.filter((r) => {
      const expDays = daysUntilDate(r.nearest_expiry_date);
      if (stockFilter === 'shortage' && (r.qty_shortage ?? 0) <= 0) return false;
      if (stockFilter === 'empty' && (r.stock_on_hand ?? 0) > 0) return false;
      if (stockFilter === 'ready' && (r.qty_shortage ?? 0) > 0) return false;
      if (stockFilter === 'expiring' && (expDays === null || expDays > 60)) return false;
      if (q) {
        const hay = `${r.sku ?? ''} ${r.name ?? ''} ${r.category ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedSummary, search, stockFilter]);

  const filteredMovements = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedMovements.filter((m) => {
      if (ledgerProductId && m.product_id !== ledgerProductId) return false;
      if (ledgerType !== 'all' && m.movement_type !== ledgerType) return false;
      if (q) {
        const prod = productMap.get(m.product_id);
        const hay = `${m.reference_number} ${m.notes ?? ''} ${prod?.name ?? ''} ${prod?.sku ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedMovements, ledgerProductId, ledgerType, search, productMap]);

  // KPIs
  const totalStockValue = scopedSummary.reduce((s, r) => s + (r.stock_value ?? 0), 0);
  const inStockItems = scopedSummary.filter((r) => (r.stock_on_hand ?? 0) > 0).length;
  const shortageItems = scopedSummary.filter((r) => (r.qty_shortage ?? 0) > 0).length;
  const expiringSoonItems = scopedSummary.filter((r) => {
    const d = daysUntilDate(r.nearest_expiry_date);
    return d !== null && d <= 60 && (r.stock_on_hand ?? 0) > 0;
  }).length;

  const openOpnameModal = (row?: VInventoryStockSummary) => {
    const target = row ?? scopedSummary[0];
    setOpProductId(target?.product_id ?? '');
    setOpType('adjustment_in');
    setOpQty('1');
    setOpUnitCost(target?.avg_unit_cost ?? target?.current_cost_price ?? 0);
    setOpExpiry('');
    setOpNotes('');
    setOpnameOpen(true);
  };

  const handleSaveOpname = async (e: React.FormEvent) => {
    e.preventDefault();
    const qtyNum = Number.parseInt(opQty || '0', 10);
    if (!opProductId || qtyNum <= 0) {
      toast.error('Pilih barang dan isi jumlah > 0');
      return;
    }
    if (!opNotes.trim()) {
      toast.error('Alasan penyesuaian wajib diisi untuk jejak audit Kartu Stok');
      return;
    }
    setOpSaving(true);
    try {
      const supabase = createClient();
      await recordStockAdjustmentRpc(supabase, {
        p_product_id: opProductId,
        p_movement_type: opType,
        p_qty: qtyNum,
        p_unit_cost: opUnitCost,
        p_expiry_date: opType === 'adjustment_in' && opExpiry ? opExpiry : undefined,
        p_notes: opNotes.trim(),
      });
      toast.success(
        'Penyesuaian stok tercatat',
        `${MOVEMENT_META[opType].label} sebanyak ${qtyNum} unit masuk ke Kartu Stok permanen.`
      );
      setOpnameOpen(false);
      await load(true);
    } catch (err) {
      toast.error('Gagal mencatat penyesuaian stok', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setOpSaving(false);
    }
  };

  const handleExportLedger = () => {
    exportToCsv(
      `kartu-stok-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Waktu WIB', 'No. Referensi', 'SKU', 'Nama Barang', 'Jenis Mutasi', 'Perubahan Qty', 'HPP Satuan', 'Expired', 'Catatan'],
      filteredMovements.map((m) => {
        const p = productMap.get(m.product_id);
        return [
          tanggalJamWIB(m.created_at),
          m.reference_number,
          p?.sku ?? '-',
          p?.name ?? m.product_id,
          MOVEMENT_META[m.movement_type]?.label ?? m.movement_type,
          m.qty_delta,
          m.unit_cost,
          m.expiry_date ?? '-',
          m.notes ?? '',
        ];
      })
    );
  };

  if (loading) return <Spinner label="Memuat persediaan barang & kartu stok..." />;

  const selectedOpSummary = scopedSummary.find((s) => s.product_id === opProductId);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 mb-1">
            <span>Pengadaan &amp; Logistik</span>
            <span>/</span>
            <span>Persediaan &amp; Kartu Stok</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Persediaan Barang &amp; Kartu Stok Gudang
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Pantau stok fisik, kecukupan barang terhadap seluruh kontrak paket, peringatan kedaluwarsa,
            dan buku besar mutasi stok permanen.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <UsageGuideToggleButton open={showGuide} onToggle={() => setShowGuide((v) => !v)} />
          <Link href="/admin/logistik/pembelian">
            <Button variant="outline" size="md">
              <ShoppingCart className="h-4 w-4 text-blue-600" />
              Order &amp; Pembelian
            </Button>
          </Link>
          {(canCreate || canUpdate) && (
            <Button size="md" onClick={() => openOpnameModal()}>
              <SlidersHorizontal className="h-4 w-4" />
              Stock Opname / Penyesuaian
            </Button>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load(false)} />}

      <UsageGuideBanner
        open={showGuide}
        onToggle={() => setShowGuide((v) => !v)}
        title="Petunjuk Pemakaian — Persediaan Barang & Kartu Stok Permanen"
        summary="Kontrol stok fisik gudang vs kebutuhan kontrak paket sembako, deteksi kedaluwarsa, dan audit mutasi stok"
        steps={[
          <>
            <strong>Tab Stok &amp; Kesiapan Paket:</strong> Membandingkan <em>Stok Fisik Gudang</em> +{' '}
            <em>Sedang Dipesan (PO)</em> terhadap <em>Kebutuhan Kontrak Aktif/Lunas</em>. Kolom{' '}
            <strong>Kesiapan</strong> langsung menandai barang yang masih kurang (merah) agar segera dibuatkan PO.
          </>,
          <>
            <strong>Peringatan Kedaluwarsa (FEFO):</strong> Jika saat penerimaan PO atau Stock Opname Anda mengisi{' '}
            <em>Tanggal Expired</em>, barang yang mendekati kedaluwarsa (≤60 hari) otomatis diberi peringatan kuning/merah
            untuk diprioritaskan keluar terlebih dahulu.
          </>,
          <>
            <strong>Stock Opname / Penyesuaian Stok:</strong> Klik <strong>Stock Opname / Penyesuaian</strong> untuk
            mencatat saldo awal gudang (<em>Opname Masuk</em>), koreksi selisih fisik, barang bocor/rusak/susut, atau
            retur ke supplier.
          </>,
          <>
            <strong>Tab Kartu Stok Permanen (Ledger):</strong> Menampilkan seluruh riwayat masuk (dari GRN PO / Opname)
            dan keluar (otomatis saat <strong>Penyerahan Paket BAST</strong> dikonfirmasi) secara transparan dan tidak
            bisa dihapus. Klik <strong>Export CSV</strong> untuk mengunduh laporan kartu stok.
          </>,
        ]}
        noteLabel="Catatan Penting"
        note={
          <>
            Kartu Stok bersifat <strong>immutable</strong> (seperti Ledger Reward). Bila terjadi kesalahan hitung fisik,
            lakukan penyesuaian baru dengan alasan audit yang jelas agar riwayat historis gudang tetap utuh.
          </>
        }
      />

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500">Total Nilai Persediaan</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Warehouse className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold font-mono text-slate-900">{rupiah(totalStockValue)}</p>
          <p className="mt-1 text-[11px] text-slate-500">Berdasarkan HPP rata-rata pembelian</p>
        </div>

        <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-emerald-800">Barang Tersedia di Gudang</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <Boxes className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-emerald-950">
            {inStockItems}{' '}
            <span className="text-xs font-medium text-emerald-700">/ {scopedSummary.length} SKU</span>
          </p>
          <p className="mt-1 text-[11px] text-emerald-800/80">Memiliki stok fisik &gt; 0</p>
        </div>

        <div className="rounded-2xl border border-rose-200/70 bg-rose-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-rose-800">Barang Kurang (Shortage)</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-rose-950">{shortageItems} Barang</p>
          <p className="mt-1 text-[11px] text-rose-800/80">Perlu segera diterbitkan PO</p>
        </div>

        <div className="rounded-2xl border border-amber-200/70 bg-amber-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-amber-800">Expired Terdekat (≤60 Hr)</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <CalendarClock className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-amber-950">{expiringSoonItems} Barang</p>
          <p className="mt-1 text-[11px] text-amber-900/80">Prioritaskan keluar (FEFO)</p>
        </div>
      </div>

      {/* Tabs */}
      <Tabs
        value={tab}
        onChange={(v) => setTab(v as StockTab)}
        tabs={[
          { value: 'summary', label: 'Stok & Kesiapan Paket', count: scopedSummary.length },
          { value: 'ledger', label: 'Kartu Stok Permanen (Ledger)', count: scopedMovements.length },
        ]}
      />

      {/* TAB 1: STOK & KESIAPAN PAKET */}
      {tab === 'summary' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Semua Barang' },
                  { id: 'shortage', label: `Kurang / Shortage (${shortageItems})` },
                  { id: 'empty', label: 'Stok Kosong' },
                  { id: 'ready', label: 'Aman / Cukup' },
                  { id: 'expiring', label: `Expired ≤60 Hr (${expiringSoonItems})` },
                ] as { id: StockFilter; label: string }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStockFilter(f.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    stockFilter === f.id
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari SKU atau nama barang..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
            {filteredSummary.length === 0 ? (
              <EmptyState
                icon={<Boxes className="h-6 w-6 text-slate-400" />}
                title="Tidak ada barang yang cocok dengan filter"
                description="Ubah filter di atas atau tambahkan barang baru di Master Barang."
              />
            ) : (
              <Table>
                <Thead>
                  <Tr>
                    <Th className="px-2">Barang &amp; SKU</Th>
                    <Th className="px-2 text-right">Stok Fisik</Th>
                    <Th className="px-2 text-right">Dipesan (PO)</Th>
                    <Th className="px-2 text-right">Kebutuhan Kontrak</Th>
                    <Th className="px-2">Kesiapan</Th>
                    <Th className="px-2 text-right">HPP Rata² &amp; Nilai</Th>
                    <Th className="px-2">Expired Terdekat</Th>
                    <Th className="px-2 text-right">Aksi</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {filteredSummary.map((r) => {
                    const thumb = r.image_path ? thumbMap.get(r.image_path) : undefined;
                    const expDays = daysUntilDate(r.nearest_expiry_date);
                    const shortage = r.qty_shortage ?? 0;
                    const onHand = r.stock_on_hand ?? 0;

                    return (
                      <Tr key={r.product_id}>
                        <Td className="px-2">
                          <div className="flex items-center gap-2.5">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={r.name ?? ''}
                                className="h-8 w-8 rounded-lg object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-400 shrink-0">
                                <ImageIcon className="h-4 w-4" />
                              </span>
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 truncate max-w-[180px]">
                                {r.name}
                              </p>
                              <p className="font-mono text-[10.5px] text-slate-500">{r.sku}</p>
                              {isSuperAdmin && <TenantBadge tenantId={r.tenant_id} />}
                            </div>
                          </div>
                        </Td>
                        <Td className="px-2 text-right font-mono">
                          <span
                            className={`text-xs font-bold ${
                              onHand < 0
                                ? 'text-rose-600'
                                : onHand === 0
                                  ? 'text-slate-400'
                                  : 'text-slate-900'
                            }`}
                          >
                            {onHand} {r.unit}
                          </span>
                        </Td>
                        <Td className="px-2 text-right font-mono text-xs text-blue-700 font-semibold">
                          {r.qty_on_order ?? 0} {r.unit}
                        </Td>
                        <Td className="px-2 text-right font-mono text-xs text-slate-700">
                          {r.qty_needed_contracts ?? 0} {r.unit}
                        </Td>
                        <Td className="px-2">
                          {shortage > 0 ? (
                            <Badge tone="danger">Kurang {shortage} {r.unit}</Badge>
                          ) : (
                            <Badge tone="success">Cukup / Siap</Badge>
                          )}
                        </Td>
                        <Td className="px-2 text-right font-mono">
                          <p className="text-xs font-bold text-slate-900">{rupiah(r.stock_value)}</p>
                          <p className="text-[10.5px] text-slate-500">
                            @{rupiah(r.avg_unit_cost)}
                          </p>
                        </Td>
                        <Td className="px-2 text-xs">
                          {r.nearest_expiry_date ? (
                            <div>
                              <span
                                className={`font-semibold ${
                                  expDays !== null && expDays <= 30
                                    ? 'text-rose-600'
                                    : expDays !== null && expDays <= 60
                                      ? 'text-amber-700'
                                      : 'text-slate-700'
                                }`}
                              >
                                {tanggalWIB(r.nearest_expiry_date)}
                              </span>
                              {expDays !== null && (
                                <p className="text-[10px] text-slate-500">
                                  {expDays <= 0 ? 'Sudah lewat!' : `${expDays} hari lagi`}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </Td>
                        <Td className="px-2 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {(canCreate || canUpdate) && (
                              <button
                                type="button"
                                onClick={() => openOpnameModal(r)}
                                title="Stock Opname / Penyesuaian Barang Ini"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer"
                              >
                                <SlidersHorizontal className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setLedgerProductId(r.product_id ?? '');
                                setTab('ledger');
                              }}
                              title="Lihat Kartu Stok Barang Ini"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              <History className="h-3.5 w-3.5" />
                            </button>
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

      {/* TAB 2: KARTU STOK PERMANEN (LEDGER) */}
      {tab === 'ledger' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={ledgerProductId}
                onChange={(e) => setLedgerProductId(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:bg-white focus:outline-none"
              >
                <option value="">Semua Barang</option>
                {scopedSummary.map((s) => (
                  <option key={s.product_id} value={s.product_id ?? ''}>
                    {s.name} ({s.sku})
                  </option>
                ))}
              </select>

              <select
                value={ledgerType}
                onChange={(e) => setLedgerType(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:bg-white focus:outline-none"
              >
                <option value="all">Semua Jenis Mutasi</option>
                {Object.entries(MOVEMENT_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari no. referensi / catatan..."
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                />
              </div>
              <Button variant="outline" size="sm" onClick={handleExportLedger}>
                <Download className="h-3.5 w-3.5 text-emerald-600" />
                Export CSV
              </Button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
            {filteredMovements.length === 0 ? (
              <EmptyState
                icon={<History className="h-6 w-6 text-slate-400" />}
                title="Belum ada mutasi kartu stok"
                description="Mutasi tercatat otomatis saat menerima barang PO, melakukan Stock Opname, atau mengonfirmasi Penyerahan Paket (BAST)."
              />
            ) : (
              <Table>
                <Thead>
                  <Tr>
                    <Th className="px-2.5">Waktu (WIB)</Th>
                    <Th className="px-2.5">No. Referensi</Th>
                    <Th className="px-2.5">Barang</Th>
                    <Th className="px-2.5">Jenis Mutasi</Th>
                    <Th className="px-2.5 text-right">Qty</Th>
                    <Th className="px-2.5 text-right">HPP Satuan</Th>
                    <Th className="px-2.5">Catatan</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {filteredMovements.map((m) => {
                    const p = productMap.get(m.product_id);
                    const meta = MOVEMENT_META[m.movement_type] ?? {
                      label: m.movement_type,
                      tone: 'neutral' as const,
                    };
                    const isIn = m.qty_delta > 0;
                    return (
                      <Tr key={m.id}>
                        <Td className="px-2.5 text-[11px] text-slate-500 whitespace-nowrap">
                          {tanggalJamWIB(m.created_at)}
                        </Td>
                        <Td className="px-2.5 font-mono text-xs font-bold text-slate-900">
                          {m.reference_number}
                        </Td>
                        <Td className="px-2.5">
                          <p className="text-xs font-semibold text-slate-900">{p?.name ?? '-'}</p>
                          <p className="font-mono text-[10.5px] text-slate-500">{p?.sku ?? ''}</p>
                        </Td>
                        <Td className="px-2.5">
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </Td>
                        <Td className="px-2.5 text-right font-mono">
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-bold ${
                              isIn ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {isIn ? (
                              <ArrowUpCircle className="h-3.5 w-3.5" />
                            ) : (
                              <ArrowDownCircle className="h-3.5 w-3.5" />
                            )}
                            {isIn ? `+${m.qty_delta}` : m.qty_delta} {p?.unit ?? ''}
                          </span>
                        </Td>
                        <Td className="px-2.5 text-right font-mono text-xs text-slate-700">
                          {rupiah(m.unit_cost)}
                        </Td>
                        <Td className="px-2.5 text-[11.5px] text-slate-600 max-w-[240px]">
                          {m.notes || '-'}
                          {m.expiry_date && (
                            <span className="block text-[10.5px] text-amber-700">
                              Exp: {tanggalWIB(m.expiry_date)}
                            </span>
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

      {/* MODAL STOCK OPNAME / PENYESUAIAN STOK */}
      <Modal
        open={opnameOpen}
        onClose={() => !opSaving && setOpnameOpen(false)}
        maxWidth="xl"
        headerTone="primary"
        title="Stock Opname & Penyesuaian Stok Gudang"
        subtitle="Catat saldo awal, koreksi opname, barang rusak/susut, atau retur ke supplier ke Kartu Stok permanen."
        footer={
          <>
            <Button variant="outline" onClick={() => setOpnameOpen(false)} disabled={opSaving}>
              Batal
            </Button>
            <Button type="submit" form="form-stock-opname" loading={opSaving}>
              <SlidersHorizontal className="h-4 w-4" />
              Simpan ke Kartu Stok
            </Button>
          </>
        }
      >
        <form id="form-stock-opname" onSubmit={handleSaveOpname} className="space-y-3.5">
          <Select
            label="Pilih Barang"
            tone="tinted"
            required
            value={opProductId}
            onChange={(e) => {
              const pid = e.target.value;
              setOpProductId(pid);
              const found = scopedSummary.find((s) => s.product_id === pid);
              if (found) setOpUnitCost(found.avg_unit_cost ?? found.current_cost_price ?? 0);
            }}
            options={scopedSummary.map((s) => ({
              value: s.product_id ?? '',
              label: `${s.name} (${s.sku}) — Stok saat ini: ${s.stock_on_hand ?? 0} ${s.unit}`,
            }))}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Jenis Penyesuaian"
              tone="tinted"
              value={opType}
              onChange={(e) =>
                setOpType(
                  e.target.value as 'adjustment_in' | 'adjustment_out' | 'damage_out' | 'return_out'
                )
              }
              options={[
                { value: 'adjustment_in', label: '+ Opname Masuk / Saldo Awal Gudang' },
                { value: 'adjustment_out', label: '- Opname Keluar / Koreksi Selisih' },
                { value: 'damage_out', label: '- Barang Rusak / Bocor / Susut' },
                { value: 'return_out', label: '- Retur ke Supplier' },
              ]}
            />
            <Input
              label={`Jumlah (${selectedOpSummary?.unit ?? 'unit'})`}
              tone="tinted"
              type="number"
              min={1}
              required
              value={opQty}
              onChange={(e) => setOpQty(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <MoneyInput
              label="HPP Satuan (Rp)"
              tone="tinted"
              value={opUnitCost}
              onChange={setOpUnitCost}
            />
            {opType === 'adjustment_in' && (
              <Input
                label="Tanggal Kedaluwarsa (Opsional)"
                tone="tinted"
                type="date"
                value={opExpiry}
                onChange={(e) => setOpExpiry(e.target.value)}
              />
            )}
          </div>

          <Textarea
            label="Alasan Penyesuaian / Audit Gudang"
            tone="tinted"
            required
            rows={2}
            placeholder="Contoh: Input saldo awal gudang Desember 2026 / 2 kemasan minyak bocor saat angkut..."
            value={opNotes}
            onChange={(e) => setOpNotes(e.target.value)}
          />
        </form>
      </Modal>
    </div>
  );
}
