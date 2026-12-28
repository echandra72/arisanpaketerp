'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  MessageCircle,
  Pencil,
  PlusCircle,
  Printer,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchAppSettings,
  fetchFeeWaiversBySubscription,
  fetchInstallmentAgingBySubscription,
  fetchPayments,
  fetchSubscriptionOverviews,
} from '@/lib/queries';
import { submitPaymentRpc, verifyPaymentRpc, waiveInstallmentLateFeeRpc } from '@/lib/rpc';
import { uploadProofFile } from '@/lib/storage';
import { persenLangsung, rupiah, tanggalJamWIB, tanggalWIB, todayWibIso } from '@/lib/format';
import { buildWaReminderLink } from '@/lib/wa';
import { PAYMENT_METHOD_LABELS } from '@/lib/constants';
import type {
  AppSettings,
  InstallmentFeeWaiver,
  Payment,
  PaymentMethod,
  VInstallmentAging,
  VSubscriptionOverview,
} from '@/lib/types';
import {
  Badge,
  Button,
  ErrorBanner,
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
import { ProofUploader } from '@/components/ProofUploader';
import { RescheduleInstallmentsModal } from '@/components/RescheduleInstallmentsModal';
import { TenantBadge, useAdminTenant } from '@/components/AdminShell';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { useSupabaseRealtime } from '@/lib/useRealtime';

type ListFilter = 'all' | 'macet' | '1-30' | '31-60' | 'lancar';

/**
 * Kartu Cicilan & Manajemen Piutang Macet (/admin/cicilan)
 * Selaras Cicilan.jpeg — Master-Detail 2 kolom + aksi WA, Input Pembayaran Manual, & Keringanan/Hapus Denda
 * Sumber data: v_subscription_overview, v_installment_aging, payments, app_settings
 * Tulis: HANYA via RPC (rpc_submit_payment, rpc_waive_installment_late_fee)
 */
export default function AdminCicilanPage() {
  return (
    <React.Suspense fallback={<Spinner label="Memuat kartu cicilan..." />}>
      <AdminCicilanContent />
    </React.Suspense>
  );
}

function AdminCicilanContent() {
  const searchParams = useSearchParams();
  const toast = useToast();
  const { isSuperAdmin, selectedTenantId } = useAdminTenant();

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [subs, setSubs] = React.useState<VSubscriptionOverview[]>([]);
  const [settings, setSettings] = React.useState<AppSettings | null>(null);

  // Left Master List state
  const [search, setSearch] = React.useState('');
  const [listFilter, setListFilter] = React.useState<ListFilter>('all');
  const [selectedSubId, setSelectedSubId] = React.useState<string | null>(searchParams.get('id'));

  // Right Detail Card state
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [installments, setInstallments] = React.useState<VInstallmentAging[]>([]);
  const [subPayments, setSubPayments] = React.useState<Payment[]>([]);
  const [subWaivers, setSubWaivers] = React.useState<InstallmentFeeWaiver[]>([]);

  // Modal Input Pembayaran Manual (rpc_submit_payment + opsional auto rpc_verify_payment)
  const [payModalOpen, setPayModalOpen] = React.useState(false);
  const [payAmount, setPayAmount] = React.useState(0);
  const [payMethod, setPayMethod] = React.useState<PaymentMethod>('cash');
  const [payProofFile, setPayProofFile] = React.useState<File | null>(null);
  const [payAutoVerify, setPayAutoVerify] = React.useState(true);
  const [payNotes, setPayNotes] = React.useState('');
  const [paySaving, setPaySaving] = React.useState(false);

  // Modal Beri Keringanan / Hapus Denda (rpc_waive_installment_late_fee)
  const [waiveModalOpen, setWaiveModalOpen] = React.useState(false);
  const [waiveInstId, setWaiveInstId] = React.useState('');
  const [waiveAmount, setWaiveAmount] = React.useState(0);
  const [waiveReason, setWaiveReason] = React.useState('');
  const [waiveSaving, setWaiveSaving] = React.useState(false);

  // Modal Atur / Ubah Jadwal Cicilan (Audit-Safe via rpc_reschedule_installments)
  const [rescheduleModalOpen, setRescheduleModalOpen] = React.useState(false);
  const [rescheduleInstId, setRescheduleInstId] = React.useState<string | null>(null);
  const [showGuide, setShowGuide] = React.useState(false);

  const loadMaster = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [subList, settList] = await Promise.all([
        fetchSubscriptionOverviews(supabase),
        fetchAppSettings(supabase),
      ]);
      // Urutkan agar akun tertunggak / macet tampil paling atas
      const sorted = [...subList].sort((a, b) => {
        const oa = a.subscription_status === 'active' ? (a.max_days_overdue ?? 0) : -1;
        const ob = b.subscription_status === 'active' ? (b.max_days_overdue ?? 0) : -1;
        return ob - oa;
      });
      setSubs(sorted);
      setSettings(settList[0] ?? null);
      setSelectedSubId((prev) => {
        if (prev && sorted.some((s) => s.subscription_id === prev)) return prev;
        return sorted[0]?.subscription_id ?? null;
      });
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat data cicilan.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadMaster();
  }, [loadMaster]);

  const loadDetail = React.useCallback(async (subId: string, silent = false) => {
    if (!silent) setDetailLoading(true);
    try {
      const supabase = createClient();
      const [instList, payList, waiverList] = await Promise.all([
        fetchInstallmentAgingBySubscription(supabase, subId),
        fetchPayments(supabase, { subscriptionId: subId }),
        fetchFeeWaiversBySubscription(supabase, subId),
      ]);
      setInstallments(instList);
      setSubPayments(payList);
      setSubWaivers(waiverList);
    } catch (err) {
      if (!silent) {
        toast.error('Gagal memuat kartu cicilan', err instanceof Error ? err.message : 'Terjadi kesalahan.');
      }
    } finally {
      if (!silent) setDetailLoading(false);
    }
  }, [toast]);

  React.useEffect(() => {
    if (selectedSubId) loadDetail(selectedSubId);
  }, [selectedSubId, loadDetail]);

  useSupabaseRealtime(
    ['subscriptions', 'installments', 'installment_fee_waivers', 'installment_reschedule_logs', 'payments'],
    () => {
      void loadMaster(true);
      if (selectedSubId) void loadDetail(selectedSubId, true);
    }
  );

  const scopedSubs = React.useMemo(
    () => (selectedTenantId ? subs.filter((s) => s.tenant_id === selectedTenantId) : subs),
    [subs, selectedTenantId]
  );

  React.useEffect(() => {
    setSelectedSubId((prev) =>
      prev && scopedSubs.some((s) => s.subscription_id === prev)
        ? prev
        : scopedSubs[0]?.subscription_id ?? null
    );
  }, [selectedTenantId, scopedSubs]);

  // KPIs
  const activeSubs = scopedSubs.filter((s) => s.subscription_status === 'active');
  const overdueSubs = activeSubs.filter((s) => (s.max_days_overdue ?? 0) > 0);
  const macetSubs = activeSubs.filter((s) => (s.max_days_overdue ?? 0) > 60);
  const totalTunggakanAktif = overdueSubs.reduce(
    (sum, s) => sum + (s.total_remaining_principal ?? 0) + (s.total_late_fee_due ?? 0),
    0
  );
  const totalDendaAktif = activeSubs.reduce((sum, s) => sum + (s.total_late_fee_due ?? 0), 0);
  const totalNilaiMacet = macetSubs.reduce(
    (sum, s) => sum + (s.total_remaining_principal ?? 0) + (s.total_late_fee_due ?? 0),
    0
  );
  const nonCancelledCount = scopedSubs.filter((s) => s.subscription_status !== 'cancelled').length;
  const lancarCount = scopedSubs.filter(
    (s) =>
      s.subscription_status === 'completed' ||
      (s.subscription_status === 'active' && (s.max_days_overdue ?? 0) === 0)
  ).length;
  const collectibilityPct = nonCancelledCount > 0 ? (lancarCount / nonCancelledCount) * 100 : 100;

  // Filtered left list
  const filteredList = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedSubs.filter((s) => {
      if (s.subscription_status === 'cancelled') return false;
      const od = s.subscription_status === 'active' ? (s.max_days_overdue ?? 0) : 0;
      if (listFilter === 'macet' && od <= 60) return false;
      if (listFilter === '1-30' && (od <= 0 || od > 30)) return false;
      if (listFilter === '31-60' && (od <= 30 || od > 60)) return false;
      if (listFilter === 'lancar' && od > 0) return false;
      if (q) {
        const hay = `${s.consumer_name ?? ''} ${s.contract_number ?? ''} ${s.package_name ?? ''} ${s.collector_name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedSubs, search, listFilter]);

  const selectedSub = scopedSubs.find((s) => s.subscription_id === selectedSubId) ?? null;

  const getMonthly = (s: VSubscriptionOverview) => {
    const financed = Math.max(0, (s.total_package_price ?? 0) - (s.down_payment_amount ?? 0));
    const tenor = s.tenor_months && s.tenor_months > 0 ? s.tenor_months : 12;
    return Math.round(financed / tenor);
  };

  // Map receipt numbers to paid/partial installments for display
  const verifiedPaymentsAsc = React.useMemo(
    () =>
      [...subPayments]
        .filter((p) => p.status === 'verified')
        .sort((a, b) => new Date(a.paid_at).getTime() - new Date(b.paid_at).getTime()),
    [subPayments]
  );

  const pendingSubPayments = React.useMemo(
    () => subPayments.filter((p) => p.status === 'pending'),
    [subPayments]
  );

  const getPaymentForInstallment = (inst: VInstallmentAging, paidIdx: number): Payment | null => {
    const direct = verifiedPaymentsAsc.find((p) => p.target_installment_id === inst.installment_id);
    if (direct) return direct;
    if ((inst.installment_status === 'paid' || inst.installment_status === 'partial') && verifiedPaymentsAsc[paidIdx]) {
      return verifiedPaymentsAsc[paidIdx];
    }
    return null;
  };

  // WA link for selected contract
  const selectedWaLink = React.useMemo(() => {
    if (!selectedSub) return '#';
    const nextUnpaid = installments.find((i) => i.installment_status !== 'paid');
    const isOverdue = (selectedSub.max_days_overdue ?? 0) > 0;
    const template = isOverdue
      ? (settings?.wa_overdue_template ??
        'Halo {nama_konsumen}, cicilan ke-{cicilan_ke} paket {nama_paket} sebesar Rp {nominal_tagihan} telah terlambat {hari_telat} hari. Total tagihan termasuk denda Rp {total_tagihan}.')
      : (settings?.wa_reminder_template ??
        'Halo {nama_konsumen}, pengingat cicilan ke-{cicilan_ke} paket {nama_paket} sebesar Rp {nominal_tagihan} jatuh tempo {jatuh_tempo}.');
    return buildWaReminderLink({
      phone: selectedSub.consumer_phone ?? '',
      template,
      namaKonsumen: selectedSub.consumer_name ?? '',
      noKontrak: selectedSub.contract_number ?? '',
      cicilanKe: nextUnpaid?.installment_no ?? (selectedSub.paid_installments ?? 0) + 1,
      tenor: selectedSub.tenor_months ?? 12,
      namaPaket: selectedSub.package_name ?? '',
      nominalTagihan: nextUnpaid?.remaining_principal ?? getMonthly(selectedSub),
      nominalDenda: nextUnpaid?.net_late_fee_due ?? selectedSub.total_late_fee_due ?? 0,
      jatuhTempo: nextUnpaid?.due_date ?? selectedSub.next_due_date ?? todayWibIso(),
      hariTelat: nextUnpaid?.days_overdue ?? selectedSub.max_days_overdue ?? 0,
      totalTagihan: nextUnpaid?.total_amount_outstanding ?? getMonthly(selectedSub),
      namaKolektor: selectedSub.collector_name ?? '',
      sisaTagihan: selectedSub.total_remaining_principal ?? 0,
      customVariables: settings?.wa_custom_variables,
    });
  }, [selectedSub, installments, settings]);

  // Overdue installments with remaining late fee for Waive modal
  const waivableInstallments = React.useMemo(
    () => installments.filter((i) => (i.net_late_fee_due ?? 0) > 0 && i.installment_id),
    [installments]
  );

  const openManualPaymentModal = () => {
    if (!selectedSub) return;
    const firstDue = installments.find((i) => i.installment_status !== 'paid');
    setPayAmount(firstDue?.total_amount_outstanding ?? getMonthly(selectedSub));
    setPayMethod('cash');
    setPayProofFile(null);
    setPayAutoVerify(true);
    setPayNotes(`Pembayaran manual oleh Admin untuk ${selectedSub.contract_number}`);
    setPayModalOpen(true);
  };

  const payNeedsProof = payMethod === 'transfer' || payMethod === 'qris';

  const handleManualPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSub?.subscription_id || payAmount <= 0) return;
    if (payNeedsProof && !payProofFile) {
      toast.error(
        'Bukti pembayaran wajib diunggah',
        'Metode Transfer Bank dan QRIS wajib melampirkan foto/file bukti pembayaran.'
      );
      return;
    }
    setPaySaving(true);
    try {
      const supabase = createClient();
      let proofPath: string | undefined;

      if (payProofFile) {
        const tid = selectedSub.tenant_id;
        const cid = selectedSub.collector_id;
        if (!tid || !cid) {
          throw new Error('Data tenant atau kolektor pada kontrak tidak lengkap untuk upload bukti.');
        }
        proofPath = await uploadProofFile(supabase, tid, cid, payProofFile, 'manual');
      }

      const firstDue = installments.find((i) => i.installment_status !== 'paid');
      const paymentId = await submitPaymentRpc(supabase, {
        p_subscription_id: selectedSub.subscription_id,
        p_amount: payAmount,
        p_payment_method: payMethod,
        p_proof_path: proofPath,
        p_target_installment_id: firstDue?.installment_id ?? undefined,
        p_notes: payNotes.trim() || undefined,
      });

      if (payAutoVerify) {
        const res = await verifyPaymentRpc(supabase, {
          p_payment_id: paymentId,
          p_allow_excess_as_credit: true,
        });
        toast.success(
          `Pembayaran ${res.receipt_number} langsung diverifikasi!`,
          `Pokok terpotong ${rupiah(res.principal_allocated)} • Reward kolektor +${rupiah(res.reward_credited)}.`
        );
      } else {
        toast.success(
          'Setoran manual dicatat!',
          'Setoran berstatus Menunggu Verifikasi — buka menu Verifikasi (Setoran) untuk menyetujui.'
        );
      }

      setPayModalOpen(false);
      setPayProofFile(null);
      await Promise.all([loadMaster(true), loadDetail(selectedSub.subscription_id)]);
    } catch (err) {
      toast.error('Gagal mencatat setoran', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setPaySaving(false);
    }
  };

  const openWaiveModal = () => {
    const first = waivableInstallments[0];
    if (!first?.installment_id) {
      toast.info('Tidak ada denda aktif', 'Kontrak ini tidak memiliki tunggakan denda yang bisa dihapus.');
      return;
    }
    setWaiveInstId(first.installment_id);
    setWaiveAmount(first.net_late_fee_due ?? 0);
    setWaiveReason('');
    setWaiveModalOpen(true);
  };

  const handleWaiveFee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!waiveInstId || waiveAmount <= 0 || !waiveReason.trim()) return;
    setWaiveSaving(true);
    try {
      const supabase = createClient();
      const res = await waiveInstallmentLateFeeRpc(supabase, {
        p_installment_id: waiveInstId,
        p_waive_amount: waiveAmount,
        p_reason: waiveReason.trim(),
      });
      toast.success(
        'Keringanan denda diterapkan',
        `Dihapus ${rupiah(res.waived_amount)}, sisa denda ${rupiah(res.remaining_fee_due)}.`
      );
      setWaiveModalOpen(false);
      await loadMaster();
      if (selectedSubId) await loadDetail(selectedSubId);
    } catch (err) {
      toast.error('Gagal menghapus denda', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setWaiveSaving(false);
    }
  };

  const paidPercent = selectedSub
    ? (selectedSub.total_package_price ?? 0) > 0
      ? Math.min(
          100,
          Math.round(
            ((selectedSub.total_principal_paid ?? 0) / (selectedSub.total_package_price ?? 1)) * 100
          )
        )
      : 0
    : 0;

  let paidCounter = 0;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Kartu Cicilan &amp; Manajemen Piutang Macet
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Pantau kartu angsuran konsumen, denda keterlambatan, dan penanganan tunggakan macet (&gt;60
            hari)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 print:hidden">
          <UsageGuideToggleButton
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
          />
          <Button variant="outline" size="md" onClick={() => window.print()}>
            <Printer className="h-4 w-4 text-slate-500" />
            Cetak Kartu Cicilan
          </Button>
          {selectedSub && (
            <a
              href={selectedWaLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 shadow-2xs"
            >
              <MessageCircle className="h-4 w-4 text-emerald-600" />
              Kirim Tagihan WA
            </a>
          )}
          {selectedSub?.subscription_id && (
            <Link href={`/admin/kontrak/${selectedSub.subscription_id}`}>
              <Button size="md">
                <ExternalLink className="h-4 w-4" />
                Kelola Pengiriman &amp; Sanksi
              </Button>
            </Link>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadMaster} />}

      <div className="print:hidden">
        <UsageGuideBanner
          open={showGuide}
          onToggle={() => setShowGuide((v) => !v)}
          title="Petunjuk Pemakaian — Kartu Cicilan & Manajemen Piutang Macet"
          summary="Pantau jadwal angsuran per kontrak, input pembayaran manual, keringanan denda, hingga penagihan WA"
          steps={[
            <>
              <strong>Daftar Kontrak (Panel Kiri):</strong> Secara otomatis diurutkan dari keterlambatan tertinggi di
              atas. Gunakan pencarian atau filter cepat (<em>Semua</em>, <em>Macet &gt;60 Hr</em>, <em>1–30 Hr</em>,{' '}
              <em>31–60 Hr</em>, <em>Lancar</em>), lalu klik salah satu kartu konsumen untuk membuka rincian cicilannya
              di sebelah kanan.
            </>,
            <>
              <strong>Kartu Jadwal Angsuran (Panel Kanan):</strong> Menampilkan progres pelunasan, status setiap bulan
              cicilan (<em>Lunas</em>, <em>Sebagian</em>, <em>Menunggak</em>, atau <em>Belum JT</em>), nominal denda
              berjalan WIB, serta nomor kuitansi pembayaran terverifikasi.
            </>,
            <>
              <strong>Input Pembayaran Manual:</strong> Klik tombol <strong>Input Pembayaran</strong> di panel kanan
              untuk mencatat setoran langsung dari Admin (Tunai/Transfer/QRIS). Setoran akan masuk berstatus{' '}
              <em>Menunggu Verifikasi</em> dan wajib disetujui di menu <strong>Verifikasi (Setoran)</strong> agar saldo
              terpotong dan reward kolektor terhitung.
            </>,
            <>
              <strong>Beri Keringanan / Hapus Denda:</strong> Jika konsumen memiliki denda keterlambatan berjalan, klik{' '}
              <strong>Keringanan Denda</strong> untuk menghapus sebagian atau seluruh denda beserta alasan resmi yang
              terekam di audit trail.
            </>,
            <>
              <strong>Aksi Header (Cetak, WA, &amp; Detail Kontrak):</strong> Klik <strong>Cetak Kartu Cicilan</strong>{' '}
              untuk mencetak kartu konsumen, <strong>Kirim Tagihan WA</strong> untuk membuka template pesan WhatsApp
              otomatis, atau <strong>Kelola Pengiriman &amp; Sanksi</strong> untuk membuka halaman detail kontrak penuh
              (pengiriman paket &amp; pembatalan).
            </>,
          ]}
          noteLabel="Catatan Penting"
          note={
            <>
              Seluruh mutasi pembayaran dan keringanan denda diproses melalui fungsi database aman (RPC) dengan pencatatan
              audit permanen. Daftar ini otomatis menyembunyikan kontrak yang sudah <em>Dibatalkan</em>.
            </>
          }
        />
      </div>

      {/* 4 KPI Cards (Cicilan.jpeg) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-500">Total Akun Tertunggak</p>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {overdueSubs.length} Konsumen
          </p>
          <p className="mt-2 text-xs text-slate-500">Terlambat bayar melewati jatuh tempo</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <p className="text-xs font-semibold text-slate-500">Total Tunggakan Aktif</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 font-mono">
            {rupiah(totalTunggakanAktif)}
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Termasuk denda berjalan {rupiah(totalDendaAktif)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-500">Piutang Macet (&gt;60 Hari)</p>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {macetSubs.length} Konsumen
          </p>
          <p className="mt-2 text-xs text-slate-500">Nilai macet: {rupiah(totalNilaiMacet)}</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-500">Tingkat Kolektibilitas</p>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200/70">
              Lancar
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
            {persenLangsung(collectibilityPct)} Lancar
          </p>
          <p className="mt-2 text-xs text-slate-500">Target 98.0% sebelum serah terima paket</p>
        </div>
      </div>

      {/* Master-Detail 2 Columns */}
      {loading ? (
        <Spinner label="Memuat daftar tunggakan & kartu cicilan..." />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
          {/* Left Panel: Daftar Tunggakan & Macet */}
          <div className="lg:col-span-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3 print:hidden">
            <h2 className="text-sm font-bold text-slate-900">Daftar Tunggakan &amp; Macet</h2>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, no. kontrak, paket..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            {/* Filter Pills */}
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'macet', label: 'Macet >60 Hr' },
                  { id: '1-30', label: '1-30 Hr' },
                  { id: '31-60', label: '31-60 Hr' },
                  { id: 'lancar', label: 'Lancar' },
                ] as { id: ListFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setListFilter(tab.id)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    listFilter === tab.id
                      ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-300'
                      : 'bg-slate-50 text-slate-600 hover:bg-slate-100 ring-1 ring-slate-200/70'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Contract Cards */}
            <div className="max-h-[640px] overflow-y-auto space-y-2.5 pr-0.5">
              {filteredList.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  Tidak ada kontrak pada filter ini.
                </p>
              ) : (
                filteredList.map((s) => {
                  const isActive = s.subscription_id === selectedSubId;
                  const od = s.subscription_status === 'active' ? (s.max_days_overdue ?? 0) : 0;
                  const unpaidCount = Math.max(
                    0,
                    (s.total_installments ?? 0) - (s.paid_installments ?? 0)
                  );
                  return (
                    <button
                      key={s.subscription_id ?? s.contract_number}
                      type="button"
                      onClick={() => s.subscription_id && setSelectedSubId(s.subscription_id)}
                      className={`w-full text-left rounded-xl p-3.5 transition-all cursor-pointer ${
                        isActive
                          ? 'border-2 border-blue-600 bg-blue-50/40 shadow-xs'
                          : 'border border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900 leading-snug">
                          {s.consumer_name} ({s.contract_number})
                        </p>
                        <span className="font-mono text-xs font-bold text-slate-900 shrink-0">
                          {rupiah(getMonthly(s))}/bln
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">{s.package_name}</p>
                      {isSuperAdmin && (
                        <div className="mt-1">
                          <TenantBadge tenantId={s.tenant_id} />
                        </div>
                      )}
                      <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-600">
                          {s.subscription_status === 'completed'
                            ? 'Lunas seluruh angsuran'
                            : od > 0
                              ? `Sisa ${unpaidCount} bln (Terlambat ${od} Hr)`
                              : `Progres: ${s.paid_installments ?? 0}/${s.total_installments ?? 0} bln`}
                        </span>
                        {s.subscription_status === 'completed' ? (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                            Lunas
                          </span>
                        ) : od > 60 ? (
                          <span className="rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">
                            Macet &gt;60 Hari
                          </span>
                        ) : od > 0 ? (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                            Terlambat {od} Hr
                          </span>
                        ) : (
                          <span className="rounded-full bg-blue-50 px-2 py-0.5 font-semibold text-blue-700">
                            Lancar
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Panel: KARTU CICILAN KONSUMEN */}
          <div className="lg:col-span-8 rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-xs space-y-5">
            {!selectedSub ? (
              <div className="py-16 text-center text-sm text-slate-500">
                Pilih salah satu kontrak di daftar sebelah kiri untuk melihat kartu cicilan.
              </div>
            ) : (
              <>
                {/* Card Header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold tracking-tight text-slate-900">
                      KARTU CICILAN KONSUMEN • No. Kontrak: {selectedSub.contract_number}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      <strong className="text-slate-800">{selectedSub.consumer_name}</strong> • No. WA:{' '}
                      <span className="font-mono">{selectedSub.consumer_phone}</span> • Kolektor:{' '}
                      {selectedSub.collector_name} ({selectedSub.collector_code})
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {selectedSub.package_name} • Nilai Kontrak:{' '}
                      <strong className="font-mono text-slate-800">
                        {rupiah(selectedSub.total_package_price)}
                      </strong>{' '}
                      • Tenor: {selectedSub.tenor_months} Bulan • Cicilan:{' '}
                      <span className="font-mono">{rupiah(getMonthly(selectedSub))}/bln</span>
                    </p>
                  </div>

                  {selectedSub.subscription_status === 'completed' ? (
                    <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                      Lunas
                    </span>
                  ) : (selectedSub.max_days_overdue ?? 0) > 60 ? (
                    <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
                      Macet {selectedSub.max_days_overdue} Hari
                    </span>
                  ) : (selectedSub.max_days_overdue ?? 0) > 0 ? (
                    <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
                      Terlambat {selectedSub.max_days_overdue} Hari
                    </span>
                  ) : (
                    <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 ring-1 ring-blue-200">
                      Lancar
                    </span>
                  )}
                </div>

                {/* Progress Bar */}
                <div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-blue-600 transition-all duration-300"
                      style={{ width: `${paidPercent}%` }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-slate-600">
                    <strong className="text-slate-900">{paidPercent}% Terbayar</strong> (
                    {selectedSub.paid_installments ?? 0} dari {selectedSub.total_installments ?? 0}{' '}
                    cicilan) • Sisa Tagihan:{' '}
                    <strong className="font-mono text-slate-900">
                      {rupiah(selectedSub.total_remaining_principal ?? 0)}
                    </strong>
                    {(selectedSub.total_late_fee_due ?? 0) > 0 && (
                      <span className="text-rose-600 font-semibold">
                        {' '}
                        + Denda {rupiah(selectedSub.total_late_fee_due)}
                      </span>
                    )}
                  </p>
                </div>

                {/* Installment Table */}
                <div>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      Jadwal Angsuran &amp; Status Pembayaran
                    </h3>
                    {pendingSubPayments.length > 0 && (
                      <Link
                        href="/admin/verifikasi-setoran"
                        className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 transition-colors"
                      >
                        <Clock className="h-3 w-3 text-amber-600" />
                        <span>
                          {pendingSubPayments.length} setoran menunggu verifikasi (
                          {rupiah(pendingSubPayments.reduce((s, p) => s + p.amount, 0))}) →
                        </span>
                      </Link>
                    )}
                  </div>

                  {pendingSubPayments.length > 0 && (
                    <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 space-y-1">
                      <p className="font-semibold flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        <span>
                          Ada {pendingSubPayments.length} setoran berstatus Menunggu Verifikasi (belum memotong jadwal angsuran):
                        </span>
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {pendingSubPayments.map((p) => (
                          <span
                            key={p.id}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-white px-2 py-0.5 text-[11px] font-mono text-amber-900"
                          >
                            <strong>{p.receipt_number}</strong> • {rupiah(p.amount)} ({PAYMENT_METHOD_LABELS[p.payment_method]}) • {tanggalJamWIB(p.paid_at)}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {detailLoading ? (
                    <Spinner label="Memuat jadwal angsuran..." />
                  ) : (
                    <div className="rounded-xl border border-slate-200/80 overflow-hidden">
                      <Table>
                        <Thead>
                          <Tr>
                            <Th className="w-12">Bln</Th>
                            <Th>Jatuh Tempo</Th>
                            <Th align="right">Tagihan &amp; Denda</Th>
                            <Th align="right">Total / Terbayar</Th>
                            <Th>Tgl Bayar &amp; Ref</Th>
                            <Th>Status</Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {installments.map((inst) => {
                            const isPaid = inst.installment_status === 'paid';
                            const isPartial = inst.installment_status === 'partial';
                            const od = !isPaid ? (inst.days_overdue ?? 0) : 0;
                            const totalTagihan = (inst.amount_due ?? 0) + (inst.net_late_fee_due ?? 0);
                            const matchedPay =
                              isPaid || isPartial ? getPaymentForInstallment(inst, paidCounter++) : null;
                            const refCode = matchedPay?.receipt_number ?? '-';
                            const paidDateVal = inst.paid_at ?? matchedPay?.paid_at ?? null;
                            return (
                              <Tr
                                key={inst.installment_id ?? inst.installment_no}
                                className={od > 0 ? 'bg-rose-50/40' : ''}
                              >
                                <Td className="font-mono font-semibold text-slate-900">
                                  {inst.installment_no === 0
                                    ? 'DP'
                                    : String(inst.installment_no).padStart(2, '0')}
                                </Td>
                                <Td className="text-slate-700">
                                  <div className="inline-flex items-center gap-1.5">
                                    <span>{tanggalWIB(inst.due_date)}</span>
                                    {!isPaid &&
                                      !inst.is_down_payment &&
                                      inst.installment_id &&
                                      selectedSub.subscription_status === 'active' && (
                                        <button
                                          type="button"
                                          title={`Ubah tanggal jatuh tempo Bulan ke-${inst.installment_no}`}
                                          aria-label={`Ubah jadwal Bulan ke-${inst.installment_no}`}
                                          onClick={() => {
                                            setRescheduleInstId(inst.installment_id ?? null);
                                            setRescheduleModalOpen(true);
                                          }}
                                          className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 transition-colors cursor-pointer print:hidden"
                                        >
                                          <Pencil className="h-3 w-3" />
                                        </button>
                                      )}
                                  </div>
                                </Td>
                                <Td align="right" className="font-mono tabular-nums">
                                  <p className="text-slate-800">{rupiah(inst.amount_due)}</p>
                                  {(inst.net_late_fee_due ?? 0) > 0 && (
                                    <p className="text-[10.5px] font-semibold text-rose-600">
                                      +Denda {rupiah(inst.net_late_fee_due)}
                                    </p>
                                  )}
                                </Td>
                                <Td align="right" className="font-mono tabular-nums">
                                  <p className="font-semibold text-slate-900">{rupiah(totalTagihan)}</p>
                                  <p className="text-[10.5px] text-emerald-700">
                                    Bayar: {rupiah((inst.amount_paid ?? 0) + (inst.late_fee_paid ?? 0))}
                                  </p>
                                </Td>
                                <Td>
                                  <p className="text-slate-700">
                                    {paidDateVal ? tanggalWIB(paidDateVal) : '-'}
                                  </p>
                                  {refCode !== '-' && (
                                    <p className="font-mono text-[10.5px] text-slate-500">{refCode}</p>
                                  )}
                                </Td>
                                <Td>
                                  {isPaid ? (
                                    <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                      Lunas
                                    </span>
                                  ) : od > 0 ? (
                                    <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                      Telat {od} Hr
                                    </span>
                                  ) : isPartial ? (
                                    <span className="inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                                      Sebagian
                                    </span>
                                  ) : (
                                    <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                                      Belum JT
                                    </span>
                                  )}
                                </Td>
                              </Tr>
                            );
                          })}
                        </Tbody>
                      </Table>
                    </div>
                  )}
                </div>

                {/* Bottom Amber Action Strip (Cicilan.jpeg) */}
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 p-4 space-y-3 print:hidden">
                  <div className="flex items-center gap-2 text-xs text-amber-900">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                    <p>
                      <strong>Kolektor Terkait:</strong> {selectedSub.collector_name} (
                      {selectedSub.collector_code}) • Total Denda Berjalan:{' '}
                      <strong className="font-mono">{rupiah(selectedSub.total_late_fee_due ?? 0)}</strong>
                      {selectedSub.credit_balance ? (
                        <>
                          {' '}
                          • Saldo Kredit Konsumen:{' '}
                          <strong className="font-mono">{rupiah(selectedSub.credit_balance)}</strong>
                        </>
                      ) : null}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <a
                      href={selectedWaLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 active:bg-emerald-800 transition-colors"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Kirim Pengingat WhatsApp
                    </a>
                    {selectedSub.subscription_status === 'active' && (
                      <button
                        type="button"
                        onClick={openManualPaymentModal}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 active:bg-blue-800 transition-colors cursor-pointer"
                      >
                        <PlusCircle className="h-3.5 w-3.5" />
                        Input Pembayaran Manual
                      </button>
                    )}
                    {selectedSub.subscription_status === 'active' && (
                      <button
                        type="button"
                        onClick={() => {
                          setRescheduleInstId(null);
                          setRescheduleModalOpen(true);
                        }}
                        disabled={
                          installments.filter(
                            (i) => i.installment_status !== 'paid' && !i.is_down_payment
                          ).length === 0
                        }
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 active:bg-indigo-800 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <CalendarClock className="h-3.5 w-3.5" />
                        Atur / Ubah Jadwal
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={openWaiveModal}
                      disabled={waivableInstallments.length === 0}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-amber-700 active:bg-amber-800 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Beri Keringanan / Hapus Denda
                    </button>
                  </div>
                </div>

                {/* Audit Log Keringanan Denda (ME-3) */}
                {subWaivers.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-slate-900">
                        Audit Log Keringanan Denda
                      </h3>
                      <span className="text-[11px] text-slate-500">
                        {subWaivers.length} catatan (installment_fee_waivers)
                      </span>
                    </div>
                    <div className="rounded-xl border border-slate-200/80 overflow-hidden">
                      <Table>
                        <Thead>
                          <Tr>
                            <Th>Waktu &amp; Alasan</Th>
                            <Th align="right">Nominal Dibebaskan</Th>
                            <Th>Status</Th>
                          </Tr>
                        </Thead>
                        <Tbody>
                          {subWaivers.map((w) => {
                            const isReversed = Boolean(w.reversed_at);
                            return (
                              <Tr key={w.id} className={isReversed ? 'bg-rose-50/30' : ''}>
                                <Td>
                                  <p className="text-xs font-medium text-slate-800">{w.reason}</p>
                                  <p className="text-[11px] text-slate-500">
                                    {tanggalJamWIB(w.waived_at)} •{' '}
                                    <span>{w.payment_id ? 'Saat Verifikasi Setoran' : 'Manual'}</span>
                                  </p>
                                  {isReversed && w.reversal_reason && (
                                    <p className="mt-0.5 text-[11px] text-rose-600">
                                      {w.reversal_reason}
                                    </p>
                                  )}
                                </Td>
                                <Td align="right" className="font-mono tabular-nums">
                                  <span
                                    className={
                                      isReversed
                                        ? 'text-slate-400 line-through font-semibold'
                                        : 'text-emerald-700 font-semibold'
                                    }
                                  >
                                    {rupiah(w.waived_amount)}
                                  </span>
                                </Td>
                                <Td>
                                  {isReversed ? (
                                    <Badge
                                      tone="danger"
                                      title={w.reversal_reason ?? 'Dibatalkan oleh reversal setoran'}
                                    >
                                      Dibatalkan (Reversal)
                                    </Badge>
                                  ) : (
                                    <Badge tone="success">Aktif</Badge>
                                  )}
                                </Td>
                              </Tr>
                            );
                          })}
                        </Tbody>
                      </Table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal Input Pembayaran Manual */}
      <Modal
        open={payModalOpen}
        onClose={() => !paySaving && setPayModalOpen(false)}
        headerTone="primary"
        title="Input Pembayaran Manual"
        subtitle={
          selectedSub
            ? `${selectedSub.consumer_name} • ${selectedSub.contract_number}`
            : undefined
        }
        maxWidth="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setPayModalOpen(false)} disabled={paySaving}>
              Batal
            </Button>
            <Button
              type="submit"
              form="form-manual-payment"
              loading={paySaving}
              disabled={payAmount <= 0 || (payNeedsProof && !payProofFile)}
            >
              {payAutoVerify ? 'Simpan & Verifikasi Sekarang' : 'Simpan ke Antrian Verifikasi'}
            </Button>
          </>
        }
      >
        <form id="form-manual-payment" onSubmit={handleManualPayment} className="space-y-4">
          <MoneyInput label="Nominal Setoran" tone="tinted" value={payAmount} onChange={setPayAmount} required />
          <Select
            label="Metode Pembayaran"
            tone="tinted"
            value={payMethod}
            onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
            options={(['cash', 'transfer', 'qris'] as PaymentMethod[]).map((m) => ({
              value: m,
              label: PAYMENT_METHOD_LABELS[m],
            }))}
          />

          <ProofUploader
            file={payProofFile}
            onChange={setPayProofFile}
            required={payNeedsProof}
            label={
              payNeedsProof
                ? `Bukti ${PAYMENT_METHOD_LABELS[payMethod]} (Wajib)`
                : 'Bukti Kwitansi Tunai (Opsional)'
            }
          />

          <label className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900 cursor-pointer">
            <input
              type="checkbox"
              checked={payAutoVerify}
              onChange={(e) => setPayAutoVerify(e.target.checked)}
              className="mt-0.5 rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500"
            />
            <span>
              <strong className="flex items-center gap-1 text-emerald-900">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Langsung Verifikasi &amp; Potong Angsuran Sekarang
              </strong>
              <span className="block text-[11px] text-emerald-800/80 mt-0.5">
                Tgl Bayar, Ref kwitansi, status Lunas/Sebagian, dan komisi kolektor langsung terisi otomatis. Lepas centang jika ingin lewat antrian Verifikasi Setoran.
              </span>
            </span>
          </label>

          <Textarea
            label="Catatan"
            tone="tinted"
            rows={2}
            value={payNotes}
            onChange={(e) => setPayNotes(e.target.value)}
          />
        </form>
      </Modal>

      {/* Modal Keringanan / Hapus Denda */}
      <Modal
        open={waiveModalOpen}
        onClose={() => !waiveSaving && setWaiveModalOpen(false)}
        headerTone="primary"
        title="Beri Keringanan / Hapus Denda"
        subtitle="Dicatat ke audit log installment_fee_waivers melalui RPC resmi."
        maxWidth="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setWaiveModalOpen(false)} disabled={waiveSaving}>
              Batal
            </Button>
            <Button
              type="submit"
              form="form-waive-fee"
              loading={waiveSaving}
              disabled={!waiveReason.trim() || waiveAmount <= 0}
            >
              Terapkan Keringanan
            </Button>
          </>
        }
      >
        <form id="form-waive-fee" onSubmit={handleWaiveFee} className="space-y-4">
          <Select
            label="Pilih Cicilan Berdenda"
            tone="tinted"
            required
            value={waiveInstId}
            onChange={(e) => {
              const id = e.target.value;
              setWaiveInstId(id);
              const found = waivableInstallments.find((i) => i.installment_id === id);
              if (found) setWaiveAmount(found.net_late_fee_due ?? 0);
            }}
            options={waivableInstallments.map((i) => ({
              value: i.installment_id!,
              label: `Bulan ke-${i.installment_no} (JT ${tanggalWIB(i.due_date)}) — Denda ${rupiah(i.net_late_fee_due)}`,
            }))}
          />
          <MoneyInput
            label="Nominal Denda yang Dibebaskan"
            tone="tinted"
            value={waiveAmount}
            onChange={setWaiveAmount}
            required
          />
          <Textarea
            label="Alasan Keringanan (Wajib)"
            tone="tinted"
            required
            rows={3}
            placeholder="Contoh: Konsumen mengalami musibah, disetujui bebas denda 100%"
            value={waiveReason}
            onChange={(e) => setWaiveReason(e.target.value)}
          />
        </form>
      </Modal>

      {/* Modal Atur / Ubah Jadwal Cicilan (Audit-Safe) */}
      {selectedSub?.subscription_id && (
        <RescheduleInstallmentsModal
          open={rescheduleModalOpen}
          onClose={() => {
            setRescheduleModalOpen(false);
            setRescheduleInstId(null);
          }}
          subscriptionId={selectedSub.subscription_id}
          contractNumber={selectedSub.contract_number ?? '-'}
          consumerName={selectedSub.consumer_name ?? '-'}
          installments={installments}
          initialInstallmentId={rescheduleInstId}
          onSuccess={async () => {
            await loadMaster(true);
            if (selectedSub.subscription_id) {
              await loadDetail(selectedSub.subscription_id);
            }
          }}
        />
      )}
    </div>
  );
}
