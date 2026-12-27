'use client';

import * as React from 'react';
import { CalendarClock, History, Lock, ShieldCheck } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fetchRescheduleLogsBySubscription } from '@/lib/queries';
import { rescheduleInstallmentsRpc } from '@/lib/rpc';
import { tanggalJamWIB, tanggalWIB, todayWibIso } from '@/lib/format';
import type {
  InstallmentRescheduleLog,
  RescheduleMode,
  VInstallmentAging,
} from '@/lib/types';
import { Button, Input, Modal, Select, Textarea, useToast } from '@/components/ui';

export interface RescheduleInstallmentsModalProps {
  open: boolean;
  onClose: () => void;
  subscriptionId: string;
  contractNumber: string;
  consumerName: string;
  installments: VInstallmentAging[];
  /** Jika diisi, modal langsung terbuka di mode 'single' pada baris cicilan tersebut */
  initialInstallmentId?: string | null;
  onSuccess: () => Promise<void> | void;
}

const MODE_LABELS: Record<RescheduleMode, string> = {
  single: '1 Bulan',
  set_day_of_month: 'Tgl Rutin',
  shift_from_date: 'Geser Berurutan',
};

/**
 * Pop-up Form Atur & Ubah Jadwal Cicilan (Audit-Safe)
 * - Header gradien biru & input berwarna seragam (headerTone="primary", tone="tinted")
 * - Cicilan berstatus Lunas ('paid') terkunci permanen oleh database RPC
 * - Setiap perubahan wajib menyertakan alasan & dicatat permanen ke installment_reschedule_logs
 */
