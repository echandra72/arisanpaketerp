'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Award,
  Calendar,
  Check,
  Edit3,
  Landmark,
  MessageCircle,
  Plus,
  RotateCcw,
  Settings,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fetchAppSettings, fetchArisanPeriods, fetchTenants } from '@/lib/queries';
import { tanggalWIB, todayWibIso } from '@/lib/format';
import {
  fillWaTemplate,
  formatWaToken,
  normalizeWaVariableKey,
  parseWaCustomVariables,
  parseWaHiddenSystemVars,
  WA_SYSTEM_VAR_KEYS,
  WA_SYSTEM_VARIABLES,
  type WaCustomVariable,
} from '@/lib/wa';
import { DEFAULT_BANK_OPTIONS, LATE_FEE_TYPE_LABELS } from '@/lib/constants';
import type { AppSettings, ArisanPeriod, Json, LateFeeType, Tenant } from '@/lib/types';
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

const WA_CATEGORY_LABELS: Record<'konsumen' | 'tagihan' | 'kwitansi' | 'usaha', string> = {
  konsumen: 'Konsumen & Kontrak',
  tagihan: 'Tagihan & Denda',
  kwitansi: 'Kwitansi Setoran',
  usaha: 'Kolektor & Usaha',
};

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
    title: 'Petunjuk Pemakaian — Reward Kolektor',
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
    title: 'Petunjuk Pemakaian — WhatsApp Gateway & Kelola Variabel',
    summary:
      'Kelola seluruh redaksi pesan WhatsApp penagihan & kwitansi serta tambah/kurangkan variabel sistem maupun variabel kustom tenant.',
    steps: [
      'Sunting 3 template pesan sesuai bahasa usaha Anda: (1) Pengingat Jatuh Tempo, (2) Pengingat Keterlambatan/Overdue, dan (3) Kwitansi Setoran Terverifikasi.',
      'Klik tombol "Kelola Variabel (+/-)" untuk menambah atau mengurangi (menyembunyikan) 17 variabel sistem otomatis seperti {no_kontrak}, {tenor}, {nominal_denda}, {sisa_tagihan}, atau {nama_tenant}.',
      'Buat Variabel Kustom Anda sendiri (mis. {rekening_transfer} = "BCA 123456 a.n. Usaha" atau {alamat_kantor}) — variabel kustom otomatis muncul sebagai chip hijau yang tinggal diklik untuk disisipkan ke pesan.',
      'Periksa hasil di kotak Pratinjau Pesan, lalu klik "Simpan Pengaturan" agar perubahan template langsung berlaku di Web Admin dan Mobile PWA Kolektor.',
    ],
    note: 'Penambahan/pengurangan variabel tersimpan otomatis ke database tenant secara real-time. Pengiriman WA menggunakan tautan resmi wa.me (gratis tanpa biaya gateway pihak ketiga).',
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
  const [waCustomVars, setWaCustomVars] = React.useState<WaCustomVariable[]>([]);
  const [waHiddenSystemVars, setWaHiddenSystemVars] = React.useState<string[]>([]);
  const [savingWaVars, setSavingWaVars] = React.useState(false);
  const [varModalOpen, setVarModalOpen] = React.useState(false);
  const [editingCustomKey, setEditingCustomKey] = React.useState<string | null>(null);
  const [customKeyInput, setCustomKeyInput] = React.useState('');
  const [customLabelInput, setCustomLabelInput] = React.useState('');
  const [customValueInput, setCustomValueInput] = React.useState('');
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
    setWaCustomVars(parseWaCustomVariables(s.wa_custom_variables));
    setWaHiddenSystemVars(parseWaHiddenSystemVars(s.wa_hidden_system_vars));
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
        } else {
          if (Array.isArray(target.bank_options) && target.bank_options.length > 0) {
            setBankOptions(target.bank_options);
          }
          setWaCustomVars(parseWaCustomVariables(target.wa_custom_variables));
          setWaHiddenSystemVars(parseWaHiddenSystemVars(target.wa_hidden_system_vars));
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

  // Persist kelola variabel WhatsApp (tambah / kurangkan sistem & kustom) langsung ke app_settings
  const persistWaVariables = async (
    nextCustom: WaCustomVariable[],
    nextHidden: string[],
    successMsg: string
  ) => {
    if (!selectedTenantId) return;
    setSavingWaVars(true);
    try {
      const supabase = createClient();
      const customJson = nextCustom as unknown as NonNullable<Json>;
      const { error: updErr } = await supabase
        .from('app_settings')
        .update({
          wa_custom_variables: customJson,
          wa_hidden_system_vars: nextHidden,
        })
        .eq('tenant_id', selectedTenantId);
      if (updErr) throw new Error(updErr.message);
      setWaCustomVars(nextCustom);
      setWaHiddenSystemVars(nextHidden);
      setSettingsList((prev) =>
        prev.map((s) =>
          s.tenant_id === selectedTenantId
            ? {
                ...s,
                wa_custom_variables: customJson,
                wa_hidden_system_vars: nextHidden,
              }
            : s
        )
      );
      toast.success(successMsg);
    } catch (err) {
      toast.error(
        'Gagal menyimpan variabel WA',
        err instanceof Error ? err.message : 'Terjadi kesalahan.'
      );
    } finally {
      setSavingWaVars(false);
    }
  };

  const handleToggleSystemVar = async (key: string) => {
    const isHidden = waHiddenSystemVars.includes(key);
    const nextHidden = isHidden
      ? waHiddenSystemVars.filter((k) => k !== key)
      : [...waHiddenSystemVars, key];
    const token = formatWaToken(key);
    await persistWaVariables(
      waCustomVars,
      nextHidden,
      isHidden ? `Variabel ${token} ditambahkan ke daftar aktif` : `Variabel ${token} dikurangkan dari daftar aktif`
    );
  };

  const handleRestoreAllSystemVars = async () => {
    await persistWaVariables(waCustomVars, [], 'Semua 17 variabel sistem diaktifkan kembali');
  };

  const resetCustomVarForm = () => {
    setEditingCustomKey(null);
    setCustomKeyInput('');
    setCustomLabelInput('');
    setCustomValueInput('');
  };

  const handleSaveCustomVar = async () => {
    const cleanKey = normalizeWaVariableKey(customKeyInput);
    const cleanLabel = customLabelInput.trim() || cleanKey;
    const cleanValue = customValueInput.trim();

    if (!cleanKey) {
      toast.error('Kode variabel tidak valid', 'Gunakan huruf, angka, atau garis bawah (mis. rekening_transfer).');
      return;
    }
    if (WA_SYSTEM_VAR_KEYS.has(cleanKey)) {
      toast.error(
        'Kode bentrok dengan variabel sistem',
        `{${cleanKey}} adalah variabel bawaan sistem. Gunakan nama lain.`
      );
      return;
    }
    if (!cleanValue) {
      toast.error('Nilai variabel wajib diisi', 'Masukkan teks yang akan menggantikan variabel ini di pesan WA.');
      return;
    }

    const existsOther = waCustomVars.some(
      (v) => v.key === cleanKey && v.key !== editingCustomKey
    );
    if (existsOther) {
      toast.error('Variabel sudah ada', `Variabel {${cleanKey}} sudah terdaftar.`);
      return;
    }

    const nextCustom: WaCustomVariable[] = editingCustomKey
      ? waCustomVars.map((v) =>
          v.key === editingCustomKey
            ? { key: cleanKey, label: cleanLabel, value: cleanValue }
            : v
        )
      : [...waCustomVars, { key: cleanKey, label: cleanLabel, value: cleanValue }];

    await persistWaVariables(
      nextCustom,
      waHiddenSystemVars,
      editingCustomKey
        ? `Variabel kustom {${cleanKey}} diperbarui`
        : `Variabel kustom {${cleanKey}} ditambahkan`
    );
    resetCustomVarForm();
  };

  const handleDeleteCustomVar = async (key: string) => {
    const nextCustom = waCustomVars.filter((v) => v.key !== key);
    if (editingCustomKey === key) resetCustomVarForm();
    await persistWaVariables(
      nextCustom,
      waHiddenSystemVars,
      `Variabel kustom {${key}} dihapus`
    );
  };

  const handleStartEditCustomVar = (cv: WaCustomVariable) => {
    setEditingCustomKey(cv.key);
    setCustomKeyInput(cv.key);
    setCustomLabelInput(cv.label);
    setCustomValueInput(cv.value);
  };

  const activeSystemVars = React.useMemo(
    () => WA_SYSTEM_VARIABLES.filter((v) => !waHiddenSystemVars.includes(v.key)),
    [waHiddenSystemVars]
  );

  const hiddenSystemVarsList = React.useMemo(
    () => WA_SYSTEM_VARIABLES.filter((v) => waHiddenSystemVars.includes(v.key)),
    [waHiddenSystemVars]
  );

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
          wa_custom_variables: waCustomVars as unknown as NonNullable<Json>,
          wa_hidden_system_vars: waHiddenSystemVars,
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

  const activePeriodObj = tenantPeriods.find((p) => p.id === activePeriodId) ?? tenantPeriods[0];
  const activeTenantName = tenantNameMap.get(selectedTenantId) ?? 'Arisan Paket Berkah';

  const waPreviewText = fillWaTemplate({
    phone: '081244559988',
    template: activeWaValue,
    namaKonsumen: 'Ibu Maria Kalengkongan',
    noKontrak: 'KTR-2026-00001',
    cicilanKe: 9,
    tenor: 12,
    namaPaket: 'Paket Keluarga Natal',
    periode: activePeriodObj?.name ?? 'Natal 2026 & Tahun Baru 2027',
    nominalTagihan: 150000,
    nominalDenda: 10000,
    jatuhTempo: todayWibIso(),
    hariTelat: 5,
    totalTagihan: 160000,
    namaKolektor: 'Ibu Rina',
    noHpKolektor: '0812-4455-9988',
    namaTenant: activeTenantName,
    noKwitansi: 'PAY-2026-000012',
    nominalBayar: 150000,
    sisaTagihan: 450000,
    customVariables: waCustomVars,
  });

  const insertWaToken = (token: string) => {
    const trimmed = activeWaValue.trimEnd();
    setActiveWaValue(trimmed ? `${trimmed} ${token}` : token);
  };

  const renderActiveVariableChips = (onPickToken: (token: string) => void) => (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-semibold text-slate-500">
          Variabel Aktif ({activeSystemVars.length + waCustomVars.length}) — klik untuk sisipkan:
        </p>
        <button
          type="button"
          onClick={() => setVarModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/80 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 transition-colors cursor-pointer"
        >
          <SlidersHorizontal className="h-3 w-3" />
          Kelola Variabel (+/-)
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {activeSystemVars.map((v) => (
          <span
            key={v.key}
            className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50/70 transition-colors"
          >
            <button
              type="button"
              title={`${v.label} (contoh: ${v.sampleValue}) — klik untuk sisipkan`}
              onClick={() => onPickToken(v.token)}
              className="px-2 py-1 font-mono text-[11px] hover:text-blue-700 cursor-pointer"
            >
              {v.token}
            </button>
            <button
              type="button"
              disabled={savingWaVars}
              title={`Kurangkan / sembunyikan ${v.token} dari daftar aktif`}
              aria-label={`Kurangkan variabel ${v.token}`}
              onClick={() => void handleToggleSystemVar(v.key)}
              className="pr-1.5 pl-0.5 py-1 text-slate-400 hover:text-rose-600 cursor-pointer disabled:opacity-40"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}

        {waCustomVars.map((cv) => {
          const tok = `{${cv.key}}`;
          return (
            <span
              key={cv.key}
              className="inline-flex items-center rounded-lg border border-emerald-200 bg-emerald-50/80 text-emerald-800 hover:border-emerald-400 hover:bg-emerald-100/70 transition-colors"
            >
              <button
                type="button"
                title={`Kustom: ${cv.label} = "${cv.value}" — klik untuk sisipkan`}
                onClick={() => onPickToken(tok)}
                className="inline-flex items-center gap-1 px-2 py-1 font-mono text-[11px] font-semibold cursor-pointer"
              >
                <Sparkles className="h-3 w-3 text-emerald-600 shrink-0" />
                <span>{tok}</span>
              </button>
              <button
                type="button"
                disabled={savingWaVars}
                title={`Hapus variabel kustom ${tok}`}
                aria-label={`Hapus variabel kustom ${tok}`}
                onClick={() => void handleDeleteCustomVar(cv.key)}
                className="pr-1.5 pl-0.5 py-1 text-emerald-600/70 hover:text-rose-600 cursor-pointer disabled:opacity-40"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          );
        })}

        {activeSystemVars.length === 0 && waCustomVars.length === 0 && (
          <p className="text-xs text-slate-400 italic">
            Semua variabel disembunyikan. Klik &quot;Kelola Variabel (+/-)&quot; untuk menambahkan kembali.
          </p>
        )}
      </div>

      {hiddenSystemVarsList.length > 0 && (
        <p className="text-[10.5px] text-slate-400">
          {hiddenSystemVarsList.length} variabel sistem sedang dikurangkan/disembunyikan — klik{' '}
          <button
            type="button"
            onClick={() => setVarModalOpen(true)}
            className="font-semibold text-blue-600 hover:underline cursor-pointer"
          >
            Kelola Variabel (+/-)
          </button>{' '}
          untuk mengaktifkan kembali.
        </p>
      )}
    </div>
  );

  const renderWaVariableManagerBody = () => {
    const normalizedPreview = normalizeWaVariableKey(customKeyInput);
    const categories: ('konsumen' | 'tagihan' | 'kwitansi' | 'usaha')[] = [
      'konsumen',
      'tagihan',
      'kwitansi',
      'usaha',
    ];
    const quickPresets: WaCustomVariable[] = [
      {
        key: 'rekening_transfer',
        label: 'Rekening Transfer',
        value: `BCA 1234567890 a.n. ${activeTenantName}`,
      },
      {
        key: 'alamat_kantor',
        label: 'Alamat Kantor / Toko',
        value: 'Jl. Sam Ratulangi No. 10, Manado',
      },
      {
        key: 'jam_layanan',
        label: 'Jam Layanan Admin',
        value: 'Senin–Sabtu pukul 08.00–17.00',
      },
    ];

    return (
      <div className="space-y-5">
        {/* Bagian 1: Variabel Sistem Otomatis (+/-) */}
        <div className="rounded-xl border border-blue-200/80 bg-blue-50/30 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                1. Variabel Sistem Otomatis ({activeSystemVars.length}/{WA_SYSTEM_VARIABLES.length} Aktif)
              </h3>
              <p className="text-xs text-slate-500">
                Klik chip untuk <strong>menambah (+)</strong> atau <strong>mengurangkan (×)</strong> variabel dari daftar cepat template.
              </p>
            </div>
            {hiddenSystemVarsList.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={savingWaVars}
                onClick={() => void handleRestoreAllSystemVars()}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Aktifkan Semua
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {categories.map((cat) => {
              const items = WA_SYSTEM_VARIABLES.filter((v) => v.category === cat);
              return (
                <div
                  key={cat}
                  className="rounded-xl border border-slate-200/80 bg-white p-3 space-y-2"
                >
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    {WA_CATEGORY_LABELS[cat]}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {items.map((v) => {
                      const active = !waHiddenSystemVars.includes(v.key);
                      return (
                        <button
                          key={v.key}
                          type="button"
                          disabled={savingWaVars}
                          title={`${v.label} (contoh: ${v.sampleValue})`}
                          onClick={() => void handleToggleSystemVar(v.key)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-mono transition-colors cursor-pointer disabled:opacity-50 ${
                            active
                              ? 'border-blue-300 bg-blue-50 text-blue-800 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-700'
                              : 'border-dashed border-slate-300 bg-slate-50 text-slate-400 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700'
                          }`}
                        >
                          {active ? (
                            <Check className="h-3 w-3 text-blue-600 shrink-0" />
                          ) : (
                            <Plus className="h-3 w-3 text-slate-400 shrink-0" />
                          )}
                          <span>{v.token}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bagian 2: Variabel Kustom Tenant (Tambah / Ubah / Hapus) */}
        <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/30 p-4 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-emerald-600" />
                <span>2. Variabel Kustom Usaha / Tenant ({waCustomVars.length})</span>
              </h3>
              <p className="text-xs text-slate-500">
                Tambahkan variabel teks tetap sendiri (mis. nomor rekening transfer, alamat toko, atau kontak admin).
              </p>
            </div>
            {editingCustomKey && (
              <Button type="button" size="sm" variant="ghost" onClick={resetCustomVarForm}>
                Batal Ubah
              </Button>
            )}
          </div>

          {/* Preset cepat 1-klik bila belum ditambahkan */}
          {quickPresets.some((p) => !waCustomVars.some((cv) => cv.key === p.key)) && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500">Contoh cepat:</span>
              {quickPresets
                .filter((p) => !waCustomVars.some((cv) => cv.key === p.key))
                .map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => {
                      setEditingCustomKey(null);
                      setCustomKeyInput(p.key);
                      setCustomLabelInput(p.label);
                      setCustomValueInput(p.value);
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100/70 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    {`{${p.key}}`}
                  </button>
                ))}
            </div>
          )}

          {/* Form Tambah / Ubah Variabel Kustom */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end bg-white rounded-xl border border-emerald-200/70 p-3.5">
            <div className="sm:col-span-4">
              <Input
                label="Kode Variabel"
                tone="tinted"
                placeholder="rekening_transfer"
                value={customKeyInput}
                onChange={(e) => setCustomKeyInput(e.target.value)}
                hint={
                  normalizedPreview
                    ? `Token: {${normalizedPreview}}`
                    : 'Huruf kecil, angka & garis bawah'
                }
              />
            </div>
            <div className="sm:col-span-3">
              <Input
                label="Label Singkat"
                tone="tinted"
                placeholder="Rekening Transfer"
                value={customLabelInput}
                onChange={(e) => setCustomLabelInput(e.target.value)}
                hint="Nama deskriptif"
              />
            </div>
            <div className="sm:col-span-5">
              <Input
                label="Nilai Teks Pengganti"
                tone="tinted"
                placeholder="BCA 1234567890 a.n. Chezy Paket"
                value={customValueInput}
                onChange={(e) => setCustomValueInput(e.target.value)}
                hint="Teks otomatis di pesan WA"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSaveCustomVar();
                  }
                }}
              />
            </div>
            <div className="sm:col-span-12 flex justify-end gap-2 pt-1">
              {editingCustomKey && (
                <Button type="button" size="sm" variant="outline" onClick={resetCustomVarForm}>
                  Batal
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                loading={savingWaVars}
                disabled={!normalizedPreview || !customValueInput.trim()}
                onClick={() => void handleSaveCustomVar()}
              >
                <Plus className="h-3.5 w-3.5" />
                {editingCustomKey ? 'Simpan Perubahan Variabel' : 'Tambah Variabel Kustom'}
              </Button>
            </div>
          </div>

          {/* Daftar Variabel Kustom Tersimpan */}
          {waCustomVars.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-2">
              Belum ada variabel kustom. Isi form di atas atau klik salah satu contoh cepat untuk menambahkan.
            </p>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <Table>
                <Thead>
                  <Tr>
                    <Th>Token</Th>
                    <Th>Label</Th>
                    <Th>Isi Nilai di Pesan WA</Th>
                    <Th align="right">Aksi</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {waCustomVars.map((cv) => (
                    <Tr key={cv.key}>
                      <Td className="font-mono text-xs font-bold text-emerald-700 whitespace-nowrap">
                        {`{${cv.key}}`}
                      </Td>
                      <Td className="text-xs font-semibold text-slate-800">{cv.label}</Td>
                      <Td className="text-xs text-slate-600">{cv.value}</Td>
                      <Td align="right" className="whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Ubah variabel"
                            onClick={() => handleStartEditCustomVar(cv)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Hapus variabel"
                            disabled={savingWaVars}
                            onClick={() => void handleDeleteCustomVar(cv.key)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-rose-600 hover:border-rose-300 hover:bg-rose-50 cursor-pointer disabled:opacity-40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </div>
          )}
        </div>
      </div>
    );
  };

  if (loading) return <Spinner label="Memuat pengaturan sistem..." />;
  if (error) return <ErrorBanner message={error} onRetry={() => void load(false)} />;

  const tabItems: { id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'umum', label: 'Umum & Periode', icon: Settings },
    { id: 'denda', label: 'Denda & Keterlambatan', icon: AlertTriangle },
    { id: 'reward', label: 'Reward Kolektor', icon: Award },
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

              {/* Card 2: Konfigurasi Reward Kolektor */}
              <div className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-xs space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Konfigurasi Reward Kolektor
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

              {renderActiveVariableChips(insertWaToken)}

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

        {/* TAB 4: WHATSAPP GATEWAY (Kelola Variabel +/- & Semua Template) */}
        {activeTab === 'wa' && (
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 border border-blue-200/60">
                    <SlidersHorizontal className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Kelola Variabel Template WhatsApp (Tambah / Kurang)
                    </h2>
                    <p className="text-xs text-slate-500">
                      Aktifkan atau kurangkan 17 variabel sistem otomatis serta tambah/ubah/hapus variabel kustom milik tenant ini.
                    </p>
                  </div>
                </div>
                <Badge tone="success">Tersimpan Otomatis</Badge>
              </div>

              {renderWaVariableManagerBody()}
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Semua Template Pesan WhatsApp (wa.me 1-Klik)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Pilih target template di bawah lalu klik chip variabel untuk menyisipkan otomatis.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'reminder', label: '1. Jatuh Tempo' },
                      { id: 'overdue', label: '2. Overdue' },
                      { id: 'receipt', label: '3. Kwitansi' },
                    ] as { id: WaTemplateKey; label: string }[]
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedWaKey(t.id)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                        selectedWaKey === t.id
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {renderActiveVariableChips(insertWaToken)}

              <Textarea
                label="1. Template Pengingat Jatuh Tempo"
                rows={3}
                value={waReminder}
                onFocus={() => setSelectedWaKey('reminder')}
                onChange={(e) => setWaReminder(e.target.value)}
                required
              />
              <Textarea
                label="2. Template Pengingat Keterlambatan (Overdue)"
                rows={3}
                value={waOverdue}
                onFocus={() => setSelectedWaKey('overdue')}
                onChange={(e) => setWaOverdue(e.target.value)}
                required
              />
              <Textarea
                label="3. Template Kwitansi Setoran Terverifikasi"
                rows={3}
                value={waReceipt}
                onFocus={() => setSelectedWaKey('receipt')}
                onChange={(e) => setWaReceipt(e.target.value)}
                required
              />

              <div>
                <p className="text-xs font-semibold text-slate-700 mb-1.5">
                  Pratinjau Pesan Aktif (
                  {selectedWaKey === 'reminder'
                    ? 'Pengingat Jatuh Tempo'
                    : selectedWaKey === 'overdue'
                      ? 'Pengingat Keterlambatan'
                      : 'Kwitansi Setoran'}
                  )
                </p>
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                  {waPreviewText}
                </div>
              </div>
            </div>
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

      {/* Modal Kelola Variabel Template WhatsApp (+/-) */}
      <Modal
        open={varModalOpen}
        onClose={() => {
          if (!savingWaVars) {
            setVarModalOpen(false);
            resetCustomVarForm();
          }
        }}
        title="Kelola Variabel Template WhatsApp"
        subtitle="Tambah / kurangkan variabel sistem otomatis dan buat variabel kustom tenant."
        headerTone="primary"
        maxWidth="xl"
        footer={
          <Button
            type="button"
            onClick={() => {
              setVarModalOpen(false);
              resetCustomVarForm();
            }}
          >
            Selesai
          </Button>
        }
      >
        {renderWaVariableManagerBody()}
      </Modal>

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
