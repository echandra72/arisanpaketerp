'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Award,
  BarChart3,
  CreditCard,
  Download,
  Package,
  Printer,
  TrendingUp,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchArisanPeriods,
  fetchCollectorRewardSummaries,
  fetchCollectors,
  fetchConsumers,
  fetchPackageBomSummaries,
  fetchPayments,
  fetchPriceImpactByPackage,
  fetchProducts,
  fetchSubscriptionOverviews,
} from '@/lib/queries';
import { exportToCsv, persenLangsung, rupiah, rupiahRingkas } from '@/lib/format';
import type {
  ArisanPeriod,
  Collector,
  Consumer,
  Payment,
  Product,
  VCollectorRewardSummary,
  VPackageBomSummary,
  VPriceImpactByPackage,
  VSubscriptionOverview,
} from '@/lib/types';
import { Button, ErrorBanner, Spinner } from '@/components/ui';
import { useAdminTenant } from '@/components/AdminShell';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { useSupabaseRealtime } from '@/lib/useRealtime';

interface RawInstallmentLite {
  subscription_id: string;
  due_date: string;
  amount_due: number;
}

interface RawSubItemLite {
  subscription_id: string;
  product_id: string;
  product_name: string;
  product_unit: string;
  qty: number;
  locked_unit_cost_price: number;
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const DONUT_COLORS = ['#2563EB', '#38BDF8', '#8B5CF6', '#10B981', '#F59E0B', '#EC4899'];

/**
 * Laporan Manajemen & Analisa Performa Usaha (/admin/laporan)
 * Selaras Lap-Mgmnt.jpeg — 100% data live Supabase (read-only SELECT pada views & tables)
 */
export default function AdminLaporanPage() {
  const { selectedTenantId } = useAdminTenant();
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [subs, setSubs] = React.useState<VSubscriptionOverview[]>([]);
  const [collectors, setCollectors] = React.useState<Collector[]>([]);
  const [consumers, setConsumers] = React.useState<Consumer[]>([]);
  const [rewards, setRewards] = React.useState<VCollectorRewardSummary[]>([]);
  const [payments, setPayments] = React.useState<Payment[]>([]);
  const [periods, setPeriods] = React.useState<ArisanPeriod[]>([]);
  const [priceByPkg, setPriceByPkg] = React.useState<VPriceImpactByPackage[]>([]);
  const [bomSummaries, setBomSummaries] = React.useState<VPackageBomSummary[]>([]);
  const [products, setProducts] = React.useState<Product[]>([]);
  const [installmentsLite, setInstallmentsLite] = React.useState<RawInstallmentLite[]>([]);
  const [subItemsLite, setSubItemsLite] = React.useState<RawSubItemLite[]>([]);

  const [periodFilter, setPeriodFilter] = React.useState('');
  const [hoveredMonth, setHoveredMonth] = React.useState<number | null>(null);
  const [showGuide, setShowGuide] = React.useState(false);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [
        subList,
        colList,
        consList,
        rewList,
        payList,
        perList,
        pricePkgList,
        bomList,
        prodList,
        instRes,
        subItemRes,
      ] = await Promise.all([
        fetchSubscriptionOverviews(supabase),
        fetchCollectors(supabase),
        fetchConsumers(supabase),
        fetchCollectorRewardSummaries(supabase),
        fetchPayments(supabase),
        fetchArisanPeriods(supabase),
        fetchPriceImpactByPackage(supabase),
        fetchPackageBomSummaries(supabase),
        fetchProducts(supabase),
        supabase.from('installments').select('subscription_id, due_date, amount_due').limit(5000),
        supabase
          .from('subscription_items')
          .select('subscription_id, product_id, product_name, product_unit, qty, locked_unit_cost_price')
          .limit(5000),
      ]);

      setSubs(subList);
      setCollectors(colList);
      setConsumers(consList);
      setRewards(rewList);
      setPayments(payList);
      setPeriods(perList);
      setPriceByPkg(pricePkgList);
      setBomSummaries(bomList);
      setProducts(prodList);
      setInstallmentsLite((instRes.data ?? []) as RawInstallmentLite[]);
      setSubItemsLite((subItemRes.data ?? []) as RawSubItemLite[]);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat laporan manajemen.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(
    [
      'subscriptions',
      'installments',
      'payments',
      'collectors',
      'consumers',
      'collector_reward_entries',
      'products',
      'packages',
      'arisan_periods',
    ],
    () => {
      void load(true);
    },
    { debounceMs: 700 }
  );

  React.useEffect(() => {
    setPeriodFilter('');
  }, [selectedTenantId]);

  const scopedPeriods = React.useMemo(
    () => (selectedTenantId ? periods.filter((p) => p.tenant_id === selectedTenantId) : periods),
    [periods, selectedTenantId]
  );

  // Scope contracts by tenant & periodFilter (exclude cancelled)
  const scopedSubs = React.useMemo(
    () =>
      subs.filter(
        (s) =>
          s.subscription_status !== 'cancelled' &&
          (!selectedTenantId || s.tenant_id === selectedTenantId) &&
          (!periodFilter || s.period_id === periodFilter)
      ),
    [subs, selectedTenantId, periodFilter]
  );

  const scopedCollectors = React.useMemo(
    () => (selectedTenantId ? collectors.filter((c) => c.tenant_id === selectedTenantId) : collectors),
    [collectors, selectedTenantId]
  );
  const scopedConsumers = React.useMemo(
    () => (selectedTenantId ? consumers.filter((c) => c.tenant_id === selectedTenantId) : consumers),
    [consumers, selectedTenantId]
  );
  const scopedRewards = React.useMemo(
    () => (selectedTenantId ? rewards.filter((r) => r.tenant_id === selectedTenantId) : rewards),
    [rewards, selectedTenantId]
  );

  const scopedSubIdSet = React.useMemo(
    () => new Set(scopedSubs.map((s) => s.subscription_id).filter(Boolean) as string[]),
    [scopedSubs]
  );

  // KPIs
  const totalContractValue = scopedSubs.reduce((s, r) => s + (r.total_package_price ?? 0), 0);
  const totalCollected = scopedSubs.reduce((s, r) => s + (r.total_principal_paid ?? 0), 0);
  const collectionRate = totalContractValue > 0 ? (totalCollected / totalContractValue) * 100 : 0;

  // Projected Net Margin: use v_price_impact_by_package for unfulfilled, plus estimated margin for delivered
  const scopedPriceByPkg = React.useMemo(
    () =>
      priceByPkg.filter(
        (b) =>
          (!selectedTenantId || b.tenant_id === selectedTenantId) &&
          (!periodFilter || b.period_id === periodFilter)
      ),
    [priceByPkg, selectedTenantId, periodFilter]
  );

  const bomMarginPctMap = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const b of bomSummaries) {
      if (b.package_id) m.set(b.package_id, (b.estimated_net_margin_pct ?? 20) / 100);
    }
    return m;
  }, [bomSummaries]);

  const projectedNetMargin = React.useMemo(() => {
    if (scopedPriceByPkg.length > 0) {
      return scopedPriceByPkg.reduce((s, r) => s + (r.total_projected_live_net_margin ?? 0), 0);
    }
    return scopedSubs.reduce((s, r) => {
      const pct = r.package_id ? (bomMarginPctMap.get(r.package_id) ?? 0.2) : 0.2;
      return s + Math.round((r.total_package_price ?? 0) * pct);
    }, 0);
  }, [scopedPriceByPkg, scopedSubs, bomMarginPctMap]);

  const netMarginRatio = totalContractValue > 0 ? projectedNetMargin / totalContractValue : 0.2;
  const totalRewardCredited = scopedRewards.reduce((s, r) => s + (r.total_credited_reward ?? 0), 0);
  const totalWithdrawable = scopedRewards.reduce((s, r) => s + (r.withdrawable_balance ?? 0), 0);

  // Determine dominant year for 12-month chart
  const chartYear = React.useMemo(() => {
    const years = installmentsLite
      .filter((i) => scopedSubIdSet.has(i.subscription_id))
      .map((i) => Number(i.due_date.slice(0, 4)))
      .filter((y) => Number.isFinite(y));
    if (years.length === 0) return new Date().getFullYear();
    const counts = new Map<number, number>();
    for (const y of years) counts.set(y, (counts.get(y) ?? 0) + 1);
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0][0];
  }, [installmentsLite, scopedSubIdSet]);

  // 12-Month Trend Data (Target vs Realisasi vs Net Margin Accrual)
  const monthlyTrend = React.useMemo(() => {
    const targetByMonth = new Array(12).fill(0);
    const realizedByMonth = new Array(12).fill(0);

    for (const inst of installmentsLite) {
      if (!scopedSubIdSet.has(inst.subscription_id)) continue;
      if (Number(inst.due_date.slice(0, 4)) !== chartYear) continue;
      const mIdx = Number(inst.due_date.slice(5, 7)) - 1;
      if (mIdx >= 0 && mIdx < 12) targetByMonth[mIdx] += inst.amount_due;
    }

    for (const p of payments) {
      if (p.status !== 'verified') continue;
      if (!scopedSubIdSet.has(p.subscription_id)) continue;
      const dt = new Date(p.verified_at ?? p.paid_at);
      if (dt.getFullYear() !== chartYear) continue;
      const mIdx = dt.getMonth();
      if (mIdx >= 0 && mIdx < 12) realizedByMonth[mIdx] += p.amount;
    }

    return MONTH_LABELS.map((label, idx) => {
      const target = targetByMonth[idx];
      const realized = realizedByMonth[idx];
      const marginAccrual = Math.max(0, Math.round(realized * Math.max(0, netMarginRatio)));
      const rate = target > 0 ? Math.min(100, (realized / target) * 100) : realized > 0 ? 100 : 0;
      return { idx, label, target, realized, marginAccrual, rate };
    });
  }, [installmentsLite, payments, scopedSubIdSet, chartYear, netMarginRatio]);

  const maxChartVal = Math.max(
    1,
    ...monthlyTrend.map((m) => Math.max(m.target, m.realized, m.marginAccrual))
  );

  // Donut Chart: Porsi Paket Terjual
  const packageShare = React.useMemo(() => {
    const map = new Map<string, { name: string; count: number; revenue: number }>();
    for (const s of scopedSubs) {
      const key = s.package_id ?? s.package_name ?? 'Lainnya';
      const curr = map.get(key) ?? { name: s.package_name ?? 'Paket', count: 0, revenue: 0 };
      curr.count += 1;
      curr.revenue += s.total_package_price ?? 0;
      map.set(key, curr);
    }
    const list = Array.from(map.values()).sort((a, b) => b.count - a.count);
    const total = list.reduce((s, r) => s + r.count, 0) || 1;
    return list.map((item, idx) => ({
      ...item,
      pct: (item.count / total) * 100,
      color: DONUT_COLORS[idx % DONUT_COLORS.length],
    }));
  }, [scopedSubs]);

  // Metode Bayar breakdown (verified payments)
  const methodBreakdown = React.useMemo(() => {
    const totals = { transfer: 0, cash: 0, qris: 0 };
    const scopedVerified = payments.filter(
      (p) => p.status === 'verified' && scopedSubIdSet.has(p.subscription_id)
    );
    for (const p of scopedVerified) {
      totals[p.payment_method] += p.amount;
    }
    const sum = totals.transfer + totals.cash + totals.qris || 1;
    return [
      { key: 'transfer', label: 'Transfer Bank', amount: totals.transfer, pct: Math.round((totals.transfer / sum) * 100) },
      { key: 'cash', label: 'Tunai', amount: totals.cash, pct: Math.round((totals.cash / sum) * 100) },
      { key: 'qris', label: 'QRIS', amount: totals.qris, pct: Math.round((totals.qris / sum) * 100) },
    ];
  }, [payments, scopedSubIdSet]);

  // Top 5 Collector Performance
  const topCollectors = React.useMemo(() => {
    const rewMap = new Map<string, VCollectorRewardSummary>();
    for (const r of scopedRewards) {
      if (r.collector_id) rewMap.set(r.collector_id, r);
    }
    const consCountMap = new Map<string, number>();
    for (const c of scopedConsumers) {
      consCountMap.set(c.collector_id, (consCountMap.get(c.collector_id) ?? 0) + 1);
    }

    return scopedCollectors
      .map((c) => {
        const mySubs = scopedSubs.filter((s) => s.collector_id === c.id);
        const collected = mySubs.reduce((s, r) => s + (r.total_principal_paid ?? 0), 0);
        const lancar = mySubs.filter(
          (s) => s.subscription_status === 'completed' || (s.max_days_overdue ?? 0) === 0
        ).length;
        const rate = mySubs.length > 0 ? (lancar / mySubs.length) * 100 : 100;
        const rew = rewMap.get(c.id);
        return {
          id: c.id,
          name: c.full_name,
          area: c.address || '-',
          consumerCount: consCountMap.get(c.id) ?? mySubs.length,
          collected,
          rate,
          reward: rew?.total_credited_reward ?? 0,
        };
      })
      .sort((a, b) => b.collected - a.collected)
      .slice(0, 5);
  }, [scopedCollectors, scopedConsumers, scopedSubs, scopedRewards]);

  // Proyeksi Kebutuhan & Pengadaan Sembako
  const procurementRows = React.useMemo(() => {
    const prodMap = new Map<string, Product>();
    for (const p of products) prodMap.set(p.id, p);
    const subStatusMap = new Map<string, string>();
    for (const s of scopedSubs) {
      if (s.subscription_id && s.fulfillment_status) {
        subStatusMap.set(s.subscription_id, s.fulfillment_status);
      }
    }

    const agg = new Map<
      string,
      {
        name: string;
        unit: string;
        totalQty: number;
        readyQty: number;
        lockedCostSum: number;
        liveUnitCost: number;
      }
    >();

    for (const item of subItemsLite) {
      if (!scopedSubIdSet.has(item.subscription_id)) continue;
      const prod = prodMap.get(item.product_id);
      const liveUnit = prod?.current_cost_price ?? item.locked_unit_cost_price;
      const fStatus = subStatusMap.get(item.subscription_id) ?? 'pending';
      const isReady = fStatus === 'procured' || fStatus === 'delivered';

      const curr = agg.get(item.product_id) ?? {
        name: prod?.name ?? item.product_name,
        unit: prod?.unit ?? item.product_unit,
        totalQty: 0,
        readyQty: 0,
        lockedCostSum: 0,
        liveUnitCost: liveUnit,
      };
      curr.totalQty += item.qty;
      if (isReady) curr.readyQty += item.qty;
      curr.lockedCostSum += item.qty * item.locked_unit_cost_price;
      agg.set(item.product_id, curr);
    }

    return Array.from(agg.values())
      .map((r) => {
        const liveTotalCost = r.totalQty * r.liveUnitCost;
        const avgLocked = r.totalQty > 0 ? r.lockedCostSum / r.totalQty : r.liveUnitCost;
        const priceDeltaPct = avgLocked > 0 ? ((r.liveUnitCost - avgLocked) / avgLocked) * 100 : 0;
        const fulfilledPct = r.totalQty > 0 ? Math.round((r.readyQty / r.totalQty) * 100) : 0;
        return { ...r, liveTotalCost, priceDeltaPct, fulfilledPct };
      })
      .sort((a, b) => b.liveTotalCost - a.liveTotalCost)
      .slice(0, 8);
  }, [subItemsLite, products, scopedSubs, scopedSubIdSet]);

  const handleExportReport = () => {
    exportToCsv(
      `laporan-manajemen-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Bagian', 'Nama / Bulan', 'Metrik 1', 'Metrik 2', 'Metrik 3', 'Nominal (Rp)'],
      [
        ['RINGKASAN', 'Total Nilai Kontrak', `${scopedSubs.length} kontrak`, '', '', totalContractValue],
        ['RINGKASAN', 'Realisasi Dana Masuk', persenLangsung(collectionRate), '', '', totalCollected],
        ['RINGKASAN', 'Proyeksi Margin Laba Bersih', persenLangsung(netMarginRatio * 100), '', '', projectedNetMargin],
        ['RINGKASAN', 'Total Reward Kolektor', '', '', '', totalRewardCredited],
        ...monthlyTrend.map((m) => [
          `TREN ${chartYear}`,
          m.label,
          `Target: ${m.target}`,
          `Realisasi: ${m.realized}`,
          `Rate: ${persenLangsung(m.rate)}`,
          m.realized,
        ]),
        ...topCollectors.map((c, idx) => [
          'TOP KOLEKTOR',
          `#${idx + 1} ${c.name}`,
          c.area,
          `${c.consumerCount} Konsumen`,
          `Kelancaran ${persenLangsung(c.rate)}`,
          c.collected,
        ]),
        ...procurementRows.map((p) => [
          'PENGADAAN SEMBAKO',
          p.name,
          `Kebutuhan: ${p.totalQty} ${p.unit}`,
          `Siap: ${p.readyQty} ${p.unit} (${p.fulfilledPct}%)`,
          `Kenaikan: ${p.priceDeltaPct.toFixed(1)}%`,
          p.liveTotalCost,
        ]),
      ]
    );
  };

  if (loading) return <Spinner label="Menyusun laporan manajemen & analitik..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  // SVG Combo Chart coordinates
  const svgW = 720;
  const svgH = 240;
  const padL = 52;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const stepX = plotW / 12;
  const xAt = (i: number) => padL + stepX * i + stepX / 2;
  const yAt = (v: number) => padT + plotH - (v / maxChartVal) * plotH;

  const realizedPath = monthlyTrend
    .map((m, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(m.realized).toFixed(1)}`)
    .join(' ');
  const marginPath = monthlyTrend
    .map((m, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(m.marginAccrual).toFixed(1)}`)
    .join(' ');

  const hoveredPoint = hoveredMonth !== null ? monthlyTrend[hoveredMonth] : null;

  // SVG Donut calculations
  const donutRadius = 46;
  const donutCirc = 2 * Math.PI * donutRadius;
  let cumulativePct = 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Laporan Manajemen &amp; Analisa Performa Usaha
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Analisa proyeksi laba, realisasi setoran, kinerja kolektor, serta kesiapan distribusi paket
            hari raya
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 print:hidden">
          <UsageGuideToggleButton
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
          />
          <Button variant="outline" size="md" onClick={handleExportReport}>
            <Download className="h-4 w-4 text-slate-500" />
            Unduh Laporan Komprehensif
          </Button>
          <Button variant="outline" size="md" onClick={() => window.print()}>
            <Printer className="h-4 w-4 text-slate-500" />
            Cetak PDF
          </Button>
          <select
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs focus:border-blue-500 focus:outline-none"
          >
            <option value="">Filter Periode: Semua Periode ({chartYear})</option>
            {scopedPeriods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="print:hidden">
        <UsageGuideBanner
          open={showGuide}
          onToggle={() => setShowGuide((v) => !v)}
          title="Petunjuk Pemakaian — Laporan Manajemen & Analisa Performa Usaha"
          summary="Ringkasan performa keuangan, tren setoran bulanan, peringkat kolektor terbaik, dan proyeksi kebutuhan belanja sembako"
          steps={[
            <>
              <strong>Filter Periode &amp; Cakupan Tenant:</strong> Gunakan dropdown <strong>Filter Periode</strong> di
              kanan atas untuk memfokuskan seluruh grafik dan angka pada satu periode arisan tertentu (mis.{' '}
              <em>Lebaran 2026</em>). Super Admin juga dapat memilih tenant spesifik melalui pemilih tenant di bilah
              atas.
            </>,
            <>
              <strong>4 Kartu KPI Performa Usaha:</strong> Pantau <em>Total Nilai Paket Terdistribusi</em>,{' '}
              <em>Realisasi Dana Masuk (Collection Rate)</em>, <em>Proyeksi Margin Laba Bersih</em> berdasarkan HPP
              aktual, serta <em>Total Reward Kolektor</em> yang terakumulasi dan siap cair.
            </>,
            <>
              <strong>Grafik Tren Bulanan &amp; Komposisi Paket:</strong> Arahkan kursor pada batang/titik di grafik{' '}
              <em>Target vs Realisasi &amp; Akrual Margin</em> (12 bulan) untuk melihat rincian per bulan. Di sampingnya,
              grafik donut menampilkan porsi penjualan tiap jenis paket dan komposisi metode pembayaran (Transfer, Tunai,
              QRIS).
            </>,
            <>
              <strong>Peringkat Top 5 Kolektor &amp; Kebutuhan Pengadaan Sembako:</strong> Evaluasi kontribusi setoran
              dan tingkat kelancaran (<em>collectibility</em>) kolektor terbaik. Pada tabel{' '}
              <strong>Kebutuhan &amp; Pengadaan Sembako</strong>, cek total kuantitas barang yang perlu dibeli, progres
              barang siap/terkirim, serta persentase kenaikan harga pasar dibanding HPP terkunci.
            </>,
            <>
              <strong>Unduh Laporan &amp; Cetak PDF:</strong> Klik <strong>Unduh Laporan Komprehensif</strong> untuk
              mengunduh seluruh ringkasan, tren bulanan, top kolektor, dan rincian pengadaan dalam format CSV/Excel, atau
              klik <strong>Cetak PDF</strong> untuk mencetak langsung halaman laporan rapi tanpa tombol navigasi.
            </>,
          ]}
          noteLabel="Catatan Penting"
          note={
            <>
              Halaman ini bersifat <strong>hanya baca (read-only)</strong> yang dihitung langsung dari data transaksi
              terverifikasi dan kontrak aktif/lunas (kontrak dibatalkan otomatis dikecualikan agar proyeksi laba tetap
              akurat).
            </>
          }
        />
      </div>

      {/* 4 KPI Cards (Lap-Mgmnt.jpeg) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              <Package className="h-4 w-4 text-slate-400" />
              <span>Total Nilai Paket Terdistribusi</span>
            </div>
            <p className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900 font-mono">
              {rupiah(totalContractValue)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {scopedSubs.length} Kontrak Aktif/Lunas ({scopedConsumers.length} Konsumen)
            </p>
          </div>
          <div className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-400">
            Proyeksi Nilai Total Kontrak
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              <CreditCard className="h-4 w-4 text-blue-600" />
              <span>Realisasi Dana Masuk</span>
            </div>
            <p className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900 font-mono">
              {rupiah(totalCollected)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Collection Rate {persenLangsung(collectionRate)}
            </p>
          </div>
          <div className="mt-3 border-t border-slate-100 pt-2.5 flex items-center justify-between text-[11px]">
            <span className="text-slate-400">Terverifikasi &amp; Masuk Kas</span>
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-600">
              <TrendingUp className="h-3 w-3" />
              {persenLangsung(collectionRate)}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              <BarChart3 className="h-4 w-4 text-emerald-600" />
              <span>Proyeksi Margin Laba Bersih</span>
            </div>
            <p className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900 font-mono">
              {rupiah(projectedNetMargin)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Rata-rata {persenLangsung(netMarginRatio * 100)} setelah HPP live &amp; komisi
            </p>
          </div>
          <div className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-400">
            Estimasi Laba Akhir Periode
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              <Award className="h-4 w-4 text-amber-500" />
              <span>Total Alokasi Reward Kolektor</span>
            </div>
            <p className="mt-2.5 text-2xl font-bold tracking-tight text-slate-900 font-mono">
              {rupiah(totalRewardCredited)}
            </p>
            <p className="mt-1 text-xs text-slate-500">{rupiah(totalWithdrawable)} siap tarik</p>
          </div>
          <div className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-400">
            Ledger Komisi Kolektor (7%)
          </div>
        </div>
      </div>

      {/* Middle Row: Monthly Combo Chart + Donut & Methods */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Tren Realisasi Setoran Bulanan vs Target */}
        <div className="lg:col-span-8 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Tren Realisasi Setoran Bulanan vs Target ({chartYear})
              </h2>
              <p className="text-xs text-slate-500">
                Arahkan kursor pada bulan untuk melihat perbandingan target vs realisasi terverifikasi
              </p>
            </div>
            {hoveredPoint && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
                <span className="font-bold text-slate-900">{hoveredPoint.label} {chartYear}:</span>{' '}
                <span className="text-slate-600">Target {rupiahRingkas(hoveredPoint.target)}</span> •{' '}
                <span className="font-semibold text-blue-600">
                  Realisasi {rupiahRingkas(hoveredPoint.realized)}
                </span>{' '}
                ({persenLangsung(hoveredPoint.rate)})
              </div>
            )}
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full min-w-[540px] h-auto select-none"
              role="img"
              aria-label="Grafik Tren Realisasi Setoran Bulanan vs Target"
            >
              {/* Horizontal Grid Lines & Y-Axis Labels */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const val = Math.round(maxChartVal * frac);
                const y = yAt(val);
                return (
                  <g key={frac}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={svgW - padR}
                      y2={y}
                      stroke="#E2E8F0"
                      strokeDasharray={frac === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padL - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-slate-400 text-[10px] font-mono"
                    >
                      {val === 0 ? '0' : rupiahRingkas(val).replace('Rp ', '')}
                    </text>
                  </g>
                );
              })}

              {/* Target Bars */}
              {monthlyTrend.map((m, i) => {
                const barW = Math.min(26, stepX * 0.52);
                const x = xAt(i) - barW / 2;
                const y = yAt(m.target);
                const h = Math.max(2, padT + plotH - y);
                const isHov = hoveredMonth === i;
                return (
                  <g
                    key={m.label}
                    onMouseEnter={() => setHoveredMonth(i)}
                    onMouseLeave={() => setHoveredMonth(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={x}
                      y={m.target > 0 ? y : padT + plotH - 2}
                      width={barW}
                      height={m.target > 0 ? h : 2}
                      rx={5}
                      fill={isHov ? '#BFDBFE' : '#DBEAFE'}
                    />
                    <text
                      x={xAt(i)}
                      y={svgH - 8}
                      textAnchor="middle"
                      className={`text-[10.5px] ${isHov ? 'fill-blue-700 font-bold' : 'fill-slate-500'}`}
                    >
                      {m.label}
                    </text>
                  </g>
                );
              })}

              {/* Line 1: Realisasi Dana Masuk (Royal Blue) */}
              <path
                d={realizedPath}
                fill="none"
                stroke="#2563EB"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Line 2: Net Margin Accrual (Violet) */}
              <path
                d={marginPath}
                fill="none"
                stroke="#8B5CF6"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Nodes */}
              {monthlyTrend.map((m, i) => (
                <g
                  key={`pts-${m.label}`}
                  onMouseEnter={() => setHoveredMonth(i)}
                  onMouseLeave={() => setHoveredMonth(null)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={xAt(i)}
                    cy={yAt(m.realized)}
                    r={hoveredMonth === i ? 5 : 3.5}
                    fill="#2563EB"
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                  <circle
                    cx={xAt(i)}
                    cy={yAt(m.marginAccrual)}
                    r={hoveredMonth === i ? 4.5 : 3}
                    fill="#8B5CF6"
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                </g>
              ))}
            </svg>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-5 text-xs text-slate-600">
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-sm bg-blue-200" />
              Target Collection
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
              Realisasi Dana Masuk
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-violet-500" />
              Net Margin Accrual
            </span>
          </div>
        </div>

        {/* Right: Porsi Paket Terjual & Metode Setoran */}
        <div className="lg:col-span-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs flex flex-col justify-between gap-5">
          <div>
            <h2 className="text-base font-bold text-slate-900">Porsi Paket Terjual &amp; Metode Setoran</h2>
            <p className="mt-1 text-xs font-semibold text-slate-500">Paket Terlaris</p>

            {packageShare.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">Belum ada penjualan paket.</p>
            ) : (
              <div className="mt-3 flex items-center gap-4">
                <svg viewBox="0 0 120 120" className="h-28 w-28 shrink-0 -rotate-90">
                  <circle cx="60" cy="60" r={donutRadius} fill="none" stroke="#F1F5F9" strokeWidth="18" />
                  {packageShare.map((seg) => {
                    const segLen = (seg.pct / 100) * donutCirc;
                    const offset = -(cumulativePct / 100) * donutCirc;
                    cumulativePct += seg.pct;
                    return (
                      <circle
                        key={seg.name}
                        cx="60"
                        cy="60"
                        r={donutRadius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="18"
                        strokeDasharray={`${segLen} ${donutCirc}`}
                        strokeDashoffset={offset}
                      />
                    );
                  })}
                </svg>
                <div className="flex-1 min-w-0 space-y-2">
                  {packageShare.slice(0, 5).map((seg) => (
                    <div key={seg.name} className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: seg.color }}
                        />
                        <span className="truncate text-slate-700 font-medium">{seg.name}</span>
                      </span>
                      <span className="font-mono font-bold text-slate-900 shrink-0">
                        {persenLangsung(seg.pct)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 pt-4 space-y-3">
            <p className="text-xs font-semibold text-slate-700">Metode Bayar (Setoran Terverifikasi)</p>
            <div className="grid grid-cols-3 gap-3">
              {methodBreakdown.map((m) => (
                <div key={m.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-600 truncate">{m.label}</span>
                    <span className="font-bold text-slate-900">{m.pct}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-blue-600"
                      style={{ width: `${Math.max(m.pct, m.amount > 0 ? 6 : 0)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Row: Top 5 Collectors + Procurement Stock Projection */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Peringkat Performa Kolektor (Top 5 Collection) */}
        <div className="lg:col-span-6 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-bold text-slate-900">
              Peringkat Performa Kolektor (Top 5 Collection)
            </h2>
            <Link
              href="/admin/kolektor"
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              Semua Kolektor →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 pr-3">Peringkat</th>
                  <th className="py-2.5 pr-3">Nama Kolektor</th>
                  <th className="py-2.5 pr-3">Area</th>
                  <th className="py-2.5 pr-3 text-center">Konsumen</th>
                  <th className="py-2.5 pr-3 text-right">Total Setoran</th>
                  <th className="py-2.5 pr-3 text-center">Tingkat Kelancaran</th>
                  <th className="py-2.5 text-right">Reward 7%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topCollectors.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      Belum ada data performa kolektor.
                    </td>
                  </tr>
                ) : (
                  topCollectors.map((c, idx) => (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-3 font-mono font-bold text-slate-500">#{idx + 1}</td>
                      <td className="py-3 pr-3 font-semibold text-slate-900">{c.name}</td>
                      <td className="py-3 pr-3 text-slate-600 max-w-[110px] truncate">{c.area}</td>
                      <td className="py-3 pr-3 text-center font-medium text-slate-700">
                        {c.consumerCount}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono font-semibold text-slate-900">
                        {rupiah(c.collected)}
                      </td>
                      <td className="py-3 pr-3 text-center">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            c.rate >= 95
                              ? 'bg-emerald-50 text-emerald-700'
                              : c.rate >= 90
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {persenLangsung(c.rate)} (
                          {c.rate >= 95 ? 'Sangat Lancar' : c.rate >= 90 ? 'Lancar' : 'Perlu Perhatian'})
                        </span>
                      </td>
                      <td className="py-3 text-right font-mono font-semibold text-slate-800">
                        {rupiah(c.reward)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Proyeksi Kebutuhan & Pengadaan Sembako */}
        <div className="lg:col-span-6 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-bold text-slate-900">
              Proyeksi Kebutuhan &amp; Pengadaan Sembako
            </h2>
            <Link
              href="/admin/analisa-harga"
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              Analisa HPP Live →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 pr-3">Komoditas</th>
                  <th className="py-2.5 pr-3 text-right">Kebutuhan Total</th>
                  <th className="py-2.5 pr-3 text-right">Siap / Kirim</th>
                  <th className="py-2.5 pr-3 text-center">Status Pengadaan</th>
                  <th className="py-2.5 pr-3 text-right">Kenaikan Harga</th>
                  <th className="py-2.5 text-right">Estimasi Biaya</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {procurementRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      Belum ada kontrak paket aktif untuk proyeksi kebutuhan barang.
                    </td>
                  </tr>
                ) : (
                  procurementRows.map((p) => (
                    <tr key={p.name} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-3 font-semibold text-slate-900">{p.name}</td>
                      <td className="py-3 pr-3 text-right font-mono text-slate-700">
                        {p.totalQty} {p.unit}
                      </td>
                      <td className="py-3 pr-3 text-right font-mono text-slate-600">
                        {p.readyQty} {p.unit}
                      </td>
                      <td className="py-3 pr-3 text-center">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            p.fulfilledPct >= 80
                              ? 'bg-emerald-50 text-emerald-700'
                              : p.fulfilledPct >= 50
                                ? 'bg-blue-50 text-blue-700'
                                : p.fulfilledPct > 0
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {p.fulfilledPct}% Terpenuhi
                        </span>
                      </td>
                      <td
                        className={`py-3 pr-3 text-right font-mono font-semibold ${
                          p.priceDeltaPct > 0.05
                            ? 'text-rose-600'
                            : p.priceDeltaPct < -0.05
                              ? 'text-emerald-600'
                              : 'text-slate-400'
                        }`}
                      >
                        {p.priceDeltaPct > 0.05
                          ? `+${p.priceDeltaPct.toFixed(1)}%`
                          : p.priceDeltaPct < -0.05
                            ? `${p.priceDeltaPct.toFixed(1)}%`
                            : '0%'}
                      </td>
                      <td className="py-3 text-right font-mono font-semibold text-slate-900">
                        {rupiah(p.liveTotalCost)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
