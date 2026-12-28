'use client';

import * as React from 'react';
import { Building2, FileText, ShieldCheck, Smartphone } from 'lucide-react';
import {
  APP_BUILD_NUMBER,
  APP_COMMIT_SHA,
  APP_NAME,
  APP_VERSION,
  COLLECTOR_TERMS_SECTIONS,
  COPYRIGHT_HOLDER,
  COPYRIGHT_TEXT,
  TENANT_TERMS_SECTIONS,
} from '@/lib/appMeta';
import { Button, Modal } from '@/components/ui';

export interface AppLegalFooterProps {
  /** Nama tenant yang sedang login (null/undefined untuk Super Admin atau halaman publik/login) */
  tenantName?: string | null;
  /** Konteks pengguna: admin (web admin), collector (mobile PWA), atau public (halaman login) */
  context: 'admin' | 'collector' | 'public';
  /** Khusus Super Admin yang mengakses lintas semua tenant */
  isSuperAdmin?: boolean;
  /** Kelas tambahan opsional untuk container footer */
  className?: string;
}

/**
 * Footer Resmi Aplikasi:
 * - Kiri  : Copyright CV. Sulut Palakat Jaya + Versi Aplikasi
 * - Kanan : Hak Pakai Tenant yang sedang login + tombol buka Syarat & Ketentuan (S&K)
 */
export function AppLegalFooter({
  tenantName,
  context,
  isSuperAdmin = false,
  className = '',
}: AppLegalFooterProps) {
  const [termsOpen, setTermsOpen] = React.useState(false);
  const [termsTab, setTermsTab] = React.useState<'tenant' | 'collector'>(
    context === 'collector' ? 'collector' : 'tenant'
  );

  const licenseLabel = isSuperAdmin
    ? 'Hak Pakai: Lisensi Platform Multi-Tenant'
    : tenantName
      ? `Hak Pakai: ${tenantName}`
      : 'Hak Pakai Terlisensi per Tenant';

  const activeSections =
    termsTab === 'tenant' ? TENANT_TERMS_SECTIONS : COLLECTOR_TERMS_SECTIONS;

  const isMobile = context === 'collector';

  return (
    <>
      <footer
        className={`w-full border-t border-slate-200/80 bg-white/90 text-[11px] text-slate-500 print:hidden ${
          isMobile ? 'px-4 py-3 mt-6 rounded-t-2xl' : 'px-4 sm:px-6 py-2.5'
        } ${className}`}
      >
        <div
          className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 ${
            context === 'public' ? 'max-w-7xl mx-auto' : ''
          }`}
        >
          {/* KIRI: Copyright CV. Sulut Palakat Jaya & Versi */}
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="font-semibold text-slate-700">{COPYRIGHT_TEXT}</span>
            <span className="text-slate-300">•</span>
            <span className="text-slate-500">{APP_NAME}</span>
            <span
              title={
                APP_COMMIT_SHA
                  ? `Build #${APP_BUILD_NUMBER} • Commit ${APP_COMMIT_SHA}`
                  : `Build #${APP_BUILD_NUMBER}`
              }
              className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600"
            >
              {APP_VERSION}
            </span>
          </div>

          {/* KANAN: Hak Pakai Tenant + Tombol S&K */}
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <span className="inline-flex items-center gap-1 font-medium text-slate-600">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span>{licenseLabel}</span>
            </span>
            <span className="text-slate-300">|</span>
            <button
              type="button"
              onClick={() => {
                setTermsTab(context === 'collector' ? 'collector' : 'tenant');
                setTermsOpen(true);
              }}
              className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
            >
              <FileText className="h-3 w-3 shrink-0" />
              <span>Syarat &amp; Ketentuan</span>
            </button>
          </div>
        </div>
      </footer>

      {/* Modal Resmi Syarat & Ketentuan (Tenant & Kolektor — Web & Mobile) */}
      <Modal
        open={termsOpen}
        onClose={() => setTermsOpen(false)}
        headerTone="primary"
        title="Syarat & Ketentuan Penggunaan & Lisensi Hak Pakai"
        subtitle={`${APP_NAME} ${APP_VERSION} • Hak Cipta ${COPYRIGHT_HOLDER}`}
        maxWidth="xl"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">
              {COPYRIGHT_TEXT} • {licenseLabel}
            </span>
            <Button type="button" onClick={() => setTermsOpen(false)}>
              Saya Mengerti &amp; Tutup
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {/* Info Lisensi Aktif */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3.5 py-2.5 text-xs text-emerald-950">
            <div className="space-y-0.5">
              <p className="font-bold flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>{licenseLabel}</span>
              </p>
              <p className="text-[11px] text-emerald-800/85">
                Hak cipta perangkat lunak dipegang sepenuhnya oleh{' '}
                <strong>{COPYRIGHT_HOLDER}</strong> ({APP_VERSION}).
              </p>
            </div>
            <span
              title={
                APP_COMMIT_SHA
                  ? `Build #${APP_BUILD_NUMBER} • Commit ${APP_COMMIT_SHA}`
                  : `Build #${APP_BUILD_NUMBER}`
              }
              className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1 font-mono text-[11px] font-bold text-emerald-700"
            >
              {APP_VERSION}
            </span>
          </div>

          {/* Switch Tab S&K Tenant vs S&K Kolektor */}
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTermsTab('tenant')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all cursor-pointer ${
                termsTab === 'tenant'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              <span>S&amp;K Tenant (Web Admin)</span>
            </button>
            <button
              type="button"
              onClick={() => setTermsTab('collector')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all cursor-pointer ${
                termsTab === 'collector'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>S&amp;K Kolektor (Mobile)</span>
            </button>
          </div>

          {/* Daftar Pasal S&K */}
          <div className="space-y-3">
            {activeSections.map((sec) => (
              <div
                key={sec.number}
                className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 space-y-1.5"
              >
                <h4 className="text-xs font-bold text-slate-900">
                  Pasal {sec.number} — {sec.title}
                </h4>
                <ul className="space-y-1 pl-4 list-disc text-xs text-slate-600 leading-relaxed">
                  {sec.points.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </>
  );
}
