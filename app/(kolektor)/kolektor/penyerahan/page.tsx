'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  FileCheck2,
  MapPin,
  Package,
  Truck,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fetchPackageDeliveries, fetchSubscriptionOverviews } from '@/lib/queries';
import { confirmPackageDeliveryRpc, getSubscriptionItemsSafeRpc } from '@/lib/rpc';
import { uploadLogisticsProof } from '@/lib/storage';
import { tanggalWIB } from '@/lib/format';
import type { PackageDelivery, SafeSubscriptionItem, VSubscriptionOverview } from '@/lib/types';
import {
  Badge,
  Button,
  EmptyState,
  ErrorBanner,
  Input,
  Modal,
  Select,
  Spinner,
  Textarea,
  useToast,
} from '@/components/ui';
import { KolektorNotificationBellButton } from '@/components/KolektorShell';
import { useSupabaseRealtime } from '@/lib/useRealtime';

/**
 * Mobile PWA Kolektor — Penyerahan Paket Konsumen (/kolektor/penyerahan)
 * Menampilkan paket yang diserahkan ke kolektor (Surat Jalan) maupun kontrak siap kirim.
 * TANPA HPP sama sekali (isi paket diambil via rpc_get_subscription_items_safe).
 */
export default function KolektorPenyerahanPaketPage() {
  const toast = useToast();
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [subs, setSubs] = React.useState<VSubscriptionOverview[]>([]);
  const [deliveries, setDeliveries] = React.useState<PackageDelivery[]>([]);
  const [filter, setFilter] = React.useState<'ready' | 'delivered'>('ready');

  // Modal Konfirmasi Serah Terima Mobile
  const [targetSub, setTargetSub] = React.useState<VSubscriptionOverview | null>(null);
  const [safeItems, setSafeItems] = React.useState<SafeSubscriptionItem[]>([]);
  const [itemsLoading, setItemsLoading] = React.useState(false);
  const [recipientName, setRecipientName] = React.useState('');
  const [recipientRelation, setRecipientRelation] = React.useState('Konsumen Ybs');
  const [photoFile, setPhotoFile] = React.useState<File | null>(null);
  const [lat, setLat] = React.useState<number | null>(null);
  const [lng, setLng] = React.useState<number | null>(null);
  const [gpsLoading, setGpsLoading] = React.useState(false);
  const [notes, setNotes] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [subList, delList] = await Promise.all([
        fetchSubscriptionOverviews(supabase),
        fetchPackageDeliveries(supabase),
      ]);
      setSubs(subList.filter((s) => s.subscription_status !== 'cancelled'));
      setDeliveries(delList);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Gagal memuat daftar penyerahan paket.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load(false);
  }, [load]);

  useSupabaseRealtime(['package_deliveries', 'subscriptions'], () => {
    void load(true);
  });

  const delBySub = React.useMemo(() => {
    const m = new Map<string, PackageDelivery>();
    for (const d of deliveries) m.set(d.subscription_id, d);
    return m;
  }, [deliveries]);

  const readyList = React.useMemo(() => {
    return subs
      .filter((s) => {
        const del = s.subscription_id ? delBySub.get(s.subscription_id) : undefined;
        return s.fulfillment_status !== 'delivered' && del?.status !== 'delivered';
      })
      .sort((a, b) => {
        // Prioritaskan paket yang sudah berstatus Di Kolektor / Surat Jalan di paling atas
        const da = a.subscription_id ? delBySub.get(a.subscription_id) : undefined;
        const db = b.subscription_id ? delBySub.get(b.subscription_id) : undefined;
        const pa = da?.status === 'handed_to_collector' ? 2 : a.fulfillment_status === 'procured' ? 1 : 0;
        const pb = db?.status === 'handed_to_collector' ? 2 : b.fulfillment_status === 'procured' ? 1 : 0;
        return pb - pa;
      });
  }, [subs, delBySub]);

  const deliveredList = React.useMemo(() => {
    return subs.filter((s) => {
      const del = s.subscription_id ? delBySub.get(s.subscription_id) : undefined;
      return s.fulfillment_status === 'delivered' || del?.status === 'delivered';
    });
  }, [subs, delBySub]);

  const openHandoverModal = async (s: VSubscriptionOverview) => {
    if (!s.subscription_id) return;
    setTargetSub(s);
    setRecipientName(s.consumer_name ?? '');
    setRecipientRelation('Konsumen Ybs');
    setPhotoFile(null);
    setLat(null);
    setLng(null);
    setNotes('');

    setItemsLoading(true);
    try {
      const supabase = createClient();
      // WAJIB pakai RPC aman tanpa HPP
      const items = await getSubscriptionItemsSafeRpc(supabase, s.subscription_id);
      setSafeItems(items);
    } catch {
      setSafeItems([]);
    } finally {
      setItemsLoading(false);
    }
  };

  const handleCaptureGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      toast.error('GPS tidak didukung di browser ini');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude);
        setLng(pos.coords.longitude);
        setGpsLoading(false);
        toast.success('Lokasi GPS berhasil diambil');
      },
      () => {
        setGpsLoading(false);
        toast.error('Gagal mengambil GPS', 'Pastikan izin lokasi browser diaktifkan.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSubmitHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetSub?.subscription_id || !targetSub.tenant_id) return;
    setSaving(true);
    try {
      const supabase = createClient();
      let photoPath: string | undefined;
      if (photoFile) {
        photoPath = await uploadLogisticsProof(
          supabase,
          targetSub.tenant_id,
          'bast',
          photoFile,
          targetSub.contract_number ?? 'bast'
        );
      }

      const res = await confirmPackageDeliveryRpc(supabase, {
        p_subscription_id: targetSub.subscription_id,
        p_recipient_name: recipientName,
        p_recipient_relation: recipientRelation,
        p_proof_photo_path: photoPath,
        p_deduct_stock: true,
        p_latitude: lat ?? undefined,
        p_longitude: lng ?? undefined,
        p_notes: notes,
      });

      toast.success(
        `BAST ${res.bast_number} Tercatat!`,
        `Penyerahan paket ke ${recipientName} berhasil dikonfirmasi.`
      );
      setTargetSub(null);
      await load(true);
    } catch (err) {
      toast.error('Gagal menyimpan BAST', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Spinner label="Memuat daftar penyerahan paket..." />;
  if (error) return <ErrorBanner message={error} onRetry={() => void load(false)} />;

  const activeList = filter === 'ready' ? readyList : deliveredList;

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/kolektor"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-base font-bold text-slate-900 truncate">Penyerahan Paket (BAST)</h1>
            <p className="text-[11px] text-slate-500">
              Konfirmasi serah terima paket ke konsumen binaan
            </p>
          </div>
        </div>
        <KolektorNotificationBellButton />
      </div>

      {/* Filter Pills */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-200/60 p-1">
        <button
          type="button"
          onClick={() => setFilter('ready')}
          className={`rounded-xl py-2 text-xs font-bold transition-all cursor-pointer ${
            filter === 'ready' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600'
          }`}
        >
          Perlu Diserahkan ({readyList.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('delivered')}
          className={`rounded-xl py-2 text-xs font-bold transition-all cursor-pointer ${
            filter === 'delivered' ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-600'
          }`}
        >
          Selesai BAST ({deliveredList.length})
        </button>
      </div>

      {/* Cards List */}
      {activeList.length === 0 ? (
        <EmptyState
          icon={<Package className="h-6 w-6 text-slate-400" />}
          title={filter === 'ready' ? 'Tidak ada antrian penyerahan' : 'Belum ada paket diserahkan'}
          description={
            filter === 'ready'
              ? 'Semua paket konsumen binaan Anda sudah diserahkan.'
              : 'Paket yang telah dikonfirmasi BAST akan muncul di sini.'
          }
        />
      ) : (
        <div className="space-y-3">
          {activeList.map((s) => {
            const del = s.subscription_id ? delBySub.get(s.subscription_id) : undefined;
            const isDelivered = filter === 'delivered';
            const isInCollectorHand = del?.status === 'handed_to_collector';

            return (
              <div
                key={s.subscription_id}
                className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900">{s.consumer_name}</p>
                    <p className="text-xs text-slate-500">
                      {s.package_name} • <span className="font-mono">{s.contract_number}</span>
                    </p>
                  </div>
                  {isDelivered ? (
                    <Badge tone="success">
                      <CheckCircle2 className="h-3 w-3 mr-1" />
                      Diterima
                    </Badge>
                  ) : isInCollectorHand ? (
                    <Badge tone="info">
                      <Truck className="h-3 w-3 mr-1" />
                      Di Kolektor
                    </Badge>
                  ) : (
                    <Badge tone="neutral">
                      {s.subscription_status === 'completed' ? 'Lunas' : 'Aktif'}
                    </Badge>
                  )}
                </div>

                {del?.batch_code && (
                  <p className="text-[11px] font-mono text-indigo-700 bg-indigo-50 rounded-lg px-2.5 py-1 inline-block">
                    Surat Jalan: {del.batch_code}
                  </p>
                )}

                {isDelivered ? (
                  <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/70 px-3 py-2 text-[11px] text-emerald-900">
                    <p className="font-bold">
                      BAST: {del?.bast_number ?? '-'} • {tanggalWIB(del?.delivered_at ?? null)}
                    </p>
                    <p>
                      Penerima: <strong>{del?.recipient_name ?? s.consumer_name}</strong> (
                      {del?.recipient_relation ?? 'Konsumen Ybs'})
                    </p>
                  </div>
                ) : (
                  <Button
                    size="sm"
                    className="w-full"
                    onClick={() => void openHandoverModal(s)}
                  >
                    <FileCheck2 className="h-4 w-4" />
                    Konfirmasi Serah Terima (BAST)
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Konfirmasi BAST Mobile */}
      <Modal
        open={Boolean(targetSub)}
        onClose={() => !saving && setTargetSub(null)}
        headerTone="primary"
        title="Konfirmasi Serah Terima Paket"
        subtitle={targetSub ? `${targetSub.consumer_name} — ${targetSub.package_name}` : ''}
        footer={
          <>
            <Button variant="outline" onClick={() => setTargetSub(null)} disabled={saving}>
              Batal
            </Button>
            <Button type="submit" form="form-mobile-bast" loading={saving}>
              <FileCheck2 className="h-4 w-4" />
              Simpan BAST
            </Button>
          </>
        }
      >
        {targetSub && (
          <form id="form-mobile-bast" onSubmit={handleSubmitHandover} className="space-y-3.5">
            {/* Checklist isi paket (aman, tanpa HPP) */}
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="bg-slate-50 px-3 py-1.5 text-[11px] font-bold text-slate-600 border-b border-slate-200">
                Isi Paket ({safeItems.length} item)
              </div>
              {itemsLoading ? (
                <p className="p-3 text-xs text-slate-500">Memuat isi paket...</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-xs max-h-36 overflow-y-auto">
                  {safeItems.map((it) => (
                    <li key={it.id} className="flex justify-between px-3 py-1.5">
                      <span>{it.product_name}</span>
                      <strong className="font-mono text-blue-700">
                        {it.qty} {it.product_unit}
                      </strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <Input
              label="Nama Penerima Paket"
              tone="tinted"
              required
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
            />
            <Select
              label="Status Penerima"
              tone="tinted"
              value={recipientRelation}
              onChange={(e) => setRecipientRelation(e.target.value)}
              options={[
                { value: 'Konsumen Ybs', label: 'Konsumen Yang Bersangkutan' },
                { value: 'Keluarga / Pasangan', label: 'Keluarga / Pasangan Serumah' },
                { value: 'Tetangga / Titipan', label: 'Titipan Terkonfirmasi' },
              ]}
            />

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Foto Bukti Penyerahan (Kamera / Galeri)
              </label>
              <label className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-blue-300 bg-blue-50/50 px-3 py-3 text-xs font-semibold text-blue-700 cursor-pointer">
                <Camera className="h-4 w-4" />
                <span className="truncate">
                  {photoFile ? photoFile.name : 'Ambil Foto / Pilih dari Galeri'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="text-[11px] text-slate-600">
                {lat !== null && lng !== null
                  ? `GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}`
                  : 'Koordinat lokasi belum diambil'}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                loading={gpsLoading}
                onClick={handleCaptureGps}
              >
                <MapPin className="h-3.5 w-3.5 text-blue-600" />
                Ambil GPS
              </Button>
            </div>

            <Textarea
              label="Catatan (Opsional)"
              tone="tinted"
              rows={2}
              placeholder="Paket diterima lengkap..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </form>
        )}
      </Modal>
    </div>
  );
}
