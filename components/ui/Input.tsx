'use client';

import * as React from 'react';
import { Info } from 'lucide-react';

function InfoTooltipButton({ text, amber = false }: { text: string; amber?: boolean }) {
  const [open, setOpen] = React.useState(false);

  return (
    <span className="group relative inline-flex shrink-0 items-center">
      <button
        type="button"
        aria-label={text}
        aria-expanded={open}
        title={text}
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setOpen(false)}
        className={`inline-flex items-center justify-center rounded-full p-0.5 transition-colors cursor-pointer focus:outline-none ${
          amber ? 'text-amber-600 hover:text-amber-800' : 'text-blue-600 hover:text-blue-800'
        }`}
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      <span
        role="tooltip"
        className={`pointer-events-none transition-opacity absolute left-1/2 -translate-x-1/2 bottom-full mb-1.5 z-50 w-60 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-normal leading-snug text-white shadow-lg ${
          open
            ? 'visible opacity-100'
            : 'invisible opacity-0 group-hover:visible group-hover:opacity-100'
        }`}
      >
        {text}
      </span>
    </span>
  );
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  labelBadge?: string;
  labelTooltip?: string;
  error?: string;
  hint?: string;
  tone?: 'default' | 'tinted' | 'amber';
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, labelBadge, labelTooltip, error, hint, tone = 'default', id, className = '', ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const toneClass = error
      ? 'bg-rose-50/40 border-rose-400 focus:border-rose-500 focus:ring-rose-500/20'
      : tone === 'amber'
        ? 'bg-amber-50/80 border-amber-300/90 hover:border-amber-400 focus:bg-white focus:border-amber-500 focus:ring-amber-500/20'
        : tone === 'tinted'
          ? 'bg-blue-50/60 border-blue-200/90 hover:border-blue-300 focus:bg-white focus:border-blue-600 focus:ring-blue-500/20'
          : 'bg-white border-slate-200 focus:border-blue-600 focus:ring-blue-500/20';

    return (
      <div className="w-full space-y-1.5">
        {label && (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <label
                htmlFor={inputId}
                className={`block text-xs font-semibold truncate ${
                  tone === 'amber'
                    ? 'text-amber-900'
                    : tone === 'tinted'
                      ? 'text-slate-800'
                      : 'text-slate-700'
                }`}
              >
                {label}
                {props.required && <span className="text-rose-500 ml-0.5">*</span>}
              </label>
              {labelTooltip && <InfoTooltipButton text={labelTooltip} amber={tone === 'amber'} />}
            </div>
            {labelBadge && (
              <span
                className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-tight ${
                  tone === 'amber'
                    ? 'bg-amber-100 text-amber-800 ring-1 ring-amber-300/70'
                    : 'bg-blue-100 text-blue-700 ring-1 ring-blue-200'
                }`}
              >
                {labelBadge}
              </span>
            )}
          </div>
        )}
        <input
          ref={ref}
          id={inputId}
          className={`w-full h-10 rounded-xl border px-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 disabled:bg-slate-100 disabled:text-slate-500 ${toneClass} ${className}`}
          {...props}
        />
        {error && <p className="text-xs text-rose-600">{error}</p>}
        {!error && hint && <p className="text-xs text-slate-500">{hint}</p>}
      </div>
    );
  }
);
Input.displayName = 'Input';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
  tone?: 'default' | 'tinted';
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, error, hint, tone = 'default', id, className = '', ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const toneClass = error
      ? 'bg-rose-50/40 border-rose-400 focus:border-rose-500 focus:ring-rose-500/20'
      : tone === 'tinted'
        ? 'bg-blue-50/60 border-blue-200/90 hover:border-blue-300 focus:bg-white focus:border-blue-600 focus:ring-blue-500/20'
        : 'bg-white border-slate-200 focus:border-blue-600 focus:ring-blue-500/20';

    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label
            htmlFor={inputId}
            className={`block text-xs font-semibold ${tone === 'tinted' ? 'text-slate-800' : 'text-slate-700'}`}
          >
            {label}
            {props.required && <span className="text-rose-500 ml-0.5">*</span>}
          </label>
        )}
        <textarea
          ref={ref}
          id={inputId}
          className={`w-full rounded-xl border p-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 disabled:bg-slate-100 ${toneClass} ${className}`}
          {...props}
        />
        {error && <p className="text-xs text-rose-600">{error}</p>}
        {!error && hint && <p className="text-xs text-slate-500">{hint}</p>}
      </div>
    );
  }
);
Textarea.displayName = 'Textarea';
