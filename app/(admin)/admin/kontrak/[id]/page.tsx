'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Ban,
  CalendarClock,
  ExternalLink,
  HandHeart,
  History,
  PlusCircle,
  RotateCcw,
  Truck,
  Wallet,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchArisanPeriods,
  fetchCreditMovementsBySubscription,
  fetchFeeWaiversBySubscription,
  fetchInstallmentAgingBySubscription,
  fetchPayments,
  fetchRescheduleLogsBySubscription,
  fetchSubscriptionItemsAdmin,
  fetchSubscriptionOverviewById,
  fetchSubscriptionsByConsumer,
} from '@/lib/queries';
import {
  cancelSubscriptionRpc,
  refundCreditBalanceRpc,
  waiveInstallmentLateFeeRpc,
} from '@/lib/rpc';
import { getSignedProofUrl, uploadProofFile } from '@/lib/storage';
import { generateUuid, rupiah, tanggalJamWIB, tanggalWIB } from '@/lib/format';
import {
  CREDIT_MOVEMENT_TYPE_LABELS,
  FULFILLMENT_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  REFUND_METHOD_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
} from '@/lib/constants';
import type {
  ArisanPeriod,
  CreditMovementType,
  FulfillmentStatus,
  InstallmentFeeWaiver,
  InstallmentRescheduleLog,
  Payment,
  RefundMethod,
  SubscriptionCreditMovement,
  SubscriptionItem,
  VInstallmentAging,
  VSubscriptionOverview,
} from '@/lib/types';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  EmptyState,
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
import {
  AgingBadge,
  FulfillmentStatusBadge,
  InstallmentStatusBadge,
  PaymentStatusBadge,
  SubscriptionStatusBadge,
} from '@/components/AgingBadge';
import { useAdminTenant } from '@/components/AdminShell';
import { MoneyInput } from '@/components/MoneyInput';
import { ProofUploader } from '@/components/ProofUploader';
import { RescheduleInstallmentsModal } from '@/components/RescheduleInstallmentsModal';
import { RupiahCell } from '@/components/RupiahCell';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { useSupabaseRealtime } from '@/lib/useRealtime';

/**
 * Detail Kontrak & Kartu Cicilan Admin (/admin/kontrak/[id])
 * Sumber data: v_subscription_overview, subscription_items (termasuk HPP terkunci — Admin only),
 *              v_installment_aging, installment_fee_waivers, payments
 * Tulis:
 *   - Keringanan denda: RPC rpc_waive_installment_late_fee
 *   - Batalkan kontrak: RPC rpc_cancel_subscription
 *   - Fulfillment status/delivered_at (non-finansial): UPDATE langsung public.subscriptions
 */
