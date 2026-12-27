'use client';

import * as React from 'react';
import { BookOpen, X } from 'lucide-react';
import { Button } from '@/components/ui';

/**
 * Tombol header tunggal seragam untuk membuka / menutup panel Petunjuk Pemakaian.
 * Digunakan bersama <UsageGuideBanner /> dengan state default tertutup (false).
 */
export function UsageGuideToggleButton({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="md"
      onClick={onToggle}
      className={
        open
          ? 'border-blue-400 bg-blue-50 text-blue-700 hover:bg-blue-100/80'
          : undefined
      }
    >
      <BookOpen className="h-4 w-4 text-blue-600" />
      {open ? 'Tutup Petunjuk' : 'Petunjuk Pemakaian'}
    </Button>
  );
}

/**
 * Panel Petunjuk Pemakaian seragam di seluruh halaman Admin.
 * Default tersembunyi penuh saat tertutup (open = false) agar tidak ada tombol dobel
 * dan menghemat ruang vertikal layar; muncul rapi saat tombol header diklik.
 */
export function UsageGuideBanner({
  open,
  onToggle,
  title,
  summary,
  steps,
  note,
  noteLabel = 'Catatan',
}: {
  open: boolean;
  onToggle: () => void;
  title: string;
  summary: string;
  steps: React.ReactNode[];
  note?: React.ReactNode;
  noteLabel?: string;
}) {
  if (!open) return null;

  return (
    <div className="rounded-2xl border border-blue-200/80 bg-blue-50/50 shadow-2xs overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
            <BookOpen className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-blue-950 truncate">{title}</p>
            <p className="text-[11px] text-blue-800/80 truncate">{summary}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggle}
          aria-label="Tutup petunjuk pemakaian"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-blue-700 ring-1 ring-blue-200/80 hover:bg-white transition-colors cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
          <span>Tutup</span>
        </button>
      </div>

      <div className="border-t border-blue-200/70 bg-white/80 px-4 py-3.5 space-y-2.5">
        <ol className="space-y-1.5 text-xs text-slate-700 list-decimal pl-5 leading-relaxed">
          {steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
        {note && (
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-[11.5px] text-amber-900">
            <strong>{noteLabel}:</strong> {note}
          </div>
        )}
      </div>
    </div>
  );
}
