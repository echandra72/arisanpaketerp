'use client';

import * as React from 'react';
import { angkaBulat, parseRupiahInteger } from '@/lib/format';

export interface MoneyInputProps {
  label?: string;
  value: number;
  onChange: (value: number) => void;
  error?: string;
  hint?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  id?: string;
  max?: number;
  tone?: 'default' | 'tinted';
}

export function MoneyInput({
  label,
  value,
  onChange,
  error,
  hint,
  required,
  disabled,
  placeholder = '0',
  id,
  max,
  tone = 'default',
}: MoneyInputProps) {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;

  const displayValue = value > 0 ? angkaBulat(value) : '';

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let parsed = parseRupiahInteger(e.target.value);
    if (max !== undefined && parsed > max) {
      parsed = max;
    }
    onChange(parsed);
  };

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
          {required && <span className="text-rose-500 ml-0.5">*</span>}
        </label>
      )}
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-500">
          Rp
        </span>
        <input
          id={inputId}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={displayValue}
          onChange={handleChange}
          disabled={disabled}
          placeholder={placeholder}
          className={`h-10 w-full rounded-xl border pl-9 pr-3 text-right font-mono text-sm font-semibold tabular-nums text-slate-900 placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 disabled:bg-slate-100 disabled:text-slate-500 ${toneClass}`}
        />
      </div>
      {error && <p className="text-xs text-rose-600">{error}</p>}
      {!error && hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
