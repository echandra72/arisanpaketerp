'use client';

import * as React from 'react';
import { Building2, Megaphone, Reply, Send, Users } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { sendAppMessage } from '@/lib/notifications';
import { USER_ROLE_LABELS } from '@/lib/constants';
import type {
  AppMessage,
  MessagePriority,
  MessageTargetScope,
  SessionProfile,
} from '@/lib/types';
import { Button, Input, Modal, Select, Textarea, useToast } from '@/components/ui';

export interface ComposeTenantOption {
  id: string;
  name: string;
}

export interface ComposeCollectorOption {
  id: string;
  tenant_id: string;
  full_name: string;
  collector_code: string;
}

export interface ComposeMessagePreset {
  targetScope?: MessageTargetScope;
  targetTenantId?: string | null;
  targetCollectorId?: string | null;
  subject?: string;
  body?: string;
  priority?: MessagePriority;
  sourceModule?: string;
  parentId?: string | null;
  relatedUrl?: string | null;
  replyToSenderName?: string;
  replyToSubject?: string;
  lockTarget?: boolean;
}

/**
 * Bangun preset balasan 2 arah otomatis berdasarkan peran pengguna & pesan yang dibalas.
 */
export function buildReplyPreset(
  msg: AppMessage,
  session: SessionProfile,
  sourceModule = 'notification_panel'
): ComposeMessagePreset {
  const role = session.profile.role;
  const replySubject = msg.subject.toLowerCase().startsWith('re:')
    ? msg.subject
    : `Re: ${msg.subject}`;

  const base: ComposeMessagePreset = {
    subject: replySubject.slice(0, 160),
    priority: (msg.priority as MessagePriority) || 'normal',
    sourceModule,
    parentId: msg.id,
    relatedUrl: msg.related_url,
    replyToSenderName: msg.sender_name,
    replyToSubject: msg.subject,
  };

  if (role === 'collector') {
    return {
      ...base,
      targetScope: 'tenant_admins',
      targetTenantId: session.profile.tenant_id,
      targetCollectorId: null,
      lockTarget: true,
    };
  }

  if (role === 'super_admin') {
    if (msg.sender_role === 'collector' && msg.sender_collector_id) {
      return {
        ...base,
        targetScope: 'collector',
        targetTenantId: msg.sender_tenant_id ?? msg.target_tenant_id,
        targetCollectorId: msg.sender_collector_id,
        lockTarget: true,
      };
    }
    if ((msg.sender_role === 'owner' || msg.sender_role === 'admin') && msg.sender_tenant_id) {
      return {
        ...base,
        targetScope: 'tenant_admins',
        targetTenantId: msg.sender_tenant_id,
        targetCollectorId: null,
        lockTarget: true,
      };
    }
    return {
      ...base,
      targetScope: 'all_tenants',
    };
  }

  // Owner / Admin Tenant
  if (msg.sender_role === 'collector' && msg.sender_collector_id) {
    return {
      ...base,
      targetScope: 'collector',
      targetTenantId: session.profile.tenant_id,
      targetCollectorId: msg.sender_collector_id,
      lockTarget: true,
    };
  }
  if (msg.sender_role === 'super_admin') {
    return {
      ...base,
      targetScope: 'super_admin',
      targetTenantId: session.profile.tenant_id,
      targetCollectorId: null,
      lockTarget: true,
    };
  }
  return {
    ...base,
    targetScope: 'tenant_collectors',
    targetTenantId: session.profile.tenant_id,
    targetCollectorId: null,
  };
}

