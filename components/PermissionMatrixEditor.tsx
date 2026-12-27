'use client';

import * as React from 'react';
import { CheckCheck, Eye, Lock, RotateCcw, Trash2 } from 'lucide-react';
import {
  cloneMatrix,
  createEmptyMatrix,
  createFullMatrix,
  createReadOnlyMatrix,
  EMPTY_CRUD,
  FULL_CRUD,
  getMenusForLevel,
  summarizePermissions,
  toggleMatrixCell,
  type AppMenuKey,
  type CrudAction,
  type PermissionMatrix,
  type RoleLevel,
} from '@/lib/permissions';

const ACTIONS: {
  key: CrudAction;
  label: string;
  accent: string;
  badgeBg: string;
}[] = [
  { key: 'view', label: 'Lihat', accent: 'accent-blue-600 text-blue-600', badgeBg: 'bg-blue-50 text-blue-700 border-blue-200' },
  { key: 'create', label: 'Tambah', accent: 'accent-emerald-600 text-emerald-600', badgeBg: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { key: 'update', label: 'Ubah', accent: 'accent-amber-600 text-amber-600', badgeBg: 'bg-amber-50 text-amber-800 border-amber-200' },
  { key: 'delete', label: 'Hapus', accent: 'accent-rose-600 text-rose-600', badgeBg: 'bg-rose-50 text-rose-700 border-rose-200' },
];

export function PermissionMatrixEditor({
  level,
  includeSuperAdmin = false,
  value,
  onChange,
  onResetDefault,
  resetLabel = 'Reset Default',
  readOnly = false,
  compact = false,
}: {
  level: RoleLevel;
  includeSuperAdmin?: boolean;
  value: PermissionMatrix;
  onChange: (next: PermissionMatrix) => void;
  onResetDefault?: () => void;
  resetLabel?: string;
  readOnly?: boolean;
  compact?: boolean;
}) {
  const menus = React.useMemo(
    () => getMenusForLevel(level, includeSuperAdmin),
    [level, includeSuperAdmin]
  );

  const grouped = React.useMemo(() => {
    const map = new Map<string, typeof menus>();
    for (const m of menus) {
      const list = map.get(m.group) ?? [];
      list.push(m);
      map.set(m.group, list);
    }
    return Array.from(map.entries());
  }, [menus]);

  const summary = React.useMemo(
    () => summarizePermissions(value, level, includeSuperAdmin),
    [value, level, includeSuperAdmin]
  );

  const toggleColumn = (action: CrudAction) => {
    if (readOnly) return;
    const allChecked = menus.every((m) => Boolean(value[m.key]?.[action]));
    let next = cloneMatrix(value);
    for (const m of menus) {
      next = toggleMatrixCell(next, m.key, action, !allChecked);
    }
    onChange(next);
  };

  const toggleRowAll = (menuKey: AppMenuKey) => {
    if (readOnly) return;
    const curr = value[menuKey] ?? EMPTY_CRUD;
    const allOn = curr.view && curr.create && curr.update && curr.delete;
    const next = cloneMatrix(value);
    next[menuKey] = allOn ? { ...EMPTY_CRUD } : { ...FULL_CRUD };
    onChange(next);
  };

  return (
    <div className="space-y-3">
      {/* Summary & Quick Presets */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200/80 bg-blue-50/50 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center rounded-md border border-blue-200 bg-white px-2 py-0.5 font-semibold text-blue-800">
            Lihat: {summary.viewable}/{summary.totalMenus}
          </span>
          <span className="inline-flex items-center rounded-md border border-emerald-200 bg-white px-2 py-0.5 font-semibold text-emerald-700">
            Tambah: {summary.creatable}
          </span>
          <span className="inline-flex items-center rounded-md border border-amber-200 bg-white px-2 py-0.5 font-semibold text-amber-800">
            Ubah: {summary.updatable}
          </span>
          <span className="inline-flex items-center rounded-md border border-rose-200 bg-white px-2 py-0.5 font-semibold text-rose-700">
            Hapus: {summary.deletable}
          </span>
        </div>

        {!readOnly ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChange(createFullMatrix({ level, includeSuperAdmin }))}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 cursor-pointer"
            >
              <CheckCheck className="h-3 w-3" />
              Semua CRUD
            </button>
            <button
              type="button"
              onClick={() => onChange(createReadOnlyMatrix({ level, includeSuperAdmin }))}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 cursor-pointer"
            >
              <Eye className="h-3 w-3" />
              Hanya Lihat
            </button>
            {onResetDefault && (
              <button
                type="button"
                onClick={onResetDefault}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                {resetLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => onChange(createEmptyMatrix())}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              Kosongkan
            </button>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
            <Lock className="h-3 w-3" />
            Mode Hanya Baca
          </span>
        )}
      </div>

      {/* Matrix Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <th className={`${compact ? 'px-3 py-2' : 'px-3.5 py-2.5'}`}>
                  Halaman / Menu Aplikasi
                </th>
                {ACTIONS.map((act) => {
                  const allCol = menus.length > 0 && menus.every((m) => Boolean(value[m.key]?.[act.key]));
                  return (
                    <th
                      key={act.key}
                      className={`${compact ? 'px-2 py-2' : 'px-2.5 py-2.5'} text-center w-20`}
                    >
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => toggleColumn(act.key)}
                        title={readOnly ? undefined : `Centang / hapus semua kolom ${act.label}`}
                        className={`inline-flex flex-col items-center gap-0.5 ${
                          readOnly ? 'cursor-default' : 'cursor-pointer hover:text-blue-700'
                        }`}
                      >
                        <span>{act.label}</span>
                        {!readOnly && (
                          <span
                            className={`text-[9px] font-semibold px-1.5 rounded ${
                              allCol ? act.badgeBg : 'bg-slate-200/70 text-slate-500'
                            }`}
                          >
                            {allCol ? 'Penuh' : 'Semua'}
                          </span>
                        )}
                      </button>
                    </th>
                  );
                })}
                {!readOnly && (
                  <th className="px-2 py-2 text-center w-16">Baris</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {grouped.map(([groupName, items]) => (
                <React.Fragment key={groupName}>
                  <tr className="bg-slate-100/75">
                    <td
                      colSpan={readOnly ? 5 : 6}
                      className="px-3.5 py-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-600"
                    >
                      {groupName}
                    </td>
                  </tr>
                  {items.map((menu) => {
                    const row = value[menu.key] ?? EMPTY_CRUD;
                    const rowFull = row.view && row.create && row.update && row.delete;
                    return (
                      <tr
                        key={menu.key}
                        className={`transition-colors ${
                          row.view ? 'bg-white hover:bg-blue-50/30' : 'bg-slate-50/30 hover:bg-slate-50'
                        }`}
                      >
                        <td className={`${compact ? 'px-3 py-2' : 'px-3.5 py-2.5'}`}>
                          <p
                            className={`text-xs font-semibold ${
                              row.view ? 'text-slate-900' : 'text-slate-500'
                            }`}
                          >
                            {menu.label}
                          </p>
                          <p className="text-[11px] text-slate-500 leading-snug">
                            {menu.description}
                          </p>
                        </td>
                        {ACTIONS.map((act) => (
                          <td key={act.key} className="px-2 py-2 text-center">
                            <input
                              type="checkbox"
                              checked={Boolean(row[act.key])}
                              disabled={readOnly}
                              aria-label={`${menu.label} — ${act.label}`}
                              onChange={(e) =>
                                onChange(toggleMatrixCell(value, menu.key, act.key, e.target.checked))
                              }
                              className={`h-4 w-4 rounded border-slate-300 ${act.accent} focus:ring-2 focus:ring-blue-500/30 ${
                                readOnly ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'
                              }`}
                            />
                          </td>
                        ))}
                        {!readOnly && (
                          <td className="px-2 py-2 text-center">
                            <button
                              type="button"
                              onClick={() => toggleRowAll(menu.key)}
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                                rowFull
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200'
                              }`}
                            >
                              {rowFull ? 'Penuh' : 'Pilih'}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {level === 'collector' && (
        <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900">
          <strong>Keamanan Level Kolektor:</strong> Kolektor hanya memiliki akses pada menu Mobile PWA
          untuk konsumen &amp; setoran binaannya sendiri. Seluruh data HPP, margin, dan data kolektor
          lain tetap terkunci otomatis oleh PostgreSQL RLS.
        </div>
      )}
    </div>
  );
}
