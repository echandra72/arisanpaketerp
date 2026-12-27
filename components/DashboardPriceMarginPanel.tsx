'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Landmark,
  Plus,
  Save,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { persenLangsung, rupiah, rupiahRingkas, tanggalJamWIB, tanggalWIB } from '@/lib/format';
import type {
  AppSettings,
  Product,
  ProductPriceHistory,
  VPackageBomSummary,
  VPriceImpactAnalysis,
  VSubscriptionOverview,
} from '@/lib/types';
import { Badge, Button, Card, CardBody, useToast } from '@/components/ui';
import { RecordPriceModal } from '@/components/RecordPriceModal';

interface ChartPoint {
  id: string;
  ts: number;
  dateLabel: string;
  fullDate: string;
  costValue: number;
  sellValue: number;
  indexPct: number;
  deltaFromStartPct: number;
  reason: string;
  productLabel?: string;
}

/**
 * Panel Analitik Eksekutif Dashboard Admin:
 * 1. Grafik Tren Riwayat Harga Barang — Mode Global (Indeks Rata-rata HPP) & Per Barang Tertentu
 * 2. Analisa Potensi Margin Bersih Live (Pasca-Reward Kolektor 7%) vs Bunga Simpanan Bank
 */
export function DashboardPriceMarginPanel({
  products,
  priceHistory,
  priceImpacts,
  bomSummaries,
  subscriptions,
  settings,
  onDataUpdated,
}: {
  products: Product[];
  priceHistory: ProductPriceHistory[];
  priceImpacts: VPriceImpactAnalysis[];
  bomSummaries: VPackageBomSummary[];
  subscriptions: VSubscriptionOverview[];
  settings: AppSettings | null;
  onDataUpdated: () => void;
}) {
  const toast = useToast();
  const [selectedProductId, setSelectedProductId] = React.useState<string>('global');
  const [hoverIdx, setHoverIdx] = React.useState<number | null>(null);
  const [recordOpen, setRecordOpen] = React.useState(false);

  // Acuan Bunga Bank (% / tahun) — default dari app_settings.bank_interest_rate_annual (5%)
  const dbBankPct = Number(((settings?.bank_interest_rate_annual ?? 0.05) * 100).toFixed(2));
  const [bankRateStr, setBankRateStr] = React.useState<string>(String(dbBankPct));
  const [savingBankRate, setSavingBankRate] = React.useState(false);
  const [tenorOverride, setTenorOverride] = React.useState<'auto' | 10 | 11 | 12>('auto');

  React.useEffect(() => {
    setBankRateStr(String(dbBankPct));
  }, [dbBankPct]);

  // Reset pilihan barang bila filter tenant berubah dan barang tsb tidak ada di daftar
  React.useEffect(() => {
    if (
      selectedProductId !== 'global' &&
      !products.some((p) => p.id === selectedProductId)
    ) {
      setSelectedProductId('global');
    }
    setHoverIdx(null);
  }, [products, selectedProductId]);

  const productMap = React.useMemo(() => {
    const m = new Map<string, Product>();
    for (const p of products) m.set(p.id, p);
    return m;
  }, [products]);

  // =========================================================================
  // 1. BANGUN DATA GRAFIK TREN HARGA (GLOBAL vs PER BARANG)
  // =========================================================================
  const chartData = React.useMemo<{
    points: ChartPoint[];
    startCost: number;
    latestCost: number;
    latestSell: number;
    changePct: number;
    changeRp: number;
    recordCount: number;
  }>(() => {
    const prodIds = new Set(products.map((p) => p.id));
    const scopedHist = priceHistory
      .filter((h) => prodIds.has(h.product_id))
      .sort((a, b) => new Date(a.changed_at).getTime() - new Date(b.changed_at).getTime());

    if (selectedProductId === 'global') {
      if (products.length === 0) {
        return {
          points: [],
          startCost: 0,
          latestCost: 0,
          latestSell: 0,
          changePct: 0,
          changeRp: 0,
          recordCount: 0,
        };
      }

      // Cari harga awal masing-masing produk dari histori terlama (atau harga saat ini jika belum ada histori)
      const runningCost = new Map<string, number>();
      const runningSell = new Map<string, number>();
      const firstSeenCost = new Map<string, number>();
      const firstSeenSell = new Map<string, number>();

      for (const h of scopedHist) {
        if (!firstSeenCost.has(h.product_id)) {
          firstSeenCost.set(h.product_id, h.old_cost_price ?? h.new_cost_price);
          firstSeenSell.set(h.product_id, h.old_sell_price ?? h.new_sell_price);
        }
      }
      for (const p of products) {
        runningCost.set(p.id, firstSeenCost.get(p.id) ?? p.current_cost_price);
        runningSell.set(p.id, firstSeenSell.get(p.id) ?? p.estimated_sell_price);
      }

      const avgMap = (m: Map<string, number>) => {
        if (m.size === 0) return 0;
        let sum = 0;
        for (const v of m.values()) sum += v;
        return Math.round(sum / m.size);
      };

      const baselineCost = avgMap(runningCost);
      const pts: ChartPoint[] = [];

      if (scopedHist.length === 0) {
        const now = Date.now();
        const curCost = avgMap(runningCost);
        const curSell = avgMap(runningSell);
        pts.push({
          id: 'init',
          ts: now,
          dateLabel: tanggalWIB(new Date(now).toISOString()),
          fullDate: tanggalJamWIB(new Date(now).toISOString()),
          costValue: curCost,
          sellValue: curSell,
          indexPct: 100,
          deltaFromStartPct: 0,
          reason: 'Harga acuan saat ini (belum ada catatan perubahan)',
        });
      } else {
        for (const h of scopedHist) {
          runningCost.set(h.product_id, h.new_cost_price);
          runningSell.set(h.product_id, h.new_sell_price);
          const avgC = avgMap(runningCost);
          const avgS = avgMap(runningSell);
          const deltaPct = baselineCost > 0 ? ((avgC - baselineCost) / baselineCost) * 100 : 0;
          const prod = productMap.get(h.product_id);
          pts.push({
            id: h.id,
            ts: new Date(h.changed_at).getTime(),
            dateLabel: tanggalWIB(h.changed_at).replace(/\s\d{4}$/, ''),
            fullDate: tanggalJamWIB(h.changed_at),
            costValue: avgC,
            sellValue: avgS,
            indexPct: 100 + deltaPct,
            deltaFromStartPct: deltaPct,
            reason: h.reason || 'Perubahan harga barang',
            productLabel: prod ? `${prod.sku} • ${prod.name}` : undefined,
          });
        }
      }

      // Pastikan grafik minimal punya 2 titik agar garis tren terlihat jelas
      if (pts.length === 1) {
        const only = pts[0];
        pts.push({
          ...only,
          id: `${only.id}-now`,
          dateLabel: 'Saat Ini',
          fullDate: 'Harga Live Saat Ini',
        });
      }

      const startCost = pts[0]?.costValue ?? 0;
      const latestCost = pts[pts.length - 1]?.costValue ?? 0;
      const latestSell = pts[pts.length - 1]?.sellValue ?? 0;
      const changeRp = latestCost - startCost;
      const changePct = startCost > 0 ? (changeRp / startCost) * 100 : 0;

      return {
        points: pts.slice(-24),
        startCost,
        latestCost,
        latestSell,
        changePct,
        changeRp,
        recordCount: scopedHist.length,
      };
    }

    // Mode Per Barang Tertentu
    const prod = productMap.get(selectedProductId);
    const pHist = scopedHist.filter((h) => h.product_id === selectedProductId);
    const pts: ChartPoint[] = [];

    if (pHist.length === 0 && prod) {
      const nowIso = new Date().toISOString();
      pts.push(
        {
          id: 'base',
          ts: Date.now(),
          dateLabel: 'Awal',
          fullDate: tanggalJamWIB(prod.created_at),
          costValue: prod.current_cost_price,
          sellValue: prod.estimated_sell_price,
          indexPct: 100,
          deltaFromStartPct: 0,
          reason: 'Harga awal master barang',
        },
        {
          id: 'now',
          ts: Date.now(),
          dateLabel: 'Saat Ini',
          fullDate: tanggalJamWIB(nowIso),
          costValue: prod.current_cost_price,
          sellValue: prod.estimated_sell_price,
          indexPct: 100,
          deltaFromStartPct: 0,
          reason: 'Harga live saat ini',
        }
      );
    } else {
      const startRef = pHist[0]?.new_cost_price ?? prod?.current_cost_price ?? 0;
      for (const h of pHist) {
        const deltaPct = startRef > 0 ? ((h.new_cost_price - startRef) / startRef) * 100 : 0;
        pts.push({
          id: h.id,
          ts: new Date(h.changed_at).getTime(),
          dateLabel: tanggalWIB(h.changed_at).replace(/\s\d{4}$/, ''),
          fullDate: tanggalJamWIB(h.changed_at),
          costValue: h.new_cost_price,
          sellValue: h.new_sell_price,
          indexPct: 100 + deltaPct,
          deltaFromStartPct: deltaPct,
          reason: h.reason || 'Pembaruan harga',
        });
      }
      if (pts.length === 1) {
        const only = pts[0];
        pts.push({
          ...only,
          id: `${only.id}-now`,
          dateLabel: 'Saat Ini',
          fullDate: 'Harga Live Saat Ini',
        });
      }
    }

    const startCost = pts[0]?.costValue ?? 0;
    const latestCost = pts[pts.length - 1]?.costValue ?? prod?.current_cost_price ?? 0;
    const latestSell = pts[pts.length - 1]?.sellValue ?? prod?.estimated_sell_price ?? 0;
    const changeRp = latestCost - startCost;
    const changePct = startCost > 0 ? (changeRp / startCost) * 100 : 0;

    return {
      points: pts.slice(-24),
      startCost,
      latestCost,
      latestSell,
      changePct,
      changeRp,
      recordCount: pHist.length,
    };
  }, [products, priceHistory, selectedProductId, productMap]);

  // =========================================================================
  // 2. KALKULASI MARGIN BERSIH LIVE (PASCA-REWARD 7%) vs BUNGA SIMPANAN BANK
  // =========================================================================
  const marginComparison = React.useMemo(() => {
    const bankAnnualPct = Math.max(0, Math.min(50, Number(bankRateStr.replace(',', '.')) || 0));
    const bankAnnualRatio = bankAnnualPct / 100;

    // Hitung rata-rata tenor dari kontrak aktif / lunas
    const activeSubs = subscriptions.filter(
      (s) => s.subscription_status === 'active' || s.subscription_status === 'completed'
    );
    const avgContractTenor =
      activeSubs.length > 0
        ? Math.round(
            activeSubs.reduce((acc, s) => acc + (s.tenor_months ?? 12), 0) / activeSubs.length
          )
        : 12;
    const tenorMonths = tenorOverride === 'auto' ? avgContractTenor || 12 : tenorOverride;

    const hasLiveContracts = priceImpacts.length > 0;
    let totalRevenue = 0;
    let totalLockedHpp = 0;
    let totalLiveHpp = 0;
    let totalReward = 0;
    let netMarginLive = 0;
    let negativeCount = 0;

    if (hasLiveContracts) {
      for (const r of priceImpacts) {
        totalRevenue += r.total_package_price ?? 0;
        totalLockedHpp += r.locked_hpp_total ?? 0;
        totalLiveHpp += r.live_hpp_total ?? 0;
        totalReward += r.expected_reward_amount ?? 0;
        netMarginLive += r.projected_live_net_margin ?? 0;
        if (r.is_margin_negative) negativeCount++;
      }
    } else {
      // Fallback simulasi katalog paket aktif bila belum ada kontrak berjalan
      const activeBoms = bomSummaries.filter((b) => b.is_active);
      for (const b of activeBoms) {
        totalRevenue += b.package_sell_price ?? 0;
        totalLockedHpp += b.total_live_hpp ?? 0;
        totalLiveHpp += b.total_live_hpp ?? 0;
        totalReward += b.estimated_reward_allocation ?? 0;
        netMarginLive += b.estimated_net_margin ?? 0;
        if ((b.estimated_net_margin ?? 0) < 0) negativeCount++;
      }
    }

    const hppDelta = totalLiveHpp - totalLockedHpp;
    const rewardPctOfRev =
      totalRevenue > 0
        ? (totalReward / totalRevenue) * 100
        : (settings?.default_reward_rate ?? 0.07) * 100;
    const marginPctOfRev = totalRevenue > 0 ? (netMarginLive / totalRevenue) * 100 : 0;
    const roiOnHppPct = totalLiveHpp > 0 ? (netMarginLive / totalLiveHpp) * 100 : 0;

    // Tolok ukur bunga simpanan bank konservatif (basis modal penuh HPP Live selama tenor T bulan)
    const bankTenorRatio = bankAnnualRatio * (tenorMonths / 12);
    const bankTenorPct = bankTenorRatio * 100;
    const bankBenchmarkRp = Math.round(totalLiveHpp * bankTenorRatio);

    const spreadRp = netMarginLive - bankBenchmarkRp;
    const spreadPct = roiOnHppPct - bankTenorPct;

    let status: 'outperform' | 'below_bank' | 'negative' | 'empty' = 'empty';
    if (totalRevenue > 0) {
      if (netMarginLive <= 0) status = 'negative';
      else if (spreadRp > 0) status = 'outperform';
      else status = 'below_bank';
    }

    return {
      hasLiveContracts,
      basisCount: hasLiveContracts
        ? priceImpacts.length
        : bomSummaries.filter((b) => b.is_active).length,
      tenorMonths,
      bankAnnualPct,
      bankTenorPct,
      totalRevenue,
      totalLockedHpp,
      totalLiveHpp,
      hppDelta,
      totalReward,
      rewardPctOfRev,
      netMarginLive,
      marginPctOfRev,
      roiOnHppPct,
      bankBenchmarkRp,
      spreadRp,
      spreadPct,
      negativeCount,
      status,
    };
  }, [priceImpacts, bomSummaries, subscriptions, settings, bankRateStr, tenorOverride]);

  const handleSaveBankRate = async () => {
    if (!settings?.tenant_id) {
      toast.error('Pengaturan tenant tidak ditemukan');
      return;
    }
    const parsed = Number(bankRateStr.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 50) {
      toast.error('Acuan bunga bank tidak valid', 'Masukkan nilai antara 0% sampai 50% per tahun.');
      return;
    }
    setSavingBankRate(true);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('app_settings')
        .update({ bank_interest_rate_annual: Number((parsed / 100).toFixed(4)) })
        .eq('tenant_id', settings.tenant_id);
      if (error) throw new Error(error.message);
      toast.success(
        'Acuan bunga bank tersimpan',
        `Tolok ukur kini ${parsed.toFixed(2)}% per tahun.`
      );
      onDataUpdated();
    } catch (err) {
      toast.error(
        'Gagal menyimpan acuan bunga bank',
        err instanceof Error ? err.message : 'Terjadi kesalahan.'
      );
    } finally {
      setSavingBankRate(false);
    }
  };

  // =========================================================================
  // 3. GEOMETRI SVG GRAFIK TREN
  // =========================================================================
  const svgW = 580;
  const svgH = 205;
  const padL = 62;
  const padR = 18;
  const padT = 16;
  const padB = 28;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const points = chartData.points;
  const showSellLine = selectedProductId !== 'global';

  const allValues = points.flatMap((p) =>
    showSellLine ? [p.costValue, p.sellValue] : [p.costValue]
  );
  const rawMin = allValues.length > 0 ? Math.min(...allValues) : 0;
  const rawMax = allValues.length > 0 ? Math.max(...allValues) : 100000;
  const spreadVal = Math.max(rawMax - rawMin, Math.round(rawMax * 0.12) || 10000);
  const yMin = Math.max(0, Math.floor((rawMin - spreadVal * 0.25) / 1000) * 1000);
  const yMax = Math.ceil((rawMax + spreadVal * 0.25) / 1000) * 1000 || 100000;

  const getX = (i: number) =>
    points.length <= 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
  const getY = (val: number) =>
    padT + plotH - ((val - yMin) / Math.max(1, yMax - yMin)) * plotH;

  const costPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(p.costValue).toFixed(1)}`)
    .join(' ');
  const costAreaPath =
    points.length > 0
      ? `${costPath} L ${getX(points.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${getX(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';
  const sellPath =
    showSellLine && points.length > 0
      ? points
          .map(
            (p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(p.sellValue).toFixed(1)}`
          )
          .join(' ')
      : '';

  const activePoint =
    hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : points[points.length - 1] ?? null;

  const recentLogs = React.useMemo(() => {
    const prodIds = new Set(products.map((p) => p.id));
    return priceHistory
      .filter(
        (h) =>
          prodIds.has(h.product_id) &&
          (selectedProductId === 'global' || h.product_id === selectedProductId)
      )
      .slice(0, 3);
  }, [priceHistory, products, selectedProductId]);

  const maxBarPct = Math.max(
    1,
    Math.abs(marginComparison.roiOnHppPct),
    marginComparison.bankTenorPct
  );

  const selectedProductObj =
    selectedProductId !== 'global' ? productMap.get(selectedProductId) ?? null : null;

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-stretch">
      {/* KIRI (7 kolom): GRAFIK TREN HARGA BARANG (GLOBAL & PER BARANG) */}
      <Card className="xl:col-span-7 flex flex-col">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">
                Tren Riwayat Harga Barang
              </h2>
              <Badge tone="info">
                {selectedProductId === 'global' ? 'Global' : selectedProductObj?.sku ?? 'Per Barang'}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {selectedProductId === 'global'
                ? `Pergerakan rata-rata harga modal (HPP) dari ${products.length} barang terdaftar`
                : `Riwayat Harga Modal (HPP) vs Estimasi Jual — ${selectedProductObj?.name ?? ''}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Pilih cakupan grafik harga barang"
              value={selectedProductId}
              onChange={(e) => {
                setSelectedProductId(e.target.value);
                setHoverIdx(null);
              }}
              className="h-9 max-w-[230px] rounded-xl border border-blue-200 bg-blue-50/70 px-3 text-xs font-semibold text-blue-950 focus:border-blue-500 focus:bg-white focus:outline-none cursor-pointer"
            >
              <option value="global">
                🌐 Global — Semua Barang ({products.length} Item)
              </option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} — {p.name} ({rupiahRingkas(p.current_cost_price)})
                </option>
              ))}
            </select>

            <Button
              size="sm"
              variant="primary"
              onClick={() => setRecordOpen(true)}
              disabled={products.length === 0}
            >
              <Plus className="h-3.5 w-3.5" />
              Catat Harga
            </Button>
          </div>
        </div>

        <CardBody className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
          {/* 4 Mini Metric Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2">
              <p className="text-[10.5px] font-medium text-slate-500">
                {selectedProductId === 'global' ? 'Rata-rata Awal' : 'Modal Awal'}
              </p>
              <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-slate-800 tabular-nums">
                {rupiah(chartData.startCost)}
              </p>
            </div>
            <div className="rounded-xl border border-blue-200/80 bg-blue-50/60 px-3 py-2">
              <p className="text-[10.5px] font-medium text-blue-700">
                {selectedProductId === 'global' ? 'Rata-rata Live' : 'Modal Live'}
              </p>
              <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-blue-950 tabular-nums">
                {rupiah(chartData.latestCost)}
              </p>
            </div>
            <div
              className={`rounded-xl border px-3 py-2 ${
                chartData.changeRp > 0
                  ? 'border-amber-200/80 bg-amber-50/60'
                  : chartData.changeRp < 0
                    ? 'border-emerald-200/80 bg-emerald-50/60'
                    : 'border-slate-200/80 bg-slate-50/70'
              }`}
            >
              <p className="text-[10.5px] font-medium text-slate-600">Perubahan HPP</p>
              <p
                className={`mt-0.5 font-mono text-xs sm:text-sm font-bold tabular-nums flex items-center gap-1 ${
                  chartData.changeRp > 0
                    ? 'text-amber-800'
                    : chartData.changeRp < 0
                      ? 'text-emerald-700'
                      : 'text-slate-600'
                }`}
              >
                {chartData.changeRp > 0 ? (
                  <TrendingUp className="h-3.5 w-3.5 shrink-0" />
                ) : chartData.changeRp < 0 ? (
                  <TrendingDown className="h-3.5 w-3.5 shrink-0" />
                ) : null}
                <span>
                  {chartData.changePct > 0 ? '+' : ''}
                  {persenLangsung(chartData.changePct)}
                </span>
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2">
              <p className="text-[10.5px] font-medium text-slate-500">
                {selectedProductId === 'global' ? 'Catatan Riwayat' : 'Estimasi Jual'}
              </p>
              <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-emerald-700 tabular-nums">
                {selectedProductId === 'global'
                  ? `${chartData.recordCount} Log`
                  : rupiah(chartData.latestSell)}
              </p>
            </div>
          </div>

          {/* SVG Interactive Line/Area Chart */}
          <div className="rounded-2xl border border-slate-200/80 bg-gradient-to-b from-white to-slate-50/50 p-3 space-y-2">
            {points.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                Belum ada data barang. Tambahkan barang di menu Master Barang untuk melihat tren harga.
              </div>
            ) : (
              <>
                {/* Interactive Point Detail Strip */}
                {activePoint && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900 px-3 py-2 text-[11px] text-white">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
                      <span className="font-semibold text-blue-300">{activePoint.fullDate}</span>
                      {activePoint.productLabel && (
                        <span className="text-slate-300 truncate max-w-[200px]">
                          • {activePoint.productLabel}
                        </span>
                      )}
                      <span className="text-slate-400 truncate max-w-[240px]">
                        ({activePoint.reason})
                      </span>
                    </div>
                    <div className="flex items-center gap-3 font-mono shrink-0">
                      <span>
                        HPP: <strong className="text-sky-300">{rupiah(activePoint.costValue)}</strong>
                      </span>
                      {showSellLine && (
                        <span>
                          Jual:{' '}
                          <strong className="text-emerald-300">
                            {rupiah(activePoint.sellValue)}
                          </strong>
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <svg
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  className="w-full h-auto overflow-visible select-none"
                  role="img"
                  aria-label="Grafik tren riwayat harga barang"
                >
                  <defs>
                    <linearGradient id="dashPriceGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#2563EB" stopOpacity="0.22" />
                      <stop offset="100%" stopColor="#2563EB" stopOpacity="0.01" />
                    </linearGradient>
                  </defs>

                  {/* 4 Horizontal Gridlines + Y-axis labels */}
                  {[0, 1, 2, 3].map((step) => {
                    const ratio = step / 3;
                    const y = padT + ratio * plotH;
                    const val = Math.round(yMax - ratio * (yMax - yMin));
                    return (
                      <g key={step}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={svgW - padR}
                          y2={y}
                          stroke="#E2E8F0"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={padL - 8}
                          y={y + 3.5}
                          textAnchor="end"
                          className="fill-slate-400 text-[9.5px] font-mono"
                        >
                          {rupiahRingkas(val)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Area under HPP line */}
                  {costAreaPath && <path d={costAreaPath} fill="url(#dashPriceGrad)" />}

                  {/* Sell Price Dashed Line (mode per barang) */}
                  {sellPath && (
                    <path
                      d={sellPath}
                      fill="none"
                      stroke="#10B981"
                      strokeWidth="2"
                      strokeDasharray="5 4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* HPP / Cost Solid Line */}
                  {costPath && (
                    <path
                      d={costPath}
                      fill="none"
                      stroke="#2563EB"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* Interactive Data Dots & X-axis labels */}
                  {points.map((pt, i) => {
                    const cx = getX(i);
                    const cy = getY(pt.costValue);
                    const isActive =
                      hoverIdx === i || (hoverIdx === null && i === points.length - 1);
                    const showXLabel =
                      points.length <= 6 ||
                      i === 0 ||
                      i === points.length - 1 ||
                      i % Math.ceil(points.length / 5) === 0;
                    return (
                      <g
                        key={pt.id}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoverIdx(i)}
                        onClick={() => setHoverIdx(i)}
                      >
                        {showSellLine && (
                          <circle
                            cx={cx}
                            cy={getY(pt.sellValue)}
                            r={isActive ? 4 : 2.5}
                            fill="#10B981"
                            stroke="#FFFFFF"
                            strokeWidth="1.5"
                          />
                        )}
                        <circle
                          cx={cx}
                          cy={cy}
                          r={isActive ? 5.5 : 3.5}
                          fill={isActive ? '#1D4ED8' : '#2563EB'}
                          stroke="#FFFFFF"
                          strokeWidth="2"
                        />
                        {/* Hit area lebar agar mudah di-hover */}
                        <rect
                          x={cx - 12}
                          y={padT}
                          width={24}
                          height={plotH}
                          fill="transparent"
                        />
                        {showXLabel && (
                          <text
                            x={cx}
                            y={svgH - 6}
                            textAnchor={
                              i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'
                            }
                            className="fill-slate-400 text-[9.5px]"
                          >
                            {pt.dateLabel}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>

                {/* Legend */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                  <div className="flex items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-4 rounded-full bg-blue-600" />
                      {selectedProductId === 'global'
                        ? 'Rata-rata Harga Modal (HPP) Global'
                        : 'Harga Modal (HPP)'}
                    </span>
                    {showSellLine && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-0.5 w-4 border-t-2 border-dashed border-emerald-500" />
                        Estimasi Harga Jual
                      </span>
                    )}
                  </div>
                  <Link
                    href="/admin/master-barang"
                    className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline"
                  >
                    Kelola Master Barang <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              </>
            )}
          </div>

          {/* 3 Log Perubahan Harga Terbaru */}
          {recentLogs.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Pencatatan Harga Terbaru
              </p>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-white">
                {recentLogs.map((h) => {
                  const prod = productMap.get(h.product_id);
                  const d =
                    h.old_cost_price !== null ? h.new_cost_price - h.old_cost_price : 0;
                  return (
                    <div
                      key={h.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 truncate">
                          {prod ? `${prod.name} (${prod.sku})` : 'Barang'}
                        </p>
                        <p className="text-[10.5px] text-slate-500 truncate">
                          {tanggalJamWIB(h.changed_at)} • {h.reason || 'Pembaruan harga'}
                        </p>
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <p className="text-xs font-bold text-slate-900">
                          {h.old_cost_price !== null
                            ? `${rupiah(h.old_cost_price)} → ${rupiah(h.new_cost_price)}`
                            : rupiah(h.new_cost_price)}
                        </p>
                        {d !== 0 && (
                          <p
                            className={`text-[10.5px] font-semibold ${
                              d > 0 ? 'text-amber-700' : 'text-emerald-700'
                            }`}
                          >
                            {d > 0 ? `+${rupiah(d)}` : rupiah(d)}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </CardBody>
      </Card>

      {/* KANAN (5 kolom): ANALISA MARGIN BERSIH PASCA-REWARD 7% vs BUNGA SIMPANAN BANK */}
      <Card className="xl:col-span-5 flex flex-col">
        <div className="border-b border-slate-100 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Margin Pasca-Reward 7% vs Bunga Bank
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Uji kelayakan profit bersih dengan HPP live terbaru dibandingkan bunga simpanan bank
              </p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Landmark className="h-4 w-4" />
            </span>
          </div>

          {/* Kontrol Acuan Bunga Bank & Tenor */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200/80 bg-blue-50/50 px-3 py-2">
            <div className="flex items-center gap-1.5 text-xs">
              <label htmlFor="bank-rate-input" className="font-semibold text-blue-950 whitespace-nowrap">
                Bunga Bank:
              </label>
              <input
                id="bank-rate-input"
                type="number"
                step="0.25"
                min="0"
                max="50"
                value={bankRateStr}
                onChange={(e) => setBankRateStr(e.target.value)}
                className="h-7 w-16 rounded-lg border border-blue-300 bg-white px-2 text-right font-mono text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <span className="text-[11px] font-medium text-blue-900">%/thn</span>
              {settings && Number(bankRateStr.replace(',', '.')) !== dbBankPct && (
                <button
                  type="button"
                  onClick={handleSaveBankRate}
                  disabled={savingBankRate}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2 py-1 text-[10.5px] font-semibold text-white hover:bg-blue-700 cursor-pointer disabled:opacity-50"
                  title="Simpan acuan bunga bank ke Pengaturan Tenant"
                >
                  <Save className="h-3 w-3" />
                  {savingBankRate ? '...' : 'Simpan'}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 text-[10.5px]">
              {(['auto', 10, 11, 12] as const).map((t) => (
                <button
                  key={String(t)}
                  type="button"
                  onClick={() => setTenorOverride(t)}
                  className={`rounded-md px-2 py-0.5 font-semibold cursor-pointer transition-colors ${
                    tenorOverride === t
                      ? 'bg-blue-600 text-white'
                      : 'bg-white text-slate-600 hover:bg-blue-100'
                  }`}
                >
                  {t === 'auto' ? `Auto (${marginComparison.tenorMonths} Bln)` : `${t} Bln`}
                </button>
              ))}
            </div>
          </div>
        </div>

        <CardBody className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
          {/* Status Verdict Banner */}
          {marginComparison.status === 'outperform' && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 text-xs text-emerald-950">
              <div className="flex items-center gap-2 font-bold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>MARGIN POSITIF &amp; UNGGUL DI ATAS BUNGA BANK</span>
              </div>
              <p className="mt-1 leading-relaxed text-emerald-900/90">
                Walau sudah dipotong reward kolektor ({persenLangsung(marginComparison.rewardPctOfRev)}),
                imbal hasil bersih live (<strong>{persenLangsung(marginComparison.roiOnHppPct)}</strong>)
                unggul{' '}
                <strong className="font-mono">
                  +{persenLangsung(marginComparison.spreadPct)} (+{rupiah(marginComparison.spreadRp)})
                </strong>{' '}
                di atas bunga bank {marginComparison.bankAnnualPct}%/thn.
              </p>
            </div>
          )}

          {marginComparison.status === 'below_bank' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-950">
              <div className="flex items-center gap-2 font-bold text-amber-800">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>POSITIF, NAMUN DI BAWAH BUNGA BANK</span>
              </div>
              <p className="mt-1 leading-relaxed text-amber-900/90">
                Margin pasca-reward masih positif (<strong>{rupiah(marginComparison.netMarginLive)}</strong>),
                tetapi ROI (<strong>{persenLangsung(marginComparison.roiOnHppPct)}</strong>) lebih rendah{' '}
                <strong className="font-mono">{rupiah(marginComparison.spreadRp)}</strong> dibanding
                bunga bank. Pertimbangkan penyesuaian harga paket periode baru.
              </p>
            </div>
          )}

          {marginComparison.status === 'negative' && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-3.5 text-xs text-rose-950">
              <div className="flex items-center gap-2 font-bold text-rose-700">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                <span>PERINGATAN: MARGIN NEGATIF PASCA-REWARD!</span>
              </div>
              <p className="mt-1 leading-relaxed text-rose-900/90">
                Kenaikan harga barang live membuat margin bersih menjadi{' '}
                <strong className="font-mono">{rupiah(marginComparison.netMarginLive)}</strong> setelah
                potongan reward kolektor. Segera tinjau supplier atau harga paket baru.
              </p>
            </div>
          )}

          {marginComparison.status === 'empty' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
              Belum ada kontrak aktif atau paket aktif untuk dihitung marginnya.
            </div>
          )}

          {/* Waterfall Rincian Potensi Keuntungan Live */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200/70 pb-1.5">
              <span className="font-bold text-slate-800">Rincian Potensi Profit Live</span>
              <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-semibold text-blue-700 ring-1 ring-blue-200">
                {marginComparison.hasLiveContracts
                  ? `${marginComparison.basisCount} Kontrak Belum Kirim`
                  : `Simulasi ${marginComparison.basisCount} Paket Aktif`}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-slate-600">Total Nilai Kontrak (Omzet)</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {rupiah(marginComparison.totalRevenue)}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-slate-600">
                (-) HPP Live Terbaru
                {marginComparison.hppDelta !== 0 && (
                  <span
                    className={`ml-1 text-[10.5px] font-semibold ${
                      marginComparison.hppDelta > 0 ? 'text-rose-600' : 'text-emerald-700'
                    }`}
                  >
                    ({marginComparison.hppDelta > 0 ? '+' : ''}
                    {rupiahRingkas(marginComparison.hppDelta)} vs Awal)
                  </span>
                )}
              </span>
              <span className="font-mono text-slate-800 tabular-nums">
                -{rupiah(marginComparison.totalLiveHpp)}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-slate-600">
                (-) Alokasi Reward Kolektor ({persenLangsung(marginComparison.rewardPctOfRev)})
              </span>
              <span className="font-mono text-violet-700 font-medium tabular-nums">
                -{rupiah(marginComparison.totalReward)}
              </span>
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 pt-2">
              <div>
                <p className="font-bold text-slate-900">(=) Potensi Margin Bersih Live</p>
                <p className="text-[10.5px] text-slate-500">
                  {persenLangsung(marginComparison.marginPctOfRev)} dari Omzet • ROI{' '}
                  <strong>{persenLangsung(marginComparison.roiOnHppPct)}</strong> atas Modal HPP
                </p>
              </div>
              <span
                className={`font-mono text-sm font-bold tabular-nums ${
                  marginComparison.netMarginLive < 0 ? 'text-rose-600' : 'text-emerald-700'
                }`}
              >
                {rupiah(marginComparison.netMarginLive)}
              </span>
            </div>
          </div>

          {/* Visual Bar Perbandingan: Arisan Paket vs Simpanan Bank */}
          <div className="space-y-2.5 text-xs">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Perbandingan Imbal Hasil (Tenor {marginComparison.tenorMonths} Bulan)
            </p>

            {/* Bar 1: Arisan Paket */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">
                  Arisan Paket (Pasca-Reward)
                </span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    marginComparison.netMarginLive < 0 ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {persenLangsung(marginComparison.roiOnHppPct)} ({rupiah(marginComparison.netMarginLive)})
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    marginComparison.netMarginLive < 0 ? 'bg-rose-500' : 'bg-emerald-500'
                  }`}
                  style={{
                    width: `${Math.min(100, Math.max(4, (Math.abs(marginComparison.roiOnHppPct) / maxBarPct) * 100))}%`,
                  }}
                />
              </div>
            </div>

            {/* Bar 2: Bunga Simpanan Bank */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-600">
                  Simpanan Bank ({marginComparison.bankAnnualPct}% p.a.)
                </span>
                <span className="font-mono font-semibold text-blue-700 tabular-nums">
                  {persenLangsung(marginComparison.bankTenorPct)} ({rupiah(marginComparison.bankBenchmarkRp)})
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-blue-500 transition-all duration-300"
                  style={{
                    width: `${Math.min(100, Math.max(4, (marginComparison.bankTenorPct / maxBarPct) * 100))}%`,
                  }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-slate-100/80 px-3 py-2 text-[11.5px]">
              <span className="font-semibold text-slate-700">Selisih Keunggulan (Spread)</span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  marginComparison.spreadRp >= 0 ? 'text-emerald-700' : 'text-rose-600'
                }`}
              >
                {marginComparison.spreadRp >= 0 ? '+' : ''}
                {rupiah(marginComparison.spreadRp)} ({marginComparison.spreadPct >= 0 ? '+' : ''}
                {persenLangsung(marginComparison.spreadPct)})
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 text-[11px]">
            <span className="text-slate-400">
              {marginComparison.negativeCount > 0
                ? `${marginComparison.negativeCount} kontrak berpotensi rugi`
                : 'Semua kontrak margin positif'}
            </span>
            <Link
              href="/admin/analisa-harga"
              className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline shrink-0"
            >
              Analisa Detail Kontrak <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </CardBody>
      </Card>

      {/* Modal Catat Harga Langsung dari Dashboard */}
      <RecordPriceModal
        open={recordOpen}
        onClose={() => setRecordOpen(false)}
        products={products}
        initialProductId={selectedProductId !== 'global' ? selectedProductId : products[0]?.id}
        onRecorded={onDataUpdated}
      />
    </div>
  );
}
