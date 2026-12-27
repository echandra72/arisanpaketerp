'use client';

import * as React from 'react';
import { Award, Banknote, Check, CheckCircle2, Clock, Eye, Send, Wallet, XCircle } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchCollectorRewardSummaries,
  fetchRewardEntries,
  fetchRewardPayouts,
} from '@/lib/queries';
import { processRewardPayoutRpc } from '@/lib/rpc';
import { getSignedProofUrl, uploadProofFile } from '@/lib/storage';
import { rupiah, tanggalJamWIB } from '@/lib/format';
import { REWARD_ENTRY_TYPE_LABELS } from '@/lib/constants';
import type {
  CollectorRewardEntry,
  RewardPayout,
  VCollectorRewardSummary,
} from '@/lib/types';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  ErrorBanner,
  Modal,
  Table,
  Tabs,
  Tbody,
  Td,
  Textarea,
  Th,
  Thead,
  Tr,
  useToast,
} from '@/components/ui';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PayoutStatusBadge } from '@/components/AgingBadge';
import { ProofUploader } from '@/components/ProofUploader';
import { RupiahCell } from '@/components/RupiahCell';
import { TenantBadge, useAdminTenant } from '@/components/AdminShell';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { useSupabaseRealtime } from '@/lib/useRealtime';

/**
 * Reward & Pencairan Admin (/admin/reward)
 * Sumber data: v_collector_reward_summary, reward_payouts, collector_reward_entries
 * Tulis: HANYA via RPC rpc_process_reward_payout ('approve' | 'pay' | 'reject')
 */
