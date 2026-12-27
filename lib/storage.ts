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

export function validateProofFile(file: File): string | null {
  if (!ALLOWED_PROOF_MIME_TYPES.includes(file.type as (typeof ALLOWED_PROOF_MIME_TYPES)[number])) {
    return 'Format file tidak didukung. Gunakan JPG, PNG, WebP, atau PDF.';
  }
  if (file.size > MAX_PROOF_SIZE_BYTES) {
    return 'Ukuran file melebihi batas maksimal 5 MB.';
  }
  return null;
}

/**
 * Upload bukti transfer ke bucket privat 'payment-proofs'.
 * Konvensi path WAJIB sesuai RLS Storage: <tenant_id>/<collector_id>/<uuid>.<ext>
 */
export async function uploadProofFile(
  supabase: SupabaseClient<Database>,
  tenantId: string,
  collectorId: string,
  file: File,
  prefix?: string
): Promise<string> {
  const validationError = validateProofFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const ext = MIME_TO_EXT[file.type] ?? file.name.split('.').pop()?.toLowerCase() ?? 'jpg';
  const safePrefix = prefix ? `${prefix.replace(/[^a-zA-Z0-9_-]/g, '')}-` : '';
  const path = `${tenantId}/${collectorId}/${safePrefix}${generateUuid()}.${ext}`;

  const { error } = await supabase.storage
    .from(PROOF_BUCKET)
    .upload(path, file, {
      upsert: false,
      contentType: file.type,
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
  const validationError = validateProofFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const ext = MIME_TO_EXT[file.type] ?? file.name.split('.').pop()?.toLowerCase() ?? 'jpg';
  const safePrefix = prefix ? `${prefix.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase()}-` : `${subfolder}-`;
  const path = `${tenantId}/${subfolder}/${safePrefix}${generateUuid()}.${ext}`;

  const { error } = await supabase.storage
    .from(LOGISTICS_PROOF_BUCKET)
    .upload(path, file, {
      upsert: false,
      contentType: file.type,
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
