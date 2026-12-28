'use client';

import * as React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit2,
  Package as PackageIcon,
  Pencil,
  Plus,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchArisanPeriods,
  fetchPackageBomSummaries,
  fetchPackageItems,
  fetchPackages,
  fetchProducts,
  fetchTenants,
} from '@/lib/queries';
import { getSignedProductImageUrls } from '@/lib/storage';
import { exportToCsv, persenDariRasio, persenLangsung, rupiah, rupiahRingkas } from '@/lib/format';
import type {
  ArisanPeriod,
  Package as PackageRow,
  PackageItem,
  Product,
  Tenant,
  VPackageBomSummary,
} from '@/lib/types';
import {
  Badge,
  Button,
  Card,
  CardBody,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Input,
  Modal,
  Select,
  Spinner,
  Table,
  Tbody,
  Td,
  Textarea,
  Th,
  Thead,
  Tr,
  useToast,
} from '@/components/ui';
import { MoneyInput } from '@/components/MoneyInput';
import { useAdminTenant } from '@/components/AdminShell';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { useSupabaseRealtime } from '@/lib/useRealtime';

/**
 * Penyusunan Paket & Rincian Item (BOM) (/admin/paket) — selaras Paket.jpeg
 * Sumber data: packages, package_items, products, arisan_periods, v_package_bom_summary
 * Tulis: INSERT/UPDATE/DELETE langsung public.packages & public.package_items
 */
