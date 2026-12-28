'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Award,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Plus,
  ReceiptText,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchAppSettings,
  fetchCollectorRewardSummaries,
  fetchConsumers,
  fetchSubscriptionOverviews,
} from '@/lib/queries';
import { persenDariRasio, rupiah, rupiahRingkas, tanggalWIB } from '@/lib/format';
import type {
  AppSettings,
  Consumer,
  VCollectorRewardSummary,
  VInstallmentAging,
  VSubscriptionOverview,
} from '@/lib/types';
import { Button, EmptyState, ErrorBanner, Spinner } from '@/components/ui';
import { KolektorGreetingHeader, useKolektorShell } from '@/components/KolektorShell';
import { WaReminderButton } from '@/components/WaReminderButton';
import { useSupabaseRealtime } from '@/lib/useRealtime';

/**
 * Beranda Kolektor (Mobile PWA) (/kolektor)
 * Selaras screenshot Mobile-APP #1 (Beranda):
 * - Header sapaan + PWA pill + Bell badge
 * - Mint-green Hero Reward Card (Tersedia + Dari total setoran + pil Siap Cair)
 * - 2 tombol aksi cepat (+ Konsumen & Catat Setoran)
 * - Daftar Tagihan Bulan Ini (termasuk status Terlambat, Jatuh Tempo, & Lunas + Komisi)
 * TANPA HPP sama sekali (RLS kolektor + views aman).
 */
