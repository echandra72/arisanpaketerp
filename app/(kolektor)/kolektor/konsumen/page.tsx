'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Check, ChevronRight, Plus, Search, Star } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchAppSettings,
  fetchConsumers,
  fetchPayments,
  fetchSubscriptionOverviews,
} from '@/lib/queries';
import { rupiah, rupiahRingkas, tanggalWIB, todayWibIso } from '@/lib/format';
import { PAYMENT_METHOD_LABELS } from '@/lib/constants';
import type {
  AppSettings,
  Consumer,
  Payment,
  VSubscriptionOverview,
} from '@/lib/types';
import { Button, EmptyState, ErrorBanner, Spinner } from '@/components/ui';
import { KolektorGreetingHeader, useKolektorShell } from '@/components/KolektorShell';
import { WaReminderButton } from '@/components/WaReminderButton';
import { useSupabaseRealtime } from '@/lib/useRealtime';

type MobileFilter = 'all' | 'overdue' | 'lancar' | 'completed';

/**
 * Daftar Konsumen & Kontrak Kolektor (/kolektor/konsumen)
 * Selaras screenshot Mobile-APP #5 (Konsumen):
 * - Top greeting + Search / Plus icon + PWA badge
 * - 3 kartu KPI (Aktif, Lunas Bln Ini, Menunggak)
 * - Bar pencarian + 4 pill filter (Semua, Menunggak, Lancar, Lunas Paket)
 * - Kartu konsumen dengan status visual & aksi Kirim WA + Catat Setoran
 * TANPA HPP sama sekali.
 */
export default function KolektorKonsumenPage() {
  return (
    <React.Suspense fallback={<Spinner label="Memuat daftar konsumen..." />}>
      <KolektorKonsumenContent />
    </React.Suspense>
  );
}

