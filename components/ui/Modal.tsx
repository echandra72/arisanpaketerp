'use client';

import * as React from 'react';
import { X } from 'lucide-react';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  headerTone?: 'default' | 'primary' | 'danger';
}

const WIDTH_CLASSES: Record<NonNullable<ModalProps['maxWidth']>, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
};

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxWidth = 'lg',
  headerTone = 'primary',
}: ModalProps) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isColored = headerTone === 'primary' || headerTone === 'danger';
  const headerBgClass =
    headerTone === 'danger'
      ? 'bg-gradient-to-r from-rose-600 to-rose-700 text-white border-b border-rose-700/40'
      : headerTone === 'primary'
        ? 'bg-gradient-to-r from-blue-600 to-blue-700 text-white border-b border-blue-700/40'
        : 'border-b border-slate-100 bg-white';
  const subtitleClass =
    headerTone === 'danger'
      ? 'text-rose-100'
      : headerTone === 'primary'
        ? 'text-blue-100'
        : 'text-slate-500';
  const closeBtnClass =
    headerTone === 'danger'
      ? 'text-rose-100 hover:bg-white/15 hover:text-white'
      : headerTone === 'primary'
        ? 'text-blue-100 hover:bg-white/15 hover:text-white'
        : 'text-slate-400 hover:bg-slate-100 hover:text-slate-600';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className={`w-full ${WIDTH_CLASSES[maxWidth]} max-h-[90vh] flex flex-col rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`flex items-start justify-between gap-3 px-5 py-4 ${headerBgClass}`}>
          <div>
            <h3
              className={`text-base font-semibold ${
                isColored ? 'text-white' : 'text-slate-900'
              }`}
            >
              {title}
            </h3>
            {subtitle && (
              <p className={`text-xs mt-0.5 ${subtitleClass}`}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className={`rounded-lg p-1.5 cursor-pointer transition-colors ${closeBtnClass}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4 flex-1">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/80 px-5 py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
