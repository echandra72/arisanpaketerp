'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchArisanPeriods,
  fetchPackages,
  fetchPriceImpactAnalysis,
  fetchPriceImpactByPackage,
} from '@/lib/queries';
import { rupiah } from '@/lib/format';
import type {
  ArisanPeriod,
  Package as PackageRow,
  VPriceImpactAnalysis,
  VPriceImpactByPackage,
} from '@/lib/types';
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  ErrorBanner,
  Select,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from '@/components/ui';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { FilterBar } from '@/components/FilterBar';
import { FulfillmentStatusBadge, SubscriptionStatusBadge } from '@/components/AgingBadge';
import { RupiahCell } from '@/components/RupiahCell';
import { TenantBadge, useAdminTenant } from '@/components/AdminShell';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { useSupabaseRealtime } from '@/lib/useRealtime';

/**
 * Analisa Dampak Kenaikan Harga (/admin/analisa-harga) — Admin/Owner/Super Admin only
 * Sumber data: v_price_impact_analysis, v_price_impact_by_package, arisan_periods, packages
 */
export default function AdminAnalisaHargaPage() {
  const { isSuperAdmin, selectedTenantId } = useAdminTenant();
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [contracts, setContracts] = React.useState<VPriceImpactAnalysis[]>([]);
  const [byPackage, setByPackage] = React.useState<VPriceImpactByPackage[]>([]);
  const [periods, setPeriods] = React.useState<ArisanPeriod[]>([]);
  const [packages, setPackages] = React.useState<PackageRow[]>([]);

  const [periodFilter, setPeriodFilter] = React.useState('');
  const [packageFilter, setPackageFilter] = React.useState('');
  const [onlyNegative, setOnlyNegative] = React.useState(false);
  const [showGuide, setShowGuide] = React.useState(false);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [cList, pkgAgg, perList, pkgList] = await Promise.all([
        fetchPriceImpactAnalysis(supabase),
        fetchPriceImpactByPackage(supabase),
        fetchArisanPeriods(supabase),
        fetchPackages(supabase),
      ]);
      setContracts(cList);
      setByPackage(pkgAgg);
      setPeriods(perList);
      setPackages(pkgList);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat analisa dampak harga.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(
    ['products', 'subscriptions', 'packages', 'package_items', 'arisan_periods'],
    () => {
      void load(true);
    }
  );

  const scopedPeriods = React.useMemo(
    () => (selectedTenantId ? periods.filter((p) => p.tenant_id === selectedTenantId) : periods),
    [periods, selectedTenantId]
  );
  const scopedPackages = React.useMemo(
    () => (selectedTenantId ? packages.filter((p) => p.tenant_id === selectedTenantId) : packages),
    [packages, selectedTenantId]
  );

  const filteredContracts = React.useMemo(() => {
    return contracts.filter((c) => {
      if (selectedTenantId && c.tenant_id !== selectedTenantId) return false;
      if (periodFilter && c.period_id !== periodFilter) return false;
      if (packageFilter && c.package_id !== packageFilter) return false;
      if (onlyNegative && !c.is_margin_negative) return false;
      return true;
    });
  }, [contracts, selectedTenantId, periodFilter, packageFilter, onlyNegative]);

  const filteredByPkg = React.useMemo(() => {
    return byPackage.filter((b) => {
      if (selectedTenantId && b.tenant_id !== selectedTenantId) return false;
      if (periodFilter && b.period_id !== periodFilter) return false;
      if (packageFilter && b.package_id !== packageFilter) return false;
      return true;
    });
  }, [byPackage, selectedTenantId, periodFilter, packageFilter]);

  const columns: ColumnDef<VPriceImpactAnalysis>[] = [
    {
      key: 'contract',
      header: 'Kontrak & Konsumen',
      sortable: true,
      sortValue: (r) => r.contract_number,
      render: (r) => (
        <div>
          <Link
            href={`/admin/kontrak/${r.subscription_id}`}
            className="font-mono text-xs font-bold text-blue-600 hover:underline"
          >
            {r.contract_number}
          </Link>
          {isSuperAdmin && (
            <div className="my-0.5">
              <TenantBadge tenantId={r.tenant_id} />
            </div>
          )}
          <p className="text-xs font-semibold text-slate-900">{r.consumer_name}</p>
          <p className="text-[11px] text-slate-500">{r.package_name}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <div className="flex flex-col gap-1 items-start">
          <SubscriptionStatusBadge status={r.subscription_status} />
          <FulfillmentStatusBadge status={r.fulfillment_status} />
        </div>
      ),
    },
    {
      key: 'price',
      header: 'Harga Kontrak',
      align: 'right',
      render: (r) => <RupiahCell amount={r.total_package_price} />,
    },
    {
      key: 'hpp',
      header: 'HPP (Kunci / Live)',
      align: 'right',
      render: (r) => (
        <div className="font-mono tabular-nums text-right">
          <p className="text-[11px] text-slate-500">Kunci: {rupiah(r.locked_hpp_total)}</p>
          <p className="font-semibold text-slate-900">Live: {rupiah(r.live_hpp_total)}</p>
        </div>
      ),
    },
    {
      key: 'delta',
      header: 'Selisih HPP',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.hpp_delta ?? 0,
      render: (r) => {
        const d = r.hpp_delta ?? 0;
        return (
          <span
            className={`font-mono font-semibold tabular-nums ${
              d > 0 ? 'text-rose-600' : d < 0 ? 'text-emerald-700' : 'text-slate-500'
            }`}
          >
            {d > 0 ? `+${rupiah(d)}` : rupiah(d)}
          </span>
        );
      },
    },
    {
      key: 'liveMargin',
      header: 'Margin (Awal / Live)',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.projected_live_net_margin ?? 0,
      render: (r) => (
        <div className="flex flex-col items-end gap-0.5">
          <span className="font-mono text-[11px] text-slate-500">
            Awal: {rupiah(r.locked_net_margin)}
          </span>
          <RupiahCell amount={r.projected_live_net_margin} highlightNegative highlightPositive />
          {r.is_margin_negative && (
            <Badge tone="danger">
              <AlertTriangle className="h-3 w-3 mr-1" />
              Rugi
            </Badge>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Analisa Dampak Kenaikan Harga Supplier</h1>
          <p className="text-sm text-slate-500">
            Membandingkan <strong>HPP Terkunci (snapshot kontrak)</strong> vs{' '}
            <strong>HPP Live (master barang saat ini)</strong> untuk seluruh kontrak aktif &amp; lunas yang
            paketnya belum dikirim.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <UsageGuideToggleButton
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
          />
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}

      <UsageGuideBanner
        open={showGuide}
        onToggle={() => setShowGuide((v) => !v)}
        title="Petunjuk Pemakaian — Analisa Dampak Kenaikan Harga Supplier"
        summary="Deteksi dini kontrak atau paket yang marginnya tergerus akibat kenaikan harga barang di pasar sebelum paket dibeli/dikirim"
        steps={[
          <>
            <strong>Cara Kerja Perbandingan HPP:</strong> Setiap kali harga modal barang diperbarui di menu{' '}
            <strong>Master Barang</strong> (melalui edit atau <em>Catat Harga Baru</em>), halaman ini otomatis
            membandingkan <strong>HPP Terkunci</strong> (saat kontrak konsumen dibuat) terhadap{' '}
            <strong>HPP Live</strong> (harga pasar saat ini) pada kontrak yang barangnya belum dikirim.
          </>,
          <>
            <strong>Filter Periode, Paket, &amp; Margin Negatif:</strong> Gunakan bilah filter untuk menyaring analisa
            berdasarkan periode atau paket tertentu. Centang <strong>Hanya margin negatif (rugi)</strong> untuk langsung
            menyorot kontrak yang berpotensi merugi jika dibeli pada harga pasar hari ini.
          </>,
          <>
            <strong>Tabel Ringkasan per Paket (Bagian Atas):</strong> Melihat dampak agregat kenaikan harga terhadap
            keseluruhan kontrak dalam satu jenis paket, termasuk jumlah kontrak terdampak, total selisih HPP, dan
            proyeksi margin bersih gabungan.
          </>,
          <>
            <strong>Tabel Rincian per Kontrak (Bagian Bawah):</strong> Memperlihatkan selisih HPP (merah = naik, hijau =
            turun) serta perbandingan <em>Margin Awal</em> vs <em>Proyeksi Margin Live</em>. Kontrak dengan badge merah{' '}
            <strong>Rugi</strong> menandakan proyeksi margin negatif; klik nomor kontrak untuk membuka detail isi paket
            dan status pemenuhannya.
          </>,
        ]}
        noteLabel="Catatan Penting"
        note={
          <>
            Halaman ini <strong>khusus Admin/Owner/Super Admin</strong> (tidak dapat diakses kolektor). Kontrak dengan
            status pengiriman <em>Sudah Dikirim (Delivered)</em> atau <em>Dibatalkan</em> otomatis tidak masuk daftar
            eksposur karena barang tidak lagi terpengaruh fluktuasi harga pasar.
          </>
        }
      />

      <FilterBar
        hasActiveFilter={Boolean(periodFilter || packageFilter || onlyNegative)}
        onReset={() => {
          setPeriodFilter('');
          setPackageFilter('');
          setOnlyNegative(false);
        }}
      >
        <div className="w-52">
          <Select
            label="Periode"
            placeholder="Semua Periode"
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            options={scopedPeriods.map((p) => ({ value: p.id, label: p.name }))}
          />
        </div>
        <div className="w-52">
          <Select
            label="Paket"
            placeholder="Semua Paket"
            value={packageFilter}
            onChange={(e) => setPackageFilter(e.target.value)}
            options={scopedPackages.map((p) => ({ value: p.id, label: p.name }))}
          />
        </div>
        <label className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={onlyNegative}
            onChange={(e) => setOnlyNegative(e.target.checked)}
            className="rounded border-slate-300 text-rose-600"
          />
          Hanya margin negatif (rugi)
        </label>
      </FilterBar>

      {/* Agregasi per Paket */}
      <Card>
        <CardHeader
          title="Agregasi Dampak Harga per Paket"
          subtitle="Sumber: v_price_impact_by_package"
        />
        <CardBody className="p-0">
          <Table>
            <Thead>
              <Tr>
                <Th>Paket</Th>
                <Th align="right">Kontrak</Th>
                <Th align="right">Total Omzet</Th>
                <Th align="right">HPP (Kunci / Live)</Th>
                <Th align="right">Delta HPP</Th>
                <Th align="right">Proyeksi Margin</Th>
                <Th align="center">Rugi</Th>
              </Tr>
            </Thead>
            <Tbody>
              {filteredByPkg.length === 0 ? (
                <Tr>
                  <Td colSpan={7} align="center" className="py-8 text-xs text-slate-500">
                    Tidak ada kontrak belum dikirim pada filter ini.
                  </Td>
                </Tr>
              ) : (
                filteredByPkg.map((row, idx) => (
                  <Tr key={`${row.package_id ?? idx}-${row.period_id ?? ''}`}>
                    <Td className="font-semibold text-slate-900">{row.package_name}</Td>
                    <Td align="right" className="font-mono">
                      {row.unfulfilled_contract_count}
                    </Td>
                    <Td align="right">
                      <RupiahCell amount={row.total_contract_revenue} />
                    </Td>
                    <Td align="right" className="font-mono tabular-nums">
                      <p className="text-[11px] text-slate-500">
                        Kunci: {rupiah(row.total_locked_hpp)}
                      </p>
                      <p className="font-semibold text-slate-900">
                        Live: {rupiah(row.total_live_hpp)}
                      </p>
                    </Td>
                    <Td align="right">
                      <span
                        className={`font-mono font-semibold ${
                          (row.total_hpp_delta ?? 0) > 0 ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {(row.total_hpp_delta ?? 0) > 0 ? '+' : ''}
                        {rupiah(row.total_hpp_delta)}
                      </span>
                    </Td>
                    <Td align="right">
                      <RupiahCell
                        amount={row.total_projected_live_net_margin}
                        highlightNegative
                        highlightPositive
                      />
                    </Td>
                    <Td align="center">
                      {(row.negative_margin_contract_count ?? 0) > 0 ? (
                        <Badge tone="danger">{row.negative_margin_contract_count}</Badge>
                      ) : (
                        <Badge tone="success">0</Badge>
                      )}
                    </Td>
                  </Tr>
                ))
              )}
            </Tbody>
          </Table>
        </CardBody>
      </Card>

      {/* Detail per Kontrak */}
      <Card>
        <CardHeader
          title="Rincian Dampak per Kontrak"
          subtitle="Sumber: v_price_impact_analysis — baris merah menandakan proyeksi margin negatif"
        />
        <CardBody className="p-0">
          <DataTable
            data={filteredContracts}
            columns={columns}
            rowKey={(r) => r.subscription_id ?? r.contract_number ?? ''}
            loading={loading}
            rowClassName={(r) => (r.is_margin_negative ? 'bg-rose-50/70' : '')}
            emptyTitle="Tidak ada data dampak harga"
          />
        </CardBody>
      </Card>
    </div>
  );
}
