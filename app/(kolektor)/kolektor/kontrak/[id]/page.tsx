'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  CheckCircle2,
  ChevronLeft,
  CreditCard,
  Package,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchAppSettings,
  fetchInstallmentAgingBySubscription,
  fetchPayments,
  fetchSubscriptionOverviewById,
} from '@/lib/queries';
import { getSubscriptionItemsSafeRpc } from '@/lib/rpc';
import { rupiah, tanggalJamWIB, tanggalWIB } from '@/lib/format';
import { PAYMENT_METHOD_LABELS } from '@/lib/constants';
import type {
  AppSettings,
  Payment,
  SafeSubscriptionItem,
  VInstallmentAging,
  VSubscriptionOverview,
} from '@/lib/types';
import { Badge, Button, EmptyState, ErrorBanner, Spinner } from '@/components/ui';
import {
  FulfillmentStatusBadge,
  PaymentStatusBadge,
  SubscriptionStatusBadge,
} from '@/components/AgingBadge';
import { WaReminderButton } from '@/components/WaReminderButton';
import { useSupabaseRealtime } from '@/lib/useRealtime';

/**
 * Detail Kontrak & Kartu Cicilan Kolektor (/kolektor/kontrak/[id])
 * Diselaraskan dengan gaya Mobile-APP (Royal Blue + Mint Emerald).
 * Sumber data: v_subscription_overview, v_installment_aging, rpc_get_subscription_items_safe (TANPA HPP!), payments, app_settings
 */
