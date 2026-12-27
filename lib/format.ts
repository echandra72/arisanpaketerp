/**
 * Format integer Rupiah (BIGINT) -> "Rp 1.250.000" atau "-Rp 50.000".
 * Tidak pernah menggunakan desimal/sen.
 */
export function rupiah(amount: number | bigint | null | undefined): string {
  if (amount === null || amount === undefined) return 'Rp 0';
  const num = typeof amount === 'bigint' ? Number(amount) : Math.trunc(amount);
  if (!Number.isFinite(num)) return 'Rp 0';
  const abs = Math.abs(num);
  const formatted = new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 0,
  }).format(abs);
  return num < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

/**
 * Format ringkas untuk label grafik (mis. Rp 18,2Jt / Rp 150rb).
 */
export function rupiahRingkas(amount: number | null | undefined): string {
  const num = Math.trunc(amount ?? 0);
  if (Math.abs(num) >= 1_000_000_000) {
    return `Rp ${(num / 1_000_000_000).toFixed(1).replace('.', ',')}M`;
  }
  if (Math.abs(num) >= 1_000_000) {
    return `Rp ${(num / 1_000_000).toFixed(1).replace('.', ',')}Jt`;
  }
  if (Math.abs(num) >= 1_000) {
    return `Rp ${Math.round(num / 1_000)}rb`;
  }
  return rupiah(num);
}

/**
 * Format angka bulat dengan pemisah ribuan Indonesia (tanpa awalan Rp).
 */
export function angkaBulat(value: number | bigint | null | undefined): string {
  if (value === null || value === undefined) return '0';
  const num = typeof value === 'bigint' ? Number(value) : Math.trunc(value);
  if (!Number.isFinite(num)) return '0';
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(num);
}

/**
 * Format persentase (mis. 0.07 -> "7%", 11.77 -> "11,77%").
 */
export function persenDariRasio(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '0%';
  const pct = ratio * 100;
  return `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(pct)}%`;
}

export function persenLangsung(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return '0%';
  return `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(pct)}%`;
}

/**
 * Format tanggal YYYY-MM-DD atau ISO timestamp ke tanggal Indonesia zona Asia/Jakarta (WIB).
 */
export function tanggalWIB(dateInput: string | Date | null | undefined): string {
  if (!dateInput) return '-';
  const d =
    typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)
      ? new Date(`${dateInput}T00:00:00+07:00`)
      : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return String(dateInput);

  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

/**
 * Format timestamp lengkap dengan jam WIB (mis. "27 Des 2026 • 10:30 WIB").
 */
export function tanggalJamWIB(dateInput: string | Date | null | undefined): string {
  if (!dateInput) return '-';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return String(dateInput);

  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);

  return `${formatted} WIB`;
}

/**
 * Format header jam hidup: "Minggu, 27 Des 2026 • 11:20 WIB"
 */
export function headerTanggalJamWIB(now: Date = new Date()): string {
  const datePart = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(now);
  const timePart = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(now)
    .replace('.', ':');
  return `${datePart} • ${timePart} WIB`;
}

export function relatifHari(daysOverdue: number | null | undefined): string {
  const n = daysOverdue ?? 0;
  if (n <= 0) return 'Tepat waktu';
  if (n === 1) return 'Terlambat 1 Hr';
  return `Terlambat ${n} Hr`;
}

export function todayWibIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function parseRupiahInteger(raw: string): number {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return 0;
  const parsed = Number.parseInt(digits, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return 0;
  return parsed;
}

/**
 * Unduh file CSV (bisa langsung dibuka rapi di Microsoft Excel dengan UTF-8 BOM).
 */
export function exportToCsv(filename: string, headers: string[], rows: (string | number | null | undefined)[][]): void {
  const escapeCell = (val: string | number | null | undefined) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\r\n');

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Generator UUID v4 yang aman di HTTP LAN (non-secure context di HP) maupun HTTPS/localhost.
 */
export function generateUuid(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto) {
    if (typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
    if (typeof globalThis.crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      globalThis.crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
