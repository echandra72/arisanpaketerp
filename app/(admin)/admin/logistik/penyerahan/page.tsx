'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  FileCheck2,
  MapPin,
  MessageCircle,
  Package,
  Printer,
  Search,
  Truck,
  Upload,
  Users,
  Warehouse,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchArisanPeriods,
  fetchCollectors,
  fetchPackageDeliveries,
  fetchSubscriptionItemsAdmin,
  fetchSubscriptionOverviews,
} from '@/lib/queries';
import { confirmPackageDeliveryRpc, preparePackageDeliveriesRpc } from '@/lib/rpc';
import { getSignedLogisticsProofUrl, uploadLogisticsProof } from '@/lib/storage';
import { persenLangsung, rupiah, tanggalJamWIB, tanggalWIB } from '@/lib/format';
import { normalizePhoneIndonesia } from '@/lib/wa';
import type {
  ArisanPeriod,
  Collector,
  PackageDelivery,
  SubscriptionItem,
  VSubscriptionOverview,
} from '@/lib/types';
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
import { TenantBadge, useAdminTenant, useMenuPermission } from '@/components/AdminShell';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { useSupabaseRealtime } from '@/lib/useRealtime';

type DeliveryTab = 'queue' | 'batches';
type DeliveryStageFilter = 'all' | 'pending' | 'packed' | 'handed_to_collector' | 'delivered';

/**
 * Modul Penyerahan Paket Konsumen (BAST & Batch Surat Jalan Kolektor) (/admin/logistik/penyerahan)
 * Mencakup:
 *   - Packing paket & cetak label
 *   - Serah terima kolektif ke Kolektor (Batch Surat Jalan SJ-YYYYMM-XXXX)
 *   - Konfirmasi serah terima BAST ke konsumen + Foto bukti (bucket privat) + Potong Stok Gudang otomatis
 *   - Cetak BAST & Surat Jalan
 */
