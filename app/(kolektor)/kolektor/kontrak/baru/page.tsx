'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Box,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Info,
  LocateFixed,
  MessageCircle,
  User,
  UserPlus,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchAppSettings,
  fetchArisanPeriods,
  fetchConsumers,
  fetchPackageItems,
  fetchPackages,
} from '@/lib/queries';
import { createSubscriptionRpc } from '@/lib/rpc';
import { generateUuid, persenDariRasio, rupiah, todayWibIso } from '@/lib/format';
import { TENOR_OPTIONS } from '@/lib/constants';
import type {
  AppSettings,
  ArisanPeriod,
  Consumer,
  Package as PackageRow,
  PackageItem,
} from '@/lib/types';
import { Button, ErrorBanner, Input, Select, Spinner, useToast } from '@/components/ui';
import { MoneyInput } from '@/components/MoneyInput';
import { useKolektorShell } from '@/components/KolektorShell';
import { useSupabaseRealtime } from '@/lib/useRealtime';

/**
 * Daftar Konsumen Baru & Buat Kontrak (/kolektor/kontrak/baru)
 * Selaras screenshot Mobile-APP #2 (Daftar Konsumen Baru):
 * - Native mobile header (← Daftar Konsumen Baru + Langkah 1 dari 1 • Formulir)
 * - 1-step registration: Data Pribadi Konsumen + Pilihan Paket & Tenor (pills) + Rincian & Estimasi Reward 7%
 * - Juga mendukung mode "Member Lama" bila kolektor ingin menambah kontrak ke konsumen terdaftar (?consumerId=...)
 * TANPA HPP sama sekali (hanya unit_sell_price dari package_items).
 * Tulis: INSERT consumers + RPC rpc_create_subscription (idempotent)
 */
export default function KolektorKontrakBaruPage() {
  return (
    <React.Suspense fallback={<Spinner label="Memuat formulir pendaftaran..." />}>
      <KolektorKontrakBaruContent />
    </React.Suspense>
  );
}

function KolektorKontrakBaruContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const shell = useKolektorShell();

  const preselectedConsumerId = searchParams.get('consumerId') ?? '';

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [consumers, setConsumers] = React.useState<Consumer[]>([]);
  const [packages, setPackages] = React.useState<PackageRow[]>([]);
  const [packageItems, setPackageItems] = React.useState<PackageItem[]>([]);
  const [periods, setPeriods] = React.useState<ArisanPeriod[]>([]);
  const [settings, setSettings] = React.useState<AppSettings | null>(null);

  // Mode: Konsumen Baru (default sesuai screenshot) atau Member Lama
  const [mode, setMode] = React.useState<'new' | 'existing'>(
    preselectedConsumerId ? 'existing' : 'new'
  );

  // Data Pribadi Konsumen Baru
  const [fullName, setFullName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [address, setAddress] = React.useState('');
  const [latitudeStr, setLatitudeStr] = React.useState('');
  const [longitudeStr, setLongitudeStr] = React.useState('');
  const [locating, setLocating] = React.useState(false);
  const [coordTipOpen, setCoordTipOpen] = React.useState(false);

  // Member Lama
  const [consumerId, setConsumerId] = React.useState(preselectedConsumerId);

  // Pilihan Paket & Cicilan
  const [packageId, setPackageId] = React.useState('');
  const [tenor, setTenor] = React.useState<10 | 11 | 12>(12);
  const [startDate, setStartDate] = React.useState(todayWibIso());
  const [downPayment, setDownPayment] = React.useState(0);
  const [periodId, setPeriodId] = React.useState('');
  const [showAdvanced, setShowAdvanced] = React.useState(false);
  const [agreed, setAgreed] = React.useState(true);

  const [submitting, setSubmitting] = React.useState(false);
  const [createdSubId, setCreatedSubId] = React.useState<string | null>(null);
  const idempotencyRef = React.useRef<string>(generateUuid());

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [cList, pkgList, piList, perList, settList] = await Promise.all([
        fetchConsumers(supabase),
        fetchPackages(supabase),
        fetchPackageItems(supabase),
        fetchArisanPeriods(supabase),
        fetchAppSettings(supabase),
      ]);
      const activePkgs = pkgList.filter((p) => p.is_active);
      const activePers = perList.filter((p) => p.is_active);
      setConsumers(cList);
      setPackages(activePkgs);
      setPackageItems(piList);
      setPeriods(activePers);
      setSettings(settList[0] ?? null);
      if (activePkgs[0]) setPackageId((prev) => prev || activePkgs[0].id);
      if (activePers[0]) setPeriodId((prev) => prev || activePers[0].id);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat katalog paket.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(
    ['consumers', 'packages', 'package_items', 'arisan_periods'],
    () => {
      void load(true);
    }
  );

  const getPackageNetPrice = React.useCallback(
    (pkg: PackageRow) => {
      const items = packageItems.filter((i) => i.package_id === pkg.id);
      const gross = items.reduce((acc, it) => acc + it.qty * it.unit_sell_price, 0);
      return Math.max(0, gross - pkg.bundle_discount_amount);
    },
    [packageItems]
  );

  const selectedPackage = packages.find((p) => p.id === packageId) ?? null;
  const selectedItems = React.useMemo(
    () => packageItems.filter((i) => i.package_id === packageId),
    [packageItems, packageId]
  );
  const packageSellPrice = selectedPackage ? getPackageNetPrice(selectedPackage) : 0;

  const rewardRate = settings?.default_reward_rate ?? 0.07;
  const financed = Math.max(0, packageSellPrice - downPayment);
  const monthlyBase = tenor > 0 ? Math.floor(financed / tenor) : 0;
  const totalRewardEstimate = Math.round(packageSellPrice * rewardRate);
  const monthlyRewardEstimate = tenor > 0 ? Math.round(monthlyBase * rewardRate) : 0;

  const dayOfMonth = startDate ? Number(startDate.slice(8, 10)) || 15 : 15;
  const selectedPeriod = periods.find((p) => p.id === periodId);

  const handleLatitudeChange = (raw: string) => {
    if (raw.includes(',')) {
      const parts = raw.split(',').map((s) => s.trim());
      if (parts.length >= 2 && parts[0] && parts[1]) {
        setLatitudeStr(parts[0]);
        setLongitudeStr(parts[1]);
        return;
      }
    }
    setLatitudeStr(raw);
  };

  const handleGetCurrentLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      toast.error('GPS tidak tersedia', 'Perangkat atau browser ini tidak mendukung Geolocation.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitudeStr(pos.coords.latitude.toFixed(6));
        setLongitudeStr(pos.coords.longitude.toFixed(6));
        setLocating(false);
        toast.success(
          'Koordinat GPS terisi',
          `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`
        );
      },
      (err) => {
        setLocating(false);
        toast.error('Gagal mengambil lokasi GPS', err.message || 'Pastikan izin lokasi aktif.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreed) {
      toast.error('Konfirmasi diperlukan', 'Centang persetujuan ketentuan tabungan terlebih dahulu.');
      return;
    }
    if (!packageId || packageSellPrice <= 0) {
      toast.error('Paket belum dipilih', 'Pilih paket arisan terlebih dahulu.');
      return;
    }
    if (downPayment >= packageSellPrice) {
      toast.error('DP terlalu besar', 'Uang muka (DP) harus lebih kecil dari total harga paket.');
      return;
    }

    setSubmitting(true);
    try {
      const supabase = createClient();
      let targetConsumerId = consumerId;

      if (mode === 'new') {
        if (!fullName.trim() || !phone.trim()) {
          throw new Error('Nama lengkap dan nomor WhatsApp wajib diisi.');
        }
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) throw new Error('Sesi login berakhir.');

        const { data: profile, error: profErr } = await supabase
          .from('profiles')
          .select('tenant_id, collector_id')
          .eq('id', user.id)
          .single();
        if (profErr || !profile?.tenant_id || !profile?.collector_id) {
          throw new Error('Profil kolektor tidak ditemukan.');
        }

        const latTrim = latitudeStr.trim();
        const lngTrim = longitudeStr.trim();
        let parsedLat: number | null = null;
        let parsedLng: number | null = null;
        if (latTrim !== '' || lngTrim !== '') {
          if (latTrim === '' || lngTrim === '') {
            throw new Error('Latitude dan Longitude harus diisi berpasangan (atau kosongkan keduanya).');
          }
          parsedLat = Number(latTrim.replace(',', '.'));
          parsedLng = Number(lngTrim.replace(',', '.'));
          if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
            throw new Error('Nilai Latitude harus berupa angka antara -90 sampai 90.');
          }
          if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
            throw new Error('Nilai Longitude harus berupa angka antara -180 sampai 180.');
          }
        }

        const { data: createdConsumer, error: insErr } = await supabase
          .from('consumers')
          .insert({
            tenant_id: profile.tenant_id,
            collector_id: profile.collector_id,
            consumer_code: '',
            full_name: fullName.trim(),
            phone: phone.trim(),
            address: address.trim() || null,
            latitude: parsedLat,
            longitude: parsedLng,
          })
          .select('id')
          .single();
        if (insErr || !createdConsumer) {
          throw new Error(insErr?.message ?? 'Gagal mendaftarkan konsumen.');
        }
        targetConsumerId = createdConsumer.id;
      } else if (!targetConsumerId) {
        throw new Error('Pilih konsumen yang terdaftar.');
      }

      const subId = await createSubscriptionRpc(supabase, {
        p_consumer_id: targetConsumerId,
        p_package_id: packageId,
        p_tenor_months: tenor,
        p_start_date: startDate,
        p_down_payment_amount: downPayment,
        p_period_id: periodId || undefined,
        p_idempotency_key: idempotencyRef.current,
      });

      setCreatedSubId(subId);
      idempotencyRef.current = generateUuid();
      toast.success(
        'Konsumen & kontrak berhasil didaftarkan!',
        'Jadwal cicilan anti-selisih otomatis aktif.'
      );
    } catch (err) {
      toast.error('Gagal mendaftarkan', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <Spinner label="Memuat formulir konsumen baru..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  if (createdSubId) {
    return (
      <div className="space-y-4 pt-6">
        <div className="rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-xs space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
            <CheckCircle2 className="h-8 w-8" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Pendaftaran Berhasil!</h1>
            <p className="mt-1 text-xs text-slate-600">
              Harga paket telah dikunci sebesar{' '}
              <strong className="font-mono">{rupiah(packageSellPrice)}</strong> dengan jadwal cicilan{' '}
              {tenor} bulan tanpa selisih.
            </p>
          </div>
          <div className="space-y-2.5 pt-2">
            <Link href={`/kolektor/setoran?subscriptionId=${createdSubId}`} className="block">
              <Button size="lg" className="w-full">
                Catat Setoran Pertama
              </Button>
            </Link>
            <Link href={`/kolektor/kontrak/${createdSubId}`} className="block">
              <Button variant="outline" size="lg" className="w-full">
                Lihat Kartu Cicilan
              </Button>
            </Link>
            <Link href="/kolektor" className="block">
              <Button variant="ghost" size="md" className="w-full">
                Kembali ke Beranda
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const contentsSummary = selectedItems
    .map((it) => `${it.product_name_cache} ${it.qty} ${it.product_unit_cache}`)
    .join(', ');

  return (
    <div className="space-y-5">
      {/* Native Mobile Header (Daftar Konsumen Baru) */}
      <div className="flex items-start justify-between gap-2 border-b border-slate-200/80 pb-3.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => router.back()}
            aria-label="Kembali"
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-blue-600 hover:bg-blue-50 cursor-pointer"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-bold tracking-tight text-slate-900">Daftar Konsumen Baru</h1>
            <p className="truncate text-xs text-slate-500">
              Kolektor: {shell?.session.profile.full_name ?? 'Kolektor'}
              {shell?.collectorArea ? ` • Area: ${shell.collectorArea}` : ''}
            </p>
          </div>
        </div>

        <div className="text-right shrink-0">
          <p className="text-[11px] font-medium text-slate-500">Langkah 1 dari 1</p>
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'new' ? 'existing' : 'new'))}
            className="mt-0.5 inline-flex items-center rounded-full bg-slate-200/80 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-blue-100 hover:text-blue-700 cursor-pointer"
          >
            {mode === 'new' ? 'Member Lama?' : 'Konsumen Baru?'}
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* SECTION 1: DATA PRIBADI KONSUMEN */}
        <div className="space-y-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            {mode === 'new' ? 'Data Pribadi Konsumen' : 'Pilih Member Terdaftar'}
          </p>

          {mode === 'new' ? (
            <>
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  Nama Lengkap Konsumen <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Contoh: Maria Kalengkongan"
                    className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  No. WhatsApp <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <MessageCircle className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0812-4455-9988"
                    className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  Alamat Pengantaran Sembako &amp; Minuman <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={2}
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Jl. Contoh No. 14, Kelurahan, Kecamatan..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              {/* Koordinat Lokasi (Opsional — GPS / Tempel Google Maps) */}
              <div className="rounded-2xl border border-blue-200/80 bg-blue-50/40 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-semibold text-blue-950">
                      Koordinat Lokasi (Lat &amp; Lng)
                    </p>
                    <span className="relative inline-flex shrink-0 items-center">
                      <button
                        type="button"
                        aria-label="Bisa tempel langsung format Google Maps"
                        onClick={() => setCoordTipOpen((v) => !v)}
                        onBlur={() => setCoordTipOpen(false)}
                        className="inline-flex items-center justify-center rounded-full p-0.5 text-blue-600 hover:text-blue-800 cursor-pointer"
                      >
                        <Info className="h-3.5 w-3.5" />
                      </button>
                      {coordTipOpen && (
                        <span
                          role="tooltip"
                          className="absolute left-0 bottom-full mb-1.5 z-50 w-60 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-normal leading-snug text-white shadow-lg"
                        >
                          Bisa tempel langsung format Google Maps (mis. -7.297489, 112.737523) ke
                          kolom Latitude.
                        </span>
                      )}
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    loading={locating}
                    onClick={handleGetCurrentLocation}
                    className="border-blue-200 bg-white text-blue-700 hover:bg-blue-50"
                  >
                    <LocateFixed className="h-3.5 w-3.5 text-blue-600" />
                    Ambil GPS
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <Input
                    label="Latitude"
                    labelBadge="-90 s/d 90"
                    tone="tinted"
                    placeholder="-7.297489"
                    value={latitudeStr}
                    onChange={(e) => handleLatitudeChange(e.target.value)}
                  />
                  <Input
                    label="Longitude"
                    labelBadge="-180 s/d 180"
                    tone="tinted"
                    placeholder="112.737523"
                    value={longitudeStr}
                    onChange={(e) => setLongitudeStr(e.target.value)}
                  />
                </div>
                {latitudeStr.trim() !== '' &&
                  longitudeStr.trim() !== '' &&
                  Number.isFinite(Number(latitudeStr.replace(',', '.'))) &&
                  Number.isFinite(Number(longitudeStr.replace(',', '.'))) && (
                    <a
                      href={`https://www.google.com/maps?q=${Number(latitudeStr.replace(',', '.'))},${Number(longitudeStr.replace(',', '.'))}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Pratinjau titik di Google Maps
                    </a>
                  )}
              </div>
            </>
          ) : (
            <Select
              label="Pilih Konsumen"
              required
              placeholder="-- Pilih konsumen dari daftar Anda --"
              value={consumerId}
              onChange={(e) => setConsumerId(e.target.value)}
              options={consumers.map((c) => ({
                value: c.id,
                label: `${c.full_name} (${c.consumer_code} • ${c.phone})`,
              }))}
            />
          )}
        </div>

        {/* SECTION 2: PILIHAN PAKET & CICILAN */}
        <div className="space-y-3.5 pt-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Pilihan Paket &amp; Cicilan
          </p>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-800">
              Pilih Paket {selectedPeriod ? selectedPeriod.name : 'Arisan'}{' '}
              <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <Box className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <select
                required
                value={packageId}
                onChange={(e) => {
                  setPackageId(e.target.value);
                  setDownPayment(0);
                }}
                className="h-11 w-full appearance-none rounded-xl border border-slate-200 bg-white pl-10 pr-9 text-sm font-medium text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="">-- Pilih paket aktif --</option>
                {packages.map((pkg) => (
                  <option key={pkg.id} value={pkg.id}>
                    {pkg.name} ({pkg.code}) — {rupiah(getPackageNetPrice(pkg))}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </div>
            {contentsSummary && (
              <p className="text-xs font-medium text-emerald-700 leading-relaxed">
                Isi: {contentsSummary}
              </p>
            )}
          </div>

          {/* Tenor Pills (10 Bln / 11 Bln / 12 Bln) */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-800">
              Tenor Cicilan <span className="text-rose-500">*</span>
            </label>
            <div className="flex flex-wrap gap-2">
              {TENOR_OPTIONS.map((t) => {
                const active = tenor === t;
                const perMonth =
                  packageSellPrice > 0 ? Math.floor((packageSellPrice - downPayment) / t) : 0;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTenor(t)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {active && <Check className="h-3.5 w-3.5" />}
                    <span>
                      {t} Bln{perMonth > 0 ? ` (${rupiah(perMonth)}/bln)` : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tanggal Mulai Cicilan Pertama */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-800">
              Tanggal Mulai Cicilan Pertama <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <Calendar className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <p className="text-[11px] text-slate-500">
              Jatuh tempo setiap tanggal {dayOfMonth} setiap bulan
            </p>
          </div>

          {/* Optional DP & Period Collapsible */}
          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
            >
              {showAdvanced ? 'Sembunyikan opsi DP & Periode' : '+ Tambah Uang Muka (DP) atau ubah Periode'}
            </button>
            {showAdvanced && (
              <div className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
                <MoneyInput
                  label="Uang Muka / DP (Opsional)"
                  value={downPayment}
                  onChange={setDownPayment}
                  max={Math.max(0, packageSellPrice - tenor)}
                />
                {periods.length > 0 && (
                  <Select
                    label="Periode / Musim"
                    value={periodId}
                    onChange={(e) => setPeriodId(e.target.value)}
                    options={periods.map((p) => ({ value: p.id, label: p.name }))}
                  />
                )}
              </div>
            )}
          </div>
        </div>

        {/* Mint-Green Summary Card: RINCIAN & ESTIMASI REWARD */}
        {selectedPackage && (
          <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-[#ECFDF5] to-[#F0FDF9] p-4 space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Rincian &amp; Estimasi Reward
            </p>

            <div className="flex items-center justify-between text-xs text-slate-700">
              <span>Total Harga Paket</span>
              <span className="font-mono font-bold text-slate-900">{rupiah(packageSellPrice)}</span>
            </div>
            {downPayment > 0 && (
              <div className="flex items-center justify-between text-xs text-slate-700">
                <span>Uang Muka (DP)</span>
                <span className="font-mono font-semibold text-slate-800">{rupiah(downPayment)}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-xs text-slate-700">
              <span>Tenor Dipilih</span>
              <span className="font-semibold text-slate-900">{tenor} Bulan</span>
            </div>

            <div className="border-t border-emerald-200/80 pt-2.5 flex items-center justify-between">
              <span className="text-sm font-bold text-blue-700">Cicilan / Bulan</span>
              <span className="font-mono text-base font-extrabold text-blue-700">
                {rupiah(monthlyBase)}
              </span>
            </div>

            <div className="border-t border-emerald-200/80 pt-2.5 flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-emerald-700">
                  Estimasi Reward Kolektor ({persenDariRasio(rewardRate)})
                </p>
                <p className="text-[11px] text-emerald-800/80">
                  Total {rupiah(totalRewardEstimate)} selama tenor lunas
                </p>
              </div>
              <span className="font-mono text-sm font-extrabold text-emerald-700 shrink-0">
                {rupiah(monthlyRewardEstimate)} / bln
              </span>
            </div>
          </div>
        )}

        {/* Agreement Checkbox */}
        <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          <span>
            Konsumen menyetujui ketentuan tabungan paket dan serah terima barang sesuai jadwal periode.
          </span>
        </label>

        {/* Full-Width Royal Blue CTA */}
        <Button
          type="submit"
          size="lg"
          loading={submitting}
          disabled={!packageId || packageSellPrice <= 0 || !agreed}
          className="h-12 w-full rounded-2xl text-sm font-bold shadow-sm"
        >
          <UserPlus className="h-4.5 w-4.5" />
          Daftarkan Konsumen
        </Button>
      </form>
    </div>
  );
}
