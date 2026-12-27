import type { Json } from '@/lib/database.types';
import type { UserRole } from '@/lib/types';

export type RoleLevel = 'tenant' | 'collector';
export type CrudAction = 'view' | 'create' | 'update' | 'delete';

export type AppMenuKey =
  | 'dashboard'
  | 'master_barang'
  | 'paket'
  | 'logistik_pembelian'
  | 'logistik_persediaan'
  | 'logistik_penyerahan'
  | 'kolektor'
  | 'konsumen'
  | 'cicilan'
  | 'verifikasi_setoran'
  | 'reward'
  | 'laporan'
  | 'pesan'
  | 'pengaturan'
  | 'user_role_roles'
  | 'user_role_users'
  | 'tenant'
  | 'kolektor_beranda'
  | 'kolektor_konsumen'
  | 'kolektor_setoran'
  | 'kolektor_penyerahan'
  | 'kolektor_reward'
  | 'kolektor_profil';

export interface MenuCrud {
  view: boolean;
  create: boolean;
  update: boolean;
  delete: boolean;
}

export type PermissionMatrix = Record<AppMenuKey, MenuCrud>;

export interface AppMenuDefinition {
  key: AppMenuKey;
  label: string;
  description: string;
  group: string;
  level: RoleLevel;
  paths: string[];
  superAdminOnly?: boolean;
}

export const CRUD_ACTION_LABELS: Record<CrudAction, { short: string; label: string }> = {
  view: { short: 'Lihat', label: 'Lihat (Read)' },
  create: { short: 'Tambah', label: 'Tambah (Create)' },
  update: { short: 'Ubah', label: 'Ubah (Update)' },
  delete: { short: 'Hapus', label: 'Hapus (Delete)' },
};

export const ROLE_LEVEL_META: Record<
  RoleLevel,
  {
    label: string;
    shortLabel: string;
    scopeSummary: string;
    description: string;
  }
> = {
  tenant: {
    label: 'Level Tenant',
    shortLabel: 'Tenant',
    scopeSummary: 'Semua Kolektor & Konsumen dalam Tenant',
    description:
      'Mengakses seluruh data kolektor, konsumen, kontrak, setoran, dan operasional di bawah tenant tersebut (terisolasi dari tenant lain).',
  },
  collector: {
    label: 'Level Kolektor',
    shortLabel: 'Kolektor',
    scopeSummary: 'Hanya Konsumen & Setoran Binaan Sendiri',
    description:
      'Mengakses Mobile PWA khusus konsumen, kontrak, setoran, dan reward binaan kolektor tersebut (HPP & margin terkunci total oleh RLS).',
  },
};

