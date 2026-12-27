import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { generateUuid } from '@/lib/format';

export const PROOF_BUCKET = 'payment-proofs';
export const MAX_PROOF_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB sesuai konfigurasi bucket DB
export const ALLOWED_PROOF_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

const EXT_TO_IMAGE_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export interface CompressProofResult {
  file: File;
  originalSize: number;
  compressedSize: number;
  wasCompressed: boolean;
}

function normalizeMimeType(file: File): string {
  const raw = (file.type || '').toLowerCase().trim();
  if (raw === 'image/jpg') return 'image/jpeg';
  if (raw) return raw;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'pdf') return 'application/pdf';
  return EXT_TO_IMAGE_MIME[ext] ?? '';
}

function isLikelyImageFile(file: File): boolean {
  const mime = normalizeMimeType(file);
  if (mime.startsWith('image/')) return true;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'bmp'].includes(ext);
}

async function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Browser gagal mengonversi gambar ke JPEG.'));
      },
      'image/jpeg',
      quality
    );
  });
}

async function decodeImageSource(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  // createImageBitmap otomatis menghormati orientasi EXIF foto kamera HP
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Lanjut fallback Image element
    }
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Format gambar tidak dapat dibaca browser. Gunakan foto JPG, PNG, atau WebP.'));
    };
    img.src = objectUrl;
  });
}

/**
 * Kompresi foto otomatis di browser HP/desktop menggunakan Canvas.
 * Foto kamera 8–12 MB otomatis diperkecil proporsional (maks 1600px) & dikompres menjadi ~200–400 KB JPEG
 * agar upload di lapangan jauh lebih cepat dan tidak pernah gagal karena batas ukuran 5 MB.
 * File PDF dilewatkan tanpa perubahan.
 */