function KolektorKonsumenContent() {
  const searchParams = useSearchParams();
  const shell = useKolektorShell();

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [consumers, setConsumers] = React.useState<Consumer[]>([]);
  const [subs, setSubs] = React.useState<VSubscriptionOverview[]>([]);
  const [payments, setPayments] = React.useState<Payment[]>([]);
  const [settings, setSettings] = React.useState<AppSettings | null>(null);

  const [search, setSearch] = React.useState('');
  const [filter, setFilter] = React.useState<MobileFilter>(
    (searchParams.get('filter') as MobileFilter) || 'all'
  );
  const searchInputRef = React.useRef<HTMLInputElement>(null);

  // Sinkronkan filter ketika pengguna mengklik notifikasi "Tagihan Menunggak" saat sudah di halaman Konsumen
  React.useEffect(() => {
    const paramFilter = searchParams.get('filter');
    if (
      paramFilter === 'all' ||
      paramFilter === 'overdue' ||
      paramFilter === 'lancar' ||
      paramFilter === 'completed'
    ) {
      setFilter(paramFilter);
    }
  }, [searchParams]);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [consList, subList, payList, settList] = await Promise.all([
        fetchConsumers(supabase),
        fetchSubscriptionOverviews(supabase),
        fetchPayments(supabase, { status: 'verified' }),
        fetchAppSettings(supabase),
      ]);
      setConsumers(consList);
      setSubs(subList);
      setPayments(payList);
      setSettings(settList[0] ?? null);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat daftar konsumen.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(
    ['consumers', 'subscriptions', 'installments', 'payments'],
    () => {
      void load(true);
    }
  );

  const currentYearMonth = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
  const currentMonthShort = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    month: 'short',
  }).format(new Date());

  // Map latest verified payment this month per subscription
  const paidThisMonthMap = React.useMemo(() => {
    const m = new Map<string, Payment>();
    for (const p of payments) {
      const ym = (p.verified_at ?? p.paid_at).slice(0, 7);
      if (ym === currentYearMonth && !m.has(p.subscription_id)) {
        m.set(p.subscription_id, p);
      }
    }
    return m;
  }, [payments, currentYearMonth]);

  // Active & completed subscriptions (non-cancelled)
  const validSubs = React.useMemo(
    () => subs.filter((s) => s.subscription_status !== 'cancelled'),
    [subs]
  );

  // Consumers without any contract yet
  const subsConsumerIds = React.useMemo(
    () => new Set(validSubs.map((s) => s.consumer_id).filter(Boolean) as string[]),
    [validSubs]
  );
  const consumersWithoutSub = React.useMemo(
    () => consumers.filter((c) => !subsConsumerIds.has(c.id)),
    [consumers, subsConsumerIds]
  );

  // KPI & Filter counts
  const overdueSubs = validSubs.filter(
    (s) => s.subscription_status === 'active' && (s.max_days_overdue ?? 0) > 0
  );
  const completedSubs = validSubs.filter((s) => s.subscription_status === 'completed');
  const lancarSubs = validSubs.filter(
    (s) => s.subscription_status === 'active' && (s.max_days_overdue ?? 0) === 0
  );
  const paidThisMonthCount = validSubs.filter(
    (s) => s.subscription_id && paidThisMonthMap.has(s.subscription_id)
  ).length;

  // Filtered contracts
  const filteredSubs = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = validSubs.filter((s) => {
      const od = s.subscription_status === 'active' ? (s.max_days_overdue ?? 0) : 0;
      if (filter === 'overdue' && od <= 0) return false;
      if (filter === 'lancar' && (s.subscription_status !== 'active' || od > 0)) return false;
      if (filter === 'completed' && s.subscription_status !== 'completed') return false;
      if (q) {
        const hay = `${s.consumer_name ?? ''} ${s.contract_number ?? ''} ${s.consumer_phone ?? ''} ${s.package_name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Urutkan menunggak di atas, lalu lancar, lalu lunas
    return [...list].sort((a, b) => {
      const oa = a.subscription_status === 'active' ? (a.max_days_overdue ?? 0) : -1;
      const ob = b.subscription_status === 'active' ? (b.max_days_overdue ?? 0) : -1;
      return ob - oa;
    });
  }, [validSubs, filter, search]);

  const filteredNoSubConsumers = React.useMemo(() => {
    if (filter !== 'all') return [];
    const q = search.trim().toLowerCase();
    if (!q) return consumersWithoutSub;
    return consumersWithoutSub.filter((c) =>
      `${c.full_name} ${c.consumer_code} ${c.phone}`.toLowerCase().includes(q)
    );
  }, [consumersWithoutSub, filter, search]);

  const rewardRate = settings?.default_reward_rate ?? 0.07;

  const getMonthly = (s: VSubscriptionOverview) => {
    const financed = Math.max(0, (s.total_package_price ?? 0) - (s.down_payment_amount ?? 0));
    const tenor = s.tenor_months && s.tenor_months > 0 ? s.tenor_months : 12;
    return Math.round(financed / tenor);
  };

  if (loading) return <Spinner label="Memuat daftar konsumen..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  return (
    <div className="space-y-4">
      {/* Greeting Header */}
      <KolektorGreetingHeader
        showPwaSquare
        subtitle={`${consumers.length} Konsumen Terdaftar${shell?.collectorArea ? ` • ${shell.collectorArea}` : ''}`}
        rightExtra={
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => searchInputRef.current?.focus()}
              aria-label="Cari konsumen"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <Search className="h-4.5 w-4.5" />
            </button>
            <Link
              href="/kolektor/kontrak/baru"
              title="Daftar Konsumen Baru"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 hover:bg-blue-100"
            >
              <Plus className="h-4.5 w-4.5" />
            </Link>
          </div>
        }
      />

      {/* 3 Compact KPI Cards */}
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className="rounded-2xl border border-slate-200/80 bg-white p-3 text-left shadow-xs hover:border-blue-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Aktif</span>
            <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
          </div>
          <p className="mt-1.5 text-sm font-bold text-slate-900">{consumers.length} Konsumen</p>
        </button>

        <button
          type="button"
          onClick={() => setFilter('lancar')}
          className="rounded-2xl border border-slate-200/80 bg-white p-3 text-left shadow-xs hover:border-emerald-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span className="truncate">Lunas Bln Ini</span>
            <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          </div>
          <p className="mt-1.5 text-sm font-bold text-emerald-600">{paidThisMonthCount} Orang</p>
        </button>

        <button
          type="button"
          onClick={() => setFilter('overdue')}
          className="rounded-2xl border border-slate-200/80 bg-white p-3 text-left shadow-xs hover:border-rose-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Menunggak</span>
            <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
          </div>
          <p className="mt-1.5 text-sm font-bold text-rose-600">{overdueSubs.length} Orang</p>
        </button>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          ref={searchInputRef}
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama konsumen atau no. kontrak..."
          className="h-11 w-full rounded-2xl border border-slate-200 bg-white pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 shadow-2xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
        />
      </div>

      {/* 4 Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
        {(
          [
            { id: 'all', label: `Semua (${validSubs.length + consumersWithoutSub.length})`, danger: false },
            { id: 'overdue', label: `Menunggak (${overdueSubs.length})`, danger: true },
            { id: 'lancar', label: `Lancar (${lancarSubs.length})`, danger: false },
            { id: 'completed', label: `Lunas Paket (${completedSubs.length})`, danger: false },
          ] as { id: MobileFilter; label: string; danger: boolean }[]
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? tab.danger
                    ? 'bg-rose-50 text-rose-600 ring-1 ring-rose-300'
                    : 'bg-blue-50 text-blue-600 ring-1 ring-blue-300'
                  : tab.danger
                    ? 'bg-white text-rose-600 ring-1 ring-slate-200 hover:bg-rose-50/40'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Consumer Contract Cards */}
      {filteredSubs.length === 0 && filteredNoSubConsumers.length === 0 ? (
        <EmptyState
          title="Tidak ada konsumen pada filter ini"
          description="Tambahkan konsumen baru dan pilih paket arisannya dalam satu langkah."
          action={
            <Link href="/kolektor/kontrak/baru">
              <Button size="sm">+ Daftar Konsumen Baru</Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredSubs.map((s) => {
            const isCompleted = s.subscription_status === 'completed';
            const od = s.subscription_status === 'active' ? (s.max_days_overdue ?? 0) : 0;
            const isOverdue = od > 0;
            const paidThisMonth = s.subscription_id ? paidThisMonthMap.get(s.subscription_id) : undefined;
            const monthly = getMonthly(s);
            const estMonthReward = Math.round((paidThisMonth?.amount ?? monthly) * rewardRate);

            const tpl = isOverdue
              ? (settings?.wa_overdue_template ??
                'Halo {nama_konsumen}, cicilan paket {nama_paket} sebesar Rp {nominal_tagihan} telah terlambat {hari_telat} hari. Total tagihan Rp {total_tagihan}.')
              : (settings?.wa_reminder_template ??
                'Halo {nama_konsumen}, pengingat cicilan ke-{cicilan_ke} paket {nama_paket} sebesar Rp {nominal_tagihan} jatuh tempo {jatuh_tempo}.');

            const eyebrow = isCompleted
              ? 'Lunas Kontrak - Paket Siap Diserahkan'
              : isOverdue
                ? 'Terlambat - Perlu Ditagih'
                : paidThisMonth
                  ? 'Lunas Bulan Ini - Selesai'
                  : 'Lancar / Belum Jatuh Tempo';

            return (
              <div
                key={s.subscription_id ?? s.contract_number}
                className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-2.5"
              >
                {/* Eyebrow + Badge */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-700">{eyebrow}</span>
                  {isCompleted ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-700 ring-1 ring-amber-200/80">
                      <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                      Kontrak Lunas (Siap Paket)
                    </span>
                  ) : isOverdue ? (
                    <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-600 ring-1 ring-rose-200/70">
                      Terlambat {od} Hari
                    </span>
                  ) : paidThisMonth ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200/70">
                      <Check className="h-3 w-3" />
                      Lunas {currentMonthShort} (Reward +{rupiahRingkas(estMonthReward).replace('Rp ', '')})
                    </span>
                  ) : (
                    <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-bold text-blue-700 ring-1 ring-blue-200/70">
                      {s.next_due_date ? `JT ${tanggalWIB(s.next_due_date).slice(0, 6)}` : 'Lancar'}
                    </span>
                  )}
                </div>

                {/* Consumer Name + Contract + Amount */}
                <Link
                  href={`/kolektor/kontrak/${s.subscription_id}`}
                  className="flex items-baseline justify-between gap-2 group"
                >
                  <div className="min-w-0">
                    <span className="text-sm font-bold text-slate-900 group-hover:text-blue-600">
                      {s.consumer_name}
                    </span>{' '}
                    <span className="font-mono text-[11px] text-slate-400">{s.contract_number}</span>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {s.package_name} • Cicilan{' '}
                      {String(s.paid_installments ?? 0).padStart(2, '0')}/
                      {s.total_installments ?? s.tenor_months}
                    </p>
                  </div>
                  <p className="font-mono text-sm font-bold text-slate-900 shrink-0">
                    {isCompleted ? `${rupiah(s.total_package_price)} (Total)` : rupiah(monthly)}
                  </p>
                </Link>

                {/* Bottom Action / Paid Strip */}
                {isCompleted ? (
                  <p className="flex items-center gap-1.5 pt-1 text-xs text-slate-500">
                    <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    <span>Siap serah terima paket • Lihat detail barang</span>
                  </p>
                ) : paidThisMonth && !isOverdue ? (
                  <p className="flex items-center gap-1.5 pt-1 text-xs text-slate-500">
                    <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    <span>
                      Terbayar via {PAYMENT_METHOD_LABELS[paidThisMonth.payment_method]} pada{' '}
                      {tanggalWIB(paidThisMonth.paid_at)}
                    </span>
                  </p>
                ) : (
                  <div className="flex items-center justify-end gap-2 pt-1">
                    {s.consumer_phone && (
                      <WaReminderButton
                        variant="outline"
                        size="sm"
                        label="Kirim WA"
                        params={{
                          phone: s.consumer_phone,
                          template: tpl,
                          namaKonsumen: s.consumer_name ?? '',
                          noKontrak: s.contract_number ?? '',
                          cicilanKe: (s.paid_installments ?? 0) + 1,
                          tenor: s.tenor_months ?? 12,
                          namaPaket: s.package_name ?? '',
                          nominalTagihan: monthly,
                          nominalDenda: s.total_late_fee_due ?? 0,
                          jatuhTempo: s.next_due_date ?? todayWibIso(),
                          hariTelat: od,
                          totalTagihan: monthly + (s.total_late_fee_due ?? 0),
                          sisaTagihan: s.total_remaining_principal ?? 0,
                          namaKolektor: s.collector_name ?? '',
                          customVariables: settings?.wa_custom_variables,
                        }}
                      />
                    )}
                    <Link
                      href={`/kolektor/setoran?subscriptionId=${s.subscription_id}`}
                      className="inline-flex h-9 items-center justify-center rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700 active:bg-blue-800 transition-colors"
                    >
                      Catat Setoran
                    </Link>
                  </div>
                )}
              </div>
            );
          })}

          {/* Consumers registered without contract yet */}
          {filteredNoSubConsumers.map((c) => (
            <div
              key={c.id}
              className="rounded-2xl border border-dashed border-slate-300 bg-white/80 p-4 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate">{c.full_name}</p>
                <p className="text-xs text-slate-500">
                  {c.consumer_code} • {c.phone} • Belum punya kontrak
                </p>
              </div>
              <Link href={`/kolektor/kontrak/baru?consumerId=${c.id}`}>
                <Button size="sm">+ Pilih Paket</Button>
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