export default function AdminPaketPage() {
  const toast = useToast();
  const { selectedTenantId } = useAdminTenant();
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [packages, setPackages] = React.useState<PackageRow[]>([]);
  const [bomSummaries, setBomSummaries] = React.useState<VPackageBomSummary[]>([]);
  const [allItems, setAllItems] = React.useState<PackageItem[]>([]);
  const [products, setProducts] = React.useState<Product[]>([]);
  const [periods, setPeriods] = React.useState<ArisanPeriod[]>([]);
  const [tenants, setTenants] = React.useState<Tenant[]>([]);
  const [myTenantId, setMyTenantId] = React.useState<string | null>(null);

  const [selectedPkgId, setSelectedPkgId] = React.useState<string | null>(null);
  const [carouselOffset, setCarouselOffset] = React.useState(0);
  const [showGuide, setShowGuide] = React.useState(false);
  const [imageUrlMap, setImageUrlMap] = React.useState<Map<string, string>>(new Map());
  const [previewImg, setPreviewImg] = React.useState<{ url: string; name: string; sku: string } | null>(null);

  // Modal Paket
  const [pkgModalOpen, setPkgModalOpen] = React.useState(false);
  const [editingPkg, setEditingPkg] = React.useState<PackageRow | null>(null);
  const [savingPkg, setSavingPkg] = React.useState(false);
  const [tenantId, setTenantId] = React.useState('');
  const [pkgCode, setPkgCode] = React.useState('');
  const [pkgName, setPkgName] = React.useState('');
  const [pkgDesc, setPkgDesc] = React.useState('');
  const [pkgPeriodId, setPkgPeriodId] = React.useState('');
  const [pkgDiscount, setPkgDiscount] = React.useState(0);
  const [pkgActive, setPkgActive] = React.useState(true);

  // Modal Tambah / Ubah Item BOM
  const [itemModalOpen, setItemModalOpen] = React.useState(false);
  const [editingItem, setEditingItem] = React.useState<PackageItem | null>(null);
  const [addProdId, setAddProdId] = React.useState('');
  const [addQty, setAddQty] = React.useState(1);
  const [addSellPrice, setAddSellPrice] = React.useState(0);
  const [savingItem, setSavingItem] = React.useState(false);
  const [deleteItemTarget, setDeleteItemTarget] = React.useState<PackageItem | null>(null);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const [{ data: prof }, pkgList, bomList, itemList, prodList, perList, tList] = await Promise.all([
        user
          ? supabase.from('profiles').select('tenant_id').eq('id', user.id).maybeSingle()
          : Promise.resolve({ data: null }),
        fetchPackages(supabase),
        fetchPackageBomSummaries(supabase),
        fetchPackageItems(supabase),
        fetchProducts(supabase),
        fetchArisanPeriods(supabase),
        fetchTenants(supabase),
      ]);
      setMyTenantId(prof?.tenant_id ?? null);
      setPackages(pkgList);
      setBomSummaries(bomList);
      setAllItems(itemList);
      setProducts(prodList);
      setPeriods(perList);
      setTenants(tList);
      setSelectedPkgId((prev) => prev ?? pkgList[0]?.id ?? null);
      const signedMap = await getSignedProductImageUrls(
        supabase,
        prodList.map((p) => p.image_path)
      );
      setImageUrlMap(signedMap);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat penyusunan paket.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(
    ['packages', 'package_items', 'products', 'arisan_periods'],
    () => {
      void load(true);
    }
  );

  const bomMap = React.useMemo(() => {
    const m = new Map<string, VPackageBomSummary>();
    for (const b of bomSummaries) if (b.package_id) m.set(b.package_id, b);
    return m;
  }, [bomSummaries]);

  const productMap = React.useMemo(() => {
    const m = new Map<string, Product>();
    for (const p of products) m.set(p.id, p);
    return m;
  }, [products]);

  const scopedPackages = React.useMemo(
    () => (selectedTenantId ? packages.filter((p) => p.tenant_id === selectedTenantId) : packages),
    [packages, selectedTenantId]
  );
  const scopedBomSummaries = React.useMemo(
    () =>
      selectedTenantId
        ? bomSummaries.filter((b) => b.tenant_id === selectedTenantId)
        : bomSummaries,
    [bomSummaries, selectedTenantId]
  );

  React.useEffect(() => {
    setCarouselOffset(0);
    setSelectedPkgId((prev) =>
      prev && scopedPackages.some((p) => p.id === prev) ? prev : scopedPackages[0]?.id ?? null
    );
  }, [selectedTenantId, scopedPackages]);

  const activePackages = scopedPackages.filter((p) => p.is_active);
  const avgHpp =
    scopedBomSummaries.length > 0
      ? Math.round(
          scopedBomSummaries.reduce((s, b) => s + (b.total_live_hpp ?? 0), 0) /
            scopedBomSummaries.length
        )
      : 0;
  const avgMarginPct =
    scopedBomSummaries.length > 0
      ? scopedBomSummaries.reduce((s, b) => s + (b.estimated_net_margin_pct ?? 0), 0) /
        scopedBomSummaries.length
      : 0;

  const selectedPkg = scopedPackages.find((p) => p.id === selectedPkgId) ?? scopedPackages[0] ?? null;
  const selectedBom = selectedPkg ? bomMap.get(selectedPkg.id) ?? null : null;
  const selectedItems = selectedPkg ? allItems.filter((i) => i.package_id === selectedPkg.id) : [];
  const tenantProducts = selectedPkg
    ? products.filter((p) => p.tenant_id === selectedPkg.tenant_id && p.is_active)
    : [];

  const visibleCarousel = scopedPackages.slice(carouselOffset, carouselOffset + 3);
  const canPrev = carouselOffset > 0;
  const canNext = carouselOffset + 3 < scopedPackages.length;

  const openCreatePkg = () => {
    setEditingPkg(null);
    setTenantId(selectedTenantId || myTenantId || tenants[0]?.id || '');
    setPkgCode('');
    setPkgName('');
    setPkgDesc('');
    setPkgPeriodId(periods[0]?.id ?? '');
    setPkgDiscount(0);
    setPkgActive(true);
    setPkgModalOpen(true);
  };

  const openEditPkg = (pkg: PackageRow) => {
    setEditingPkg(pkg);
    setTenantId(pkg.tenant_id);
    setPkgCode(pkg.code);
    setPkgName(pkg.name);
    setPkgDesc(pkg.description ?? '');
    setPkgPeriodId(pkg.period_id ?? '');
    setPkgDiscount(pkg.bundle_discount_amount);
    setPkgActive(pkg.is_active);
    setPkgModalOpen(true);
  };

  const handleSavePkg = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPkg(true);
    try {
      const supabase = createClient();
      if (editingPkg) {
        const { error: updErr } = await supabase
          .from('packages')
          .update({
            code: pkgCode.trim().toUpperCase(),
            name: pkgName.trim(),
            description: pkgDesc.trim() || null,
            period_id: pkgPeriodId || null,
            bundle_discount_amount: pkgDiscount,
            is_active: pkgActive,
          })
          .eq('id', editingPkg.id);
        if (updErr) throw new Error(updErr.message);
        toast.success('Paket diperbarui', pkgName.trim());
      } else {
        const targetTenant = myTenantId ?? tenantId;
        if (!targetTenant) throw new Error('Pilih tenant.');
        const { data: inserted, error: insErr } = await supabase
          .from('packages')
          .insert({
            tenant_id: targetTenant,
            code: pkgCode.trim().toUpperCase(),
            name: pkgName.trim(),
            description: pkgDesc.trim() || null,
            period_id: pkgPeriodId || null,
            bundle_discount_amount: pkgDiscount,
            is_active: pkgActive,
          })
          .select('id')
          .single();
        if (insErr) throw new Error(insErr.message);
        if (inserted?.id) setSelectedPkgId(inserted.id);
        toast.success('Paket baru dibuat', 'Tambahkan item BOM pada tabel di bawah.');
      }
      setPkgModalOpen(false);
      await load();
    } catch (err) {
      toast.error('Gagal menyimpan paket', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSavingPkg(false);
    }
  };

  const openAddBomItem = () => {
    setEditingItem(null);
    setAddProdId('');
    setAddQty(1);
    setAddSellPrice(0);
    setItemModalOpen(true);
  };

  const openEditBomItem = (it: PackageItem) => {
    setEditingItem(it);
    setAddProdId(it.product_id);
    setAddQty(it.qty);
    setAddSellPrice(it.unit_sell_price);
    setItemModalOpen(true);
  };

  const handleSaveBomItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPkg || !addProdId || addQty <= 0) return;
    setSavingItem(true);
    try {
      const supabase = createClient();
      if (editingItem) {
        const { error: updErr } = await supabase
          .from('package_items')
          .update({
            product_id: addProdId,
            qty: Math.trunc(addQty),
            unit_sell_price: addSellPrice,
          })
          .eq('id', editingItem.id);
        if (updErr) throw new Error(updErr.message);
        toast.success('Item BOM paket berhasil diperbarui');
      } else {
        const { error: insErr } = await supabase.from('package_items').insert({
          tenant_id: selectedPkg.tenant_id,
          package_id: selectedPkg.id,
          product_id: addProdId,
          qty: Math.trunc(addQty),
          unit_sell_price: addSellPrice,
        });
        if (insErr) throw new Error(insErr.message);
        toast.success('Item ditambahkan ke BOM paket');
      }
      setItemModalOpen(false);
      setEditingItem(null);
      setAddProdId('');
      setAddQty(1);
      setAddSellPrice(0);
      await load();
    } catch (err) {
      toast.error(
        editingItem ? 'Gagal mengubah item BOM' : 'Gagal menambah item BOM',
        err instanceof Error ? err.message : 'Terjadi kesalahan.'
      );
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteBomItem = async () => {
    if (!deleteItemTarget) return;
    setSavingItem(true);
    try {
      const supabase = createClient();
      const { error: delErr } = await supabase
        .from('package_items')
        .delete()
        .eq('id', deleteItemTarget.id);
      if (delErr) throw new Error(delErr.message);
      setDeleteItemTarget(null);
      toast.info('Item dihapus dari BOM');
      await load();
    } catch (err) {
      toast.error('Gagal menghapus item', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSavingItem(false);
    }
  };

  const handleExportBom = () => {
    if (!selectedPkg) return;
    exportToCsv(
      `bom-${selectedPkg.code.toLowerCase()}.csv`,
      ['No', 'SKU', 'Nama Barang', 'Kategori', 'Satuan', 'Qty', 'HPP Satuan', 'Total HPP', 'Harga Jual Satuan', 'Total Harga Jual'],
      selectedItems.map((it, idx) => {
        const prod = productMap.get(it.product_id);
        const cost = prod?.current_cost_price ?? 0;
        return [
          idx + 1,
          prod?.sku ?? '',
          it.product_name_cache,
          prod?.category ?? '',
          it.product_unit_cache,
          it.qty,
          cost,
          cost * it.qty,
          it.unit_sell_price,
          it.unit_sell_price * it.qty,
        ];
      })
    );
  };

  if (loading) return <Spinner label="Memuat penyusunan paket & BOM..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  const grossProfit = (selectedBom?.package_sell_price ?? 0) - (selectedBom?.total_live_hpp ?? 0);

  return (
    <div className="space-y-5">
      {/* Header persis Paket.jpeg */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Penyusunan Paket &amp; Rincian Item (BOM)
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Susun paket bundling sembako &amp; minuman, rincian barang, tenor cicilan, dan HPP vs Harga Jual
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <UsageGuideToggleButton
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
          />
          <Button variant="outline" onClick={() => window.print()}>
            <TrendingUp className="h-4 w-4" />
            Cetak BOM
          </Button>
          <Button variant="outline" onClick={handleExportBom} disabled={!selectedPkg}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button variant="primary" onClick={openCreatePkg}>
            <Plus className="h-4 w-4" />
            Susun Paket Baru
          </Button>
        </div>
      </div>

      {/* Petunjuk Pemakaian (Tertutup Secara Default) */}
      <UsageGuideBanner
        open={showGuide}
        onToggle={() => setShowGuide((v) => !v)}
        title="Petunjuk Pemakaian — Penyusunan Paket & Rincian Item (BOM)"
        summary="Panduan menyusun varian paket arisan, mengelola rincian item barang (BOM), membaca HPP vs Harga Jual, serta simulasi margin bersih."
        steps={[
          <React.Fragment key="b1">
            <strong>Filter Tenant &amp; 4 Kartu KPI Ringkas:</strong> Super Admin dapat menyaring
            daftar paket per tenant lewat dropdown Tenant di Top Bar (sebelah pil Periode Aktif);
            akun Owner/Admin otomatis hanya melihat paket milik tenant-nya sendiri. 4 kartu KPI di
            atas menampilkan <em>Total Paket Aktif</em>, <em>Tenor Tersedia (10/11/12 Bulan)</em>,{' '}
            <em>Rata-rata HPP Paket</em> (dihitung dari harga modal live di Master Barang), dan{' '}
            <em>Estimasi Margin Rata-rata</em> setelah memperhitungkan alokasi reward kolektor.
          </React.Fragment>,
          <React.Fragment key="b2">
            <strong>Menyusun &amp; Mengubah Paket Baru:</strong> Klik tombol biru{' '}
            <em>+ Susun Paket Baru</em> di header untuk membuat paket bundling (isi Kode Paket, Nama
            Paket, Periode/Musim, Diskon Bundling bila ada, Deskripsi, dan status Aktif). Untuk
            mengubah info paket yang sudah ada, klik ikon pensil kecil di pojok kanan atas kartu
            paket pada deretan kartu carousel.
          </React.Fragment>,
          <React.Fragment key="b3">
            <strong>Memilih Paket di Carousel Kartu:</strong> Klik salah satu kartu paket untuk
            menampilkan isi barangnya pada tabel <strong>Rincian Item Barang</strong> di bawah. Bila
            jumlah paket lebih dari 3 varian, gunakan tombol panah kiri/kanan (&lt; / &gt;) di sisi
            kartu untuk menggeser daftar paket.
          </React.Fragment>,
          <React.Fragment key="b4">
            <strong>Menambah Item Barang (BOM) ke Paket:</strong> Setelah memilih paket, klik tombol{' '}
            <em>+ Tambah Item BOM</em> di kanan atas tabel Rincian Item Barang → pilih barang aktif
            dari Master Barang (Harga Jual Satuan otomatis terisi dari estimasi jual master dan
            tetap bisa disesuaikan) → masukkan <strong>Qty</strong> → pantau pratinjau{' '}
            <em>Total Modal, Total Jual, &amp; Estimasi Margin Item</em> langsung di pop-up → klik{' '}
            <em>Tambahkan Item</em>.
          </React.Fragment>,
          <React.Fragment key="b5">
            <strong>Mengubah &amp; Menghapus Item BOM (Tombol Ikon + Tooltip):</strong> Pada kolom{' '}
            <strong>Aksi</strong> di tabel Rincian Item Barang: (1) Klik ikon{' '}
            <strong>Pensil Indigo</strong> (<em>Ubah Item BOM</em>) untuk mengganti barang,
            mengubah Qty, atau menyesuaikan Harga Jual Satuan; (2) Klik ikon{' '}
            <strong>Sampah Merah</strong> (<em>Hapus Item BOM</em>) untuk mengeluarkan item dari
            komposisi paket. Seluruh subtotal HPP, harga jual, dan margin bersih langsung terhitung
            ulang secara otomatis.
          </React.Fragment>,
          <React.Fragment key="b6">
            <strong>Membaca Strip Ringkasan Margin di Bawah Tabel:</strong> Baris ringkasan bawah
            menampilkan <strong>Subtotal HPP</strong> (modal live saat ini),{' '}
            <strong>Total Harga Jual</strong> (setelah dikurangi Diskon Bundling),{' '}
            <strong>Laba Kotor</strong>, dan <strong>Laba Bersih Setelah Reward</strong> (dipotong
            estimasi alokasi reward kolektor sesuai tarif default tenant).
          </React.Fragment>,
          <React.Fragment key="b7">
            <strong>Cetak BOM &amp; Export CSV:</strong> Klik <em>Cetak BOM</em> untuk mencetak
            rincian paket atau klik <em>Export CSV</em> untuk mengunduh rincian SKU, Qty, HPP, dan
            Harga Jual paket yang sedang dipilih ke format Excel/CSV.
          </React.Fragment>,
        ]}
        noteLabel="Catatan Penting"
        note={
          <>
            Perubahan item BOM, Qty, maupun harga jual pada paket <strong>hanya berlaku untuk
            kontrak baru</strong> yang dibuat setelah perubahan disimpan. Kontrak konsumen lama tetap
            aman karena rincian barang dan HPP-nya terkunci secara <em>immutable</em> pada snapshot{' '}
            <code>subscription_items</code>. Data HPP &amp; Margin di halaman ini bersifat rahasia
            Admin dan tidak pernah tampil di aplikasi Mobile Kolektor.
          </>
        }
      />

      {/* 4 KPI Cards persis Paket.jpeg */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardBody className="p-5">
            <p className="text-xs font-medium text-slate-500">Total Paket Aktif</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900">{activePackages.length} Paket</p>
            <p className="mt-1 text-xs text-slate-500">Dari {scopedPackages.length} total varian terdaftar</p>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-5">
            <p className="text-xs font-medium text-slate-500">Tenor Tersedia</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900">10, 11, 12 Bulan</p>
            <p className="mt-1 text-xs text-slate-500">Fleksibel cicilan bulanan anti-selisih</p>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-5">
            <p className="text-xs font-medium text-slate-500">Rata-rata HPP Paket</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {rupiah(avgHpp)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Berdasarkan harga modal live master</p>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-5">
            <p className="text-xs font-medium text-slate-500">Rata-rata Margin Laba</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-emerald-600 tabular-nums">
              {persenLangsung(avgMarginPct)}
            </p>
            <span className="mt-1.5 inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              Laba bersih setelah reward kolektor 7%
            </span>
          </CardBody>
        </Card>
      </div>

      {/* Horizontal 3-Card Package Selector Carousel persis Paket.jpeg */}
      {scopedPackages.length === 0 ? (
        <EmptyState
          title="Belum ada paket bundling"
          description="Buat paket sembako pertama lalu susun item BOM-nya."
          action={
            <Button size="sm" onClick={openCreatePkg}>
              <Plus className="h-4 w-4" />
              Susun Paket Baru
            </Button>
          }
        />
      ) : (
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={!canPrev}
            onClick={() => setCarouselOffset((o) => Math.max(0, o - 1))}
            aria-label="Paket sebelumnya"
            className="hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <div className="grid flex-1 grid-cols-1 gap-4 md:grid-cols-3">
            {visibleCarousel.map((pkg) => {
              const b = bomMap.get(pkg.id);
              const sell = b?.package_sell_price ?? 0;
              const hpp = b?.total_live_hpp ?? 0;
              const marginPct = b?.estimated_net_margin_pct ?? 0;
              const minCicilan = Math.floor(sell / 12);
              const maxCicilan = Math.floor(sell / 10);
              const active = pkg.id === selectedPkg?.id;

              return (
                <div
                  key={pkg.id}
                  onClick={() => setSelectedPkgId(pkg.id)}
                  className={`cursor-pointer rounded-2xl border p-5 transition-all ${
                    active
                      ? 'border-2 border-blue-600 bg-blue-50/40 shadow-sm'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className={`text-sm font-bold ${
                        active ? 'text-blue-700' : 'text-slate-900'
                      }`}
                    >
                      {pkg.name} ({pkg.code})
                    </p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditPkg(pkg);
                      }}
                      className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-slate-700 cursor-pointer"
                      title="Ubah paket"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <p
                    className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
                      active ? 'text-blue-600' : 'text-slate-900'
                    }`}
                  >
                    {rupiah(sell)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Tenor: 10/11/12 Bln • Cicilan: {rupiahRingkas(minCicilan)} – {rupiahRingkas(maxCicilan)}
                  </p>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-200/70 pt-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                      <PackageIcon className="h-3.5 w-3.5 text-slate-400" />
                      {b?.item_count ?? 0} Item Barang
                    </span>
                    <span className="text-slate-600">
                      HPP {rupiah(hpp)}{' '}
                      <strong className={marginPct < 0 ? 'text-rose-600' : 'text-emerald-600'}>
                        (Margin {persenLangsung(marginPct)})
                      </strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            disabled={!canNext}
            onClick={() => setCarouselOffset((o) => Math.min(Math.max(0, packages.length - 3), o + 1))}
            aria-label="Paket berikutnya"
            className="hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Full-Width Bottom BOM Table persis Paket.jpeg */}
      {selectedPkg && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Rincian Item Barang: {selectedPkg.name} ({selectedPkg.code})
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Total {selectedBom?.item_count ?? selectedItems.length} Item • Total HPP:{' '}
                <strong className="text-slate-800">{rupiah(selectedBom?.total_live_hpp)}</strong> • Harga
                Jual: <strong className="text-slate-800">{rupiah(selectedBom?.package_sell_price)}</strong>{' '}
                • Alokasi Reward {persenDariRasio(selectedBom?.default_reward_rate)}:{' '}
                <strong className="text-slate-800">{rupiah(selectedBom?.estimated_reward_allocation)}</strong>
              </p>
            </div>
            <Button size="sm" variant="primary" onClick={openAddBomItem}>
              <Plus className="h-3.5 w-3.5" />
              Tambah Item BOM
            </Button>
          </div>

          <Table>
            <Thead>
              <Tr>
                <Th className="w-9 px-2">No</Th>
                <Th className="px-2">SKU</Th>
                <Th className="px-2">Nama Barang</Th>
                <Th align="right" className="px-2">Qty</Th>
                <Th align="right" className="px-2">Modal (Satuan / Total)</Th>
                <Th align="right" className="px-2">Jual (Satuan / Total)</Th>
                <Th align="right" className="px-2">Margin</Th>
                <Th align="right" className="px-2">Aksi</Th>
              </Tr>
            </Thead>
            <Tbody>
              {selectedItems.length === 0 ? (
                <Tr>
                  <Td colSpan={8} align="center" className="py-10 text-xs text-slate-500">
                    Belum ada item barang pada paket ini. Klik <strong>+ Tambah Item BOM</strong> untuk mulai menyusun.
                  </Td>
                </Tr>
              ) : (
                selectedItems.map((it, idx) => {
                  const prod = productMap.get(it.product_id);
                  const unitCost = prod?.current_cost_price ?? 0;
                  const totalCost = unitCost * it.qty;
                  const totalSell = it.unit_sell_price * it.qty;
                  const marginPct = totalSell > 0 ? ((totalSell - totalCost) / totalSell) * 100 : 0;
                  const tipPosClass =
                    idx === 0
                      ? 'top-full mt-1.5 right-0'
                      : 'bottom-full mb-1.5 right-0';

                  return (
                    <Tr key={it.id}>
                      <Td className="px-2 text-slate-500">{idx + 1}</Td>
                      <Td className="px-2">
                        <span className="font-mono text-[11px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded whitespace-nowrap">
                          {prod?.sku ?? '-'}
                        </span>
                      </Td>
                      <Td className="px-2">
                        <div className="flex items-center gap-2.5">
                          {prod?.image_path && imageUrlMap.get(prod.image_path) && (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewImg({
                                  url: imageUrlMap.get(prod.image_path!)!,
                                  name: it.product_name_cache,
                                  sku: prod.sku,
                                })
                              }
                              title="Klik untuk memperbesar gambar barang"
                              className="h-8 w-8 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white hover:ring-2 hover:ring-blue-500/40 cursor-zoom-in"
                            >
                              <img
                                src={imageUrlMap.get(prod.image_path)!}
                                alt={it.product_name_cache}
                                className="h-full w-full object-cover"
                              />
                            </button>
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-slate-900">{it.product_name_cache}</span>
                              {prod && !prod.is_active && <Badge tone="danger">Nonaktif</Badge>}
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500">{prod?.category ?? '-'}</p>
                          </div>
                        </div>
                      </Td>
                      <Td align="right" className="px-2 font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {it.qty} <span className="font-sans font-normal text-slate-500">{it.product_unit_cache}</span>
                      </Td>
                      <Td align="right" className="px-2 font-mono tabular-nums">
                        <p className="text-[11px] text-slate-500">{rupiah(unitCost)}/unit</p>
                        <p className="font-semibold text-slate-800">{rupiah(totalCost)}</p>
                      </Td>
                      <Td align="right" className="px-2 font-mono tabular-nums">
                        <p className="text-[11px] text-slate-500">{rupiah(it.unit_sell_price)}/unit</p>
                        <p className="font-bold text-slate-900">{rupiah(totalSell)}</p>
                      </Td>
                      <Td align="right" className="px-2 font-mono font-semibold text-emerald-700 tabular-nums">
                        <p>{persenLangsung(marginPct)}</p>
                        <p className="text-[10.5px] font-normal text-slate-500">{rupiah(totalSell - totalCost)}</p>
                      </Td>
                      <Td align="right" className="px-2">
                        <div className="inline-flex items-center justify-end gap-1">
                          <span className="group/tip relative inline-flex">
                            <button
                              type="button"
                              onClick={() => openEditBomItem(it)}
                              aria-label="Ubah Item BOM"
                              title="Ubah Item BOM"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-indigo-200/80 bg-indigo-50/70 text-indigo-600 hover:bg-indigo-100 hover:text-indigo-800 transition-colors cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <span
                              role="tooltip"
                              className={`pointer-events-none invisible opacity-0 group-hover/tip:visible group-hover/tip:opacity-100 transition-opacity absolute ${tipPosClass} z-40 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-white shadow-lg`}
                            >
                              Ubah Item BOM
                            </span>
                          </span>
                          <span className="group/tip relative inline-flex">
                            <button
                              type="button"
                              onClick={() => setDeleteItemTarget(it)}
                              aria-label="Hapus Item BOM"
                              title="Hapus Item BOM"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-200/80 bg-rose-50/70 text-rose-600 hover:bg-rose-100 hover:text-rose-800 transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                            <span
                              role="tooltip"
                              className={`pointer-events-none invisible opacity-0 group-hover/tip:visible group-hover/tip:opacity-100 transition-opacity absolute ${tipPosClass} z-40 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-white shadow-lg`}
                            >
                              Hapus Item BOM
                            </span>
                          </span>
                        </div>
                      </Td>
                    </Tr>
                  );
                })
              )}
            </Tbody>
          </Table>

          {/* Bottom Summary Footer Strip persis Paket.jpeg */}
          <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-2 border-t border-slate-200 bg-slate-50/80 px-5 py-3.5 text-xs">
            <span>
              Subtotal HPP: <strong className="font-mono text-slate-900">{rupiah(selectedBom?.total_live_hpp)}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              Total Harga Jual: <strong className="font-mono text-slate-900">{rupiah(selectedBom?.package_sell_price)}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              Laba Kotor: <strong className="font-mono text-slate-900">{rupiah(grossProfit)}</strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              Bersih (Setelah Reward {persenDariRasio(selectedBom?.default_reward_rate)}{' '}
              {rupiah(selectedBom?.estimated_reward_allocation)}):{' '}
              <strong
                className={`font-mono ${
                  (selectedBom?.estimated_net_margin ?? 0) < 0 ? 'text-rose-600' : 'text-emerald-700'
                }`}
              >
                {rupiah(selectedBom?.estimated_net_margin)} ({persenLangsung(selectedBom?.estimated_net_margin_pct)})
              </strong>
            </span>
          </div>
        </Card>
      )}

      {/* Modal Paket */}
      <Modal
        open={pkgModalOpen}
        onClose={() => !savingPkg && setPkgModalOpen(false)}
        headerTone="primary"
        title={editingPkg ? `Ubah Paket ${editingPkg.code}` : 'Susun Paket Baru'}
        footer={
          <>
            <Button variant="outline" onClick={() => setPkgModalOpen(false)} disabled={savingPkg}>
              Batal
            </Button>
            <Button type="submit" form="form-pkg" loading={savingPkg}>
              Simpan Paket
            </Button>
          </>
        }
      >
        <form id="form-pkg" onSubmit={handleSavePkg} className="space-y-3.5">
          {!editingPkg && !myTenantId && (
            <Select
              label="Tenant"
              tone="tinted"
              required
              value={tenantId}
              onChange={(e) => setTenantId(e.target.value)}
              options={tenants.map((t) => ({ value: t.id, label: t.name }))}
            />
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Kode Paket" tone="tinted" required placeholder="PKT-HMT" value={pkgCode} onChange={(e) => setPkgCode(e.target.value)} />
            <Input label="Nama Paket" tone="tinted" required placeholder="Paket Keluarga Natal" value={pkgName} onChange={(e) => setPkgName(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Periode / Musim"
              tone="tinted"
              placeholder="Semua Periode"
              value={pkgPeriodId}
              onChange={(e) => setPkgPeriodId(e.target.value)}
              options={periods.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
            />
            <MoneyInput label="Diskon Bundling" tone="tinted" value={pkgDiscount} onChange={setPkgDiscount} />
          </div>
          <Textarea label="Deskripsi Paket" tone="tinted" rows={2} value={pkgDesc} onChange={(e) => setPkgDesc(e.target.value)} />
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={pkgActive}
              onChange={(e) => setPkgActive(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            Paket aktif
          </label>
        </form>
      </Modal>

      {/* Modal Tambah / Ubah Item BOM */}
      <Modal
        open={itemModalOpen}
        onClose={() => {
          if (savingItem) return;
          setItemModalOpen(false);
          setEditingItem(null);
        }}
        title={
          editingItem
            ? `Ubah Item BOM — ${selectedPkg?.name ?? ''}`
            : `Tambah Item BOM — ${selectedPkg?.name ?? ''}`
        }
        subtitle="Atur barang, jumlah (Qty), dan harga jual satuan pada rincian paket."
        headerTone="primary"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setItemModalOpen(false);
                setEditingItem(null);
              }}
              disabled={savingItem}
            >
              Batal
            </Button>
            <Button type="submit" form="form-bom-item" loading={savingItem}>
              {editingItem ? 'Simpan Perubahan' : 'Tambahkan Item'}
            </Button>
          </>
        }
      >
        <form id="form-bom-item" onSubmit={handleSaveBomItem} className="space-y-3.5">
          <Select
            label="Pilih Barang"
            tone="tinted"
            required
            placeholder="-- Pilih master barang --"
            value={addProdId}
            onChange={(e) => {
              const pid = e.target.value;
              setAddProdId(pid);
              const p = productMap.get(pid);
              if (p) setAddSellPrice(p.estimated_sell_price);
            }}
            options={(() => {
              const list = [...tenantProducts];
              if (editingItem && !list.some((p) => p.id === editingItem.product_id)) {
                const existingProd = productMap.get(editingItem.product_id);
                if (existingProd) list.unshift(existingProd);
              }
              return list.map((p) => ({
                value: p.id,
                label: `${p.name} (${p.sku} • HPP ${rupiah(p.current_cost_price)})`,
              }));
            })()}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Qty"
              tone="tinted"
              type="number"
              min={1}
              required
              value={String(addQty)}
              onChange={(e) => setAddQty(Math.max(1, Number.parseInt(e.target.value || '1', 10)))}
            />
            <MoneyInput
              label="Harga Jual Satuan"
              tone="tinted"
              value={addSellPrice}
              onChange={setAddSellPrice}
              required
            />
          </div>
          {(() => {
            const picked = productMap.get(addProdId);
            if (!picked || addQty <= 0) return null;
            const subCost = picked.current_cost_price * addQty;
            const subSell = addSellPrice * addQty;
            const subMargin = subSell - subCost;
            const subMarginPct = subSell > 0 ? (subMargin / subSell) * 100 : 0;
            return (
              <div className="rounded-xl border border-blue-200/80 bg-blue-50/50 px-3.5 py-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between text-slate-600">
                  <span>Total Modal ({addQty} {picked.unit}):</span>
                  <strong className="font-mono text-slate-900">{rupiah(subCost)}</strong>
                </div>
                <div className="flex items-center justify-between text-slate-600">
                  <span>Total Jual ({addQty} {picked.unit}):</span>
                  <strong className="font-mono text-slate-900">{rupiah(subSell)}</strong>
                </div>
                <div className="flex items-center justify-between border-t border-blue-200/70 pt-1">
                  <span className="font-semibold text-slate-700">Estimasi Margin Item:</span>
                  <strong
                    className={`font-mono ${subMargin < 0 ? 'text-rose-600' : 'text-emerald-700'}`}
                  >
                    {rupiah(subMargin)} ({persenLangsung(subMarginPct)})
                  </strong>
                </div>
              </div>
            );
          })()}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteItemTarget)}
        onClose={() => setDeleteItemTarget(null)}
        onConfirm={handleDeleteBomItem}
        loading={savingItem}
        variant="danger"
        title="Hapus Item dari BOM Paket"
        confirmLabel="Ya, Hapus"
        description={
          <>
            Hapus <strong>{deleteItemTarget?.product_name_cache}</strong> dari paket ini? Kontrak lama
            tetap aman karena menggunakan snapshot `subscription_items`.
          </>
        }
      />

      {/* Modal Pratinjau Gambar Barang BOM */}
      <Modal
        open={Boolean(previewImg)}
        onClose={() => setPreviewImg(null)}
        title={previewImg ? `${previewImg.name} (${previewImg.sku})` : 'Gambar Barang'}
        headerTone="primary"
        maxWidth="md"
      >
        {previewImg && (
          <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <img
              src={previewImg.url}
              alt={previewImg.name}
              className="max-h-[55vh] w-auto rounded-xl object-contain"
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
