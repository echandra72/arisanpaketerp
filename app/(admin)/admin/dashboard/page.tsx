'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CreditCard,
  Download,
  FileText,
  Gift,
  Plus,
  Search,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchAgingSummary,
  fetchAppSettings,
  fetchArisanPeriods,
  fetchCollectorRewardSummaries,
  fetchPackageBomSummaries,
  fetchPayments,
  fetchPriceImpactAnalysis,
  fetchProductPriceHistory,
  fetchProducts,
  fetchSubscriptionOverviews,
} from '@/lib/queries';
import { exportToCsv, persenLangsung, rupiah, tanggalWIB } from '@/lib/format';
import { buildWaReminderLink } from '@/lib/wa';
import type {
  AppSettings,
  ArisanPeriod,
  Product,
  ProductPriceHistory,
  VAgingSummaryByTenant,
  VCollectorRewardSummary,
  VPackageBomSummary,
  VPriceImpactAnalysis,
  VSubscriptionOverview,
} from '@/lib/types';
import {
  Button,
  Card,
  CardBody,
  ErrorBanner,
  Pagination,
  Spinner,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from '@/components/ui';
import { AgingBadge } from '@/components/AgingBadge';
import { TenantBadge, useAdminTenant } from '@/components/AdminShell';
import { DashboardPriceMarginPanel } from '@/components/DashboardPriceMarginPanel';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { useSupabaseRealtime } from '@/lib/useRealtime';

type AgingFilterTab = 'all' | 'Belum Jatuh Tempo' | '1-30 Hari' | '31-60 Hari' | '>60 Hari (Macet)';

/**
 * Dashboard & Analisa Aging Tagihan (/admin/dashboard) — selaras Dashboard.jpeg
 * Sumber data: v_aging_summary_by_tenant, v_subscription_overview, v_collector_reward_summary, payments, app_settings, arisan_periods
 */
export default function AdminDashboardPage() {
  const { isSuperAdmin, selectedTenantId } = useAdminTenant();
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [aging, setAging] = React.useState<VAgingSummaryByTenant[]>([]);
  const [subs, setSubs] = React.useState<VSubscriptionOverview[]>([]);
  const [rewards, setRewards] = React.useState<VCollectorRewardSummary[]>([]);
  const [verifiedPayments, setVerifiedPayments] = React.useState<{ id: string; tenant_id: string }[]>([]);
  const [settingsList, setSettingsList] = React.useState<AppSettings[]>([]);
  const [periods, setPeriods] = React.useState<ArisanPeriod[]>([]);
  const [products, setProducts] = React.useState<Product[]>([]);
  const [priceHistory, setPriceHistory] = React.useState<ProductPriceHistory[]>([]);
  const [priceImpacts, setPriceImpacts] = React.useState<VPriceImpactAnalysis[]>([]);
  const [bomSummaries, setBomSummaries] = React.useState<VPackageBomSummary[]>([]);

  // Filter & Pagination
  const [bucketTab, setBucketTab] = React.useState<AgingFilterTab>('all');
  const [periodFilter, setPeriodFilter] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);
  const [showGuide, setShowGuide] = React.useState(false);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [ag, subList, rew, verPays, settList, perList, prodList, histList, impactList, bomList] =
        await Promise.all([
          fetchAgingSummary(supabase),
          fetchSubscriptionOverviews(supabase),
          fetchCollectorRewardSummaries(supabase),
          fetchPayments(supabase, { status: 'verified' }),
          fetchAppSettings(supabase),
          fetchArisanPeriods(supabase),
          fetchProducts(supabase),
          fetchProductPriceHistory(supabase, undefined, 500),
          fetchPriceImpactAnalysis(supabase),
          fetchPackageBomSummaries(supabase),
        ]);
      setAging(ag);
      setSubs(subList);
      setRewards(rew);
      setVerifiedPayments(verPays.map((p) => ({ id: p.id, tenant_id: p.tenant_id })));
      setSettingsList(settList);
      setPeriods(perList);
      setProducts(prodList);
      setPriceHistory(histList);
      setPriceImpacts(impactList);
      setBomSummaries(bomList);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat dashboard.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(
    [
      'payments',
      'installments',
      'subscriptions',
      'collector_reward_entries',
      'reward_payouts',
      'arisan_periods',
      'products',
      'product_price_history',
      'packages',
      'package_items',
      'app_settings',
    ],
    () => {
      void load(true);
    }
  );

  React.useEffect(() => {
    setPage(1);
  }, [bucketTab, periodFilter, search, selectedTenantId, pageSize]);

  React.useEffect(() => {
    setPeriodFilter('');
  }, [selectedTenantId]);

  const scopedSubs = React.useMemo(
    () => (selectedTenantId ? subs.filter((s) => s.tenant_id === selectedTenantId) : subs),
    [subs, selectedTenantId]
  );
  const scopedAging = React.useMemo(
    () => (selectedTenantId ? aging.filter((a) => a.tenant_id === selectedTenantId) : aging),
    [aging, selectedTenantId]
  );
  const scopedRewards = React.useMemo(
    () => (selectedTenantId ? rewards.filter((r) => r.tenant_id === selectedTenantId) : rewards),
    [rewards, selectedTenantId]
  );
  const scopedPeriods = React.useMemo(
    () => (selectedTenantId ? periods.filter((p) => p.tenant_id === selectedTenantId) : periods),
    [periods, selectedTenantId]
  );
  const scopedProducts = React.useMemo(
    () => (selectedTenantId ? products.filter((p) => p.tenant_id === selectedTenantId) : products),
    [products, selectedTenantId]
  );
  const scopedPriceHistory = React.useMemo(
    () =>
      selectedTenantId
        ? priceHistory.filter((h) => h.tenant_id === selectedTenantId)
        : priceHistory,
    [priceHistory, selectedTenantId]
  );
  const scopedPriceImpacts = React.useMemo(
    () =>
      selectedTenantId
        ? priceImpacts.filter((i) => i.tenant_id === selectedTenantId)
        : priceImpacts,
    [priceImpacts, selectedTenantId]
  );
  const scopedBomSummaries = React.useMemo(
    () =>
      selectedTenantId
        ? bomSummaries.filter((b) => b.tenant_id === selectedTenantId)
        : bomSummaries,
    [bomSummaries, selectedTenantId]
  );
  const settings = React.useMemo(
    () =>
      (selectedTenantId
        ? settingsList.find((s) => s.tenant_id === selectedTenantId)
        : settingsList[0]) ?? settingsList[0] ?? null,
    [settingsList, selectedTenantId]
  );
  const verifiedCount = React.useMemo(
    () =>
      selectedTenantId
        ? verifiedPayments.filter((p) => p.tenant_id === selectedTenantId).length
        : verifiedPayments.length,
    [verifiedPayments, selectedTenantId]
  );

  // KPI Metrics (100% dari DB live, ter-scope per tenant bila dipilih Super Admin)
  const totalCollected = scopedSubs.reduce((s, r) => s + (r.total_principal_paid ?? 0), 0);
  const totalContractValue = scopedSubs.reduce((s, r) => s + (r.total_package_price ?? 0), 0);
  const collectionPct = totalContractValue > 0 ? (totalCollected / totalContractValue) * 100 : 0;
  const totalPiutangAktif = scopedAging.reduce((s, r) => s + (r.total_remaining_principal ?? 0), 0);
  const macetRows = scopedAging.filter((r) => r.aging_bucket === '>60 Hari (Macet)');
  const totalMacet = macetRows.reduce((s, r) => s + (r.total_outstanding ?? 0), 0);
  const macetSubsCount = scopedSubs.filter(
    (s) => s.subscription_status === 'active' && (s.max_days_overdue ?? 0) > 60
  ).length;
  const totalRewardSiapCair = scopedRewards.reduce((s, r) => s + (r.withdrawable_balance ?? 0), 0);

  // Bucket categorization per contract
  const getContractBucket = (s: VSubscriptionOverview): AgingFilterTab => {
    const d = s.max_days_overdue ?? 0;
    if (s.subscription_status === 'completed' || d <= 0) return 'Belum Jatuh Tempo';
    if (d <= 30) return '1-30 Hari';
    if (d <= 60) return '31-60 Hari';
    return '>60 Hari (Macet)';
  };

  const tabCounts = React.useMemo(() => {
    const c = {
      all: 0,
      'Belum Jatuh Tempo': 0,
      '1-30 Hari': 0,
      '31-60 Hari': 0,
      '>60 Hari (Macet)': 0,
    };
    for (const s of scopedSubs) {
      if (periodFilter && s.period_id !== periodFilter) continue;
      c.all++;
      c[getContractBucket(s)]++;
    }
    return c;
  }, [scopedSubs, periodFilter]);

  const filteredSubs = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedSubs.filter((s) => {
      if (periodFilter && s.period_id !== periodFilter) return false;
      if (bucketTab !== 'all' && getContractBucket(s) !== bucketTab) return false;
      if (q) {
        const hay = `${s.contract_number ?? ''} ${s.consumer_name ?? ''} ${s.collector_name ?? ''} ${s.package_name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedSubs, periodFilter, bucketTab, search]);

  const pagedSubs = React.useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredSubs.slice(start, start + pageSize);
  }, [filteredSubs, page, pageSize]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExport = () => {
    exportToCsv(
      'dashboard-aging-tagihan.csv',
      ['No. Kontrak', 'Konsumen', 'Kolektor', 'Paket', 'Progres Bulan', 'Jatuh Tempo', 'Sisa Tagihan', 'Denda', 'Status'],
      filteredSubs.map((s) => [
        s.contract_number,
        s.consumer_name,
        s.collector_name,
        s.package_name,
        `Bulan ${s.paid_installments ?? 0}/${s.total_installments ?? s.tenor_months ?? 12}`,
        tanggalWIB(s.next_due_date),
        s.total_remaining_principal ?? 0,
        s.total_late_fee_due ?? 0,
        s.contract_aging_status,
      ])
    );
  };

  if (loading) return <Spinner label="Memuat dashboard & analisa aging..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Dashboard &amp; Analisa Aging Tagihan
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Manajemen Tabungan Paket Sembako &amp; Pemantauan Piutang Real-Time (WIB)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <UsageGuideToggleButton
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
          />
          <Button variant="outline" onClick={handleExport}>
            <Download className="h-4 w-4 text-emerald-600" />
            Export Excel
          </Button>
          <Link href="/admin/paket">
            <Button variant="primary">
              <Plus className="h-4 w-4" />
              Tambah Paket
            </Button>
          </Link>
        </div>
      </div>

      <UsageGuideBanner
        open={showGuide}
        onToggle={() => setShowGuide((v) => !v)}
        title="Petunjuk Pemakaian — Dashboard & Analisa Aging Tagihan"
        summary="Ringkasan kesehatan kas, tren harga barang vs margin pasca-reward, dan pemantauan piutang secara real-time"
        steps={[
          <>
            <strong>4 Kartu KPI Utama (Paling Atas):</strong> Pantau <em>Dana Terkumpul</em> (total setoran pokok
            terverifikasi), <em>Piutang Aktif</em>, <em>Tagihan Macet (&gt;60 Hari)</em>, dan{' '}
            <em>Reward Siap Cair</em>. Seluruh angka diperbarui otomatis secara real-time setiap ada transaksi baru.
          </>,
          <>
            <strong>Panel Tren Harga Barang &amp; Analisa Margin vs Bunga Bank:</strong> Pantau pergerakan harga
            barang secara <em>Global (Indeks)</em> maupun <em>Per Barang</em>. Anda dapat langsung menekan{' '}
            <strong>+ Catat Harga</strong> dari panel ini, serta menyesuaikan acuan <em>Bunga Bank/Tahun (%)</em> dan{' '}
            <em>Tenor</em> lalu klik <strong>Simpan Acuan</strong> untuk memastikan margin bersih pasca-reward kolektor
            (7%) tetap lebih menguntungkan dibanding bunga simpanan bank.
          </>,
          <>
            <strong>Tab Kategori Aging &amp; Filter Periode:</strong> Klik tab pill (<em>Semua</em>,{' '}
            <em>Belum Jatuh Tempo</em>, <em>1–30 Hari</em>, <em>31–60 Hari</em>, atau <em>&gt;60 Hari Macet</em>),
            filter periode paket, atau kolom pencarian untuk menyaring daftar kontrak yang butuh tindak lanjut segera.
          </>,
          <>
            <strong>Aksi Cepat &amp; Export Excel:</strong> Klik nomor kontrak/ikon detail untuk membuka Kartu Cicilan
            lengkap, gunakan tombol <strong>WA</strong> untuk mengirim pengingat tagihan langsung ke WhatsApp konsumen,
            atau klik <strong>Export Excel</strong> (format CSV) untuk mengunduh daftar aging sesuai filter aktif.
          </>,
        ]}
        noteLabel="Catatan Penting"
        note={
          <>
            Bagi <strong>Super Admin</strong>, gunakan pemilih <strong>Tenant</strong> di bilah atas layar untuk melihat
            ringkasan spesifik satu tenant atau biarkan pada <em>Semua Tenant</em> untuk gabungan nasional. Perhitungan
            hari terlambat dan denda menggunakan zona waktu <strong>WIB (Asia/Jakarta)</strong>.
          </>
        }
      />

      {/* 4 KPI Cards persis Dashboard.jpeg */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* KPI 1: Dana Terkumpul */}
        <Card className="hover:border-slate-300 transition-colors">
          <CardBody className="p-5 flex flex-col justify-between h-full">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                Dana Terkumpul <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <CreditCard className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
              {rupiah(totalCollected)}
            </p>
            <div className="mt-3 flex items-end justify-between gap-2">
              <div className="space-y-1.5">
                <span className="inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  {persenLangsung(collectionPct)} tercapai
                </span>
                <p className="text-xs text-slate-500">{verifiedCount} Setoran Terverifikasi</p>
              </div>
              <svg viewBox="0 0 64 24" className="h-6 w-16 text-emerald-500 shrink-0" fill="none">
                <path
                  d="M2 20 L16 14 L28 17 L44 8 L62 4"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </CardBody>
        </Card>

        {/* KPI 2: Piutang Aktif (Berjalan) */}
        <Card className="hover:border-slate-300 transition-colors">
          <CardBody className="p-5 flex flex-col justify-between h-full">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Piutang Aktif (Berjalan)</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                <FileText className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
              {rupiah(totalPiutangAktif)}
            </p>
            <div className="mt-4 flex items-end justify-between gap-2">
              <p className="text-xs text-slate-500">10–12 Bulan Tenor Cicilan</p>
              <svg viewBox="0 0 64 24" className="h-6 w-16 text-blue-600 shrink-0" fill="none">
                <path
                  d="M2 19 L18 13 L32 15 L48 9 L62 5"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </CardBody>
        </Card>

        {/* KPI 3: Macet (>60 Hr) — Tinted Rose Card */}
        <Card className="border-rose-200/90 bg-rose-50/60">
          <CardBody className="p-5 flex flex-col justify-between h-full">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">Macet (&gt;60 Hr)</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                <AlertTriangle className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-rose-600 tabular-nums">
              {rupiah(totalMacet)}
            </p>
            <div className="mt-4 flex items-center justify-between gap-2">
              <span className="inline-block rounded-full border border-rose-200 bg-white/80 px-2.5 py-0.5 text-[11px] font-semibold text-rose-600">
                Tunggakan Berat ({macetSubsCount} Konsumen)
              </span>
              <AlertTriangle className="h-4 w-4 text-rose-500 shrink-0" />
            </div>
          </CardBody>
        </Card>

        {/* KPI 4: Reward Kolektor Siap Cair */}
        <Card className="hover:border-slate-300 transition-colors">
          <CardBody className="p-5 flex flex-col justify-between h-full">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Reward Kolektor Siap Cair</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
                <Gift className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
              {rupiah(totalRewardSiapCair)}
            </p>
            <div className="mt-3 space-y-1.5">
              <p className="text-xs text-slate-500">Kolektor Siap Tarik ({scopedRewards.length} kolektor)</p>
              <span className="inline-block rounded-full bg-violet-50 px-2.5 py-0.5 text-[11px] font-semibold text-violet-700">
                Komisi dari nominal terbayar
              </span>
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Panel Grafik Tren Harga Barang (Global & Per Barang) + Analisa Margin Pasca-Reward 7% vs Bunga Bank */}
      <DashboardPriceMarginPanel
        products={scopedProducts}
        priceHistory={scopedPriceHistory}
        priceImpacts={scopedPriceImpacts}
        bomSummaries={scopedBomSummaries}
        subscriptions={scopedSubs}
        settings={settings}
        onDataUpdated={() => {
          void load(true);
        }}
      />

      {/* Main Aging Table Card */}
      <Card>
        <div className="p-5 pb-4 space-y-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Analisa Aging Tagihan &amp; Cicilan Konsumen
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pemantauan umur piutang cicilan per kolektor dan konsumen (sumber: v_subscription_overview)
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Aging Pill Tabs */}
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: `Semua (${tabCounts.all})`, tone: 'blue' },
                  { id: 'Belum Jatuh Tempo', label: `Belum Jatuh Tempo (${tabCounts['Belum Jatuh Tempo']})`, tone: 'slate' },
                  { id: '1-30 Hari', label: `1-30 Hari (${tabCounts['1-30 Hari']})`, tone: 'sky' },
                  { id: '31-60 Hari', label: `31-60 Hari (${tabCounts['31-60 Hari']})`, tone: 'amber' },
                  { id: '>60 Hari (Macet)', label: `>60 Hr Macet (${tabCounts['>60 Hari (Macet)']})`, tone: 'rose' },
                ] as const
              ).map((t) => {
                const active = bucketTab === t.id;
                const activeStyles =
                  t.tone === 'rose'
                    ? 'border-rose-400 bg-rose-50 text-rose-700 ring-1 ring-rose-300'
                    : t.tone === 'amber'
                      ? 'border-amber-400 bg-amber-50 text-amber-800 ring-1 ring-amber-300'
                      : t.tone === 'sky'
                        ? 'border-blue-400 bg-blue-50 text-blue-700 ring-1 ring-blue-300'
                        : 'border-blue-600 bg-blue-50 text-blue-700 ring-1 ring-blue-400';
                const idleStyles =
                  t.tone === 'rose'
                    ? 'border-rose-200 bg-rose-50/50 text-rose-600 hover:bg-rose-50'
                    : t.tone === 'amber'
                      ? 'border-amber-200 bg-amber-50/50 text-amber-700 hover:bg-amber-50'
                      : t.tone === 'sky'
                        ? 'border-blue-200 bg-blue-50/40 text-blue-600 hover:bg-blue-50'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50';

                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setBucketTab(t.id)}
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                      active ? activeStyles : idleStyles
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Right controls: Periode + Search */}
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
              >
                <option value="">Semua Periode</option>
                {scopedPeriods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search..."
                  className="h-9 w-48 rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        <Table>
          <Thead>
            <Tr>
              <Th className="w-10">
                <input
                  type="checkbox"
                  aria-label="Pilih semua"
                  checked={pagedSubs.length > 0 && pagedSubs.every((s) => s.subscription_id && selectedIds.has(s.subscription_id))}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedIds(new Set(pagedSubs.map((s) => s.subscription_id ?? '').filter(Boolean)));
                    } else {
                      setSelectedIds(new Set());
                    }
                  }}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
              </Th>
              <Th>Kontrak &amp; Konsumen</Th>
              <Th>Kolektor</Th>
              <Th>Paket &amp; Progres</Th>
              <Th>Jatuh Tempo</Th>
              <Th align="right">Sisa Tagihan</Th>
              <Th>Status</Th>
              <Th align="right">Aksi</Th>
            </Tr>
          </Thead>
          <Tbody>
            {pagedSubs.length === 0 ? (
              <Tr>
                <Td colSpan={8} align="center" className="py-12 text-xs text-slate-500">
                  Tidak ada kontrak pada filter aging ini.
                </Td>
              </Tr>
            ) : (
              pagedSubs.map((s) => {
                const sid = s.subscription_id ?? '';
                const checked = selectedIds.has(sid);
                const overdue = (s.max_days_overdue ?? 0) > 0;
                const statusLabel =
                  s.subscription_status === 'completed'
                    ? 'Lunas'
                    : (s.max_days_overdue ?? 0) > 60
                      ? 'Macet (>60 Hr)'
                      : overdue
                        ? `Terlambat ${s.max_days_overdue} Hr`
                        : 'Belum Jatuh Tempo';
                const waHref = s.consumer_phone
                  ? buildWaReminderLink({
                      phone: s.consumer_phone,
                      template:
                        overdue && settings?.wa_overdue_template
                          ? settings.wa_overdue_template
                          : settings?.wa_reminder_template ??
                            'Halo {nama_konsumen}, pengingat cicilan paket {nama_paket} sebesar Rp {nominal_tagihan}.',
                      namaKonsumen: s.consumer_name ?? '',
                      noKontrak: s.contract_number ?? '',
                      cicilanKe: (s.paid_installments ?? 0) + 1,
                      tenor: s.tenor_months ?? 12,
                      namaPaket: s.package_name ?? '',
                      periode: periods.find((p) => p.id === s.period_id)?.name ?? '',
                      nominalTagihan: s.total_remaining_principal ?? 0,
                      nominalDenda: s.total_late_fee_due ?? 0,
                      jatuhTempo: s.next_due_date ?? '',
                      hariTelat: s.max_days_overdue ?? 0,
                      totalTagihan: (s.total_remaining_principal ?? 0) + (s.total_late_fee_due ?? 0),
                      sisaTagihan: s.total_remaining_principal ?? 0,
                      namaKolektor: s.collector_name ?? '',
                      customVariables: settings?.wa_custom_variables,
                    })
                  : null;

                return (
                  <Tr key={sid} className={checked ? 'bg-blue-50/40' : ''}>
                    <Td>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(sid)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                    </Td>
                    <Td>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">
                          {s.contract_number}
                        </span>
                        <span className="font-semibold text-slate-900">{s.consumer_name}</span>
                      </div>
                      {isSuperAdmin && (
                        <div className="mt-0.5">
                          <TenantBadge tenantId={s.tenant_id} />
                        </div>
                      )}
                    </Td>
                    <Td className="text-slate-700">{s.collector_name}</Td>
                    <Td>
                      <p className="font-medium text-slate-800">{s.package_name}</p>
                      <p className="text-[11px] text-slate-500">
                        Bln {String(s.paid_installments ?? 0).padStart(2, '0')}/
                        {s.total_installments ?? s.tenor_months}
                      </p>
                    </Td>
                    <Td className="text-slate-600">{tanggalWIB(s.next_due_date)}</Td>
                    <Td align="right" className="font-mono font-semibold text-slate-900 tabular-nums">
                      {rupiah((s.total_remaining_principal ?? 0) + (s.total_late_fee_due ?? 0))}
                    </Td>
                    <Td>
                      <AgingBadge bucket={statusLabel} />
                    </Td>
                    <Td align="right" className="text-xs font-medium">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/admin/kontrak/${sid}`}
                          className="text-blue-600 hover:text-blue-800 hover:underline"
                        >
                          Detail
                        </Link>
                        {waHref && s.subscription_status === 'active' && (
                          <>
                            <span className="text-slate-300">•</span>
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-emerald-700 hover:text-emerald-900 hover:underline"
                            >
                              WA
                            </a>
                          </>
                        )}
                      </div>
                    </Td>
                  </Tr>
                );
              })
            )}
          </Tbody>
        </Table>

        <Pagination
          page={page}
          pageSize={pageSize}
          total={filteredSubs.length}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </Card>
    </div>
  );
}