export const APP_MENUS: AppMenuDefinition[] = [
  // === LEVEL TENANT (WEB ADMIN) ===
  {
    key: 'dashboard',
    label: 'Dashboard & Analisa Aging',
    description: 'Ringkasan KPI, grafik tren harga vs bunga bank, dan pantauan piutang.',
    group: 'Operasional Utama',
    level: 'tenant',
    paths: ['/admin/dashboard'],
  },
  {
    key: 'kolektor',
    label: 'Kolektor (Koordinator Lapangan)',
    description: 'Kelola data kolektor, wilayah koordinasi, rekening, dan tarif reward khusus.',
    group: 'Operasional Utama',
    level: 'tenant',
    paths: ['/admin/kolektor'],
  },
  {
    key: 'konsumen',
    label: 'Konsumen & Kontrak Paket',
    description: 'Kelola konsumen, pendaftaran kontrak arisan, pengiriman paket, dan pembatalan.',
    group: 'Operasional Utama',
    level: 'tenant',
    paths: ['/admin/konsumen', '/admin/kontrak'],
  },
  {
    key: 'master_barang',
    label: 'Master Barang & Analisa Harga',
    description: 'Kelola katalog barang, foto produk, catat riwayat harga, dan analisa dampak HPP.',
    group: 'Master & Katalog',
    level: 'tenant',
    paths: ['/admin/master-barang', '/admin/analisa-harga'],
  },
  {
    key: 'paket',
    label: 'Paket & HPP (BOM)',
    description: 'Susun paket arisan, rincian item barang (BOM), harga jual, dan margin.',
    group: 'Master & Katalog',
    level: 'tenant',
    paths: ['/admin/paket'],
  },
  {
    key: 'logistik_pembelian',
    label: 'Pengadaan & Logistik — Order & Pembelian (PO)',
    description: 'Kelola supplier, hitung kebutuhan belanja otomatis (MRP), buat PO, dan penerimaan barang (GRN).',
    group: 'Pengadaan & Logistik',
    level: 'tenant',
    paths: ['/admin/logistik/pembelian'],
  },
  {
    key: 'logistik_persediaan',
    label: 'Pengadaan & Logistik — Persediaan & Kartu Stok',
    description: 'Pantau stok gudang, kekurangan kontrak, kedaluwarsa, kartu stok permanen, dan stock opname.',
    group: 'Pengadaan & Logistik',
    level: 'tenant',
    paths: ['/admin/logistik/persediaan'],
  },
  {
    key: 'logistik_penyerahan',
    label: 'Pengadaan & Logistik — Penyerahan Paket (BAST)',
    description: 'Packing paket, buat batch Surat Jalan Kolektor, cetak BAST, unggah foto serah terima, & potong stok.',
    group: 'Pengadaan & Logistik',
    level: 'tenant',
    paths: ['/admin/logistik/penyerahan'],
  },
  {
    key: 'cicilan',
    label: 'Kartu Cicilan & Piutang Macet',
    description: 'Pantau jadwal angsuran, input pembayaran manual, dan keringanan denda.',
    group: 'Keuangan & Penagihan',
    level: 'tenant',
    paths: ['/admin/cicilan'],
  },
  {
    key: 'verifikasi_setoran',
    label: 'Verifikasi (Setoran)',
    description: 'Setujui, tolak, atau koreksi setoran kolektor & unggahan bukti bayar.',
    group: 'Keuangan & Penagihan',
    level: 'tenant',
    paths: ['/admin/verifikasi-setoran'],
  },
  {
    key: 'reward',
    label: 'Reward & Pencairan',
    description: 'Pantau buku besar komisi kolektor dan proses persetujuan/transfer pencairan.',
    group: 'Keuangan & Penagihan',
    level: 'tenant',
    paths: ['/admin/reward'],
  },
  {
    key: 'laporan',
    label: 'Laporan & Analitik',
    description: 'Laporan performa usaha, grafik bulanan, top kolektor, dan kebutuhan pengadaan.',
    group: 'Laporan & Komunikasi',
    level: 'tenant',
    paths: ['/admin/laporan'],
  },
  {
    key: 'pesan',
    label: 'Pesan & Notifikasi',
    description: 'Pusat pesan realtime antar Super Admin, Tenant, dan Kolektor.',
    group: 'Laporan & Komunikasi',
    level: 'tenant',
    paths: ['/admin/pesan'],
  },
  {
    key: 'pengaturan',
    label: 'Pengaturan Sistem',
    description: 'Atur periode aktif, daftar bank, denda keterlambatan, tarif reward, dan template WA.',
    group: 'Pengaturan & Hak Akses',
    level: 'tenant',
    paths: ['/admin/pengaturan'],
  },
  {
    key: 'user_role_roles',
    label: 'User & Role — Role & Permission',
    description: 'Buat dan atur template role berdasarkan level Tenant & Kolektor.',
    group: 'Pengaturan & Hak Akses',
    level: 'tenant',
    paths: ['/admin/user-role/roles'],
  },
  {
    key: 'user_role_users',
    label: 'User & Role — Manajemen User',
    description: 'Kelola akun pengguna, tautkan tenant/kolektor, dan atur CRUD halaman semua menu.',
    group: 'Pengaturan & Hak Akses',
    level: 'tenant',
    paths: ['/admin/user-role/users'],
  },
  {
    key: 'tenant',
    label: 'Tenant & Undangan (Platform)',
    description: 'Khusus Super Admin: kelola grup usaha multi-tenant dan undangan lintas tenant.',
    group: 'Pengaturan & Hak Akses',
    level: 'tenant',
    paths: ['/admin/tenant'],
    superAdminOnly: true,
  },

  // === LEVEL KOLEKTOR (MOBILE PWA) ===
  {
    key: 'kolektor_beranda',
    label: 'Mobile: Beranda Kolektor',
    description: 'Ringkasan setoran hari ini, status tagihan binaan, dan tombol cepat mobile.',
    group: 'Mobile PWA Kolektor',
    level: 'collector',
    paths: ['/kolektor'],
  },
  {
    key: 'kolektor_konsumen',
    label: 'Mobile: Konsumen & Kontrak Baru',
    description: 'Lihat konsumen binaan, jadwal cicilan, dan daftarkan kontrak baru di lapangan.',
    group: 'Mobile PWA Kolektor',
    level: 'collector',
    paths: ['/kolektor/konsumen', '/kolektor/kontrak'],
  },
  {
    key: 'kolektor_setoran',
    label: 'Mobile: Input & Riwayat Setoran',
    description: 'Catat setoran konsumen + unggah bukti bayar dan pantau status verifikasi.',
    group: 'Mobile PWA Kolektor',
    level: 'collector',
    paths: ['/kolektor/setoran'],
  },
  {
    key: 'kolektor_penyerahan',
    label: 'Mobile: Penyerahan Paket Konsumen',
    description: 'Konfirmasi serah terima paket ke konsumen binaan + unggah foto bukti & lokasi BAST.',
    group: 'Mobile PWA Kolektor',
    level: 'collector',
    paths: ['/kolektor/penyerahan'],
  },
  {
    key: 'kolektor_reward',
    label: 'Mobile: Saldo & Pencairan Reward',
    description: 'Lihat mutasi komisi pribadi dan ajukan pencairan saldo reward ke rekening.',
    group: 'Mobile PWA Kolektor',
    level: 'collector',
    paths: ['/kolektor/reward'],
  },
  {
    key: 'kolektor_profil',
    label: 'Mobile: Profil & Akun Kolektor',
    description: 'Lihat data akun kolektor, rekening pencairan, dan pengaturan profil pribadi.',
    group: 'Mobile PWA Kolektor',
    level: 'collector',
    paths: ['/kolektor/profil'],
  },
];

