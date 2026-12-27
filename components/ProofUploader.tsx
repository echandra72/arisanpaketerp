'use client';

import * as React from 'react';
import { Camera, FileText, ImagePlus } from 'lucide-react';
import { validateProofFile } from '@/lib/storage';

export function ProofUploader({
  file,
  onChange,
  required = false,
  label = 'Foto Bukti Transfer / Kwitansi',
  error,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
  required?: boolean;
  label?: string;
  error?: string;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [localError, setLocalError] = React.useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!file || !file.type.startsWith('image/')) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const handleSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] ?? null;
    if (!picked) {
      onChange(null);
      setLocalError(null);
      return;
    }
    const validationErr = validateProofFile(picked);
    if (validationErr) {
      setLocalError(validationErr);
      onChange(null);
      return;
    }
    setLocalError(null);
    onChange(picked);
  };

  const errMsg = error ?? localError;

  return (
    <div className="space-y-1.5">
      {label && (
        <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
          {label}
          {required && <span className="text-rose-500 ml-0.5">*</span>}
        </label>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        onChange={handleSelect}
        className="hidden"
      />

      {!file ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-white px-4 py-6 text-center transition-colors hover:border-blue-500 hover:bg-blue-50/30"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <ImagePlus className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-slate-800">Pilih foto atau ambil dari kamera</p>
            <p className="text-xs text-slate-500 mt-0.5">JPG, PNG, WebP, atau PDF • Maks 5 MB</p>
          </div>
        </button>
      ) : (
        <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-3.5">
          <div className="flex items-center gap-3.5">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Pratinjau bukti"
                className="h-20 w-16 rounded-xl object-cover border border-slate-200 shrink-0 shadow-2xs"
              />
            ) : (
              <div className="flex h-20 w-16 items-center justify-center rounded-xl bg-slate-100 text-slate-500 shrink-0">
                <FileText className="h-6 w-6" />
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <Camera className="h-4 w-4 text-slate-500 shrink-0" />
                <span className="truncate">{file.name}</span>
              </div>
              <p className="text-xs text-slate-500">
                Siap diunggah ({(file.size / 1024).toFixed(0)} KB) •{' '}
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="font-semibold text-blue-600 hover:underline cursor-pointer"
                >
                  Ubah Foto
                </button>
              </p>
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setLocalError(null);
                  if (inputRef.current) inputRef.current.value = '';
                }}
                className="text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
              >
                Hapus Lampiran
              </button>
            </div>
          </div>
        </div>
      )}

      {errMsg && <p className="text-xs text-rose-600">{errMsg}</p>}
    </div>
  );
}