export function ComposeMessageModal({
  open,
  onClose,
  onSent,
  session,
  tenants: propTenants,
  collectors: propCollectors,
  preset,
}: {
  open: boolean;
  onClose: () => void;
  onSent?: (msg: AppMessage) => void;
  session: SessionProfile;
  tenants?: ComposeTenantOption[];
  collectors?: ComposeCollectorOption[];
  preset?: ComposeMessagePreset | null;
}) {
  const toast = useToast();
  const role = session.profile.role;
  const isSuperAdmin = role === 'super_admin';
  const isCollector = role === 'collector';

  const defaultScope: MessageTargetScope = isSuperAdmin
    ? 'all_tenants'
    : isCollector
      ? 'tenant_admins'
      : 'tenant_collectors';

  const [tenants, setTenants] = React.useState<ComposeTenantOption[]>(propTenants ?? []);
  const [collectors, setCollectors] = React.useState<ComposeCollectorOption[]>(propCollectors ?? []);
  const [loadingTargets, setLoadingTargets] = React.useState(false);

  const [targetScope, setTargetScope] = React.useState<MessageTargetScope>(defaultScope);
  const [targetTenantId, setTargetTenantId] = React.useState<string>('');
  const [targetCollectorId, setTargetCollectorId] = React.useState<string>('');
  const [priority, setPriority] = React.useState<MessagePriority>('normal');
  const [subject, setSubject] = React.useState('');
  const [body, setBody] = React.useState('');
  const [sending, setSending] = React.useState(false);

  React.useEffect(() => {
    if (propTenants && propTenants.length > 0) setTenants(propTenants);
  }, [propTenants]);

  React.useEffect(() => {
    if (propCollectors && propCollectors.length > 0) setCollectors(propCollectors);
  }, [propCollectors]);

  // Sinkronkan form ketika modal dibuka / preset berubah
  React.useEffect(() => {
    if (!open) return;
    setTargetScope(preset?.targetScope ?? defaultScope);
    setTargetTenantId(
      preset?.targetTenantId ??
        (isSuperAdmin ? (propTenants?.[0]?.id ?? '') : (session.profile.tenant_id ?? ''))
    );
    setTargetCollectorId(preset?.targetCollectorId ?? '');
    setPriority(preset?.priority ?? 'normal');
    setSubject(preset?.subject ?? '');
    setBody(preset?.body ?? '');
  }, [open, preset, defaultScope, isSuperAdmin, propTenants, session.profile.tenant_id]);

  // Muat daftar tenant / kolektor bila Admin atau Super Admin membuka modal tanpa prop lengkap
  React.useEffect(() => {
    if (!open || isCollector) return;
    const needTenants = isSuperAdmin && (!propTenants || propTenants.length === 0);
    const needCollectors = !propCollectors || propCollectors.length === 0;
    if (!needTenants && !needCollectors) return;

    let cancelled = false;
    setLoadingTargets(true);
    const supabase = createClient();

    Promise.all([
      needTenants
        ? supabase.from('tenants').select('id, name').order('name', { ascending: true })
        : Promise.resolve({ data: null }),
      needCollectors
        ? supabase
            .from('collectors')
            .select('id, tenant_id, full_name, collector_code')
            .eq('is_active', true)
            .order('full_name', { ascending: true })
        : Promise.resolve({ data: null }),
    ])
      .then(([tRes, cRes]) => {
        if (cancelled) return;
        if (Array.isArray(tRes.data)) {
          const list = tRes.data as ComposeTenantOption[];
          setTenants(list);
          setTargetTenantId((prev) => prev || list[0]?.id || '');
        }
        if (Array.isArray(cRes.data)) {
          setCollectors(cRes.data as ComposeCollectorOption[]);
        }
      })
      .catch(() => {
        // Biarkan dropdown fallback ke state yang ada
      })
      .finally(() => {
        if (!cancelled) setLoadingTargets(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, isCollector, isSuperAdmin, propTenants, propCollectors]);

  const effectiveTenantId = isSuperAdmin ? targetTenantId : (session.profile.tenant_id ?? '');

  const filteredCollectors = React.useMemo(() => {
    if (!effectiveTenantId) return collectors;
    return collectors.filter((c) => c.tenant_id === effectiveTenantId);
  }, [collectors, effectiveTenantId]);

  // Auto-pilih kolektor pertama bila scope='collector' dan pilihan sekarang belum cocok tenant
  React.useEffect(() => {
    if (!open || targetScope !== 'collector') return;
    if (
      filteredCollectors.length > 0 &&
      !filteredCollectors.some((c) => c.id === targetCollectorId)
    ) {
      setTargetCollectorId(filteredCollectors[0].id);
    }
  }, [open, targetScope, filteredCollectors, targetCollectorId]);

  const needsTenantSelect =
    isSuperAdmin &&
    (targetScope === 'tenant_all' ||
      targetScope === 'tenant_admins' ||
      targetScope === 'tenant_collectors' ||
      targetScope === 'collector');

  const needsCollectorSelect = !isCollector && targetScope === 'collector';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) {
      toast.error('Subjek wajib diisi', 'Tuliskan ringkasan topik pesan terlebih dahulu.');
      return;
    }
    if (!body.trim()) {
      toast.error('Isi pesan wajib diisi', 'Tuliskan isi pesan yang akan dikirim.');
      return;
    }
    if (needsTenantSelect && !targetTenantId) {
      toast.error('Tenant tujuan belum dipilih');
      return;
    }
    if (needsCollectorSelect && !targetCollectorId) {
      toast.error('Kolektor tujuan belum dipilih', 'Pastikan tenant memiliki kolektor aktif.');
      return;
    }

    setSending(true);
    try {
      const supabase = createClient();
      const created = await sendAppMessage(supabase, {
        targetScope,
        targetTenantId: needsTenantSelect ? targetTenantId : session.profile.tenant_id,
        targetCollectorId: needsCollectorSelect ? targetCollectorId : null,
        subject,
        body,
        priority,
        sourceModule: preset?.sourceModule ?? 'notification_panel',
        parentId: preset?.parentId ?? null,
        relatedUrl: preset?.relatedUrl ?? null,
      });

      toast.success(
        'Pesan terkirim secara realtime',
        `Terkirim ke ${created.target_label}.`
      );
      onSent?.(created);
      onClose();
    } catch (err) {
      toast.error(
        'Gagal mengirim pesan',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat mengirim pesan.'
      );
    } finally {
      setSending(false);
    }
  };

  const isReply = Boolean(preset?.parentId || preset?.replyToSenderName);
  const titleText = isReply
    ? 'Balas Pesan Realtime'
    : isSuperAdmin && (targetScope === 'all_tenants' || targetScope === 'all_tenant_admins')
      ? 'Broadcast Pesan ke Semua Tenant'
      : isCollector
        ? 'Kirim Pesan ke Admin Tenant'
        : 'Kirim Pesan Realtime';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={titleText}
      subtitle="Penerima akan menerima notifikasi & popup toast secara realtime."
      headerTone="primary"
      maxWidth="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Identitas Pengirim */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200/80 bg-blue-50/70 px-3.5 py-2.5 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
              {isReply ? <Reply className="h-3.5 w-3.5" /> : <Megaphone className="h-3.5 w-3.5" />}
            </span>
            <span className="text-slate-600">
              Pengirim:{' '}
              <strong className="text-slate-900">{session.profile.full_name}</strong>
            </span>
          </div>
          <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-blue-700 ring-1 ring-blue-200">
            {USER_ROLE_LABELS[role]}
            {session.tenantName ? ` • ${session.tenantName}` : ''}
          </span>
        </div>

        {/* Konteks Balasan */}
        {preset?.replyToSenderName && (
          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/60 px-3.5 py-2 text-xs text-indigo-900">
            <span className="font-semibold">Membalas {preset.replyToSenderName}</span>
            {preset.replyToSubject && (
              <span className="text-indigo-700"> — &ldquo;{preset.replyToSubject}&rdquo;</span>
            )}
          </div>
        )}

        {/* Pilihan Tujuan berdasarkan Role */}
        {isCollector ? (
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3.5 py-2.5 text-xs text-emerald-900 flex items-center gap-2">
            <Building2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <div>
              <p className="font-semibold">
                Tujuan: Admin / Pengelola {session.tenantName ?? 'Tenant'}
              </p>
              <p className="text-[11px] text-emerald-700">
                Pesan Anda langsung masuk ke Panel Notifikasi Admin Tenant secara realtime.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <Select
              label="Tujuan Pesan"
              tone="tinted"
              value={targetScope}
              disabled={Boolean(preset?.lockTarget)}
              onChange={(e) => {
                const next = e.target.value as MessageTargetScope;
                setTargetScope(next);
                if (next !== 'collector') setTargetCollectorId('');
              }}
              required
              options={
                isSuperAdmin
                  ? [
                      {
                        value: 'all_tenants',
                        label: 'Semua Tenant — Admin & Seluruh Kolektor (Broadcast Platform)',
                      },
                      {
                        value: 'all_tenant_admins',
                        label: 'Semua Admin Tenant — Khusus Owner & Admin',
                      },
                      {
                        value: 'tenant_all',
                        label: 'Tenant Tertentu — Admin & Kolektor',
                      },
                      {
                        value: 'tenant_admins',
                        label: 'Tenant Tertentu — Khusus Admin / Owner',
                      },
                      {
                        value: 'tenant_collectors',
                        label: 'Semua Kolektor di Tenant Tertentu',
                      },
                      {
                        value: 'collector',
                        label: 'Kolektor Tertentu (Pesan Langsung)',
                      },
                    ]
                  : [
                      {
                        value: 'tenant_collectors',
                        label: 'Semua Kolektor di Tenant Ini (Broadcast Kolektor)',
                      },
                      {
                        value: 'collector',
                        label: 'Kolektor Tertentu (Pesan Langsung)',
                      },
                      {
                        value: 'super_admin',
                        label: 'Super Admin (Pusat Platform)',
                      },
                      {
                        value: 'tenant_admins',
                        label: 'Tim Admin Tenant Ini (Internal)',
                      },
                    ]
              }
            />

            {needsTenantSelect && (
              <Select
                label="Pilih Tenant Tujuan"
                tone="tinted"
                value={targetTenantId}
                disabled={Boolean(preset?.lockTarget) || loadingTargets}
                placeholder="-- Pilih Tenant --"
                onChange={(e) => {
                  setTargetTenantId(e.target.value);
                  setTargetCollectorId('');
                }}
                options={tenants.map((t) => ({ value: t.id, label: t.name }))}
                required
              />
            )}

            {needsCollectorSelect && (
              <Select
                label="Pilih Kolektor Tujuan"
                tone="tinted"
                value={targetCollectorId}
                disabled={Boolean(preset?.lockTarget) || loadingTargets}
                placeholder={
                  filteredCollectors.length === 0
                    ? loadingTargets
                      ? 'Memuat daftar kolektor...'
                      : 'Belum ada kolektor aktif'
                    : undefined
                }
                onChange={(e) => setTargetCollectorId(e.target.value)}
                options={filteredCollectors.map((c) => ({
                  value: c.id,
                  label: `${c.full_name} (${c.collector_code})`,
                }))}
                required
              />
            )}
          </div>
        )}

        {/* Prioritas */}
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-slate-700">
            Tingkat Prioritas
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { value: 'normal', label: 'Normal', activeCls: 'border-blue-500 bg-blue-50 text-blue-800 ring-2 ring-blue-500/20' },
                { value: 'important', label: 'Penting', activeCls: 'border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-500/20' },
                { value: 'urgent', label: 'Mendesak', activeCls: 'border-rose-500 bg-rose-50 text-rose-900 ring-2 ring-rose-500/20' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setPriority(opt.value)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  priority === opt.value
                    ? opt.activeCls
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Subjek & Isi Pesan */}
        <Input
          label="Subjek Pesan"
          tone="tinted"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Contoh: Jadwal Penyetoran Akhir Pekan / Konfirmasi Kuitansi"
          maxLength={160}
          required
        />

        <Textarea
          label="Isi Pesan"
          tone="tinted"
          rows={4}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Tulis instruksi, pengumuman, atau balasan secara jelas..."
          maxLength={4000}
          required
        />

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
            <Users className="h-3.5 w-3.5 text-blue-500" />
            Notifikasi instan via Supabase Realtime
          </span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={sending}>
              Batal
            </Button>
            <Button type="submit" size="sm" disabled={sending}>
              <Send className="h-3.5 w-3.5" />
              {sending ? 'Mengirim...' : 'Kirim Pesan'}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