export const EMPTY_CRUD: MenuCrud = {
  view: false,
  create: false,
  update: false,
  delete: false,
};

export const FULL_CRUD: MenuCrud = {
  view: true,
  create: true,
  update: true,
  delete: true,
};

export const READ_ONLY_CRUD: MenuCrud = {
  view: true,
  create: false,
  update: false,
  delete: false,
};

export function createEmptyMatrix(): PermissionMatrix {
  const matrix = {} as PermissionMatrix;
  for (const m of APP_MENUS) {
    matrix[m.key] = { ...EMPTY_CRUD };
  }
  return matrix;
}

export function createFullMatrix(options?: {
  level?: RoleLevel;
  includeSuperAdmin?: boolean;
}): PermissionMatrix {
  const matrix = createEmptyMatrix();
  for (const m of APP_MENUS) {
    if (options?.level && m.level !== options.level) continue;
    if (m.superAdminOnly && !options?.includeSuperAdmin) continue;
    matrix[m.key] = { ...FULL_CRUD };
  }
  return matrix;
}

export function createReadOnlyMatrix(options?: {
  level?: RoleLevel;
  includeSuperAdmin?: boolean;
}): PermissionMatrix {
  const matrix = createEmptyMatrix();
  for (const m of APP_MENUS) {
    if (options?.level && m.level !== options.level) continue;
    if (m.superAdminOnly && !options?.includeSuperAdmin) continue;
    matrix[m.key] = { ...READ_ONLY_CRUD };
  }
  return matrix;
}

