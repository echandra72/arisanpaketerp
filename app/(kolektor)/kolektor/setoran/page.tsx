'use client';

import * as React from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Award,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Info,
  Send,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchAppSettings,
  fetchInstallmentAgingBySubscription,
  fetchPayments,
  fetchSubscriptionOverviews,
} from '@/lib/queries';
import { submitPaymentRpc } from '@/lib/rpc';
import { uploadProofFile } from '@/lib/storage';
import { generateUuid, parseRupiahInteger, persenDariRasio, rupiah, tanggalJamWIB, tanggalWIB } from '@/lib/format';
import { PAYMENT_METHOD_LABELS } from '@/lib/constants';
import type {
  AppSettings,
  Payment,
  PaymentMethod,
  VInstallmentAging,
  VSubscriptionOverview,
} from '@/lib/types';
import { Badge, Button, ErrorBanner, Select, Spinner, useToast } from '@/components/ui';
import { ProofUploader } from '@/components/ProofUploader';
import { PaymentStatusBadge } from '@/components/AgingBadge';
import { KolektorNotificationBellButton } from '@/components/KolektorShell';
import { useSupabaseRealtime } from '@/lib/useRealtime';

/**
 * Catat Setoran Cicilan (/kolektor/setoran)
 * Selaras screenshot Mobile-APP #3 (Catat Setoran Cicilan):
 * - Header native (< Catat Setoran Cicilan ⓘ)
 * - Kartu konsumen & cicilan bulan berjalan + bar Sisa Tagihan (merah lembut)
 * - Input Nominal Setoran besar dengan prefix Rp & centang hijau
 * - 3 pill metode pembayaran (Tunai, Transfer Bank, QRIS)
 * - Dashed upload foto bukti transfer / kwitansi (bucket privat 'payment-proofs')
 * - Box Estimasi Reward 7% hijau-mint
 * - Tombol full-width biru "Kirim Setoran untuk Verifikasi"
 * Tulis: RPC rpc_submit_payment (selalu 'pending', idempotent). TANPA HPP!
 */
export default function KolektorSetoranPage() {
  return (
    <React.Suspense fallback={<Spinner label="Memuat formulir setoran..." />}>
      <KolektorSetoranContent />
    </React.Suspense>
  );
}

function KolektorSetoranContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [subs, setSubs] = React.useState<VSubscriptionOverview[]>([]);
  const [recentPayments, setRecentPayments] = React.useState<Payment[]>([]);
  const [unpaidInst, setUnpaidInst] = React.useState<VInstallmentAging[]>([]);
  const [settings, setSettings] = React.useState<AppSettings | null>(null);
  const [profileIds, setProfileIds] = React.useState<{ tenantId: string; collectorId: string } | null>(null);

  const [subscriptionId, setSubscriptionId] = React.useState(searchParams.get('subscriptionId') ?? '');
  const [pickingContract, setPickingContract] = React.useState(!searchParams.get('subscriptionId'));
  const [amount, setAmount] = React.useState(0);
  const [method, setMethod] = React.useState<PaymentMethod>('transfer');
  const [proofFile, setProofFile] = React.useState<File | null>(null);
  const [notes, setNotes] = React.useState('');
  const [showHistory, setShowHistory] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [submittedSuccess, setSubmittedSuccess] = React.useState(false);
  const idempotencyRef = React.useRef<string>(generateUuid());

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
      if (!user) throw new Error('Sesi login tidak ditemukan.');

      const [{ data: prof }, subList, payList, settList] = await Promise.all([
        supabase.from('profiles').select('tenant_id, collector_id').eq('id', user.id).single(),
        fetchSubscriptionOverviews(supabase),
        fetchPayments(supabase),
        fetchAppSettings(supabase),
      ]);

      if (prof?.tenant_id && prof?.collector_id) {
        setProfileIds({ tenantId: prof.tenant_id, collectorId: prof.collector_id });
      }
      const activeSubs = subList.filter((s) => s.subscription_status === 'active');
      setSubs(activeSubs);
      setRecentPayments(payList.slice(0, 15));
      setSettings(settList[0] ?? null);

      if (!subscriptionId && activeSubs[0]?.subscription_id) {
        setSubscriptionId(activeSubs[0].subscription_id);
        setPickingContract(false);
      }
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat data setoran.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [subscriptionId]);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(['payments', 'installments', 'subscriptions'], () => {
    void load(true);
  });

  // Fetch unpaid installments for selected contract & prefill nominal
  React.useEffect(() => {
    if (!subscriptionId) {
      setUnpaidInst([]);
      return;
    }
    const supabase = createClient();
    fetchInstallmentAgingBySubscription(supabase, subscriptionId)
      .then((list) => {
        const unpaid = list.filter((i) => i.installment_status !== 'paid');
        setUnpaidInst(unpaid);
        if (unpaid[0]?.total_amount_outstanding) {
          setAmount(unpaid[0].total_amount_outstanding);
        }
      })
      .catch(() => setUnpaidInst([]));
  }, [subscriptionId]);

  const selectedSub = subs.find((s) => s.subscription_id === subscriptionId) ?? null;
  const nextInstallment = unpaidInst[0] ?? null;
  const totalOutstandingAll = unpaidInst.reduce(
    (sum, i) => sum + (i.total_amount_outstanding ?? 0),
    0
  );
  const rewardRate = settings?.default_reward_rate ?? 0.07;
  const estReward = Math.round(amount * rewardRate);
  const needsProof = method === 'transfer' || method === 'qris';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subscriptionId) {
      toast.error('Kontrak belum dipilih', 'Pilih kontrak konsumen terlebih dahulu.');
      return;
    }
    if (amount <= 0) {
      toast.error('Nominal tidak valid', 'Masukkan nominal setoran lebih besar dari Rp 0.');
      return;
    }
    if (needsProof && !proofFile) {
      toast.error(
        'Bukti transfer wajib diunggah',
        'Metode Transfer Bank dan QRIS wajib melampirkan foto bukti.'
      );
      return;
    }
    if (!profileIds) {
      toast.error('Profil tidak lengkap', 'Tenant atau Collector ID tidak tersedia.');
      return;
    }

    setSubmitting(true);
    try {
      const supabase = createClient();
      let proofPath: string | undefined;

      if (proofFile) {
        proofPath = await uploadProofFile(
          supabase,
          profileIds.tenantId,
          profileIds.collectorId,
          proofFile,
          'setoran'
        );
      }

      await submitPaymentRpc(supabase, {
        p_subscription_id: subscriptionId,
        p_amount: amount,
        p_payment_method: method,
        p_proof_path: proofPath,
        p_target_installment_id: nextInstallment?.installment_id ?? undefined,
        p_notes: notes.trim() || undefined,
        p_idempotency_key: idempotencyRef.current,
      });

      idempotencyRef.current = generateUuid();
      setSubmittedSuccess(true);
      setProofFile(null);
      setNotes('');
      toast.success(
        'Setoran terkirim untuk verifikasi!',
        'Estimasi reward otomatis tampil di menu Reward (Pending).'
      );
      await load();
    } catch (err) {
      toast.error('Gagal mencatat setoran', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <Spinner label="Memuat formulir setoran..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  const formattedInput =
    amount > 0 ? new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(amount) : '';

  const tenor = selectedSub?.tenor_months ?? 12;
  const instNo = nextInstallment?.installment_no ?? (selectedSub?.paid_installments ?? 0) + 1;

  return (
    <div className="space-y-4">
      {/* Native Top Bar (< Catat Setoran Cicilan ⓘ) */}
      <div className="flex items-center justify-between border-b border-slate-200/80 pb-3">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Kembali"
          className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <h1 className="text-base font-bold tracking-tight text-slate-900">Catat Setoran Cicilan</h1>
        <div className="flex items-center gap-0.5">
          <KolektorNotificationBellButton />
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            title="Lihat riwayat setoran terakhir"
            className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors cursor-pointer ${
              showHistory ? 'bg-blue-50 text-blue-600' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Info className="h-5 w-5" />
          </button>
        </div>
      </div>

      {submittedSuccess && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
          <CheckCircle2 className="h-4.5 w-4.5 text-emerald-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Setoran berhasil dikirim ke Admin!</p>
            <p className="text-emerald-800/80 mt-0.5">
              Menunggu verifikasi Admin; komisi {persenDariRasio(rewardRate)} akan langsung aktif setelah
              disetujui.
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Consumer & Installment Summary Card */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3">
          {pickingContract || !selectedSub ? (
            <Select
              label="Pilih Kontrak Konsumen (Aktif)"
              required
              placeholder="-- Pilih kontrak konsumen --"
              value={subscriptionId}
              onChange={(e) => {
                setSubscriptionId(e.target.value);
                setPickingContract(false);
                setSubmittedSuccess(false);
              }}
              options={subs.map((s) => ({
                value: s.subscription_id ?? '',
                label: `${s.consumer_name} — ${s.package_name} (${s.contract_number})`,
              }))}
            />
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {selectedSub.consumer_name}
                  </p>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                    • {selectedSub.package_name} ({tenor} Bln)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPickingContract(true)}
                  className="text-xs font-semibold text-blue-600 hover:underline shrink-0 cursor-pointer"
                >
                  Ganti
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Calendar className="h-4 w-4 text-slate-400" />
                  Cicilan Bulan ke-{String(instNo).padStart(2, '0')} dari {tenor} (
                  {String(instNo).padStart(2, '0')}/{tenor})
                </span>
                <span className="shrink-0">
                  Jatuh Tempo: {tanggalWIB(nextInstallment?.due_date ?? selectedSub.next_due_date)}
                </span>
              </div>

              {/* Soft Rose Remaining Bill Bar */}
              <div className="rounded-xl border border-rose-200/80 bg-rose-50/70 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-rose-700 font-mono">
                  Sisa Tagihan: {rupiah(nextInstallment?.total_amount_outstanding ?? selectedSub.total_remaining_principal)}
                </span>
                {(nextInstallment?.net_late_fee_due ?? 0) > 0 && (
                  <span className="text-[11px] font-semibold text-rose-600">
                    (+denda {rupiah(nextInstallment?.net_late_fee_due)})
                  </span>
                )}
              </div>

              {/* Quick Fill Chips */}
              {nextInstallment && (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAmount(nextInstallment.remaining_principal ?? 0)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 cursor-pointer"
                  >
                    Pokok {rupiah(nextInstallment.remaining_principal)}
                  </button>
                  {(nextInstallment.net_late_fee_due ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => setAmount(nextInstallment.total_amount_outstanding ?? 0)}
                      className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                    >
                      +Denda {rupiah(nextInstallment.total_amount_outstanding)}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAmount(totalOutstandingAll)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                  >
                    Lunas Semua {rupiah(totalOutstandingAll)}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* NOMINAL SETORAN (Big Rounded Input with Rp + Green Check) */}
        <div className="space-y-1.5">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
            Nominal Setoran
          </label>
          <div className="relative flex items-center">
            <span className="pointer-events-none absolute left-4 text-base font-medium text-slate-400">
              Rp
            </span>
            <input
              type="text"
              inputMode="numeric"
              required
              value={formattedInput}
              onChange={(e) => setAmount(parseRupiahInteger(e.target.value))}
              placeholder="150.000"
              className="h-14 w-full rounded-2xl border border-slate-200 bg-white pl-12 pr-12 font-mono text-2xl font-bold text-slate-900 shadow-2xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            {amount > 0 && (
              <Check className="pointer-events-none absolute right-4 h-5 w-5 text-emerald-500" />
            )}
          </div>
        </div>

        {/* METODE PEMBAYARAN (3 Rounded-Full Pills) */}
        <div className="space-y-2">
          <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
            Metode Pembayaran
          </label>
          <div className="flex flex-wrap gap-2">
            {(['cash', 'transfer', 'qris'] as PaymentMethod[]).map((m) => {
              const active = method === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethod(m)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {active && <Check className="h-4 w-4" />}
                  <span>{PAYMENT_METHOD_LABELS[m]}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* FOTO BUKTI TRANSFER / KWITANSI */}
        <ProofUploader
          file={proofFile}
          onChange={setProofFile}
          required={needsProof}
          label={
            needsProof
              ? 'Foto Bukti Transfer / Kwitansi'
              : 'Foto Bukti Kwitansi Tunai (Opsional)'
          }
        />

        {/* Catatan Ringkas */}
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Catatan opsional (mis. transfer dari rekening keluarga)..."
          className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
        />

        {/* Mint-Green Reward Callout */}
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-[#ECFDF5] p-4">
          <Award className="h-7 w-7 shrink-0 text-emerald-600" />
          <div>
            <p className="text-sm font-bold text-emerald-800">
              Estimasi Reward {persenDariRasio(rewardRate)}:{' '}
              <span className="font-mono">{rupiah(estReward)}</span>
            </p>
            <p className="text-xs text-emerald-700/80">
              (Pending Verifikasi Admin • Masuk Saldo Setelah Disetujui)
            </p>
          </div>
        </div>

        {/* Full-Width Royal Blue CTA */}
        <div className="space-y-2 pt-1">
          <Button
            type="submit"
            size="lg"
            loading={submitting}
            disabled={!subscriptionId || amount <= 0}
            className="h-12 w-full rounded-2xl text-sm font-bold shadow-sm"
          >
            <Send className="h-4 w-4" />
            Kirim Setoran untuk Verifikasi
          </Button>
          <p className="text-center text-[11px] text-slate-400">
            Setoran akan diperiksa oleh admin dalam waktu maksimal 1×24 jam.
          </p>
        </div>
      </form>

      {/* Collapsible Recent Payments History */}
      <div className="pt-2">
        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <span>Riwayat Setoran Terakhir ({recentPayments.length})</span>
          <span className="text-blue-600">{showHistory ? 'Tutup' : 'Lihat'}</span>
        </button>

        {showHistory && (
          <div className="mt-2.5 space-y-2">
            {recentPayments.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">Belum ada riwayat setoran.</p>
            ) : (
              recentPayments.map((p) => {
                const sm = subs.find((s) => s.subscription_id === p.subscription_id);
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-bold text-slate-900">{rupiah(p.amount)}</span>
                        <Badge tone="neutral">{PAYMENT_METHOD_LABELS[p.payment_method]}</Badge>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-slate-600">
                        {sm ? `${sm.consumer_name} • ${sm.contract_number}` : p.receipt_number}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400">
                        <Clock className="h-3 w-3" />
                        {tanggalJamWIB(p.paid_at)}
                      </p>
                    </div>
                    <PaymentStatusBadge status={p.status} />
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
