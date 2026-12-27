'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Bell,
  CheckCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  Mail,
  MessageSquarePlus,
  ReceiptText,
  Reply,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchAdminNotificationFeed,
  fetchKolektorNotificationFeed,
  isMessageUnread,
  markMessagesAsRead,
  MESSAGE_PRIORITY_LABELS,
  SOURCE_MODULE_LABELS,
  type AdminNotificationFeed,
  type KolektorNotificationFeed,
} from '@/lib/notifications';
import { useSupabaseRealtime, type RealtimePayload, type RealtimeTable } from '@/lib/useRealtime';
import { rupiah, tanggalJamWIB } from '@/lib/format';
import { PAYOUT_STATUS_LABELS, USER_ROLE_LABELS } from '@/lib/constants';
import type { AppMessage, MessagePriority, SessionProfile } from '@/lib/types';
import { Badge, Button, Modal, useToast } from '@/components/ui';
import {
  buildReplyPreset,
  ComposeMessageModal,
  type ComposeMessagePreset,
  type ComposeTenantOption,
} from '@/components/ComposeMessageModal';

type PanelTab = 'all' | 'messages' | 'activity';

const ADMIN_RT_TABLES: readonly RealtimeTable[] = [
  'app_messages',
  'app_message_reads',
  'payments',
  'reward_payouts',
];

const KOLEKTOR_RT_TABLES: readonly RealtimeTable[] = [
  'app_messages',
  'app_message_reads',
  'payments',
  'reward_payouts',
  'installments',
  'subscriptions',
];

function priorityBadgeVariant(p: string): 'neutral' | 'warning' | 'danger' {
  if (p === 'urgent') return 'danger';
  if (p === 'important') return 'warning';
  return 'neutral';
}

export interface NotificationCenterState {
  totalBadgeCount: number;
  unreadMessages: number;
  pendingPayments: number;
  pendingPayouts: number;
  overdueCount: number;
  justPinged: boolean;
}

