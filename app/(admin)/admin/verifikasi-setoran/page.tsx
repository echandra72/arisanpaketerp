'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileImage,
  History,
  RotateCcw,
  Search,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchAppSettings,
  fetchCollectorRewardSummaries,
  fetchPayments,
  fetchSubscriptionOverviews,
} from '@/lib/queries';
import { rejectPaymentRpc, reversePaymentRpc, verifyPaymentRpc } from '@/lib/rpc';
import { getSignedProofUrl } from '@/lib/storage';
import { exportToCsv, persenDariRasio, rupiah, tanggalJamWIB, todayWibIso } from '@/lib/format';
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from '@/lib/constants';
import type {
  AppSettings,
  Payment,
  PaymentMethod,
  PaymentStatus,
  VCollectorRewardSummary,
  VerifyPaymentResult,
  VSubscriptionOverview,
} from '@/lib/types';
import {
  Button,
  ConfirmDialog,
  ErrorBanner,
  Input,
  Modal,
  Pagination,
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
import { TenantBadge, useAdminTenant } from '@/components/AdminShell';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { SlideOverDrawer } from '@/components/SlideOverDrawer';
import { useSupabaseRealtime } from '@/lib/useRealtime';

/**
 * Verifikasi Setoran Kolektor Cicilan (/admin/verifikasi-setoran)
 * Selaras Verifikasi_Strn.jpeg — 4 tinted KPI cards, checkbox batch verify, & Right Inspector Panel
 * Sumber data: payments, v_subscription_overview, v_collector_reward_summary, app_settings, Signed URL 'payment-proofs'
 * Tulis: HANYA via RPC (rpc_verify_payment, rpc_reject_payment, rpc_reverse_payment)
 */
export default function AdminVerifikasiSetoranPage() {
  const toast = useToast();
  const { isSuperAdmin, selectedTenantId, getTenantName, openComposeMessage } = useAdminTenant();

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [payments, setPayments] = React.useState<Payment[]>([]);
  const [subMap, setSubMap] = React.useState<Map<string, VSubscriptionOverview>>(new Map());
  const [rewards, setRewards] = React.useState<VCollectorRewardSummary[]>([]);
  const [settingsMap, setSettingsMap] = React.useState<Map<string, AppSettings>>(new Map());

  // Filters & Pagination
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all' | PaymentStatus>('pending');
  const [methodFilter, setMethodFilter] = React.useState<'all' | PaymentMethod>('all');
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(10);
  const [checkedIds, setCheckedIds] = React.useState<Set<string>>(new Set());

  // Floating Slide-Over Inspector Panel (tertutup default agar tabel selalu 100% lebar monitor)
  const [selectedPaymentId, setSelectedPaymentId] = React.useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = React.useState(false);
  const [showGuide, setShowGuide] = React.useState(false);
  const [proofPreview, setProofPreview] = React.useState<{
    loading: boolean;
    url: string | null;
    isPdf: boolean;
    error: string | null;
  }>({ loading: false, url: null, isPdf: false, error: null });
  const [zoomModalOpen, setZoomModalOpen] = React.useState(false);

  // Verify options & dialogs
  const [verifyTarget, setVerifyTarget] = React.useState<Payment | null>(null);
  const [waiveLateFee, setWaiveLateFee] = React.useState(false);
  const [waiveReason, setWaiveReason] = React.useState('');
  const [allowExcess, setAllowExcess] = React.useState(false);
  const [actionLoading, setActionLoading] = React.useState(false);
  const [lastVerifyResult, setLastVerifyResult] = React.useState<VerifyPaymentResult | null>(null);

  // Batch Verify dialog
  const [batchConfirmOpen, setBatchConfirmOpen] = React.useState(false);
  const [batchProcessing, setBatchProcessing] = React.useState(false);

  // Reject dialog
  const [rejectTarget, setRejectTarget] = React.useState<Payment | null>(null);
  const [rejectReason, setRejectReason] = React.useState('');

  // Reverse dialog
  const [reverseTarget, setReverseTarget] = React.useState<Payment | null>(null);
  const [reverseReason, setReverseReason] = React.useState('');

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [payList, subList, rewList, settList] = await Promise.all([
        fetchPayments(supabase),
        fetchSubscriptionOverviews(supabase),
        fetchCollectorRewardSummaries(supabase),
        fetchAppSettings(supabase),
      ]);
      setPayments(payList);
      setRewards(rewList);
      const sMap = new Map<string, AppSettings>();
      for (const st of settList) sMap.set(st.tenant_id, st);
      setSettingsMap(sMap);
      const map = new Map<string, VSubscriptionOverview>();
      for (const s of subList) {
        if (s.subscription_id) map.set(s.subscription_id, s);
      }
      setSubMap(map);
      setSelectedPaymentId((prev) => {
        if (prev && payList.some((p) => p.id === prev)) return prev;
        return payList.find((p) => p.status === 'pending')?.id ?? payList[0]?.id ?? null;
      });
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat antrian setoran.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(
    ['payments', 'subscriptions', 'installments', 'collector_reward_entries', 'app_settings'],
    () => {
      void load(true);
    }
  );

  React.useEffect(() => {
    setPage(1);
  }, [search, statusFilter, methodFilter, selectedTenantId, pageSize]);

  // Bersihkan pilihan Verifikasi Massal setiap ganti tenant agar tidak salah verifikasi lintas-tenant
  React.useEffect(() => {
    setCheckedIds(new Set());
  }, [selectedTenantId]);

  const scopedPayments = React.useMemo(
    () => (selectedTenantId ? payments.filter((p) => p.tenant_id === selectedTenantId) : payments),
    [payments, selectedTenantId]
  );

  const scopedRewards = React.useMemo(
    () => (selectedTenantId ? rewards.filter((r) => r.tenant_id === selectedTenantId) : rewards),
    [rewards, selectedTenantId]
  );

  const selectedPayment = React.useMemo(
    () => scopedPayments.find((p) => p.id === selectedPaymentId) ?? scopedPayments[0] ?? null,
    [scopedPayments, selectedPaymentId]
  );

  // Automatically fetch Signed URL (60s) when selected payment changes
  React.useEffect(() => {
    let cancelled = false;
    const proofPath = selectedPayment?.proof_path;
    if (!proofPath || !inspectorOpen) {
      setProofPreview({ loading: false, url: null, isPdf: false, error: null });
      return;
    }
    setProofPreview({
      loading: true,
      url: null,
      isPdf: proofPath.toLowerCase().endsWith('.pdf'),
      error: null,
    });
    const supabase = createClient();
    getSignedProofUrl(supabase, proofPath, 60)
      .then((signedUrl) => {
        if (!cancelled) {
          setProofPreview({
            loading: false,
            url: signedUrl,
            isPdf: proofPath.toLowerCase().endsWith('.pdf'),
            error: null,
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setProofPreview({
            loading: false,
            url: null,
            isPdf: false,
            error: err instanceof Error ? err.message : 'Gagal memuat bukti transfer.',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPayment?.id, selectedPayment?.proof_path, inspectorOpen]);

  // KPI Aggregates (ter-scope per tenant jika Super Admin memilih 1 tenant)
  const pendingList = scopedPayments.filter((p) => p.status === 'pending');
  const pendingTotal = pendingList.reduce((s, p) => s + p.amount, 0);
  const verifiedList = scopedPayments.filter((p) => p.status === 'verified');
  const verifiedTotal = verifiedList.reduce((s, p) => s + p.amount, 0);
  const todayIso = todayWibIso();
  const todayPayments = scopedPayments.filter((p) => {
    const d = new Date(p.paid_at);
    const iso = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
    return iso === todayIso && (p.status === 'pending' || p.status === 'verified');
  });
  const todayTotal = todayPayments.reduce((s, p) => s + p.amount, 0);
  const todayCollectorsCount = new Set(todayPayments.map((p) => p.collector_id)).size;
  const totalRewardConfirmed = scopedRewards.reduce((s, r) => s + (r.total_credited_reward ?? 0), 0);
  const activeSettings = selectedTenantId
    ? settingsMap.get(selectedTenantId)
    : Array.from(settingsMap.values())[0];
  const defaultRewardRate = activeSettings?.default_reward_rate ?? 0.07;

  // Filtered list
  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedPayments.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (methodFilter !== 'all' && p.payment_method !== methodFilter) return false;
      if (q) {
        const sub = subMap.get(p.subscription_id);
        const tName = getTenantName(p.tenant_id);
        const hay = `${p.receipt_number} ${tName} ${sub?.consumer_name ?? ''} ${sub?.contract_number ?? ''} ${sub?.collector_name ?? ''} ${sub?.package_name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedPayments, statusFilter, methodFilter, search, subMap, getTenantName]);

  const paged = React.useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  // Selected pending items for Batch Verify (strictly within active tenant scope)
  const checkedPendingPayments = React.useMemo(
    () => scopedPayments.filter((p) => p.status === 'pending' && checkedIds.has(p.id)),
    [scopedPayments, checkedIds]
  );

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const pendingOnPage = paged.filter((p) => p.status === 'pending');
  const allPendingPageChecked =
    pendingOnPage.length > 0 && pendingOnPage.every((p) => checkedIds.has(p.id));

  const toggleCheckAllPendingPage = () => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (allPendingPageChecked) {
        for (const p of pendingOnPage) next.delete(p.id);
      } else {
        for (const p of pendingOnPage) next.add(p.id);
      }
      return next;
    });
  };

  const openVerifyConfirm = (p: Payment) => {
    setVerifyTarget(p);
    setWaiveLateFee(false);
    setWaiveReason('');
    setAllowExcess(false);
  };

  const handleVerify = async () => {
    if (!verifyTarget) return;
    setActionLoading(true);
    try {
      const supabase = createClient();
      const res = await verifyPaymentRpc(supabase, {
        p_payment_id: verifyTarget.id,
        p_waive_late_fee: waiveLateFee,
        p_waive_reason: waiveLateFee ? waiveReason.trim() || undefined : undefined,
        p_allow_excess_as_credit: allowExcess,
      });
      setLastVerifyResult(res);
      setVerifyTarget(null);
      setCheckedIds((prev) => {
        const next = new Set(prev);
        next.delete(verifyTarget.id);
        return next;
      });
      toast.success(
        `Setoran ${res.receipt_number} terverifikasi!`,
        `Pokok ${rupiah(res.principal_allocated)}, Denda ${rupiah(res.late_fee_allocated)}, Reward +${rupiah(res.reward_credited)}.`
      );
      await load();
    } catch (err) {
      toast.error('Verifikasi gagal', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleBatchVerify = async () => {
    if (checkedPendingPayments.length === 0) return;
    setBatchProcessing(true);
    const supabase = createClient();
    let okCount = 0;
    let failCount = 0;
    let totalRewardAdded = 0;
    for (const p of checkedPendingPayments) {
      try {
        const res = await verifyPaymentRpc(supabase, { p_payment_id: p.id });
        okCount += 1;
        totalRewardAdded += res.reward_credited;
      } catch {
        failCount += 1;
      }
    }
    setBatchProcessing(false);
    setBatchConfirmOpen(false);
    setCheckedIds(new Set());
    if (okCount > 0) {
      toast.success(
        `Verifikasi massal selesai (${okCount} berhasil${failCount > 0 ? `, ${failCount} gagal` : ''})`,
        `Total reward dikreditkan: +${rupiah(totalRewardAdded)}.`
      );
    } else {
      toast.error('Verifikasi massal gagal', 'Periksa satu per satu setoran yang dipilih.');
    }
    await load();
  };

  const handleReject = async () => {
    if (!rejectTarget || !rejectReason.trim()) return;
    setActionLoading(true);
    try {
      const supabase = createClient();
      await rejectPaymentRpc(supabase, {
        p_payment_id: rejectTarget.id,
        p_reason: rejectReason.trim(),
      });
      toast.info('Setoran ditolak', `${rejectTarget.receipt_number} tidak mengubah cicilan maupun reward.`);
      setRejectTarget(null);
      setRejectReason('');
      await load();
    } catch (err) {
      toast.error('Gagal menolak setoran', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReverse = async () => {
    if (!reverseTarget || !reverseReason.trim()) return;
    setActionLoading(true);
    try {
      const supabase = createClient();
      const res = await reversePaymentRpc(supabase, {
        p_payment_id: reverseTarget.id,
        p_reason: reverseReason.trim(),
      });
      toast.success(
        `Setoran ${res.receipt_number} di-reverse`,
        `Alokasi cicilan dikembalikan & reward dipotong -${rupiah(res.reward_reversed)}.`
      );
      setReverseTarget(null);
      setReverseReason('');
      await load();
    } catch (err) {
      toast.error('Gagal membalikkan setoran', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleExportCsv = () => {
    exportToCsv(
      `rekap-verifikasi-setoran-${todayIso}.csv`,
      [
        'No. Setoran',
        ...(isSuperAdmin ? ['Tenant'] : []),
        'Tanggal Setor (WIB)',
        'Kolektor',
        'Konsumen',
        'No. Kontrak',
        'Paket',
        'Jumlah Setoran (Rp)',
        'Metode',
        'Status',
        'Pokok Dialokasikan (Rp)',
        'Denda Dialokasikan (Rp)',
      ],
      filtered.map((p) => {
        const s = subMap.get(p.subscription_id);
        return [
          p.receipt_number,
          ...(isSuperAdmin ? [getTenantName(p.tenant_id)] : []),
          tanggalJamWIB(p.paid_at),
          s?.collector_name ?? '',
          s?.consumer_name ?? '',
          s?.contract_number ?? '',
          s?.package_name ?? '',
          p.amount,
          PAYMENT_METHOD_LABELS[p.payment_method],
          PAYMENT_STATUS_LABELS[p.status],
          p.principal_allocated,
          p.late_fee_allocated,
        ];
      })
    );
    toast.success('Rekap setoran berhasil diunduh');
  };

  const renderStatusPill = (status: PaymentStatus) => {
    if (status === 'pending') {
      return (
        <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200/80">
          Pending
        </span>
      );
    }
    if (status === 'verified') {
      return (
        <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
          Verified
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200/80">
          Ditolak
        </span>
      );
    }
    return (
      <span className="inline-flex rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-semibold text-violet-700 ring-1 ring-violet-200/80">
        Reversed
      </span>
    );
  };

  const selectedSub = selectedPayment ? subMap.get(selectedPayment.subscription_id) : null;
  const selectedPaymentRate = selectedPayment
    ? (settingsMap.get(selectedPayment.tenant_id)?.default_reward_rate ?? defaultRewardRate)
    : defaultRewardRate;
  const estSelectedReward = selectedPayment
    ? Math.round(selectedPayment.amount * selectedPaymentRate)
    : 0;

  return (
    <div className="space-y-6">
      <div className="w-full space-y-5">
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                Verifikasi Setoran Kolektor Cicilan
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                Periksa bukti transfer dan setoran tunai dari kolektor lapangan, konfirmasi cicilan, dan
                aktivasi reward {persenDariRasio(defaultRewardRate)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <UsageGuideToggleButton
                open={showGuide}
                onToggle={() => setShowGuide((v) => !v)}
              />
              <Button
                variant="outline"
                size="md"
                onClick={() => setStatusFilter(statusFilter === 'verified' ? 'pending' : 'verified')}
              >
                <History className="h-4 w-4 text-slate-500" />
                {statusFilter === 'verified' ? 'Antrian Pending' : 'Riwayat Verifikasi'}
              </Button>
              <Button variant="outline" size="md" onClick={handleExportCsv}>
                <Download className="h-4 w-4 text-slate-500" />
                Unduh Rekap Setoran
              </Button>
              <Button
                variant="success"
                size="md"
                disabled={checkedPendingPayments.length === 0}
                onClick={() => setBatchConfirmOpen(true)}
              >
                Verifikasi Massal ({checkedPendingPayments.length})
              </Button>
            </div>
          </div>

          {/* Last Atomic Verification Banner */}
          {lastVerifyResult && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-950">
              <div className="space-y-1">
                <p className="font-bold text-sm text-emerald-900">
                  Hasil Verifikasi Atomik — {lastVerifyResult.receipt_number}
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  <span>
                    Alokasi Pokok:{' '}
                    <strong className="font-mono">{rupiah(lastVerifyResult.principal_allocated)}</strong>
                  </span>
                  <span>
                    Alokasi Denda:{' '}
                    <strong className="font-mono">{rupiah(lastVerifyResult.late_fee_allocated)}</strong>
                  </span>
                  {lastVerifyResult.unallocated_credit_amount > 0 && (
                    <span className="text-blue-800">
                      Saldo Kredit (read-only):{' '}
                      <strong className="font-mono">
                        {rupiah(lastVerifyResult.unallocated_credit_amount)}
                      </strong>
                    </span>
                  )}
                  <span>
                    Reward Dikreditkan:{' '}
                    <strong className="font-mono text-emerald-700">
                      +{rupiah(lastVerifyResult.reward_credited)}
                    </strong>
                  </span>
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => setLastVerifyResult(null)}>
                Tutup
              </Button>
            </div>
          )}

          {error && <ErrorBanner message={error} onRetry={load} />}

          {/* Petunjuk Pemakaian (Tertutup Secara Default) */}
          <UsageGuideBanner
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
            title="Petunjuk Pemakaian — Verifikasi (Setoran)"
            summary="Panduan pemeriksaan bukti transfer, verifikasi satuan/massal, penolakan, dan pembalikan setoran."
            steps={[
              <React.Fragment key="s1">
                <strong>Pilih Tenant (Khusus Super Admin):</strong> Gunakan dropdown Tenant di Top Bar
                atas (sebelah pil Periode Aktif) untuk menyaring antrian 1 tenant tertentu sebelum
                memverifikasi. Akun Owner/Admin otomatis hanya melihat tenant-nya sendiri.
              </React.Fragment>,
              <React.Fragment key="s2">
                <strong>Periksa Bukti Transfer:</strong> Klik tombol <em>Lihat Bukti</em> atau klik
                baris setoran untuk membuka Panel Inspektor di sisi kanan (foto bukti diakses lewat
                tautan privat aman 60 detik; klik gambar untuk memperbesar).
              </React.Fragment>,
              <React.Fragment key="s3">
                <strong>Verifikasi Satuan / Tolak:</strong> Klik <em>✓ Setujui</em> untuk mengalokasikan
                dana otomatis ke cicilan tertua (FIFO) &amp; mengkreditkan reward kolektor ke ledger.
                Bila perlu, centang opsi bebas denda (<em>Waive</em>) di dialog konfirmasi. Klik{' '}
                <em>✕ Tolak</em> dan isi alasan bila mutasi/bukti tidak valid.
              </React.Fragment>,
              <React.Fragment key="s4">
                <strong>Verifikasi Massal (Batch):</strong> Centang beberapa setoran berstatus{' '}
                <em>Pending</em> pada kolom kotak centang paling kiri, lalu klik tombol hijau{' '}
                <em>Verifikasi Massal</em> untuk menyetujui sekaligus (centang otomatis di-reset saat
                ganti tenant).
              </React.Fragment>,
              <React.Fragment key="s5">
                <strong>Balikkan (Reverse) Setoran:</strong> Pada setoran berstatus <em>Verified</em>{' '}
                yang bermasalah (mis. transfer dibatalkan bank atau salah kontrak), klik <em>Balikkan</em>{' '}
                dan isi alasan agar cicilan dibuka kembali dan reward kolektor otomatis dikoreksi negatif.
              </React.Fragment>,
            ]}
            noteLabel="Catatan Penting"
            note={
              <>
                Pembalikan (<em>Reverse</em>) mengembalikan alokasi pokok &amp; denda yang terbayar,
                tetapi <strong>tidak</strong> otomatis menghapus keringanan denda (<em>waiver</em>)
                yang pernah dibuat saat verifikasi. Periksa kartu cicilan kontrak secara manual
                setelah proses pembalikan.
              </>
            }
          />

          {/* 4 Tinted KPI Cards (Verifikasi_Strn.jpeg) */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-4 shadow-xs">
              <div className="flex items-start justify-between">
                <p className="text-xs font-semibold text-amber-800">Menunggu Verifikasi</p>
                <AlertTriangle className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-2 text-xl font-bold text-slate-900">{pendingList.length} Setoran</p>
              <p className="mt-1.5 text-[11px] text-amber-900/80">
                Total nominal: <strong className="font-mono">{rupiah(pendingTotal)}</strong>
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/60 p-4 shadow-xs">
              <div className="flex items-start justify-between">
                <p className="text-xs font-semibold text-emerald-800">Total Setoran Diverifikasi</p>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-xl font-bold font-mono text-slate-900">
                {rupiah(verifiedTotal)}
              </p>
              <p className="mt-1.5 text-[11px] text-emerald-800">
                {verifiedList.length} Transaksi Berhasil
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
              <p className="text-xs font-semibold text-slate-500">Setoran Hari Ini</p>
              <p className="mt-2 text-xl font-bold font-mono text-slate-900">{rupiah(todayTotal)}</p>
              <p className="mt-1.5 text-[11px] text-slate-500">
                Dari {todayCollectorsCount} kolektor menyetor hari ini
              </p>
            </div>

            <div className="rounded-2xl border border-violet-200/80 bg-violet-50/60 p-4 shadow-xs">
              <div className="flex items-start justify-between">
                <p className="text-xs font-semibold text-violet-800">Total Reward Terkonfirmasi</p>
                <Award className="h-4 w-4 text-violet-600" />
              </div>
              <p className="mt-2 text-xl font-bold font-mono text-slate-900">
                {rupiah(totalRewardConfirmed)}
              </p>
              <p className="mt-1.5 text-[11px] text-violet-800/80">
                Otomatis dialokasikan {persenDariRasio(defaultRewardRate)} ke kolektor
              </p>
            </div>
          </div>

          {/* Filter + Table Card */}
          <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
            <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-100 p-4">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari kolektor, no. setoran, konsumen..."
                  className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/50 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | PaymentStatus)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
              >
                <option value="all">Status: Semua ({scopedPayments.length})</option>
                <option value="pending">Status: Menunggu Verifikasi ({pendingList.length})</option>
                <option value="verified">Status: Terverifikasi ({verifiedList.length})</option>
                <option value="rejected">
                  Status: Ditolak ({scopedPayments.filter((p) => p.status === 'rejected').length})
                </option>
                <option value="reversed">
                  Status: Dibalikkan ({scopedPayments.filter((p) => p.status === 'reversed').length})
                </option>
              </select>
              <select
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value as 'all' | PaymentMethod)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
              >
                <option value="all">Metode: Semua Metode</option>
                <option value="transfer">Transfer Bank</option>
                <option value="cash">Tunai / Kas</option>
                <option value="qris">QRIS</option>
              </select>
            </div>

            {loading ? (
              <Spinner label="Memuat daftar setoran..." />
            ) : filtered.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-semibold text-slate-700">Tidak ada data setoran</p>
                <p className="mt-1 text-xs text-slate-500">
                  Setoran baru dari kolektor akan masuk otomatis ke daftar Menunggu Verifikasi.
                </p>
              </div>
            ) : (
              <>
                <Table>
                  <Thead>
                    <Tr>
                      <Th className="w-8">
                        <input
                          type="checkbox"
                          checked={allPendingPageChecked}
                          onChange={toggleCheckAllPendingPage}
                          disabled={pendingOnPage.length === 0}
                          aria-label="Pilih semua setoran pending"
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                      </Th>
                      <Th>Setoran &amp; Waktu</Th>
                      <Th>Konsumen &amp; Kolektor</Th>
                      <Th>Paket / Cicilan</Th>
                      <Th align="right">Nominal &amp; Metode</Th>
                      <Th align="center">Bukti</Th>
                      <Th>Status</Th>
                      <Th align="right">Aksi</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {paged.map((p) => {
                      const sub = subMap.get(p.subscription_id);
                      const isSelected = selectedPaymentId === p.id && inspectorOpen;
                      return (
                        <Tr
                          key={p.id}
                          onClick={() => {
                            setSelectedPaymentId(p.id);
                            setInspectorOpen(true);
                          }}
                          className={isSelected ? 'bg-blue-50/50' : ''}
                        >
                          <Td onClick={(e) => e.stopPropagation()}>
                            {p.status === 'pending' ? (
                              <input
                                type="checkbox"
                                checked={checkedIds.has(p.id)}
                                onChange={() => toggleCheck(p.id)}
                                aria-label={`Pilih ${p.receipt_number}`}
                                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                              />
                            ) : (
                              <span className="inline-block w-4" />
                            )}
                          </Td>
                          <Td>
                            <p className="font-mono font-bold text-slate-900">{p.receipt_number}</p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {tanggalJamWIB(p.paid_at)}
                            </p>
                            {isSuperAdmin && (
                              <div className="mt-1">
                                <TenantBadge tenantId={p.tenant_id} />
                              </div>
                            )}
                          </Td>
                          <Td>
                            <p className="font-semibold text-slate-900">
                              {sub?.consumer_name ?? p.subscription_id.slice(0, 8)}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              Kolektor: <span className="font-medium text-slate-700">{sub?.collector_name ?? '-'}</span>
                            </p>
                          </Td>
                          <Td>
                            {sub ? (
                              <>
                                <p className="font-medium text-slate-800">{sub.package_name}</p>
                                <p className="text-[11px] text-slate-500">
                                  Cicilan {sub.paid_installments ?? 0}/{sub.total_installments ?? 0}
                                </p>
                              </>
                            ) : (
                              '-'
                            )}
                          </Td>
                          <Td align="right">
                            <p className="font-mono font-bold text-slate-900 tabular-nums">
                              {rupiah(p.amount)}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {PAYMENT_METHOD_LABELS[p.payment_method]}
                            </p>
                          </Td>
                          <Td align="center" onClick={(e) => e.stopPropagation()}>
                            {p.proof_path ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedPaymentId(p.id);
                                  setInspectorOpen(true);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/70 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
                              >
                                <Eye className="h-3 w-3" />
                                Bukti
                              </button>
                            ) : (
                              <span className="inline-flex rounded-lg border border-slate-200/70 bg-slate-50 px-2 py-1 text-[10.5px] text-slate-500">
                                Kas
                              </span>
                            )}
                          </Td>
                          <Td>{renderStatusPill(p.status)}</Td>
                          <Td align="right" onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex flex-wrap items-center justify-end gap-1">
                              {p.status === 'pending' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openVerifyConfirm(p)}
                                    className="inline-flex items-center gap-0.5 rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80 hover:bg-emerald-100 cursor-pointer"
                                  >
                                    <Check className="h-3 w-3" />
                                    Setujui
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRejectTarget(p);
                                      setRejectReason('');
                                    }}
                                    className="inline-flex items-center gap-0.5 rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200/80 hover:bg-rose-100 cursor-pointer"
                                  >
                                    <X className="h-3 w-3" />
                                    Tolak
                                  </button>
                                </>
                              )}
                              {p.status === 'verified' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReverseTarget(p);
                                    setReverseReason('');
                                  }}
                                  className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  Balikkan
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedPaymentId(p.id);
                                  setInspectorOpen(true);
                                }}
                                className="rounded-lg px-2 py-1 text-[11px] font-semibold text-blue-600 hover:bg-blue-50 cursor-pointer"
                              >
                                Detail
                              </button>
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

      {/* Floating Slide-Over Inspector Panel */}
      <SlideOverDrawer
        open={Boolean(inspectorOpen && selectedPayment)}
        onClose={() => setInspectorOpen(false)}
        title="Verifikasi Setoran"
        subtitle={
          selectedPayment ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold text-blue-100">
                #{selectedPayment.receipt_number}
              </span>
              {isSuperAdmin && (
                <span className="rounded-md bg-white/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-white">
                  {getTenantName(selectedPayment.tenant_id)}
                </span>
              )}
            </div>
          ) : undefined
        }
      >
        {selectedPayment && (
          <>

            {/* Metadata Fields */}
            <div className="space-y-2.5 text-xs">
              <div>
                <p className="text-[11px] text-slate-400 font-medium">No. Setoran</p>
                <p className="font-mono font-semibold text-slate-900">
                  {selectedPayment.receipt_number}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400 font-medium">Kolektor</p>
                <p className="font-semibold text-slate-900">
                  {selectedSub?.collector_name ?? '-'}{' '}
                  {selectedSub?.collector_code ? `(${selectedSub.collector_code})` : ''}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400 font-medium">Konsumen</p>
                <p className="font-semibold text-slate-900">
                  {selectedSub?.consumer_name ?? '-'}{' '}
                  {selectedSub?.contract_number ? `(${selectedSub.contract_number})` : ''}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400 font-medium">Paket &amp; Progres</p>
                <p className="text-slate-800">
                  {selectedSub
                    ? `${selectedSub.package_name} — ${selectedSub.paid_installments ?? 0}/${selectedSub.total_installments ?? 0} cicilan`
                    : '-'}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <p className="text-[11px] text-slate-400 font-medium">Nominal</p>
                  <p className="font-mono text-base font-bold text-slate-900">
                    {rupiah(selectedPayment.amount)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400 font-medium">Metode</p>
                  <p className="font-semibold text-slate-800 mt-0.5">
                    {PAYMENT_METHOD_LABELS[selectedPayment.payment_method]}
                  </p>
                </div>
              </div>
              {selectedPayment.notes && (
                <div className="rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-600">
                  Catatan: {selectedPayment.notes}
                </div>
              )}
            </div>

            {/* Inline Signed URL Bukti Transfer Preview */}
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-700">Bukti Transfer</p>
              {selectedPayment.proof_path ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                  {proofPreview.loading ? (
                    <div className="py-8 text-center text-xs text-slate-500">
                      Memuat tautan privat (60 dtk)...
                    </div>
                  ) : proofPreview.error ? (
                    <div className="py-5 text-center text-xs text-rose-600">{proofPreview.error}</div>
                  ) : proofPreview.url ? (
                    proofPreview.isPdf ? (
                      <a
                        href={proofPreview.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-center gap-2 py-6 text-xs font-semibold text-blue-600 hover:underline"
                      >
                        <ExternalLink className="h-4 w-4" />
                        Buka Lampiran PDF
                      </a>
                    ) : (
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => setZoomModalOpen(true)}
                          className="block w-full overflow-hidden rounded-lg border border-slate-200 bg-white cursor-zoom-in"
                        >
                          <img
                            src={proofPreview.url}
                            alt={`Bukti ${selectedPayment.receipt_number}`}
                            className="max-h-48 w-full object-contain mx-auto"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => setZoomModalOpen(true)}
                          className="w-full text-center text-[11px] font-semibold text-blue-600 hover:underline cursor-pointer"
                        >
                          Perbesar Bukti Transfer
                        </button>
                      </div>
                    )
                  ) : null}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 py-6 text-center text-xs text-slate-400">
                  <FileImage className="h-5 w-5 mb-1.5 text-slate-300" />
                  <span>Setoran tanpa unggahan foto bukti</span>
                </div>
              )}
            </div>

            {/* Potensi Reward Kolektor Callout (Verifikasi_Strn.jpeg) */}
            {selectedPayment.status === 'pending' && (
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-3.5">
                <p className="text-[11px] font-semibold text-emerald-800">
                  Potensi Reward Kolektor ({persenDariRasio(selectedPaymentRate)})
                </p>
                <p className="mt-0.5 font-mono text-base font-bold text-emerald-700">
                  {rupiah(estSelectedReward)}
                </p>
                <p className="mt-1 text-[11px] text-emerald-800/80">
                  Akan otomatis masuk ke saldo {selectedSub?.collector_name ?? 'kolektor'} setelah
                  diverifikasi
                </p>
              </div>
            )}

            {/* Verified Allocation Summary */}
            {(selectedPayment.status === 'verified' || selectedPayment.status === 'reversed') && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <p className="font-semibold text-slate-800">Rincian Alokasi Tercatat</p>
                <p className="text-slate-600">
                  Pokok: <strong className="font-mono">{rupiah(selectedPayment.principal_allocated)}</strong>
                </p>
                <p className="text-slate-600">
                  Denda: <strong className="font-mono">{rupiah(selectedPayment.late_fee_allocated)}</strong>
                </p>
                {selectedPayment.unallocated_credit_amount > 0 && (
                  <p className="text-blue-700">
                    Saldo Kredit:{' '}
                    <strong className="font-mono">
                      {rupiah(selectedPayment.unallocated_credit_amount)}
                    </strong>
                  </p>
                )}
                {selectedPayment.reversal_reason && (
                  <p className="text-violet-700 pt-1">Alasan Reverse: {selectedPayment.reversal_reason}</p>
                )}
              </div>
            )}

            {selectedPayment.rejection_reason && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                Alasan Ditolak: {selectedPayment.rejection_reason}
              </div>
            )}

            {/* Action Buttons */}
            <div className="space-y-2 pt-1">
              {selectedPayment.status === 'pending' && (
                <>
                  <Button
                    variant="success"
                    className="w-full"
                    onClick={() => openVerifyConfirm(selectedPayment)}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Verifikasi &amp; Setujui
                  </Button>
                  <Button
                    variant="outline"
                    className="w-full border-rose-200 text-rose-600 hover:bg-rose-50 hover:border-rose-300"
                    onClick={() => {
                      setRejectTarget(selectedPayment);
                      setRejectReason('');
                    }}
                  >
                    <XCircle className="h-4 w-4" />
                    Tolak Setoran
                  </Button>
                </>
              )}
              {selectedPayment.status === 'verified' && (
                <>
                  <Link href={`/admin/kontrak/${selectedPayment.subscription_id}`} className="block">
                    <Button variant="outline" className="w-full">
                      Lihat Kartu Cicilan Kontrak
                    </Button>
                  </Link>
                  <Button
                    variant="outline"
                    className="w-full border-rose-200 text-rose-600 hover:bg-rose-50"
                    onClick={() => {
                      setReverseTarget(selectedPayment);
                      setReverseReason('');
                    }}
                  >
                    <RotateCcw className="h-4 w-4" />
                    Balikkan (Reverse) Setoran
                  </Button>
                </>
              )}
              {(selectedPayment.collector_id || selectedSub?.collector_id) && (
                <Button
                  variant="outline"
                  className="w-full border-blue-200 text-blue-700 hover:bg-blue-50"
                  onClick={() =>
                    openComposeMessage({
                      targetScope: 'collector',
                      targetTenantId: selectedPayment.tenant_id,
                      targetCollectorId: selectedPayment.collector_id ?? selectedSub?.collector_id ?? null,
                      subject: `Konfirmasi Setoran ${selectedPayment.receipt_number}`,
                      body: `Halo ${selectedSub?.collector_name ?? 'Kolektor'}, mohon konfirmasi terkait setoran ${selectedPayment.receipt_number} (${selectedSub?.consumer_name ?? 'Konsumen'}) sebesar ${rupiah(selectedPayment.amount)}.`,
                      sourceModule: 'verifikasi_setoran',
                      relatedUrl: '/kolektor/setoran',
                      lockTarget: true,
                    })
                  }
                >
                  <Send className="h-4 w-4" />
                  Kirim Pesan ke Kolektor
                </Button>
              )}
              <Button variant="outline" className="w-full" onClick={() => setInspectorOpen(false)}>
                Tutup
              </Button>
            </div>
          </>
        )}
      </SlideOverDrawer>

      {/* Modal Zoom Bukti */}
      <Modal
        open={zoomModalOpen}
        onClose={() => setZoomModalOpen(false)}
        title={`Bukti Transfer ${selectedPayment?.receipt_number ?? ''}`}
        subtitle="Tautan privat bertanda tangan berlaku 60 detik."
        maxWidth="xl"
      >
        {proofPreview.url && (
          <div className="flex flex-col items-center gap-3">
            <img
              src={proofPreview.url}
              alt="Bukti Transfer Penuh"
              className="max-h-[70vh] rounded-xl border border-slate-200 object-contain"
            />
            <a
              href={proofPreview.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-semibold text-blue-600 underline"
            >
              Buka di tab baru
            </a>
          </div>
        )}
      </Modal>

      {/* ConfirmDialog Verifikasi Tunggal */}
      <ConfirmDialog
        open={Boolean(verifyTarget)}
        onClose={() => setVerifyTarget(null)}
        onConfirm={handleVerify}
        loading={actionLoading}
        variant="success"
        title="Konfirmasi Verifikasi Setoran"
        confirmLabel="Ya, Verifikasi Sekarang"
        description={
          verifyTarget && (
            <>
              Verifikasi setoran <strong>{verifyTarget.receipt_number}</strong> sebesar{' '}
              <strong className="font-mono text-emerald-700">{rupiah(verifyTarget.amount)}</strong> (
              {PAYMENT_METHOD_LABELS[verifyTarget.payment_method]}). Alokasi berjalan atomik ke cicilan
              tertua (FIFO) dan mengkreditkan reward kolektor otomatis.
            </>
          )
        }
      >
        <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={waiveLateFee}
              onChange={(e) => setWaiveLateFee(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>
              <strong className="text-slate-800">Bebaskan denda keterlambatan (Waive)</strong>
              <span className="block text-slate-500">
                Seluruh denda pada cicilan yang terbayar dicatat ke audit log keringanan denda.
              </span>
            </span>
          </label>
          {waiveLateFee && (
            <Input
              label="Alasan Pembebasan Denda (Opsional)"
              tone="tinted"
              placeholder="Contoh: Kebijakan keringanan khusus"
              value={waiveReason}
              onChange={(e) => setWaiveReason(e.target.value)}
            />
          )}
          <label className="flex items-start gap-2.5 cursor-pointer pt-1 border-t border-slate-200">
            <input
              type="checkbox"
              checked={allowExcess}
              onChange={(e) => setAllowExcess(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>
              <strong className="text-slate-800">
                Terima kelebihan bayar sebagai saldo kredit konsumen
              </strong>
              <span className="block text-slate-500">
                Saldo kredit bersifat read-only &amp; tidak menambah reward kolektor.
              </span>
            </span>
          </label>
        </div>
      </ConfirmDialog>

      {/* ConfirmDialog Verifikasi Massal (Batch) */}
      <ConfirmDialog
        open={batchConfirmOpen}
        onClose={() => setBatchConfirmOpen(false)}
        onConfirm={handleBatchVerify}
        loading={batchProcessing}
        variant="success"
        title={`Verifikasi Massal (${checkedPendingPayments.length} Setoran)`}
        confirmLabel={`Ya, Verifikasi ${checkedPendingPayments.length} Setoran`}
        description={
          <>
            Anda akan memverifikasi <strong>{checkedPendingPayments.length} setoran</strong> dengan total
            nominal{' '}
            <strong className="font-mono text-emerald-700">
              {rupiah(checkedPendingPayments.reduce((s, p) => s + p.amount, 0))}
            </strong>{' '}
            secara berurutan via <code>rpc_verify_payment</code> (tanpa pembebasan denda otomatis).
          </>
        }
      />

      {/* ConfirmDialog Tolak */}
      <ConfirmDialog
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        onConfirm={handleReject}
        loading={actionLoading}
        variant="danger"
        title="Tolak Setoran"
        confirmLabel="Ya, Tolak Setoran"
        confirmDisabled={!rejectReason.trim()}
        description={
          rejectTarget && (
            <>
              Setoran <strong>{rejectTarget.receipt_number}</strong> sebesar{' '}
              <strong className="font-mono">{rupiah(rejectTarget.amount)}</strong> akan ditolak dan tidak
              mengubah cicilan maupun saldo reward kolektor.
            </>
          )
        }
      >
        <Textarea
          label="Alasan Penolakan"
          tone="tinted"
          required
          rows={3}
          placeholder="Contoh: Mutasi rekening tidak ditemukan / bukti transfer tidak terbaca"
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
        />
      </ConfirmDialog>

      {/* ConfirmDialog Reverse (dengan peringatan waiver denda!) */}
      <ConfirmDialog
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        onConfirm={handleReverse}
        loading={actionLoading}
        variant="danger"
        title="Balikkan (Reverse) Setoran Terverifikasi"
        confirmLabel="Ya, Balikkan Setoran"
        confirmDisabled={!reverseReason.trim()}
        description={
          reverseTarget && (
            <>
              Anda akan membalikkan setoran <strong>{reverseTarget.receipt_number}</strong> sebesar{' '}
              <strong className="font-mono">{rupiah(reverseTarget.amount)}</strong>. Alokasi pokok &amp;
              denda dikembalikan ke cicilan, status kontrak dapat kembali aktif, dan ledger reward kolektor
              dicatat baris <strong>reversal negatif</strong>.
            </>
          )
        }
      >
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
          <p>
            <strong>Catatan Keringanan Denda:</strong> Pembalikan setoran membalikkan alokasi pokok &amp;
            denda yang dibayar, tetapi <strong>tidak</strong> menghapus keringanan denda yang dibuat saat
            verifikasi dengan opsi bebas denda. Tinjau kartu cicilan kontrak secara manual setelah proses
            ini.
          </p>
        </div>
        <Textarea
          label="Alasan Pembalikan (Reversal)"
          tone="tinted"
          required
          rows={3}
          placeholder="Contoh: Transfer dikembalikan bank (bounce) / salah pilih kontrak konsumen"
          value={reverseReason}
          onChange={(e) => setReverseReason(e.target.value)}
        />
      </ConfirmDialog>
    </div>
  );
}
