import { angkaBulat, tanggalWIB } from '@/lib/format';

export interface WaSystemVariableDef {
  key: string;
  token: string;
  label: string;
  category: 'konsumen' | 'tagihan' | 'kwitansi' | 'usaha';
  sampleValue: string;
}

export interface WaCustomVariable {
  key: string;
  label: string;
  value: string;
}

/**
 * Daftar lengkap 17 variabel sistem otomatis untuk Template Pesan WhatsApp.
 * Admin dapat mengaktifkan atau menyembunyikan (kurangkan) variabel mana pun di Pengaturan Sistem.
 */
export const WA_SYSTEM_VARIABLES: WaSystemVariableDef[] = [
  { key: 'nama_konsumen', token: '{nama_konsumen}', label: 'Nama Konsumen', category: 'konsumen', sampleValue: 'Ibu Maria Kalengkongan' },
  { key: 'no_kontrak', token: '{no_kontrak}', label: 'No. Kontrak', category: 'konsumen', sampleValue: 'KTR-2026-00001' },
  { key: 'nama_paket', token: '{nama_paket}', label: 'Nama Paket', category: 'konsumen', sampleValue: 'Paket Keluarga Natal' },
  { key: 'periode', token: '{periode}', label: 'Periode Arisan', category: 'konsumen', sampleValue: 'Natal 2026 & Tahun Baru 2027' },
  { key: 'cicilan_ke', token: '{cicilan_ke}', label: 'Cicilan Ke-', category: 'tagihan', sampleValue: '9' },
  { key: 'tenor', token: '{tenor}', label: 'Tenor (Bulan)', category: 'tagihan', sampleValue: '12' },
  { key: 'nominal_tagihan', token: '{nominal_tagihan}', label: 'Tagihan Pokok (Rp)', category: 'tagihan', sampleValue: '150.000' },
  { key: 'nominal_denda', token: '{nominal_denda}', label: 'Denda Berjalan (Rp)', category: 'tagihan', sampleValue: '10.000' },
  { key: 'total_tagihan', token: '{total_tagihan}', label: 'Total Tagihan (+Denda)', category: 'tagihan', sampleValue: '160.000' },
  { key: 'jatuh_tempo', token: '{jatuh_tempo}', label: 'Tanggal Jatuh Tempo', category: 'tagihan', sampleValue: '27 Des 2026' },
  { key: 'hari_telat', token: '{hari_telat}', label: 'Hari Terlambat', category: 'tagihan', sampleValue: '5' },
  { key: 'sisa_tagihan', token: '{sisa_tagihan}', label: 'Sisa Tagihan Kontrak', category: 'tagihan', sampleValue: '450.000' },
  { key: 'no_kwitansi', token: '{no_kwitansi}', label: 'No. Kwitansi', category: 'kwitansi', sampleValue: 'PAY-2026-000012' },
  { key: 'nominal_bayar', token: '{nominal_bayar}', label: 'Nominal Setoran (Rp)', category: 'kwitansi', sampleValue: '150.000' },
  { key: 'nama_kolektor', token: '{nama_kolektor}', label: 'Nama Kolektor', category: 'usaha', sampleValue: 'Ibu Rina' },
  { key: 'no_hp_kolektor', token: '{no_hp_kolektor}', label: 'No. HP Kolektor', category: 'usaha', sampleValue: '0812-4455-9988' },
  { key: 'nama_tenant', token: '{nama_tenant}', label: 'Nama Usaha / Tenant', category: 'usaha', sampleValue: 'Arisan Paket Berkah' },
];

export const WA_SYSTEM_VAR_KEYS = new Set(WA_SYSTEM_VARIABLES.map((v) => v.key));

/**
 * Normalisasi nama key variabel kustom agar aman dipakai sebagai token `{key_variabel}`.
 */
export function normalizeWaVariableKey(raw: string): string {
  return raw
    .replace(/^\{+|\}+$/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

export function formatWaToken(key: string): string {
  const clean = normalizeWaVariableKey(key);
  return clean ? `{${clean}}` : '';
}

export function parseWaCustomVariables(raw: unknown): WaCustomVariable[] {
  if (!Array.isArray(raw)) return [];
  const out: WaCustomVariable[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const key = normalizeWaVariableKey(String(rec.key ?? ''));
    if (!key || seen.has(key) || WA_SYSTEM_VAR_KEYS.has(key)) continue;
    seen.add(key);
    const label = String(rec.label ?? key).trim() || key;
    const value = String(rec.value ?? '').trim();
    out.push({ key, label, value });
  }
  return out;
}

export function parseWaHiddenSystemVars(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const key = normalizeWaVariableKey(String(item ?? ''));
    if (!key || !WA_SYSTEM_VAR_KEYS.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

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
  nominalDenda?: number;
  noKontrak?: string;
  tenor?: number | string;
  periode?: string;
  namaKolektor?: string;
  noHpKolektor?: string;
  namaTenant?: string;
  noKwitansi?: string;
  nominalBayar?: number;
  sisaTagihan?: number;
  /** Bisa langsung menerima `settings?.wa_custom_variables` dari app_settings */
  customVariables?: WaCustomVariable[] | unknown;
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
 * Isi seluruh placeholder sistem + variabel kustom tenant dari app_settings.
 */
export function fillWaTemplate(params: WaReminderParams): string {
  const dendaValue =
    params.nominalDenda !== undefined
      ? params.nominalDenda
      : Math.max(0, (params.totalTagihan ?? params.nominalTagihan) - params.nominalTagihan);

  const replacements: Record<string, string> = {
    '{nama_konsumen}': params.namaKonsumen,
    '{no_kontrak}': params.noKontrak ?? '',
    '{cicilan_ke}': String(params.cicilanKe === 0 ? 'DP' : params.cicilanKe),
    '{tenor}': params.tenor !== undefined && params.tenor !== null ? String(params.tenor) : '',
    '{nama_paket}': params.namaPaket,
    '{periode}': params.periode ?? '',
    '{nominal_tagihan}': angkaBulat(params.nominalTagihan),
    '{nominal_denda}': angkaBulat(dendaValue),
    '{jatuh_tempo}': tanggalWIB(params.jatuhTempo),
    '{hari_telat}': String(params.hariTelat ?? 0),
    '{total_tagihan}': angkaBulat(params.totalTagihan ?? params.nominalTagihan),
    '{nama_kolektor}': params.namaKolektor ?? '',
    '{no_hp_kolektor}': params.noHpKolektor ?? '',
    '{nama_tenant}': params.namaTenant ?? '',
    '{no_kwitansi}': params.noKwitansi ?? '',
    '{nominal_bayar}': angkaBulat(params.nominalBayar ?? 0),
    '{sisa_tagihan}': angkaBulat(params.sisaTagihan ?? 0),
  };

  for (const cv of parseWaCustomVariables(params.customVariables)) {
    replacements[`{${cv.key}}`] = cv.value;
  }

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
