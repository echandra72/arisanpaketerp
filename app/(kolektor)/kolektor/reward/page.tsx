'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  RotateCcw,
  Wallet,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchAppSettings,
  fetchCollectorRewardSummaries,
  fetchPayments,
  fetchRewardEntries,
  fetchRewardPayouts,
  fetchSubscriptionOverviews,
} from '@/lib/queries';
import { requestRewardPayoutRpc } from '@/lib/rpc';
import { generateUuid, persenDariRasio, rupiah, tanggalWIB } from '@/lib/format';
import type {
  AppSettings,
  CollectorRewardEntry,
  Payment,
  RewardPayout,
  VCollectorRewardSummary,
  VSubscriptionOverview,
} from '@/lib/types';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Modal,
  Spinner,
  Textarea,
  useToast,
} from '@/components/ui';
import { MoneyInput } from '@/components/MoneyInput';
import { KolektorGreetingHeader, useKolektorShell } from '@/components/KolektorShell';
import { useSupabaseRealtime } from '@/lib/useRealtime';

type RewardFilter = 'all' | 'available' | 'pending' | 'paid';

interface TimelineItem {
  id: string;
  kind: 'available' | 'pending' | 'paid' | 'reversal';
  title: string;
  subtitle: string;
  signedAmount: number;
  statusLabel: string;
  timestamp: string;
}

/**
 * Saldo & Riwayat Reward Kolektor (/kolektor/reward)
 * Selaras screenshot Mobile-APP #4 (Reward):
 * - Header sapaan + bell + PWA badge
 * - Kartu hero hijau-mint SALDO REWARD SIAP CAIR + Total Terakumulasi + Sudah Dicairkan + tombol hijau "Ajukan Pencairan Reward"
 * - Filter pills (Semua, Tersedia, Pending, Dicairkan)
 * - Timeline riwayat komisi & pencairan
 * Tulis: HANYA via RPC rpc_request_reward_payout (idempotent). TANPA HPP!
 */
