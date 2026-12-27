import { angkaBulat, tanggalWIB } from '@/lib/format';

export interface WaReminderParams {
  phone: string;
  template: string;
  namaKonsumen: string;
  cicilanKe: number | string;
  namaPaket: string;
  nominalTagihan: number;
  jatuhTempo: string;
  hariTelat?: number;
  totalTagihan?: number;
  namaKolektor?: string;
  noKwitansi?: string;
  nominalBayar?: number;
  sisaTagihan?: number;
}

/**
 * Normalisasi nomor HP Indonesia menjadi format internasional wa.me (628xxx).
 */
export function normalizePhoneIndonesia(phone: string): string {
  const digits = (phone || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  if (digits.startsWith('62')) {
    return digits;
  }
  if (digits.startsWith('8')) {
    return `62${digits}`;
  }
  return digits;
}

/**
 * Isi placeholder template WhatsApp dari app_settings dan buat link wa.me 1-klik (client-side).
 */
export function fillWaTemplate(params: WaReminderParams): string {
  const replacements: Record<string, string> = {
    '{nama_konsumen}': params.namaKonsumen,
    '{cicilan_ke}': String(params.cicilanKe === 0 ? 'DP' : params.cicilanKe),
    '{nama_paket}': params.namaPaket,
    '{nominal_tagihan}': angkaBulat(params.nominalTagihan),
    '{jatuh_tempo}': tanggalWIB(params.jatuhTempo),
    '{hari_telat}': String(params.hariTelat ?? 0),
    '{total_tagihan}': angkaBulat(params.totalTagihan ?? params.nominalTagihan),
    '{nama_kolektor}': params.namaKolektor ?? '',
    '{no_kwitansi}': params.noKwitansi ?? '',
    '{nominal_bayar}': angkaBulat(params.nominalBayar ?? 0),
    '{sisa_tagihan}': angkaBulat(params.sisaTagihan ?? 0),
  };

  let text = params.template;
  for (const [token, value] of Object.entries(replacements)) {
    text = text.split(token).join(value);
  }
  return text;
}

export function buildWaReminderLink(params: WaReminderParams): string {
  const normalizedPhone = normalizePhoneIndonesia(params.phone);
  const message = fillWaTemplate(params);
  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`;
}
