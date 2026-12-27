'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Award,
  Calendar,
  Check,
  Landmark,
  MessageCircle,
  Plus,
  RotateCcw,
  Settings,
  Shield,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fetchAppSettings, fetchArisanPeriods, fetchTenants } from '@/lib/queries';
import { tanggalWIB, todayWibIso } from '@/lib/format';
import { fillWaTemplate } from '@/lib/wa';
import { DEFAULT_BANK_OPTIONS, LATE_FEE_TYPE_LABELS } from '@/lib/constants';
import type { AppSettings, ArisanPeriod, LateFeeType, Tenant } from '@/lib/types';
import {
  Badge,
  Button,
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

type SettingsTab = 'umum' | 'denda' | 'reward' | 'wa' | 'rbac';
type WaTemplateKey = 'reminder' | 'overdue' | 'receipt';

const WA_PLACEHOLDERS = [
  '{nama_konsumen}',
  '{cicilan_ke}',
  '{nama_paket}',
  '{nominal_tagihan}',
  '{jatuh_tempo}',
  '{hari_telat}',
  '{total_tagihan}',
  '{nama_kolektor}',
];

const TAB_GUIDES: Record<
  SettingsTab,
  { title: string; summary: string; steps: string[]; note: string }
> = {
  umum: {
    title: 'Petunjuk Pemakaian — Umum & Periode',
    summary:
      'Tab ini digunakan untuk mengatur musim/periode arisan aktif dan daftar pilihan bank rekening kolektor.',
    steps: [
      'Menambah Periode Baru: klik "+ Tambah Periode" di sebelah dropdown Periode Aktif Saat Ini, isi kode, nama musim, dan tanggal mulai/target kirim, lalu klik Simpan Periode.',
      'Mengaktifkan Periode Default: pilih periode pada dropdown "Periode Aktif Saat Ini", lalu klik "Simpan Pengaturan" agar otomatis tampil di Top Bar & menjadi default kontrak baru.',
      'Mengelola Daftar Bank: ketik nama bank baru pada kolom "Tambah Nama Bank Baru" lalu klik "+ Tambah Bank" (atau tekan Enter). Daftar bank langsung tersimpan dan muncul otomatis di dropdown Bank pada pop-up Tambah Kolektor Baru.',
      'Menonaktifkan Periode Lama: gunakan tombol "Nonaktifkan" pada tabel Daftar Periode — riwayat kontrak lama tetap aman tersimpan.',
    ],
    note: 'Untuk menambah/menghapus bank, perubahan tersimpan seketika. Untuk mengganti Periode Aktif Default, pastikan klik "Simpan Pengaturan".',
  },
  denda: {
    title: 'Petunjuk Pemakaian — Denda & Keterlambatan',
    summary:
      'Atur kebijakan denda keterlambatan berbasis waktu WIB (Asia/Jakarta), komisi default, dan pratinjau cepat pesan WhatsApp.',
    steps: [
      'Aktifkan sakelar "Aktifkan Denda Otomatis" bila ingin denda dihitung otomatis saat cicilan melewati jatuh tempo + masa tenggang.',
      'Isi "Masa Tenggang (Grace Period)" dalam satuan hari (mis. 3 atau 5 hari sebelum denda mulai berlaku).',
      'Pilih "Tipe Perhitungan Denda": Nominal Tetap (isi kolom Besaran Denda Rp) atau Persentase (isi kolom Persentase %), lalu isi "Batas Maksimal Denda" (isi Rp 0 jika tanpa batas).',
      'Sesuaikan template cepat WhatsApp di panel kanan bila perlu, lalu klik "Simpan Pengaturan" di kanan atas atau bilah bawah.',
    ],
    note: 'Perhitungan denda berjalan otomatis di kartu cicilan & saat verifikasi setoran. Admin tetap dapat menghapus/meringankan denda per cicilan melalui menu Cicilan atau Detail Kontrak.',
  },
  reward: {
    title: 'Petunjuk Pemakaian — Reward Kolektor 7%',
    summary:
      'Mengatur persentase komisi default yang diterima kolektor dari setoran pokok konsumen yang terverifikasi.',
    steps: [
      'Isi "Persentase Komisi Reward Default (%)" (standar 7%). Nilai ini menjadi tarif otomatis untuk seluruh kolektor yang tidak memiliki tarif khusus.',
      'Biarkan opsi "Sertakan denda terverifikasi ke dasar hitung reward" tidak dicentang bila komisi hanya dihitung dari pokok cicilan (disarankan).',
      'Klik "Simpan Pengaturan" untuk menerapkan tarif baru pada kontrak-kontrak yang dibuat setelah ini.',
      'Klik "Buka Ledger Reward →" untuk memantau mutasi saldo, menyetujui, atau membayar pencairan reward kolektor.',
    ],
    note: 'Tarif khusus untuk kolektor tertentu (mis. 7,5%) diatur di menu Kolektor (tombol Ubah). Perubahan tarif tidak mengubah kontrak lama yang sudah dikunci.',
  },
  wa: {
    title: 'Petunjuk Pemakaian — WhatsApp Gateway (wa.me 1-Klik)',
    summary:
      'Kelola seluruh redaksi pesan WhatsApp penagihan dan kwitansi yang dipakai tombol "Kirim WA" di Web Admin maupun Mobile PWA Kolektor.',
    steps: [
      'Sunting 3 template pesan sesuai bahasa usaha Anda: (1) Pengingat Jatuh Tempo, (2) Pengingat Keterlambatan/Overdue, dan (3) Kwitansi Setoran Terverifikasi.',
      'Gunakan variabel dalam tanda kurung kurawal seperti {nama_konsumen}, {cicilan_ke}, {nama_paket}, {nominal_tagihan}, {jatuh_tempo}, {hari_telat}, {total_tagihan}, dan {nama_kolektor} agar data terisi otomatis.',
      'Untuk melihat contoh hasil pesan terisi otomatis, Anda bisa mengecek kotak Pratinjau di tab "Denda & Keterlambatan".',
      'Klik "Simpan Pengaturan" agar perubahan langsung berlaku untuk semua Admin dan Kolektor.',
    ],
    note: 'Pengiriman WhatsApp menggunakan tautan resmi wa.me langsung dari perangkat (gratis, tanpa biaya bulanan gateway pihak ketiga).',
  },
  rbac: {
    title: 'Petunjuk Pemakaian — Hak Akses / RBAC & Multi-Tenant',
    summary:
      'Menampilkan matriks batasan akses setiap peran pengguna yang ditegakkan langsung oleh PostgreSQL Row Level Security (RLS).',
    steps: [
      'Super Admin: akses penuh lintas seluruh grup usaha (tenant), termasuk menambah tenant baru dan membuat undangan akun.',
      'Owner & Admin: akses penuh data operasional, HPP/margin, verifikasi setoran, pencairan reward, dan pengaturan khusus di dalam tenant-nya sendiri.',
      'Kolektor: hanya mengakses Mobile PWA (/kolektor), melihat konsumen & kontrak binaannya sendiri, mencatat setoran, dan mengajukan reward — tidak pernah melihat HPP maupun margin.',
      'Untuk menambah grup usaha baru atau mengundang akun Owner/Admin/Kolektor, klik tombol "Kelola Tenant & Undangan →" (khusus Super Admin).',
    ],
    note: 'Jika Super Admin mengelola lebih dari 1 tenant, pilih tenant yang ingin diatur lewat dropdown "Tenant:" di pojok kanan atas halaman ini.',
  },
};

/**
 * Pengaturan Sistem (/admin/pengaturan)
 * Selaras Pengaturan-Sistim.jpeg — 5 tab garis bawah, toggle hijau, 2 kolom Denda + Reward & WA Template
 * Sumber data & tulis: public.app_settings (UPDATE langsung), public.arisan_periods (INSERT/UPDATE langsung)
 */
export default function AdminPengaturanPage() {
  const toast = useToast();
  const { selectedTenantId: globalTenantId, setSelectedTenantId: setGlobalTenantId } = useAdminTenant();
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [settingsList, setSettingsList] = React.useState<AppSettings[]>([]);
  const [tenants, setTenants] = React.useState<Tenant[]>([]);
  const [selectedTenantId, setSelectedTenantId] = React.useState('');
  const selectedTenantIdRef = React.useRef('');
  selectedTenantIdRef.current = selectedTenantId;
  const globalTenantIdRef = React.useRef(globalTenantId);
  globalTenantIdRef.current = globalTenantId;
  const [periods, setPeriods] = React.useState<ArisanPeriod[]>([]);
  const [activeTab, setActiveTab] = React.useState<SettingsTab>('denda');
  const [selectedWaKey, setSelectedWaKey] = React.useState<WaTemplateKey>('reminder');
  const [showGuide, setShowGuide] = React.useState(false);

  // Form settings (persisted to public.app_settings)
  const [activePeriodId, setActivePeriodId] = React.useState('');
  const [rewardRatePct, setRewardRatePct] = React.useState('7');
  const [rewardIncludesLateFee, setRewardIncludesLateFee] = React.useState(false);
  const [lateFeeEnabled, setLateFeeEnabled] = React.useState(false);
  const [graceDays, setGraceDays] = React.useState('3');
  const [lateFeeType, setLateFeeType] = React.useState<LateFeeType>('fixed_per_installment');
  const [lateFeeFixed, setLateFeeFixed] = React.useState(0);
  const [lateFeeRatePct, setLateFeeRatePct] = React.useState('0');
  const [lateFeeMax, setLateFeeMax] = React.useState(0);
  const [waReminder, setWaReminder] = React.useState('');
  const [waOverdue, setWaOverdue] = React.useState('');
  const [waReceipt, setWaReceipt] = React.useState('');
  const [bankOptions, setBankOptions] = React.useState<string[]>([...DEFAULT_BANK_OPTIONS]);
  const [newBankName, setNewBankName] = React.useState('');
  const [savingBank, setSavingBank] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t === 'umum' || t === 'denda' || t === 'reward' || t === 'wa' || t === 'rbac') {
      setActiveTab(t);
    }
  }, []);

  // Modal periode baru
  const [periodModal, setPeriodModal] = React.useState(false);
  const [perCode, setPerCode] = React.useState('');
  const [perName, setPerName] = React.useState('');
  const [perStart, setPerStart] = React.useState(todayWibIso());
  const [perDelivery, setPerDelivery] = React.useState('');
  const [savingPer, setSavingPer] = React.useState(false);

  const hydrateForm = React.useCallback((s: AppSettings) => {
    setActivePeriodId(s.active_period_id ?? '');
    setRewardRatePct(String(Number((s.default_reward_rate * 100).toFixed(2))));
    setRewardIncludesLateFee(s.reward_includes_late_fee);
    setLateFeeEnabled(s.late_fee_enabled);
    setGraceDays(String(s.grace_period_days));
    setLateFeeType(s.late_fee_type);
    setLateFeeFixed(s.late_fee_fixed_amount);
    setLateFeeRatePct(String(Number((s.late_fee_rate * 100).toFixed(2))));
    setLateFeeMax(s.late_fee_max_amount ?? 0);
    setWaReminder(s.wa_reminder_template);
    setWaOverdue(s.wa_overdue_template);
    setWaReceipt(s.wa_receipt_template);
    setBankOptions(
      Array.isArray(s.bank_options) && s.bank_options.length > 0
        ? s.bank_options
        : [...DEFAULT_BANK_OPTIONS]
    );
  }, []);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [sList, pList, tList] = await Promise.all([
        fetchAppSettings(supabase),
        fetchArisanPeriods(supabase),
        fetchTenants(supabase),
      ]);
      setSettingsList(sList);
      setPeriods(pList);
      setTenants(tList);
      const preferredTenantId = selectedTenantIdRef.current || globalTenantIdRef.current;
      const target = sList.find((x) => x.tenant_id === preferredTenantId) ?? sList[0];
      if (target) {
        if (!silent) {
          selectedTenantIdRef.current = target.tenant_id;
          setSelectedTenantId(target.tenant_id);
          hydrateForm(target);
        } else if (Array.isArray(target.bank_options) && target.bank_options.length > 0) {
          setBankOptions(target.bank_options);
        }
      }
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat pengaturan sistem.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [hydrateForm]);

  React.useEffect(() => {
    void load(false);
  }, [load]);

  useSupabaseRealtime(['arisan_periods', 'app_settings', 'tenants'], () => {
    void load(true);
  });

  // Sinkronkan bila Super Admin mengganti Tenant dari Top Bar (instan dari cache settingsList tanpa reload)
  React.useEffect(() => {
    if (!globalTenantId || globalTenantId === selectedTenantIdRef.current) return;
    const found = settingsList.find((x) => x.tenant_id === globalTenantId);
    if (found) {
      selectedTenantIdRef.current = globalTenantId;
      setSelectedTenantId(globalTenantId);
      hydrateForm(found);
    }
  }, [globalTenantId, settingsList, hydrateForm]);

  const tenantPeriods = periods.filter((p) => p.tenant_id === selectedTenantId);
  const tenantNameMap = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const t of tenants) m.set(t.id, t.name);
    return m;
  }, [tenants]);

  const handleResetDefault = () => {
    setRewardRatePct('7');
    setRewardIncludesLateFee(false);
    setLateFeeEnabled(true);
    setGraceDays('5');
    setLateFeeType('fixed_per_installment');
    setLateFeeFixed(10000);
    setLateFeeRatePct('2');
    setLateFeeMax(0);
    setBankOptions([...DEFAULT_BANK_OPTIONS]);
    toast.info('Nilai default dimuat ke form', 'Klik "Simpan Pengaturan" untuk menerapkan ke database.');
  };

  const persistBankOptions = async (nextList: string[], successMsg: string) => {
    if (!selectedTenantId) return;
    setSavingBank(true);
    try {
      const supabase = createClient();
      const { error: updErr } = await supabase
        .from('app_settings')
        .update({ bank_options: nextList })
        .eq('tenant_id', selectedTenantId);
      if (updErr) throw new Error(updErr.message);
      setBankOptions(nextList);
      setSettingsList((prev) =>
        prev.map((s) => (s.tenant_id === selectedTenantId ? { ...s, bank_options: nextList } : s))
      );
      toast.success(successMsg);
    } catch (err) {
      toast.error('Gagal menyimpan daftar bank', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSavingBank(false);
    }
  };

  const handleAddBank = async () => {
    const clean = newBankName.trim();
    if (!clean) return;
    if (bankOptions.some((b) => b.toLowerCase() === clean.toLowerCase())) {
      toast.info('Bank sudah ada', `${clean} sudah terdaftar di daftar dropdown.`);
      return;
    }
    const nextList = [...bankOptions, clean];
    await persistBankOptions(nextList, `Bank "${clean}" ditambahkan`);
    setNewBankName('');
  };

  const handleRemoveBank = async (bank: string) => {
    if (bankOptions.length <= 1) {
      toast.error('Minimal 1 bank', 'Daftar bank tidak boleh kosong seluruhnya.');
      return;
    }
    const nextList = bankOptions.filter((b) => b !== bank);
    await persistBankOptions(nextList, `Bank "${bank}" dihapus`);
  };

  const handleRevertSaved = () => {
    const found = settingsList.find((x) => x.tenant_id === selectedTenantId);
    if (found) {
      hydrateForm(found);
      toast.info('Perubahan dibatalkan', 'Form dikembalikan ke konfigurasi tersimpan.');
    }
  };

  const handleSaveSettings = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedTenantId) return;
    setSaving(true);
    try {
      const rateRatio = Number(rewardRatePct.replace(',', '.')) / 100;
      const feeRateRatio = Number(lateFeeRatePct.replace(',', '.')) / 100;
      const grace = Number.parseInt(graceDays || '0', 10);

      if (!Number.isFinite(rateRatio) || rateRatio < 0 || rateRatio > 0.5) {
        throw new Error('Default reward rate harus antara 0% sampai 50%.');
      }
      if (!Number.isFinite(feeRateRatio) || feeRateRatio < 0 || feeRateRatio > 1) {
        throw new Error('Persentase denda harus antara 0% sampai 100%.');
      }

      const supabase = createClient();
      const { error: updErr } = await supabase
        .from('app_settings')
        .update({
          active_period_id: activePeriodId || null,
          default_reward_rate: rateRatio,
          reward_includes_late_fee: rewardIncludesLateFee,
          late_fee_enabled: lateFeeEnabled,
          grace_period_days: Math.max(0, Math.min(60, grace)),
          late_fee_type: lateFeeType,
          late_fee_fixed_amount: lateFeeFixed,
          late_fee_rate: feeRateRatio,
          late_fee_max_amount: lateFeeMax > 0 ? lateFeeMax : null,
          wa_reminder_template: waReminder,
          wa_overdue_template: waOverdue,
          wa_receipt_template: waReceipt,
          bank_options: bankOptions,
        })
        .eq('tenant_id', selectedTenantId);

      if (updErr) throw new Error(updErr.message);
      toast.success('Pengaturan sistem disimpan', 'Perubahan langsung aktif di database.');
      await load(true);
    } catch (err) {
      toast.error('Gagal menyimpan pengaturan', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreatePeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTenantId) return;
    setSavingPer(true);
    try {
      const supabase = createClient();
      const { error: insErr } = await supabase.from('arisan_periods').insert({
        tenant_id: selectedTenantId,
        code: perCode.trim().toUpperCase(),
        name: perName.trim(),
        start_date: perStart,
        target_delivery_date: perDelivery || null,
        is_active: true,
      });
      if (insErr) throw new Error(insErr.message);
      toast.success('Periode baru dibuat', perName.trim());
      setPeriodModal(false);
      setPerCode('');
      setPerName('');
      setPerDelivery('');
      await load(true);
    } catch (err) {
      toast.error('Gagal membuat periode', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSavingPer(false);
    }
  };

  const togglePeriodActive = async (per: ArisanPeriod) => {
    try {
      const supabase = createClient();
      const { error: updErr } = await supabase
        .from('arisan_periods')
        .update({ is_active: !per.is_active })
        .eq('id', per.id);
      if (updErr) throw new Error(updErr.message);
      toast.success('Status periode diperbarui');
      await load(true);
    } catch (err) {
      toast.error('Gagal mengubah periode', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    }
  };

  const activeWaValue =
    selectedWaKey === 'reminder' ? waReminder : selectedWaKey === 'overdue' ? waOverdue : waReceipt;
  const setActiveWaValue = (val: string) => {
    if (selectedWaKey === 'reminder') setWaReminder(val);
    else if (selectedWaKey === 'overdue') setWaOverdue(val);
    else setWaReceipt(val);
  };

  const waPreviewText = fillWaTemplate({
    phone: '081244559988',
    template: activeWaValue,
    namaKonsumen: 'Ibu Maria Kalengkongan',
    cicilanKe: 9,
    namaPaket: 'Paket Keluarga Natal',
    nominalTagihan: 150000,
    jatuhTempo: todayWibIso(),
    hariTelat: 5,
    totalTagihan: 160000,
    namaKolektor: 'Ibu Rina',
    noKwitansi: 'PAY-2026-0012',
    nominalBayar: 150000,
    sisaTagihan: 450000,
  });

  if (loading) return <Spinner label="Memuat pengaturan sistem..." />;
  if (error) return <ErrorBanner message={error} onRetry={() => void load(false)} />;

  const tabItems: { id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'umum', label: 'Umum & Periode', icon: Settings },
    { id: 'denda', label: 'Denda & Keterlambatan', icon: AlertTriangle },
    { id: 'reward', label: 'Reward Kolektor 7%', icon: Award },
    { id: 'wa', label: 'WhatsApp Gateway', icon: MessageCircle },
    { id: 'rbac', label: 'Hak Akses / RBAC', icon: Shield },
  ];

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Pengaturan Sistem</h1>
          <p className="mt-1 text-sm text-slate-500">
            Konfigurasi aturan tabungan, sanksi keterlambatan, reward kolektor, dan integrasi WhatsApp
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {settingsList.length > 1 && (
            <select
              value={selectedTenantId}
              onChange={(e) => {
                const tid = e.target.value;
                setSelectedTenantId(tid);
                setGlobalTenantId(tid);
                const found = settingsList.find((x) => x.tenant_id === tid);
                if (found) hydrateForm(found);
              }}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:outline-none"
            >
              {settingsList.map((s) => (
                <option key={s.tenant_id} value={s.tenant_id}>
                  Tenant: {tenantNameMap.get(s.tenant_id) ?? s.tenant_id.slice(0, 8)}
                </option>
              ))}
            </select>
          )}
          <UsageGuideToggleButton
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
          />
          <Button variant="outline" size="md" onClick={handleResetDefault}>
            <RotateCcw className="h-4 w-4 text-slate-500" />
            Reset Default
          </Button>
          <Button size="md" loading={saving} onClick={() => handleSaveSettings()}>
            <Check className="h-4 w-4" />
            Simpan Pengaturan
          </Button>
        </div>
      </div>

      {/* 5 Underline Navigation Tabs (Pengaturan-Sistim.jpeg) */}
      <div className="border-b border-slate-200">
        <div className="flex items-center gap-1 overflow-x-auto">
          {tabItems.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`relative inline-flex items-center gap-2 px-4 py-3 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  active ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                <span>{t.label}</span>
                {active && (
                  <span className="absolute bottom-0 inset-x-0 h-[2.5px] rounded-t-full bg-blue-600" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Petunjuk Pemakaian Khusus Tab Aktif */}
      {(() => {
        const guide = TAB_GUIDES[activeTab];
        return (
          <UsageGuideBanner
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
            title={guide.title}
            summary={guide.summary}
            steps={guide.steps}
            note={guide.note}
          />
        );
      })()}

      {/* Tab Content */}
      <form onSubmit={handleSaveSettings}>
        {/* TAB 2 (DEFAULT): DENDA & KETERLAMBATAN — 2-Column exact match to Pengaturan-Sistim.jpeg */}
        {activeTab === 'denda' && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
            {/* Left Column */}
            <div className="lg:col-span-6 space-y-5">
              {/* Card 1: Aturan Sanksi & Keterlambatan */}
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-xs space-y-5">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 border border-amber-200/60">
                    <AlertTriangle className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Aturan Sanksi &amp; Keterlambatan
                    </h2>
                    <p className="text-xs text-slate-500">
                      Konfigurasi denda dan masa tenggang untuk tagihan konsumen (WIB Asia/Jakarta)
                    </p>
                  </div>
                </div>

                {/* Toggle Switch */}
                <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">Aktifkan Denda Otomatis</p>
                    <p className="text-xs text-slate-500">
                      Denda otomatis diterapkan setelah melewati jatuh tempo &amp; masa tenggang
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={lateFeeEnabled}
                    onClick={() => setLateFeeEnabled((v) => !v)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      lateFeeEnabled ? 'bg-emerald-500' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        lateFeeEnabled ? 'translate-x-5.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <Input
                      label="Masa Tenggang (Grace Period — Hari)"
                      type="number"
                      min={0}
                      max={60}
                      value={graceDays}
                      onChange={(e) => setGraceDays(e.target.value)}
                      hint="Hari setelah jatuh tempo sebelum denda dihitung"
                    />
                  </div>
                  <Select
                    label="Tipe Perhitungan Denda"
                    value={lateFeeType}
                    onChange={(e) => setLateFeeType(e.target.value as LateFeeType)}
                    options={(Object.keys(LATE_FEE_TYPE_LABELS) as LateFeeType[]).map((k) => ({
                      value: k,
                      label: LATE_FEE_TYPE_LABELS[k],
                    }))}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <MoneyInput
                    label="Besaran Denda Tetap (Rp)"
                    value={lateFeeFixed}
                    onChange={setLateFeeFixed}
                    hint="Dipakai untuk tipe Nominal Tetap"
                  />
                  <Input
                    label="Metode Alternatif / Persentase (%)"
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={lateFeeRatePct}
                    onChange={(e) => setLateFeeRatePct(e.target.value)}
                    hint="Dipakai untuk tipe Persentase dari cicilan"
                  />
                </div>

                <MoneyInput
                  label="Batas Maksimal Denda per Cicilan (Opsional)"
                  value={lateFeeMax}
                  onChange={setLateFeeMax}
                  hint="Isi Rp 0 jika tanpa batas maksimal."
                />
              </div>

              {/* Card 2: Konfigurasi Reward Kolektor (7%) */}
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-xs space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Konfigurasi Reward Kolektor ({rewardRatePct}%)
                    </h2>
                    <p className="text-xs text-slate-500">
                      Hitung reward otomatis secara kumulatif saat verifikasi setoran via RPC
                    </p>
                  </div>
                  <Badge tone="success">Aktif Otomatis</Badge>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                  <Input
                    label="Persentase Komisi Reward (%)"
                    type="number"
                    step="0.1"
                    min="0"
                    max="50"
                    value={rewardRatePct}
                    onChange={(e) => setRewardRatePct(e.target.value)}
                    hint="Default: 7%. Hanya berlaku pada kontrak baru."
                  />
                  <div className="space-y-2.5 pt-1">
                    <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!rewardIncludesLateFee}
                        onChange={(e) => setRewardIncludesLateFee(!e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>
                        <strong className="text-slate-900">
                          Hitung hanya dari pokok cicilan terverifikasi
                        </strong>
                        <span className="block text-slate-500">
                          Denda keterlambatan tidak ikut menambah komisi kolektor (rekomendasi)
                        </span>
                      </span>
                    </label>
                    <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rewardIncludesLateFee}
                        onChange={(e) => setRewardIncludesLateFee(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>Sertakan denda terverifikasi ke dasar hitung reward</span>
                    </label>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Template Pesan Pengingat WhatsApp */}
            <div className="lg:col-span-6 rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200/60">
                  <MessageCircle className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Template Pesan Pengingat WhatsApp
                  </h2>
                  <p className="text-xs text-slate-500">
                    WhatsApp 1-Klik (wa.me) untuk penagihan jatuh tempo, keterlambatan &amp; kwitansi
                  </p>
                </div>
              </div>

              <Select
                label="Pilih Template Aktif"
                value={selectedWaKey}
                onChange={(e) => setSelectedWaKey(e.target.value as WaTemplateKey)}
                options={[
                  { value: 'reminder', label: 'Template: Pengingat Tagihan Jatuh Tempo' },
                  { value: 'overdue', label: 'Template: Pengingat Keterlambatan (Overdue)' },
                  { value: 'receipt', label: 'Template: Kwitansi Setoran Terverifikasi' },
                ]}
              />

              <div>
                <p className="text-[11px] font-semibold text-slate-500 mb-1.5">
                  Variabel Tersedia (klik untuk sisipkan):
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {WA_PLACEHOLDERS.map((tok) => (
                    <button
                      key={tok}
                      type="button"
                      onClick={() => setActiveWaValue(`${activeWaValue} ${tok}`)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                    >
                      {tok}
                    </button>
                  ))}
                </div>
              </div>

              <Textarea
                label="Isi Template Pesan"
                rows={5}
                value={activeWaValue}
                onChange={(e) => setActiveWaValue(e.target.value)}
                required
              />

              <div>
                <p className="text-xs font-semibold text-slate-700 mb-1.5">
                  Pratinjau Pesan (Contoh Terisi Otomatis)
                </p>
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                  {waPreviewText}
                </div>
              </div>

              <div className="flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                <span>Status Integrasi: Aktif via wa.me 1-Klik (Gratis &amp; Tanpa API Key Pihak Ketiga)</span>
              </div>
            </div>
          </div>
        )}

        {/* TAB 1: UMUM & PERIODE */}
        {activeTab === 'umum' && (
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-4">
              <h2 className="text-base font-bold text-slate-900">Periode Aktif Default Tenant</h2>
              <p className="text-xs text-slate-500">
                Periode aktif ditampilkan pada top bar dan digunakan sebagai default saat pembuatan kontrak
                baru.
              </p>
              <div className="flex flex-wrap items-end gap-2.5 max-w-xl">
                <div className="flex-1 min-w-[240px]">
                  <Select
                    label="Periode Aktif Saat Ini"
                    tone="tinted"
                    placeholder="-- Pilih periode --"
                    value={activePeriodId}
                    onChange={(e) => setActivePeriodId(e.target.value)}
                    options={tenantPeriods.map((p) => ({
                      value: p.id,
                      label: `${p.name} (${p.code})`,
                    }))}
                  />
                </div>
                <Button type="button" size="md" onClick={() => setPeriodModal(true)}>
                  <Plus className="h-4 w-4" />
                  Tambah Periode
                </Button>
              </div>
            </div>

            {/* Daftar Bank Dropdown Rekening Kolektor */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 border border-blue-200/60">
                    <Landmark className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Daftar Bank Rekening Kolektor
                    </h2>
                    <p className="text-xs text-slate-500">
                      Pilihan dropdown Bank pada form Tambah / Ubah Kolektor (default: BCA, BRI, BNI,
                      Mandiri, SulutGo)
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={savingBank}
                  onClick={() =>
                    persistBankOptions([...DEFAULT_BANK_OPTIONS], 'Daftar bank dikembalikan ke default')
                  }
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Default Bank
                </Button>
              </div>

              <div className="flex flex-wrap gap-2">
                {bankOptions.map((bank) => (
                  <span
                    key={bank}
                    className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50/70 pl-3 pr-2 py-1 text-xs font-semibold text-blue-800"
                  >
                    <span>{bank}</span>
                    <button
                      type="button"
                      disabled={savingBank}
                      onClick={() => handleRemoveBank(bank)}
                      aria-label={`Hapus ${bank}`}
                      className="rounded-full p-0.5 text-blue-500 hover:bg-blue-200/70 hover:text-blue-900 cursor-pointer disabled:opacity-40"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>

              <div className="flex flex-wrap items-end gap-2.5 max-w-md pt-1">
                <div className="flex-1 min-w-[200px]">
                  <Input
                    label="Tambah Nama Bank Baru"
                    tone="tinted"
                    placeholder="Contoh: BSI / CIMB Niaga / Bank Danamon"
                    value={newBankName}
                    onChange={(e) => setNewBankName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddBank();
                      }
                    }}
                  />
                </div>
                <Button
                  type="button"
                  size="md"
                  loading={savingBank}
                  disabled={!newBankName.trim()}
                  onClick={handleAddBank}
                >
                  <Plus className="h-4 w-4" />
                  Tambah Bank
                </Button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Daftar Periode / Musim Arisan</h2>
                  <p className="text-xs text-slate-500">
                    Kelola musim paket (mis. Natal &amp; Tahun Baru, Lebaran) pada tabel{' '}
                    <code>arisan_periods</code>
                  </p>
                </div>
                <Button size="sm" onClick={() => setPeriodModal(true)}>
                  <Plus className="h-4 w-4" />
                  Tambah Periode
                </Button>
              </div>
              <Table>
                <Thead>
                  <Tr>
                    <Th>Kode</Th>
                    <Th>Nama Periode</Th>
                    <Th>Tanggal Mulai</Th>
                    <Th>Target Kirim</Th>
                    <Th>Status</Th>
                    <Th align="right">Aksi</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {tenantPeriods.map((p) => (
                    <Tr key={p.id}>
                      <Td className="font-mono text-xs font-bold text-slate-900">{p.code}</Td>
                      <Td className="font-semibold text-slate-900">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-blue-600" />
                          {p.name}
                        </span>
                      </Td>
                      <Td className="text-xs text-slate-600">{tanggalWIB(p.start_date)}</Td>
                      <Td className="text-xs text-slate-600">{tanggalWIB(p.target_delivery_date)}</Td>
                      <Td>
                        <Badge tone={p.is_active ? 'success' : 'neutral'}>
                          {p.is_active ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </Td>
                      <Td align="right">
                        <Button size="sm" variant="ghost" onClick={() => togglePeriodActive(p)}>
                          {p.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                        </Button>
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </div>
          </div>
        )}

        {/* TAB 3: REWARD KOLEKTOR 7% */}
        {activeTab === 'reward' && (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs max-w-2xl space-y-5">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Kebijakan Reward Kolektor Default
                </h2>
                <p className="text-xs text-slate-500">
                  Perubahan tarif default hanya berlaku untuk kontrak baru; kontrak lama mengunci rate
                  saat dibuat.
                </p>
              </div>
              <Link href="/admin/reward">
                <Button size="sm" variant="outline">
                  Buka Ledger Reward →
                </Button>
              </Link>
            </div>
            <Input
              label="Persentase Komisi Reward Default (%)"
              type="number"
              step="0.1"
              min="0"
              max="50"
              value={rewardRatePct}
              onChange={(e) => setRewardRatePct(e.target.value)}
              hint="Standar Arisan Paket: 7%. Kolektor tertentu dapat diberi tarif khusus di menu Kolektor."
            />
            <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={rewardIncludesLateFee}
                onChange={(e) => setRewardIncludesLateFee(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              Sertakan denda terverifikasi ke dasar hitung reward kolektor (default: nonaktif)
            </label>
          </div>
        )}

        {/* TAB 4: WHATSAPP GATEWAY (All 3 Templates) */}
        {activeTab === 'wa' && (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Semua Template Pesan WhatsApp (wa.me 1-Klik)
              </h2>
              <p className="text-xs text-slate-500">
                Placeholder: {WA_PLACEHOLDERS.join(', ')}
              </p>
            </div>
            <Textarea
              label="1. Template Pengingat Jatuh Tempo"
              rows={3}
              value={waReminder}
              onChange={(e) => setWaReminder(e.target.value)}
              required
            />
            <Textarea
              label="2. Template Pengingat Keterlambatan (Overdue)"
              rows={3}
              value={waOverdue}
              onChange={(e) => setWaOverdue(e.target.value)}
              required
            />
            <Textarea
              label="3. Template Kwitansi Setoran Terverifikasi"
              rows={3}
              value={waReceipt}
              onChange={(e) => setWaReceipt(e.target.value)}
              required
            />
          </div>
        )}

        {/* TAB 5: HAK AKSES / RBAC */}
        {activeTab === 'rbac' && (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Matriks Hak Akses &amp; Isolasi Multi-Tenant (PostgreSQL RLS)
                </h2>
                <p className="text-xs text-slate-500">
                  Hak akses dikunci langsung di level database melalui Row Level Security (RLS) &amp;
                  <code> security_invoker = true</code>.
                </p>
              </div>
              <Link href="/admin/tenant">
                <Button size="sm" variant="outline">
                  Kelola Tenant &amp; Undangan →
                </Button>
              </Link>
            </div>
            <Table>
              <Thead>
                <Tr>
                  <Th>Role</Th>
                  <Th>Cakupan Tenant</Th>
                  <Th>Akses HPP &amp; Margin</Th>
                  <Th>Verifikasi &amp; Pencairan</Th>
                  <Th>Portal Utama</Th>
                </Tr>
              </Thead>
              <Tbody>
                <Tr>
                  <Td className="font-semibold text-slate-900">Super Admin</Td>
                  <Td className="text-xs">Lintas semua tenant</Td>
                  <Td><Badge tone="success">Penuh</Badge></Td>
                  <Td><Badge tone="success">Penuh</Badge></Td>
                  <Td className="font-mono text-xs text-blue-600">/admin/dashboard + /admin/tenant</Td>
                </Tr>
                <Tr>
                  <Td className="font-semibold text-slate-900">Owner</Td>
                  <Td className="text-xs">1 Tenant sendiri</Td>
                  <Td><Badge tone="success">Penuh</Badge></Td>
                  <Td><Badge tone="success">Penuh</Badge></Td>
                  <Td className="font-mono text-xs text-blue-600">/admin/dashboard</Td>
                </Tr>
                <Tr>
                  <Td className="font-semibold text-slate-900">Admin</Td>
                  <Td className="text-xs">1 Tenant sendiri</Td>
                  <Td><Badge tone="success">Penuh</Badge></Td>
                  <Td><Badge tone="success">Penuh</Badge></Td>
                  <Td className="font-mono text-xs text-blue-600">/admin/dashboard</Td>
                </Tr>
                <Tr>
                  <Td className="font-semibold text-slate-900">Kolektor</Td>
                  <Td className="text-xs">Hanya binaan sendiri</Td>
                  <Td><Badge tone="danger">Terkunci (Tidak Terlihat)</Badge></Td>
                  <Td><Badge tone="neutral">Input &amp; Ajukan Saja</Badge></Td>
                  <Td className="font-mono text-xs text-blue-600">/kolektor (Mobile PWA)</Td>
                </Tr>
              </Tbody>
            </Table>
          </div>
        )}
      </form>

      {/* Sticky Bottom Save Bar (Pengaturan-Sistim.jpeg) */}
      <div className="fixed bottom-0 right-0 left-0 lg:left-60 z-20 border-t border-slate-200/80 bg-white/95 px-6 py-3 backdrop-blur flex items-center justify-end gap-2.5">
        <Button variant="outline" size="md" onClick={handleRevertSaved} disabled={saving}>
          Batal
        </Button>
        <Button size="md" loading={saving} onClick={() => handleSaveSettings()}>
          Simpan Pengaturan
        </Button>
      </div>

      {/* Modal Tambah Periode */}
      <Modal
        open={periodModal}
        onClose={() => !savingPer && setPeriodModal(false)}
        title="Tambah Periode / Musim Arisan"
        subtitle="Opsi periode baru otomatis tersedia pada dropdown Periode Aktif."
        headerTone="primary"
        footer={
          <>
            <Button variant="outline" onClick={() => setPeriodModal(false)} disabled={savingPer}>
              Batal
            </Button>
            <Button type="submit" form="form-period" loading={savingPer}>
              Simpan Periode
            </Button>
          </>
        }
      >
        <form id="form-period" onSubmit={handleCreatePeriod} className="space-y-3.5">
          <Input
            label="Kode Periode"
            tone="tinted"
            required
            placeholder="LEBARAN-2027"
            value={perCode}
            onChange={(e) => setPerCode(e.target.value)}
          />
          <Input
            label="Nama Periode"
            tone="tinted"
            required
            placeholder="Paket Lebaran 2027"
            value={perName}
            onChange={(e) => setPerName(e.target.value)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Tanggal Mulai"
              tone="tinted"
              type="date"
              required
              value={perStart}
              onChange={(e) => setPerStart(e.target.value)}
            />
            <Input
              label="Target Tanggal Kirim"
              tone="tinted"
              type="date"
              value={perDelivery}
              onChange={(e) => setPerDelivery(e.target.value)}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