export async function compressProofImageIfNeeded(
  file: File,
  options?: {
    maxDimension?: number;
    targetMaxBytes?: number;
  }
): Promise<CompressProofResult> {
  const originalSize = file.size;
  const normalizedMime = normalizeMimeType(file);

  // PDF tidak dikompres
  if (normalizedMime === 'application/pdf') {
    return {
      file,
      originalSize,
      compressedSize: originalSize,
      wasCompressed: false,
    };
  }

  // Non-browser atau bukan gambar
  if (typeof document === 'undefined' || !isLikelyImageFile(file)) {
    return {
      file,
      originalSize,
      compressedSize: originalSize,
      wasCompressed: false,
    };
  }

  const maxDimension = options?.maxDimension ?? 1600;
  const targetMaxBytes = options?.targetMaxBytes ?? 400 * 1024; // target ~200–400 KB

  const isAlreadySupported = ALLOWED_PROOF_MIME_TYPES.includes(
    normalizedMime as (typeof ALLOWED_PROOF_MIME_TYPES)[number]
  );

  // Jika sudah sangat kecil (<= 350 KB) dan format sudah valid, cek dimensi atau langsung loloskan
  if (isAlreadySupported && originalSize <= 350 * 1024) {
    const normalizedFile =
      file.type === normalizedMime
        ? file
        : new File([file], file.name, { type: normalizedMime, lastModified: file.lastModified });
    return {
      file: normalizedFile,
      originalSize,
      compressedSize: normalizedFile.size,
      wasCompressed: false,
    };
  }

  const decoded = await decodeImageSource(file);
  try {
    let targetW = decoded.width;
    let targetH = decoded.height;

    if (targetW > maxDimension || targetH > maxDimension) {
      const ratio = Math.min(maxDimension / targetW, maxDimension / targetH);
      targetW = Math.max(1, Math.round(targetW * ratio));
      targetH = Math.max(1, Math.round(targetH * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Kanvas kompresi gambar tidak tersedia di browser ini.');
    }

    // Isi latar putih agar gambar transparan (PNG) tidak menjadi hitam saat dikonversi ke JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(decoded.source, 0, 0, targetW, targetH);

    const qualities = [0.82, 0.72, 0.62, 0.52, 0.42];
    let bestBlob = await canvasToJpegBlob(canvas, qualities[0]);

    for (let i = 1; i < qualities.length && bestBlob.size > targetMaxBytes; i += 1) {
      bestBlob = await canvasToJpegBlob(canvas, qualities[i]);
    }

    // Jika masih > 480 KB (mis. foto tekstur super padat), perkecil dimensi sekali lagi ke 1200px
    if (bestBlob.size > 480 * 1024 && Math.max(targetW, targetH) > 1200) {
      const ratio2 = 1200 / Math.max(targetW, targetH);
      canvas.width = Math.max(1, Math.round(targetW * ratio2));
      canvas.height = Math.max(1, Math.round(targetH * ratio2));
      const ctx2 = canvas.getContext('2d');
      if (ctx2) {
        ctx2.fillStyle = '#FFFFFF';
        ctx2.fillRect(0, 0, canvas.width, canvas.height);
        ctx2.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
        bestBlob = await canvasToJpegBlob(canvas, 0.72);
      }
    }

    const baseName = file.name.replace(/\.[^/.]+$/, '') || 'bukti-foto';
    const compressedFile = new File([bestBlob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });

    // Jika file asli sudah valid & lebih kecil dari hasil kompresi, pakai file asli
    if (isAlreadySupported && originalSize <= MAX_PROOF_SIZE_BYTES && originalSize <= compressedFile.size) {
      const normalizedFile =
        file.type === normalizedMime
          ? file
          : new File([file], file.name, { type: normalizedMime, lastModified: file.lastModified });
      return {
        file: normalizedFile,
        originalSize,
        compressedSize: normalizedFile.size,
        wasCompressed: false,
      };
    }

    return {
      file: compressedFile,
      originalSize,
      compressedSize: compressedFile.size,
      wasCompressed: true,
    };
  } finally {
    decoded.cleanup();
  }
}

export function validateProofFile(file: File): string | null {
  const mime = normalizeMimeType(file);
  if (!ALLOWED_PROOF_MIME_TYPES.includes(mime as (typeof ALLOWED_PROOF_MIME_TYPES)[number])) {
    return 'Format file tidak didukung. Gunakan foto JPG, PNG, WebP, atau dokumen PDF.';
  }
  if (file.size > MAX_PROOF_SIZE_BYTES) {
    return 'Ukuran file melebihi batas maksimal 5 MB.';
  }
  return null;
}

/**
 * Upload bukti transfer ke bucket privat 'payment-proofs'.
 * Otomatis mengompres foto kamera besar menjadi ~200–400 KB JPEG sebelum upload.
 * Konvensi path WAJIB sesuai RLS Storage: <tenant_id>/<collector_id>/<uuid>.<ext>
 */
export async function uploadProofFile(
  supabase: SupabaseClient<Database>,
  tenantId: string,
  collectorId: string,
  file: File,
  prefix?: string
): Promise<string> {
  const prepared = await compressProofImageIfNeeded(file);
  const readyFile = prepared.file;
  const validationError = validateProofFile(readyFile);
  if (validationError) {
    throw new Error(validationError);
  }

  const mime = normalizeMimeType(readyFile);
  const ext = MIME_TO_EXT[mime] ?? readyFile.name.split('.').pop()?.toLowerCase() ?? 'jpg';
  const safePrefix = prefix ? `${prefix.replace(/[^a-zA-Z0-9_-]/g, '')}-` : '';
  const path = `${tenantId}/${collectorId}/${safePrefix}${generateUuid()}.${ext}`;

  const { error } = await supabase.storage
    .from(PROOF_BUCKET)
    .upload(path, readyFile, {
      upsert: false,
      contentType: mime || readyFile.type,
    });

  if (error) {
    throw new Error(`Gagal mengunggah bukti transfer: ${error.message}`);
  }

  return path;
}

/**
 * Ambil Signed URL sementara (default 60 detik) untuk melihat bukti di bucket privat.
 * JANGAN pernah menggunakan getPublicUrl untuk bucket privat.
 */
export async function getSignedProofUrl(
  supabase: SupabaseClient<Database>,
  path: string,
  expiresInSeconds = 60
): Promise<string> {
  const { data, error } = await supabase.storage
    .from(PROOF_BUCKET)
    .createSignedUrl(path, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new Error(`Gagal membuat tautan bukti transfer: ${error?.message ?? 'URL tidak tersedia'}`);
  }

  return data.signedUrl;
}

// ============================================================================
// PRODUCT IMAGES — Bucket privat 'product-images' (maks 3 MB, JPG/PNG/WebP)
// ============================================================================
export const PRODUCT_IMAGE_BUCKET = 'product-images';
export const MAX_PRODUCT_IMAGE_SIZE_BYTES = 3 * 1024 * 1024; // 3 MB
export const ALLOWED_PRODUCT_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export function validateProductImageFile(file: File): string | null {
  if (
    !ALLOWED_PRODUCT_IMAGE_MIME_TYPES.includes(
      file.type as (typeof ALLOWED_PRODUCT_IMAGE_MIME_TYPES)[number]
    )
  ) {
    return 'Format gambar tidak didukung. Gunakan JPG, PNG, atau WebP.';
  }
  if (file.size > MAX_PRODUCT_IMAGE_SIZE_BYTES) {
    return 'Ukuran gambar melebihi batas maksimal 3 MB.';
  }
  return null;
}

/**
 * Upload gambar barang ke bucket privat 'product-images'.
 * Konvensi path WAJIB sesuai RLS Storage: <tenant_id>/<sku-atau-prefix>-<uuid>.<ext>
 */
export async function uploadProductImage(
  supabase: SupabaseClient<Database>,
  tenantId: string,
  file: File,
  skuHint?: string
): Promise<string> {
  const validationError = validateProductImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const ext = MIME_TO_EXT[file.type] ?? file.name.split('.').pop()?.toLowerCase() ?? 'jpg';
  const safePrefix = skuHint ? `${skuHint.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase()}-` : 'prod-';
  const path = `${tenantId}/${safePrefix}${generateUuid()}.${ext}`;

  const { error } = await supabase.storage
    .from(PRODUCT_IMAGE_BUCKET)
    .upload(path, file, {
      upsert: false,
      contentType: file.type,
    });

  if (error) {
    throw new Error(`Gagal mengunggah gambar barang: ${error.message}`);
  }

  return path;
}

/**
 * Buat batch Signed URL sementara untuk daftar gambar barang (1 request untuk banyak thumbnail).
 */
export async function getSignedProductImageUrls(
  supabase: SupabaseClient<Database>,
  paths: (string | null | undefined)[],
  expiresInSeconds = 600
): Promise<Map<string, string>> {
  const unique = Array.from(
    new Set(paths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0))
  );
  const result = new Map<string, string>();
  if (unique.length === 0) return result;

  const { data, error } = await supabase.storage
    .from(PRODUCT_IMAGE_BUCKET)
    .createSignedUrls(unique, expiresInSeconds);

  if (error || !data) {
    return result;
  }

  for (const row of data) {
    if (row.path && row.signedUrl) {
      result.set(row.path, row.signedUrl);
    }
  }
  return result;
}

/**
 * Hapus file gambar lama dari bucket privat 'product-images' (best-effort).
 */
export async function deleteProductImage(
  supabase: SupabaseClient<Database>,
  path: string | null | undefined
): Promise<void> {
  if (!path) return;
  await supabase.storage.from(PRODUCT_IMAGE_BUCKET).remove([path]);
}

// ============================================================================
// LOGISTICS PROOFS — Bucket privat 'logistics-proofs' (Nota PO & Foto BAST)
// Konvensi path WAJIB sesuai RLS Storage:
//   - Nota Supplier/PO: <tenant_id>/po/<prefix>-<uuid>.<ext>  (Admin/Owner/Super Admin)
//   - Foto BAST Paket : <tenant_id>/bast/<prefix>-<uuid>.<ext> (Admin + Kolektor tenant tsb)
// ============================================================================
export const LOGISTICS_PROOF_BUCKET = 'logistics-proofs';

export async function uploadLogisticsProof(
  supabase: SupabaseClient<Database>,
  tenantId: string,
  subfolder: 'po' | 'bast',
  file: File,
  prefix?: string
): Promise<string> {
  const prepared = await compressProofImageIfNeeded(file);
  const readyFile = prepared.file;
  const validationError = validateProofFile(readyFile);
  if (validationError) {
    throw new Error(validationError);
  }

  const mime = normalizeMimeType(readyFile);
  const ext = MIME_TO_EXT[mime] ?? readyFile.name.split('.').pop()?.toLowerCase() ?? 'jpg';
  const safePrefix = prefix ? `${prefix.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase()}-` : `${subfolder}-`;
  const path = `${tenantId}/${subfolder}/${safePrefix}${generateUuid()}.${ext}`;

  const { error } = await supabase.storage
    .from(LOGISTICS_PROOF_BUCKET)
    .upload(path, readyFile, {
      upsert: false,
      contentType: mime || readyFile.type,
    });

  if (error) {
    throw new Error(`Gagal mengunggah bukti logistik: ${error.message}`);
  }

  return path;
}

export async function getSignedLogisticsProofUrl(
  supabase: SupabaseClient<Database>,
  path: string,
  expiresInSeconds = 120
): Promise<string> {
  const { data, error } = await supabase.storage
    .from(LOGISTICS_PROOF_BUCKET)
    .createSignedUrl(path, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new Error(`Gagal membuka bukti logistik: ${error?.message ?? 'URL tidak tersedia'}`);
  }

  return data.signedUrl;
}