export default function AdminKontrakDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const subscriptionId = params.id;
  const toast = useToast();
  const { session } = useAdminTenant();
  const isAdminRole = ['super_admin', 'owner', 'admin'].includes(session?.profile.role ?? '');

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [sub, setSub] = React.useState<VSubscriptionOverview | null>(null);
  const [siblingContracts, setSiblingContracts] = React.useState<VSubscriptionOverview[]>([]);
  const [periods, setPeriods] = React.useState<ArisanPeriod[]>([]);
  const [items, setItems] = React.useState<SubscriptionItem[]>([]);
  const [installments, setInstallments] = React.useState<VInstallmentAging[]>([]);
  const [waivers, setWaivers] = React.useState<InstallmentFeeWaiver[]>([]);
  const [rescheduleLogs, setRescheduleLogs] = React.useState<InstallmentRescheduleLog[]>([]);
  const [creditMovements, setCreditMovements] = React.useState<SubscriptionCreditMovement[]>([]);
  const [payments, setPayments] = React.useState<Payment[]>([]);

  // Fulfillment update (kolom non-finansial)
  const [fulfillment, setFulfillment] = React.useState<FulfillmentStatus>('pending');
  const [savingFulfillment, setSavingFulfillment] = React.useState(false);

  // Modal keringanan denda
  const [waiveTarget, setWaiveTarget] = React.useState<VInstallmentAging | null>(null);
  const [waiveAmount, setWaiveAmount] = React.useState(0);
  const [waiveReason, setWaiveReason] = React.useState('');
  const [actionLoading, setActionLoading] = React.useState(false);

  // Modal atur / ubah jadwal cicilan (audit-safe)
  const [rescheduleOpen, setRescheduleOpen] = React.useState(false);
  const [rescheduleInstId, setRescheduleInstId] = React.useState<string | null>(null);

  // Modal Refund Saldo Kredit (ME-4a — via rpc_refund_credit_balance)
  const [refundOpen, setRefundOpen] = React.useState(false);
  const [refundAmount, setRefundAmount] = React.useState(0);
  const [refundMethod, setRefundMethod] = React.useState<RefundMethod>('transfer');
  const [refundProofFile, setRefundProofFile] = React.useState<File | null>(null);
  const [refundReason, setRefundReason] = React.useState('');
  const [refundSaving, setRefundSaving] = React.useState(false);
  const [openingProofId, setOpeningProofId] = React.useState<string | null>(null);
  const refundIdempotencyRef = React.useRef<string>(generateUuid());

  // Modal batalkan kontrak
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState('');
  const [reverseRewards, setReverseRewards] = React.useState(true);
  const [showGuide, setShowGuide] = React.useState(false);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [subData, itemList, instList, waiverList, rescheduleList, creditList, payList, perList] =
        await Promise.all([
          fetchSubscriptionOverviewById(supabase, subscriptionId),
          fetchSubscriptionItemsAdmin(supabase, subscriptionId),
          fetchInstallmentAgingBySubscription(supabase, subscriptionId),
          fetchFeeWaiversBySubscription(supabase, subscriptionId),
          fetchRescheduleLogsBySubscription(supabase, subscriptionId),
          fetchCreditMovementsBySubscription(supabase, subscriptionId),
          fetchPayments(supabase, { subscriptionId }),
          fetchArisanPeriods(supabase),
        ]);
      setSub(subData);
      if (subData?.fulfillment_status) setFulfillment(subData.fulfillment_status);
      setItems(itemList);
      setInstallments(instList);
      setWaivers(waiverList);
      setRescheduleLogs(rescheduleList);
      setCreditMovements(creditList);
      setPayments(payList);
      setPeriods(perList);

      if (subData?.consumer_id) {
        const siblings = await fetchSubscriptionsByConsumer(supabase, subData.consumer_id);
        setSiblingContracts(siblings);
      } else {
        setSiblingContracts([]);
      }
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat detail kontrak.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [subscriptionId]);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(
    [
      'subscriptions',
      'installments',
      'installment_fee_waivers',
      'installment_reschedule_logs',
      'subscription_credit_movements',
      'payments',
    ],
    () => {
      void load(true);
    }
  );

  const handleSaveFulfillment = async () => {
    if (!sub?.subscription_id) return;
    setSavingFulfillment(true);
    try {
      const supabase = createClient();
      // Hanya kolom NON-FINANSIAL (fulfillment_status & delivered_at) — diizinkan trigger & RLS
      const { error: updErr } = await supabase
        .from('subscriptions')
        .update({
          fulfillment_status: fulfillment,
          delivered_at: fulfillment === 'delivered' ? new Date().toISOString() : null,
        })
        .eq('id', sub.subscription_id);

      if (updErr) throw new Error(updErr.message);
      toast.success('Status pemenuhan diperbarui', `Status paket kini: ${FULFILLMENT_STATUS_LABELS[fulfillment]}.`);
      await load();
    } catch (err) {
      toast.error('Gagal memperbarui fulfillment', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSavingFulfillment(false);
    }
  };

  const handleWaive = async () => {
    if (!waiveTarget?.installment_id) return;
    setActionLoading(true);
    try {
      const supabase = createClient();
      const res = await waiveInstallmentLateFeeRpc(supabase, {
        p_installment_id: waiveTarget.installment_id,
        p_waive_amount: waiveAmount,
        p_reason: waiveReason.trim(),
      });
      toast.success(
        'Keringanan denda tercatat',
        `Dibebaskan ${rupiah(res.waived_amount)}, sisa denda: ${rupiah(res.remaining_fee_due)}.`
      );
      setWaiveTarget(null);
      setWaiveAmount(0);
      setWaiveReason('');
      await load();
    } catch (err) {
      toast.error('Gagal membebaskan denda', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelContract = async () => {
    if (!sub?.subscription_id) return;
    setActionLoading(true);
    try {
      const supabase = createClient();
      const res = await cancelSubscriptionRpc(supabase, {
        p_subscription_id: sub.subscription_id,
        p_reason: cancelReason.trim(),
        p_reverse_rewards: reverseRewards,
      });
      const extraZeroed =
        res.credit_zeroed && res.credit_zeroed > 0
          ? ` • Saldo kredit dinolkan: ${rupiah(res.credit_zeroed)}`
          : '';
      toast.success(
        `Kontrak ${res.contract_number} dibatalkan`,
        `Setoran pending ditolak: ${res.rejected_pending_count} • Reward di-reverse: ${rupiah(res.total_reward_reversed)}${extraZeroed}.`
      );
      setCancelOpen(false);
      setCancelReason('');
      await load();
    } catch (err) {
      toast.error('Gagal membatalkan kontrak', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setActionLoading(false);
    }
  };

  const openRefundModal = () => {
    const balance = Math.trunc(sub?.credit_balance ?? 0);
    if (balance <= 0) return;
    setRefundAmount(balance);
    setRefundMethod('transfer');
    setRefundProofFile(null);
    setRefundReason('');
    refundIdempotencyRef.current = generateUuid();
    setRefundOpen(true);
  };

  const refundNeedsProof = refundMethod !== 'cash';

  const handleRefundCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sub?.subscription_id || !sub.tenant_id) return;
    const maxBalance = Math.trunc(sub.credit_balance ?? 0);
    const normalizedAmount = Math.trunc(refundAmount);
    if (normalizedAmount <= 0 || normalizedAmount > maxBalance) {
      toast.error(
        'Nominal refund tidak valid',
        `Masukkan nominal antara Rp 1 hingga ${rupiah(maxBalance)}.`
      );
      return;
    }
    if (refundNeedsProof && !refundProofFile) {
      toast.error(
        'Bukti pengembalian wajib dilampirkan',
        'Metode non-tunai (Transfer / QRIS / Lainnya) wajib melampirkan bukti transfer.'
      );
      return;
    }

    setRefundSaving(true);
    try {
      const supabase = createClient();
      let proofPath: string | undefined;
      if (refundProofFile) {
        proofPath = await uploadProofFile(
          supabase,
          sub.tenant_id,
          sub.collector_id ?? 'refund',
          refundProofFile,
          'refund'
        );
      }

      const res = await refundCreditBalanceRpc(supabase, {
        p_subscription_id: sub.subscription_id,
        p_amount: normalizedAmount,
        p_refund_method: refundMethod,
        p_proof_path: proofPath,
        p_reason: refundReason.trim() || undefined,
        p_idempotency_key: refundIdempotencyRef.current,
      });

      refundIdempotencyRef.current = generateUuid();
      if (res.status === 'already_processed') {
        toast.info(
          'Permintaan refund sudah diproses sebelumnya',
          `Nominal ${rupiah(res.amount)} sudah tercatat pada ledger mutasi kredit.`
        );
      } else {
        toast.success(
          'Refund saldo kredit berhasil dicatat',
          `Dikembalikan ${rupiah(res.amount)} (${REFUND_METHOD_LABELS[refundMethod]}) • Sisa saldo kredit: ${rupiah(res.credit_balance_after ?? 0)}.`
        );
      }
      setRefundOpen(false);
      setRefundProofFile(null);
      setRefundReason('');
      await load();
    } catch (err) {
      toast.error(
        'Gagal memproses refund saldo kredit',
        err instanceof Error ? err.message : 'Terjadi kesalahan.'
      );
    } finally {
      setRefundSaving(false);
    }
  };

  const handleOpenCreditProof = async (movementId: string, proofPath: string) => {
    setOpeningProofId(movementId);
    try {
      const supabase = createClient();
      const signedUrl = await getSignedProofUrl(supabase, proofPath, 120);
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      toast.error(
        'Gagal membuka bukti refund',
        err instanceof Error ? err.message : 'Tautan tidak tersedia.'
      );
    } finally {
      setOpeningProofId(null);
    }
  };

  if (loading) return <Spinner label="Memuat detail kontrak..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;
  if (!sub) {
    return (
      <EmptyState
        title="Kontrak tidak ditemukan"
        action={
          <Link href="/admin/konsumen">
            <Button size="sm">Kembali ke Data Konsumen</Button>
          </Link>
        }
      />
    );
  }

  const totalLockedHpp = items.reduce((s, it) => s + (it.locked_subtotal_cost ?? 0), 0);
  const totalLockedSell = items.reduce((s, it) => s + (it.locked_subtotal_sell ?? 0), 0);
  const periodNameMap = new Map(periods.map((p) => [p.id, p.name]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            href="/admin/konsumen"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-blue-600"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Data Konsumen
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900">{sub.contract_number}</h1>
            <SubscriptionStatusBadge status={sub.subscription_status} />
            <FulfillmentStatusBadge status={sub.fulfillment_status} />
            <AgingBadge bucket={sub.contract_aging_status} />
          </div>
          <p className="text-sm text-slate-500">
            {sub.consumer_name} ({sub.consumer_code} • {sub.consumer_phone}) — Kolektor:{' '}
            <strong>{sub.collector_name}</strong> ({sub.collector_code})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <UsageGuideToggleButton
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
          />
          {sub.subscription_status !== 'cancelled' && sub.fulfillment_status !== 'delivered' && (
            <Button variant="danger" onClick={() => setCancelOpen(true)}>
              <Ban className="h-4 w-4" />
              Batalkan Kontrak
            </Button>
          )}
        </div>
      </div>

      {/* Switcher Riwayat Kontrak Konsumen Ini */}
      <div className="rounded-2xl border border-blue-200/80 bg-blue-50/50 px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-blue-950">
            <History className="h-4 w-4 text-blue-600 shrink-0" />
            <span>
              Riwayat Kontrak {sub.consumer_name} ({siblingContracts.length || 1} Kontrak)
            </span>
            {siblingContracts.length > 1 && (
              <span className="font-normal text-blue-800/80 hidden sm:inline">
                — klik nomor kontrak untuk berpindah antara kontrak aktif &amp; riwayat sebelumnya
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {siblingContracts.length > 5 && (
              <select
                value={sub.subscription_id ?? ''}
                onChange={(e) => {
                  if (e.target.value && e.target.value !== sub.subscription_id) {
                    router.push(`/admin/kontrak/${e.target.value}`);
                  }
                }}
                aria-label="Pilih Kontrak Konsumen"
                className="h-8 rounded-lg border border-blue-200 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
              >
                {siblingContracts.map((c) => {
                  const st = c.subscription_status
                    ? SUBSCRIPTION_STATUS_LABELS[c.subscription_status]
                    : '-';
                  const per = c.period_id ? periodNameMap.get(c.period_id) : undefined;
                  return (
                    <option key={c.subscription_id} value={c.subscription_id ?? ''}>
                      {c.contract_number} • {c.package_name} ({st})
                      {per ? ` — ${per}` : ''}
                    </option>
                  );
                })}
              </select>
            )}
            <Link
              href={`/admin/konsumen?q=${encodeURIComponent(sub.consumer_name ?? '')}`}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100/70 transition-colors"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Kelola / Kontrak Baru
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {(siblingContracts.length > 0 ? siblingContracts : [sub]).map((c) => {
            const isCurrent = c.subscription_id === sub.subscription_id;
            const st = c.subscription_status;
            const stLabel = st ? SUBSCRIPTION_STATUS_LABELS[st] : '-';
            const perName = c.period_id ? periodNameMap.get(c.period_id) : null;
            const statusPillClass = isCurrent
              ? 'bg-white/20 text-white'
              : st === 'completed'
                ? 'bg-emerald-100 text-emerald-800'
                : st === 'cancelled'
                  ? 'bg-rose-100 text-rose-700'
                  : 'bg-blue-100 text-blue-800';

            return (
              <Link
                key={c.subscription_id ?? c.contract_number}
                href={`/admin/kontrak/${c.subscription_id}`}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs transition-all ${
                  isCurrent
                    ? 'border-blue-600 bg-blue-600 text-white shadow-xs font-semibold'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-blue-400 hover:bg-blue-50/70 font-medium'
                }`}
              >
                <span className="font-mono font-bold">{c.contract_number}</span>
                <span className={isCurrent ? 'text-blue-100' : 'text-slate-400'}>•</span>
                <span className="truncate max-w-[160px]">{c.package_name}</span>
                {perName && (
                  <span
                    className={`hidden md:inline text-[10.5px] ${
                      isCurrent ? 'text-blue-100' : 'text-slate-500'
                    }`}
                  >
                    ({perName})
                  </span>
                )}
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${statusPillClass}`}>
                  {stLabel}
                </span>
              </Link>
            );
          })}
        </div>
      </div>

      <UsageGuideBanner
        open={showGuide}
        onToggle={() => setShowGuide((v) => !v)}
        title="Petunjuk Pemakaian — Detail Kontrak & Kartu Cicilan"
        summary="Kelola pemenuhan/pengiriman paket, rincian HPP terkunci, jadwal angsuran, keringanan denda, hingga pembatalan kontrak"
        steps={[
          <>
            <strong>Ringkasan Status &amp; 5 Kartu KPI:</strong> Header menampilkan status kontrak, status pengiriman
            paket, dan status aging terkini. Lima kartu KPI menunjukkan <em>Harga Paket Terkunci</em>,{' '}
            <em>Pokok Terbayar</em>, <em>Sisa Pokok</em>, <em>Denda Berjalan (WIB)</em>, dan{' '}
            <em>HPP Terkunci (Admin)</em>.
          </>,
          <>
            <strong>Perbarui Status Pengiriman / Pemenuhan Paket:</strong> Ubah status logistik dari{' '}
            <em>Belum Dibeli (Pending)</em> → <em>Sudah Dibeli / Siap (Procured)</em> →{' '}
            <em>Sudah Dikirim (Delivered)</em> lalu klik <strong>Simpan Status</strong>. Tanggal pengiriman tercatat
            otomatis ketika diubah menjadi <em>Sudah Dikirim</em>.
          </>,
          <>
            <strong>Kartu Cicilan &amp; Keringanan Denda:</strong> Periksa setiap jadwal angsuran bulanan, pokok
            terbayar, hari telat, dan denda berjalan. Pada angsuran yang memiliki denda aktif, klik tombol{' '}
            <strong>Bebaskan</strong> untuk memberi keringanan/penghapusan denda secara resmi (tercatat di riwayat
            waiver).
          </>,
          <>
            <strong>Snapshot Isi Paket Terkunci &amp; Riwayat Transaksi:</strong> Tabel isi paket menampilkan rincian
            item barang dan <em>HPP Terkunci</em> saat kontrak dibuat (tidak berubah meski harga master barang naik). Di
            bawahnya tersedia riwayat seluruh setoran (terverifikasi/menunggu/ditolak) dan log keringanan denda.
          </>,
          <>
            <strong>Pembatalan Kontrak (Sanksi / Pengunduran Diri):</strong> Selama paket belum berstatus{' '}
            <em>Sudah Dikirim</em>, tombol merah <strong>Batalkan Kontrak</strong> di kanan atas dapat digunakan dengan
            mengisi alasan resmi serta memilih opsi apakah <em>reward kolektor ikut di-reverse</em> atau dipertahankan.
          </>,
        ]}
        noteLabel="Catatan Penting"
        note={
          <>
            Pembatalan kontrak bersifat final: seluruh setoran yang masih berstatus <em>Menunggu Verifikasi</em> akan
            otomatis ditolak, dan jika opsi <strong>Reverse Reward</strong> dicentang, saldo komisi kolektor akan
            otomatis dikoreksi lewat baris reversal pada buku besar (ledger) reward.
          </>
        }
      />

      {/* KPI Kontrak */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Card>
          <CardBody className="p-4">
            <p className="text-xs text-slate-500">Harga Paket Terkunci</p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-900">{rupiah(sub.total_package_price)}</p>
            <p className="text-[11px] text-slate-500">{sub.package_name} ({sub.tenor_months} bln)</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="p-4">
            <p className="text-xs text-slate-500">Pokok Terbayar</p>
            <p className="mt-1 font-mono text-lg font-bold text-emerald-700">{rupiah(sub.total_principal_paid)}</p>
            <p className="text-[11px] text-slate-500">
              {sub.paid_installments}/{sub.total_installments} cicilan lunas
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="p-4">
            <p className="text-xs text-slate-500">Sisa Pokok</p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-900">{rupiah(sub.total_remaining_principal)}</p>
            <p className="text-[11px] text-slate-500">JT berikut: {tanggalWIB(sub.next_due_date)}</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="p-4">
            <p className="text-xs text-slate-500">Denda Berjalan (WIB)</p>
            <p className="mt-1 font-mono text-lg font-bold text-rose-600">{rupiah(sub.total_late_fee_due)}</p>
            <p className="text-[11px] text-slate-500">Telat maks: {sub.max_days_overdue ?? 0} hari</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="p-4">
            <p className="text-xs text-slate-500">HPP Terkunci (Admin)</p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-800">{rupiah(totalLockedHpp)}</p>
            <p className="text-[11px] text-slate-500">Snapshot saat kontrak dibuat</p>
          </CardBody>
        </Card>
      </div>

      {/* Saldo Kredit Kelebihan Bayar (ME-4a — Refund auditable via rpc_refund_credit_balance) */}
      {(sub.credit_balance ?? 0) > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50/90 px-4 py-3.5 text-sm text-sky-950 shadow-2xs">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-700 mt-0.5">
              <Wallet className="h-4.5 w-4.5" />
            </span>
            <div>
              <p className="font-bold">
                Saldo Kredit Kelebihan Bayar:{' '}
                <span className="font-mono text-sky-800">{rupiah(sub.credit_balance)}</span>
              </p>
              <p className="text-xs text-sky-800/90 mt-0.5">
                Berasal dari kelebihan bayar terverifikasi pada kontrak ini. Pengembalian (refund)
                dicatat otomatis di ledger mutasi kredit via RPC resmi.
              </p>
            </div>
          </div>
          {isAdminRole && (
            <Button type="button" onClick={openRefundModal}>
              <RotateCcw className="h-4 w-4" />
              Refund Saldo Kredit
            </Button>
          )}
        </div>
      )}

      {/* Status Pemenuhan / Pengiriman Paket (Non-Finansial) */}
      <Card>
        <CardHeader
          title="Status Pengadaan & Pengiriman Paket"
          subtitle="Pembaruan status fulfillment (non-finansial) memengaruhi pemantauan risiko kenaikan harga"
        />
        <CardBody className="flex flex-wrap items-end gap-3">
          <div className="w-64">
            <Select
              label="Status Fulfillment"
              value={fulfillment}
              onChange={(e) => setFulfillment(e.target.value as FulfillmentStatus)}
              options={(['pending', 'procured', 'delivered'] as FulfillmentStatus[]).map((f) => ({
                value: f,
                label: FULFILLMENT_STATUS_LABELS[f],
              }))}
            />
          </div>
          <Button
            onClick={handleSaveFulfillment}
            loading={savingFulfillment}
            disabled={fulfillment === sub.fulfillment_status}
          >
            <Truck className="h-4 w-4" />
            Simpan Status Pengiriman
          </Button>
        </CardBody>
      </Card>

      {/* Kartu Cicilan (v_installment_aging) */}
      <Card>
        <CardHeader
          title="Kartu Cicilan & Aging (WIB)"
          subtitle="Sumber: v_installment_aging — ubah jadwal & keringanan denda tercatat auditable via RPC resmi"
          action={
            sub.subscription_status === 'active' &&
            installments.some((i) => i.installment_status !== 'paid' && !i.is_down_payment) ? (
              <button
                type="button"
                onClick={() => {
                  setRescheduleInstId(null);
                  setRescheduleOpen(true);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 transition-colors cursor-pointer"
              >
                <CalendarClock className="h-3.5 w-3.5" />
                Atur / Ubah Jadwal
              </button>
            ) : undefined
          }
        />
        <CardBody className="p-0">
          <Table>
            <Thead>
              <Tr>
                <Th className="w-12">Ke</Th>
                <Th>Jatuh Tempo</Th>
                <Th align="right">Tagihan / Terbayar</Th>
                <Th align="right">Sisa Pokok</Th>
                <Th align="right">Denda Net</Th>
                <Th>Aging / Status</Th>
                <Th align="right">Aksi</Th>
              </Tr>
            </Thead>
            <Tbody>
              {installments.map((inst) => (
                <Tr key={inst.installment_id}>
                  <Td className="font-mono font-semibold">
                    {inst.is_down_payment ? 'DP' : `#${inst.installment_no}`}
                  </Td>
                  <Td>{tanggalWIB(inst.due_date)}</Td>
                  <Td align="right" className="font-mono tabular-nums">
                    <p className="font-semibold text-slate-900">{rupiah(inst.amount_due)}</p>
                    <p className="text-[11px] text-emerald-700">
                      Bayar: {rupiah(inst.amount_paid)}
                    </p>
                  </Td>
                  <Td align="right">
                    <RupiahCell amount={inst.remaining_principal} className="font-semibold" />
                  </Td>
                  <Td align="right">
                    <div>
                      <RupiahCell
                        amount={inst.net_late_fee_due}
                        className={(inst.net_late_fee_due ?? 0) > 0 ? 'text-rose-600 font-semibold' : 'text-slate-400'}
                      />
                      {(inst.late_fee_waived ?? 0) > 0 && (
                        <p className="text-[11px] text-emerald-700">
                          Bebas: {rupiah(inst.late_fee_waived)}
                        </p>
                      )}
                    </div>
                  </Td>
                  <Td>
                    <div className="flex flex-wrap items-center gap-1">
                      <InstallmentStatusBadge status={inst.installment_status} />
                      {inst.installment_status !== 'paid' && <AgingBadge bucket={inst.aging_bucket} />}
                    </div>
                  </Td>
                  <Td align="right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {inst.installment_status !== 'paid' &&
                        !inst.is_down_payment &&
                        inst.installment_id &&
                        sub.subscription_status === 'active' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setRescheduleInstId(inst.installment_id ?? null);
                              setRescheduleOpen(true);
                            }}
                          >
                            <CalendarClock className="h-3.5 w-3.5 text-indigo-600" />
                            Ubah Tgl
                          </Button>
                        )}
                      {(inst.net_late_fee_due ?? 0) > 0 && sub.subscription_status === 'active' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setWaiveTarget(inst);
                            setWaiveAmount(inst.net_late_fee_due ?? 0);
                            setWaiveReason('');
                          }}
                        >
                          <HandHeart className="h-3.5 w-3.5" />
                          Bebaskan
                        </Button>
                      ) : inst.installment_status === 'paid' || sub.subscription_status !== 'active' ? (
                        <span className="text-xs text-slate-400">—</span>
                      ) : null}
                    </div>
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </CardBody>
      </Card>

      {/* Snapshot Isi Paket (Admin melihat HPP terkunci & jual terkunci) */}
      <Card>
        <CardHeader
          title="Snapshot Isi Paket Terkunci (Admin — Termasuk HPP)"
          subtitle="Sumber: subscription_items (immutable)"
        />
        <CardBody className="p-0">
          <Table>
            <Thead>
              <Tr>
                <Th>SKU &amp; Nama Barang</Th>
                <Th align="right">Qty</Th>
                <Th align="right">HPP Satuan (Kunci)</Th>
                <Th align="right">Subtotal HPP</Th>
                <Th align="right">Harga Jual Satuan</Th>
                <Th align="right">Subtotal Jual</Th>
              </Tr>
            </Thead>
            <Tbody>
              {items.map((it) => (
                <Tr key={it.id}>
                  <Td>
                    <p className="font-semibold text-slate-900">{it.product_name}</p>
                    <p className="font-mono text-xs text-slate-500">{it.product_sku}</p>
                  </Td>
                  <Td align="right" className="font-mono">
                    {it.qty} {it.product_unit}
                  </Td>
                  <Td align="right">
                    <RupiahCell amount={it.locked_unit_cost_price} />
                  </Td>
                  <Td align="right">
                    <RupiahCell amount={it.locked_subtotal_cost} className="font-semibold" />
                  </Td>
                  <Td align="right">
                    <RupiahCell amount={it.locked_unit_sell_price} />
                  </Td>
                  <Td align="right">
                    <RupiahCell amount={it.locked_subtotal_sell} className="font-semibold" />
                  </Td>
                </Tr>
              ))}
              <Tr className="bg-slate-50 font-bold">
                <Td colSpan={3}>Total Snapshot BOM</Td>
                <Td align="right">
                  <RupiahCell amount={totalLockedHpp} className="font-bold" />
                </Td>
                <Td />
                <Td align="right">
                  <RupiahCell amount={totalLockedSell} className="font-bold" />
                </Td>
              </Tr>
            </Tbody>
          </Table>
        </CardBody>
      </Card>

      {/* Riwayat Setoran & Keringanan Denda */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Riwayat Setoran Kontrak" subtitle="Sumber: payments" />
          <CardBody className="p-0">
            {payments.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">Belum ada setoran.</div>
            ) : (
              <Table>
                <Thead>
                  <Tr>
                    <Th>Kwitansi</Th>
                    <Th align="right">Nominal</Th>
                    <Th>Status</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {payments.map((p) => (
                    <Tr key={p.id}>
                      <Td>
                        <p className="font-mono text-xs font-semibold">{p.receipt_number}</p>
                        <p className="text-[11px] text-slate-500">
                          {tanggalJamWIB(p.paid_at)} • {PAYMENT_METHOD_LABELS[p.payment_method]}
                        </p>
                      </Td>
                      <Td align="right">
                        <RupiahCell amount={p.amount} className="font-semibold" />
                      </Td>
                      <Td>
                        <PaymentStatusBadge status={p.status} />
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Audit Log Keringanan Denda" subtitle="Sumber: installment_fee_waivers" />
          <CardBody className="p-0">
            {waivers.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">Belum ada keringanan denda.</div>
            ) : (
              <Table>
                <Thead>
                  <Tr>
                    <Th>Waktu &amp; Alasan</Th>
                    <Th align="right">Nominal Dibebaskan</Th>
                    <Th>Status</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {waivers.map((w) => {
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
                            <p className="mt-0.5 text-[11px] text-rose-600">{w.reversal_reason}</p>
                          )}
                        </Td>
                        <Td align="right">
                          <RupiahCell
                            amount={w.waived_amount}
                            className={
                              isReversed
                                ? 'text-slate-400 line-through font-semibold'
                                : 'text-emerald-700 font-semibold'
                            }
                          />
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
            )}
          </CardBody>
        </Card>
      </div>

      {/* Audit Log Perubahan Jadwal Cicilan */}
      <Card>
        <CardHeader
          title="Audit Log Perubahan Jadwal Cicilan"
          subtitle="Sumber: installment_reschedule_logs (immutable — cicilan Lunas terkunci permanen)"
        />
        <CardBody className="p-0">
          {rescheduleLogs.length === 0 ? (
            <div className="p-5 text-center text-xs text-slate-500">
              Belum ada perubahan jadwal jatuh tempo pada kontrak ini.
            </div>
          ) : (
            <Table>
              <Thead>
                <Tr>
                  <Th>Waktu (WIB)</Th>
                  <Th>Cicilan</Th>
                  <Th>Perubahan Tanggal</Th>
                  <Th>Alasan Audit</Th>
                </Tr>
              </Thead>
              <Tbody>
                {rescheduleLogs.map((l) => (
                  <Tr key={l.id}>
                    <Td className="text-xs text-slate-500 whitespace-nowrap">
                      {tanggalJamWIB(l.created_at)}
                    </Td>
                    <Td className="font-mono text-xs font-semibold text-slate-900">
                      Bln #{String(l.installment_no).padStart(2, '0')}
                    </Td>
                    <Td className="text-xs whitespace-nowrap">
                      <span className="line-through text-slate-400">{tanggalWIB(l.old_due_date)}</span>
                      {' → '}
                      <strong className="text-indigo-700">{tanggalWIB(l.new_due_date)}</strong>
                    </Td>
                    <Td className="text-xs text-slate-700">{l.reason}</Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          )}
        </CardBody>
      </Card>

      {/* Riwayat Mutasi Kredit (ME-4a — subscription_credit_movements, created_at DESC) */}
      <Card>
        <CardHeader
          title="Riwayat Mutasi Kredit"
          subtitle="Sumber: subscription_credit_movements (immutable ledger — saldo kelebihan bayar & refund)"
          action={
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 border border-sky-200/80">
                Saldo Saat Ini: <strong className="font-mono">{rupiah(sub.credit_balance ?? 0)}</strong>
              </span>
              {(sub.credit_balance ?? 0) > 0 && isAdminRole && (
                <Button size="sm" type="button" onClick={openRefundModal}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  Refund Saldo Kredit
                </Button>
              )}
            </div>
          }
        />
        <CardBody className="p-0">
          {creditMovements.length === 0 ? (
            <div className="p-5 text-center text-xs text-slate-500">
              Belum ada mutasi saldo kredit pada kontrak ini.
            </div>
          ) : (
            <Table>
              <Thead>
                <Tr>
                  <Th>Tanggal (WIB)</Th>
                  <Th>Jenis</Th>
                  <Th align="right">Nominal</Th>
                  <Th>Metode</Th>
                  <Th>Alasan</Th>
                </Tr>
              </Thead>
              <Tbody>
                {creditMovements.map((m) => {
                  const isPos = m.amount > 0;
                  const typeTone: Record<
                    CreditMovementType,
                    'success' | 'danger' | 'warning' | 'info' | 'neutral'
                  > = {
                    credit_in: 'success',
                    credit_reversed: 'danger',
                    refund_out: 'info',
                    apply_out: 'warning',
                    adjustment: 'neutral',
                  };
                  return (
                    <Tr key={m.id}>
                      <Td className="text-xs text-slate-500 whitespace-nowrap">
                        {tanggalJamWIB(m.created_at)}
                      </Td>
                      <Td>
                        <Badge tone={typeTone[m.movement_type]}>
                          {CREDIT_MOVEMENT_TYPE_LABELS[m.movement_type]}
                        </Badge>
                      </Td>
                      <Td align="right" className="font-mono tabular-nums font-semibold">
                        <span className={isPos ? 'text-emerald-700' : 'text-rose-600'}>
                          {isPos ? `+${rupiah(m.amount)}` : `-${rupiah(Math.abs(m.amount))}`}
                        </span>
                      </Td>
                      <Td className="text-xs text-slate-700 whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <span>
                            {m.refund_method ? REFUND_METHOD_LABELS[m.refund_method] : '—'}
                          </span>
                          {m.proof_path && (
                            <button
                              type="button"
                              disabled={openingProofId === m.id}
                              onClick={() => handleOpenCreditProof(m.id, m.proof_path!)}
                              className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer disabled:opacity-50"
                            >
                              <ExternalLink className="h-3 w-3" />
                              {openingProofId === m.id ? 'Membuka...' : 'Bukti'}
                            </button>
                          )}
                        </div>
                      </Td>
                      <Td className="text-xs text-slate-700">{m.reason || '—'}</Td>
                    </Tr>
                  );
                })}
              </Tbody>
            </Table>
          )}
        </CardBody>
      </Card>

      {/* Modal Refund Saldo Kredit (ME-4a) */}
      <Modal
        open={refundOpen}
        onClose={() => !refundSaving && setRefundOpen(false)}
        headerTone="primary"
        title="Refund Saldo Kredit Konsumen"
        subtitle={`${sub.contract_number} • ${sub.consumer_name} — Saldo tersedia: ${rupiah(sub.credit_balance ?? 0)}`}
        maxWidth="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setRefundOpen(false)} disabled={refundSaving}>
              Batal
            </Button>
            <Button
              type="submit"
              form="form-refund-credit"
              loading={refundSaving}
              disabled={
                Math.trunc(refundAmount) <= 0 ||
                Math.trunc(refundAmount) > Math.trunc(sub.credit_balance ?? 0) ||
                (refundNeedsProof && !refundProofFile)
              }
            >
              <RotateCcw className="h-4 w-4" />
              Proses Refund Saldo
            </Button>
          </>
        }
      >
        <form id="form-refund-credit" onSubmit={handleRefundCredit} className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">Nominal Refund</span>
              <button
                type="button"
                onClick={() => setRefundAmount(Math.trunc(sub.credit_balance ?? 0))}
                className="font-semibold text-blue-600 hover:underline cursor-pointer"
              >
                Refund Semua ({rupiah(sub.credit_balance ?? 0)})
              </button>
            </div>
            <MoneyInput
              tone="tinted"
              value={refundAmount}
              onChange={(val) => setRefundAmount(Math.trunc(val))}
              max={Math.trunc(sub.credit_balance ?? 0)}
              required
            />
          </div>

          <Select
            label="Metode Pengembalian"
            tone="tinted"
            required
            value={refundMethod}
            onChange={(e) => {
              const next = e.target.value as RefundMethod;
              setRefundMethod(next);
            }}
            options={(['transfer', 'qris', 'cash', 'other'] as RefundMethod[]).map((m) => ({
              value: m,
              label: REFUND_METHOD_LABELS[m],
            }))}
          />

          <ProofUploader
            file={refundProofFile}
            onChange={setRefundProofFile}
            required={refundNeedsProof}
            label={
              refundNeedsProof
                ? 'Bukti Transfer / Pengembalian (Wajib untuk Non-Tunai)'
                : 'Bukti Kwitansi Tunai (Opsional)'
            }
          />

          <Textarea
            label="Alasan / Catatan Refund (Opsional)"
            tone="tinted"
            rows={2}
            placeholder="Contoh: Pengembalian kelebihan transfer akhir periode ke rekening konsumen"
            value={refundReason}
            onChange={(e) => setRefundReason(e.target.value)}
          />
        </form>
      </Modal>

      {/* Modal Atur / Ubah Jadwal Cicilan (Audit-Safe) */}
      {sub.subscription_id && (
        <RescheduleInstallmentsModal
          open={rescheduleOpen}
          onClose={() => {
            setRescheduleOpen(false);
            setRescheduleInstId(null);
          }}
          subscriptionId={sub.subscription_id}
          contractNumber={sub.contract_number ?? '-'}
          consumerName={sub.consumer_name ?? '-'}
          installments={installments}
          initialInstallmentId={rescheduleInstId}
          onSuccess={() => load(true)}
        />
      )}

      {/* Dialog Keringanan Denda */}
      <ConfirmDialog
        open={Boolean(waiveTarget)}
        onClose={() => setWaiveTarget(null)}
        onConfirm={handleWaive}
        loading={actionLoading}
        headerTone="primary"
        title="Berikan Keringanan / Pembebasan Denda"
        confirmLabel="Simpan Keringanan"
        confirmDisabled={waiveAmount <= 0 || !waiveReason.trim()}
        description={
          waiveTarget && (
            <>
              Cicilan <strong>#{waiveTarget.installment_no}</strong> memiliki sisa denda sebesar{' '}
              <strong className="font-mono text-rose-600">{rupiah(waiveTarget.net_late_fee_due)}</strong>.
              Tindakan ini dicatat permanen di audit log.
            </>
          )
        }
      >
        <div className="space-y-3">
          <MoneyInput
            label="Nominal Denda Dibebaskan"
            tone="tinted"
            value={waiveAmount}
            onChange={setWaiveAmount}
            max={waiveTarget?.net_late_fee_due ?? 0}
            required
          />
          <Textarea
            label="Alasan Keringanan Denda"
            tone="tinted"
            required
            rows={2}
            placeholder="Contoh: Konsumen terkena musibah / disetujui Owner"
            value={waiveReason}
            onChange={(e) => setWaiveReason(e.target.value)}
          />
        </div>
      </ConfirmDialog>

      {/* Dialog Batalkan Kontrak */}
      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={handleCancelContract}
        loading={actionLoading}
        variant="danger"
        title="Batalkan Kontrak Konsumen"
        confirmLabel="Ya, Batalkan Kontrak"
        confirmDisabled={!cancelReason.trim()}
        description={
          <>
            Kontrak <strong>{sub.contract_number}</strong> atas nama <strong>{sub.consumer_name}</strong>{' '}
            akan diubah menjadi <strong>Dibatalkan</strong>. Seluruh setoran pending pada kontrak ini akan
            otomatis ditolak.
          </>
        }
      >
        <div className="space-y-3">
          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={reverseRewards}
              onChange={(e) => setReverseRewards(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-rose-600"
            />
            <span>
              <strong className="text-slate-900">Balikkan (reverse) seluruh reward kolektor pada kontrak ini</strong>
              <span className="block text-slate-500">
                Disarankan aktif bila kontrak dibatalkan dengan pengembalian dana penuh.
              </span>
            </span>
          </label>
          <Textarea
            label="Alasan Pembatalan Kontrak"
            tone="tinted"
            required
            rows={3}
            placeholder="Contoh: Konsumen mengundurkan diri sebelum pengiriman"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
          />
        </div>
      </ConfirmDialog>
    </div>
  );
}
