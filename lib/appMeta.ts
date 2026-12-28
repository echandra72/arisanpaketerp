/**
 * Metadata resmi aplikasi Arisan Paket ERP — Versi Build Otomatis, Pemegang Hak Cipta & Lisensi Hak Pakai.
 * Format versi: v1.<urutan_build_commit>.<tahun_build_WIB> (diisi otomatis dari next.config.ts saat build).
 */
export const APP_MAJOR = process.env.NEXT_PUBLIC_APP_MAJOR || '1';
export const APP_BUILD_NUMBER = process.env.NEXT_PUBLIC_APP_BUILD_NUMBER || '1';
export const APP_BUILD_YEAR = process.env.NEXT_PUBLIC_APP_BUILD_YEAR || '2026';
export const APP_COMMIT_SHA = process.env.NEXT_PUBLIC_APP_COMMIT_SHA || '';
export const APP_VERSION =
  process.env.NEXT_PUBLIC_APP_VERSION ||
  `v${APP_MAJOR}.${APP_BUILD_NUMBER}.${APP_BUILD_YEAR}`;
export const APP_NAME = 'Arisan Paket ERP';
export const COPYRIGHT_START_YEAR = 2026;
const parsedBuildYear = Number.parseInt(APP_BUILD_YEAR, 10);
export const COPYRIGHT_YEAR =
  Number.isFinite(parsedBuildYear) && parsedBuildYear > COPYRIGHT_START_YEAR
    ? `${COPYRIGHT_START_YEAR}–${parsedBuildYear}`
    : String(COPYRIGHT_START_YEAR);
export const COPYRIGHT_HOLDER = 'CV. Sulut Palakat Jaya';
export const COPYRIGHT_TEXT = `© ${COPYRIGHT_YEAR} ${COPYRIGHT_HOLDER}`;

export interface TermsSection {
  number: string;
  title: string;
  points: string[];
}

export const TENANT_TERMS_SECTIONS: TermsSection[] = [
  {
    number: '1',
    title: 'Hak Cipta & Hak Pakai Terlisensi',
    points: [
      `Seluruh kode sumber, desain antarmuka, struktur basis data, dan dokumentasi ${APP_NAME} (${APP_VERSION}) merupakan hak kekayaan intelektual milik ${COPYRIGHT_HOLDER}.`,
      'Setiap Tenant yang terdaftar diberikan Hak Pakai terbatas, non-eksklusif, dan tidak dapat dipindahtangankan untuk mengelola operasional arisan & tabungan paket di lingkungan usahanya sendiri.',
      `Tenant dilarang menggandakan, menjual kembali, menyewakan akses di luar cakupan tenant resmi, atau melakukan rekayasa balik (reverse engineering) tanpa izin tertulis dari ${COPYRIGHT_HOLDER}.`,
    ],
  },
  {
    number: '2',
    title: 'Isolasi Data & Keamanan Akun Tenant',
    points: [
      'Data setiap Tenant (konsumen, kolektor, harga pokok/HPP, setoran, dan laporan) dipisahkan secara ketat melalui Row Level Security (RLS) berbasis identitas tenant.',
      'Owner dan Admin Tenant bertanggung jawab penuh atas pemberian peran (Role), hak akses CRUD menu, serta penonaktifan akun staf atau kolektor yang sudah tidak aktif.',
      'Kerahasiaan kredensial login (email & kata sandi) menjadi tanggung jawab penuh masing-masing pemegang akun.',
    ],
  },
  {
    number: '3',
    title: 'Tanggung Jawab Operasional, Keuangan & Audit',
    points: [
      'Seluruh perhitungan harga paket, HPP terkunci, verifikasi setoran, keringanan denda, perubahan jadwal cicilan, dan pencairan reward dicatat secara auditable di buku besar sistem.',
      'Tenant bertanggung jawab penuh atas kebenaran verifikasi bukti transfer/QRIS, kecukupan stok barang paket, serta pemenuhan penyerahan paket kepada konsumen sesuai jadwal perjanjian.',
      `${COPYRIGHT_HOLDER} berperan sebagai penyedia platform teknologi dan tidak bertanggung jawab atas perselisihan transaksi finansial langsung antara Tenant, Kolektor, dan Konsumen.`,
    ],
  },
  {
    number: '4',
    title: 'Pemeliharaan & Pembaruan Sistem',
    points: [
      `${COPYRIGHT_HOLDER} berhak melakukan pembaruan versi, peningkatan keamanan, dan pemeliharaan berkala demi menjaga keandalan layanan.`,
      'Dengan terus menggunakan aplikasi ini, Owner dan Admin Tenant menyatakan telah membaca, memahami, dan menyetujui seluruh Syarat & Ketentuan yang berlaku.',
    ],
  },
];

export const COLLECTOR_TERMS_SECTIONS: TermsSection[] = [
  {
    number: '1',
    title: 'Status Akses & Hak Pakai Mobile Kolektor',
    points: [
      `Akses Mobile PWA Kolektor pada ${APP_NAME} (${APP_VERSION}) diberikan di bawah Hak Pakai Tenant tempat Kolektor bernaung, dengan hak cipta perangkat lunak tetap milik ${COPYRIGHT_HOLDER}.`,
      'Akun login Kolektor bersifat pribadi (1 personil = 1 data kolektor) dan dilarang dipinjamkan atau dibagikan kepada pihak lain.',
    ],
  },
  {
    number: '2',
    title: 'Kejujuran Pencatatan Setoran & Bukti Pembayaran',
    points: [
      'Kolektor wajib mencatat setiap setoran tunai, transfer bank, maupun QRIS secara akurat sesuai nominal sebenarnya yang diterima dari konsumen.',
      'Foto bukti transfer, QRIS, maupun kwitansi tunai yang diunggah wajib asli, jelas terbaca, dan tidak dimanipulasi. Seluruh setoran berstatus Menunggu Verifikasi hingga disetujui Admin Tenant.',
      'Kolektor wajib segera menyetorkan dana tunai yang telah ditagih kepada Admin/Owner Tenant sesuai ketentuan internal Tenant.',
    ],
  },
  {
    number: '3',
    title: 'Kerahasiaan Data Konsumen & Penyerahan Paket (BAST)',
    points: [
      'Data konsumen binaan (nama, nomor WhatsApp, alamat, dan titik koordinat GPS) hanya boleh digunakan untuk keperluan penagihan, pelayanan, dan pengantaran paket resmi Tenant.',
      'Saat penyerahan paket kepada konsumen, Kolektor wajib melengkapi Berita Acara Serah Terima (BAST) termasuk nama penerima dan dokumentasi foto/koordinat yang sah.',
    ],
  },
  {
    number: '4',
    title: 'Komisi Reward & Sanksi Pelanggaran',
    points: [
      'Komisi reward dikreditkan otomatis hanya dari setoran yang telah diverifikasi Admin sesuai tarif yang berlaku pada kontrak; apabila terjadi pembatalan/reversal setoran, saldo reward disesuaikan otomatis oleh sistem.',
      'Pelanggaran terhadap kejujuran transaksi, penyalahgunaan data konsumen, atau manipulasi bukti dapat mengakibatkan penonaktifan akun serta penahanan pencairan reward oleh Owner/Admin Tenant.',
    ],
  },
];
