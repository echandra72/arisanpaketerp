'use client';

import * as React from 'react';
import { CalendarClock, TrendingDown, TrendingUp } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { recordProductPriceRpc } from '@/lib/rpc';
import { persenLangsung, rupiah } from '@/lib/format';
import type { Product } from '@/lib/types';
import { Button, Input, Modal, Select, useToast } from '@/components/ui';
import { MoneyInput } from '@/components/MoneyInput';

const QUICK_REASONS = [
  'Update harga pasar mingguan',
  'Kenaikan harga supplier',
  'Penurunan harga / promo supplier',
  'Cek harga pasar berkala (stabil)',
];

function nowWibDatetimeLocal(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

export function RecordPriceModal({
  open,
  onClose,
  products,
  initialProductId,
  onRecorded,
}: {
  open: boolean;
  onClose: () => void;
  products: Product[];
  initialProductId?: string | null;
  onRecorded?: () => void;
}) {
  const toast = useToast();
  const [productId, setProductId] = React.useState('');
  const [newCost, setNewCost] = React.useState(0);
  const [newSell, setNewSell] = React.useState(0);
  const [recordedAtLocal, setRecordedAtLocal] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const picked =
      products.find((p) => p.id === initialProductId) ?? products[0] ?? null;
    setProductId(picked?.id ?? '');
    setNewCost(picked?.current_cost_price ?? 0);
    setNewSell(picked?.estimated_sell_price ?? 0);
    setRecordedAtLocal(nowWibDatetimeLocal());
    setReason('');
  }, [open, initialProductId, products]);

  const selectedProduct = React.useMemo(
    () => products.find((p) => p.id === productId) ?? null,
    [products, productId]
  );

  const handleProductChange = (pid: string) => {
    setProductId(pid);
    const p = products.find((x) => x.id === pid);
    if (p) {
      setNewCost(p.current_cost_price);
      setNewSell(p.estimated_sell_price);
    }
  };

  const costDiff = selectedProduct ? newCost - selectedProduct.current_cost_price : 0;
  const costDiffPct =
    selectedProduct && selectedProduct.current_cost_price > 0
      ? (costDiff / selectedProduct.current_cost_price) * 100
      : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) {
      toast.error('Pilih barang terlebih dahulu');
      return;
    }
    if (newCost < 0 || newSell < 0) {
      toast.error('Harga tidak valid', 'Nominal harga tidak boleh negatif.');
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      // Konversi datetime-local (WIB / UTC+7) ke ISO timestamp dengan offset +07:00
      const recordedIso = recordedAtLocal
        ? `${recordedAtLocal}:00+07:00`
        : undefined;

      await recordProductPriceRpc(supabase, {
        p_product_id: selectedProduct.id,
        p_new_cost_price: newCost,
        p_new_sell_price: newSell,
        p_reason: reason.trim() || 'Pencatatan harga pasar',
        p_recorded_at: recordedIso,
      });

      toast.success(
        'Riwayat harga berhasil dicatat!',
        `${selectedProduct.name}: Modal ${rupiah(newCost)} • Jual Est. ${rupiah(newSell)}.`
      );
      onRecorded?.();
      onClose();
    } catch (err) {
      toast.error(
        'Gagal mencatat harga',
        err instanceof Error ? err.message : 'Terjadi kesalahan.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title="Catat Riwayat Harga Pasar Barang"
      subtitle="Catat perubahan atau pengecekan harga kapan saja untuk grafik tren & analisa margin live."
      headerTone="primary"
      maxWidth="lg"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="form-record-price" loading={saving} disabled={!selectedProduct}>
            Simpan Catatan Harga
          </Button>
        </>
      }
    >
      <form id="form-record-price" onSubmit={handleSubmit} className="space-y-4">
        <Select
          label="Pilih Barang"
          tone="tinted"
          required
          value={productId}
          onChange={(e) => handleProductChange(e.target.value)}
          options={products.map((p) => ({
            value: p.id,
            label: `${p.sku} — ${p.name} (${p.unit})`,
          }))}
        />

        {selectedProduct && (
          <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-blue-200/80 bg-blue-50/50 p-3 text-xs">
            <div>
              <p className="text-[11px] text-slate-500">Modal (HPP) Saat Ini</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                {rupiah(selectedProduct.current_cost_price)}{' '}
                <span className="font-sans text-[11px] font-normal text-slate-500">
                  / {selectedProduct.unit}
                </span>
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Estimasi Jual Saat Ini</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                {rupiah(selectedProduct.estimated_sell_price)}{' '}
                <span className="font-sans text-[11px] font-normal text-slate-500">
                  / {selectedProduct.unit}
                </span>
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <MoneyInput
              label="Harga Modal (HPP) Baru"
              tone="tinted"
              value={newCost}
              onChange={setNewCost}
              required
            />
            {selectedProduct && (
              <div className="flex items-center gap-1.5 text-[11px]">
                {costDiff > 0 ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                    <TrendingUp className="h-3.5 w-3.5 text-amber-600" />
                    Naik +{rupiah(costDiff)} (+{persenLangsung(costDiffPct)})
                  </span>
                ) : costDiff < 0 ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                    <TrendingDown className="h-3.5 w-3.5 text-emerald-600" />
                    Turun {rupiah(costDiff)} ({persenLangsung(costDiffPct)})
                  </span>
                ) : (
                  <span className="text-slate-500">
                    Harga sama (tetap tercatat sebagai log pengecekan pasar)
                  </span>
                )}
              </div>
            )}
          </div>

          <MoneyInput
            label="Estimasi Harga Jual Baru"
            tone="tinted"
            value={newSell}
            onChange={setNewSell}
            required
          />
        </div>

        <Input
          label="Tanggal & Jam Pencatatan (WIB)"
          labelBadge="Bisa Backdate"
          labelTooltip="Gunakan waktu sekarang untuk memperbarui harga live sekaligus mencatat riwayat, atau pilih tanggal lampau untuk melengkapi riwayat grafik tanpa menimpa harga terkini."
          tone="tinted"
          type="datetime-local"
          value={recordedAtLocal}
          onChange={(e) => setRecordedAtLocal(e.target.value)}
        />

        <div className="space-y-2">
          <Input
            label="Alasan / Sumber Informasi Harga"
            tone="tinted"
            placeholder="Contoh: Kenaikan harga beras grosir minggu ke-2"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={200}
          />
          <div className="flex flex-wrap gap-1.5">
            {QUICK_REASONS.map((qr) => (
              <button
                key={qr}
                type="button"
                onClick={() => setReason(qr)}
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10.5px] font-medium text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 transition-colors cursor-pointer"
              >
                {qr}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900">
          <CalendarClock className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
          <span>
            Setiap catatan tersimpan permanen di <code>product_price_history</code> dan langsung
            memperbarui <strong>Grafik Tren Harga &amp; Analisa Margin vs Bunga Bank</strong> di
            Dashboard secara realtime.
          </span>
        </div>
      </form>
    </Modal>
  );
}