export function NotificationCenter({
  variant,
  session,
  selectedTenantId = '',
  tenants = [],
  initialBadgeCount = 0,
  hideTriggerButton = false,
  externalOpen,
  onExternalOpenChange,
  onCountsChange,
  onStateChange,
}: {
  variant: 'admin' | 'kolektor';
  session: SessionProfile;
  selectedTenantId?: string;
  tenants?: ComposeTenantOption[];
  initialBadgeCount?: number;
  hideTriggerButton?: boolean;
  externalOpen?: boolean;
  onExternalOpenChange?: (next: boolean) => void;
  onCountsChange?: (counts: {
    unreadMessages: number;
    pendingPayments: number;
    pendingPayouts: number;
    overdueCount: number;
  }) => void;
  onStateChange?: (state: NotificationCenterState) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const isAdmin = variant === 'admin';
  const isSuperAdmin = session.profile.role === 'super_admin';

  const [internalOpen, setInternalOpen] = React.useState(false);
  const open = externalOpen !== undefined ? externalOpen : internalOpen;
  const setOpen = React.useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(open) : next;
      if (externalOpen === undefined) setInternalOpen(resolved);
      onExternalOpenChange?.(resolved);
    },
    [externalOpen, onExternalOpenChange, open]
  );
  const [tab, setTab] = React.useState<PanelTab>('all');
  const [loading, setLoading] = React.useState(false);
  const [justPinged, setJustPinged] = React.useState(false);
  const [markingAll, setMarkingAll] = React.useState(false);

  const [adminFeed, setAdminFeed] = React.useState<AdminNotificationFeed | null>(null);
  const [kolektorFeed, setKolektorFeed] = React.useState<KolektorNotificationFeed | null>(null);

  // Modal detail pesan & modal tulis/balas pesan
  const [viewingMessage, setViewingMessage] = React.useState<AppMessage | null>(null);
  const [composeOpen, setComposeOpen] = React.useState(false);
  const [composePreset, setComposePreset] = React.useState<ComposeMessagePreset | null>(null);

  const seenEventKeysRef = React.useRef<Set<string>>(new Set());
  const pingTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCountsChangeRef = React.useRef(onCountsChange);
  React.useEffect(() => {
    onCountsChangeRef.current = onCountsChange;
  }, [onCountsChange]);

  const onStateChangeRef = React.useRef(onStateChange);
  React.useEffect(() => {
    onStateChangeRef.current = onStateChange;
  }, [onStateChange]);

  const triggerBellPing = React.useCallback(() => {
    setJustPinged(true);
    if (pingTimerRef.current) clearTimeout(pingTimerRef.current);
    pingTimerRef.current = setTimeout(() => setJustPinged(false), 3500);
  }, []);

  React.useEffect(() => {
    return () => {
      if (pingTimerRef.current) clearTimeout(pingTimerRef.current);
    };
  }, []);

  const loadFeed = React.useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const supabase = createClient();
        if (isAdmin) {
          const data = await fetchAdminNotificationFeed(supabase, {
            userId: session.userId,
            isSuperAdmin,
            selectedTenantId,
          });
          setAdminFeed(data);
          onCountsChangeRef.current?.({
            unreadMessages: data.unreadMessageCount,
            pendingPayments: data.pendingPaymentsTotal,
            pendingPayouts: data.pendingPayoutsTotal,
            overdueCount: 0,
          });
        } else {
          const data = await fetchKolektorNotificationFeed(supabase, session.userId);
          setKolektorFeed(data);
          onCountsChangeRef.current?.({
            unreadMessages: data.unreadMessageCount,
            pendingPayments: 0,
            pendingPayouts: 0,
            overdueCount: data.overdueTotal,
          });
        }
      } catch {
        // Biarkan data terakhir tetap tampil bila jaringan sesaat terganggu
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [isAdmin, isSuperAdmin, selectedTenantId, session.userId]
  );

  React.useEffect(() => {
    void loadFeed(true);
  }, [loadFeed]);

  // Handler event Realtime instan -> memicu Toast pemberitahuan otomatis & denyut lonceng
  const handleRealtimeEvent = React.useCallback(
    (table: RealtimeTable, payload: RealtimePayload) => {
      const eventType = payload.eventType;
      const row = (payload.new ?? {}) as Record<string, unknown>;
      const oldRow = (payload.old ?? {}) as Record<string, unknown>;

      // 1. Pesan baru masuk (Admin maupun Kolektor)
      if (table === 'app_messages' && eventType === 'INSERT') {
        const msgId = String(row.id ?? '');
        const senderId = String(row.sender_user_id ?? '');
        if (!msgId || senderId === session.userId) return;

        // Jika Super Admin sedang memfilter 1 tenant spesifik, hormati filter tersebut
        if (isAdmin && isSuperAdmin && selectedTenantId) {
          const scope = String(row.target_scope ?? '');
          const tTarget = String(row.target_tenant_id ?? '');
          const tSender = String(row.sender_tenant_id ?? '');
          const matchesTenant =
            scope === 'all_tenants' ||
            scope === 'all_tenant_admins' ||
            tTarget === selectedTenantId ||
            tSender === selectedTenantId;
          if (!matchesTenant) return;
        }

        const dedupeKey = `msg:${msgId}`;
        if (seenEventKeysRef.current.has(dedupeKey)) return;
        seenEventKeysRef.current.add(dedupeKey);

        const senderName = String(row.sender_name ?? 'Pengguna');
        const subject = String(row.subject ?? 'Pesan Baru');
        const body = String(row.body ?? '');
        const priority = String(row.priority ?? 'normal');
        const snippet = body.length > 90 ? `${body.slice(0, 90)}…` : body;
        const prefix = priority === 'urgent' ? '[Mendesak] ' : priority === 'important' ? '[Penting] ' : '';

        triggerBellPing();
        if (priority === 'urgent') {
          toast.error(`${prefix}Pesan dari ${senderName}`, `${subject}${snippet ? ` — ${snippet}` : ''}`);
        } else {
          toast.info(`${prefix}Pesan dari ${senderName}`, `${subject}${snippet ? ` — ${snippet}` : ''}`);
        }
        return;
      }

      // 2. Event Operasional Admin: Setoran baru pending & Pengajuan pencairan reward baru
      if (isAdmin) {
        if (table === 'payments' && eventType === 'INSERT' && row.status === 'pending') {
          const payId = String(row.id ?? '');
          if (isSuperAdmin && selectedTenantId && String(row.tenant_id ?? '') !== selectedTenantId) {
            return;
          }
          const dedupeKey = `pay-new:${payId}`;
          if (!payId || seenEventKeysRef.current.has(dedupeKey)) return;
          seenEventKeysRef.current.add(dedupeKey);

          triggerBellPing();
          toast.info(
            'Setoran Baru Masuk',
            `Kuitansi ${String(row.receipt_number ?? '-')} sebesar ${rupiah(Number(row.amount ?? 0))} menunggu verifikasi.`
          );
          return;
        }

        if (table === 'reward_payouts' && eventType === 'INSERT' && row.status === 'requested') {
          const payoutId = String(row.id ?? '');
          if (isSuperAdmin && selectedTenantId && String(row.tenant_id ?? '') !== selectedTenantId) {
            return;
          }
          const dedupeKey = `payout-new:${payoutId}`;
          if (!payoutId || seenEventKeysRef.current.has(dedupeKey)) return;
          seenEventKeysRef.current.add(dedupeKey);

          triggerBellPing();
          toast.info(
            'Pengajuan Pencairan Reward',
            `Pengajuan ${String(row.payout_number ?? '-')} sebesar ${rupiah(Number(row.amount ?? 0))} perlu diproses.`
          );
          return;
        }
      } else {
        // 3. Event Operasional Kolektor: Status setoran & status pencairan reward berubah
        if (table === 'payments' && eventType === 'UPDATE') {
          const newStatus = String(row.status ?? '');
          const oldStatus = String(oldRow.status ?? '');
          const payId = String(row.id ?? '');
          if (!payId || newStatus === oldStatus) return;
          if (newStatus !== 'verified' && newStatus !== 'rejected') return;

          const dedupeKey = `pay-upd:${payId}:${newStatus}`;
          if (seenEventKeysRef.current.has(dedupeKey)) return;
          seenEventKeysRef.current.add(dedupeKey);

          triggerBellPing();
          const rcpt = String(row.receipt_number ?? '');
          const amt = rupiah(Number(row.amount ?? 0));
          if (newStatus === 'verified') {
            toast.success('Setoran Disetujui Admin', `Kuitansi ${rcpt} (${amt}) telah terverifikasi.`);
          } else {
            const reason = String(row.rejection_reason ?? '');
            toast.error(
              'Setoran Ditolak Admin',
              `Kuitansi ${rcpt} (${amt}) ditolak${reason ? `: ${reason}` : '.'}`
            );
          }
          return;
        }

        if (table === 'reward_payouts' && eventType === 'UPDATE') {
          const newStatus = String(row.status ?? '');
          const oldStatus = String(oldRow.status ?? '');
          const payoutId = String(row.id ?? '');
          if (!payoutId || newStatus === oldStatus) return;
          if (newStatus !== 'approved' && newStatus !== 'paid' && newStatus !== 'rejected') return;

          const dedupeKey = `payout-upd:${payoutId}:${newStatus}`;
          if (seenEventKeysRef.current.has(dedupeKey)) return;
          seenEventKeysRef.current.add(dedupeKey);

          triggerBellPing();
          const num = String(row.payout_number ?? '');
          const amt = rupiah(Number(row.amount ?? 0));
          if (newStatus === 'rejected') {
            toast.error('Pencairan Reward Ditolak', `${num} (${amt}) ditolak oleh admin.`);
          } else {
            toast.success(
              'Status Pencairan Reward Diperbarui',
              `${num} (${amt}) kini berstatus ${PAYOUT_STATUS_LABELS[newStatus as keyof typeof PAYOUT_STATUS_LABELS] ?? newStatus}.`
            );
          }
        }
      }
    },
    [isAdmin, isSuperAdmin, selectedTenantId, session.userId, toast, triggerBellPing]
  );

  useSupabaseRealtime(
    isAdmin ? ADMIN_RT_TABLES : KOLEKTOR_RT_TABLES,
    () => {
      void loadFeed(true);
    },
    { onEvent: handleRealtimeEvent }
  );

  const messages = isAdmin ? (adminFeed?.messages ?? []) : (kolektorFeed?.messages ?? []);
  const readIds = isAdmin
    ? (adminFeed?.readIds ?? new Set<string>())
    : (kolektorFeed?.readIds ?? new Set<string>());
  const unreadMessageCount = isAdmin
    ? (adminFeed?.unreadMessageCount ?? 0)
    : (kolektorFeed?.unreadMessageCount ?? 0);
  const activityCount = isAdmin
    ? (adminFeed?.pendingPaymentsTotal ?? 0) + (adminFeed?.pendingPayoutsTotal ?? 0)
    : (kolektorFeed?.overdueTotal ?? 0);
  const totalBadgeCount = isAdmin
    ? (adminFeed?.totalBadgeCount ?? initialBadgeCount)
    : (kolektorFeed?.totalBadgeCount ?? initialBadgeCount);

  // Sinkronkan state ringkas ke parent shell (mis. tombol lonceng pada KolektorGreetingHeader)
  React.useEffect(() => {
    onStateChangeRef.current?.({
      totalBadgeCount,
      unreadMessages: unreadMessageCount,
      pendingPayments: adminFeed?.pendingPaymentsTotal ?? 0,
      pendingPayouts: adminFeed?.pendingPayoutsTotal ?? 0,
      overdueCount: kolektorFeed?.overdueTotal ?? initialBadgeCount,
      justPinged,
    });
  }, [
    totalBadgeCount,
    unreadMessageCount,
    adminFeed?.pendingPaymentsTotal,
    adminFeed?.pendingPayoutsTotal,
    kolektorFeed?.overdueTotal,
    initialBadgeCount,
    justPinged,
  ]);

  // Saat panel dibuka dari tombol eksternal (KolektorShell), muat ulang data terbaru
  React.useEffect(() => {
    if (open) {
      void loadFeed(false);
    }
  }, [open, loadFeed]);

  const handleOpenMessage = async (msg: AppMessage) => {
    setViewingMessage(msg);
    setOpen(false);
    if (isMessageUnread(msg, session.userId, readIds)) {
      // Optimistic update agar badge langsung turun
      if (isAdmin && adminFeed) {
        const nextSet = new Set(adminFeed.readIds);
        nextSet.add(msg.id);
        const nextUnread = Math.max(0, adminFeed.unreadMessageCount - 1);
        setAdminFeed({
          ...adminFeed,
          readIds: nextSet,
          unreadMessageCount: nextUnread,
          totalBadgeCount: nextUnread + adminFeed.pendingPaymentsTotal + adminFeed.pendingPayoutsTotal,
        });
      } else if (!isAdmin && kolektorFeed) {
        const nextSet = new Set(kolektorFeed.readIds);
        nextSet.add(msg.id);
        const nextUnread = Math.max(0, kolektorFeed.unreadMessageCount - 1);
        setKolektorFeed({
          ...kolektorFeed,
          readIds: nextSet,
          unreadMessageCount: nextUnread,
          totalBadgeCount: nextUnread + kolektorFeed.overdueTotal,
        });
      }
      try {
        const supabase = createClient();
        await markMessagesAsRead(supabase, session.userId, [msg.id]);
        void loadFeed(true);
      } catch {
        // Akan tersinkron ulang pada refresh berikutnya
      }
    }
  };

  const handleMarkAllRead = async () => {
    const unreadIds = messages
      .filter((m) => isMessageUnread(m, session.userId, readIds))
      .map((m) => m.id);
    if (unreadIds.length === 0) return;

    setMarkingAll(true);
    try {
      const supabase = createClient();
      await markMessagesAsRead(supabase, session.userId, unreadIds);
      await loadFeed(true);
      toast.success('Semua pesan ditandai dibaca');
    } catch (err) {
      toast.error('Gagal menandai dibaca', err instanceof Error ? err.message : undefined);
    } finally {
      setMarkingAll(false);
    }
  };

  const openNewCompose = () => {
    setOpen(false);
    setComposePreset({
      sourceModule: 'notification_panel',
    });
    setComposeOpen(true);
  };

  const openReplyCompose = (msg: AppMessage) => {
    setViewingMessage(null);
    setOpen(false);
    setComposePreset(buildReplyPreset(msg, session, 'notification_panel'));
    setComposeOpen(true);
  };

  const navigateAndClose = (href: string) => {
    setOpen(false);
    router.push(href);
  };

  const showMessagesSection = tab === 'all' || tab === 'messages';
  const showActivitySection = tab === 'all' || tab === 'activity';

  return (
    <div className={hideTriggerButton ? '' : 'relative'}>
      {/* Tombol Ikon Lonceng + Badge Total Realtime */}
      {!hideTriggerButton && (
        <button
          type="button"
          onClick={() => {
            setOpen((v) => !v);
          }}
          aria-label="Pusat Notifikasi"
          title="Pusat Notifikasi & Pesan Realtime"
          className={
            isAdmin
              ? `relative flex h-9 w-9 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                  open
                    ? 'border-blue-500 bg-blue-50 text-blue-700 ring-2 ring-blue-500/20'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`
              : `relative flex h-9 w-9 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  open
                    ? 'bg-blue-100 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100'
                }`
          }
        >
          <Bell className={`${isAdmin ? 'h-4 w-4' : 'h-5 w-5'} ${justPinged ? 'animate-bounce text-blue-600' : ''}`} />
          {totalBadgeCount > 0 && (
            <span className="absolute -top-1 -right-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-xs">
              {totalBadgeCount > 99 ? '99+' : totalBadgeCount}
            </span>
          )}
          {justPinged && (
            <span className="pointer-events-none absolute -top-1 -right-1 flex h-4.5 w-4.5 rounded-full bg-rose-400 opacity-75 animate-ping" />
          )}
        </button>
      )}

      {/* Dropdown / Sheet Pusat Notifikasi */}
      {open && (
        <>
          <div
            className="fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-[1px] sm:bg-transparent sm:backdrop-blur-none"
            onClick={() => setOpen(false)}
          />
          <div
            className={
              isAdmin
                ? 'fixed inset-x-3 top-16 z-50 sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[430px] flex max-h-[82vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl ring-1 ring-slate-900/5'
                : 'fixed inset-x-3 top-16 z-50 mx-auto max-w-[456px] flex max-h-[80vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl ring-1 ring-slate-900/5'
            }
          >
            {/* Header Panel */}
            <div className="flex items-center justify-between gap-2 bg-gradient-to-r from-blue-600 to-blue-700 px-4 py-3 text-white">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 shrink-0" />
                  <h2 className="text-sm font-bold truncate">Pusat Notifikasi</h2>
                  {totalBadgeCount > 0 && (
                    <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10.5px] font-bold">
                      {totalBadgeCount}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-blue-100 truncate">
                  Pesan &amp; aktivitas operasional realtime
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={openNewCompose}
                  className="inline-flex items-center gap-1 rounded-xl bg-white px-2.5 py-1.5 text-[11px] font-bold text-blue-700 shadow-xs hover:bg-blue-50 transition-colors cursor-pointer"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  <span>Tulis Pesan</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Tutup panel notifikasi"
                  className="rounded-lg p-1 text-blue-100 hover:bg-white/15 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Tab Filter + Tombol Tandai Semua Dibaca */}
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-3 py-2">
              <div className="flex items-center gap-1">
                {(
                  [
                    { key: 'all', label: 'Semua', count: totalBadgeCount },
                    { key: 'messages', label: 'Pesan', count: unreadMessageCount },
                    {
                      key: 'activity',
                      label: isAdmin ? 'Aktivitas' : 'Tagihan',
                      count: activityCount,
                    },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTab(t.key)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer ${
                      tab === t.key
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-200/70'
                    }`}
                  >
                    <span>{t.label}</span>
                    {t.count > 0 && (
                      <span
                        className={`rounded-full px-1.5 text-[10px] font-bold ${
                          tab === t.key ? 'bg-white/25 text-white' : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {t.count}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {unreadMessageCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  disabled={markingAll}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer disabled:opacity-50"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>{markingAll ? '...' : 'Tandai dibaca'}</span>
                </button>
              )}
            </div>

            {/* Daftar Isi Scrollable */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {loading && !adminFeed && !kolektorFeed ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Memuat pusat notifikasi...
                </div>
              ) : (
                <>
                  {/* SECTION 1: PESAN REALTIME */}
                  {showMessagesSection && (
                    <div>
                      <div className="flex items-center justify-between bg-slate-50/50 px-4 py-1.5">
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                          Pesan &amp; Pengumuman ({messages.length})
                        </span>
                      </div>

                      {messages.length === 0 ? (
                        <div className="px-4 py-6 text-center">
                          <Mail className="mx-auto h-7 w-7 text-slate-300" />
                          <p className="mt-1.5 text-xs font-medium text-slate-600">
                            Belum ada pesan masuk atau terkirim.
                          </p>
                          <button
                            type="button"
                            onClick={openNewCompose}
                            className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                          >
                            <Send className="h-3 w-3" />
                            Kirim pesan pertama sekarang
                          </button>
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {messages.slice(0, tab === 'messages' ? 20 : 6).map((msg) => {
                            const unread = isMessageUnread(msg, session.userId, readIds);
                            const isMine = msg.sender_user_id === session.userId;

                            return (
                              <button
                                key={msg.id}
                                type="button"
                                onClick={() => void handleOpenMessage(msg)}
                                className={`w-full text-left px-4 py-3 transition-colors cursor-pointer hover:bg-blue-50/40 ${
                                  unread ? 'bg-blue-50/60' : 'bg-white'
                                }`}
                              >
                                <div className="flex items-start gap-2.5">
                                  <span
                                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${
                                      msg.priority === 'urgent'
                                        ? 'bg-rose-100 text-rose-700'
                                        : msg.priority === 'important'
                                          ? 'bg-amber-100 text-amber-800'
                                          : isMine
                                            ? 'bg-slate-100 text-slate-600'
                                            : 'bg-blue-100 text-blue-700'
                                    }`}
                                  >
                                    {isMine ? <Send className="h-3.5 w-3.5" /> : <Mail className="h-3.5 w-3.5" />}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="truncate text-xs font-bold text-slate-900">
                                        {isMine ? `Kepada: ${msg.target_label}` : msg.sender_name}
                                      </p>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        {msg.priority !== 'normal' && (
                                          <Badge tone={priorityBadgeVariant(msg.priority)}>
                                            {MESSAGE_PRIORITY_LABELS[msg.priority as MessagePriority] ?? msg.priority}
                                          </Badge>
                                        )}
                                        {unread && (
                                          <span
                                            className="h-2 w-2 rounded-full bg-blue-600"
                                            title="Belum dibaca"
                                          />
                                        )}
                                      </div>
                                    </div>
                                    <p className="mt-0.5 truncate text-xs font-semibold text-slate-800">
                                      {msg.subject}
                                    </p>
                                    <p className="mt-0.5 line-clamp-2 text-[11.5px] text-slate-500">
                                      {msg.body}
                                    </p>
                                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-slate-400">
                                      <span>{tanggalJamWIB(msg.created_at)}</span>
                                      <span>•</span>
                                      <span className="truncate max-w-[190px]">
                                        {isMine
                                          ? 'Terkirim'
                                          : `${USER_ROLE_LABELS[msg.sender_role]} → ${msg.target_label}`}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* SECTION 2: AKTIVITAS OPERASIONAL (ADMIN vs KOLEKTOR) */}
                  {showActivitySection && isAdmin && (
                    <div>
                      <div className="flex items-center justify-between bg-slate-50/50 px-4 py-1.5">
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                          Menunggu Tindakan Admin ({activityCount})
                        </span>
                      </div>

                      {activityCount === 0 ? (
                        <div className="px-4 py-5 text-center text-xs text-slate-500">
                          <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-500" />
                          <p className="mt-1 font-medium text-slate-700">
                            Tidak ada setoran atau pencairan pending.
                          </p>
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {(adminFeed?.pendingPayments ?? []).slice(0, 5).map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => navigateAndClose('/admin/verifikasi-setoran')}
                              className="flex w-full items-start gap-2.5 px-4 py-3 text-left hover:bg-amber-50/50 transition-colors cursor-pointer"
                            >
                              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                                <ReceiptText className="h-4 w-4" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-bold text-slate-900 truncate">
                                    Setoran Menunggu Verifikasi
                                  </p>
                                  <span className="text-xs font-bold text-amber-800 shrink-0">
                                    {rupiah(p.amount)}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  Kuitansi <span className="font-mono font-semibold">{p.receipt_number}</span> •{' '}
                                  {tanggalJamWIB(p.paid_at)}
                                </p>
                              </div>
                            </button>
                          ))}

                          {(adminFeed?.pendingPayouts ?? []).slice(0, 5).map((po) => (
                            <button
                              key={po.id}
                              type="button"
                              onClick={() => navigateAndClose('/admin/reward')}
                              className="flex w-full items-start gap-2.5 px-4 py-3 text-left hover:bg-emerald-50/50 transition-colors cursor-pointer"
                            >
                              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                                <Award className="h-4 w-4" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-bold text-slate-900 truncate">
                                    Pengajuan Pencairan Reward
                                  </p>
                                  <span className="text-xs font-bold text-emerald-700 shrink-0">
                                    {rupiah(po.amount)}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  No. <span className="font-mono font-semibold">{po.payout_number}</span> •{' '}
                                  {tanggalJamWIB(po.requested_at)}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {showActivitySection && !isAdmin && (
                    <div>
                      <div className="flex items-center justify-between bg-slate-50/50 px-4 py-1.5">
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                          Tagihan Menunggak &amp; Update Status
                        </span>
                      </div>

                      {(kolektorFeed?.overdueItems.length ?? 0) === 0 &&
                      (kolektorFeed?.recentPayments.length ?? 0) === 0 &&
                      (kolektorFeed?.recentPayouts.length ?? 0) === 0 ? (
                        <div className="px-4 py-5 text-center text-xs text-slate-500">
                          <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-500" />
                          <p className="mt-1 font-medium text-slate-700">
                            Semua tagihan lancar &amp; belum ada update terbaru.
                          </p>
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {(kolektorFeed?.overdueItems ?? []).slice(0, 5).map((ov) => (
                            <button
                              key={ov.installment_id ?? `${ov.subscription_id}-${ov.installment_no}`}
                              type="button"
                              onClick={() => navigateAndClose('/kolektor/konsumen?filter=overdue')}
                              className="flex w-full items-start gap-2.5 px-4 py-3 text-left hover:bg-rose-50/50 transition-colors cursor-pointer"
                            >
                              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                                <AlertTriangle className="h-4 w-4" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-bold text-slate-900 truncate">
                                    {ov.consumer_name ?? 'Konsumen'}
                                  </p>
                                  <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 shrink-0">
                                    Telat {ov.days_overdue ?? 0} hr
                                  </span>
                                </div>
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  Angsuran #{ov.installment_no} • Sisa{' '}
                                  <strong className="text-slate-700">
                                    {rupiah(ov.total_amount_outstanding ?? 0)}
                                  </strong>
                                </p>
                              </div>
                            </button>
                          ))}

                          {(kolektorFeed?.recentPayments ?? []).slice(0, 4).map((rp) => (
                            <button
                              key={rp.id}
                              type="button"
                              onClick={() => navigateAndClose('/kolektor/setoran')}
                              className="flex w-full items-start gap-2.5 px-4 py-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                            >
                              <span
                                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                                  rp.status === 'verified'
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-rose-100 text-rose-700'
                                }`}
                              >
                                {rp.status === 'verified' ? (
                                  <CheckCircle2 className="h-4 w-4" />
                                ) : (
                                  <XCircle className="h-4 w-4" />
                                )}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-bold text-slate-900 truncate">
                                    Setoran {rp.status === 'verified' ? 'Disetujui' : 'Ditolak'}
                                  </p>
                                  <span className="text-xs font-bold text-slate-800 shrink-0">
                                    {rupiah(rp.amount)}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-[11px] text-slate-500 truncate">
                                  {rp.receipt_number}
                                  {rp.rejection_reason ? ` • ${rp.rejection_reason}` : ''}
                                </p>
                              </div>
                            </button>
                          ))}

                          {(kolektorFeed?.recentPayouts ?? []).slice(0, 3).map((po) => (
                            <button
                              key={po.id}
                              type="button"
                              onClick={() => navigateAndClose('/kolektor/reward')}
                              className="flex w-full items-start gap-2.5 px-4 py-2.5 text-left hover:bg-emerald-50/40 transition-colors cursor-pointer"
                            >
                              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                                <Award className="h-4 w-4" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-bold text-slate-900 truncate">
                                    Reward {PAYOUT_STATUS_LABELS[po.status]}
                                  </p>
                                  <span className="text-xs font-bold text-emerald-700 shrink-0">
                                    {rupiah(po.amount)}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  {po.payout_number}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer Panel */}
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-4 py-2.5">
              {isAdmin ? (
                <Link
                  href="/admin/pesan"
                  onClick={() => setOpen(false)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-800"
                >
                  <span>Buka Semua Pesan &amp; Notifikasi</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => navigateAndClose('/kolektor/konsumen?filter=overdue')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
                >
                  <span>Lihat Semua Tagihan Menunggak</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Live
              </span>
            </div>
          </div>
        </>
      )}

      {/* Modal Detail Pesan */}
      <Modal
        open={Boolean(viewingMessage)}
        onClose={() => setViewingMessage(null)}
        title={viewingMessage?.subject ?? 'Detail Pesan'}
        subtitle={
          viewingMessage
            ? `Dari ${viewingMessage.sender_name} (${USER_ROLE_LABELS[viewingMessage.sender_role]})`
            : undefined
        }
        headerTone="primary"
        maxWidth="lg"
      >
        {viewingMessage && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge tone={priorityBadgeVariant(viewingMessage.priority)}>
                Prioritas:{' '}
                {MESSAGE_PRIORITY_LABELS[viewingMessage.priority as MessagePriority] ??
                  viewingMessage.priority}
              </Badge>
              <Badge tone="info">Kepada: {viewingMessage.target_label}</Badge>
              {viewingMessage.source_module && (
                <Badge tone="neutral">
                  Sumber: {SOURCE_MODULE_LABELS[viewingMessage.source_module] ?? viewingMessage.source_module}
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-[11.5px] text-slate-500">
              <Clock className="h-3.5 w-3.5" />
              <span>Dikirim {tanggalJamWIB(viewingMessage.created_at)}</span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
              {viewingMessage.body}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div>
                {viewingMessage.related_url && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const url = viewingMessage.related_url!;
                      setViewingMessage(null);
                      router.push(url);
                    }}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Buka Halaman Terkait
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setViewingMessage(null)}
                >
                  Tutup
                </Button>
                {viewingMessage.sender_user_id !== session.userId && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => openReplyCompose(viewingMessage)}
                  >
                    <Reply className="h-3.5 w-3.5" />
                    Balas Pesan
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Tulis / Balas Pesan */}
      <ComposeMessageModal
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        onSent={() => {
          void loadFeed(true);
        }}
        session={session}
        tenants={tenants}
        preset={composePreset}
      />
    </div>
  );
}