export function RescheduleInstallmentsModal({
  open,
  onClose,
  subscriptionId,
  contractNumber,
  consumerName,
  installments,
  initialInstallmentId = null,
  onSuccess,
}: RescheduleInstallmentsModalProps) {
  const toast = useToast();

  const editableInstallments = React.useMemo(
    () =>
      installments.filter(
        (i) => i.installment_id && i.installment_status !== 'paid' && !i.is_down_payment
      ),
    [installments]
  );

  const paidCount = React.useMemo(
    () => installments.filter((i) => i.installment_status === 'paid' && !i.is_down_payment).length,
    [installments]
  );

  const [mode, setMode] = React.useState<RescheduleMode>('set_day_of_month');
  const [selectedInstId, setSelectedInstId] = React.useState('');
  const [newDueDate, setNewDueDate] = React.useState(todayWibIso());
  const [dayOfMonth, setDayOfMonth] = React.useState('10');
  const [fromInstNo, setFromInstNo] = React.useState('1');
  const [reason, setReason] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  const [logs, setLogs] = React.useState<InstallmentRescheduleLog[]>([]);
  const [showLogs, setShowLogs] = React.useState(false);
  const [logsLoading, setLogsLoading] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;

    const firstEditable = editableInstallments[0] ?? null;
    const picked = initialInstallmentId
      ? editableInstallments.find((i) => i.installment_id === initialInstallmentId) ?? firstEditable
      : firstEditable;

    setMode(initialInstallmentId ? 'single' : 'set_day_of_month');
    setSelectedInstId(picked?.installment_id ?? '');
    setNewDueDate(picked?.due_date ?? todayWibIso());
    setFromInstNo(String(firstEditable?.installment_no ?? 1));
    const currentDay = picked?.due_date ? Number(picked.due_date.slice(8, 10)) || 10 : 10;
    setDayOfMonth(String(currentDay));
    setReason('');
    setShowLogs(false);

    if (subscriptionId) {
      setLogsLoading(true);
      const supabase = createClient();
      fetchRescheduleLogsBySubscription(supabase, subscriptionId)
        .then((res) => setLogs(res))
        .catch(() => setLogs([]))
        .finally(() => setLogsLoading(false));
    }
  }, [open, initialInstallmentId, subscriptionId, editableInstallments]);

  const affectedBulkCount = React.useMemo(() => {
    const startNo = Number.parseInt(fromInstNo || '1', 10) || 1;
    return editableInstallments.filter((i) => (i.installment_no ?? 0) >= startNo).length;
  }, [editableInstallments, fromInstNo]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subscriptionId) return;
    if (reason.trim().length < 3) {
      toast.error('Alasan wajib diisi', 'Masukkan alasan perubahan jadwal minimal 3 karakter untuk audit.');
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const fromNoNum = Math.max(1, Number.parseInt(fromInstNo || '1', 10) || 1);
      const dayNum = Number.parseInt(dayOfMonth || '10', 10);

      const res = await rescheduleInstallmentsRpc(supabase, {
        p_subscription_id: subscriptionId,
        p_mode: mode,
        p_reason: reason.trim(),
        p_installment_id: mode === 'single' ? selectedInstId : undefined,
        p_new_due_date: mode === 'single' || mode === 'shift_from_date' ? newDueDate : undefined,
        p_day_of_month: mode === 'set_day_of_month' ? dayNum : undefined,
        p_from_installment_no: mode !== 'single' ? fromNoNum : undefined,
      });

      toast.success(
        `Jadwal cicilan diperbarui (${res.updated_count} bulan)`,
        res.skipped_paid_count > 0
          ? `${res.skipped_paid_count} bulan yang sudah Lunas tetap terkunci aman untuk audit.`
          : 'Tercatat permanen di audit log perubahan jadwal.'
      );
      await onSuccess();
      onClose();
    } catch (err) {
      toast.error(
        'Gagal mengubah jadwal cicilan',
        err instanceof Error ? err.message : 'Terjadi kesalahan.'
      );
    } finally {
      setSaving(false);
    }
  };

  const canSubmit =
    editableInstallments.length > 0 &&
    reason.trim().length >= 3 &&
    (mode === 'single'
      ? Boolean(selectedInstId && newDueDate)
      : mode === 'set_day_of_month'
        ? Number(dayOfMonth) >= 1 && Number(dayOfMonth) <= 31 && affectedBulkCount > 0
        : Boolean(newDueDate) && affectedBulkCount > 0);

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      headerTone="primary"
      title="Atur / Ubah Jadwal Cicilan"
      subtitle={`${consumerName} • ${contractNumber}`}
      maxWidth="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button
            type="submit"
            form="form-reschedule-installments"
            loading={saving}
            disabled={!canSubmit}
          >
            <CalendarClock className="h-4 w-4" />
            Simpan Jadwal Baru
          </Button>
        </>
      }
    >
      {editableInstallments.length === 0 ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
          Seluruh cicilan pada kontrak ini sudah berstatus <strong>Lunas</strong> sehingga jadwal
          terkunci permanen untuk keperluan audit.
        </div>
      ) : (
        <form id="form-reschedule-installments" onSubmit={handleSubmit} className="space-y-4">
          {/* Info Pengaman Audit */}
          <div className="flex items-start gap-2.5 rounded-xl border border-blue-200/80 bg-blue-50/70 p-3 text-xs text-blue-950">
            <ShieldCheck className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-semibold">
                Mode Aman Audit: {editableInstallments.length} bulan belum lunas dapat diatur ulang
                {paidCount > 0 ? ` • ${paidCount} bulan Lunas terkunci` : ''}.
              </p>
              <p className="text-[11px] text-blue-800/80">
                Nominal pokok, pembayaran terverifikasi, dan cicilan yang sudah Lunas tidak berubah.
                Hari terlambat &amp; denda berjalan otomatis menyesuaikan tanggal baru.
              </p>
            </div>
          </div>

          {/* Pilihan 3 Mode */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-800">
              Pilih Metode Penjadwalan Ulang
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    id: 'set_day_of_month',
                    title: 'Seragamkan Tgl Rutin',
                    desc: 'Ubah hari jatuh tempo (mis. tiap tgl 5 / 10)',
                  },
                  {
                    id: 'single',
                    title: 'Ubah 1 Bulan Saja',
                    desc: 'Geser jatuh tempo 1 cicilan tertentu',
                  },
                  {
                    id: 'shift_from_date',
                    title: 'Geser Berurutan',
                    desc: 'Atur tgl awal baru lalu +1 bln otomatis',
                  },
                ] as { id: RescheduleMode; title: string; desc: string }[]
              ).map((m) => {
                const active = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={`rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                      active
                        ? 'border-blue-500 bg-blue-50/80 ring-2 ring-blue-500/20'
                        : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50'
                    }`}
                  >
                    <p className={`text-xs font-bold ${active ? 'text-blue-900' : 'text-slate-800'}`}>
                      {m.title}
                    </p>
                    <p className="text-[10.5px] text-slate-500 mt-0.5 leading-snug">{m.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Form Input sesuai Mode */}
          {mode === 'single' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Pilih Bulan Cicilan (Belum Lunas)"
                tone="tinted"
                required
                value={selectedInstId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedInstId(id);
                  const found = editableInstallments.find((i) => i.installment_id === id);
                  if (found?.due_date) setNewDueDate(found.due_date);
                }}
                options={editableInstallments.map((i) => ({
                  value: i.installment_id!,
                  label: `Bulan ke-${String(i.installment_no).padStart(2, '0')} (Saat ini: ${tanggalWIB(i.due_date)})`,
                }))}
              />
              <Input
                label="Tanggal Jatuh Tempo Baru"
                tone="tinted"
                type="date"
                required
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
              />
            </div>
          )}

          {mode === 'set_day_of_month' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Tanggal Jatuh Tempo Rutin (1–31)"
                tone="tinted"
                type="number"
                min={1}
                max={31}
                required
                value={dayOfMonth}
                onChange={(e) => setDayOfMonth(e.target.value)}
                hint="Bulan pendek (mis. Feb) otomatis disesuaikan ke akhir bulan."
              />
              <Select
                label="Berlaku Mulai Cicilan"
                tone="tinted"
                value={fromInstNo}
                onChange={(e) => setFromInstNo(e.target.value)}
                options={editableInstallments.map((i) => ({
                  value: String(i.installment_no),
                  label: `Mulai Bulan ke-${String(i.installment_no).padStart(2, '0')} (${tanggalWIB(i.due_date)})`,
                }))}
                hint={`${affectedBulkCount} cicilan belum lunas akan diseragamkan ke tiap tanggal ${dayOfMonth || '-'}.`}
              />
            </div>
          )}

          {mode === 'shift_from_date' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Mulai Geser dari Cicilan"
                tone="tinted"
                value={fromInstNo}
                onChange={(e) => {
                  const no = e.target.value;
                  setFromInstNo(no);
                  const found = editableInstallments.find((i) => String(i.installment_no) === no);
                  if (found?.due_date) setNewDueDate(found.due_date);
                }}
                options={editableInstallments.map((i) => ({
                  value: String(i.installment_no),
                  label: `Bulan ke-${String(i.installment_no).padStart(2, '0')} (Saat ini: ${tanggalWIB(i.due_date)})`,
                }))}
              />
              <Input
                label="Tanggal Jatuh Tempo Awal Baru"
                tone="tinted"
                type="date"
                required
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                hint={`${affectedBulkCount} cicilan belum lunas otomatis disusun +1 bulan berurutan.`}
              />
            </div>
          )}

          <Textarea
            label="Alasan Perubahan Jadwal (Wajib untuk Audit)"
            tone="tinted"
            required
            rows={2}
            placeholder="Contoh: Permintaan konsumen disesuaikan dengan tanggal gajian tiap tanggal 10"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />

          {/* Riwayat Audit Log Perubahan Jadwal */}
          <div className="border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setShowLogs((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-700 cursor-pointer"
            >
              <History className="h-3.5 w-3.5" />
              <span>
                Riwayat Audit Ubah Jadwal Kontrak Ini ({logsLoading ? '...' : logs.length})
              </span>
            </button>

            {showLogs && (
              <div className="mt-2 max-h-40 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 divide-y divide-slate-200/70">
                {logs.length === 0 ? (
                  <p className="p-3 text-center text-[11px] text-slate-500">
                    Belum ada riwayat perubahan jadwal pada kontrak ini.
                  </p>
                ) : (
                  logs.map((l) => (
                    <div key={l.id} className="px-3 py-2 text-[11px] space-y-0.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">
                          Bln #{String(l.installment_no).padStart(2, '0')}:{' '}
                          <span className="line-through text-slate-400">
                            {tanggalWIB(l.old_due_date)}
                          </span>{' '}
                          → <strong className="text-blue-700">{tanggalWIB(l.new_due_date)}</strong>
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {MODE_LABELS[l.mode as RescheduleMode] ?? l.mode} •{' '}
                          {tanggalJamWIB(l.created_at)}
                        </span>
                      </div>
                      <p className="text-slate-600">Alasan: {l.reason}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {paidCount > 0 && (
            <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <Lock className="h-3 w-3 text-slate-400 shrink-0" />
              <span>
                {paidCount} cicilan Lunas otomatis dilewati &amp; tidak akan terpengaruh.
              </span>
            </p>
          )}
        </form>
      )}
    </Modal>
  );
}