export default function KolektorHomePage() {
  const shell = useKolektorShell();
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reward, setReward] = React.useState<VCollectorRewardSummary | null>(null);
  const [subs, setSubs] = React.useState<VSubscriptionOverview[]>([]);
  const [consumers, setConsumers] = React.useState<Consumer[]>([]);
  const [installments, setInstallments] = React.useState<VInstallmentAging[]>([]);
  const [settings, setSettings] = React.useState<AppSettings | null>(null);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [rewList, subList, consList, instRes, settList] = await Promise.all([
        fetchCollectorRewardSummaries(supabase),
        fetchSubscriptionOverviews(supabase),
        fetchConsumers(supabase),
        supabase
          .from('v_installment_aging')
          .select('*')
          .in('subscription_status', ['active', 'completed'])
          .order('due_date', { ascending: true })
          .limit(60),
        fetchAppSettings(supabase),
      ]);
      if (instRes.error) throw new Error(instRes.error.message);
      setReward(rewList[0] ?? null);
      setSubs(subList);
      setConsumers(consList);
      setInstallments(instRes.data ?? []);
      setSettings(settList[0] ?? null);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat beranda kolektor.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(
    ['payments', 'installments', 'subscriptions', 'consumers', 'collector_reward_entries', 'reward_payouts'],
    () => {
      void load(true);
    }
  );

  const now = new Date();
  const currentMonthLabel = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    month: 'short',
    year: 'numeric',
  }).format(now);
  const currentYearMonth = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
  }).format(now);

  // Urutkan tagihan bulan ini & paling mendesak (overdue -> jatuh tempo terdekat -> lunas bulan ini)
  const feedItems = React.useMemo(() => {
    const unpaidBySub = new Map<string, VInstallmentAging>();
    const paidThisMonth: VInstallmentAging[] = [];

    for (const inst of installments) {
      if (!inst.subscription_id) continue;
      if (inst.installment_status === 'paid') {
        const paidYm = inst.paid_at ? inst.paid_at.slice(0, 7) : inst.due_date?.slice(0, 7);
        if (paidYm === currentYearMonth) {
          paidThisMonth.push(inst);
        }
      } else if (!unpaidBySub.has(inst.subscription_id)) {
        // Ambil cicilan tertua belum lunas per kontrak
        unpaidBySub.set(inst.subscription_id, inst);
      }
    }

    const unpaidList = Array.from(unpaidBySub.values()).sort((a, b) => {
      const oa = a.days_overdue ?? 0;
      const ob = b.days_overdue ?? 0;
      if (oa !== ob) return ob - oa;
      return (a.due_date ?? '').localeCompare(b.due_date ?? '');
    });

    return [...unpaidList, ...paidThisMonth.slice(0, 6)];
  }, [installments, currentYearMonth]);

  if (loading) return <Spinner label="Memuat beranda kolektor..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  const rewardRate = shell?.collectorCustomRewardRate ?? settings?.default_reward_rate ?? 0.07;
  const totalCollected = subs.reduce((sum, s) => sum + (s.total_principal_paid ?? 0), 0);
  const totalContractValue = subs.reduce((sum, s) => sum + (s.total_package_price ?? 0), 0);
  const progressPct =
    totalContractValue > 0 ? Math.min(100, Math.round((totalCollected / totalContractValue) * 100)) : 0;

  const daysUntilDue = (dueDate: string | null) => {
    if (!dueDate) return 0;
    const due = new Date(`${dueDate}T00:00:00+07:00`).getTime();
    const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00+07:00`).getTime();
    return Math.ceil((due - today) / (1000 * 60 * 60 * 24));
  };

  return (
    <div className="space-y-4">
      {/* Greeting Header */}
      <KolektorGreetingHeader
        showPwaPill
        subtitle={`Koordinator Area: ${shell?.collectorArea || 'Lapangan'}`}
      />

      {/* Mint-Green Hero Reward Card */}
      <Link
        href="/kolektor/reward"
        className="block rounded-2xl border border-emerald-200/90 bg-gradient-to-br from-[#ECFDF5] via-[#E8FBF2] to-[#F0FDF9] p-4 shadow-xs transition-all hover:border-emerald-300"
      >
        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-800">
          <div className="flex items-center gap-1.5">
            <Award className="h-4 w-4 text-emerald-600" />
            <span>Reward Kolektor Terkumpul (Tersedia)</span>
          </div>
          <span className="shrink-0 rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700 ring-1 ring-emerald-200/80">
            Tarif {persenDariRasio(rewardRate)}
          </span>
        </div>

        <p className="mt-1.5 font-mono text-3xl font-extrabold tracking-tight text-emerald-800 tabular-nums">
          {rupiah(reward?.withdrawable_balance ?? 0)}
        </p>

        <div className="mt-3 flex items-center justify-between gap-2 text-xs">
          <p className="text-emerald-900/80">
            Dari total setoran:{' '}
            <strong className="font-mono text-emerald-950">{rupiah(totalCollected)}</strong>
          </p>
          <div className="hidden xs:block h-1.5 w-14 rounded-full bg-emerald-200/70 overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500"
              style={{ width: `${Math.max(progressPct, totalCollected > 0 ? 15 : 0)}%` }}
            />
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100/90 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
            <Check className="h-3 w-3" />
            {(reward?.withdrawable_balance ?? 0) > 0 ? 'Siap Cair' : 'Lihat Saldo'}
          </span>
        </div>
      </Link>

      {/* 2 Quick Action Buttons (+ Konsumen & Catat Setoran) */}
      <div className="grid grid-cols-2 gap-3">
        <Link
          href="/kolektor/kontrak/baru"
          className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-blue-200 bg-blue-50/40 px-4 text-sm font-semibold text-blue-600 shadow-2xs transition-colors hover:bg-blue-50 active:bg-blue-100"
        >
          <Plus className="h-4 w-4" />
          <span>Konsumen</span>
        </Link>

        <Link
          href="/kolektor/setoran"
          className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 active:bg-slate-100"
        >
          <ReceiptText className="h-4 w-4 text-slate-600" />
          <span>Catat Setoran</span>
        </Link>
      </div>

      {/* Quick Card: Penyerahan Paket Konsumen (BAST) */}
      {(shell?.can('kolektor_penyerahan', 'view') ?? true) && (
        <Link
          href="/kolektor/penyerahan"
          className="flex items-center justify-between gap-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/50 px-4 py-3 shadow-2xs transition-colors hover:bg-indigo-50"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <ClipboardCheck className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-indigo-950">Penyerahan Paket Konsumen (BAST)</p>
              <p className="text-[11px] text-indigo-800/80 truncate">
                Konfirmasi serah terima paket + foto bukti &amp; GPS
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-indigo-700 ring-1 ring-indigo-200">
            {subs.filter((s) => s.subscription_status !== 'cancelled' && s.fulfillment_status !== 'delivered').length}{' '}
            Paket
          </span>
        </Link>
      )}

      {/* Section Title: Tagihan Bulan Ini */}
      <div className="flex items-center justify-between pt-1">
        <h2 className="text-base font-bold tracking-tight text-slate-900">
          Tagihan Bulan Ini ({currentMonthLabel})
        </h2>
        <span className="rounded-full bg-slate-200/70 px-3 py-1 text-xs font-semibold text-slate-600">
          {consumers.length} Konsumen
        </span>
      </div>

      {/* Bill Feed Cards */}
      {feedItems.length === 0 ? (
        <EmptyState
          title="Belum ada tagihan bulan ini"
          description="Daftarkan konsumen & paket pertama Anda untuk mulai memantau cicilan."
          action={
            <Link href="/kolektor/kontrak/baru">
              <Button size="sm">+ Daftar Konsumen Baru</Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {feedItems.map((inst) => {
            const isPaid = inst.installment_status === 'paid';
            const overdueDays = inst.days_overdue ?? 0;
            const isOverdue = !isPaid && overdueDays > 0;
            const daysLeft = !isPaid && !isOverdue ? daysUntilDue(inst.due_date) : 0;
            const estCommission = Math.round((inst.amount_due ?? 0) * rewardRate);
            const tenor = inst.tenor_months ?? 12;
            const instNoStr = inst.is_down_payment
              ? 'DP'
              : `${String(inst.installment_no ?? 1).padStart(2, '0')}/${tenor}`;

            const tpl = isOverdue
              ? (settings?.wa_overdue_template ??
                'Halo {nama_konsumen}, cicilan ke-{cicilan_ke} paket {nama_paket} telah terlambat {hari_telat} hari. Total tagihan: Rp {total_tagihan}.')
              : (settings?.wa_reminder_template ??
                'Halo {nama_konsumen}, pengingat cicilan ke-{cicilan_ke} paket {nama_paket} sebesar Rp {nominal_tagihan} jatuh tempo {jatuh_tempo}.');

            return (
              <div
                key={inst.installment_id ?? `${inst.subscription_id}-${inst.installment_no}`}
                className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3"
              >
                {/* Row 1: Name • Package + Status Pill */}
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/kolektor/kontrak/${inst.subscription_id}`}
                    className="min-w-0 text-sm leading-snug"
                  >
                    <span className="font-bold text-slate-900 hover:text-blue-600">
                      {inst.consumer_name}
                    </span>{' '}
                    <span className="text-slate-400">•</span>{' '}
                    <span className="text-xs font-medium text-slate-500">
                      {inst.package_name} ({tenor} Bln)
                    </span>
                  </Link>

                  {isPaid ? (
                    <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200/70">
                      Lunas (Reward {rupiahRingkas(estCommission).replace('Rp ', '')})
                    </span>
                  ) : isOverdue ? (
                    <span className="shrink-0 rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-600 ring-1 ring-rose-200/70">
                      Terlambat {overdueDays} hari
                    </span>
                  ) : daysLeft >= 0 && daysLeft <= 7 ? (
                    <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 ring-1 ring-amber-200/70">
                      {daysLeft === 0 ? 'Jatuh Tempo Hari Ini' : `Jatuh Tempo ${daysLeft} Hari`}
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 ring-1 ring-blue-200/70">
                      Lancar
                    </span>
                  )}
                </div>

                {/* Row 2: Installment # • Amount + Due/Paid Date */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                    {isPaid ? (
                      <CheckCircle2 className="h-4 w-4 text-slate-500 shrink-0" />
                    ) : (
                      <Calendar className="h-4 w-4 text-slate-400 shrink-0" />
                    )}
                    <span>
                      Cicilan {instNoStr} •{' '}
                      <span className="font-mono font-bold text-slate-900">
                        {rupiah(isPaid ? inst.amount_paid : inst.total_amount_outstanding)}
                      </span>
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500 shrink-0">
                    {isPaid
                      ? `Terbayar: ${tanggalWIB(inst.paid_at)}`
                      : `Jatuh tempo: ${tanggalWIB(inst.due_date)}`}
                  </span>
                </div>

                {/* Row 3: Action Buttons or Commission Note */}
                {isPaid ? (
                  <div className="flex items-center gap-1.5 pt-1 text-xs text-slate-500">
                    <CheckCircle2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    <span>
                      Kolektor: <strong className="font-mono text-slate-700">{rupiah(estCommission)}</strong>{' '}
                      komisi ditambahkan ke saldo
                    </span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                    {inst.consumer_phone ? (
                      <WaReminderButton
                        variant="outline"
                        size="md"
                        label="Kirim WA"
                        className="w-full"
                        params={{
                          phone: inst.consumer_phone,
                          template: tpl,
                          namaKonsumen: inst.consumer_name ?? '',
                          noKontrak: inst.contract_number ?? '',
                          cicilanKe: inst.installment_no ?? 1,
                          tenor,
                          namaPaket: inst.package_name ?? '',
                          nominalTagihan: inst.remaining_principal ?? 0,
                          nominalDenda: inst.net_late_fee_due ?? 0,
                          jatuhTempo: inst.due_date ?? '',
                          hariTelat: overdueDays,
                          totalTagihan: inst.total_amount_outstanding ?? 0,
                          namaKolektor: inst.collector_name ?? reward?.collector_name ?? '',
                          noHpKolektor: reward?.collector_phone ?? '',
                          customVariables: settings?.wa_custom_variables,
                        }}
                      />
                    ) : (
                      <div />
                    )}

                    <Link
                      href={`/kolektor/setoran?subscriptionId=${inst.subscription_id}`}
                      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-xs hover:bg-blue-700 active:bg-blue-800 transition-colors"
                    >
                      <CreditCard className="h-4 w-4" />
                      <span>Input Bayar</span>
                    </Link>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