export default function KolektorRewardPage() {
  const toast = useToast();
  const shell = useKolektorShell();

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [summary, setSummary] = React.useState<VCollectorRewardSummary | null>(null);
  const [payouts, setPayouts] = React.useState<RewardPayout[]>([]);
  const [entries, setEntries] = React.useState<CollectorRewardEntry[]>([]);
  const [pendingPayments, setPendingPayments] = React.useState<Payment[]>([]);
  const [subMap, setSubMap] = React.useState<Map<string, VSubscriptionOverview>>(new Map());
  const [settings, setSettings] = React.useState<AppSettings | null>(null);
  const [filter, setFilter] = React.useState<RewardFilter>('all');

  // Modal & Confirm Ajukan Pencairan
  const [payoutModalOpen, setPayoutModalOpen] = React.useState(false);
  const [amount, setAmount] = React.useState(0);
  const [notes, setNotes] = React.useState('');
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const idempotencyRef = React.useRef<string>(generateUuid());

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [sumList, poList, entList, pendingList, subList, settList] = await Promise.all([
        fetchCollectorRewardSummaries(supabase),
        fetchRewardPayouts(supabase),
        fetchRewardEntries(supabase),
        fetchPayments(supabase, { status: 'pending' }),
        fetchSubscriptionOverviews(supabase),
        fetchAppSettings(supabase),
      ]);
      setSummary(sumList[0] ?? null);
      setPayouts(poList);
      setEntries(entList);
      setPendingPayments(pendingList);
      setSettings(settList[0] ?? null);
      const map = new Map<string, VSubscriptionOverview>();
      for (const s of subList) {
        if (s.subscription_id) map.set(s.subscription_id, s);
      }
      setSubMap(map);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat saldo reward.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(['reward_payouts', 'collector_reward_entries', 'payments'], () => {
    void load(true);
  });

  const withdrawable = summary?.withdrawable_balance ?? 0;
  const available = summary?.available_balance ?? 0;
  const rewardRate = shell?.collectorCustomRewardRate ?? settings?.default_reward_rate ?? 0.07;

  const currentMonthFull = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  // Gabungkan pending payments + ledger credit/reversal + payouts menjadi timeline rapi seperti screenshot
  const timeline = React.useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [];

    for (const p of pendingPayments) {
      const s = subMap.get(p.subscription_id);
      const est = Math.round(p.amount * rewardRate);
      items.push({
        id: `pending-${p.id}`,
        kind: 'pending',
        title: s?.consumer_name ?? p.receipt_number,
        subtitle: `Setoran ${rupiah(p.amount)} • ${tanggalWIB(p.paid_at)}`,
        signedAmount: est,
        statusLabel: 'Pending',
        timestamp: p.paid_at,
      });
    }

    for (const e of entries) {
      if (e.entry_type === 'debit') continue; // debit sudah direpresentasikan lebih lengkap dari reward_payouts
      const s = e.subscription_id ? subMap.get(e.subscription_id) : undefined;
      items.push({
        id: `entry-${e.id}`,
        kind: e.entry_type === 'reversal' ? 'reversal' : 'available',
        title: s?.consumer_name ?? (e.entry_type === 'reversal' ? 'Pembalikan Reward' : 'Komisi Setoran'),
        subtitle:
          e.base_amount > 0
            ? `Setoran ${rupiah(e.base_amount)} • ${tanggalWIB(e.created_at)}`
            : `${e.notes || 'Penyesuaian saldo'} • ${tanggalWIB(e.created_at)}`,
        signedAmount: e.amount,
        statusLabel: e.entry_type === 'reversal' ? 'Reversal' : 'Tersedia',
        timestamp: e.created_at,
      });
    }

    for (const po of payouts) {
      const bankTitle = po.bank_name_snapshot
        ? `Pencairan ke ${po.bank_name_snapshot}`
        : 'Pencairan Reward';
      const statusText =
        po.status === 'paid'
          ? 'Dicairkan'
          : po.status === 'approved'
            ? 'Disetujui'
            : po.status === 'requested'
              ? 'Diajukan'
              : 'Ditolak';
      items.push({
        id: `payout-${po.id}`,
        kind: po.status === 'paid' ? 'paid' : 'pending',
        title: bankTitle,
        subtitle: `No. Ref: ${po.payout_number} • ${tanggalWIB(po.paid_at ?? po.requested_at)}`,
        signedAmount: po.status === 'rejected' ? 0 : -po.amount,
        statusLabel: statusText,
        timestamp: po.paid_at ?? po.requested_at,
      });
    }

    return items.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }, [pendingPayments, entries, payouts, subMap, rewardRate]);

  const filteredTimeline = React.useMemo(() => {
    if (filter === 'all') return timeline;
    return timeline.filter((it) => it.kind === filter);
  }, [timeline, filter]);

  const openPayoutModal = () => {
    setAmount(withdrawable);
    setNotes('');
    setPayoutModalOpen(true);
  };

  const handleRequestPayout = async () => {
    setSubmitting(true);
    try {
      const supabase = createClient();
      await requestRewardPayoutRpc(supabase, {
        p_amount: amount,
        p_notes: notes.trim() || undefined,
        p_idempotency_key: idempotencyRef.current,
      });
      idempotencyRef.current = generateUuid();
      setConfirmOpen(false);
      setPayoutModalOpen(false);
      setAmount(0);
      setNotes('');
      toast.success('Pengajuan pencairan terkirim', 'Menunggu persetujuan & transfer dari Admin.');
      await load();
    } catch (err) {
      toast.error('Gagal mengajukan pencairan', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <Spinner label="Memuat saldo reward..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  return (
    <div className="space-y-4">
      {/* Greeting Header */}
      <KolektorGreetingHeader
        showPwaSquare
        subtitle={`Reward Kolektor (${persenDariRasio(rewardRate)})${shell?.collectorArea ? ` • Area: ${shell.collectorArea}` : ''}`}
      />

      {/* Mint-Green Hero Card: SALDO REWARD SIAP CAIR */}
      <div className="rounded-2xl border border-emerald-200/90 bg-gradient-to-br from-[#ECFDF5] via-[#E8FBF2] to-[#F0FDF9] p-5 shadow-xs space-y-4">
        <div>
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-800">
            <Award className="h-4 w-4 text-emerald-700" />
            <span>Saldo Reward Siap Cair</span>
          </div>
          <p className="mt-1.5 font-mono text-3xl font-extrabold tracking-tight text-emerald-800 tabular-nums">
            {rupiah(withdrawable)}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div>
            <p className="text-emerald-900/70">Total Terakumulasi</p>
            <p className="mt-0.5 font-mono text-sm font-bold text-emerald-900">
              {rupiah(summary?.total_credited_reward ?? 0)}
            </p>
          </div>
          <div>
            <p className="text-emerald-900/70">Sudah Dicairkan</p>
            <p className="mt-0.5 font-mono text-sm font-bold text-emerald-900">
              {rupiah(summary?.paid_out_reward_amount ?? 0)}
            </p>
          </div>
        </div>

        {(summary?.payout_reserved_amount ?? 0) > 0 && (
          <p className="text-[11px] font-medium text-emerald-900/80">
            Sedang diproses (reserved):{' '}
            <strong className="font-mono">{rupiah(summary?.payout_reserved_amount)}</strong>
          </p>
        )}

        <button
          type="button"
          disabled={withdrawable <= 0}
          onClick={openPayoutModal}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-bold text-white shadow-xs transition-colors hover:bg-emerald-600 active:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <Wallet className="h-4.5 w-4.5" />
          <span>Ajukan Pencairan Reward</span>
        </button>
      </div>

      {/* Warning if negative ledger balance */}
      {available < 0 && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
          <AlertTriangle className="h-4.5 w-4.5 shrink-0 text-rose-600 mt-0.5" />
          <div>
            <p className="font-bold">Saldo Ledger Minus ({rupiah(available)})</p>
            <p className="mt-0.5">
              Terjadi pembalikan setoran setelah pencairan sebelumnya. Pengajuan baru akan terbuka
              setelah tertutup kredit reward berikutnya.
            </p>
          </div>
        </div>
      )}

      {/* Section Title: Riwayat Reward Kolektor */}
      <div className="flex items-center gap-2.5 pt-1">
        <h2 className="text-base font-bold tracking-tight text-slate-900">
          Riwayat Reward Kolektor
        </h2>
        <span className="rounded-full bg-slate-200/70 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
          {currentMonthFull}
        </span>
      </div>

      {/* 4 Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
        {(
          [
            { id: 'all', label: 'Semua' },
            { id: 'available', label: 'Tersedia' },
            { id: 'pending', label: 'Pending' },
            { id: 'paid', label: 'Dicairkan' },
          ] as { id: RewardFilter; label: string }[]
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'text-slate-600 hover:bg-slate-200/60'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Timeline Cards */}
      {filteredTimeline.length === 0 ? (
        <EmptyState
          title="Belum ada riwayat reward"
          description="Komisi otomatis tercatat setiap kali setoran konsumen Anda diverifikasi Admin."
        />
      ) : (
        <div className="space-y-2.5">
          {filteredTimeline.map((item) => {
            const isPos = item.signedAmount > 0;
            const iconBox =
              item.kind === 'available'
                ? 'bg-emerald-50 text-emerald-600'
                : item.kind === 'pending'
                  ? 'bg-amber-50 text-amber-600'
                  : item.kind === 'paid'
                    ? 'bg-blue-50 text-blue-600'
                    : 'bg-rose-50 text-rose-600';

            const pillTone =
              item.kind === 'available'
                ? 'bg-emerald-50 text-emerald-700'
                : item.kind === 'pending'
                  ? 'bg-amber-50 text-amber-800'
                  : item.kind === 'paid'
                    ? 'bg-slate-100 text-slate-700'
                    : 'bg-rose-50 text-rose-700';

            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${iconBox}`}
                  >
                    {item.kind === 'available' ? (
                      <Award className="h-5 w-5" />
                    ) : item.kind === 'pending' ? (
                      <Clock className="h-5 w-5" />
                    ) : item.kind === 'paid' ? (
                      <CheckCircle2 className="h-5 w-5" />
                    ) : (
                      <RotateCcw className="h-5 w-5" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-900">{item.title}</p>
                    <p className="mt-0.5 truncate text-xs text-slate-500">{item.subtitle}</p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p
                    className={`font-mono text-sm font-bold tabular-nums ${
                      item.kind === 'available'
                        ? 'text-emerald-600'
                        : item.kind === 'reversal'
                          ? 'text-rose-600'
                          : 'text-slate-900'
                    }`}
                  >
                    {isPos ? `+${rupiah(item.signedAmount)}` : rupiah(item.signedAmount)}
                  </p>
                  <span
                    className={`mt-1 inline-flex rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${pillTone}`}
                  >
                    {item.statusLabel}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Ajukan Pencairan Reward */}
      <Modal
        open={payoutModalOpen}
        onClose={() => !submitting && setPayoutModalOpen(false)}
        title="Ajukan Pencairan Reward"
        subtitle={`Saldo siap cair saat ini: ${rupiah(withdrawable)}`}
        maxWidth="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setPayoutModalOpen(false)} disabled={submitting}>
              Batal
            </Button>
            <Button
              variant="success"
              disabled={amount <= 0 || amount > withdrawable}
              onClick={() => setConfirmOpen(true)}
            >
              Ajukan Sekarang
            </Button>
          </>
        }
      >
        <div className="space-y-3.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700">Nominal Penarikan</span>
            <button
              type="button"
              onClick={() => setAmount(withdrawable)}
              className="font-semibold text-blue-600 hover:underline cursor-pointer"
            >
              Tarik Semua ({rupiah(withdrawable)})
            </button>
          </div>
          <MoneyInput tone="tinted" value={amount} onChange={setAmount} max={withdrawable} />
          <Textarea
            label="Catatan (Opsional)"
            tone="tinted"
            rows={2}
            placeholder="Contoh: Mohon transfer ke rekening terdaftar"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </Modal>

      {/* Confirm Dialog */}
      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleRequestPayout}
        loading={submitting}
        variant="success"
        title="Konfirmasi Pengajuan Pencairan"
        confirmLabel="Ya, Ajukan Sekarang"
        description={
          <>
            Anda akan mengajukan pencairan reward sebesar{' '}
            <strong className="font-mono text-emerald-700">{rupiah(amount)}</strong>. Nominal ini akan
            direservasi otomatis sambil menunggu transfer dari Admin.
          </>
        }
      />
    </div>
  );
}