export default function KolektorKontrakDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const subscriptionId = params.id;

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [sub, setSub] = React.useState<VSubscriptionOverview | null>(null);
  const [installments, setInstallments] = React.useState<VInstallmentAging[]>([]);
  const [items, setItems] = React.useState<SafeSubscriptionItem[]>([]);
  const [payments, setPayments] = React.useState<Payment[]>([]);
  const [settings, setSettings] = React.useState<AppSettings | null>(null);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [subData, instList, safeItems, payList, settList] = await Promise.all([
        fetchSubscriptionOverviewById(supabase, subscriptionId),
        fetchInstallmentAgingBySubscription(supabase, subscriptionId),
        getSubscriptionItemsSafeRpc(supabase, subscriptionId),
        fetchPayments(supabase, { subscriptionId }),
        fetchAppSettings(supabase),
      ]);
      setSub(subData);
      setInstallments(instList);
      setItems(safeItems);
      setPayments(payList);
      setSettings(settList[0] ?? null);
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
    ['subscriptions', 'installments', 'installment_fee_waivers', 'subscription_credit_movements', 'payments'],
    () => {
      void load(true);
    }
  );

  if (loading) return <Spinner label="Memuat kartu cicilan..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;
  if (!sub) {
    return (
      <EmptyState
        title="Kontrak tidak ditemukan"
        description="Kontrak tidak ada atau bukan milik konsumen binaan Anda."
        action={
          <Link href="/kolektor/konsumen">
            <Button size="sm">Kembali ke Konsumen</Button>
          </Link>
        }
      />
    );
  }

  const paidPct =
    (sub.total_package_price ?? 0) > 0
      ? Math.min(
          100,
          Math.round(((sub.total_principal_paid ?? 0) / (sub.total_package_price ?? 1)) * 100)
        )
      : 0;

  return (
    <div className="space-y-4">
      {/* Native Mobile Top Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 pb-3">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Kembali"
          className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="text-center min-w-0">
          <p className="text-sm font-bold text-slate-900 truncate">Kartu Cicilan</p>
          <p className="font-mono text-[11px] text-slate-500">{sub.contract_number}</p>
        </div>
        {sub.subscription_status === 'active' ? (
          <Link
            href={`/kolektor/setoran?subscriptionId=${sub.subscription_id}`}
            className="inline-flex h-9 items-center gap-1 rounded-xl bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <CreditCard className="h-3.5 w-3.5" />
            Bayar
          </Link>
        ) : (
          <div className="w-9" />
        )}
      </div>

      {/* Consumer & Progress Card */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="text-base font-bold text-slate-900">{sub.consumer_name}</h1>
            <p className="text-xs text-slate-500">
              {sub.package_name} • Tenor {sub.tenor_months} bln • Mulai {tanggalWIB(sub.start_date)}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <SubscriptionStatusBadge status={sub.subscription_status} />
            <FulfillmentStatusBadge status={sub.fulfillment_status} />
          </div>
        </div>

        {/* Blue Progress Bar */}
        <div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-blue-600 transition-all"
              style={{ width: `${paidPct}%` }}
            />
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            <strong className="text-slate-800">{paidPct}% Terbayar</strong> ({sub.paid_installments ?? 0}/
            {sub.total_installments ?? 0} cicilan)
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-slate-50 p-3 text-xs">
          <div>
            <p className="text-slate-500">Harga Paket</p>
            <p className="font-mono font-bold text-slate-900 mt-0.5">{rupiah(sub.total_package_price)}</p>
          </div>
          <div>
            <p className="text-slate-500">Pokok Terbayar</p>
            <p className="font-mono font-bold text-emerald-600 mt-0.5">
              {rupiah(sub.total_principal_paid)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Sisa Pokok</p>
            <p className="font-mono font-bold text-slate-900 mt-0.5">
              {rupiah(sub.total_remaining_principal)}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Denda Berjalan</p>
            <p className="font-mono font-bold text-rose-600 mt-0.5">{rupiah(sub.total_late_fee_due)}</p>
          </div>
        </div>

        {(sub.credit_balance ?? 0) > 0 && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-900">
            Saldo kelebihan bayar konsumen (read-only):{' '}
            <strong className="font-mono">{rupiah(sub.credit_balance)}</strong>
          </div>
        )}
      </div>

      {/* Isi Paket Terkunci (TANPA HPP!) */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-2.5">
        <div className="flex items-center gap-2">
          <Package className="h-4 w-4 text-blue-600" />
          <h2 className="text-sm font-bold text-slate-900">Rincian Isi Paket (Terkunci)</h2>
        </div>
        {items.length === 0 ? (
          <p className="text-xs text-slate-400">Tidak ada rincian barang.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-xs">
            {items.map((it) => (
              <li key={it.id} className="flex items-center justify-between py-2">
                <div>
                  <p className="font-semibold text-slate-800">{it.product_name}</p>
                  <p className="text-[11px] text-slate-500">
                    {it.qty} {it.product_unit} × {rupiah(it.locked_unit_sell_price)}
                  </p>
                </div>
                <span className="font-mono font-semibold text-slate-900">
                  {rupiah(it.locked_subtotal_sell)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Jadwal Cicilan */}
      <div className="space-y-2.5">
        <h2 className="text-sm font-bold text-slate-900 px-0.5">Jadwal Angsuran</h2>
        {installments.map((inst) => {
          const isPaid = inst.installment_status === 'paid';
          const od = !isPaid ? (inst.days_overdue ?? 0) : 0;
          const isOverdue = od > 0;
          const tpl = isOverdue
            ? (settings?.wa_overdue_template ??
              'Halo {nama_konsumen}, cicilan ke-{cicilan_ke} paket {nama_paket} telat {hari_telat} hari. Total tagihan: Rp {total_tagihan}.')
            : (settings?.wa_reminder_template ??
              'Halo {nama_konsumen}, pengingat cicilan ke-{cicilan_ke} paket {nama_paket} sebesar Rp {nominal_tagihan} jatuh tempo {jatuh_tempo}.');

          return (
            <div
              key={inst.installment_id ?? inst.installment_no}
              className={`rounded-2xl border p-3.5 text-xs space-y-2 ${
                isPaid
                  ? 'border-emerald-200/80 bg-emerald-50/40'
                  : isOverdue
                    ? 'border-rose-200 bg-rose-50/30'
                    : 'border-slate-200/80 bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {isPaid && <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />}
                  <span className="font-bold text-slate-900">
                    {inst.is_down_payment ? 'DP (#0)' : `Cicilan #${String(inst.installment_no).padStart(2, '0')}`}
                  </span>
                  <span className="text-slate-500">• JT {tanggalWIB(inst.due_date)}</span>
                </div>
                {isPaid ? (
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                    Lunas
                  </span>
                ) : isOverdue ? (
                  <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                    Terlambat {od} Hr
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                    Belum Bayar
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 text-[11px]">
                <div>
                  <span className="text-slate-500 block">Tagihan</span>
                  <span className="font-mono font-semibold text-slate-800">{rupiah(inst.amount_due)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Terbayar</span>
                  <span className="font-mono font-semibold text-emerald-700">
                    {rupiah(inst.amount_paid)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Denda</span>
                  <span className="font-mono font-semibold text-rose-600">
                    {rupiah(inst.net_late_fee_due)}
                  </span>
                </div>
              </div>

              {!isPaid && sub.consumer_phone && (
                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <span className="text-slate-600">
                    Kurang:{' '}
                    <strong className="font-mono text-slate-900">
                      {rupiah(inst.total_amount_outstanding)}
                    </strong>
                  </span>
                  <WaReminderButton
                    variant="outline"
                    size="sm"
                    label="Kirim WA"
                    params={{
                      phone: sub.consumer_phone,
                      template: tpl,
                      namaKonsumen: sub.consumer_name ?? '',
                      noKontrak: sub.contract_number ?? '',
                      cicilanKe: inst.installment_no ?? 1,
                      tenor: sub.tenor_months ?? 12,
                      namaPaket: sub.package_name ?? '',
                      nominalTagihan: inst.remaining_principal ?? 0,
                      nominalDenda: inst.net_late_fee_due ?? 0,
                      jatuhTempo: inst.due_date ?? '',
                      hariTelat: od,
                      totalTagihan: inst.total_amount_outstanding ?? 0,
                      sisaTagihan: sub.total_remaining_principal ?? 0,
                      namaKolektor: sub.collector_name ?? '',
                      customVariables: settings?.wa_custom_variables,
                    }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Riwayat Setoran */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-2.5">
        <h2 className="text-sm font-bold text-slate-900">Riwayat Setoran</h2>
        {payments.length === 0 ? (
          <p className="text-xs text-slate-400">Belum ada setoran yang dicatat.</p>
        ) : (
          <div className="space-y-2">
            {payments.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-xs"
              >
                <div>
                  <p className="font-mono font-bold text-slate-900">
                    {rupiah(p.amount)}{' '}
                    <Badge tone="neutral" className="ml-1">
                      {PAYMENT_METHOD_LABELS[p.payment_method]}
                    </Badge>
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {p.receipt_number} • {tanggalJamWIB(p.paid_at)}
                  </p>
                  {p.rejection_reason && (
                    <p className="text-[11px] text-rose-600 mt-0.5">Ditolak: {p.rejection_reason}</p>
                  )}
                  {p.reversal_reason && (
                    <p className="text-[11px] text-violet-700 mt-0.5">Reversed: {p.reversal_reason}</p>
                  )}
                </div>
                <PaymentStatusBadge status={p.status} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