export default function AdminLogistikPenyerahanPage() {
  const toast = useToast();
  const { isSuperAdmin, selectedTenantId } = useAdminTenant();
  const { canCreate, canUpdate } = useMenuPermission('logistik_penyerahan');

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<DeliveryTab>('queue');
  const [showGuide, setShowGuide] = React.useState(false);

  const [subs, setSubs] = React.useState<VSubscriptionOverview[]>([]);
  const [deliveries, setDeliveries] = React.useState<PackageDelivery[]>([]);
  const [collectors, setCollectors] = React.useState<Collector[]>([]);
  const [periods, setPeriods] = React.useState<ArisanPeriod[]>([]);

  // Filters & Multi-select
  const [search, setSearch] = React.useState('');
  const [stageFilter, setStageFilter] = React.useState<DeliveryStageFilter>('all');
  const [periodFilter, setPeriodFilter] = React.useState('');
  const [collectorFilter, setCollectorFilter] = React.useState('');
  const [onlyCompletedPay, setOnlyCompletedPay] = React.useState(false);
  const [selectedSubIds, setSelectedSubIds] = React.useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = React.useState(false);

  // Modal Konfirmasi Penyerahan (BAST)
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [confirmSub, setConfirmSub] = React.useState<VSubscriptionOverview | null>(null);
  const [confirmItems, setConfirmItems] = React.useState<SubscriptionItem[]>([]);
  const [confirmItemsLoading, setConfirmItemsLoading] = React.useState(false);
  const [recipientName, setRecipientName] = React.useState('');
  const [recipientRelation, setRecipientRelation] = React.useState('Konsumen Ybs');
  const [deductStock, setDeductStock] = React.useState(true);
  const [proofFile, setProofFile] = React.useState<File | null>(null);
  const [deliveryNotes, setDeliveryNotes] = React.useState('');
  const [confirmSaving, setConfirmSaving] = React.useState(false);

  // Modal Print BAST / Detail BAST & Proof Photo Viewer
  const [bastModalSub, setBastModalSub] = React.useState<VSubscriptionOverview | null>(null);
  const [bastModalItems, setBastModalItems] = React.useState<SubscriptionItem[]>([]);
  const [bastPhotoUrl, setBastPhotoUrl] = React.useState<string | null>(null);
  const [bastLoading, setBastLoading] = React.useState(false);

  // Modal Print Batch Surat Jalan Kolektor
  const [printBatchCode, setPrintBatchCode] = React.useState<string | null>(null);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [subList, delList, colList, perList] = await Promise.all([
        fetchSubscriptionOverviews(supabase),
        fetchPackageDeliveries(supabase),
        fetchCollectors(supabase),
        fetchArisanPeriods(supabase),
      ]);
      setSubs(subList.filter((s) => s.subscription_status !== 'cancelled'));
      setDeliveries(delList);
      setCollectors(colList);
      setPeriods(perList);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat data penyerahan paket.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load(false);
  }, [load]);

  useSupabaseRealtime(['package_deliveries', 'subscriptions', 'inventory_movements'], () => {
    void load(true);
  });

  const deliveryBySub = React.useMemo(() => {
    const m = new Map<string, PackageDelivery>();
    for (const d of deliveries) m.set(d.subscription_id, d);
    return m;
  }, [deliveries]);

  const scopedSubs = React.useMemo(
    () => (selectedTenantId ? subs.filter((s) => s.tenant_id === selectedTenantId) : subs),
    [subs, selectedTenantId]
  );
  const scopedPeriods = React.useMemo(
    () => (selectedTenantId ? periods.filter((p) => p.tenant_id === selectedTenantId) : periods),
    [periods, selectedTenantId]
  );
  const scopedCollectors = React.useMemo(
    () => (selectedTenantId ? collectors.filter((c) => c.tenant_id === selectedTenantId) : collectors),
    [collectors, selectedTenantId]
  );

  const getEffectiveStage = React.useCallback(
    (s: VSubscriptionOverview): 'pending' | 'packed' | 'handed_to_collector' | 'delivered' => {
      const del = s.subscription_id ? deliveryBySub.get(s.subscription_id) : undefined;
      if (s.fulfillment_status === 'delivered' || del?.status === 'delivered') return 'delivered';
      if (del?.status === 'handed_to_collector') return 'handed_to_collector';
      if (del?.status === 'packed' || s.fulfillment_status === 'procured') return 'packed';
      return 'pending';
    },
    [deliveryBySub]
  );

  const filteredSubs = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedSubs.filter((s) => {
      const st = getEffectiveStage(s);
      if (stageFilter !== 'all' && st !== stageFilter) return false;
      if (periodFilter && s.period_id !== periodFilter) return false;
      if (collectorFilter && s.collector_id !== collectorFilter) return false;
      if (onlyCompletedPay && s.subscription_status !== 'completed') return false;
      if (q) {
        const del = s.subscription_id ? deliveryBySub.get(s.subscription_id) : undefined;
        const hay = `${s.contract_number ?? ''} ${s.consumer_name ?? ''} ${s.collector_name ?? ''} ${s.package_name ?? ''} ${del?.bast_number ?? ''} ${del?.batch_code ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedSubs, getEffectiveStage, stageFilter, periodFilter, collectorFilter, onlyCompletedPay, search, deliveryBySub]);

  // Batch Surat Jalan Grouping
  const batchGroups = React.useMemo(() => {
    const subMap = new Map<string, VSubscriptionOverview>();
    for (const s of scopedSubs) {
      if (s.subscription_id) subMap.set(s.subscription_id, s);
    }
    const groups = new Map<
      string,
      {
        batchCode: string;
        collectorName: string;
        handedAt: string | null;
        items: { del: PackageDelivery; sub: VSubscriptionOverview | undefined }[];
      }
    >();

    for (const del of deliveries) {
      if (selectedTenantId && del.tenant_id !== selectedTenantId) continue;
      if (!del.batch_code) continue;
      const sub = subMap.get(del.subscription_id);
      const curr = groups.get(del.batch_code) ?? {
        batchCode: del.batch_code,
        collectorName: sub?.collector_name ?? 'Kolektor',
        handedAt: del.handed_to_collector_at,
        items: [],
      };
      curr.items.push({ del, sub });
      groups.set(del.batch_code, curr);
    }
    return Array.from(groups.values()).sort((a, b) =>
      (b.handedAt ?? '').localeCompare(a.handedAt ?? '')
    );
  }, [deliveries, scopedSubs, selectedTenantId]);

  // KPIs
  const pendingCount = scopedSubs.filter((s) => getEffectiveStage(s) === 'pending').length;
  const inProgressCount = scopedSubs.filter((s) => {
    const st = getEffectiveStage(s);
    return st === 'packed' || st === 'handed_to_collector';
  }).length;
  const deliveredCount = scopedSubs.filter((s) => getEffectiveStage(s) === 'delivered').length;
  const realizationPct = scopedSubs.length > 0 ? (deliveredCount / scopedSubs.length) * 100 : 0;

  // Bulk Prepare / Surat Jalan Kolektor
  const handleBulkPrepare = async (mode: 'direct' | 'via_collector') => {
    const ids = Array.from(selectedSubIds);
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      const supabase = createClient();
      const res = await preparePackageDeliveriesRpc(supabase, {
        p_subscription_ids: ids,
        p_delivery_mode: mode,
      });
      toast.success(
        mode === 'via_collector'
          ? `Surat Jalan ${res.batch_code ?? ''} dibuat!`
          : `${res.processed_count} paket ditandai Siap Kirim`,
        mode === 'via_collector'
          ? `${res.processed_count} paket diserahkan ke Kolektor — kini muncul di Mobile PWA Kolektor.`
          : 'Kontrak siap diserahkan langsung ke konsumen.'
      );
      setSelectedSubIds(new Set());
      if (mode === 'via_collector' && res.batch_code) {
        setPrintBatchCode(res.batch_code);
      }
      await load(true);
    } catch (err) {
      toast.error('Gagal memproses batch paket', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setBulkBusy(false);
    }
  };

  // Open Confirm Delivery BAST modal
  const openConfirmModal = async (s: VSubscriptionOverview) => {
    if (!s.subscription_id) return;
    setConfirmSub(s);
    setRecipientName(s.consumer_name ?? '');
    setRecipientRelation('Konsumen Ybs');
    const existingDel = deliveryBySub.get(s.subscription_id);
    setDeductStock(!existingDel?.stock_deducted);
    setProofFile(null);
    setDeliveryNotes('');
    setConfirmOpen(true);

    setConfirmItemsLoading(true);
    try {
      const supabase = createClient();
      const list = await fetchSubscriptionItemsAdmin(supabase, s.subscription_id);
      setConfirmItems(list);
    } catch {
      setConfirmItems([]);
    } finally {
      setConfirmItemsLoading(false);
    }
  };

  const handleConfirmDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmSub?.subscription_id || !confirmSub.tenant_id) return;
    setConfirmSaving(true);
    try {
      const supabase = createClient();
      let photoPath: string | undefined;
      if (proofFile) {
        photoPath = await uploadLogisticsProof(
          supabase,
          confirmSub.tenant_id,
          'bast',
          proofFile,
          confirmSub.contract_number ?? 'bast'
        );
      }
      const res = await confirmPackageDeliveryRpc(supabase, {
        p_subscription_id: confirmSub.subscription_id,
        p_recipient_name: recipientName,
        p_recipient_relation: recipientRelation,
        p_proof_photo_path: photoPath,
        p_deduct_stock: deductStock,
        p_notes: deliveryNotes,
      });
      toast.success(
        `BAST ${res.bast_number} selesai!`,
        `Paket ${res.contract_number} resmi diserahkan.${res.stock_items_deducted > 0 ? ` ${res.stock_items_deducted} item otomatis dipotong dari stok gudang.` : ''}`
      );
      setConfirmOpen(false);
      await load(true);
    } catch (err) {
      toast.error('Gagal mengonfirmasi penyerahan', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setConfirmSaving(false);
    }
  };

  // Open BAST Print/Detail modal
  const openBastModal = async (s: VSubscriptionOverview) => {
    if (!s.subscription_id) return;
    setBastModalSub(s);
    setBastPhotoUrl(null);
    setBastLoading(true);
    try {
      const supabase = createClient();
      const del = deliveryBySub.get(s.subscription_id);
      const [items, photoUrl] = await Promise.all([
        fetchSubscriptionItemsAdmin(supabase, s.subscription_id),
        del?.proof_photo_path
          ? getSignedLogisticsProofUrl(supabase, del.proof_photo_path, 180).catch(() => null)
          : Promise.resolve(null),
      ]);
      setBastModalItems(items);
      setBastPhotoUrl(photoUrl);
    } finally {
      setBastLoading(false);
    }
  };

  const buildDeliveryWaLink = (s: VSubscriptionOverview, del?: PackageDelivery) => {
    if (!s.consumer_phone) return '#';
    const msg = `Halo ${s.consumer_name},\nPaket arisan *${s.package_name}* (${s.contract_number}) telah *RESMI DISERAHKAN*${del?.bast_number ? ` dengan No. BAST *${del.bast_number}*` : ''} kepada *${del?.recipient_name ?? s.consumer_name}*.\nTerima kasih telah mengikuti Arisan Paket bersama kami!`;
    return `https://wa.me/${normalizePhoneIndonesia(s.consumer_phone)}?text=${encodeURIComponent(msg)}`;
  };

  if (loading) return <Spinner label="Memuat antrian penyerahan paket..." />;

  const activeBatchPrint = printBatchCode
    ? batchGroups.find((g) => g.batchCode === printBatchCode) ?? null
    : null;
  const bastDel = bastModalSub?.subscription_id
    ? deliveryBySub.get(bastModalSub.subscription_id)
    : undefined;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 mb-1">
            <span>Pengadaan &amp; Logistik</span>
            <span>/</span>
            <span>Penyerahan Paket Konsumen</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Penyerahan Paket Konsumen (BAST &amp; Surat Jalan)
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Kelola packing paket, serah terima kolektif ke Kolektor (Batch Surat Jalan), Berita Acara
            Serah Terima (BAST) berfoto, dan pemotongan stok gudang otomatis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <UsageGuideToggleButton open={showGuide} onToggle={() => setShowGuide((v) => !v)} />
          <Link href="/admin/logistik/persediaan">
            <Button variant="outline" size="md">
              <Warehouse className="h-4 w-4 text-blue-600" />
              Cek Persediaan Stok
            </Button>
          </Link>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load(false)} />}

      <div className="print:hidden">
        <UsageGuideBanner
          open={showGuide}
          onToggle={() => setShowGuide((v) => !v)}
          title="Petunjuk Pemakaian — Penyerahan Paket Konsumen (BAST & Surat Jalan)"
          summary="Catat realisasi pembagian paket secara langsung maupun kolektif via Kolektor lengkap dengan bukti foto & potong stok otomatis"
          steps={[
            <>
              <strong>Pilih &amp; Siapkan Paket (Packing / Surat Jalan Kolektor):</strong> Centang satu atau beberapa
              kontrak yang belum dikirim di tabel antrian. Klik <strong>Tandai Siap Kirim (Packing)</strong> untuk
              pengambilan langsung, atau klik <strong>Serahkan ke Kolektor (Buat Surat Jalan)</strong> untuk membuat
              batch <code>SJ-YYYYMM-XXXX</code> sehingga paket langsung muncul di <strong>Mobile PWA Kolektor</strong>.
            </>,
            <>
              <strong>Konfirmasi Penyerahan BAST &amp; Potong Stok Otomatis:</strong> Klik tombol{' '}
              <strong>Serahkan (BAST)</strong> pada baris kontrak, periksa daftar isi paket, masukkan nama penerima,
              unggah <strong>foto bukti penyerahan</strong>, dan biarkan opsi{' '}
              <em>Potong Persediaan Gudang Otomatis</em> tercentang. Sistem otomatis menulis mutasi keluar di{' '}
              <strong>Kartu Stok</strong> dan mengubah status kontrak menjadi <em>Sudah Dikirim (Delivered)</em>.
            </>,
            <>
              <strong>Cetak BAST &amp; Kirim Konfirmasi WA:</strong> Pada kontrak yang sudah diserahkan, klik ikon{' '}
              <strong>Lihat / Cetak BAST</strong> (<Eye className="inline h-3.5 w-3.5 text-blue-600" />) untuk melihat
              foto bukti &amp; mencetak Berita Acara Serah Terima, atau klik ikon <strong>WA</strong> untuk mengirim
              notifikasi serah terima ke konsumen.
            </>,
            <>
              <strong>Tab Batch Surat Jalan Kolektor:</strong> Pantau progres distribusi setiap batch Surat Jalan yang
              dibawa kolektor (berapa sudah diterima konsumen vs masih di kolektor) dan cetak rekap Surat Jalan.
            </>,
          ]}
          noteLabel="Catatan Integrasi Mobile"
          note={
            <>
              Kolektor juga dapat langsung mengonfirmasi serah terima paket ke konsumen binaannya lewat menu{' '}
              <strong>Serah Terima Paket</strong> di Mobile PWA (unggah foto dari kamera HP + koordinat GPS) — hasilnya
              otomatis tersinkron real-time ke halaman ini dan memotong stok gudang 1x secara atomik.
            </>
          }
        />
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4 print:hidden">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500">Belum Disiapkan</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
              <Package className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{pendingCount} Paket</p>
          <p className="mt-1 text-[11px] text-slate-500">Menunggu pengadaan / packing</p>
        </div>

        <div className="rounded-2xl border border-blue-200/70 bg-blue-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-blue-800">Siap Kirim &amp; Di Kolektor</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
              <Truck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-blue-950">{inProgressCount} Paket</p>
          <p className="mt-1 text-[11px] text-blue-800/80">{batchGroups.length} batch Surat Jalan</p>
        </div>

        <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-emerald-800">Sudah Diterima (BAST)</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-emerald-950">{deliveredCount} Paket</p>
          <p className="mt-1 text-[11px] text-emerald-800/80">Realisasi serah terima selesai</p>
        </div>

        <div className="rounded-2xl border border-violet-200/70 bg-violet-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-violet-800">Progres Realisasi</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
              <ClipboardCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-violet-950">{persenLangsung(realizationPct)}</p>
          <p className="mt-1 text-[11px] text-violet-800/80">
            {deliveredCount} dari {scopedSubs.length} kontrak aktif/lunas
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="print:hidden">
        <Tabs
          value={tab}
          onChange={(v) => setTab(v as DeliveryTab)}
          tabs={[
            { value: 'queue', label: 'Antrian & Realisasi BAST', count: scopedSubs.length },
            { value: 'batches', label: 'Batch Surat Jalan Kolektor', count: batchGroups.length },
          ]}
        />
      </div>

      {/* TAB 1: ANTRIAN & REALISASI BAST */}
      {tab === 'queue' && (
        <div className="space-y-4 print:hidden">
          {/* Bulk Action Bar */}
          {selectedSubIds.size > 0 && (canCreate || canUpdate) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/80 px-4 py-3">
              <p className="text-xs font-semibold text-blue-900">
                <strong>{selectedSubIds.size} paket kontrak</strong> dipilih untuk diproses sekaligus:
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  loading={bulkBusy}
                  onClick={() => void handleBulkPrepare('direct')}
                >
                  <Package className="h-3.5 w-3.5 text-blue-600" />
                  Tandai Siap Kirim (Packing)
                </Button>
                <Button
                  size="sm"
                  loading={bulkBusy}
                  onClick={() => void handleBulkPrepare('via_collector')}
                >
                  <Truck className="h-3.5 w-3.5" />
                  Serahkan ke Kolektor (Buat Surat Jalan)
                </Button>
              </div>
            </div>
          )}

          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value as DeliveryStageFilter)}
                className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:bg-white focus:outline-none"
              >
                <option value="all">Semua Status Paket</option>
                <option value="pending">Belum Disiapkan</option>
                <option value="packed">Siap Kirim (Packing)</option>
                <option value="handed_to_collector">Di Kolektor (Surat Jalan)</option>
                <option value="delivered">Sudah Diterima (BAST)</option>
              </select>

              <select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:bg-white focus:outline-none"
              >
                <option value="">Semua Periode</option>
                {scopedPeriods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <select
                value={collectorFilter}
                onChange={(e) => setCollectorFilter(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:bg-white focus:outline-none"
              >
                <option value="">Semua Kolektor</option>
                {scopedCollectors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name} ({c.collector_code})
                  </option>
                ))}
              </select>

              <label className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyCompletedPay}
                  onChange={(e) => setOnlyCompletedPay(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                />
                <span>Hanya Lunas 100%</span>
              </label>
            </div>

            <div className="relative w-full sm:w-60">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari kontrak, konsumen, BAST..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Single-Monitor Table */}
          <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
            {filteredSubs.length === 0 ? (
              <EmptyState
                icon={<ClipboardCheck className="h-6 w-6 text-slate-400" />}
                title="Tidak ada data penyerahan paket"
                description="Sesuaikan filter di atas untuk melihat daftar kontrak yang siap disiapkan atau diserahkan."
              />
            ) : (
              <Table>
                <Thead>
                  <Tr>
                    <Th className="px-2 w-8">
                      <input
                        type="checkbox"
                        checked={
                          filteredSubs.filter((s) => getEffectiveStage(s) !== 'delivered').length > 0 &&
                          filteredSubs
                            .filter((s) => getEffectiveStage(s) !== 'delivered')
                            .every((s) => s.subscription_id && selectedSubIds.has(s.subscription_id))
                        }
                        onChange={(e) => {
                          const eligible = filteredSubs
                            .filter((s) => getEffectiveStage(s) !== 'delivered' && s.subscription_id)
                            .map((s) => s.subscription_id!);
                          if (e.target.checked) setSelectedSubIds(new Set(eligible));
                          else setSelectedSubIds(new Set());
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                    </Th>
                    <Th className="px-2">Kontrak &amp; BAST</Th>
                    <Th className="px-2">Konsumen</Th>
                    <Th className="px-2">Kolektor</Th>
                    <Th className="px-2">Paket</Th>
                    <Th className="px-2">Progres Bayar</Th>
                    <Th className="px-2">Status Serah Terima</Th>
                    <Th className="px-2 text-right">Aksi</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {filteredSubs.map((s) => {
                    const sid = s.subscription_id ?? '';
                    const del = deliveryBySub.get(sid);
                    const stage = getEffectiveStage(s);
                    const isDelivered = stage === 'delivered';
                    const payPct =
                      (s.total_package_price ?? 0) > 0
                        ? Math.round(((s.total_principal_paid ?? 0) / (s.total_package_price ?? 1)) * 100)
                        : 0;

                    return (
                      <Tr key={sid}>
                        <Td className="px-2">
                          {!isDelivered && (
                            <input
                              type="checkbox"
                              checked={selectedSubIds.has(sid)}
                              onChange={() => {
                                setSelectedSubIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(sid)) next.delete(sid);
                                  else next.add(sid);
                                  return next;
                                });
                              }}
                              className="h-4 w-4 rounded border-slate-300 text-blue-600"
                            />
                          )}
                        </Td>
                        <Td className="px-2 align-top">
                          <Link
                            href={`/admin/kontrak/${sid}`}
                            className="font-mono text-xs font-bold text-blue-600 hover:underline"
                          >
                            {s.contract_number}
                          </Link>
                          {del?.bast_number && (
                            <p className="font-mono text-[10.5px] font-semibold text-emerald-700">
                              {del.bast_number}
                            </p>
                          )}
                          {del?.batch_code && (
                            <p className="font-mono text-[10px] text-indigo-600">{del.batch_code}</p>
                          )}
                          {isSuperAdmin && (
                            <div className="mt-0.5">
                              <TenantBadge tenantId={s.tenant_id} />
                            </div>
                          )}
                        </Td>
                        <Td className="px-2 align-top">
                          <p className="text-xs font-bold text-slate-900">{s.consumer_name}</p>
                          <p className="font-mono text-[10.5px] text-slate-500">{s.consumer_phone}</p>
                        </Td>
                        <Td className="px-2 align-top text-xs text-slate-700">
                          {s.collector_name}
                        </Td>
                        <Td className="px-2 align-top">
                          <p className="text-xs font-semibold text-slate-900">{s.package_name}</p>
                          <p className="font-mono text-[10.5px] text-slate-500">
                            {rupiah(s.total_package_price)}
                          </p>
                        </Td>
                        <Td className="px-2 align-top">
                          <Badge tone={s.subscription_status === 'completed' ? 'success' : 'neutral'}>
                            {s.subscription_status === 'completed'
                              ? 'Lunas 100%'
                              : `${payPct}% (${s.paid_installments}/${s.total_installments})`}
                          </Badge>
                        </Td>
                        <Td className="px-2 align-top">
                          {stage === 'delivered' ? (
                            <div>
                              <Badge tone="success">Diterima Konsumen</Badge>
                              <p className="mt-0.5 text-[10.5px] text-slate-500">
                                {del?.recipient_name ?? s.consumer_name} • {tanggalWIB(del?.delivered_at ?? null)}
                              </p>
                            </div>
                          ) : stage === 'handed_to_collector' ? (
                            <Badge tone="info">Di Kolektor (Surat Jalan)</Badge>
                          ) : stage === 'packed' ? (
                            <Badge tone="warning">Siap Kirim (Packing)</Badge>
                          ) : (
                            <Badge tone="neutral">Belum Disiapkan</Badge>
                          )}
                        </Td>
                        <Td className="px-2 align-top text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {!isDelivered && (canCreate || canUpdate) && (
                              <button
                                type="button"
                                onClick={() => void openConfirmModal(s)}
                                title="Konfirmasi Penyerahan Paket (BAST + Potong Stok)"
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                              >
                                <FileCheck2 className="h-3.5 w-3.5" />
                                <span>Serahkan</span>
                              </button>
                            )}
                            {isDelivered && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void openBastModal(s)}
                                  title="Lihat Foto Bukti & Cetak BAST"
                                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  <span>BAST</span>
                                </button>
                                {s.consumer_phone && (
                                  <a
                                    href={buildDeliveryWaLink(s, del)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Kirim Konfirmasi Penyerahan via WA"
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-200 bg-white text-emerald-600 hover:bg-emerald-50"
                                  >
                                    <MessageCircle className="h-3.5 w-3.5" />
                                  </a>
                                )}
                              </>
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

      {/* TAB 2: BATCH SURAT JALAN KOLEKTOR */}
      {tab === 'batches' && (
        <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden print:hidden">
          {batchGroups.length === 0 ? (
            <EmptyState
              icon={<Truck className="h-6 w-6 text-slate-400" />}
              title="Belum ada Batch Surat Jalan Kolektor"
              description="Centang beberapa kontrak di tab Antrian, lalu klik 'Serahkan ke Kolektor (Buat Surat Jalan)' untuk menerbitkan batch distribusi kolektor."
            />
          ) : (
            <Table>
              <Thead>
                <Tr>
                  <Th className="px-3">No. Surat Jalan</Th>
                  <Th className="px-3">Kolektor</Th>
                  <Th className="px-3">Waktu Diserahkan ke Kolektor</Th>
                  <Th className="px-3 text-center">Progres Ke Konsumen</Th>
                  <Th className="px-3 text-right">Aksi</Th>
                </Tr>
              </Thead>
              <Tbody>
                {batchGroups.map((g) => {
                  const done = g.items.filter((x) => x.del.status === 'delivered').length;
                  const total = g.items.length;
                  return (
                    <Tr key={g.batchCode}>
                      <Td className="px-3 font-mono text-xs font-bold text-indigo-700">
                        {g.batchCode}
                      </Td>
                      <Td className="px-3 text-xs font-semibold text-slate-900">
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5 text-blue-600" />
                          {g.collectorName}
                        </span>
                      </Td>
                      <Td className="px-3 text-xs text-slate-600">
                        {tanggalJamWIB(g.handedAt)}
                      </Td>
                      <Td className="px-3 text-center">
                        <Badge tone={done === total ? 'success' : 'info'}>
                          {done} / {total} Diterima Konsumen
                        </Badge>
                      </Td>
                      <Td className="px-3 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setPrintBatchCode(g.batchCode)}
                        >
                          <Printer className="h-3.5 w-3.5 text-slate-600" />
                          Lihat / Cetak Surat Jalan
                        </Button>
                      </Td>
                    </Tr>
                  );
                })}
              </Tbody>
            </Table>
          )}
        </div>
      )}

      {/* MODAL KONFIRMASI PENYERAHAN PAKET (BAST) */}
      <Modal
        open={confirmOpen}
        onClose={() => !confirmSaving && setConfirmOpen(false)}
        maxWidth="xl"
        headerTone="primary"
        title={`Konfirmasi Penyerahan Paket (BAST) — ${confirmSub?.contract_number ?? ''}`}
        subtitle="Verifikasi isi paket, catat penerima, unggah foto bukti serah terima, dan potong stok gudang otomatis."
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={confirmSaving}>
              Batal
            </Button>
            <Button type="submit" form="form-confirm-bast" loading={confirmSaving}>
              <FileCheck2 className="h-4 w-4" />
              Sahkan BAST Penyerahan
            </Button>
          </>
        }
      >
        {confirmSub && (
          <form id="form-confirm-bast" onSubmit={handleConfirmDelivery} className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs">
              <p className="font-bold text-slate-900">
                {confirmSub.consumer_name} — {confirmSub.package_name}
              </p>
              <p className="text-slate-500 mt-0.5">
                Kolektor: <strong>{confirmSub.collector_name}</strong> • Status Bayar:{' '}
                <strong>
                  {confirmSub.subscription_status === 'completed'
                    ? 'Lunas 100%'
                    : `${confirmSub.paid_installments}/${confirmSub.total_installments} cicilan`}
                </strong>
              </p>
            </div>

            {/* Checklist Rincian Barang Paket */}
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="bg-slate-50 px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-600 border-b border-slate-200">
                Checklist Kelengkapan Isi Paket ({confirmItems.length} Item)
              </div>
              {confirmItemsLoading ? (
                <p className="p-3 text-xs text-slate-500">Memuat daftar barang...</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-xs max-h-40 overflow-y-auto">
                  {confirmItems.map((it) => (
                    <li key={it.id} className="flex items-center justify-between px-3 py-2">
                      <span className="font-medium text-slate-800">{it.product_name}</span>
                      <span className="font-mono font-bold text-blue-700">
                        {it.qty} {it.product_unit}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Nama Penerima Fisik"
                tone="tinted"
                required
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
              />
              <Select
                label="Hubungan Penerima"
                tone="tinted"
                value={recipientRelation}
                onChange={(e) => setRecipientRelation(e.target.value)}
                options={[
                  { value: 'Konsumen Ybs', label: 'Konsumen Yang Bersangkutan' },
                  { value: 'Keluarga / Pasangan', label: 'Keluarga / Pasangan Serumah' },
                  { value: 'Kolektor Perwakilan', label: 'Kolektor Perwakilan' },
                  { value: 'Tetangga / Titipan', label: 'Tetangga / Titipan Terkonfirmasi' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Foto Bukti Penyerahan Paket (JPG/PNG/WebP maks 5MB)
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-dashed border-blue-300 bg-blue-50/40 px-3 py-2.5 text-xs text-blue-800 cursor-pointer hover:bg-blue-50">
                <Upload className="h-4 w-4 text-blue-600 shrink-0" />
                <span className="truncate">
                  {proofFile ? proofFile.name : 'Pilih foto penyerahan paket bersama penerima...'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>

            <label className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-950 cursor-pointer">
              <input
                type="checkbox"
                checked={deductStock}
                onChange={(e) => setDeductStock(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-emerald-300 text-emerald-600"
              />
              <span>
                <strong>Potong Persediaan Gudang Otomatis (Kartu Stok)</strong>
                <span className="block text-[11px] text-emerald-800">
                  Mencatat mutasi keluar (<code>delivery_out</code>) sebanyak {confirmItems.length} item
                  sesuai rincian paket di atas (anti potong ganda).
                </span>
              </span>
            </label>

            <Textarea
              label="Catatan Penyerahan (Opsional)"
              tone="tinted"
              rows={2}
              placeholder="Mis: Paket diterima lengkap & dalam kondisi baik..."
              value={deliveryNotes}
              onChange={(e) => setDeliveryNotes(e.target.value)}
            />
          </form>
        )}
      </Modal>

      {/* MODAL DETAIL & CETAK BAST */}
      <Modal
        open={Boolean(bastModalSub)}
        onClose={() => setBastModalSub(null)}
        maxWidth="xl"
        headerTone="primary"
        title={`Berita Acara Serah Terima (BAST) ${bastDel?.bast_number ?? ''}`}
        subtitle={bastModalSub ? `${bastModalSub.contract_number} — ${bastModalSub.consumer_name}` : ''}
        footer={
          <>
            <Button variant="outline" onClick={() => setBastModalSub(null)}>
              Tutup
            </Button>
            <Button onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Cetak BAST
            </Button>
          </>
        }
      >
        {bastModalSub && (
          <div className="space-y-4 text-xs">
            {bastLoading ? (
              <Spinner label="Memuat dokumen BAST..." />
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div>
                    <p className="text-slate-500">No. BAST / Kontrak</p>
                    <p className="font-mono font-bold text-slate-900">
                      {bastDel?.bast_number ?? '-'} / {bastModalSub.contract_number}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Waktu Serah Terima (WIB)</p>
                    <p className="font-semibold text-slate-900">
                      {tanggalJamWIB(bastDel?.delivered_at ?? null)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Konsumen &amp; Penerima Fisik</p>
                    <p className="font-semibold text-slate-900">
                      {bastModalSub.consumer_name} →{' '}
                      <strong>{bastDel?.recipient_name ?? bastModalSub.consumer_name}</strong> (
                      {bastDel?.recipient_relation ?? 'Konsumen Ybs'})
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Kolektor / Stok Gudang</p>
                    <p className="font-semibold text-slate-900">
                      {bastModalSub.collector_name} •{' '}
                      {bastDel?.stock_deducted ? 'Stok Terpotong ✓' : 'Manual'}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-3 py-2 font-bold text-slate-700 border-b border-slate-200">
                    Rincian Barang Paket: {bastModalSub.package_name}
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {bastModalItems.map((it, i) => (
                      <li key={it.id} className="flex justify-between px-3 py-2">
                        <span>
                          {i + 1}. {it.product_name}
                        </span>
                        <span className="font-mono font-bold">
                          {it.qty} {it.product_unit}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                {bastPhotoUrl && (
                  <div className="space-y-1.5">
                    <p className="font-semibold text-slate-700 flex items-center gap-1.5">
                      <Camera className="h-3.5 w-3.5 text-blue-600" />
                      Foto Bukti Penyerahan
                    </p>
                    <img
                      src={bastPhotoUrl}
                      alt="Bukti Serah Terima Paket"
                      className="max-h-72 w-full rounded-xl object-contain bg-slate-50 border border-slate-200"
                    />
                  </div>
                )}

                {bastDel?.delivery_latitude && bastDel?.delivery_longitude && (
                  <a
                    href={`https://www.google.com/maps?q=${bastDel.delivery_latitude},${bastDel.delivery_longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    Lokasi GPS Penyerahan ({bastDel.delivery_latitude.toFixed(5)},{' '}
                    {bastDel.delivery_longitude.toFixed(5)})
                  </a>
                )}
              </>
            )}
          </div>
        )}
      </Modal>

      {/* MODAL REKAP & CETAK BATCH SURAT JALAN KOLEKTOR */}
      <Modal
        open={Boolean(activeBatchPrint)}
        onClose={() => setPrintBatchCode(null)}
        maxWidth="2xl"
        headerTone="primary"
        title={`Surat Jalan Kolektor — ${activeBatchPrint?.batchCode ?? ''}`}
        subtitle={`Rekap penyerahan paket kolektif kepada Kolektor ${activeBatchPrint?.collectorName ?? ''}`}
        footer={
          <>
            <Button variant="outline" onClick={() => setPrintBatchCode(null)}>
              Tutup
            </Button>
            <Button onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Cetak Surat Jalan
            </Button>
          </>
        }
      >
        {activeBatchPrint && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div>
                <p className="text-slate-500">Nomor Surat Jalan</p>
                <p className="font-mono text-sm font-bold text-indigo-700">
                  {activeBatchPrint.batchCode}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Koordinator Lapangan (Kolektor)</p>
                <p className="font-bold text-slate-900">{activeBatchPrint.collectorName}</p>
              </div>
              <div>
                <p className="text-slate-500">Total Paket</p>
                <p className="font-bold text-slate-900">{activeBatchPrint.items.length} Paket</p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-600">
                    <th className="px-3 py-2">No.</th>
                    <th className="px-3 py-2">No. BAST / Kontrak</th>
                    <th className="px-3 py-2">Konsumen</th>
                    <th className="px-3 py-2">Paket</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeBatchPrint.items.map((item, idx) => (
                    <tr key={item.del.id}>
                      <td className="px-3 py-2">{idx + 1}</td>
                      <td className="px-3 py-2 font-mono">
                        <p className="font-bold text-slate-900">{item.del.bast_number}</p>
                        <p className="text-[10.5px] text-slate-500">
                          {item.sub?.contract_number ?? '-'}
                        </p>
                      </td>
                      <td className="px-3 py-2">
                        <p className="font-semibold text-slate-900">
                          {item.sub?.consumer_name ?? '-'}
                        </p>
                        <p className="text-[10.5px] text-slate-500">
                          {item.sub?.consumer_phone ?? ''}
                        </p>
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-800">
                        {item.sub?.package_name ?? '-'}
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={item.del.status === 'delivered' ? 'success' : 'info'}>
                          {item.del.status === 'delivered' ? 'Diterima' : 'Di Kolektor'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
