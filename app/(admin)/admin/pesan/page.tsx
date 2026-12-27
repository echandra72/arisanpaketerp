'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Bell,
  CheckCheck,
  Clock,
  ExternalLink,
  Inbox,
  Mail,
  Megaphone,
  MessageSquare,
  Reply,
  Search,
  Send,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchAppMessages,
  fetchReadMessageIds,
  isMessageUnread,
  markMessagesAsRead,
  MESSAGE_PRIORITY_LABELS,
  MESSAGE_SCOPE_LABELS,
  SOURCE_MODULE_LABELS,
} from '@/lib/notifications';
import { useSupabaseRealtime } from '@/lib/useRealtime';
import { tanggalJamWIB } from '@/lib/format';
import { USER_ROLE_LABELS } from '@/lib/constants';
import type { AppMessage, MessagePriority, MessageTargetScope } from '@/lib/types';
import {
  Badge,
  Button,
  EmptyState,
  ErrorBanner,
  Select,
  Spinner,
  useToast,
} from '@/components/ui';
import { TenantBadge, useAdminTenant } from '@/components/AdminShell';
import { buildReplyPreset } from '@/components/ComposeMessageModal';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';

type BoxTab = 'inbox' | 'sent' | 'all';

function priorityVariant(p: string): 'neutral' | 'warning' | 'danger' {
  if (p === 'urgent') return 'danger';
  if (p === 'important') return 'warning';
  return 'neutral';
}

/**
 * Halaman Pesan & Notifikasi Realtime (/admin/pesan)
 * - Super Admin: Broadcast ke semua tenant, tenant tertentu, atau kolektor tertentu + pantau percakapan
 * - Owner/Admin Tenant: Broadcast ke semua kolektor di tenantnya, pesan ke kolektor tertentu, atau hubungi Super Admin
 * - Mendukung balas 2 arah, tandai dibaca, filter prioritas & pencarian, serta update otomatis Supabase Realtime
 */
