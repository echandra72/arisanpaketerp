'use client';

import * as React from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { Button } from '@/components/ui';

export function FilterBar({
  search,
  onSearchChange,
  searchPlaceholder = 'Cari...',
  onReset,
  hasActiveFilter,
  children,
}: {
  search?: string;
  onSearchChange?: (val: string) => void;
  searchPlaceholder?: string;
  onReset?: () => void;
  hasActiveFilter?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
      {onSearchChange !== undefined && (
        <div className="relative min-w-[220px] flex-1">
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Pencarian</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search ?? ''}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>
      )}
      {children}
      {onReset && hasActiveFilter && (
        <Button variant="outline" size="md" onClick={onReset} className="shrink-0">
          <RotateCcw className="h-3.5 w-3.5" />
          Reset
        </Button>
      )}
    </div>
  );
}
