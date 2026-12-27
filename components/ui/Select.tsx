'use client';

import * as React from 'react';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  hint?: string;
  options: SelectOption[];
  placeholder?: string;
  tone?: 'default' | 'tinted';
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, hint, options, placeholder, tone = 'default', id, className = '', ...props }, ref) => {
    const generatedId = React.useId();
    const selectId = id ?? generatedId;
    const toneClass = error
      ? 'bg-rose-50/40 border-rose-400 focus:border-rose-500 focus:ring-rose-500/20'
      : tone === 'tinted'
        ? 'bg-blue-50/60 border-blue-200/90 hover:border-blue-300 focus:bg-white focus:border-blue-600 focus:ring-blue-500/20'
        : 'bg-white border-slate-200 focus:border-blue-600 focus:ring-blue-500/20';

    return (
      <div className="w-full space-y-1.5">
        {label && (
          <label
            htmlFor={selectId}
            className={`block text-xs font-semibold ${tone === 'tinted' ? 'text-slate-800' : 'text-slate-700'}`}
          >
            {label}
            {props.required && <span className="text-rose-500 ml-0.5">*</span>}
          </label>
        )}
        <select
          ref={ref}
          id={selectId}
          className={`w-full h-10 rounded-xl border px-3 text-sm text-slate-900 transition-colors focus:outline-none focus:ring-2 disabled:bg-slate-100 disabled:text-slate-500 ${toneClass} ${className}`}
          {...props}
        >
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} disabled={opt.disabled}>
              {opt.label}
            </option>
          ))}
        </select>
        {error && <p className="text-xs text-rose-600">{error}</p>}
        {!error && hint && <p className="text-xs text-slate-500">{hint}</p>}
      </div>
    );
  }
);
Select.displayName = 'Select';
