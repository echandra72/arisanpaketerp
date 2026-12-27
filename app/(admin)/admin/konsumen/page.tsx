'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Circle,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Info,
  LocateFixed,
  MapPin,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Users,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchAppSettings,
  fetchArisanPeriods,
  fetchCollectors,
  fetchConsumers,
  fetchInstallmentAgingBySubscription,
  fetchPackageBomSummaries,
  fetchPackages,
  fetchSubscriptionOverviews,
  fetchTenants,
} from '@/lib/queries';
import { createSubscriptionRpc } from '@/lib/rpc';
import { exportToCsv, rupiah, tanggalWIB, todayWibIso } from '@/lib/format';
import { buildWaReminderLink } from '@/lib/wa';
import { TENOR_OPTIONS } from '@/lib/constants';
import type {
  AppSettings,
  ArisanPeriod,
  Collector,
  Consumer,
  Package as PackageRow,
  Tenant,
  VInstallmentAging,
  VPackageBomSummary,
  VSubscriptionOverview,
} from '@/lib/types';
import {
  Button,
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
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { useSupabaseRealtime } from '@/lib/useRealtime';

/**
 * Data Konsumen & Kontrak Paket (/admin/konsumen)
 * Selaras Data-Konsumen-2.jpeg & Data-Konsumen.jpeg (drawer Detail Kontrak & Kartu Cicilan)
 * Sumber data: v_subscription_overview, consumers, collectors, packages, arisan_periods, v_installment_aging
 * Tulis: INSERT consumers + RPC rpc_create_subscription
 */
export default function AdminKonsumenPage() {
  return (
    <React.Suspense fallback={<Spinner label="Memuat direktori konsumen..." />}>
      <AdminKonsumenContent />
    </React.Suspense>
  );
}

function AdminKonsumenContent() {
  const searchParams = useSearchParams();
  const toast = useToast();
  const { isSuperAdmin, selectedTenantId } = useAdminTenant();

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [rows, setRows] = React.useState<VSubscriptionOverview[]>([]);
  const [consumers, setConsumers] = React.useState<Consumer[]>([]);
  const [collectors, setCollectors] = React.useState<Collector[]>([]);
  const [packages, setPackages] = React.useState<PackageRow[]>([]);
  const [pkgSummaries, setPkgSummaries] = React.useState<VPackageBomSummary[]>([]);
  const [periods, setPeriods] = React.useState<ArisanPeriod[]>([]);
  const [settings, setSettings] = React.useState<AppSettings | null>(null);
  const [tenants, setTenants] = React.useState<Tenant[]>([]);
  const [myTenantId, setMyTenantId] = React.useState<string | null>(null);

  // Filters & Pagination
  const [search, setSearch] = React.useState(searchParams.get('q') ?? '');
  const [collectorFilter, setCollectorFilter] = React.useState('');
  const [packageFilter, setPackageFilter] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [tenorFilter, setTenorFilter] = React.useState('');
  const [periodFilter, setPeriodFilter] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());

  // Right Slide-Over Drawer: Detail Kontrak & Kartu Cicilan
  const [drawerSub, setDrawerSub] = React.useState<VSubscriptionOverview | null>(null);
  const [drawerInstallments, setDrawerInstallments] = React.useState<VInstallmentAging[]>([]);
  const [drawerLoading, setDrawerLoading] = React.useState(false);
  const [showGuide, setShowGuide] = React.useState(false);

  // Modal Tambah / Ubah Konsumen & Kontrak Baru
  const [createModalOpen, setCreateModalOpen] = React.useState(false);
  const [editingConsumer, setEditingConsumer] = React.useState<Consumer | null>(null);
  const [createMode, setCreateMode] = React.useState<'new_consumer' | 'existing_consumer'>('new_consumer');
  const [saving, setSaving] = React.useState(false);
  const [formTenantId, setFormTenantId] = React.useState('');
  const [formCollectorId, setFormCollectorId] = React.useState('');
  const [formConsumerId, setFormConsumerId] = React.useState('');
  const [formConsumerCode, setFormConsumerCode] = React.useState('');
  const [formFullName, setFormFullName] = React.useState('');
  const [formPhone, setFormPhone] = React.useState('');
  const [formAddress, setFormAddress] = React.useState('');
  const [formLatitudeStr, setFormLatitudeStr] = React.useState('');
  const [formLongitudeStr, setFormLongitudeStr] = React.useState('');
  const [formIsActive, setFormIsActive] = React.useState(true);
  const [locating, setLocating] = React.useState(false);
  const [coordTipOpen, setCoordTipOpen] = React.useState(false);
  const [formCreateContract, setFormCreateContract] = React.useState(true);
  const [formPackageId, setFormPackageId] = React.useState('');
  const [formTenor, setFormTenor] = React.useState<10 | 11 | 12>(12);
  const [formStartDate, setFormStartDate] = React.useState(todayWibIso());
  const [formFirstDueDate, setFormFirstDueDate] = React.useState(todayWibIso());
  const [formDownPayment, setFormDownPayment] = React.useState(0);
  const [formPeriodId, setFormPeriodId] = React.useState('');
  const [formNotes, setFormNotes] = React.useState('');

  React.useEffect(() => {
    const qParam = searchParams.get('q');
    if (qParam !== null) setSearch(qParam);
  }, [searchParams]);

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
      const [
        { data: prof },
        subList,
        consList,
        colList,
        pkgList,
        bomList,
        perList,
        settList,
        tList,
      ] = await Promise.all([
        user
          ? supabase.from('profiles').select('tenant_id').eq('id', user.id).maybeSingle()
          : Promise.resolve({ data: null }),
        fetchSubscriptionOverviews(supabase),
        fetchConsumers(supabase),
        fetchCollectors(supabase),
        fetchPackages(supabase),
        fetchPackageBomSummaries(supabase),
        fetchArisanPeriods(supabase),
        fetchAppSettings(supabase),
        fetchTenants(supabase),
      ]);
      setMyTenantId(prof?.tenant_id ?? null);
      setRows(subList);
      setConsumers(consList);
      setCollectors(colList);
      setPackages(pkgList);
      setPkgSummaries(bomList);
      setPeriods(perList);
      setSettings(settList[0] ?? null);
      setTenants(tList);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat data konsumen.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(
    ['consumers', 'subscriptions', 'installments', 'payments', 'collectors', 'packages', 'arisan_periods'],
    () => {
      void load(true);
    }
  );

  React.useEffect(() => {
    setPage(1);
  }, [search, collectorFilter, packageFilter, statusFilter, tenorFilter, periodFilter, selectedTenantId, pageSize]);

  React.useEffect(() => {
    setCollectorFilter('');
    setPackageFilter('');
    setPeriodFilter('');
  }, [selectedTenantId]);

  const scopedRows = React.useMemo(
    () => (selectedTenantId ? rows.filter((r) => r.tenant_id === selectedTenantId) : rows),
    [rows, selectedTenantId]
  );
  const scopedConsumers = React.useMemo(
    () => (selectedTenantId ? consumers.filter((c) => c.tenant_id === selectedTenantId) : consumers),
    [consumers, selectedTenantId]
  );
  const scopedCollectors = React.useMemo(
    () => (selectedTenantId ? collectors.filter((c) => c.tenant_id === selectedTenantId) : collectors),
    [collectors, selectedTenantId]
  );
  const scopedPackages = React.useMemo(
    () => (selectedTenantId ? packages.filter((p) => p.tenant_id === selectedTenantId) : packages),
    [packages, selectedTenantId]
  );
  const scopedPeriods = React.useMemo(
    () => (selectedTenantId ? periods.filter((p) => p.tenant_id === selectedTenantId) : periods),
    [periods, selectedTenantId]
  );

  const consumerMap = React.useMemo(() => {
    const m = new Map<string, Consumer>();
    for (const c of consumers) m.set(c.id, c);
    return m;
  }, [consumers]);

  // Open detail drawer & load installments live
  const openDetailDrawer = async (sub: VSubscriptionOverview) => {
    setDrawerSub(sub);
    if (!sub.subscription_id) return;
    setDrawerLoading(true);
    try {
      const supabase = createClient();
      const inst = await fetchInstallmentAgingBySubscription(supabase, sub.subscription_id);
      setDrawerInstallments(inst);
    } catch (err) {
      toast.error('Gagal memuat jadwal cicilan', err instanceof Error ? err.message : 'Error');
      setDrawerInstallments([]);
    } finally {
      setDrawerLoading(false);
    }
  };

  // KPIs
  const totalConsumersCount = scopedConsumers.length;
  const activeCollectorsCount = scopedCollectors.filter((c) => c.is_active).length;
  const activeContractsCount = scopedRows.filter((r) => r.subscription_status === 'active').length;
  const overdueContractsCount = scopedRows.filter(
    (r) => r.subscription_status === 'active' && (r.max_days_overdue ?? 0) > 0
  ).length;
  const completedContractsCount = scopedRows.filter((r) => r.subscription_status === 'completed').length;

  // Filtered rows
  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedRows.filter((r) => {
      if (collectorFilter && r.collector_id !== collectorFilter) return false;
      if (packageFilter && r.package_id !== packageFilter) return false;
      if (tenorFilter && String(r.tenor_months) !== tenorFilter) return false;
      if (periodFilter && r.period_id !== periodFilter) return false;
      if (statusFilter) {
        if (statusFilter === 'lancar') {
          if (r.subscription_status !== 'active' || (r.max_days_overdue ?? 0) > 0) return false;
        } else if (statusFilter === 'terlambat') {
          if (
            r.subscription_status !== 'active' ||
            (r.max_days_overdue ?? 0) <= 0 ||
            (r.max_days_overdue ?? 0) > 60
          )
            return false;
        } else if (statusFilter === 'macet') {
          if (r.subscription_status !== 'active' || (r.max_days_overdue ?? 0) <= 60) return false;
        } else if (statusFilter === 'completed') {
          if (r.subscription_status !== 'completed') return false;
        } else if (statusFilter === 'cancelled') {
          if (r.subscription_status !== 'cancelled') return false;
        }
      }
      if (q) {
        const hay = `${r.consumer_name ?? ''} ${r.consumer_code ?? ''} ${r.contract_number ?? ''} ${r.consumer_phone ?? ''} ${r.collector_name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedRows, search, collectorFilter, packageFilter, statusFilter, tenorFilter, periodFilter]);

  const paged = React.useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  const getMonthlyInstallment = (r: VSubscriptionOverview) => {
    const financed = Math.max(0, (r.total_package_price ?? 0) - (r.down_payment_amount ?? 0));
    const tenor = r.tenor_months && r.tenor_months > 0 ? r.tenor_months : 12;
    return Math.round(financed / tenor);
  };

  const renderStatusPill = (r: VSubscriptionOverview) => {
    if (r.subscription_status === 'completed') {
      return (
        <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
          Lunas
        </span>
      );
    }
    if (r.subscription_status === 'cancelled') {
      return (
        <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
          Dibatalkan
        </span>
      );
    }
    const overdue = r.max_days_overdue ?? 0;
    if (overdue > 60) {
      return (
        <span className="inline-flex items-center rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200/80">
          Macet (&gt;60 Hr)
        </span>
      );
    }
    if (overdue > 0) {
      return (
        <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200/80">
          Terlambat {overdue} Hr
        </span>
      );
    }
    return (
      <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 ring-1 ring-blue-200/80">
        Lancar
      </span>
    );
  };

  const makeWaLink = (r: VSubscriptionOverview) => {
    const isOverdue = (r.max_days_overdue ?? 0) > 0;
    const template = isOverdue
      ? (settings?.wa_overdue_template ??
        'Halo {nama_konsumen}, cicilan paket {nama_paket} sebesar Rp {nominal_tagihan} telah melewati jatuh tempo {jatuh_tempo} ({hari_telat} hari). Total tagihan Rp {total_tagihan}.')
      : (settings?.wa_reminder_template ??
        'Halo {nama_konsumen}, pengingat cicilan ke-{cicilan_ke} paket {nama_paket} sebesar Rp {nominal_tagihan} jatuh tempo {jatuh_tempo}.');
    const monthly = getMonthlyInstallment(r);
    return buildWaReminderLink({
      phone: r.consumer_phone ?? '',
      template,
      namaKonsumen: r.consumer_name ?? '',
      noKontrak: r.contract_number ?? '',
      cicilanKe: (r.paid_installments ?? 0) + 1,
      tenor: r.tenor_months ?? 12,
      namaPaket: r.package_name ?? '',
      periode: periods.find((p) => p.id === r.period_id)?.name ?? '',
      nominalTagihan: monthly,
      nominalDenda: r.total_late_fee_due ?? 0,
      jatuhTempo: r.next_due_date ?? r.first_due_date ?? todayWibIso(),
      hariTelat: r.max_days_overdue ?? 0,
      totalTagihan: monthly + (r.total_late_fee_due ?? 0),
      namaKolektor: r.collector_name ?? '',
      sisaTagihan: r.total_remaining_principal ?? 0,
      customVariables: settings?.wa_custom_variables,
    });
  };

  const openCreateModal = () => {
    const defTenant = selectedTenantId || myTenantId || tenants[0]?.id || '';
    setEditingConsumer(null);
    setFormTenantId(defTenant);
    const tenantCols = collectors.filter((c) => !defTenant || c.tenant_id === defTenant);
    const tenantPkgs = packages.filter((p) => p.is_active && (!defTenant || p.tenant_id === defTenant));
    const tenantPers = periods.filter((p) => p.is_active && (!defTenant || p.tenant_id === defTenant));
    const tenantCons = consumers.filter((c) => !defTenant || c.tenant_id === defTenant);
    setCreateMode('new_consumer');
    setFormCollectorId(tenantCols[0]?.id ?? '');
    setFormConsumerId(tenantCons[0]?.id ?? '');
    setFormConsumerCode('');
    setFormFullName('');
    setFormPhone('');
    setFormAddress('');
    setFormLatitudeStr('');
    setFormLongitudeStr('');
    setFormIsActive(true);
    setCoordTipOpen(false);
    setFormCreateContract(true);
    setFormPackageId(tenantPkgs[0]?.id ?? '');
    setFormTenor(12);
    const todayIso = todayWibIso();
    setFormStartDate(todayIso);
    setFormFirstDueDate(todayIso);
    setFormDownPayment(0);
    setFormPeriodId(tenantPers[0]?.id ?? '');
    setFormNotes('');
    setCreateModalOpen(true);
  };

  const openEditConsumerModal = (cons: Consumer) => {
    setEditingConsumer(cons);
    setCreateMode('new_consumer');
    setFormTenantId(cons.tenant_id);
    setFormCollectorId(cons.collector_id);
    setFormConsumerId(cons.id);
    setFormConsumerCode(cons.consumer_code);
    setFormFullName(cons.full_name);
    setFormPhone(cons.phone);
    setFormAddress(cons.address ?? '');
    setFormLatitudeStr(cons.latitude !== null ? String(cons.latitude) : '');
    setFormLongitudeStr(cons.longitude !== null ? String(cons.longitude) : '');
    setFormIsActive(cons.is_active);
    setCoordTipOpen(false);
    setFormCreateContract(false);
    setFormNotes(cons.notes ?? '');
    setCreateModalOpen(true);
  };

  const handleLatitudeChange = (raw: string) => {
    if (raw.includes(',')) {
      const parts = raw.split(',').map((s) => s.trim());
      if (parts.length >= 2 && parts[0] && parts[1]) {
        setFormLatitudeStr(parts[0]);
        setFormLongitudeStr(parts[1]);
        return;
      }
    }
    setFormLatitudeStr(raw);
  };

  const handleGetCurrentLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      toast.error('GPS tidak tersedia', 'Browser ini tidak mendukung Geolocation.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setFormLatitudeStr(pos.coords.latitude.toFixed(6));
        setFormLongitudeStr(pos.coords.longitude.toFixed(6));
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

  const parseValidatedCoords = (): { latitude: number | null; longitude: number | null } => {
    const latTrim = formLatitudeStr.trim();
    const lngTrim = formLongitudeStr.trim();
    if (latTrim === '' && lngTrim === '') return { latitude: null, longitude: null };
    if (latTrim === '' || lngTrim === '') {
      throw new Error('Latitude dan Longitude harus diisi berpasangan (atau kosongkan keduanya).');
    }
    const parsedLat = Number(latTrim.replace(',', '.'));
    const parsedLng = Number(lngTrim.replace(',', '.'));
    if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
      throw new Error('Nilai Latitude harus berupa angka antara -90 sampai 90.');
    }
    if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      throw new Error('Nilai Longitude harus berupa angka antara -180 sampai 180.');
    }
    return { latitude: parsedLat, longitude: parsedLng };
  };

  const selectedPkgBom = pkgSummaries.find((p) => p.package_id === formPackageId);
  const selectedPkgPrice = selectedPkgBom?.package_sell_price ?? 0;

  const handleSaveNewConsumerContract = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const supabase = createClient();

      // Mode Ubah Profil & Koordinat Konsumen
      if (editingConsumer) {
        if (!formCollectorId) throw new Error('Pilih kolektor pendamping.');
        const { latitude, longitude } = parseValidatedCoords();
        const { error: updErr } = await supabase
          .from('consumers')
          .update({
            consumer_code: formConsumerCode.trim() || editingConsumer.consumer_code,
            collector_id: formCollectorId,
            full_name: formFullName.trim(),
            phone: formPhone.trim(),
            address: formAddress.trim() || null,
            latitude,
            longitude,
            is_active: formIsActive,
            notes: formNotes.trim() || null,
          })
          .eq('id', editingConsumer.id);
        if (updErr) throw new Error(updErr.message);

        // Sinkronkan juga collector_id pada kontrak aktif/berjalan milik konsumen ini agar
        // kolom Kolektor di datatable Data Konsumen & Kontrak Paket serta akses Mobile Kolektor langsung ikut berubah.
        const { error: subUpdErr } = await supabase
          .from('subscriptions')
          .update({ collector_id: formCollectorId })
          .eq('consumer_id', editingConsumer.id)
          .neq('status', 'cancelled');
        if (subUpdErr) throw new Error(subUpdErr.message);

        // Sinkronkan juga kolektor pada jadwal penyerahan paket yang belum berstatus diserahkan
        await supabase
          .from('package_deliveries')
          .update({ collector_id: formCollectorId })
          .eq('consumer_id', editingConsumer.id)
          .neq('status', 'delivered');

        const collectorChanged = formCollectorId !== editingConsumer.collector_id;
        toast.success(
          collectorChanged
            ? 'Profil konsumen & kolektor kontrak diperbarui'
            : 'Profil konsumen diperbarui',
          formFullName.trim()
        );
        setCreateModalOpen(false);
        setEditingConsumer(null);
        await load();
        return;
      }

      const targetTenant = myTenantId ?? formTenantId;
      if (!targetTenant) throw new Error('Pilih tenant terlebih dahulu.');

      let targetConsumerId = formConsumerId;
      let targetCollectorId = formCollectorId;

      if (createMode === 'new_consumer') {
        if (!targetCollectorId) throw new Error('Pilih kolektor pendamping.');
        const { latitude, longitude } = parseValidatedCoords();
        const { data: insertedConsumer, error: insErr } = await supabase
          .from('consumers')
          .insert({
            tenant_id: targetTenant,
            collector_id: targetCollectorId,
            consumer_code: formConsumerCode.trim(),
            full_name: formFullName.trim(),
            phone: formPhone.trim(),
            address: formAddress.trim() || null,
            latitude,
            longitude,
            notes: formNotes.trim() || null,
          })
          .select('id')
          .single();
        if (insErr || !insertedConsumer) {
          throw new Error(insErr?.message ?? 'Gagal mendaftarkan konsumen.');
        }
        targetConsumerId = insertedConsumer.id;
      } else {
        const foundConsumer = consumers.find((c) => c.id === formConsumerId);
        if (!foundConsumer) throw new Error('Pilih konsumen yang terdaftar.');
        targetCollectorId = foundConsumer.collector_id;
      }

      if (createMode === 'existing_consumer' || formCreateContract) {
        if (!formPackageId) throw new Error('Pilih paket arisan.');
        if (selectedPkgPrice > 0 && formDownPayment >= selectedPkgPrice) {
          throw new Error('DP harus lebih kecil dari total harga paket.');
        }
        await createSubscriptionRpc(supabase, {
          p_consumer_id: targetConsumerId,
          p_package_id: formPackageId,
          p_tenor_months: formTenor,
          p_start_date: formStartDate,
          p_first_due_date: formFirstDueDate || formStartDate,
          p_down_payment_amount: formDownPayment,
          p_collector_id: targetCollectorId,
          p_period_id: formPeriodId || undefined,
          p_notes: formNotes.trim() || undefined,
          p_tenant_id: !myTenantId ? targetTenant : undefined,
        });
        toast.success(
          'Konsumen & kontrak paket berhasil dibuat!',
          'Jadwal cicilan anti-selisih sudah dibuat otomatis.'
        );
      } else {
        toast.success('Konsumen baru didaftarkan', formFullName.trim());
      }

      setCreateModalOpen(false);
      await load();
    } catch (err) {
      toast.error('Gagal menyimpan', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportExcel = () => {
    exportToCsv(
      `rekap-konsumen-kontrak-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'No. Kontrak',
        'Kode Konsumen',
        'Nama Konsumen',
        'No. WhatsApp',
        'Alamat',
        'Latitude',
        'Longitude',
        'Kolektor Pendamping',
        'Paket Terpilih',
        'Tenor (Bln)',
        'Harga Paket (Rp)',
        'Cicilan/Bln (Rp)',
        'Total Terbayar (Rp)',
        'Sisa Tagihan (Rp)',
        'Denda Aktif (Rp)',
        'Status Kontrak',
        'Hari Terlambat',
      ],
      filtered.map((r) => {
        const cons = r.consumer_id ? consumerMap.get(r.consumer_id) : undefined;
        return [
          r.contract_number,
          r.consumer_code,
          r.consumer_name,
          r.consumer_phone,
          cons?.address ?? '',
          cons?.latitude ?? '',
          cons?.longitude ?? '',
          r.collector_name,
          r.package_name,
          r.tenor_months,
          r.total_package_price,
          getMonthlyInstallment(r),
          r.total_principal_paid,
          r.total_remaining_principal,
          r.total_late_fee_due,
          r.subscription_status,
          r.max_days_overdue ?? 0,
        ];
      })
    );
    toast.success('Rekap konsumen & kontrak berhasil diunduh');
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const modalCollectors = collectors.filter((c) => !formTenantId || c.tenant_id === formTenantId);
  const modalPackages = packages.filter((p) => p.is_active && (!formTenantId || p.tenant_id === formTenantId));
  const modalPeriods = periods.filter((p) => p.is_active && (!formTenantId || p.tenant_id === formTenantId));
  const modalConsumers = consumers.filter((c) => !formTenantId || c.tenant_id === formTenantId);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Data Konsumen &amp; Kontrak Paket
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Direktori seluruh konsumen tabungan paket, status cicilan, tenor, kolektor pendamping, dan
            riwayat pembayaran
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <UsageGuideToggleButton
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
          />
          <Button variant="outline" size="md" onClick={handleExportExcel}>
            <Download className="h-4 w-4 text-slate-500" />
            Unduh Rekap Excel
          </Button>
          <Button size="md" onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            Tambah Konsumen Baru
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}

      {/* Petunjuk Pemakaian (Tertutup Secara Default) */}
      <UsageGuideBanner
        open={showGuide}
        onToggle={() => setShowGuide((v) => !v)}
        title="Petunjuk Pemakaian — Data Konsumen & Kontrak Paket"
        summary="Panduan lengkap pendaftaran konsumen & kontrak baru, koordinat GPS/Maps, pembacaan kolom tabel, serta fungsi tombol ikon aksi."
        steps={[
          <React.Fragment key="k1">
            <strong>Filter Tenant, Pencarian &amp; 4 Kartu KPI:</strong> Super Admin dapat memilih
            tenant tertentu pada dropdown Tenant di Top Bar (sebelah pil Periode Aktif); akun
            Owner/Admin otomatis hanya melihat tenant-nya sendiri. 4 kartu KPI di atas merangkum{' '}
            <em>Total Konsumen</em>, <em>Kontrak Aktif</em>, <em>Tunggakan/Terlambat</em>, dan{' '}
            <em>Kontrak Lunas</em>. Gunakan kotak pencarian (nama/no. kontrak/no. WA) serta filter{' '}
            <strong>Kolektor</strong>, <strong>Paket</strong>, <strong>Status</strong> (Lancar,
            Terlambat 1–60 Hr, Macet &gt;60 Hr, Lunas, Dibatalkan), <strong>Tenor</strong>, dan{' '}
            <strong>Periode</strong>.
          </React.Fragment>,
          <React.Fragment key="k2">
            <strong>Menambah Konsumen Baru &amp; Kontrak Paket:</strong> Klik tombol biru{' '}
            <em>+ Tambah Konsumen Baru</em> → pilih tab <strong>Konsumen Baru</strong> → isi Nama
            Lengkap, No. WhatsApp/HP, <strong>Kode Konsumen</strong> (kolom kuning bertanda{' '}
            <em>Auto</em> — kosongkan agar nomor kode dibuat otomatis oleh sistem), pilih{' '}
            <strong>Kolektor Pendamping</strong>, dan isi Alamat pengantaran. Pastikan opsi{' '}
            <em>Sekaligus buatkan kontrak paket cicilan sekarang</em> tercentang, lalu pilih Paket
            Arisan, Periode, Tenor (10/11/12 Bulan), Tanggal Mulai, dan Uang Muka/DP (bila ada).
            Saat disimpan, harga jual &amp; HPP paket otomatis terkunci dan jadwal cicilan
            anti-selisih terbentuk melalui RPC.
          </React.Fragment>,
          <React.Fragment key="k3">
            <strong>Menambah Kontrak untuk Konsumen Lama:</strong> Apabila konsumen yang sudah
            terdaftar ingin mengambil paket tambahan (kontrak ke-2, dst.), klik{' '}
            <em>+ Tambah Konsumen Baru</em> → pilih tab <strong>Kontrak untuk Konsumen Lama</strong>{' '}
            → pilih nama konsumen dari daftar, periksa ringkasan alamat &amp; koordinatnya (klik{' '}
            <em>Ubah Koordinat</em> bila perlu diperbarui), lalu lengkapi detail kontrak paket baru.
          </React.Fragment>,
          <React.Fragment key="k4">
            <strong>Mengisi Koordinat Lokasi (GPS / Tempel Google Maps):</strong> Di dalam kotak{' '}
            <em>Koordinat Lokasi (Latitude &amp; Longitude)</em> pada pop-up Tambah/Ubah Konsumen,
            klik <em>Ambil Lokasi GPS</em> untuk menangkap posisi perangkat, atau{' '}
            <strong>tempel langsung format Google Maps</strong> (contoh:{' '}
            <code>-7.297489, 112.737523</code>) ke kolom <em>Latitude</em> agar Latitude &amp;
            Longitude terisi otomatis sekaligus. Arahkan kursor/klik ikon <strong>ⓘ</strong> untuk
            melihat panduan tempel, dan klik tautan <em>Lihat pratinjau titik koordinat di Google
            Maps</em> untuk memastikan posisi rumah konsumen tepat.
          </React.Fragment>,
          <React.Fragment key="k5">
            <strong>Membaca Kolom DataTable:</strong> Setiap baris menampilkan 1 kontrak aktif/riwayat
            dengan kolom terpisah: <strong>No. Kontrak</strong> (klik untuk membuka panel detail),{' '}
            <strong>Nama Konsumen</strong> (dilengkapi kode &amp; tautan koordinat Google Maps yang
            bisa diklik), <strong>No. Telp/WA</strong>, <strong>Kolektor</strong>,{' '}
            <strong>Paket</strong>, <strong>Tenor</strong>, <strong>Cicilan (bln)</strong> (nominal
            angsuran per bulan), <strong>Terbayar</strong>, <strong>Sisa Tagihan</strong> (+ denda
            berjalan bila terlambat), dan <strong>Status</strong>.
          </React.Fragment>,
          <React.Fragment key="k6">
            <strong>Fungsi 4 Tombol Ikon pada Kolom Aksi (Arahkan Kursor untuk Tooltip):</strong>{' '}
            (1) Ikon <strong>Kalender Biru</strong> membuka halaman <em>Kartu Cicilan</em> langsung
            pada kontrak tersebut untuk input/cek pembayaran; (2) Ikon <strong>Mata Abu/Biru</strong>{' '}
            membuka Panel Slide-Over <em>Detail Kontrak</em> di sisi kanan berisi jadwal angsuran
            bulanan, alamat, koordinat Maps, dan pintasan <em>Detail Kontrak Penuh &amp; Pengiriman</em>;{' '}
            (3) Ikon <strong>Pensil Indigo</strong> membuka pop-up <em>Ubah Profil &amp; Koordinat</em>{' '}
            konsumen (nama, WA, kolektor, alamat, Latitude/Longitude, status aktif); (4) Ikon{' '}
            <strong>Pesan Hijau</strong> membuka WhatsApp (<code>wa.me</code>) dengan pesan pengingat
            tagihan yang otomatis terisi nominal &amp; jatuh tempo sesuai template di menu{' '}
            <em>Pengaturan</em>.
          </React.Fragment>,
          <React.Fragment key="k7">
            <strong>Ekspor Rekap Excel (CSV):</strong> Klik tombol <em>Unduh Rekap Excel</em> di
            header untuk mengunduh seluruh baris sesuai filter aktif dalam format CSV (termasuk No.
            Kontrak, Kode, Nama, WA, Alamat, Latitude, Longitude, Kolektor, Paket, Tenor, Cicilan/Bln,
            Terbayar, Sisa Tagihan, Denda, dan Hari Terlambat).
          </React.Fragment>,
        ]}
        noteLabel="Catatan Penting"
        note={
          <>
            Harga paket, HPP barang, dan tenor pada kontrak yang sudah dibuat bersifat{' '}
            <strong>terkunci (immutable)</strong> agar laporan laba-rugi akurat meski harga modal di
            Master Barang berubah. Untuk keringanan denda (<em>waiver</em>), perubahan status
            pengiriman paket (<em>Belum Dibeli / Siap / Sudah Dikirim</em>), atau pembatalan kontrak,
            klik ikon <strong>Mata (Detail Kontrak)</strong> lalu pilih tombol{' '}
            <em>Detail Kontrak Penuh &amp; Pengiriman</em>.
          </>
        }
      />

      {/* 4 KPI Cards (Data-Konsumen-2.jpeg) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-500">Total Konsumen</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {totalConsumersCount} Konsumen
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Terdaftar di {activeCollectorsCount} Kolektor ({scopedRows.length} kontrak)
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-500">Kontrak Aktif</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
              <FileText className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {activeContractsCount} Konsumen
          </p>
          <p className="mt-2 text-xs text-slate-500">Sedang berjalan cicilan</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-500">Tunggakan / Terlambat</p>
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200/70">
              Tunggakan
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {overdueContractsCount} Konsumen
          </p>
          <p className="mt-2 text-xs text-slate-500">Tunggakan melewati jatuh tempo</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-500">Kontrak Lunas</p>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200/70">
              Kontrak Lunas
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {completedContractsCount} Konsumen
          </p>
          <p className="mt-2 text-xs text-slate-500">Paket siap diserahterimakan</p>
        </div>
      </div>

      {/* Main Directory + Optional Slide-Over Drawer */}
      <div className="flex flex-col xl:flex-row items-start gap-5">
        <div className="w-full flex-1 min-w-0 rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
          {/* Filter Bar */}
          <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-100 p-4">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama konsumen, no. kontrak, no. WA..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <select
              value={collectorFilter}
              onChange={(e) => setCollectorFilter(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
            >
              <option value="">Kolektor: Semua Kolektor</option>
              {scopedCollectors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name} ({c.collector_code})
                </option>
              ))}
            </select>
            <select
              value={packageFilter}
              onChange={(e) => setPackageFilter(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
            >
              <option value="">Paket: Semua Paket</option>
              {scopedPackages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
            >
              <option value="">Status: Semua Status</option>
              <option value="lancar">Lancar</option>
              <option value="terlambat">Terlambat (1-60 Hr)</option>
              <option value="macet">Macet (&gt;60 Hr)</option>
              <option value="completed">Lunas</option>
              <option value="cancelled">Dibatalkan</option>
            </select>
            <select
              value={tenorFilter}
              onChange={(e) => setTenorFilter(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
            >
              <option value="">Tenor: Semua Tenor</option>
              {TENOR_OPTIONS.map((t) => (
                <option key={t} value={String(t)}>
                  {t} Bulan
                </option>
              ))}
            </select>
            {scopedPeriods.length > 0 && (
              <select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
              >
                <option value="">Periode: Semua</option>
                {scopedPeriods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {loading ? (
            <Spinner label="Memuat data konsumen & kontrak..." />
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-semibold text-slate-700">
                Tidak ada kontrak konsumen yang cocok
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Coba ubah filter pencarian atau klik Tambah Konsumen Baru.
              </p>
            </div>
          ) : (
            <>
              <Table>
                <Thead>
                  <Tr>
                    <Th className="w-7 px-1.5">
                      <input
                        type="checkbox"
                        checked={paged.length > 0 && paged.every((r) => r.subscription_id && selectedIds.has(r.subscription_id))}
                        onChange={() => {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            const allSel = paged.every((r) => r.subscription_id && next.has(r.subscription_id));
                            for (const r of paged) {
                              if (!r.subscription_id) continue;
                              if (allSel) next.delete(r.subscription_id);
                              else next.add(r.subscription_id);
                            }
                            return next;
                          });
                        }}
                        aria-label="Pilih semua"
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                    </Th>
                    <Th className="px-1.5">No. Kontrak</Th>
                    <Th className="px-1.5">Nama Konsumen</Th>
                    <Th className="px-1.5">No. Telp/WA</Th>
                    <Th className="px-1.5">Kolektor</Th>
                    <Th className="px-1.5">Paket</Th>
                    <Th align="center" className="px-1.5">Tenor</Th>
                    <Th align="right" className="px-1.5">Cicilan (bln)</Th>
                    <Th align="right" className="px-1.5">Terbayar</Th>
                    <Th align="right" className="px-1.5">Sisa Tagihan</Th>
                    <Th className="px-1.5">Status</Th>
                    <Th align="right" className="px-1.5">Aksi</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {paged.map((r, rowIdx) => {
                    const rowId = r.subscription_id ?? `${r.contract_number}-${r.consumer_id}`;
                    const isSelected = drawerSub?.subscription_id === r.subscription_id;
                    const monthly = getMonthlyInstallment(r);
                    const cons = r.consumer_id ? consumerMap.get(r.consumer_id) : undefined;
                    const hasCoords = cons?.latitude !== null && cons?.latitude !== undefined && cons?.longitude !== null && cons?.longitude !== undefined;
                    const tipPosClass =
                      rowIdx === 0
                        ? 'top-full mt-1.5 right-0'
                        : 'bottom-full mb-1.5 right-0';
                    return (
                      <Tr key={rowId} className={isSelected ? 'bg-blue-50/50' : ''}>
                        <Td className="px-1.5">
                          <input
                            type="checkbox"
                            checked={Boolean(r.subscription_id && selectedIds.has(r.subscription_id))}
                            onChange={() => r.subscription_id && toggleSelect(r.subscription_id)}
                            aria-label={`Pilih ${r.consumer_name}`}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                        </Td>
                        <Td className="px-1.5">
                          <button
                            type="button"
                            onClick={() => openDetailDrawer(r)}
                            className="font-mono text-[11px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded hover:bg-blue-100 cursor-pointer"
                            title="Klik untuk membuka Detail Kontrak"
                          >
                            {r.contract_number}
                          </button>
                          {isSuperAdmin && (
                            <div className="mt-1">
                              <TenantBadge tenantId={r.tenant_id} />
                            </div>
                          )}
                        </Td>
                        <Td className="px-1.5">
                          <p className="font-semibold text-slate-900 leading-snug">{r.consumer_name}</p>
                          <p className="text-[10.5px] text-slate-400">{r.consumer_code}</p>
                          {hasCoords && cons && (
                            <a
                              href={`https://www.google.com/maps?q=${cons.latitude},${cons.longitude}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Buka titik lokasi konsumen di Google Maps"
                              className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] text-blue-600 hover:text-blue-800 hover:underline"
                            >
                              <MapPin className="h-3 w-3 shrink-0" />
                              <span>
                                {cons.latitude!.toFixed(5)}, {cons.longitude!.toFixed(5)}
                              </span>
                            </a>
                          )}
                        </Td>
                        <Td className="px-1.5 font-mono text-[11px] text-slate-700 tabular-nums">
                          {r.consumer_phone}
                        </Td>
                        <Td className="px-1.5 text-[11.5px] text-slate-700">{r.collector_name}</Td>
                        <Td className="px-1.5 font-medium text-slate-900 leading-snug">
                          {r.package_name}
                        </Td>
                        <Td align="center" className="px-1.5 text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                          {r.tenor_months} Bln
                        </Td>
                        <Td align="right" className="px-1.5 font-mono text-[11px] font-semibold text-slate-800 tabular-nums">
                          {rupiah(monthly)}
                        </Td>
                        <Td align="right" className="px-1.5 font-mono text-[11px] font-semibold text-slate-900 tabular-nums">
                          {rupiah(r.total_principal_paid ?? 0)}
                        </Td>
                        <Td align="right" className="px-1.5 font-mono text-[11px] tabular-nums">
                          <p className="font-semibold text-slate-800">
                            {(r.total_remaining_principal ?? 0) === 0 && r.subscription_status === 'completed'
                              ? 'Lunas'
                              : rupiah(r.total_remaining_principal ?? 0)}
                          </p>
                          {(r.total_late_fee_due ?? 0) > 0 && (
                            <p className="text-[10px] font-semibold text-rose-600">
                              +Denda {rupiah(r.total_late_fee_due)}
                            </p>
                          )}
                        </Td>
                        <Td className="px-1.5">{renderStatusPill(r)}</Td>
                        <Td align="right" className="px-1.5">
                          <div className="inline-flex items-center justify-end gap-1">
                            {r.subscription_id && (
                              <span className="group/tip relative inline-flex">
                                <Link
                                  href={`/admin/cicilan?id=${r.subscription_id}`}
                                  aria-label="Kartu Cicilan"
                                  title="Kartu Cicilan"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-blue-200/80 bg-blue-50/70 text-blue-600 hover:bg-blue-100 hover:text-blue-800 transition-colors"
                                >
                                  <CalendarDays className="h-3.5 w-3.5" />
                                </Link>
                                <span
                                  role="tooltip"
                                  className={`pointer-events-none invisible opacity-0 group-hover/tip:visible group-hover/tip:opacity-100 transition-opacity absolute ${tipPosClass} z-40 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-white shadow-lg`}
                                >
                                  Kartu Cicilan
                                </span>
                              </span>
                            )}
                            <span className="group/tip relative inline-flex">
                              <button
                                type="button"
                                onClick={() => openDetailDrawer(r)}
                                aria-label="Detail Kontrak"
                                title="Detail Kontrak"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 transition-colors cursor-pointer"
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                              <span
                                role="tooltip"
                                className={`pointer-events-none invisible opacity-0 group-hover/tip:visible group-hover/tip:opacity-100 transition-opacity absolute ${tipPosClass} z-40 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-white shadow-lg`}
                              >
                                Detail Kontrak
                              </span>
                            </span>
                            {cons && (
                              <span className="group/tip relative inline-flex">
                                <button
                                  type="button"
                                  onClick={() => openEditConsumerModal(cons)}
                                  aria-label="Ubah Profil & Koordinat"
                                  title="Ubah Profil & Koordinat"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-indigo-200/80 bg-indigo-50/70 text-indigo-600 hover:bg-indigo-100 hover:text-indigo-800 transition-colors cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <span
                                  role="tooltip"
                                  className={`pointer-events-none invisible opacity-0 group-hover/tip:visible group-hover/tip:opacity-100 transition-opacity absolute ${tipPosClass} z-40 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-white shadow-lg`}
                                >
                                  Ubah Profil &amp; Koordinat
                                </span>
                              </span>
                            )}
                            <span className="group/tip relative inline-flex">
                              <a
                                href={makeWaLink(r)}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label="Kirim Pengingat WA"
                                title="Kirim Pengingat WA"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-200/80 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-900 transition-colors"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                              </a>
                              <span
                                role="tooltip"
                                className={`pointer-events-none invisible opacity-0 group-hover/tip:visible group-hover/tip:opacity-100 transition-opacity absolute ${tipPosClass} z-40 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-white shadow-lg`}
                              >
                                Kirim Pengingat WA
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
            </>
          )}
        </div>
      </div>

      {/* Floating Slide-Over Drawer: Detail Kontrak & Kartu Cicilan */}
      <SlideOverDrawer
        open={Boolean(drawerSub)}
        onClose={() => setDrawerSub(null)}
        title="Detail Kontrak & Kartu Cicilan"
        subtitle={
          drawerSub ? (
            <>
              <p className="font-semibold text-white">
                {drawerSub.consumer_name} ({drawerSub.contract_number})
              </p>
              <p className="text-[11px] text-blue-100">
                Kolektor: {drawerSub.collector_name} ({drawerSub.collector_code})
              </p>
            </>
          ) : undefined
        }
      >
        {drawerSub && (
          <>

            <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3.5 text-xs space-y-1">
              <p className="font-semibold text-slate-900">
                {drawerSub.package_name} ({rupiah(drawerSub.total_package_price)}) • Tenor{' '}
                {drawerSub.tenor_months} Bulan
              </p>
              <p className="text-slate-600">
                Cicilan: <strong className="font-mono">{rupiah(getMonthlyInstallment(drawerSub))}</strong> /
                Bln • Mulai: {tanggalWIB(drawerSub.start_date)}
              </p>
              {(drawerSub.total_late_fee_due ?? 0) > 0 && (
                <p className="text-rose-600 font-semibold">
                  Denda Aktif: {rupiah(drawerSub.total_late_fee_due)}
                </p>
              )}
              {(() => {
                const drawerCons = drawerSub.consumer_id
                  ? consumerMap.get(drawerSub.consumer_id)
                  : undefined;
                if (!drawerCons) return null;
                const hasDrawerCoords =
                  drawerCons.latitude !== null && drawerCons.longitude !== null;
                return (
                  <div className="mt-2 pt-2 border-t border-slate-200/70 space-y-1">
                    {drawerCons.address && (
                      <p className="text-[11px] text-slate-600">
                        <span className="font-semibold text-slate-700">Alamat:</span>{' '}
                        {drawerCons.address}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {hasDrawerCoords ? (
                        <a
                          href={`https://www.google.com/maps?q=${drawerCons.latitude},${drawerCons.longitude}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-blue-600 hover:underline"
                        >
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {drawerCons.latitude!.toFixed(6)}, {drawerCons.longitude!.toFixed(6)}
                          </span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          Koordinat lokasi belum diisi
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditConsumerModal(drawerCons)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" />
                        Ubah Profil
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Monthly Installment Checklist */}
            <div className="max-h-[360px] overflow-y-auto space-y-2 pr-1">
              {drawerLoading ? (
                <Spinner label="Memuat jadwal cicilan..." />
              ) : drawerInstallments.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">Belum ada jadwal angsuran.</p>
              ) : (
                drawerInstallments.map((inst) => {
                  const isPaid = inst.installment_status === 'paid';
                  const isOverdue = !isPaid && (inst.days_overdue ?? 0) > 0;
                  const label =
                    inst.installment_no === 0
                      ? 'DP'
                      : `Bln ${String(inst.installment_no).padStart(2, '0')}`;
                  return (
                    <div
                      key={inst.installment_id ?? inst.installment_no}
                      className={`flex items-start gap-2.5 rounded-xl px-2.5 py-2 text-xs ${
                        isOverdue ? 'bg-amber-50/80 border border-amber-200/70' : 'bg-white'
                      }`}
                    >
                      {isPaid ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                      ) : isOverdue ? (
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                      ) : (
                        <Circle className="h-4 w-4 shrink-0 text-slate-300 mt-0.5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-slate-800">
                          <span className="font-semibold">{label}:</span>{' '}
                          <span className="font-mono">{rupiah(inst.amount_due)}</span> —{' '}
                          {isPaid ? (
                            <span className="text-emerald-700 font-medium">
                              Lunas ({tanggalWIB(inst.paid_at)})
                            </span>
                          ) : isOverdue ? (
                            <span className="text-amber-800 font-semibold">
                              Terlambat {inst.days_overdue} Hari
                            </span>
                          ) : inst.installment_status === 'partial' ? (
                            <span className="text-blue-700 font-medium">
                              Sebagian ({rupiah(inst.amount_paid)})
                            </span>
                          ) : (
                            <span className="text-slate-500">Belum Jatuh Tempo</span>
                          )}
                        </p>
                        {!isPaid && (
                          <p className="text-[11px] text-slate-500">
                            Jatuh tempo {tanggalWIB(inst.due_date)}
                            {(inst.net_late_fee_due ?? 0) > 0 && (
                              <span className="text-rose-600 font-medium">
                                {' '}
                                • Denda {rupiah(inst.net_late_fee_due)}
                              </span>
                            )}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-3">
              <a
                href={makeWaLink(drawerSub)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 text-xs font-semibold text-emerald-700 hover:bg-emerald-100/70 transition-colors"
              >
                <MessageCircle className="h-4 w-4" />
                Kirim Pengingat WA
              </a>
              {drawerSub.subscription_id && (
                <>
                  <Link href={`/admin/cicilan?id=${drawerSub.subscription_id}`} className="block">
                    <Button className="w-full" size="md">
                      Buka Kartu Cicilan &amp; Input Setoran
                    </Button>
                  </Link>
                  <Link href={`/admin/kontrak/${drawerSub.subscription_id}`} className="block">
                    <Button variant="outline" className="w-full" size="md">
                      Detail Kontrak Penuh &amp; Pengiriman
                    </Button>
                  </Link>
                </>
              )}
            </div>
          </>
        )}
      </SlideOverDrawer>

      {/* Modal Tambah / Ubah Konsumen & Kontrak Paket */}
      <Modal
        open={createModalOpen}
        onClose={() => {
          if (saving) return;
          setCreateModalOpen(false);
          setEditingConsumer(null);
        }}
        title={
          editingConsumer
            ? `Ubah Konsumen ${editingConsumer.consumer_code}`
            : 'Tambah Konsumen & Kontrak Paket'
        }
        subtitle={
          editingConsumer
            ? 'Profil konsumen, kolektor pendamping, alamat, & titik koordinat lokasi.'
            : 'Daftarkan profil konsumen, koordinat lokasi, & kontrak paket cicilan.'
        }
        headerTone="primary"
        maxWidth="lg"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setCreateModalOpen(false);
                setEditingConsumer(null);
              }}
              disabled={saving}
            >
              Batal
            </Button>
            <Button type="submit" form="form-consumer-contract" loading={saving}>
              {editingConsumer ? 'Simpan Perubahan' : 'Simpan Data'}
            </Button>
          </>
        }
      >
        <form id="form-consumer-contract" onSubmit={handleSaveNewConsumerContract} className="space-y-4">
          {!editingConsumer && (
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-blue-200/70 bg-blue-50/60 p-1">
              <button
                type="button"
                onClick={() => setCreateMode('new_consumer')}
                className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  createMode === 'new_consumer'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-blue-700'
                }`}
              >
                Konsumen Baru
              </button>
              <button
                type="button"
                onClick={() => setCreateMode('existing_consumer')}
                className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  createMode === 'existing_consumer'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-blue-700'
                }`}
              >
                Kontrak untuk Konsumen Lama
              </button>
            </div>
          )}

          {!editingConsumer && !myTenantId && (
            <Select
              label="Tenant"
              tone="tinted"
              required
              value={formTenantId}
              onChange={(e) => {
                const tid = e.target.value;
                setFormTenantId(tid);
                const cols = collectors.filter((c) => c.tenant_id === tid);
                const pkgs = packages.filter((p) => p.is_active && p.tenant_id === tid);
                const pers = periods.filter((p) => p.is_active && p.tenant_id === tid);
                const cons = consumers.filter((c) => c.tenant_id === tid);
                setFormCollectorId(cols[0]?.id ?? '');
                setFormPackageId(pkgs[0]?.id ?? '');
                setFormPeriodId(pers[0]?.id ?? '');
                setFormConsumerId(cons[0]?.id ?? '');
              }}
              options={tenants.map((t) => ({ value: t.id, label: t.name }))}
            />
          )}

          {editingConsumer || createMode === 'new_consumer' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Nama Lengkap Konsumen"
                  tone="tinted"
                  required
                  value={formFullName}
                  onChange={(e) => setFormFullName(e.target.value)}
                />
                <Input
                  label="No. WhatsApp / HP"
                  tone="tinted"
                  type="tel"
                  required
                  placeholder="0812xxxxxxxx"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Kode Konsumen"
                  labelBadge="Auto"
                  labelTooltip="Kosongkan agar kode konsumen dibuat otomatis oleh sistem (mis. KSM-0001)."
                  tone="amber"
                  placeholder="Otomatis (mis. KSM-0001)"
                  value={formConsumerCode}
                  onChange={(e) => setFormConsumerCode(e.target.value)}
                />
                <Select
                  label="Kolektor Pendamping"
                  tone="tinted"
                  required
                  value={formCollectorId}
                  onChange={(e) => setFormCollectorId(e.target.value)}
                  options={modalCollectors.map((c) => ({
                    value: c.id,
                    label: `${c.full_name} (${c.collector_code})`,
                  }))}
                />
              </div>
              <Textarea
                label="Alamat Lengkap / Area Pengantaran"
                tone="tinted"
                rows={2}
                placeholder="Contoh: Jl. Sam Ratulangi No. 12, Kel. Wenang, Manado"
                value={formAddress}
                onChange={(e) => setFormAddress(e.target.value)}
              />

              {/* Container Koordinat Lokasi (Seragam dengan Form Kolektor) */}
              <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-semibold text-blue-950">
                      Koordinat Lokasi (Latitude &amp; Longitude)
                    </p>
                    <span className="group relative inline-flex shrink-0 items-center">
                      <button
                        type="button"
                        aria-label="Bisa tempel langsung format Google Maps (mis. -7.297489, 112.737523)"
                        aria-expanded={coordTipOpen}
                        title="Bisa tempel langsung format Google Maps (mis. -7.297489, 112.737523)"
                        onClick={() => setCoordTipOpen((v) => !v)}
                        onBlur={() => setCoordTipOpen(false)}
                        className="inline-flex items-center justify-center rounded-full p-0.5 text-blue-600 hover:text-blue-800 transition-colors cursor-pointer focus:outline-none"
                      >
                        <Info className="h-3.5 w-3.5" />
                      </button>
                      <span
                        role="tooltip"
                        className={`pointer-events-none transition-opacity absolute left-1/2 -translate-x-1/2 bottom-full mb-1.5 z-50 w-64 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-normal leading-snug text-white shadow-lg ${
                          coordTipOpen
                            ? 'visible opacity-100'
                            : 'invisible opacity-0 group-hover:visible group-hover:opacity-100'
                        }`}
                      >
                        Bisa tempel langsung format Google Maps (mis. -7.297489, 112.737523) ke kolom
                        Latitude untuk mengisi Latitude &amp; Longitude sekaligus.
                      </span>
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
                    Ambil Lokasi GPS
                  </Button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Latitude"
                    labelBadge="Rentang: -90 s/d 90"
                    tone="tinted"
                    placeholder="Contoh: -7.297489"
                    value={formLatitudeStr}
                    onChange={(e) => handleLatitudeChange(e.target.value)}
                  />
                  <Input
                    label="Longitude"
                    labelBadge="Rentang: -180 s/d 180"
                    tone="tinted"
                    placeholder="Contoh: 112.737523"
                    value={formLongitudeStr}
                    onChange={(e) => setFormLongitudeStr(e.target.value)}
                  />
                </div>
                {formLatitudeStr.trim() !== '' &&
                  formLongitudeStr.trim() !== '' &&
                  Number.isFinite(Number(formLatitudeStr.replace(',', '.'))) &&
                  Number.isFinite(Number(formLongitudeStr.replace(',', '.'))) && (
                    <a
                      href={`https://www.google.com/maps?q=${Number(formLatitudeStr.replace(',', '.'))},${Number(formLongitudeStr.replace(',', '.'))}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Lihat pratinjau titik koordinat di Google Maps
                    </a>
                  )}
              </div>

              {editingConsumer ? (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formIsActive}
                    onChange={(e) => setFormIsActive(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  Konsumen berstatus Aktif
                </label>
              ) : (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formCreateContract}
                    onChange={(e) => setFormCreateContract(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  Sekaligus buatkan kontrak paket cicilan sekarang
                </label>
              )}
            </>
          ) : (
            <div className="space-y-2.5">
              <Select
                label="Pilih Konsumen Terdaftar"
                tone="tinted"
                required
                value={formConsumerId}
                onChange={(e) => setFormConsumerId(e.target.value)}
                options={modalConsumers.map((c) => ({
                  value: c.id,
                  label: `${c.full_name} (${c.consumer_code} • ${c.phone})`,
                }))}
              />
              {(() => {
                const picked = modalConsumers.find((c) => c.id === formConsumerId);
                if (!picked) return null;
                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200/70 bg-blue-50/40 px-3.5 py-2.5 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-slate-700 truncate">
                        <span className="font-semibold">Alamat:</span> {picked.address || '-'}
                      </p>
                      <p className="text-[11px] text-slate-600 font-mono">
                        {picked.latitude !== null && picked.longitude !== null
                          ? `Koordinat: ${picked.latitude.toFixed(6)}, ${picked.longitude.toFixed(6)}`
                          : 'Koordinat lokasi belum diisi'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditConsumerModal(picked)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline cursor-pointer shrink-0"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Ubah Koordinat
                    </button>
                  </div>
                );
              })()}
            </div>
          )}

          {!editingConsumer && (createMode === 'existing_consumer' || formCreateContract) && (
            <div className="space-y-3 rounded-xl border border-blue-200/80 bg-blue-50/40 p-4">
              <p className="text-xs font-bold text-blue-950">Detail Kontrak Paket Arisan</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select
                  label="Paket Arisan"
                  tone="tinted"
                  required
                  value={formPackageId}
                  onChange={(e) => setFormPackageId(e.target.value)}
                  options={modalPackages.map((p) => {
                    const bom = pkgSummaries.find((b) => b.package_id === p.id);
                    return {
                      value: p.id,
                      label: `${p.name} (${rupiah(bom?.package_sell_price ?? 0)})`,
                    };
                  })}
                />
                <Select
                  label="Periode / Musim"
                  tone="tinted"
                  placeholder="-- Default periode aktif --"
                  value={formPeriodId}
                  onChange={(e) => setFormPeriodId(e.target.value)}
                  options={modalPeriods.map((p) => ({ value: p.id, label: p.name }))}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select
                  label="Tenor"
                  tone="tinted"
                  value={String(formTenor)}
                  onChange={(e) => setFormTenor(Number(e.target.value) as 10 | 11 | 12)}
                  options={TENOR_OPTIONS.map((t) => ({ value: String(t), label: `${t} Bulan` }))}
                />
                <MoneyInput
                  label="Uang Muka / DP"
                  tone="tinted"
                  value={formDownPayment}
                  onChange={setFormDownPayment}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Tanggal Mulai Kontrak"
                  tone="tinted"
                  type="date"
                  required
                  value={formStartDate}
                  onChange={(e) => {
                    const next = e.target.value;
                    setFormStartDate(next);
                    if (!formFirstDueDate || formFirstDueDate === formStartDate) {
                      setFormFirstDueDate(next);
                    }
                  }}
                />
                <Input
                  label="Jatuh Tempo Cicilan Pertama"
                  tone="tinted"
                  type="date"
                  required
                  value={formFirstDueDate}
                  onChange={(e) => setFormFirstDueDate(e.target.value)}
                  hint={`Cicilan rutin jatuh tempo tiap tgl ${Number(formFirstDueDate.slice(8, 10)) || 1}`}
                />
              </div>
              {selectedPkgPrice > 0 && formDownPayment < selectedPkgPrice && (
                <p className="text-xs text-blue-900">
                  Estimasi cicilan:{' '}
                  <strong className="font-mono">
                    {rupiah(Math.floor((selectedPkgPrice - formDownPayment) / formTenor))}
                  </strong>
                  /bln × {formTenor} bln (total harga paket {rupiah(selectedPkgPrice)}).
                </p>
              )}
            </div>
          )}

          <Textarea
            label="Catatan (Opsional)"
            tone="tinted"
            rows={2}
            value={formNotes}
            onChange={(e) => setFormNotes(e.target.value)}
          />
        </form>
      </Modal>
    </div>
  );
}
