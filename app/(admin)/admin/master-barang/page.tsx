'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Camera,
  Download,
  Edit2,
  History,
  ImagePlus,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchPackageBomSummaries,
  fetchPackageItems,
  fetchProductPriceHistory,
  fetchProducts,
  fetchTenants,
} from '@/lib/queries';
import { recordProductPriceRpc } from '@/lib/rpc';
import {
  deleteProductImage,
  getSignedProductImageUrls,
  uploadProductImage,
  validateProductImageFile,
} from '@/lib/storage';
import { exportToCsv, persenLangsung, rupiah, tanggalJamWIB } from '@/lib/format';
import { PRODUCT_CATEGORIES, PRODUCT_UNITS } from '@/lib/constants';
import type {
  PackageItem,
  Product,
  ProductCategory,
  ProductPriceHistory,
  ProductUnit,
  Tenant,
  VPackageBomSummary,
} from '@/lib/types';
import {
  Badge,
  Button,
  Card,
  CardBody,
  ErrorBanner,
  Input,
  Modal,
  Pagination,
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
import { TenantBadge, useAdminTenant } from '@/components/AdminShell';
import { SlideOverDrawer } from '@/components/SlideOverDrawer';
import { RecordPriceModal } from '@/components/RecordPriceModal';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { useSupabaseRealtime } from '@/lib/useRealtime';

/**
 * Master Barang & Analisa Dampak Harga (/admin/master-barang) — selaras Master_Brg.jpeg
 * Sumber data: products, product_price_history, package_items, v_package_bom_summary
 * Tulis: INSERT/UPDATE langsung public.products (trigger otomatis catat product_price_history)
 */
export default function AdminMasterBarangPage() {
  const toast = useToast();
  const { isSuperAdmin, selectedTenantId } = useAdminTenant();
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [products, setProducts] = React.useState<Product[]>([]);
  const [allHistory, setAllHistory] = React.useState<ProductPriceHistory[]>([]);
  const [pkgItems, setPkgItems] = React.useState<PackageItem[]>([]);
  const [bomList, setBomList] = React.useState<VPackageBomSummary[]>([]);
  const [tenants, setTenants] = React.useState<Tenant[]>([]);
  const [myTenantId, setMyTenantId] = React.useState<string | null>(null);

  // Filters
  const [search, setSearch] = React.useState('');
  const [categoryFilter, setCategoryFilter] = React.useState('');
  const [priceStatusFilter, setPriceStatusFilter] = React.useState<'all' | 'increased' | 'stable'>('all');
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);

  // Slide-over panel Analisa Dampak Kenaikan Harga (kanan)
  const [simProduct, setSimProduct] = React.useState<Product | null>(null);
  const [simNewCost, setSimNewCost] = React.useState(0);
  const [applyingSim, setApplyingSim] = React.useState(false);

  // Modal Tambah/Edit Barang
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Product | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [tenantId, setTenantId] = React.useState('');
  const [sku, setSku] = React.useState('');
  const [name, setName] = React.useState('');
  const [category, setCategory] = React.useState<ProductCategory>('Sembako');
  const [unit, setUnit] = React.useState<ProductUnit>('kg');
  const [costPrice, setCostPrice] = React.useState(0);
  const [sellPrice, setSellPrice] = React.useState(0);
  const [isActive, setIsActive] = React.useState(true);
  const [notes, setNotes] = React.useState('');
  const [modalImageFile, setModalImageFile] = React.useState<File | null>(null);
  const [modalImagePreview, setModalImagePreview] = React.useState<string | null>(null);
  const [modalRemoveImage, setModalRemoveImage] = React.useState(false);

  // Gambar Barang (Signed URLs + Quick Upload langsung dari baris tabel + Zoom Preview)
  const [imageUrlMap, setImageUrlMap] = React.useState<Map<string, string>>(new Map());
  const [uploadingProdId, setUploadingProdId] = React.useState<string | null>(null);
  const [previewImageProd, setPreviewImageProd] = React.useState<Product | null>(null);
  const quickFileInputRef = React.useRef<HTMLInputElement>(null);
  const quickUploadTargetRef = React.useRef<Product | null>(null);
  const modalFileInputRef = React.useRef<HTMLInputElement>(null);

  // Modal Riwayat & Input Cepat Catat Harga Pasar
  const [historyModalProd, setHistoryModalProd] = React.useState<Product | null>(null);
  const [recordPriceOpen, setRecordPriceOpen] = React.useState(false);
  const [recordPriceProdId, setRecordPriceProdId] = React.useState<string | null>(null);
  const [showGuide, setShowGuide] = React.useState(false);

  const openRecordPrice = (prod?: Product | null) => {
    setRecordPriceProdId(prod?.id ?? scopedProducts[0]?.id ?? null);
    setRecordPriceOpen(true);
  };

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
      const [{ data: prof }, prodList, histList, piList, boms, tList] = await Promise.all([
        user
          ? supabase.from('profiles').select('tenant_id').eq('id', user.id).maybeSingle()
          : Promise.resolve({ data: null }),
        fetchProducts(supabase),
        fetchProductPriceHistory(supabase),
        fetchPackageItems(supabase),
        fetchPackageBomSummaries(supabase),
        fetchTenants(supabase),
      ]);
      setMyTenantId(prof?.tenant_id ?? null);
      setProducts(prodList);
      setAllHistory(histList);
      setPkgItems(piList);
      setBomList(boms);
      setTenants(tList);
      const signedMap = await getSignedProductImageUrls(
        supabase,
        prodList.map((p) => p.image_path)
      );
      setImageUrlMap(signedMap);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat master barang.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(
    ['products', 'product_price_history', 'packages', 'package_items'],
    () => {
      void load(true);
    }
  );

  // Harga modal awal per produk (dari entri terlama product_price_history)
  const initialCostMap = React.useMemo(() => {
    const map = new Map<string, number>();
    const sortedAsc = [...allHistory].sort(
      (a, b) => new Date(a.changed_at).getTime() - new Date(b.changed_at).getTime()
    );
    for (const h of sortedAsc) {
      if (!map.has(h.product_id)) {
        map.set(h.product_id, h.old_cost_price ?? h.new_cost_price);
      }
    }
    return map;
  }, [allHistory]);

  // Jumlah paket terpengaruh per produk
  const pkgUsageMap = React.useMemo(() => {
    const map = new Map<string, PackageItem[]>();
    for (const pi of pkgItems) {
      const arr = map.get(pi.product_id) ?? [];
      arr.push(pi);
      map.set(pi.product_id, arr);
    }
    return map;
  }, [pkgItems]);

  const bomMap = React.useMemo(() => {
    const map = new Map<string, VPackageBomSummary>();
    for (const b of bomList) {
      if (b.package_id) map.set(b.package_id, b);
    }
    return map;
  }, [bomList]);

  const scopedProducts = React.useMemo(
    () => (selectedTenantId ? products.filter((p) => p.tenant_id === selectedTenantId) : products),
    [products, selectedTenantId]
  );

  // KPI computations
  const sembakoCount = scopedProducts.filter((p) => p.category === 'Sembako').length;
  const nonSembakoCount = scopedProducts.length - sembakoCount;
  const avgMarginPct = React.useMemo(() => {
    const valid = scopedProducts.filter((p) => p.estimated_sell_price > 0);
    if (valid.length === 0) return 0;
    const sum = valid.reduce(
      (acc, p) => acc + ((p.estimated_sell_price - p.current_cost_price) / p.estimated_sell_price) * 100,
      0
    );
    return sum / valid.length;
  }, [scopedProducts]);

  const increasedProducts = scopedProducts.filter(
    (p) => p.current_cost_price > (initialCostMap.get(p.id) ?? p.current_cost_price)
  );

  const topImpactProduct = React.useMemo(() => {
    let best: { product: Product; pkgCount: number; score: number } | null = null;
    for (const p of scopedProducts) {
      const count = pkgUsageMap.get(p.id)?.length ?? 0;
      const diff = Math.max(0, p.current_cost_price - (initialCostMap.get(p.id) ?? p.current_cost_price));
      const score = diff * Math.max(1, count) + count;
      if (!best || score > best.score) best = { product: p, pkgCount: count, score };
    }
    return best;
  }, [scopedProducts, pkgUsageMap, initialCostMap]);

  const openSimulator = (p: Product) => {
    setSimProduct(p);
    setSimNewCost(p.current_cost_price + Math.round(p.current_cost_price * 0.05));
  };

  const applySimulation = async () => {
    if (!simProduct || simNewCost < 0) return;
    setApplyingSim(true);
    try {
      const supabase = createClient();
      const normalizedCost = Math.trunc(simNewCost);
      await recordProductPriceRpc(supabase, {
        p_product_id: simProduct.id,
        p_new_cost_price: normalizedCost,
        p_reason: 'Penyesuaian cepat via Simulator Harga',
      });
      toast.success(
        `Harga modal ${simProduct.name} diperbarui`,
        `HPP baru ${rupiah(normalizedCost)} tercatat di riwayat harga beserta alasan audit.`
      );
      setSimProduct(null);
      await load();
    } catch (err) {
      toast.error('Gagal menerapkan perubahan harga', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setApplyingSim(false);
    }
  };

  const triggerQuickUpload = (prod: Product) => {
    quickUploadTargetRef.current = prod;
    if (quickFileInputRef.current) {
      quickFileInputRef.current.value = '';
      quickFileInputRef.current.click();
    }
  };

  const handleQuickFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = quickUploadTargetRef.current;
    if (!file || !target) return;

    const valErr = validateProductImageFile(file);
    if (valErr) {
      toast.error('File gambar tidak valid', valErr);
      return;
    }

    setUploadingProdId(target.id);
    try {
      const supabase = createClient();
      const oldPath = target.image_path;
      const newPath = await uploadProductImage(supabase, target.tenant_id, file, target.sku);
      const { error: updErr } = await supabase
        .from('products')
        .update({ image_path: newPath })
        .eq('id', target.id);
      if (updErr) {
        await deleteProductImage(supabase, newPath);
        throw new Error(updErr.message);
      }
      if (oldPath && oldPath !== newPath) {
        void deleteProductImage(supabase, oldPath);
      }
      toast.success('Gambar barang diunggah', `${target.name} berhasil diperbarui.`);
      await load(true);
    } catch (err) {
      toast.error(
        'Gagal mengunggah gambar',
        err instanceof Error ? err.message : 'Terjadi kesalahan.'
      );
    } finally {
      setUploadingProdId(null);
      quickUploadTargetRef.current = null;
    }
  };

  const handleRemoveProductImage = async (prod: Product) => {
    if (!prod.image_path) return;
    setUploadingProdId(prod.id);
    try {
      const supabase = createClient();
      const oldPath = prod.image_path;
      const { error: updErr } = await supabase
        .from('products')
        .update({ image_path: null })
        .eq('id', prod.id);
      if (updErr) throw new Error(updErr.message);
      void deleteProductImage(supabase, oldPath);
      setPreviewImageProd(null);
      toast.info('Gambar barang dihapus', prod.name);
      await load(true);
    } catch (err) {
      toast.error('Gagal menghapus gambar', err instanceof Error ? err.message : 'Error');
    } finally {
      setUploadingProdId(null);
    }
  };

  const clearModalPreviewUrl = () => {
    if (modalImagePreview && modalImagePreview.startsWith('blob:')) {
      URL.revokeObjectURL(modalImagePreview);
    }
  };

  const openCreate = () => {
    clearModalPreviewUrl();
    setEditing(null);
    setTenantId(selectedTenantId || myTenantId || tenants[0]?.id || '');
    setSku('');
    setName('');
    setCategory('Sembako');
    setUnit('kg');
    setCostPrice(0);
    setSellPrice(0);
    setIsActive(true);
    setNotes('');
    setModalImageFile(null);
    setModalImagePreview(null);
    setModalRemoveImage(false);
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    clearModalPreviewUrl();
    setEditing(p);
    setTenantId(p.tenant_id);
    setSku(p.sku);
    setName(p.name);
    setCategory(p.category);
    setUnit(p.unit);
    setCostPrice(p.current_cost_price);
    setSellPrice(p.estimated_sell_price);
    setIsActive(p.is_active);
    setNotes(p.notes ?? '');
    setModalImageFile(null);
    setModalImagePreview(p.image_path ? (imageUrlMap.get(p.image_path) ?? null) : null);
    setModalRemoveImage(false);
    setModalOpen(true);
  };

  const handleModalImagePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const valErr = validateProductImageFile(file);
    if (valErr) {
      toast.error('File gambar tidak valid', valErr);
      return;
    }
    clearModalPreviewUrl();
    setModalImageFile(file);
    setModalImagePreview(URL.createObjectURL(file));
    setModalRemoveImage(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const supabase = createClient();
      if (editing) {
        let nextImagePath: string | null = editing.image_path;
        let uploadedNewPath: string | null = null;

        if (modalImageFile) {
          uploadedNewPath = await uploadProductImage(
            supabase,
            editing.tenant_id,
            modalImageFile,
            sku.trim() || editing.sku
          );
          nextImagePath = uploadedNewPath;
        } else if (modalRemoveImage) {
          nextImagePath = null;
        }

        const { error: updErr } = await supabase
          .from('products')
          .update({
            sku: sku.trim().toUpperCase(),
            name: name.trim(),
            category,
            unit,
            current_cost_price: costPrice,
            estimated_sell_price: sellPrice,
            is_active: isActive,
            notes: notes.trim() || null,
            image_path: nextImagePath,
          })
          .eq('id', editing.id);
        if (updErr) {
          if (uploadedNewPath) void deleteProductImage(supabase, uploadedNewPath);
          throw new Error(updErr.message);
        }
        if ((uploadedNewPath || modalRemoveImage) && editing.image_path && editing.image_path !== nextImagePath) {
          void deleteProductImage(supabase, editing.image_path);
        }
        toast.success('Master barang diperbarui', `${name.trim()} berhasil disimpan.`);
      } else {
        const targetTenant = myTenantId ?? tenantId;
        if (!targetTenant) throw new Error('Pilih tenant terlebih dahulu.');
        let uploadedNewPath: string | null = null;
        if (modalImageFile) {
          uploadedNewPath = await uploadProductImage(
            supabase,
            targetTenant,
            modalImageFile,
            sku.trim()
          );
        }
        const { error: insErr } = await supabase.from('products').insert({
          tenant_id: targetTenant,
          sku: sku.trim().toUpperCase(),
          name: name.trim(),
          category,
          unit,
          current_cost_price: costPrice,
          estimated_sell_price: sellPrice,
          is_active: isActive,
          notes: notes.trim() || null,
          image_path: uploadedNewPath,
        });
        if (insErr) {
          if (uploadedNewPath) void deleteProductImage(supabase, uploadedNewPath);
          throw new Error(insErr.message);
        }
        toast.success('Barang baru ditambahkan', `${name.trim()} (${sku.trim().toUpperCase()})`);
      }
      clearModalPreviewUrl();
      setModalOpen(false);
      await load();
    } catch (err) {
      toast.error('Gagal menyimpan barang', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSaving(false);
    }
  };

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedProducts.filter((p) => {
      if (categoryFilter && p.category !== categoryFilter) return false;
      const initCost = initialCostMap.get(p.id) ?? p.current_cost_price;
      if (priceStatusFilter === 'increased' && p.current_cost_price <= initCost) return false;
      if (priceStatusFilter === 'stable' && p.current_cost_price > initCost) return false;
      if (q && !`${p.sku} ${p.name} ${p.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [scopedProducts, search, categoryFilter, priceStatusFilter, initialCostMap]);

  const paged = React.useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  // Simulasi dampak paket pada panel kanan
  const simImpacts = React.useMemo(() => {
    if (!simProduct) return [];
    const deltaPerUnit = simNewCost - simProduct.current_cost_price;
    const usages = pkgUsageMap.get(simProduct.id) ?? [];
    return usages.map((u) => {
      const b = bomMap.get(u.package_id);
      const hppDelta = deltaPerUnit * u.qty;
      const sell = b?.package_sell_price ?? 0;
      const oldMargin = b?.estimated_net_margin ?? 0;
      const newMargin = oldMargin - hppDelta;
      const oldPct = sell > 0 ? (oldMargin / sell) * 100 : 0;
      const newPct = sell > 0 ? (newMargin / sell) * 100 : 0;
      return {
        packageId: u.package_id,
        packageName: b?.package_name ?? u.package_id.slice(0, 8),
        qty: u.qty,
        hppDelta,
        oldPct,
        newPct,
      };
    });
  }, [simProduct, simNewCost, pkgUsageMap, bomMap]);

  const handleExport = () => {
    exportToCsv(
      'master-barang-analisa-harga.csv',
      ['SKU', 'Nama Barang', 'Kategori', 'Satuan', 'Harga Modal Awal', 'Harga Modal Saat Ini', 'Harga Jual Estimasi', 'Paket Terpengaruh'],
      filtered.map((p) => [
        p.sku,
        p.name,
        p.category,
        p.unit,
        initialCostMap.get(p.id) ?? p.current_cost_price,
        p.current_cost_price,
        p.estimated_sell_price,
        pkgUsageMap.get(p.id)?.length ?? 0,
      ])
    );
  };

  if (loading) return <Spinner label="Memuat master barang & analisa harga..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Master Barang &amp; Analisa Dampak Harga
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Kelola barang sembako &amp; minuman, pantau riwayat harga, dan analisa kenaikan HPP paket
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <UsageGuideToggleButton
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
          />
          <Link href="/admin/analisa-harga">
            <Button variant="outline">
              <TrendingUp className="h-4 w-4 text-blue-600" />
              Analisa Kontrak Live
            </Button>
          </Link>
          <Button
            variant="outline"
            onClick={() => {
              if (scopedProducts[0]) openSimulator(scopedProducts[0]);
            }}
          >
            <TrendingUp className="h-4 w-4" />
            Simulasi Dampak Harga
          </Button>
          <Button variant="outline" onClick={handleExport}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button
            variant="outline"
            onClick={() => openRecordPrice(scopedProducts[0] ?? null)}
            disabled={scopedProducts.length === 0}
          >
            <History className="h-4 w-4 text-emerald-600" />
            Catat Harga Pasar
          </Button>
          <Button variant="primary" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Tambah Barang
          </Button>
        </div>
      </div>

      {/* Petunjuk Pemakaian (Tertutup Secara Default) */}
      <UsageGuideBanner
        open={showGuide}
        onToggle={() => setShowGuide((v) => !v)}
        title="Petunjuk Pemakaian — Master Barang & Analisa Dampak Harga"
        summary="Panduan kelola katalog SKU sembako/minuman, fungsi aksi Catat Harga Baru & Riwayat Harga, serta simulasi dampak HPP paket."
        steps={[
          <React.Fragment key="m1">
            <strong>Filter Tenant, Pencarian &amp; 4 Kartu KPI:</strong> Super Admin dapat memilih
            tenant tertentu lewat dropdown Tenant di Top Bar (sebelah pil Periode Aktif); akun
            Owner/Admin otomatis hanya melihat barang milik tenant-nya sendiri. 4 kartu KPI di atas
            merangkum <em>Total SKU Barang</em>, <em>Rata-rata Margin Barang</em>,{' '}
            <em>Barang Mengalami Kenaikan</em> (vs modal awal), dan{' '}
            <em>Dampak HPP Paket Terbesar</em>. Gunakan filter Kategori, Status Harga (Naik /
            Stabil), dan kotak pencarian SKU/nama.
          </React.Fragment>,
          <React.Fragment key="m2">
            <strong>Menambah, Mengubah &amp; Upload Gambar Barang:</strong> Klik tombol biru{' '}
            <em>+ Tambah Barang</em> untuk mendaftarkan SKU baru (isi SKU, Nama Barang, Kategori,
            Satuan, Harga Modal/HPP Live, Estimasi Harga Jual, Gambar Barang, dan Catatan). Untuk
            mengunggah atau mengganti foto langsung dari tabel, klik kotak ikon{' '}
            <strong>Upload Gambar</strong> pada kolom <strong>Gambar</strong> (JPG/PNG/WebP maks. 3
            MB, tersimpan privat per tenant), atau klik thumbnail foto untuk memperbesar pratinjau,
            mengganti, maupun menghapus foto. Klik ikon <strong>Pensil Indigo</strong> (
            <em>Ubah Barang</em>) untuk mengedit seluruh data barang.
          </React.Fragment>,
          <React.Fragment key="m3">
            <strong>Aksi Catat Harga Baru (Ikon Tren Hijau 📈 / Tombol &ldquo;Catat Harga Pasar&rdquo;):</strong>{' '}
            Klik ikon <strong>Tren Hijau</strong> pada baris barang (atau tombol{' '}
            <em>Catat Harga Pasar</em> di header) setiap kali mengecek harga pasar/supplier → isi{' '}
            <strong>Harga Modal (HPP) Baru</strong>, <strong>Estimasi Jual Baru</strong>,{' '}
            <strong>Tanggal WIB</strong> (mendukung tanggal mundur / <em>backdate</em> tanpa menimpa
            harga live hari ini), dan <strong>Alasan / Sumber Harga</strong>.{' '}
            <span className="block mt-1 text-blue-900">
              <strong>Manfaat Utama:</strong> (1) <em>Deteksi Dini Inflasi Sembako</em> selama tenor
              cicilan 10–12 bulan agar kenaikan harga beras/minyak tidak menggerus keuntungan tanpa
              disadari; (2) <em>Menghitung Potensi Margin Bersih Live yang Akurat</em> setelah
              dipotong <strong>Reward Kolektor 7%</strong>; (3) <em>Validasi Kelayakan vs Bunga
              Simpanan Bank</em> secara langsung di Dashboard — memastikan usaha tetap lebih
              menguntungkan daripada menyimpan dana di deposito/tabungan bank; (4) <em>Dasar Penentuan
              Waktu Belanja &amp; Harga Paket Baru</em> agar tidak rugi di periode berikutnya.
            </span>
          </React.Fragment>,
          <React.Fragment key="m4">
            <strong>Aksi Riwayat Harga (Ikon Jam Biru 🕒):</strong> Klik ikon{' '}
            <strong>Jam Biru</strong> pada kolom Aksi untuk melihat seluruh kronologi perubahan harga
            (waktu WIB, <strong>Modal Lama → Baru</strong>, <strong>Jual Lama → Baru</strong>, dan
            alasan) yang tersimpan permanen (<em>immutable</em>).{' '}
            <span className="block mt-1 text-blue-900">
              <strong>Manfaat Utama:</strong> (1) <em>Membaca Pola Musiman Harga</em> (kapan harga
              sembako cenderung murah untuk beli stok lebih awal vs mahal menjelang hari raya); (2){' '}
              <em>Membentuk Grafik Tren Global &amp; Per Barang</em> di Dashboard secara akurat; (3){' '}
              <em>Jejak Audit Transparan</em> bagi Owner/Super Admin untuk memantau kewajaran harga
              belanja antar periode dan sebagai bahan negosiasi harga ke supplier.
            </span>
          </React.Fragment>,
          <React.Fragment key="m5">
            <strong>Simulasi Dampak Kenaikan Harga (Slide-Over Mengambang):</strong> Klik langsung
            pada baris barang mana pun (atau klik tombol <em>Simulasi Dampak Harga</em> di header)
            untuk membuka Panel Slide-Over di sisi kanan layar. Masukkan angka simulasi modal baru
            untuk melihat langsung paket mana saja yang terdampak, kenaikan HPP-nya, serta perubahan
            persentase margin sebelum Anda memutuskan klik <em>Terapkan Perubahan</em>.
          </React.Fragment>,
          <React.Fragment key="m6">
            <strong>Analisa Kontrak Live &amp; Export CSV:</strong> Klik <em>Analisa Kontrak Live</em>{' '}
            untuk membuka laporan rinci perbandingan HPP Terkunci vs HPP Live pada seluruh kontrak
            aktif yang belum dikirim (termasuk deteksi kontrak bermargin negatif), atau klik{' '}
            <em>Export CSV</em> untuk mengunduh rekap seluruh SKU dan tren harga ke Excel.
          </React.Fragment>,
        ]}
        noteLabel="Catatan Penting"
        note={
          <>
            Data <strong>Harga Modal (HPP)</strong> dan <strong>Riwayat Harga</strong> hanya dapat
            diakses oleh Admin/Owner/Super Admin dan <strong>tidak pernah ditampilkan</strong> di
            aplikasi Mobile Kolektor. Perubahan harga live tidak mengubah HPP kontrak konsumen lama
            yang sudah terkunci di <code>subscription_items</code>, melainkan digunakan untuk
            menghitung proyeksi margin bersih live &amp; acuan penetapan harga paket baru.
          </>
        }
      />

      {/* 4 KPI Cards persis Master_Brg.jpeg */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardBody className="p-5">
            <p className="text-xs font-medium text-slate-500">Total SKU Barang</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900">{scopedProducts.length} Item</p>
            <p className="mt-1 text-xs text-slate-500">
              {sembakoCount} Sembako • {nonSembakoCount} Minuman &amp; Snack
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-5">
            <p className="text-xs font-medium text-slate-500">Rata-rata Margin Barang</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900">
              {persenLangsung(avgMarginPct)}
            </p>
            <span className="mt-1.5 inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              Margin kotor estimasi jual
            </span>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-5">
            <p className="text-xs font-medium text-slate-500">Barang Mengalami Kenaikan</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900">
              {increasedProducts.length} Item
            </p>
            <p className="mt-1 text-xs text-slate-500">Dibanding harga modal awal</p>
          </CardBody>
        </Card>

        <Card>
          <CardBody className="p-5">
            <p className="text-xs font-medium text-slate-500">Dampak HPP Paket Terbesar</p>
            <p className="mt-1.5 truncate text-lg font-bold text-slate-900">
              {topImpactProduct?.product.name ?? '-'}
            </p>
            <span className="mt-1.5 inline-block rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
              Mempengaruhi {topImpactProduct?.pkgCount ?? 0} paket aktif
            </span>
          </CardBody>
        </Card>
      </div>

      {/* Filter Row */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari SKU, nama barang, kategori..."
            className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-3 text-xs text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
          className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700"
        >
          <option value="">Kategori: Semua</option>
          {PRODUCT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={priceStatusFilter}
          onChange={(e) => {
            setPriceStatusFilter(e.target.value as 'all' | 'increased' | 'stable');
            setPage(1);
          }}
          className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700"
        >
          <option value="all">Status Harga: Semua</option>
          <option value="increased">Status Harga: Ada Kenaikan</option>
          <option value="stable">Status Harga: Tetap / Turun</option>
        </select>
      </div>

      {/* Main Full-Width Product Table */}
      <Card>
        <div className="border-b border-slate-100 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">Master Produk &amp; Analisa Harga</h2>
          <span className="text-xs text-slate-500">Klik baris untuk simulasi kenaikan harga modal</span>
        </div>

        <Table>
          <Thead>
            <Tr>
              <Th align="center" className="w-16 px-2">Gambar</Th>
              <Th className="px-2">SKU</Th>
              <Th className="px-2">Nama Barang</Th>
              <Th align="right" className="px-2">Modal Awal</Th>
              <Th align="right" className="px-2">Modal Saat Ini</Th>
              <Th align="right" className="px-2">Jual Estimasi</Th>
              <Th className="px-2">Kenaikan / Tren</Th>
              <Th className="px-2">Dampak Paket</Th>
              <Th align="right" className="px-2">Aksi</Th>
            </Tr>
          </Thead>
          <Tbody>
            {paged.map((p, rowIdx) => {
              const initCost = initialCostMap.get(p.id) ?? p.current_cost_price;
              const diff = p.current_cost_price - initCost;
              const pct = initCost > 0 ? (diff / initCost) * 100 : 0;
              const usedCount = pkgUsageMap.get(p.id)?.length ?? 0;
              const isSelected = simProduct?.id === p.id;
              const imgUrl = p.image_path ? imageUrlMap.get(p.image_path) : undefined;
              const isUploading = uploadingProdId === p.id;
              const tipPosClass =
                rowIdx === 0
                  ? 'top-full mt-1.5 right-0'
                  : 'bottom-full mb-1.5 right-0';
              const leftTipPosClass =
                rowIdx === 0
                  ? 'top-full mt-1.5 left-0'
                  : 'bottom-full mb-1.5 left-0';

              return (
                <Tr
                  key={p.id}
                  onClick={() => openSimulator(p)}
                  className={isSelected ? 'bg-blue-50/50' : ''}
                >
                  <Td align="center" className="px-2" onClick={(e) => e.stopPropagation()}>
                    {isUploading ? (
                      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 text-[10px] font-bold text-blue-600 animate-pulse">
                        ...
                      </div>
                    ) : imgUrl ? (
                      <div className="relative mx-auto inline-flex">
                        <button
                          type="button"
                          onClick={() => setPreviewImageProd(p)}
                          title="Klik untuk memperbesar gambar barang"
                          className="h-10 w-10 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs hover:ring-2 hover:ring-blue-500/40 transition-all cursor-zoom-in"
                        >
                          <img
                            src={imgUrl}
                            alt={p.name}
                            className="h-full w-full object-cover"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerQuickUpload(p)}
                          title="Ganti gambar barang"
                          aria-label={`Ganti gambar ${p.name}`}
                          className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border border-white bg-blue-600 text-white shadow-xs hover:bg-blue-700 cursor-pointer"
                        >
                          <Camera className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    ) : (
                      <span className="group/img relative inline-flex">
                        <button
                          type="button"
                          onClick={() => triggerQuickUpload(p)}
                          aria-label={`Upload gambar ${p.name}`}
                          title="Upload Gambar Barang (JPG/PNG/WebP, maks 3 MB)"
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-dashed border-blue-300 bg-blue-50/50 text-blue-600 hover:border-blue-500 hover:bg-blue-100/70 transition-colors cursor-pointer"
                        >
                          <ImagePlus className="h-4 w-4" />
                        </button>
                        <span
                          role="tooltip"
                          className={`pointer-events-none invisible opacity-0 group-hover/img:visible group-hover/img:opacity-100 transition-opacity absolute ${leftTipPosClass} z-40 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-white shadow-lg`}
                        >
                          Upload Gambar
                        </span>
                      </span>
                    )}
                  </Td>
                  <Td className="px-2">
                    <span className="font-mono text-[11px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded whitespace-nowrap">
                      {p.sku}
                    </span>
                    {isSuperAdmin && (
                      <div className="mt-1">
                        <TenantBadge tenantId={p.tenant_id} />
                      </div>
                    )}
                  </Td>
                  <Td className="px-2">
                    <p className="font-semibold text-slate-900 leading-snug">{p.name}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {p.category} • Satuan: {p.unit}
                    </p>
                  </Td>
                  <Td align="right" className="px-2 font-mono text-slate-600 tabular-nums">
                    {rupiah(initCost)}
                  </Td>
                  <Td align="right" className="px-2 font-mono font-bold text-slate-900 tabular-nums">
                    {rupiah(p.current_cost_price)}
                  </Td>
                  <Td align="right" className="px-2 font-mono text-slate-700 tabular-nums">
                    {rupiah(p.estimated_sell_price)}
                  </Td>
                  <Td className="px-2">
                    {diff > 0 ? (
                      <div className="inline-flex flex-col rounded-lg bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                        <span>+{persenLangsung(pct)}</span>
                        <span className="font-normal text-[10px]">Naik {rupiah(diff)}</span>
                      </div>
                    ) : diff < 0 ? (
                      <div className="inline-flex flex-col rounded-lg bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        <span>{persenLangsung(pct)}</span>
                        <span className="font-normal text-[10px]">Turun</span>
                      </div>
                    ) : (
                      <span className="inline-block rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                        0,0% (Tetap)
                      </span>
                    )}
                  </Td>
                  <Td className="px-2 text-slate-600 whitespace-nowrap">
                    <strong>{usedCount}</strong> Paket
                  </Td>
                  <Td align="right" className="px-2">
                    <div
                      className="inline-flex items-center justify-end gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="group/tip relative inline-flex">
                        <button
                          type="button"
                          onClick={() => openRecordPrice(p)}
                          aria-label="Catat Harga Baru"
                          title="Catat Harga Baru"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-200/80 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-900 transition-colors cursor-pointer"
                        >
                          <TrendingUp className="h-3.5 w-3.5" />
                        </button>
                        <span
                          role="tooltip"
                          className={`pointer-events-none invisible opacity-0 group-hover/tip:visible group-hover/tip:opacity-100 transition-opacity absolute ${tipPosClass} z-40 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-white shadow-lg`}
                        >
                          Catat Harga Baru
                        </span>
                      </span>
                      <span className="group/tip relative inline-flex">
                        <button
                          type="button"
                          onClick={() => setHistoryModalProd(p)}
                          aria-label="Riwayat Harga"
                          title="Riwayat Harga"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-blue-200/80 bg-blue-50/70 text-blue-600 hover:bg-blue-100 hover:text-blue-800 transition-colors cursor-pointer"
                        >
                          <History className="h-3.5 w-3.5" />
                        </button>
                        <span
                          role="tooltip"
                          className={`pointer-events-none invisible opacity-0 group-hover/tip:visible group-hover/tip:opacity-100 transition-opacity absolute ${tipPosClass} z-40 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-white shadow-lg`}
                        >
                          Riwayat Harga
                        </span>
                      </span>
                      <span className="group/tip relative inline-flex">
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          aria-label="Ubah Barang"
                          title="Ubah Barang"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-indigo-200/80 bg-indigo-50/70 text-indigo-600 hover:bg-indigo-100 hover:text-indigo-800 transition-colors cursor-pointer"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <span
                          role="tooltip"
                          className={`pointer-events-none invisible opacity-0 group-hover/tip:visible group-hover/tip:opacity-100 transition-opacity absolute ${tipPosClass} z-40 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-white shadow-lg`}
                        >
                          Ubah Barang
                        </span>
                      </span>
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </Tbody>
        </Table>

        <Pagination
          page={page}
          pageSize={pageSize}
          total={filtered.length}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </Card>

      {/* Floating Slide-Over Drawer: Analisa Dampak Kenaikan Harga */}
      <SlideOverDrawer
        open={Boolean(simProduct)}
        onClose={() => setSimProduct(null)}
        title="Analisa Dampak Kenaikan Harga"
        subtitle="Simulasi perubahan modal item terhadap margin paket"
        widthClass="max-w-[440px]"
      >
        {simProduct && (
          <>
              <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 border border-slate-200/70">
                {simProduct.name} ({simProduct.sku})
                <span className="block text-xs font-normal text-slate-500 mt-0.5">
                  Modal saat ini: <strong className="font-mono">{rupiah(simProduct.current_cost_price)}</strong> / {simProduct.unit}
                </span>
              </div>

              <MoneyInput
                label="Simulasi Harga Modal Baru"
                value={simNewCost}
                onChange={setSimNewCost}
                hint={
                  simNewCost !== simProduct.current_cost_price
                    ? `Selisih: ${simNewCost > simProduct.current_cost_price ? '+' : ''}${rupiah(
                        simNewCost - simProduct.current_cost_price
                      )} (${persenLangsung(
                        simProduct.current_cost_price > 0
                          ? ((simNewCost - simProduct.current_cost_price) / simProduct.current_cost_price) * 100
                          : 0
                      )})`
                    : 'Masukkan nominal modal baru untuk melihat dampaknya'
                }
              />

              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-800">Impact on Paket</p>
                {simImpacts.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-xl border border-dashed border-slate-200 p-3 text-center">
                    Barang ini belum dipakai di BOM paket mana pun.
                  </p>
                ) : (
                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-3 py-2 text-left font-semibold">Paket</th>
                          <th className="px-3 py-2 text-right font-semibold">HPP Naik</th>
                          <th className="px-3 py-2 text-right font-semibold">Margin</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {simImpacts.map((imp) => (
                          <tr key={imp.packageId}>
                            <td className="px-3 py-2 font-medium text-slate-800">
                              {imp.packageName}
                              <span className="block text-[10px] text-slate-400">Qty: {imp.qty}</span>
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-rose-600 whitespace-nowrap">
                              {imp.hppDelta >= 0 ? `+${rupiah(imp.hppDelta)}` : rupiah(imp.hppDelta)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-[11px] whitespace-nowrap">
                              {persenLangsung(imp.oldPct)} →{' '}
                              <strong className={imp.newPct < 10 ? 'text-rose-600' : 'text-slate-900'}>
                                {persenLangsung(imp.newPct)}
                              </strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                <div>
                  <p className="font-bold">Rekomendasi:</p>
                  <p className="mt-0.5 leading-relaxed">
                    Sesuaikan harga jual paket untuk kontrak periode berikutnya atau pertimbangkan opsi
                    supplier lain. Kontrak konsumen lama tetap terkunci pada snapshot awal.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <Button
                  variant="primary"
                  className="flex-1"
                  loading={applyingSim}
                  disabled={simNewCost === simProduct.current_cost_price}
                  onClick={applySimulation}
                >
                  Terapkan Perubahan
                </Button>
                <Button variant="outline" onClick={() => setSimProduct(null)}>
                  Batal
                </Button>
              </div>
          </>
        )}
      </SlideOverDrawer>

      {/* Input File Tersembunyi untuk Upload Cepat 1-Klik dari Baris Tabel */}
      <input
        ref={quickFileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleQuickFileSelected}
        className="hidden"
      />

      {/* Modal Tambah / Edit Barang */}
      <Modal
        open={modalOpen}
        onClose={() => {
          if (saving) return;
          clearModalPreviewUrl();
          setModalOpen(false);
        }}
        title={editing ? `Ubah Barang ${editing.sku}` : 'Tambah Master Barang'}
        subtitle="Kelola SKU, satuan, harga modal/jual live, dan foto barang."
        headerTone="primary"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                clearModalPreviewUrl();
                setModalOpen(false);
              }}
              disabled={saving}
            >
              Batal
            </Button>
            <Button type="submit" form="form-product" loading={saving}>
              Simpan Barang
            </Button>
          </>
        }
      >
        <form id="form-product" onSubmit={handleSave} className="space-y-3.5">
          {!editing && !myTenantId && (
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
            <Input
              label="SKU"
              tone="tinted"
              required
              placeholder="BRS-5KG"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
            />
            <Input
              label="Nama Barang"
              tone="tinted"
              required
              placeholder="Beras Premium 5kg"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Kategori"
              tone="tinted"
              value={category}
              onChange={(e) => setCategory(e.target.value as ProductCategory)}
              options={PRODUCT_CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
            <Select
              label="Satuan"
              tone="tinted"
              value={unit}
              onChange={(e) => setUnit(e.target.value as ProductUnit)}
              options={PRODUCT_UNITS.map((u) => ({ value: u, label: u }))}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <MoneyInput
              label="Harga Modal / HPP (Live)"
              tone="tinted"
              value={costPrice}
              onChange={setCostPrice}
              required
            />
            <MoneyInput
              label="Estimasi Harga Jual"
              tone="tinted"
              value={sellPrice}
              onChange={setSellPrice}
              required
            />
          </div>

          {/* Upload Gambar Barang */}
          <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-blue-950">
                Gambar / Foto Barang (Opsional)
              </p>
              <span className="text-[10.5px] text-slate-500">JPG, PNG, WebP • Maks 3 MB</span>
            </div>
            <input
              ref={modalFileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleModalImagePicked}
              className="hidden"
            />
            <div className="flex items-center gap-3">
              {modalImagePreview ? (
                <img
                  src={modalImagePreview}
                  alt="Pratinjau barang"
                  className="h-16 w-16 shrink-0 rounded-xl border border-slate-200 bg-white object-cover shadow-2xs"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-dashed border-blue-300 bg-white text-blue-400">
                  <ImagePlus className="h-6 w-6" />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => modalFileInputRef.current?.click()}
                  className="border-blue-200 bg-white text-blue-700 hover:bg-blue-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {modalImagePreview ? 'Ganti Gambar' : 'Pilih Gambar'}
                </Button>
                {modalImagePreview && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      clearModalPreviewUrl();
                      setModalImageFile(null);
                      setModalImagePreview(null);
                      setModalRemoveImage(true);
                    }}
                    className="border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus
                  </Button>
                )}
              </div>
            </div>
          </div>

          <Textarea
            label="Catatan (Opsional)"
            tone="tinted"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            Barang aktif
          </label>
        </form>
      </Modal>

      {/* Modal Pratinjau Zoom Gambar Barang */}
      <Modal
        open={Boolean(previewImageProd)}
        onClose={() => setPreviewImageProd(null)}
        title={previewImageProd ? `${previewImageProd.name} (${previewImageProd.sku})` : 'Gambar Barang'}
        subtitle={
          previewImageProd
            ? `${previewImageProd.category} • Satuan: ${previewImageProd.unit} • Modal Live: ${rupiah(previewImageProd.current_cost_price)}`
            : undefined
        }
        headerTone="primary"
        maxWidth="lg"
        footer={
          previewImageProd && (
            <>
              <Button
                variant="outline"
                onClick={() => void handleRemoveProductImage(previewImageProd)}
                disabled={uploadingProdId === previewImageProd.id}
                className="border-rose-200 text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-4 w-4" />
                Hapus Gambar
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  const p = previewImageProd;
                  setPreviewImageProd(null);
                  triggerQuickUpload(p);
                }}
              >
                <Camera className="h-4 w-4" />
                Ganti Gambar
              </Button>
            </>
          )
        }
      >
        {previewImageProd?.image_path && imageUrlMap.get(previewImageProd.image_path) && (
          <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <img
              src={imageUrlMap.get(previewImageProd.image_path)!}
              alt={previewImageProd.name}
              className="max-h-[60vh] w-auto rounded-xl object-contain"
            />
          </div>
        )}
      </Modal>

      {/* Modal Riwayat Harga */}
      <Modal
        open={Boolean(historyModalProd)}
        onClose={() => setHistoryModalProd(null)}
        title={`Riwayat Harga — ${historyModalProd?.name ?? ''}`}
        subtitle="Sumber: product_price_history (append-only / immutable)"
        headerTone="primary"
        maxWidth="2xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setHistoryModalProd(null)}>
              Tutup
            </Button>
            {historyModalProd && (
              <Button
                variant="primary"
                onClick={() => {
                  const target = historyModalProd;
                  setHistoryModalProd(null);
                  openRecordPrice(target);
                }}
              >
                <Plus className="h-4 w-4" />
                Catat Harga Baru
              </Button>
            )}
          </>
        }
      >
        <Table>
          <Thead>
            <Tr>
              <Th>Waktu (WIB)</Th>
              <Th align="right">Modal Lama → Baru</Th>
              <Th align="right">Jual Lama → Baru</Th>
              <Th>Keterangan</Th>
            </Tr>
          </Thead>
          <Tbody>
            {allHistory
              .filter((h) => h.product_id === historyModalProd?.id)
              .map((h) => (
                <Tr key={h.id}>
                  <Td className="text-xs whitespace-nowrap">{tanggalJamWIB(h.changed_at)}</Td>
                  <Td align="right" className="font-mono text-xs">
                    {h.old_cost_price === null
                      ? rupiah(h.new_cost_price)
                      : `${rupiah(h.old_cost_price)} → ${rupiah(h.new_cost_price)}`}
                  </Td>
                  <Td align="right" className="font-mono text-xs">
                    {h.old_sell_price === null
                      ? rupiah(h.new_sell_price)
                      : `${rupiah(h.old_sell_price)} → ${rupiah(h.new_sell_price)}`}
                  </Td>
                  <Td className="text-xs text-slate-500">{h.reason || '-'}</Td>
                </Tr>
              ))}
          </Tbody>
        </Table>
      </Modal>

      {/* Modal Input Cepat Catat Harga Pasar */}
      <RecordPriceModal
        open={recordPriceOpen}
        onClose={() => setRecordPriceOpen(false)}
        products={scopedProducts}
        initialProductId={recordPriceProdId}
        onRecorded={() => {
          void load(true);
        }}
      />
    </div>
  );
}
