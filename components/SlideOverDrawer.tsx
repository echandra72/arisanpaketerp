'use client';

import * as React from 'react';
import { X } from 'lucide-react';

/**
 * Panel Slide-Over Mengambang dari sisi kanan layar.
 * Membuat DataTable utama selalu mendapat 100% lebar layar monitor tanpa terpotong split-view.
 */
export function SlideOverDrawer({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'max-w-[420px]',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: React.ReactNode;
  widthClass?: string;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className={`relative flex h-full w-full ${widthClass} flex-col bg-white shadow-2xl border-l border-slate-200`}
      >
        {/* Header Berwarna Seragam Royal Blue */}
        <div className="flex items-start justify-between gap-3 bg-gradient-to-r from-blue-600 to-blue-700 px-5 py-4 text-white shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold leading-snug text-white">{title}</h2>
            {subtitle && <div className="mt-0.5 text-xs text-blue-100">{subtitle}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel"
            className="rounded-lg p-1 text-blue-100 hover:bg-white/15 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">{children}</div>
      </aside>
    </div>
  );
}
