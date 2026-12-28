'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Download,
  ExternalLink,
  Gift,
  History,
  Info,
  LocateFixed,
  MapPin,
  Megaphone,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Send,
  UserRound,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchAppSettings,
  fetchCollectorRewardSummaries,
  fetchCollectors,
  fetchConsumers,
  fetchSubscriptionOverviews,
  fetchTenants,
} from '@/lib/queries';
import { processRewardPayoutRpc, requestRewardPayoutRpc } from '@/lib/rpc';
import { exportToCsv, persenDariRasio, rupiah, tanggalWIB } from '@/lib/format';
import { DEFAULT_BANK_OPTIONS } from '@/lib/constants';
import { normalizePhoneIndonesia } from '@/lib/wa';
import type {
  AppSettings,
  Collector,
  Consumer,
  Tenant,
  VCollectorRewardSummary,
  VSubscriptionOverview,
} from '@/lib/types';
import {
  Badge,
  Button,
  ConfirmDialog,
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

type CollectorSort = 'collected_desc' | 'withdrawable_desc' | 'name_asc' | 'code_asc';

/**
 * Data Kolektor (Koordinator Lapangan) (/admin/kolektor)
 * Selaras Data-Kolektor-2.jpeg & Data-Kolektor.jpeg (slide-over Pencairan Reward Kolektor)
 * Sumber data: collectors, consumers, v_subscription_overview, v_collector_reward_summary
 * Tulis: INSERT/UPDATE public.collectors + RPC rpc_request_reward_payout & rpc_process_reward_payout
 */
export default function AdminKolektorPage() {
  const toast = useToast();
  const { isSuperAdmin, selectedTenantId, openComposeMessage } = useAdminTenant();
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [collectors, setCollectors] = React.useState<Collector[]>([]);
  const [consumers, setConsumers] = React.useState<Consumer[]>([]);
  const [subs, setSubs] = React.useState<VSubscriptionOverview[]>([]);
  const [rewardMap, setRewardMap] = React.useState<Map<string, VCollectorRewardSummary>>(new Map());
  const [tenants, setTenants] = React.useState<Tenant[]>([]);
  const [settingsList, setSettingsList] = React.useState<AppSettings[]>([]);
  const [myTenantId, setMyTenantId] = React.useState<string | null>(null);

  // Filters & Pagination
  const [search, setSearch] = React.useState('');
  const [areaFilter, setAreaFilter] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | 'active' | 'inactive'>('all');
  const [sortBy, setSortBy] = React.useState<CollectorSort>('collected_desc');
  const [showGuide, setShowGuide] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());

  // Right Slide-Over Panel: Pencairan Reward Kolektor
  const [payoutCollector, setPayoutCollector] = React.useState<Collector | null>(null);
  const [payoutAmount, setPayoutAmount] = React.useState(0);
  const [payoutNotes, setPayoutNotes] = React.useState('');
  const [payoutConfirmOpen, setPayoutConfirmOpen] = React.useState(false);
  const [payoutProcessing, setPayoutProcessing] = React.useState(false);

  // Form Modal Create/Edit Collector
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Collector | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [tenantId, setTenantId] = React.useState('');
  const [collectorCode, setCollectorCode] = React.useState('');
  const [fullName, setFullName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [address, setAddress] = React.useState('');
  const [latitudeStr, setLatitudeStr] = React.useState('');
  const [longitudeStr, setLongitudeStr] = React.useState('');
  const [locating, setLocating] = React.useState(false);
  const [coordTipOpen, setCoordTipOpen] = React.useState(false);
  const [bankName, setBankName] = React.useState('');
  const [bankNo, setBankNo] = React.useState('');
  const [bankHolder, setBankHolder] = React.useState('');
  const [customRatePct, setCustomRatePct] = React.useState('');
  const [isActive, setIsActive] = React.useState(true);
  const [notes, setNotes] = React.useState('');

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
      const [{ data: prof }, colList, consList, subList, rewList, tList, settList] = await Promise.all([
        user
          ? supabase.from('profiles').select('tenant_id').eq('id', user.id).maybeSingle()
          : Promise.resolve({ data: null }),
        fetchCollectors(supabase),
        fetchConsumers(supabase),
        fetchSubscriptionOverviews(supabase),
        fetchCollectorRewardSummaries(supabase),
        fetchTenants(supabase),
        fetchAppSettings(supabase),
      ]);
      setMyTenantId(prof?.tenant_id ?? null);
      setCollectors(colList);
      setConsumers(consList);
      setSubs(subList);
      setTenants(tList);
      setSettingsList(settList);
      const map = new Map<string, VCollectorRewardSummary>();
      for (const r of rewList) {
        if (r.collector_id) map.set(r.collector_id, r);
      }
      setRewardMap(map);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat data kolektor.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(
    ['collectors', 'consumers', 'subscriptions', 'payments', 'collector_reward_entries', 'reward_payouts', 'app_settings'],
    () => {
      void load(true);
    }
  );

  React.useEffect(() => {
    setPage(1);
  }, [search, areaFilter, statusFilter, sortBy, selectedTenantId, pageSize]);

  React.useEffect(() => {
    setAreaFilter('');
  }, [selectedTenantId]);

  const scopedCollectors = React.useMemo(
    () => (selectedTenantId ? collectors.filter((c) => c.tenant_id === selectedTenantId) : collectors),
    [collectors, selectedTenantId]
  );
  const scopedConsumers = React.useMemo(
    () => (selectedTenantId ? consumers.filter((c) => c.tenant_id === selectedTenantId) : consumers),
    [consumers, selectedTenantId]
  );
  const scopedSubs = React.useMemo(
    () => (selectedTenantId ? subs.filter((s) => s.tenant_id === selectedTenantId) : subs),
    [subs, selectedTenantId]
  );

  // Stats per collector derived from live DB tables/views
  const collectorStats = React.useMemo(() => {
    const map = new Map<
      string,
      { consumerCount: number; contractCount: number; totalCollected: number; totalTarget: number }
    >();
    for (const c of scopedConsumers) {
      const curr = map.get(c.collector_id) ?? {
        consumerCount: 0,
        contractCount: 0,
        totalCollected: 0,
        totalTarget: 0,
      };
      curr.consumerCount += 1;
      map.set(c.collector_id, curr);
    }
    for (const s of scopedSubs) {
      if (!s.collector_id) continue;
      const curr = map.get(s.collector_id) ?? {
        consumerCount: 0,
        contractCount: 0,
        totalCollected: 0,
        totalTarget: 0,
      };
      if (s.subscription_status !== 'cancelled') {
        curr.contractCount += 1;
        curr.totalCollected += s.total_principal_paid ?? 0;
        curr.totalTarget += s.total_package_price ?? 0;
      }
      map.set(s.collector_id, curr);
    }
    return map;
  }, [scopedConsumers, scopedSubs]);

  // Distinct wilayah area from collectors.address
  const distinctAreas = React.useMemo(() => {
    const set = new Set<string>();
    for (const c of scopedCollectors) {
      if (c.address?.trim()) set.add(c.address.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [scopedCollectors]);

  // KPI Aggregates
  const activeCollectorsCount = scopedCollectors.filter((c) => c.is_active).length;
  const totalConsumersCount = scopedConsumers.length;
  const avgConsumersPerCollector =
    activeCollectorsCount > 0 ? (totalConsumersCount / activeCollectorsCount).toFixed(1).replace('.', ',') : '0';
  const totalCollectedAll = Array.from(collectorStats.values()).reduce((s, v) => s + v.totalCollected, 0);
  const totalTargetAll = Array.from(collectorStats.values()).reduce((s, v) => s + v.totalTarget, 0);
  const scopedRewards = React.useMemo(
    () =>
      Array.from(rewardMap.values()).filter(
        (r) => !selectedTenantId || r.tenant_id === selectedTenantId
      ),
    [rewardMap, selectedTenantId]
  );
  const totalRewardCredited = scopedRewards.reduce(
    (s, r) => s + (r.total_credited_reward ?? 0),
    0
  );
  const totalWithdrawable = scopedRewards.reduce(
    (s, r) => s + (r.withdrawable_balance ?? 0),
    0
  );

  // Filtered + Sorted list
  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = scopedCollectors.filter((c) => {
      if (statusFilter === 'active' && !c.is_active) return false;
      if (statusFilter === 'inactive' && c.is_active) return false;
      if (areaFilter && (c.address ?? '').trim() !== areaFilter) return false;
      if (q) {
        const hay = `${c.full_name} ${c.collector_code} ${c.phone} ${c.address ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const sa = collectorStats.get(a.id);
      const sb = collectorStats.get(b.id);
      const ra = rewardMap.get(a.id);
      const rb = rewardMap.get(b.id);
      if (sortBy === 'collected_desc') return (sb?.totalCollected ?? 0) - (sa?.totalCollected ?? 0);
      if (sortBy === 'withdrawable_desc')
        return (rb?.withdrawable_balance ?? 0) - (ra?.withdrawable_balance ?? 0);
      if (sortBy === 'name_asc') return a.full_name.localeCompare(b.full_name, 'id');
      return a.collector_code.localeCompare(b.collector_code, 'id');
    });
  }, [scopedCollectors, search, areaFilter, statusFilter, sortBy, collectorStats, rewardMap]);

  const paged = React.useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  const openCreate = () => {
    setEditing(null);
    setTenantId(selectedTenantId || myTenantId || tenants[0]?.id || '');
    setCollectorCode('');
    setFullName('');
    setPhone('');
    setAddress('');
    setLatitudeStr('');
    setLongitudeStr('');
    setBankName('');
    setBankNo('');
    setBankHolder('');
    setCustomRatePct('');
    setIsActive(true);
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (col: Collector) => {
    setEditing(col);
    setTenantId(col.tenant_id);
    setCollectorCode(col.collector_code);
    setFullName(col.full_name);
    setPhone(col.phone);
    setAddress(col.address ?? '');
    setLatitudeStr(col.latitude !== null ? String(col.latitude) : '');
    setLongitudeStr(col.longitude !== null ? String(col.longitude) : '');
    setBankName(col.bank_name ?? '');
    setBankNo(col.bank_account_no ?? '');
    setBankHolder(col.bank_account_name ?? '');
    setCustomRatePct(col.custom_reward_rate !== null ? String(col.custom_reward_rate * 100) : '');
    setIsActive(col.is_active);
    setNotes(col.notes ?? '');
    setModalOpen(true);
  };

  const openPayoutDrawer = (col: Collector) => {
    const rew = rewardMap.get(col.id);
    setPayoutCollector(col);
    setPayoutAmount(rew?.withdrawable_balance ?? 0);
    const stat = collectorStats.get(col.id);
    setPayoutNotes(`Pencairan komisi ${col.full_name} (${stat?.consumerCount ?? 0} konsumen)`);
  };

  const handleLatitudeChange = (raw: string) => {
    // Mendukung tempel langsung koordinat "lat, lng" dari Google Maps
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
      toast.error('GPS tidak tersedia', 'Browser ini tidak mendukung Geolocation.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitudeStr(pos.coords.latitude.toFixed(6));
        setLongitudeStr(pos.coords.longitude.toFixed(6));
        setLocating(false);
        toast.success('Koordinat GPS terisi', `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`);
      },
      (err) => {
        setLocating(false);
        toast.error('Gagal mengambil lokasi GPS', err.message || 'Pastikan izin lokasi aktif.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveCollector = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const supabase = createClient();
      const customRate =
        customRatePct.trim() === '' ? null : Number(customRatePct.replace(',', '.')) / 100;
      if (customRate !== null && (!Number.isFinite(customRate) || customRate < 0 || customRate > 0.5)) {
        throw new Error('Tarif reward khusus harus antara 0% sampai 50%.');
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

      if (editing) {
        const { error: updErr } = await supabase
          .from('collectors')
          .update({
            collector_code: collectorCode.trim(),
            full_name: fullName.trim(),
            phone: phone.trim(),
            address: address.trim() || null,
            latitude: parsedLat,
            longitude: parsedLng,
            bank_name: bankName.trim() || null,
            bank_account_no: bankNo.trim() || null,
            bank_account_name: bankHolder.trim() || null,
            custom_reward_rate: customRate,
            is_active: isActive,
            notes: notes.trim() || null,
          })
          .eq('id', editing.id);
        if (updErr) throw new Error(updErr.message);
        toast.success('Data kolektor diperbarui', fullName.trim());
      } else {
        const targetTenant = myTenantId ?? tenantId;
        if (!targetTenant) throw new Error('Pilih tenant terlebih dahulu.');
        const { error: insErr } = await supabase.from('collectors').insert({
          tenant_id: targetTenant,
          collector_code: collectorCode.trim() || '',
          full_name: fullName.trim(),
          phone: phone.trim(),
          address: address.trim() || null,
          latitude: parsedLat,
          longitude: parsedLng,
          bank_name: bankName.trim() || null,
          bank_account_no: bankNo.trim() || null,
          bank_account_name: bankHolder.trim() || null,
          custom_reward_rate: customRate,
          is_active: isActive,
          notes: notes.trim() || null,
        });
        if (insErr) throw new Error(insErr.message);
        toast.success('Kolektor baru ditambahkan', fullName.trim());
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      toast.error('Gagal menyimpan kolektor', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmPayout = async () => {
    if (!payoutCollector) return;
    const rew = rewardMap.get(payoutCollector.id);
    const maxAvail = rew?.withdrawable_balance ?? 0;
    if (payoutAmount <= 0 || payoutAmount > maxAvail) {
      toast.error('Nominal tidak valid', `Maksimal saldo siap tarik: ${rupiah(maxAvail)}.`);
      setPayoutConfirmOpen(false);
      return;
    }

    setPayoutProcessing(true);
    try {
      const supabase = createClient();
      const payoutId = await requestRewardPayoutRpc(supabase, {
        p_collector_id: payoutCollector.id,
        p_amount: payoutAmount,
        p_notes: payoutNotes.trim() || undefined,
      });
      const res = await processRewardPayoutRpc(supabase, {
        p_payout_id: payoutId,
        p_action: 'pay',
        p_reason: payoutNotes.trim() || 'Pencairan langsung oleh Admin',
      });
      toast.success(
        `Reward ${res.payout_number} berhasil dicairkan!`,
        `${rupiah(payoutAmount)} didebit dari saldo reward ${payoutCollector.full_name}.`
      );
      setPayoutConfirmOpen(false);
      setPayoutCollector(null);
      await load();
    } catch (err) {
      toast.error('Gagal mencairkan reward', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setPayoutProcessing(false);
    }
  };

  const handleExportExcel = () => {
    exportToCsv(
      `rekap-kolektor-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Kode',
        'Nama Kolektor',
        'No. WhatsApp',
        'Alamat',
        'Latitude',
        'Longitude',
        'Konsumen Binaan',
        'Target Paket',
        'Total Setoran Grup (Rp)',
        'Reward Total (Rp)',
        'Reward Siap Cair (Rp)',
        'Bank',
        'No Rekening',
        'Status',
      ],
      filtered.map((c) => {
        const st = collectorStats.get(c.id);
        const rw = rewardMap.get(c.id);
        return [
          c.collector_code,
          c.full_name,
          c.phone,
          c.address ?? '',
          c.latitude ?? '',
          c.longitude ?? '',
          st?.consumerCount ?? 0,
          st?.contractCount ?? 0,
          st?.totalCollected ?? 0,
          rw?.total_credited_reward ?? 0,
          rw?.withdrawable_balance ?? 0,
          c.bank_name ?? '',
          c.bank_account_no ?? '',
          c.is_active ? 'Aktif' : 'Nonaktif',
        ];
      })
    );
    toast.success('Rekap kolektor berhasil diunduh');
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allOnPageSelected = paged.length > 0 && paged.every((c) => selectedIds.has(c.id));
  const toggleSelectAllPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        for (const c of paged) next.delete(c.id);
      } else {
        for (const c of paged) next.add(c.id);
      }
      return next;
    });
  };

  const activePayoutReward = payoutCollector ? rewardMap.get(payoutCollector.id) : null;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Manajemen Kolektor &amp; Konsumen Terbimbing
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Kelola data koordinator/kolektor, area koordinasi, target binaan, total setoran, dan rekap
            akumulasi reward kolektor
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <UsageGuideToggleButton
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
          />
          <Button
            variant="outline"
            size="md"
            onClick={() =>
              openComposeMessage({
                targetScope:
                  isSuperAdmin && !selectedTenantId ? 'all_tenants' : 'tenant_collectors',
                targetTenantId: isSuperAdmin ? selectedTenantId || null : myTenantId,
                sourceModule: 'kolektor',
              })
            }
          >
            <Megaphone className="h-4 w-4 text-blue-600" />
            Kirim Pesan Kolektor
          </Button>
          <Link href="/admin/reward">
            <Button variant="outline" size="md">
              <History className="h-4 w-4 text-slate-500" />
              Riwayat Pencairan
            </Button>
          </Link>
          <Button variant="outline" size="md" onClick={handleExportExcel}>
            <Download className="h-4 w-4 text-slate-500" />
            Unduh Excel (Rekap)
          </Button>
          <Button size="md" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Tambah Kolektor Baru
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}

      {/* Petunjuk Pemakaian (Tertutup Secara Default) */}
      <UsageGuideBanner
        open={showGuide}
        onToggle={() => setShowGuide((v) => !v)}
        title="Petunjuk Pemakaian — Manajemen Kolektor & Konsumen Terbimbing"
        summary="Panduan lengkap kelola profil kolektor, tarif reward khusus, koordinat GPS/Maps, pencairan reward, dan kirim pesan realtime."
        steps={[
          <React.Fragment key="c1">
            <strong>Filter Tenant, Pencarian &amp; 4 Kartu KPI:</strong> Super Admin dapat memilih
            tenant tertentu pada dropdown Tenant di Top Bar (sebelah pil Periode Aktif); akun
            Owner/Admin otomatis hanya melihat kolektor milik tenant-nya sendiri. 4 kartu KPI di
            atas menampilkan <em>Total Kolektor Aktif</em>, <em>Total Konsumen Binaan</em>,{' '}
            <em>Akumulasi Setoran Kolektor</em>, dan <em>Total Reward Siap Cair</em>. Gunakan kolom
            cari (nama/kode/WA/alamat), filter wilayah area, filter status (Aktif/Nonaktif), dan
            pengurutan (Total Setoran Tertinggi, Reward Siap Cair Tertinggi, Nama A–Z, atau Kode).
          </React.Fragment>,
          <React.Fragment key="c2">
            <strong>Menambah &amp; Mengubah Data Kolektor:</strong> Klik tombol biru{' '}
            <em>+ Tambah Kolektor Baru</em> (atau klik pill Kode Kolektor / ikon pensil{' '}
            <strong>Indigo</strong> di kolom Aksi) untuk mengisi Nama Lengkap, No. HP/WA (unik per
            tenant), <strong>Kode Kolektor</strong> (kolom kuning <em>Auto</em> — kosongkan agar
            dibuat otomatis oleh sistem), <strong>Tarif Reward (%)</strong> (kolom kuning{' '}
            <em>Default 7%</em> — kosongkan untuk ikut tarif default tenant, atau isi manual mis.{' '}
            <code>7.5</code> bila kolektor ini memiliki tarif khusus), Alamat Lengkap, serta{' '}
            <strong>Rekening Pencairan</strong> (pilihan Bank dapat ditambah/ubah di menu{' '}
            <em>Pengaturan → Umum &amp; Periode</em>).
          </React.Fragment>,
          <React.Fragment key="c3">
            <strong>Mengisi Koordinat Lokasi (GPS / Tempel Google Maps):</strong> Di kotak{' '}
            <em>Koordinat Lokasi (Latitude &amp; Longitude)</em> pada pop-up Kolektor, klik{' '}
            <em>Ambil Lokasi GPS</em> untuk mengambil koordinat langsung dari perangkat, atau{' '}
            <strong>tempel langsung format Google Maps</strong> (mis.{' '}
            <code>-7.297489, 112.737523</code>) ke kolom <em>Latitude</em> agar Latitude dan
            Longitude terisi otomatis berpasangan. Klik ikon <strong>ⓘ</strong> untuk melihat panduan
            tempel dan klik tautan koordinat biru di bawah Nama Kolektor pada tabel untuk membuka
            lokasi kolektor langsung di Google Maps.
          </React.Fragment>,
          <React.Fragment key="c4">
            <strong>Membaca Kolom DataTable:</strong> Setiap baris menampilkan <strong>Kode</strong>{' '}
            kolektor (klik untuk ubah), <strong>Nama Kolektor</strong> (lengkap dengan tanggal
            bergabung, tarif khusus bila ada, dan tautan koordinat Maps), <strong>No. Telp/WA</strong>,{' '}
            <strong>Alamat</strong>, <strong>Binaan</strong> (jumlah konsumen binaan),{' '}
            <strong>Paket</strong> (jumlah kontrak paket aktif/riwayat),{' '}
            <strong>Total Setoran</strong> (akumulasi pembayaran terverifikasi grupnya),{' '}
            <strong>Reward Total</strong> (total kredit reward), <strong>Siap Cair</strong> (saldo
            bersih siap ditarik berwarna hijau), dan <strong>Status</strong>.
          </React.Fragment>,
          <React.Fragment key="c5">
            <strong>Fungsi 4 Tombol Ikon pada Kolom Aksi (Arahkan Kursor untuk Tooltip):</strong>{' '}
            (1) Ikon <strong>Pensil Indigo</strong> untuk <em>Ubah Profil &amp; Koordinat</em>{' '}
            kolektor; (2) Ikon <strong>Dompet Amber</strong> untuk membuka Panel Slide-Over{' '}
            <em>Cairkan Reward</em>; (3) Ikon <strong>Pesawat Kertas Biru</strong> untuk mengirim{' '}
            <em>Pesan Realtime</em> langsung ke aplikasi Mobile PWA kolektor tersebut; (4) Ikon{' '}
            <strong>Pesan Hijau</strong> untuk mengirim rekap setoran &amp; saldo reward melalui
            WhatsApp (<code>wa.me</code>).
          </React.Fragment>,
          <React.Fragment key="c6">
            <strong>Mencairkan Reward Kolektor (Slide-Over):</strong> Klik ikon{' '}
            <strong>Dompet Amber</strong> pada baris kolektor untuk membuka panel{' '}
            <em>Pencairan Reward Kolektor</em> di sisi kanan layar. Periksa saldo{' '}
            <em>Siap Tarik</em> serta rekening tujuan (<em>snapshot</em>), masukkan nominal
            pencairan (maksimal sebesar saldo tersedia) beserta catatan/referensi, lalu klik{' '}
            <em>Proses Pencairan (Cairkan)</em> dan konfirmasi. Sistem otomatis memproses pencairan
            hingga status <em>Dicairkan (Paid)</em> via RPC resmi dan mendebit ledger immutable.
          </React.Fragment>,
          <React.Fragment key="c7">
            <strong>Broadcast Pesan, Riwayat Pencairan &amp; Ekspor Excel:</strong> Gunakan tombol{' '}
            <em>Kirim Pesan Kolektor</em> di header untuk mengirim pengumuman realtime ke seluruh
            kolektor (muncul instan sebagai Toast &amp; notifikasi lonceng di HP kolektor). Klik{' '}
            <em>Riwayat Pencairan</em> untuk membuka daftar lengkap pengajuan &amp; mutasi ledger di
            menu <em>Reward</em>, atau klik <em>Unduh Excel (Rekap)</em> untuk mengunduh laporan CSV
            lengkap beserta alamat, koordinat Latitude/Longitude, dan rekening bank.
          </React.Fragment>,
        ]}
        noteLabel="Catatan Penting"
        note={
          <>
            Mengubah <strong>Tarif Reward Khusus (%)</strong> pada profil kolektor hanya berlaku
            untuk setoran yang diverifikasi setelah perubahan disimpan dan tidak mengubah catatan
            ledger reward sebelumnya. Agar kolektor dapat login ke aplikasi Mobile PWA di HP,
            pastikan akun emailnya telah dibuatkan undangan pada menu{' '}
            <em>Tenant &amp; Undangan</em> dengan role <code>collector</code> yang ditautkan ke
            profil kolektor bersangkutan.
          </>
        }
      />

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-500">Total Kolektor Aktif</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {activeCollectorsCount} Kolektor
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Tersebar di {distinctAreas.length || 1} Wilayah Area ({scopedCollectors.length} terdaftar)
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-500">Total Konsumen Binaan</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <UserRound className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {totalConsumersCount} Konsumen
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Rata-rata {avgConsumersPerCollector} konsumen / kolektor
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-500">Akumulasi Setoran Kolektor</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 font-mono">
            {rupiah(totalCollectedAll)}
          </p>
          <div className="mt-2">
            <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              Dari total target {rupiah(totalTargetAll)}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-500">Total Reward Kolektor Terakumulasi</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
              <Gift className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 font-mono">
            {rupiah(totalRewardCredited)}
          </p>
          <div className="mt-2">
            <span className="inline-flex items-center rounded-full bg-violet-50 px-2.5 py-0.5 text-[11px] font-semibold text-violet-700">
              {rupiah(totalWithdrawable)} Siap Tarik
            </span>
          </div>
        </div>
      </div>

      {/* Main Layout: Full-Width Table OR Split with Payout Drawer */}
      <div className="flex flex-col xl:flex-row items-start gap-5">
        <div className="w-full flex-1 min-w-0 rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
          {/* Filter Row */}
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, kode, no. WA, wilayah..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <select
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
            >
              <option value="">Wilayah: Semua Area</option>
              {distinctAreas.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
            >
              <option value="all">Status: Semua</option>
              <option value="active">Status: Aktif</option>
              <option value="inactive">Status: Nonaktif</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as CollectorSort)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
            >
              <option value="collected_desc">Total Setoran (Tertinggi)</option>
              <option value="withdrawable_desc">Reward Siap Cair (Tertinggi)</option>
              <option value="name_asc">Nama Kolektor (A–Z)</option>
              <option value="code_asc">Kode Kolektor</option>
            </select>
          </div>

          {loading ? (
            <Spinner label="Memuat direktori kolektor..." />
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-semibold text-slate-700">Tidak ada kolektor ditemukan</p>
              <p className="mt-1 text-xs text-slate-500">
                Ubah filter pencarian atau tambahkan koordinator lapangan baru.
              </p>
              <Button size="sm" className="mt-4" onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Tambah Kolektor
              </Button>
            </div>
          ) : (
            <>
              <Table>
                <Thead>
                  <Tr>
                    <Th className="w-7 px-1.5">
                      <input
                        type="checkbox"
                        checked={allOnPageSelected}
                        onChange={toggleSelectAllPage}
                        aria-label="Pilih semua baris"
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                    </Th>
                    <Th className="px-1.5">Kode</Th>
                    <Th className="px-1.5">Nama Kolektor</Th>
                    <Th className="px-1.5">No. Telp/WA</Th>
                    <Th className="px-1.5">Alamat</Th>
                    <Th align="center" className="px-1.5">Binaan</Th>
                    <Th align="center" className="px-1.5">Paket</Th>
                    <Th align="right" className="px-1.5">Total Setoran</Th>
                    <Th align="right" className="px-1.5">Reward Total</Th>
                    <Th align="right" className="px-1.5">Siap Cair</Th>
                    <Th className="px-1.5">Status</Th>
                    <Th align="right" className="px-1.5">Aksi</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {paged.map((c, rowIdx) => {
                    const st = collectorStats.get(c.id);
                    const rw = rewardMap.get(c.id);
                    const isDrawerSelected = payoutCollector?.id === c.id;
                    const tipPosClass =
                      rowIdx === 0
                        ? 'top-full mt-1.5 right-0'
                        : 'bottom-full mb-1.5 right-0';
                    const waUrl = `https://wa.me/${normalizePhoneIndonesia(c.phone)}?text=${encodeURIComponent(
                      `Halo ${c.full_name}, rekap setoran grup saat ini sebesar ${rupiah(
                        st?.totalCollected ?? 0
                      )} dengan saldo reward siap tarik ${rupiah(rw?.withdrawable_balance ?? 0)}. Terima kasih!`
                    )}`;
                    return (
                      <Tr
                        key={c.id}
                        className={isDrawerSelected ? 'bg-blue-50/50' : ''}
                      >
                        <Td className="px-1.5">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(c.id)}
                            onChange={() => toggleSelect(c.id)}
                            aria-label={`Pilih ${c.full_name}`}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                        </Td>
                        <Td className="px-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(c)}
                            title="Klik untuk ubah profil kolektor"
                            className="font-mono text-[11px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded hover:bg-blue-100 cursor-pointer"
                          >
                            {c.collector_code}
                          </button>
                          {isSuperAdmin && (
                            <div className="mt-1">
                              <TenantBadge tenantId={c.tenant_id} />
                            </div>
                          )}
                        </Td>
                        <Td className="px-1.5">
                          <p className="font-semibold text-slate-900 leading-snug">{c.full_name}</p>
                          <p className="text-[10.5px] text-slate-400">
                            Gabung {tanggalWIB(c.joined_at)}
                            {c.custom_reward_rate !== null &&
                              ` • ${persenDariRasio(c.custom_reward_rate)}`}
                          </p>
                          {c.latitude !== null && c.longitude !== null && (
                            <a
                              href={`https://www.google.com/maps?q=${c.latitude},${c.longitude}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Buka titik lokasi kolektor di Google Maps"
                              className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] text-blue-600 hover:text-blue-800 hover:underline"
                            >
                              <MapPin className="h-3 w-3 shrink-0" />
                              <span>
                                {c.latitude.toFixed(5)}, {c.longitude.toFixed(5)}
                              </span>
                            </a>
                          )}
                        </Td>
                        <Td className="px-1.5 font-mono text-[11px] text-slate-700 tabular-nums">
                          {c.phone}
                        </Td>
                        <Td className="px-1.5 max-w-[180px] text-[11.5px] text-slate-600">
                          <span className="line-clamp-2" title={c.address ?? ''}>
                            {c.address || '-'}
                          </span>
                        </Td>
                        <Td align="center" className="px-1.5 text-[11px] font-semibold text-slate-800 whitespace-nowrap">
                          {st?.consumerCount ?? 0} Org
                        </Td>
                        <Td align="center" className="px-1.5 text-[11px] font-medium text-slate-600 whitespace-nowrap">
                          {st?.contractCount ?? 0} Pkt
                        </Td>
                        <Td align="right" className="px-1.5 font-mono text-[11px] font-semibold text-slate-900 tabular-nums">
                          {rupiah(st?.totalCollected ?? 0)}
                        </Td>
                        <Td align="right" className="px-1.5 font-mono text-[11px] text-slate-700 tabular-nums">
                          {rupiah(rw?.total_credited_reward ?? 0)}
                        </Td>
                        <Td align="right" className="px-1.5 font-mono text-[11px] font-bold text-emerald-700 tabular-nums">
                          {rupiah(rw?.withdrawable_balance ?? 0)}
                        </Td>
                        <Td className="px-1.5">
                          <Badge tone={c.is_active ? 'success' : 'neutral'}>
                            {c.is_active ? 'Aktif' : 'Nonaktif'}
                          </Badge>
                        </Td>
                        <Td align="right" className="px-1.5">
                          <div className="inline-flex items-center justify-end gap-1">
                            <span className="group/tip relative inline-flex">
                              <button
                                type="button"
                                onClick={() => openEdit(c)}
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
                            <span className="group/tip relative inline-flex">
                              <button
                                type="button"
                                onClick={() => openPayoutDrawer(c)}
                                aria-label="Cairkan Reward"
                                title="Cairkan Reward"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-amber-200/80 bg-amber-50/70 text-amber-700 hover:bg-amber-100 hover:text-amber-900 transition-colors cursor-pointer"
                              >
                                <Wallet className="h-3.5 w-3.5" />
                              </button>
                              <span
                                role="tooltip"
                                className={`pointer-events-none invisible opacity-0 group-hover/tip:visible group-hover/tip:opacity-100 transition-opacity absolute ${tipPosClass} z-40 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-white shadow-lg`}
                              >
                                Cairkan Reward
                              </span>
                            </span>
                            <span className="group/tip relative inline-flex">
                              <button
                                type="button"
                                onClick={() =>
                                  openComposeMessage({
                                    targetScope: 'collector',
                                    targetTenantId: c.tenant_id,
                                    targetCollectorId: c.id,
                                    subject: `Pesan untuk ${c.full_name}`,
                                    sourceModule: 'kolektor',
                                    lockTarget: true,
                                  })
                                }
                                aria-label="Kirim Pesan Realtime"
                                title="Kirim Pesan Realtime"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-blue-200/80 bg-blue-50/70 text-blue-600 hover:bg-blue-100 hover:text-blue-800 transition-colors cursor-pointer"
                              >
                                <Send className="h-3.5 w-3.5" />
                              </button>
                              <span
                                role="tooltip"
                                className={`pointer-events-none invisible opacity-0 group-hover/tip:visible group-hover/tip:opacity-100 transition-opacity absolute ${tipPosClass} z-40 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-white shadow-lg`}
                              >
                                Kirim Pesan Realtime
                              </span>
                            </span>
                            <span className="group/tip relative inline-flex">
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label="Hubungi via WhatsApp"
                                title="Hubungi via WhatsApp"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-200/80 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-900 transition-colors"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                              </a>
                              <span
                                role="tooltip"
                                className={`pointer-events-none invisible opacity-0 group-hover/tip:visible group-hover/tip:opacity-100 transition-opacity absolute ${tipPosClass} z-40 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-medium text-white shadow-lg`}
                              >
                                Hubungi via WhatsApp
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

      {/* Floating Slide-Over Drawer: Pencairan Reward Kolektor */}
      <SlideOverDrawer
        open={Boolean(payoutCollector)}
        onClose={() => setPayoutCollector(null)}
        title="Pencairan Reward Kolektor"
        subtitle={
          payoutCollector
            ? `${payoutCollector.full_name} (${payoutCollector.collector_code})${
                payoutCollector.address ? ` • ${payoutCollector.address}` : ''
              }`
            : undefined
        }
      >
        {payoutCollector && (
          <>

            <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-4 space-y-3">
              <div>
                <p className="text-[11px] font-medium text-slate-500">Total Reward Terakumulasi</p>
                <p className="text-base font-bold font-mono text-slate-900">
                  {rupiah(activePayoutReward?.total_credited_reward ?? 0)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-500">Sudah Dicairkan</p>
                <p className="text-base font-bold font-mono text-slate-800">
                  {rupiah(activePayoutReward?.paid_out_reward_amount ?? 0)}
                </p>
              </div>
              <div className="border-t border-slate-200/80 pt-2.5">
                <p className="text-[11px] font-medium text-slate-500">
                  Saldo Belum Dicairkan (Siap Tarik)
                </p>
                <p className="text-lg font-bold font-mono text-emerald-700">
                  {rupiah(activePayoutReward?.withdrawable_balance ?? 0)}
                </p>
                {(activePayoutReward?.payout_reserved_amount ?? 0) > 0 && (
                  <p className="mt-0.5 text-[11px] text-amber-700">
                    Sedang diajukan (reserved): {rupiah(activePayoutReward?.payout_reserved_amount)}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold text-slate-700">Nominal Dicairkan</span>
                  {(activePayoutReward?.withdrawable_balance ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => setPayoutAmount(activePayoutReward?.withdrawable_balance ?? 0)}
                      className="text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                    >
                      Tarik Penuh
                    </button>
                  )}
                </div>
                <MoneyInput value={payoutAmount} onChange={setPayoutAmount} />
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs">
                <p className="font-semibold text-slate-700 mb-1">Rekening Tujuan (Snapshot)</p>
                {payoutCollector.bank_name ? (
                  <p className="text-slate-600">
                    {payoutCollector.bank_name} —{' '}
                    <span className="font-mono font-semibold">{payoutCollector.bank_account_no}</span>
                    <span className="block text-[11px] text-slate-500">
                      a.n. {payoutCollector.bank_account_name || payoutCollector.full_name}
                    </span>
                  </p>
                ) : (
                  <p className="text-amber-700">
                    Rekening belum diisi.{' '}
                    <button
                      type="button"
                      onClick={() => openEdit(payoutCollector)}
                      className="underline font-semibold cursor-pointer"
                    >
                      Lengkapi sekarang
                    </button>
                  </p>
                )}
              </div>

              <Textarea
                label="Catatan / Referensi Pencairan"
                rows={3}
                value={payoutNotes}
                onChange={(e) => setPayoutNotes(e.target.value)}
                placeholder="Pencairan komisi periode..."
              />

              <div className="pt-1 space-y-2">
                <Button
                  variant="success"
                  className="w-full"
                  disabled={
                    payoutAmount <= 0 ||
                    payoutAmount > (activePayoutReward?.withdrawable_balance ?? 0)
                  }
                  onClick={() => setPayoutConfirmOpen(true)}
                >
                  Proses Pencairan (Cairkan)
                </Button>
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => setPayoutCollector(null)}
                >
                  Batal
                </Button>
              </div>
            </div>
          </>
        )}
      </SlideOverDrawer>

      {/* Confirm Dialog Pencairan Reward */}
      <ConfirmDialog
        open={payoutConfirmOpen}
        onClose={() => setPayoutConfirmOpen(false)}
        onConfirm={handleConfirmPayout}
        loading={payoutProcessing}
        variant="success"
        title="Konfirmasi Pencairan Reward Kolektor"
        confirmLabel="Ya, Cairkan Sekarang"
        description={
          payoutCollector && (
            <>
              Anda akan mencairkan reward untuk <strong>{payoutCollector.full_name}</strong> (
              {payoutCollector.collector_code}) sebesar{' '}
              <strong className="font-mono text-emerald-700">{rupiah(payoutAmount)}</strong>. Sistem akan
              membuat pengajuan dan langsung menandai <strong>Dicairkan (Paid)</strong> melalui RPC resmi
              serta mencatat debit ledger otomatis.
            </>
          )
        }
      />

      {/* Modal Tambah / Ubah Kolektor */}
      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editing ? `Ubah Kolektor ${editing.collector_code}` : 'Tambah Kolektor Baru'}
        subtitle="Profil kolektor, lokasi, & rekening reward."
        headerTone="primary"
        maxWidth="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)} disabled={saving}>
              Batal
            </Button>
            <Button type="submit" form="form-collector" loading={saving}>
              Simpan Kolektor
            </Button>
          </>
        }
      >
        <form id="form-collector" onSubmit={handleSaveCollector} className="space-y-3.5">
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
              label="Nama Lengkap"
              tone="tinted"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
            <Input
              label="Nomor HP / WA (Unik per Tenant)"
              tone="tinted"
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Kode Kolektor"
              labelBadge="Auto"
              labelTooltip="Kosongkan agar kode kolektor dibuat otomatis oleh sistem (mis. COL-0002)."
              tone="amber"
              placeholder="Otomatis (mis. COL-0002)"
              value={collectorCode}
              onChange={(e) => setCollectorCode(e.target.value)}
            />
            <Input
              label="Tarif Reward (%)"
              labelBadge="Default 7%"
              labelTooltip="Kosongkan untuk mengikuti tarif default tenant (7%). Isi angka bila kolektor ini memiliki tarif khusus."
              tone="amber"
              type="number"
              step="0.1"
              min="0"
              max="50"
              placeholder="Ikut default 7%"
              value={customRatePct}
              onChange={(e) => setCustomRatePct(e.target.value)}
            />
          </div>
          <Textarea
            label="Alamat Lengkap / Wilayah Area"
            tone="tinted"
            rows={2}
            placeholder="Contoh: Jl. Wonokromo No. 14, Kel. Wonokromo, Surabaya"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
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
                    Bisa tempel langsung format Google Maps (mis. -7.297489, 112.737523) ke kolom Latitude
                    untuk mengisi Latitude &amp; Longitude sekaligus.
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
                value={latitudeStr}
                onChange={(e) => handleLatitudeChange(e.target.value)}
              />
              <Input
                label="Longitude"
                labelBadge="Rentang: -180 s/d 180"
                tone="tinted"
                placeholder="Contoh: 112.737523"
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
                  Lihat pratinjau titik koordinat di Google Maps
                </a>
              )}
          </div>
          <div className="space-y-1.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Select
                label="Bank"
                tone="tinted"
                placeholder="-- Pilih Bank --"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                options={(() => {
                  const activeTid = editing?.tenant_id ?? myTenantId ?? tenantId;
                  const sett =
                    settingsList.find((s) => s.tenant_id === activeTid) ?? settingsList[0];
                  const base =
                    Array.isArray(sett?.bank_options) && sett.bank_options.length > 0
                      ? sett.bank_options
                      : [...DEFAULT_BANK_OPTIONS];
                  const merged =
                    bankName && !base.includes(bankName) ? [...base, bankName] : base;
                  return merged.map((b) => ({ value: b, label: b }));
                })()}
              />
              <Input
                label="No. Rekening"
                tone="tinted"
                value={bankNo}
                onChange={(e) => setBankNo(e.target.value)}
              />
              <Input
                label="Atas Nama"
                tone="tinted"
                value={bankHolder}
                onChange={(e) => setBankHolder(e.target.value)}
              />
            </div>
            <p className="text-[11px] text-slate-500">
              Bank belum ada di daftar?{' '}
              <Link
                href="/admin/pengaturan?tab=umum"
                className="font-semibold text-blue-600 hover:underline"
              >
                Tambah manual di Pengaturan ↗
              </Link>
            </p>
          </div>
          <Textarea
            label="Catatan"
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
              className="rounded border-blue-300 text-blue-600 focus:ring-blue-500"
            />
            Kolektor aktif
          </label>
        </form>
      </Modal>
    </div>
  );
}
