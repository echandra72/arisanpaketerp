'use client';

import * as React from 'react';
import { Camera, CheckCircle2, FileText, ImagePlus, Loader2, Sparkles, Trash2 } from 'lucide-react';
import { compressProofImageIfNeeded, validateProofFile } from '@/lib/storage';

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function ProofUploader({
  file,
  onChange,
  required = false,
  label = 'Foto Bukti Transfer / Kwitansi',
  error,
  acceptPdf = true,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
  required?: boolean;
  label?: string;
  error?: string;
  acceptPdf?: boolean;
}) {
  const cameraInputRef = React.useRef<HTMLInputElement>(null);
  const galleryInputRef = React.useRef<HTMLInputElement>(null);
  const [localError, setLocalError] = React.useState<string | null>(null);
  const [compressing, setCompressing] = React.useState(false);
  const [compressionMeta, setCompressionMeta] = React.useState<{
    originalSize: number;
    compressedSize: number;
    wasCompressed: boolean;
  } | null>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      setCompressionMeta(null);
      return;
    }
    if (!file.type.startsWith('image/')) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const handleSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const picked = inputEl.files?.[0] ?? null;
    // Reset value agar bisa ambil ulang / pilih ulang file dengan nama sama
    inputEl.value = '';

    if (!picked) return;

    setLocalError(null);
    setCompressing(true);
    try {
      const result = await compressProofImageIfNeeded(picked);
      const validationErr = validateProofFile(result.file);
      if (validationErr) {
        setLocalError(validationErr);
        setCompressionMeta(null);
        onChange(null);
        return;
      }
      setCompressionMeta({
        originalSize: result.originalSize,
        compressedSize: result.compressedSize,
        wasCompressed: result.wasCompressed,
      });
      onChange(result.file);
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'Gagal memproses foto. Pastikan format JPG, PNG, WebP, atau PDF.'
      );
      setCompressionMeta(null);
      onChange(null);
    } finally {
      setCompressing(false);
    }
  };

  const clearFile = () => {
    onChange(null);
    setLocalError(null);
    setCompressionMeta(null);
    if (cameraInputRef.current) cameraInputRef.current.value = '';
    if (galleryInputRef.current) galleryInputRef.current.value = '';
  };

  const errMsg = error ?? localError;
  const galleryAccept = acceptPdf
    ? 'image/jpeg,image/png,image/webp,image/*,application/pdf'
    : 'image/jpeg,image/png,image/webp,image/*';

  return (
    <div className="space-y-1.5">
      {label && (
        <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
          {label}
          {required && <span className="text-rose-500 ml-0.5">*</span>}
        </label>
      )}

      {/* Input khusus Kamera Belakang HP (capture="environment") */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleSelect}
        className="sr-only"
        tabIndex={-1}
      />

      {/* Input khusus Galeri / File Manager */}
      <input
        ref={galleryInputRef}
        type="file"
        accept={galleryAccept}
        onChange={handleSelect}
        className="sr-only"
        tabIndex={-1}
      />

      {compressing ? (
        <div className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-blue-300 bg-blue-50/40 px-4 py-6 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
          <div>
            <p className="text-sm font-semibold text-blue-900">Mengompres foto otomatis...</p>
            <p className="text-xs text-blue-700/80 mt-0.5">
              Memperkecil ukuran agar upload di lapangan cepat &amp; ringan
            </p>
          </div>
        </div>
      ) : !file ? (
        <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-4 space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-4 text-center transition-all hover:border-blue-500 hover:bg-blue-100/70 active:scale-[0.98] cursor-pointer"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-xs">
                <Camera className="h-5 w-5" />
              </span>
              <span className="text-xs font-bold text-blue-900">Ambil Kamera</span>
              <span className="text-[10.5px] text-blue-700/80">Foto langsung di HP</span>
            </button>

            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-4 text-center transition-all hover:border-blue-400 hover:bg-blue-50/40 active:scale-[0.98] cursor-pointer"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-slate-700 border border-slate-200 shadow-2xs">
                <ImagePlus className="h-5 w-5 text-blue-600" />
              </span>
              <span className="text-xs font-bold text-slate-800">Pilih Galeri</span>
              <span className="text-[10.5px] text-slate-500">
                {acceptPdf ? 'Foto / PDF tersimpan' : 'Foto dari galeri'}
              </span>
            </button>
          </div>

          <p className="flex items-center justify-center gap-1 text-center text-[11px] text-slate-500">
            <Sparkles className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span>
              Foto kamera besar (8–12 MB) otomatis dikompres rapi menjadi ~200–400 KB JPEG
            </span>
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/20 p-3.5">
          <div className="flex items-start gap-3.5">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Pratinjau bukti"
                className="h-20 w-16 rounded-xl object-cover border border-slate-200 shrink-0 shadow-2xs bg-white"
              />
            ) : (
              <div className="flex h-20 w-16 items-center justify-center rounded-xl bg-slate-100 text-slate-500 shrink-0">
                <FileText className="h-6 w-6" />
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span className="truncate">{file.name}</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                <span className="font-mono font-bold text-emerald-700">
                  {formatBytes(file.size)}
                </span>
                {compressionMeta?.wasCompressed && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-800">
                    <Sparkles className="h-3 w-3" />
                    Dikompres dari {formatBytes(compressionMeta.originalSize)}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 cursor-pointer"
                >
                  <Camera className="h-3 w-3" />
                  Foto Ulang
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <ImagePlus className="h-3 w-3" />
                  Ganti Galeri
                </button>
                <button
                  type="button"
                  onClick={clearFile}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  Hapus
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {errMsg && <p className="text-xs font-medium text-rose-600">{errMsg}</p>}
    </div>
  );
}