export default function AdminPesanPage() {
  const router = useRouter();
  const toast = useToast();
  const { session, isSuperAdmin, selectedTenantId, openComposeMessage } = useAdminTenant();

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [messages, setMessages] = React.useState<AppMessage[]>([]);
  const [readIds, setReadIds] = React.useState<Set<string>>(new Set());

  const [tab, setTab] = React.useState<BoxTab>('inbox');
  const [search, setSearch] = React.useState('');
  const [priorityFilter, setPriorityFilter] = React.useState<'all' | MessagePriority>('all');
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [markingAll, setMarkingAll] = React.useState(false);
  const [guideOpen, setGuideOpen] = React.useState(false);

  const userId = session?.userId ?? '';

  const load = React.useCallback(
    async (silent = false) => {
      if (!userId) return;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const supabase = createClient();
        const [msgList, readSet] = await Promise.all([
          fetchAppMessages(supabase, {
            limit: 120,
            tenantId: isSuperAdmin && selectedTenantId ? selectedTenantId : undefined,
          }),
          fetchReadMessageIds(supabase, userId),
        ]);
        setMessages(msgList);
        setReadIds(readSet);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Gagal memuat daftar pesan.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [userId, isSuperAdmin, selectedTenantId]
  );

  React.useEffect(() => {
    void load();
  }, [load]);

  useSupabaseRealtime(['app_messages', 'app_message_reads'], () => {
    void load(true);
  });

  const inboxCount = React.useMemo(
    () => messages.filter((m) => m.sender_user_id !== userId).length,
    [messages, userId]
  );
  const unreadCount = React.useMemo(
    () => messages.filter((m) => isMessageUnread(m, userId, readIds)).length,
    [messages, userId, readIds]
  );
  const sentCount = React.useMemo(
    () => messages.filter((m) => m.sender_user_id === userId).length,
    [messages, userId]
  );

  const filteredMessages = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return messages.filter((m) => {
      if (tab === 'inbox' && m.sender_user_id === userId) return false;
      if (tab === 'sent' && m.sender_user_id !== userId) return false;
      if (priorityFilter !== 'all' && m.priority !== priorityFilter) return false;
      if (q) {
        const hay = `${m.subject} ${m.body} ${m.sender_name} ${m.target_label}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [messages, tab, userId, priorityFilter, search]);

  const selectedMessage = React.useMemo(
    () =>
      filteredMessages.find((m) => m.id === selectedId) ??
      messages.find((m) => m.id === selectedId) ??
      filteredMessages[0] ??
      null,
    [filteredMessages, messages, selectedId]
  );

  // Cari pesan induk & balasan terkait untuk tampilan thread ringan
  const relatedThread = React.useMemo(() => {
    if (!selectedMessage) return [];
    const rootId = selectedMessage.parent_id ?? selectedMessage.id;
    return messages
      .filter((m) => m.id === rootId || m.parent_id === rootId)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }, [messages, selectedMessage]);

  const handleSelectMessage = async (msg: AppMessage) => {
    setSelectedId(msg.id);
    if (userId && isMessageUnread(msg, userId, readIds)) {
      setReadIds((prev) => {
        const next = new Set(prev);
        next.add(msg.id);
        return next;
      });
      try {
        const supabase = createClient();
        await markMessagesAsRead(supabase, userId, [msg.id]);
      } catch {
        // Sinkron ulang pada refresh berikutnya
      }
    }
  };

  const handleMarkAllRead = async () => {
    if (!userId) return;
    const unreadIds = messages
      .filter((m) => isMessageUnread(m, userId, readIds))
      .map((m) => m.id);
    if (unreadIds.length === 0) return;

    setMarkingAll(true);
    try {
      const supabase = createClient();
      await markMessagesAsRead(supabase, userId, unreadIds);
      setReadIds((prev) => {
        const next = new Set(prev);
        for (const id of unreadIds) next.add(id);
        return next;
      });
      toast.success('Semua pesan ditandai sudah dibaca');
    } catch (err) {
      toast.error('Gagal memperbarui status baca', err instanceof Error ? err.message : undefined);
    } finally {
      setMarkingAll(false);
    }
  };

  const handleReply = (msg: AppMessage) => {
    if (!session) return;
    openComposeMessage(buildReplyPreset(msg, session, 'pesan_page'));
  };

  if (loading) return <Spinner label="Memuat pusat pesan & notifikasi..." />;
  if (error) return <ErrorBanner message={error} onRetry={load} />;

  return (
    <div className="space-y-5">
      {/* Header Halaman */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Pesan &amp; Pusat Notifikasi Realtime
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {isSuperAdmin
              ? 'Kirim broadcast ke seluruh tenant, pesan ke tenant tertentu, atau komunikasi 2 arah dengan kolektor.'
              : 'Kirim pengumuman ke seluruh kolektor tenant, pesan langsung ke kolektor tertentu, atau hubungi Super Admin.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <UsageGuideToggleButton
            open={guideOpen}
            onToggle={() => setGuideOpen((v) => !v)}
          />
          {unreadCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={handleMarkAllRead}
              disabled={markingAll}
            >
              <CheckCheck className="h-4 w-4" />
              {markingAll ? 'Memproses...' : `Tandai Dibaca (${unreadCount})`}
            </Button>
          )}
          {isSuperAdmin && (
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() =>
                openComposeMessage({
                  targetScope: 'all_tenants',
                  sourceModule: 'pesan_page',
                })
              }
            >
              <Megaphone className="h-4 w-4 text-blue-600" />
              Broadcast Semua Tenant
            </Button>
          )}
          <Button
            type="button"
            size="md"
            onClick={() =>
              openComposeMessage({
                targetScope: isSuperAdmin
                  ? selectedTenantId
                    ? 'tenant_all'
                    : 'all_tenants'
                  : 'tenant_collectors',
                targetTenantId: isSuperAdmin ? selectedTenantId || null : session?.profile.tenant_id,
                sourceModule: 'pesan_page',
              })
            }
          >
            <Send className="h-4 w-4" />
            Tulis Pesan Baru
          </Button>
        </div>
      </div>

      {/* Petunjuk Pemakaian (Tertutup Secara Default) */}
      <UsageGuideBanner
        open={guideOpen}
        onToggle={() => setGuideOpen((v) => !v)}
        title="Petunjuk Pemakaian — Pesan & Notifikasi Realtime"
        summary="Alur kirim broadcast lintas tenant, komunikasi 2 arah Tenant ↔ Kolektor, dan pintasan dari modul lain."
        steps={[
          <React.Fragment key="p1">
            <strong>Super Admin → Semua Tenant:</strong> Klik <em>Broadcast Semua Tenant</em> atau{' '}
            <em>Tulis Pesan Baru</em> untuk mengirim pengumuman ke seluruh tenant (admin &amp; kolektor),
            khusus semua admin tenant, 1 tenant tertentu, atau langsung ke 1 kolektor spesifik.
          </React.Fragment>,
          <React.Fragment key="p2">
            <strong>Komunikasi 2 Arah Tenant ↔ Kolektor:</strong> Admin/Owner Tenant dapat mengirim pesan
            ke <em>semua kolektor</em> atau <em>kolektor tertentu</em> di bawah tenantnya. Kolektor di HP
            langsung menerima popup Toast realtime dan dapat menekan <em>Balas Pesan</em> kembali ke Admin.
          </React.Fragment>,
          <React.Fragment key="p3">
            <strong>Kirim dari Modul Lain &amp; Ikon Lonceng:</strong> Selain dari menu ini dan tombol{' '}
            <em>Tulis Pesan</em> pada ikon <strong>Lonceng Notifikasi</strong> di Top Bar, Anda juga bisa
            mengirim pesan langsung dari halaman <strong>Kolektor</strong>, <strong>Tenant</strong>,{' '}
            <strong>Verifikasi (Setoran)</strong>, dan <strong>Reward</strong>.
          </React.Fragment>,
          <React.Fragment key="p4">
            <strong>Status Baca &amp; Filter Prioritas:</strong> Membuka pesan otomatis menandainya sebagai
            sudah dibaca untuk akun Anda. Gunakan filter prioritas (<em>Normal</em>, <em>Penting</em>,{' '}
            <em>Mendesak</em>) atau kolom pencarian untuk menemukan percakapan dengan cepat.
          </React.Fragment>,
        ]}
        note="Seluruh pesan mematuhi isolasi multi-tenant RLS Supabase: kolektor hanya menerima pesan yang ditujukan kepadanya atau broadcast tenant/platform dan tidak pernah melihat pesan milik tenant atau kolektor lain."
      />

      {/* Ringkasan KPI Ringkas */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Belum Dibaca</span>
            <Bell className="h-4 w-4 text-rose-500" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-rose-600">{unreadCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Kotak Masuk</span>
            <Inbox className="h-4 w-4 text-blue-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">{inboxCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Pesan Terkirim</span>
            <Send className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">{sentCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Percakapan</span>
            <MessageSquare className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-slate-900">{messages.length}</p>
        </div>
      </div>

      {/* Filter Bar & Tabs */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'inbox', label: 'Kotak Masuk', count: unreadCount },
              { key: 'sent', label: 'Terkirim', count: sentCount },
              { key: 'all', label: 'Semua Pesan', count: messages.length },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                tab === t.key
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
              }`}
            >
              <span>{t.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  tab === t.key
                    ? 'bg-white/25 text-white'
                    : t.key === 'inbox' && t.count > 0
                      ? 'bg-rose-500 text-white'
                      : 'bg-white text-slate-700'
                }`}
              >
                {t.count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari subjek, isi, pengirim..."
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <div className="sm:w-44">
            <Select
              aria-label="Filter Prioritas"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as 'all' | MessagePriority)}
              className="h-9 text-xs"
              options={[
                { value: 'all', label: 'Semua Prioritas' },
                { value: 'normal', label: 'Normal' },
                { value: 'important', label: 'Penting' },
                { value: 'urgent', label: 'Mendesak' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Split Master-Detail Panel */}
      {filteredMessages.length === 0 ? (
        <EmptyState
          title="Belum ada pesan pada tampilan ini"
          description="Kirim pengumuman atau pesan langsung ke tenant maupun kolektor secara realtime."
          action={
            <Button
              size="sm"
              onClick={() => openComposeMessage({ sourceModule: 'pesan_page' })}
            >
              <Send className="h-4 w-4" />
              Tulis Pesan Sekarang
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Kolom Kiri: Daftar Pesan */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-200/80 bg-white shadow-2xs overflow-hidden divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
            {filteredMessages.map((msg) => {
              const unread = isMessageUnread(msg, userId, readIds);
              const isMine = msg.sender_user_id === userId;
              const active = selectedMessage?.id === msg.id;

              return (
                <button
                  key={msg.id}
                  type="button"
                  onClick={() => void handleSelectMessage(msg)}
                  className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-50/90 border-l-[3px] border-l-blue-600'
                      : unread
                        ? 'bg-sky-50/50 hover:bg-blue-50/40'
                        : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {unread && (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-blue-600" />
                        )}
                        <p className="truncate text-xs font-bold text-slate-900">
                          {isMine ? `Kepada: ${msg.target_label}` : msg.sender_name}
                        </p>
                      </div>
                      <p className="mt-0.5 truncate text-[13px] font-semibold text-slate-800">
                        {msg.subject}
                      </p>
                    </div>
                    {msg.priority !== 'normal' && (
                      <Badge tone={priorityVariant(msg.priority)}>
                        {MESSAGE_PRIORITY_LABELS[msg.priority as MessagePriority] ?? msg.priority}
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-500">{msg.body}</p>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span>{tanggalJamWIB(msg.created_at)}</span>
                    <div className="flex items-center gap-1.5">
                      <TenantBadge tenantId={msg.target_tenant_id ?? msg.sender_tenant_id} />
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        {isMine ? 'Terkirim' : USER_ROLE_LABELS[msg.sender_role]}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Kolom Kanan: Detail & Balasan */}
          <div className="lg:col-span-7 rounded-2xl border border-slate-200/80 bg-white shadow-2xs flex flex-col overflow-hidden min-h-[420px]">
            {selectedMessage ? (
              <>
                <div className="border-b border-slate-100 bg-gradient-to-r from-slate-50 to-blue-50/40 px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                        <Badge tone={priorityVariant(selectedMessage.priority)}>
                          {MESSAGE_PRIORITY_LABELS[selectedMessage.priority as MessagePriority] ??
                            selectedMessage.priority}
                        </Badge>
                        <Badge tone="info">
                          {MESSAGE_SCOPE_LABELS[selectedMessage.target_scope as MessageTargetScope] ??
                            selectedMessage.target_scope}
                        </Badge>
                        {selectedMessage.source_module && (
                          <Badge tone="neutral">
                            {SOURCE_MODULE_LABELS[selectedMessage.source_module] ??
                              selectedMessage.source_module}
                          </Badge>
                        )}
                      </div>
                      <h2 className="text-base font-bold text-slate-900">
                        {selectedMessage.subject}
                      </h2>
                    </div>

                    {selectedMessage.sender_user_id !== userId && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleReply(selectedMessage)}
                      >
                        <Reply className="h-4 w-4" />
                        Balas Pesan
                      </Button>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Mail className="h-3.5 w-3.5 text-blue-600" />
                      Dari: <strong>{selectedMessage.sender_name}</strong> (
                      {USER_ROLE_LABELS[selectedMessage.sender_role]})
                    </span>
                    <span>
                      Kepada: <strong>{selectedMessage.target_label}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <Clock className="h-3.5 w-3.5" />
                      {tanggalJamWIB(selectedMessage.created_at)}
                    </span>
                  </div>
                </div>

                <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[460px]">
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                    {selectedMessage.body}
                  </div>

                  {selectedMessage.related_url && (
                    <div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => router.push(selectedMessage.related_url!)}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Buka Modul / Halaman Terkait
                      </Button>
                    </div>
                  )}

                  {/* Riwayat Rangkaian Balasan (Thread) bila ada > 1 pesan */}
                  {relatedThread.length > 1 && (
                    <div className="pt-3 border-t border-slate-100 space-y-2.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Riwayat Percakapan ({relatedThread.length} pesan)
                      </p>
                      <div className="space-y-2">
                        {relatedThread.map((item) => {
                          const mine = item.sender_user_id === userId;
                          return (
                            <div
                              key={item.id}
                              onClick={() => void handleSelectMessage(item)}
                              className={`rounded-xl border p-3 text-xs cursor-pointer transition-colors ${
                                item.id === selectedMessage.id
                                  ? 'border-blue-300 bg-blue-50/60'
                                  : mine
                                    ? 'border-slate-200 bg-slate-50 hover:bg-slate-100/70'
                                    : 'border-slate-200 bg-white hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-900">
                                  {item.sender_name}{' '}
                                  <span className="font-normal text-slate-500">
                                    ({USER_ROLE_LABELS[item.sender_role]})
                                  </span>
                                </span>
                                <span className="text-[10.5px] text-slate-400">
                                  {tanggalJamWIB(item.created_at)}
                                </span>
                              </div>
                              <p className="mt-1 text-slate-700 whitespace-pre-wrap">
                                {item.body}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center p-8 text-xs text-slate-400">
                Pilih pesan di sebelah kiri untuk melihat detail.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