export function defaultPermissionsForBaseRole(role: UserRole): PermissionMatrix {
  if (role === 'super_admin') {
    return createFullMatrix({ includeSuperAdmin: true });
  }
  if (role === 'owner') {
    return createFullMatrix({ level: 'tenant', includeSuperAdmin: false });
  }
  if (role === 'admin') {
    const m = createEmptyMatrix();
    for (const def of APP_MENUS) {
      if (def.level !== 'tenant' || def.superAdminOnly) continue;
      if (def.key === 'laporan') {
        m[def.key] = { view: true, create: false, update: false, delete: false };
      } else if (def.key === 'pengaturan') {
        m[def.key] = { view: true, create: false, update: true, delete: false };
      } else {
        m[def.key] = { view: true, create: true, update: true, delete: false };
      }
    }
    return m;
  }
  // collector
  const m = createEmptyMatrix();
  m.kolektor_beranda = { view: true, create: false, update: false, delete: false };
  m.kolektor_konsumen = { view: true, create: true, update: true, delete: false };
  m.kolektor_setoran = { view: true, create: true, update: false, delete: false };
  m.kolektor_penyerahan = { view: true, create: true, update: true, delete: false };
  m.kolektor_reward = { view: true, create: true, update: false, delete: false };
  m.kolektor_profil = { view: true, create: false, update: true, delete: false };
  return m;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

/**
 * Menormalkan JSONB mentah dari database ke PermissionMatrix yang aman & lengkap.
 */
export function parsePermissionMatrix(
  raw: Json | Record<string, unknown> | null | undefined,
  fallback?: PermissionMatrix
): PermissionMatrix {
  const base = fallback ? cloneMatrix(fallback) : createEmptyMatrix();
  if (!isPlainRecord(raw)) return base;

  for (const def of APP_MENUS) {
    const entry = raw[def.key];
    if (!isPlainRecord(entry)) continue;
    const view = Boolean(entry.view);
    const create = view && Boolean(entry.create);
    const update = view && Boolean(entry.update);
    const del = view && Boolean(entry.delete);
    base[def.key] = { view, create, update, delete: del };
  }
  return base;
}

export function cloneMatrix(m: PermissionMatrix): PermissionMatrix {
  const out = {} as PermissionMatrix;
  for (const def of APP_MENUS) {
    out[def.key] = { ...(m[def.key] ?? EMPTY_CRUD) };
  }
  return out;
}

/**
 * Mengubah 1 sel CRUD secara konsisten:
 * - Menyalakan create/update/delete otomatis menyalakan view.
 * - Mematikan view otomatis mematikan create/update/delete.
 */
export function toggleMatrixCell(
  matrix: PermissionMatrix,
  menuKey: AppMenuKey,
  action: CrudAction,
  nextValue?: boolean
): PermissionMatrix {
  const next = cloneMatrix(matrix);
  const curr = next[menuKey];
  const val = nextValue !== undefined ? nextValue : !curr[action];

  if (action === 'view') {
    next[menuKey] = val
      ? { ...curr, view: true }
      : { view: false, create: false, update: false, delete: false };
  } else {
    next[menuKey] = {
      ...curr,
      [action]: val,
      view: val ? true : curr.view,
    };
  }
  return next;
}

/**
 * Menghitung matriks hak akses efektif user dengan prioritas:
 * 1. super_admin -> selalu full CRUD semua menu (tidak bisa mengunci diri sendiri)
 * 2. defaultPermissionsForBaseRole(role)
 * 3. customRolePermissions (jika user terhubung ke app_roles)
 * 4. userOverridePermissions (jika diatur khusus di Manajemen User)
 * + Hard guard: collector tidak pernah mendapat izin menu level tenant/admin.
 */
export function resolveEffectivePermissions(
  role: UserRole,
  customRolePermissions?: Json | null,
  userOverridePermissions?: Json | null
): PermissionMatrix {
  if (role === 'super_admin') {
    return createFullMatrix({ includeSuperAdmin: true });
  }

  let resolved = defaultPermissionsForBaseRole(role);
  if (customRolePermissions && isPlainRecord(customRolePermissions) && Object.keys(customRolePermissions).length > 0) {
    resolved = parsePermissionMatrix(customRolePermissions, createEmptyMatrix());
  }
  if (userOverridePermissions && isPlainRecord(userOverridePermissions) && Object.keys(userOverridePermissions).length > 0) {
    resolved = parsePermissionMatrix(userOverridePermissions, resolved);
  }

  // Hard security invariant: collector tidak boleh akses menu level tenant; non-super_admin tidak boleh akses menu superAdminOnly
  for (const def of APP_MENUS) {
    if (role === 'collector' && def.level !== 'collector') {
      resolved[def.key] = { ...EMPTY_CRUD };
    }
    if (role !== 'collector' && def.superAdminOnly) {
      resolved[def.key] = { ...EMPTY_CRUD };
    }
  }

  return resolved;
}

/**
 * Menyimpan hanya menu relevan sesuai level agar JSONB di DB tetap ringkas & bersih.
 */
export function serializePermissionsForLevel(
  matrix: PermissionMatrix,
  level: RoleLevel,
  includeSuperAdmin = false
): Record<string, MenuCrud> {
  const out: Record<string, MenuCrud> = {};
  for (const def of APP_MENUS) {
    if (def.level !== level) continue;
    if (def.superAdminOnly && !includeSuperAdmin) continue;
    const c = matrix[def.key] ?? EMPTY_CRUD;
    out[def.key] = {
      view: Boolean(c.view),
      create: Boolean(c.view && c.create),
      update: Boolean(c.view && c.update),
      delete: Boolean(c.view && c.delete),
    };
  }
  return out;
}

export function getMenusForLevel(level: RoleLevel, includeSuperAdmin = false): AppMenuDefinition[] {
  return APP_MENUS.filter((m) => m.level === level && (!m.superAdminOnly || includeSuperAdmin));
}

export function getMenuKeyForPath(pathname: string): AppMenuKey | null {
  if (!pathname) return null;
  // Cek rute paling spesifik lebih dahulu (path terpanjang)
  const candidates = APP_MENUS.flatMap((m) =>
    m.paths.map((p) => ({ key: m.key, path: p }))
  ).sort((a, b) => b.path.length - a.path.length);

  for (const c of candidates) {
    if (pathname === c.path || pathname.startsWith(`${c.path}/`)) {
      return c.key;
    }
  }
  return null;
}

export function canPerformAction(
  matrix: PermissionMatrix | null | undefined,
  menuKey: AppMenuKey,
  action: CrudAction = 'view'
): boolean {
  if (!matrix) return false;
  return Boolean(matrix[menuKey]?.[action]);
}

export function summarizePermissions(
  matrix: PermissionMatrix,
  level: RoleLevel,
  includeSuperAdmin = false
): {
  totalMenus: number;
  viewable: number;
  creatable: number;
  updatable: number;
  deletable: number;
} {
  const menus = getMenusForLevel(level, includeSuperAdmin);
  let viewable = 0;
  let creatable = 0;
  let updatable = 0;
  let deletable = 0;
  for (const m of menus) {
    const c = matrix[m.key];
    if (c?.view) viewable++;
    if (c?.create) creatable++;
    if (c?.update) updatable++;
    if (c?.delete) deletable++;
  }
  return { totalMenus: menus.length, viewable, creatable, updatable, deletable };
}