export default function AdminRewardPage() {
  const toast = useToast();
  const { isSuperAdmin, selectedTenantId, openComposeMessage } = useAdminTenant();
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [summaries, setSummaries] = React.useState<VCollectorRewardSummary[]>([]);
  const [payouts, setPayouts] = React.useState<RewardPayout[]>([]);
  const [entries, setEntries] = React.useState<CollectorRewardEntry[]>([]);
  const [tab, setTab] = React.useState('payouts');

  // Action states
  const [approveTarget, setApproveTarget] = React.useState<RewardPayout | null>(null);
  const [payTarget, setPayTarget] = React.useState<RewardPayout | null>(null);
  const [payProofFile, setPayProofFile] = React.useState<File | null>(null);
  const [rejectTarget, setRejectTarget] = React.useState<RewardPayout | null>(null);
  const [rejectReason, setRejectReason] = React.useState('');
  const [processing, setProcessing] = React.useState(false);

  // Proof viewer
  const [proofUrl, setProofUrl] = React.useState<string | null>(null);
  const [proofTitle, setProofTitle] = React.useState('');
  const [showGuide, setShowGuide] = React.useState(false);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [sumList, poList, entList] = await Promise.all([
        fetchCollectorRewardSummaries(supabase),
        fetchRewardPayouts(supabase),
        fetchRewardEntries(supabase),
      ]);
      setSummaries(sumList);
      setPayouts(poList);
      setEntries(entList);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat data reward & pencairan.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  useSupabaseRealtime(
    ['reward_payouts', 'collector_reward_entries', 'payments', 'collectors'],
    () => {
      void load(true);
    }
  );

  const colNameMap = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const s of summaries) {
      if (s.collector_id && s.collector_name) m.set(s.collector_id, s.collector_name);
    }
    return m;
  }, [summaries]);

  const handleApprove = async () => {
    if (!approveTarget) return;
    setProcessing(true);
    try {
      const supabase = createClient();
      await processRewardPayoutRpc(supabase, {
        p_payout_id: approveTarget.id,
        p_action: 'approve',
      });
      toast.success('Pengajuan pencairan disetujui', `${approveTarget.payout_number} siap dibayarkan.`);
      setApproveTarget(null);
      await load();
    } catch (err) {
      toast.error('Gagal menyetujui pencairan', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setProcessing(false);
    }
  };

  const handlePay = async () => {
    if (!payTarget) return;
    setProcessing(true);
    try {
      const supabase = createClient();
      let proofPath: string | undefined;
      if (payProofFile) {
        proofPath = await uploadProofFile(
          supabase,
          payTarget.tenant_id,
          payTarget.collector_id,
          payProofFile,
          'payout'
        );
      }
      await processRewardPayoutRpc(supabase, {
        p_payout_id: payTarget.id,
        p_action: 'pay',
        p_proof_path: proofPath,
      });
      toast.success(
        `Pencairan ${payTarget.payout_number} selesai dibayarkan`,
        `Baris debit -${rupiah(payTarget.amount)} otomatis tercatat di ledger reward.`
      );
      setPayTarget(null);
      setPayProofFile(null);
      await load();
    } catch (err) {
      toast.error('Gagal memproses pembayaran reward', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setProcessing(false);
    }
  };

  const handleReject = async () => {
    if (!rejectTarget) return;
    setProcessing(true);
    try {
      const supabase = createClient();
      await processRewardPayoutRpc(supabase, {
        p_payout_id: rejectTarget.id,
        p_action: 'reject',
        p_reason: rejectReason.trim(),
      });
      toast.info('Pengajuan pencairan ditolak', 'Saldo reservasi dikembalikan ke saldo tersedia kolektor.');
      setRejectTarget(null);
      setRejectReason('');
      await load();
    } catch (err) {
      toast.error('Gagal menolak pencairan', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setProcessing(false);
    }
  };

  const viewProof = async (po: RewardPayout) => {
    if (!po.proof_path) return;
    try {
      const supabase = createClient();
      const signed = await getSignedProofUrl(supabase, po.proof_path, 60);
      setProofTitle(`Bukti Transfer ${po.payout_number}`);
      setProofUrl(signed);
    } catch (err) {
      toast.error('Gagal membuka bukti', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    }
  };

  const payoutColumns: ColumnDef<RewardPayout>[] = [
    {
      key: 'number',
      header: 'No. Pencairan & Waktu',
      sortable: true,
      sortValue: (p) => p.requested_at,
      render: (p) => (
        <div>
          <p className="font-mono text-xs font-bold text-slate-900">{p.payout_number}</p>
          <p className="text-[11px] text-slate-500">{tanggalJamWIB(p.requested_at)}</p>
        </div>
      ),
    },
    {
      key: 'collector',
      header: 'Kolektor & Rekening',
      render: (p) => (
        <div className="text-xs">
          <p className="font-semibold text-slate-900">
            {colNameMap.get(p.collector_id) ?? p.collector_id.slice(0, 8)}
          </p>
          {p.bank_name_snapshot && (
            <p className="text-slate-500">
              {p.bank_name_snapshot} {p.bank_account_no_snapshot} ({p.bank_account_name_snapshot})
            </p>
          )}
          {p.notes && <p className="text-[11px] text-slate-500">Cat: {p.notes}</p>}
          {p.rejection_reason && <p className="text-[11px] text-rose-600">Ditolak: {p.rejection_reason}</p>}
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Nominal',
      align: 'right',
      sortable: true,
      sortValue: (p) => p.amount,
      render: (p) => <RupiahCell amount={p.amount} className="font-bold" />,
    },
    {
      key: 'status',
      header: 'Status',
      render: (p) => <PayoutStatusBadge status={p.status} />,
    },
    {
      key: 'actions',
      header: 'Aksi',
      align: 'right',
      render: (p) => (
        <div className="flex items-center justify-end gap-1.5">
          {p.proof_path && (
            <Button size="sm" variant="ghost" onClick={() => viewProof(p)}>
              <Eye className="h-3.5 w-3.5" />
              Bukti
            </Button>
          )}
          {p.status === 'requested' && (
            <Button size="sm" variant="outline" onClick={() => setApproveTarget(p)}>
              <Check className="h-3.5 w-3.5" />
              Setujui
            </Button>
          )}
          {(p.status === 'requested' || p.status === 'approved') && (
            <>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setPayTarget(p);
                  setPayProofFile(null);
                }}
              >
                <Banknote className="h-3.5 w-3.5" />
                Bayar
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setRejectTarget(p);
                  setRejectReason('');
                }}
              >
                <XCircle className="h-3.5 w-3.5" />
                Tolak
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  const scopedSummaries = React.useMemo(
    () => (selectedTenantId ? summaries.filter((s) => s.tenant_id === selectedTenantId) : summaries),
    [summaries, selectedTenantId]
  );
  const scopedPayouts = React.useMemo(
    () => (selectedTenantId ? payouts.filter((p) => p.tenant_id === selectedTenantId) : payouts),
    [payouts, selectedTenantId]
  );
  const scopedEntries = React.useMemo(
    () => (selectedTenantId ? entries.filter((e) => e.tenant_id === selectedTenantId) : entries),
    [entries, selectedTenantId]
  );

  const totalCredited = scopedSummaries.reduce((s, r) => s + (r.total_credited_reward ?? 0), 0);
  const totalPaidOut = scopedSummaries.reduce((s, r) => s + (r.paid_out_reward_amount ?? 0), 0);
  const totalReserved = scopedSummaries.reduce((s, r) => s + (r.payout_reserved_amount ?? 0), 0);
  const totalWithdrawable = scopedSummaries.reduce((s, r) => s + (r.withdrawable_balance ?? 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Reward &amp; Pencairan Kolektor
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Pantau saldo ledger immutable setiap kolektor dan proses persetujuan serta pembayaran pencairan
            komisi
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <UsageGuideToggleButton
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
          />
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}

      <UsageGuideBanner
        open={showGuide}
        onToggle={() => setShowGuide((v) => !v)}
        title="Petunjuk Pemakaian — Reward & Pencairan Kolektor"
        summary="Kelola saldo komisi kolektor berbasis buku besar permanen (immutable ledger) serta alur persetujuan hingga transfer pencairan"
        steps={[
          <>
            <strong>4 Kartu Ringkasan Reward:</strong> Menampilkan <em>Total Reward Terakumulasi</em> (seluruh kredit
            dari setoran terverifikasi), <em>Sudah Dicairkan</em>, <em>Sedang Diajukan (Reserved)</em> yang sedang
            menunggu proses transfer, dan <em>Saldo Tersedia</em> yang masih bisa ditarik kolektor.
          </>,
          <>
            <strong>Ringkasan Saldo per Kolektor:</strong> Lihat detail saldo masing-masing kolektor termasuk potongan
            reversal (jika ada pembatalan kontrak) dan saldo siap cair. Klik tombol <strong>Pesan</strong> di baris
            kolektor untuk mengirim pemberitahuan langsung secara real-time ke aplikasi mobile kolektor.
          </>,
          <>
            <strong>Alur Proses Pencairan (Tab Pengajuan &amp; Riwayat):</strong> Saat kolektor mengajukan penarikan
            dari aplikasi mobile, status awalnya <em>Menunggu</em> (saldo otomatis di-<em>reserve</em>). Klik{' '}
            <strong>Setujui</strong> untuk menyetujui antrian, lalu klik <strong>Bayar</strong> sambil mengunggah bukti
            transfer bank untuk menyelesaikan pencairan (otomatis mencatat debit di ledger).
          </>,
          <>
            <strong>Menolak Pengajuan &amp; Melihat Bukti:</strong> Jika data rekening salah atau belum memenuhi syarat,
            klik <strong>Tolak</strong> dan isi alasan penolakan — saldo yang di-<em>reserve</em> akan langsung kembali
            ke saldo tersedia kolektor. Klik <strong>Bukti</strong> untuk meninjau bukti transfer yang sudah diunggah.
          </>,
          <>
            <strong>Tab Buku Besar (Ledger) Mutasi:</strong> Menampilkan seluruh riwayat kredit komisi, debit pencairan,
            dan reversal pembatalan secara transparan dan tidak dapat diubah/dihapus demi keamanan audit keuangan.
          </>,
        ]}
        noteLabel="Catatan Penting"
        note={
          <>
            Komisi reward dikreditkan <strong>otomatis</strong> saat Admin memverifikasi setoran konsumen di menu{' '}
            <strong>Verifikasi (Setoran)</strong> menggunakan tarif default tenant (7%) atau tarif khusus kolektor bila
            diatur. Bukti transfer disimpan secara privat dan diakses melalui tautan aman sementara (Signed URL).
          </>
        }
      />

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-violet-200/80 bg-violet-50/50 p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-violet-800">Total Reward Terakumulasi</p>
            <Award className="h-4 w-4 text-violet-600" />
          </div>
          <p className="mt-2 text-2xl font-bold font-mono text-slate-900">{rupiah(totalCredited)}</p>
          <p className="mt-1.5 text-xs text-violet-800/80">
            Dari {scopedSummaries.length} kolektor terdaftar
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/50 p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-emerald-800">Sudah Dicairkan</p>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold font-mono text-slate-900">{rupiah(totalPaidOut)}</p>
          <p className="mt-1.5 text-xs text-emerald-800/80">
            {scopedPayouts.filter((p) => p.status === 'paid').length} pencairan selesai
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200/80 bg-amber-50/50 p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-amber-800">Sedang Diajukan (Reserved)</p>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold font-mono text-slate-900">{rupiah(totalReserved)}</p>
          <p className="mt-1.5 text-xs text-amber-900/80">
            {scopedPayouts.filter((p) => p.status === 'requested' || p.status === 'approved').length}{' '}
            antrian aktif
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between">
            <p className="text-xs font-semibold text-slate-500">Saldo Siap Tarik</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold font-mono text-slate-900">
            {rupiah(totalWithdrawable)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Tersedia untuk pencairan kolektor</p>
        </div>
      </div>

      {/* Ringkasan Saldo per Kolektor */}
      <Card>
        <CardHeader title="Saldo Reward per Kolektor" subtitle="Sumber: v_collector_reward_summary" />
        <CardBody className="p-0">
          <Table>
            <Thead>
              <Tr>
                <Th>Kolektor</Th>
                <Th align="right">Pending / Proses</Th>
                <Th align="right">Kredit / Reversal</Th>
                <Th align="right">Dicairkan</Th>
                <Th align="right">Tersedia</Th>
                <Th align="right">Aksi</Th>
              </Tr>
            </Thead>
            <Tbody>
              {scopedSummaries.map((s) => (
                <Tr key={s.collector_id ?? s.collector_code}>
                  <Td>
                    <p className="font-semibold text-slate-900">{s.collector_name}</p>
                    <p className="text-[11px] text-slate-500">
                      {s.collector_code} • {s.collector_phone}
                    </p>
                    {isSuperAdmin && (
                      <div className="mt-1">
                        <TenantBadge tenantId={s.tenant_id} />
                      </div>
                    )}
                  </Td>
                  <Td align="right" className="font-mono tabular-nums">
                    <p className="text-amber-700">Est: {rupiah(s.pending_reward_amount)}</p>
                    <p className="text-[11px] text-sky-700">Proses: {rupiah(s.payout_reserved_amount)}</p>
                  </Td>
                  <Td align="right" className="font-mono tabular-nums">
                    <p className="font-semibold text-slate-800">{rupiah(s.total_credited_reward)}</p>
                    {(s.total_reversed_reward ?? 0) > 0 && (
                      <p className="text-[10.5px] text-rose-600">
                        Rev: -{rupiah(s.total_reversed_reward)}
                      </p>
                    )}
                  </Td>
                  <Td align="right">
                    <RupiahCell amount={s.paid_out_reward_amount} />
                  </Td>
                  <Td align="right">
                    <RupiahCell amount={s.available_balance} highlightNegative highlightPositive />
                  </Td>
                  <Td align="right">
                    {s.collector_id && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          openComposeMessage({
                            targetScope: 'collector',
                            targetTenantId: s.tenant_id,
                            targetCollectorId: s.collector_id,
                            subject: `Informasi Reward • ${s.collector_name ?? 'Kolektor'}`,
                            sourceModule: 'reward',
                            relatedUrl: '/kolektor/reward',
                            lockTarget: true,
                          })
                        }
                      >
                        <Send className="h-3.5 w-3.5 text-blue-600" />
                        Pesan
                      </Button>
                    )}
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </CardBody>
      </Card>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'payouts', label: 'Antrian & Riwayat Pencairan', count: scopedPayouts.length },
          { value: 'ledger', label: 'Ledger Mutasi Reward (Immutable)', count: scopedEntries.length },
        ]}
      />

      {tab === 'payouts' ? (
        <Card>
          <CardBody className="p-0">
            <DataTable
              data={scopedPayouts}
              columns={payoutColumns}
              rowKey={(p) => p.id}
              loading={loading}
              emptyTitle="Belum ada pengajuan pencairan reward"
            />
          </CardBody>
        </Card>
      ) : (
        <Card>
          <CardBody className="p-0">
            <Table>
              <Thead>
                <Tr>
                  <Th>Waktu (WIB)</Th>
                  <Th>Kolektor</Th>
                  <Th>Jenis</Th>
                  <Th>Keterangan</Th>
                  <Th align="right">Mutasi</Th>
                </Tr>
              </Thead>
              <Tbody>
                {scopedEntries.length === 0 ? (
                  <Tr>
                    <Td colSpan={5} align="center" className="py-8 text-xs text-slate-500">
                      Belum ada mutasi ledger reward.
                    </Td>
                  </Tr>
                ) : (
                  scopedEntries.map((e) => (
                    <Tr key={e.id}>
                      <Td className="text-xs whitespace-nowrap">{tanggalJamWIB(e.created_at)}</Td>
                      <Td className="text-xs font-semibold">
                        {colNameMap.get(e.collector_id) ?? e.collector_id.slice(0, 8)}
                      </Td>
                      <Td>
                        <Badge
                          tone={
                            e.entry_type === 'credit'
                              ? 'success'
                              : e.entry_type === 'debit'
                                ? 'info'
                                : 'danger'
                          }
                        >
                          {REWARD_ENTRY_TYPE_LABELS[e.entry_type]}
                        </Badge>
                      </Td>
                      <Td className="text-xs text-slate-600">{e.notes || '-'}</Td>
                      <Td align="right">
                        <span
                          className={`font-mono font-bold ${
                            e.amount >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {e.amount > 0 ? '+' : ''}
                          {rupiah(e.amount)}
                        </span>
                      </Td>
                    </Tr>
                  ))
                )}
              </Tbody>
            </Table>
          </CardBody>
        </Card>
      )}

      {/* Dialog Approve */}
      <ConfirmDialog
        open={Boolean(approveTarget)}
        onClose={() => setApproveTarget(null)}
        onConfirm={handleApprove}
        loading={processing}
        title="Setujui Pengajuan Pencairan"
        confirmLabel="Ya, Setujui"
        description={
          approveTarget && (
            <>
              Setujui pengajuan <strong>{approveTarget.payout_number}</strong> sebesar{' '}
              <strong className="font-mono">{rupiah(approveTarget.amount)}</strong>? Status berubah ke{' '}
              <strong>Disetujui</strong> (saldo belum di-debit sampai tombol Bayar diproses).
            </>
          )
        }
      />

      {/* Dialog Pay */}
      <ConfirmDialog
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        onConfirm={handlePay}
        loading={processing}
        title="Konfirmasi Pembayaran Pencairan Reward"
        confirmLabel="Tandai Sudah Dibayar"
        description={
          payTarget && (
            <>
              Tandai pencairan <strong>{payTarget.payout_number}</strong> sebesar{' '}
              <strong className="font-mono text-emerald-700">{rupiah(payTarget.amount)}</strong> sebagai{' '}
              <strong>Dicairkan (Paid)</strong>. Sistem akan memvalidasi ulang saldo ledger dan mencatat
              baris <strong>debit permanen</strong>.
            </>
          )
        }
      >
        <ProofUploader
          file={payProofFile}
          onChange={setPayProofFile}
          label="Bukti Transfer Pencairan (Opsional)"
        />
      </ConfirmDialog>

      {/* Dialog Reject */}
      <ConfirmDialog
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        onConfirm={handleReject}
        loading={processing}
        variant="danger"
        title="Tolak Pengajuan Pencairan"
        confirmLabel="Ya, Tolak"
        confirmDisabled={!rejectReason.trim()}
        description={
          rejectTarget && (
            <>
              Tolak pengajuan <strong>{rejectTarget.payout_number}</strong> sebesar{' '}
              <strong className="font-mono">{rupiah(rejectTarget.amount)}</strong>? Dana reservasi akan
              langsung dikembalikan ke saldo tersedia kolektor.
            </>
          )
        }
      >
        <Textarea
          label="Alasan Penolakan"
          required
          rows={3}
          placeholder="Contoh: Nomor rekening kolektor belum sesuai"
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
        />
      </ConfirmDialog>

      <Modal open={Boolean(proofUrl)} onClose={() => setProofUrl(null)} title={proofTitle} maxWidth="lg">
        {proofUrl && (
          <img
            src={proofUrl}
            alt="Bukti Transfer Pencairan"
            className="mx-auto max-h-[65vh] rounded-xl border border-slate-200 object-contain"
          />
        )}
      </Modal>
    </div>
  );
}
