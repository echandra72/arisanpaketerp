'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Calculator,
  CalendarCheck,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  Eye,
  EyeOff,
  Gift,
  HelpCircle,
  KeyRound,
  LogIn,
  MessageCircle,
  Package,
  PackageCheck,
  PhoneCall,
  Shield,
  ShieldCheck,
  Sparkles,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  activateInvitationWithTokenRpc,
  previewInvitationRpc,
  syncMyPendingInvitationsRpc,
} from '@/lib/rpc';
import { rupiah } from '@/lib/format';
import type { InvitationPreviewResult } from '@/lib/types';

export interface PublicCatalogPackage {
  code: string;
  name: string;
  total: number;
  itemLabel: string;
  popular?: boolean;
  image: string;
  items: string[];
}

const CATALOG_PACKAGES: PublicCatalogPackage[] = [
  {
    code: 'PKT-A',
    name: 'Paket Hemat Sembako',
    total: 1200000,
    itemLabel: '12 Item Sembako',
    image: '/images/paket-hemat.jpg',
    items: [
      'Beras Premium 5 kg',
      'Minyak Goreng 2 Liter',
      'Gula Pasir 1 kg',
      'Sirup Merah 1 Botol',
      'Teh Celup 1 Kotak',
      'Kopi Bubuk 165 gr',
      'Biskuit Kaleng 1 Kaleng',
      'Susu Kental Manis 1 Kaleng',
      'Kecap Manis 520 ml',
      'Tepung Terigu 1 kg',
      'Mie Instan 5 Bungkus',
      'Garam Dapur Halus 250 gr',
    ],
  },
  {
    code: 'PKT-B',
    name: 'Paket Keluarga Natal',
    total: 1800000,
    itemLabel: '16 Item Lengkap',
    popular: true,
    image: '/images/paket-keluarga.jpg',
    items: [
      'Beras Premium 10 kg',
      'Minyak Goreng 2 Liter (2x)',
      'Gula Pasir 2 kg',
      'Sirup Spesial 2 Botol',
      'Kue Kering Kaleng 2 Kaleng',
      'Kopi & Teh Premium',
      'Susu Kental Manis 2 Kaleng',
      'Mentega / Margarin 200 gr',
      'Kecap Manis & Saus Sambal',
      'Tepung Terigu 1 kg (2x)',
      'Mie Instan 10 Bungkus',
      'Minuman Soda 1.5 Liter',
    ],
  },
  {
    code: 'PKT-C',
    name: 'Paket Premium Natal',
    total: 2400000,
    itemLabel: '22 Item Spesial',
    image: '/images/paket-premium.jpg',
    items: [
      'Beras Pulen Spesial 10 kg',
      'Minyak Goreng 2 Liter (2x)',
      'Gula Pasir 2 kg',
      'Sirup Marjan / ABC 3 Botol',
      'Butter Cookies Kaleng Besar',
      'Wafer & Cokelat Spesial',
      'Minuman Sparkling 2 Botol',
      'Susu UHT 1 Liter (2x)',
      'Kopi Arabika & Teh Celup',
      'Sarden Kaleng 2 Kaleng',
      'Kecap, Saus & Bumbu Lengkap',
      'Kacang Mete / Camilan Hari Raya',
    ],
  },
];

const ADMIN_WA_NUMBER = '6281200001111';

/**
 * Halaman Depan & Login 1-Layar Sederhana (mempertahankan UI/UX Smart Slide-Over Login):
 * - Tanpa info komisi/reward kolektor.
 * - Muat 1 layar rapi di desktop (Hero ringkas + 3 Kartu Katalog Paket lega).
 * - Login form berupa Smart Slide-Over Drawer di sisi kanan — terbuka saat user klik tombol "Masuk Akun" di header atas.
 * - Rincian Isi Paket, Simulasi Cicilan, & Cara Ikut tampil rapi lewat modal agar layar tetap 1 halaman compact.
 */
export function LandingLoginExperience({
  defaultLoginOpen = false,
  brandName = 'Arisan Paket ERP',
  periodLabel = 'Natal 2026 & Tahun Baru 2027',
}: {
  defaultLoginOpen?: boolean;
  brandName?: string;
  periodLabel?: string;
  deliveryLabel?: string;
}) {
  const router = useRouter();

  // Slide-over login & compact modals
  const [loginOpen, setLoginOpen] = React.useState(defaultLoginOpen);
  const [detailPkg, setDetailPkg] = React.useState<PublicCatalogPackage | null>(null);
  const [simModalOpen, setSimModalOpen] = React.useState(false);
  const [howItWorksOpen, setHowItWorksOpen] = React.useState(false);
  const [brokenImages, setBrokenImages] = React.useState<Set<string>>(new Set());

  // Installment Simulator state
  const [simPkgCode, setSimPkgCode] = React.useState<string>('PKT-B');
  const [simTenor, setSimTenor] = React.useState<10 | 11 | 12>(12);

  // Real Supabase Auth state (login | forgot | activate)
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [inviteToken, setInviteToken] = React.useState('');
  const [invitePreview, setInvitePreview] = React.useState<InvitationPreviewResult | null>(null);
  const [inviteChecking, setInviteChecking] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const [authMode, setAuthMode] = React.useState<'login' | 'forgot' | 'activate'>('login');
  const [authLoading, setAuthLoading] = React.useState(false);
  const [authError, setAuthError] = React.useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = React.useState<string | null>(null);

  const emailInputRef = React.useRef<HTMLInputElement>(null);

  // Deteksi tautan aktivasi undangan (?aktivasi=email&token=uuid) dari WhatsApp Admin
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const actEmail = sp.get('aktivasi')?.trim().toLowerCase() ?? '';
    const actToken = sp.get('token')?.trim() ?? '';
    if (!actEmail && !actToken) return;

    setEmail(actEmail);
    setInviteToken(actToken);
    setAuthMode('activate');
    setLoginOpen(true);

    if (actEmail && actToken) {
      setInviteChecking(true);
      const supabase = createClient();
      void previewInvitationRpc(supabase, { p_email: actEmail, p_token: actToken })
        .then((res) => {
          setInvitePreview(res);
          if (!res.valid) {
            setAuthError(
              'Tautan aktivasi tidak valid, sudah digunakan, atau kedaluwarsa. Minta Admin mengirim tautan baru.'
            );
          }
        })
        .finally(() => setInviteChecking(false));
    }
  }, []);

  React.useEffect(() => {
    if (loginOpen) {
      const t = window.setTimeout(() => emailInputRef.current?.focus(), 180);
      return () => window.clearTimeout(t);
    }
  }, [loginOpen]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (detailPkg) setDetailPkg(null);
        else if (simModalOpen) setSimModalOpen(false);
        else if (howItWorksOpen) setHowItWorksOpen(false);
        else if (loginOpen) setLoginOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailPkg, simModalOpen, howItWorksOpen, loginOpen]);

  const activeSimPkg =
    CATALOG_PACKAGES.find((p) => p.code === simPkgCode) ?? CATALOG_PACKAGES[1];
  const simMonthly = Math.round(activeSimPkg.total / simTenor);

  const openSimulatorFor = (code: string) => {
    setDetailPkg(null);
    setSimPkgCode(code);
    setSimModalOpen(true);
  };

  const handleOpenLogin = () => {
    setAuthError(null);
    setAuthSuccess(null);
    setAuthMode('login');
    setLoginOpen(true);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setAuthError('Masukkan alamat email akun Anda.');
      return;
    }

    setAuthLoading(true);
    try {
      const supabase = createClient();

      if (authMode === 'activate') {
        if (!inviteToken.trim()) {
          setAuthError('Token aktivasi wajib diisi sesuai tautan WhatsApp dari Admin.');
          return;
        }
        if (password.length < 8) {
          setAuthError('Kata sandi baru minimal 8 karakter.');
          return;
        }
        if (password !== confirmPassword) {
          setAuthError('Konfirmasi kata sandi tidak sama. Periksa kembali.');
          return;
        }

        await activateInvitationWithTokenRpc(supabase, {
          p_email: cleanEmail,
          p_token: inviteToken.trim(),
          p_password: password,
        });

        // Langsung masuk otomatis setelah akun diaktifkan
        const { data: autoSignIn, error: autoErr } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (autoErr || !autoSignIn.user) {
          setAuthSuccess(
            'Akun berhasil diaktifkan! Silakan masuk menggunakan email dan kata sandi baru Anda.'
          );
          setAuthMode('login');
          setConfirmPassword('');
          return;
        }

        const { data: prof } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', autoSignIn.user.id)
          .maybeSingle();

        const target = prof?.role === 'collector' ? '/kolektor' : '/admin/dashboard';
        setAuthSuccess(
          `Akun ${cleanEmail} berhasil diaktifkan! Mengarahkan ke ${
            prof?.role === 'collector' ? 'Mobile PWA Kolektor' : 'Dashboard Admin'
          }...`
        );
        router.replace(target);
        router.refresh();
        return;
      }

      if (authMode === 'forgot') {
        const redirectTo =
          typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined;
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo,
        });
        if (resetErr) throw new Error(resetErr.message);
        setAuthSuccess(
          `Tautan reset kata sandi telah dikirim ke ${cleanEmail}. Periksa kotak masuk atau folder spam Anda.`
        );
        return;
      }

      if (!password) {
        setAuthError('Masukkan kata sandi akun Anda.');
        return;
      }

      const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (signInErr || !signInData.user) {
        throw new Error(
          signInErr?.message === 'Invalid login credentials'
            ? 'Email atau kata sandi salah. Periksa kembali akun Anda.'
            : signInErr?.message || 'Gagal masuk. Silakan coba lagi.'
        );
      }

      await syncMyPendingInvitationsRpc(supabase);

      const { data: profile, error: profErr } = await supabase
        .from('profiles')
        .select('role, is_active')
        .eq('id', signInData.user.id)
        .maybeSingle();

      if (profErr) {
        throw new Error(`Gagal memuat profil pengguna: ${profErr.message}`);
      }

      if (!profile) {
        await supabase.auth.signOut();
        throw new Error(
          'Akun login Anda belum terhubung ke tenant/peran di tabel profiles. Hubungi Owner atau Super Admin untuk mengundang email Anda.'
        );
      }

      if (!profile.is_active) {
        await supabase.auth.signOut();
        throw new Error('Akun Anda sedang dinonaktifkan. Hubungi Owner atau Super Admin.');
      }

      const target = profile.role === 'collector' ? '/kolektor' : '/admin/dashboard';
      setAuthSuccess(
        `Berhasil masuk! Mengarahkan otomatis ke ${
          profile.role === 'collector' ? 'Mobile PWA Kolektor' : 'Dashboard Admin'
        }...`
      );
      router.replace(target);
      router.refresh();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Terjadi kesalahan saat masuk.');
    } finally {
      setAuthLoading(false);
    }
  };

  const waAdminHref = `https://wa.me/${ADMIN_WA_NUMBER}?text=${encodeURIComponent(
    `Halo Admin ${brandName}, saya ingin bertanya mengenai program ${periodLabel} atau bantuan akun.`
  )}`;

  return (
    <div className="min-h-dvh lg:h-dvh lg:overflow-hidden flex flex-col bg-[#F8FAFC] text-slate-900 antialiased selection:bg-blue-100 selection:text-blue-900">
      {/* TOP NAVBAR — Tombol "Masuk Akun" tetap di header kanan atas */}
      <header className="shrink-0 h-15 bg-white/95 backdrop-blur border-b border-slate-200/80 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto h-full flex items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-blue-700 text-white flex items-center justify-center shrink-0 shadow-sm shadow-blue-600/20">
              <Gift className="w-4.5 h-4.5" aria-hidden="true" />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-base font-extrabold tracking-tight text-slate-900 leading-none truncate">
                {brandName}
              </span>
              <span className="hidden sm:block text-[11px] font-semibold text-slate-500 mt-0.5 truncate">
                Periode: {periodLabel}
              </span>
            </div>
          </div>

          {/* Compact Nav Actions */}
          <nav aria-label="Menu ringkas" className="hidden md:flex items-center gap-5 shrink-0">
            <button
              type="button"
              onClick={() => setSimModalOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 transition-colors cursor-pointer"
            >
              <Calculator className="w-3.5 h-3.5 text-blue-600" />
              Simulasi Cicilan
            </button>
            <button
              type="button"
              onClick={() => setHowItWorksOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 transition-colors cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
              Cara Ikut
            </button>
            <a
              href={waAdminHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-emerald-700 transition-colors"
            >
              <PhoneCall className="w-3.5 h-3.5 text-emerald-600" />
              Hubungi Admin
            </a>
          </nav>

          {/* Right Action: Primary Login Button */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSimModalOpen(true)}
              aria-label="Simulasi Cicilan"
              className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-blue-600 hover:bg-blue-50 cursor-pointer"
            >
              <Calculator className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleOpenLogin}
              className="inline-flex h-9.5 items-center justify-center gap-1.5 px-4 rounded-xl bg-blue-600 text-white text-xs sm:text-sm font-semibold shadow-sm shadow-blue-600/20 transition-colors hover:bg-blue-700 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>Masuk Akun</span>
            </button>
          </div>
        </div>
      </header>

      {/* MAIN 1-SCREEN COMPACT CONTENT (Hero Ringkas + 3 Kartu Katalog Paket) */}
      <main className="flex-1 min-h-0 max-w-7xl w-full mx-auto px-4 sm:px-6 py-4 lg:py-5 flex flex-col justify-between gap-4">
        {/* Simplified Hero Banner (TANPA Reward Kolektor) */}
        <section className="rounded-2xl border border-slate-200/80 bg-white px-5 py-4 lg:px-6 lg:py-5 shadow-2xs">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <span
                role="status"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-[11px] font-semibold"
              >
                <CalendarCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                <span>Tabungan Paket Hari Raya • {periodLabel}</span>
              </span>
              <h1 className="text-2xl sm:text-3xl xl:text-[34px] font-extrabold tracking-tight text-slate-900 leading-tight">
                Arisan Paket Sembako &amp; Minuman Hari Raya
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Cicil ringan 10, 11, hingga 12 bulan dengan pencatatan setoran digital dan serah
                terima paket rapi sebelum Hari Raya.
              </p>
            </div>

            {/* 3 Compact Consumer Advantage Pills (NO Kolektor Reward) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3 gap-2.5 shrink-0">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-2 flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                  <CalendarRange className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[10px] font-semibold text-slate-500">Pilihan Tenor</p>
                  <p className="text-xs font-bold text-slate-900 whitespace-nowrap">10, 11, 12 Bulan</p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-2 flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                  <PackageCheck className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[10px] font-semibold text-slate-500">Paket Lengkap</p>
                  <p className="text-xs font-bold text-slate-900 whitespace-nowrap">Sembako &amp; Kue</p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-2 flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                  <ShieldCheck className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[10px] font-semibold text-slate-500">Serah Terima</p>
                  <p className="text-xs font-bold text-slate-900 whitespace-nowrap">BAST &amp; Foto Resmi</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Simplified 3-Column Package Catalog Grid (Fits cleanly inside the same viewport!) */}
        <section className="flex-1 min-h-0 flex flex-col justify-center gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-slate-900">
              Katalog Paket Populer
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSimModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50/70 px-3 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100/80 cursor-pointer"
              >
                <Calculator className="w-3 h-3" />
                Hitung Simulasi Cicilan
              </button>
              <span className="hidden sm:inline-block rounded-full bg-emerald-50 border border-emerald-200/80 px-3 py-1 text-[11px] font-semibold text-emerald-800">
                Serah terima sebelum Hari Raya
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-5 items-stretch">
            {CATALOG_PACKAGES.map((pkg) => {
              const monthly12 = Math.round(pkg.total / 12);
              const imgBroken = brokenImages.has(pkg.code);
              return (
                <article
                  key={pkg.code}
                  onClick={() => setDetailPkg(pkg)}
                  className={`bg-white rounded-2xl overflow-hidden flex flex-col justify-between transition-all cursor-pointer shadow-xs hover:shadow-md ${
                    pkg.popular
                      ? 'border-2 border-blue-600'
                      : 'border border-slate-200/90 hover:border-blue-400'
                  }`}
                >
                  <div>
                    <div className="relative h-36 xl:h-44 bg-slate-100 border-b border-slate-100 overflow-hidden">
                      {!imgBroken ? (
                        <img
                          src={pkg.image}
                          alt={`Parsel ${pkg.name} ${pkg.code}`}
                          onError={() =>
                            setBrokenImages((prev) => new Set(prev).add(pkg.code))
                          }
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-blue-50 to-emerald-50 text-blue-600">
                          <Gift className="w-10 h-10 opacity-80" />
                          <span className="text-xs font-bold text-slate-600">{pkg.name}</span>
                        </div>
                      )}
                      <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-lg bg-white/95 border border-slate-200 font-mono text-[11px] font-bold text-slate-900 shadow-2xs">
                        {pkg.code}
                      </span>
                      {pkg.popular && (
                        <span
                          role="status"
                          className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-[11px] font-bold border border-emerald-500 shadow-2xs"
                        >
                          <Sparkles className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                          <span>Terlaris</span>
                        </span>
                      )}
                    </div>

                    <div className="px-4 py-3.5">
                      <h3 className="text-base font-bold text-slate-900 truncate">{pkg.name}</h3>
                      <div className="mt-1.5 flex items-baseline gap-1.5">
                        <span className="text-xl font-extrabold text-blue-600 font-mono tabular-nums">
                          {rupiah(monthly12)}
                        </span>
                        <span className="text-xs font-medium text-slate-500">/ bln (12x)</span>
                      </div>
                      <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-slate-500">
                        <span className="text-xs font-medium font-mono tabular-nums">
                          Total {rupiah(pkg.total)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-800">
                          <Package
                            className={`w-3.5 h-3.5 ${pkg.popular ? 'text-emerald-600' : 'text-blue-600'}`}
                            aria-hidden="true"
                          />
                          {pkg.itemLabel}
                        </span>
                      </div>
                    </div>
                  </div>

                  <footer className="px-4 pb-3.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDetailPkg(pkg);
                      }}
                      className="flex-1 py-2 px-3 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold transition-colors hover:bg-slate-50 cursor-pointer"
                    >
                      Rincian Isi
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openSimulatorFor(pkg.code);
                      }}
                      className="flex-1 py-2 px-3 rounded-xl bg-blue-600 text-white text-xs font-semibold transition-colors hover:bg-blue-700 cursor-pointer"
                    >
                      Simulasi
                    </button>
                  </footer>
                </article>
              );
            })}
          </div>
        </section>
      </main>

      {/* COMPACT FOOTER */}
      <footer className="shrink-0 bg-white border-t border-slate-200/80 px-4 sm:px-6 py-2.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <Gift className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              <strong className="text-slate-800">{brandName}</strong> • {periodLabel}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setHowItWorksOpen(true)}
              className="font-semibold text-slate-600 hover:text-blue-600 cursor-pointer"
            >
              Cara Ikut
            </button>
            <span className="text-slate-300">•</span>
            <a
              href={waAdminHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
            >
              <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
              WhatsApp Admin
            </a>
          </div>
        </div>
      </footer>

      {/* MODAL 1: RINCIAN ISI PAKET */}
      {detailPkg && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailPkg(null);
          }}
          className="fixed inset-0 z-40 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pkgModalTitle"
            className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="flex items-start justify-between gap-4 px-5 py-4 bg-gradient-to-r from-blue-600 to-blue-700 text-white">
              <div>
                <span className="font-mono text-xs font-bold text-blue-100">{detailPkg.code}</span>
                <h3 id="pkgModalTitle" className="text-lg font-bold mt-0.5">
                  {detailPkg.name}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Tutup rincian paket"
                onClick={() => setDetailPkg(null)}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5">
              <p className="text-xs font-semibold text-slate-600 mb-3.5 tabular-nums">
                {rupiah(Math.round(detailPkg.total / 12))} / bln (12x) • Total{' '}
                {rupiah(detailPkg.total)} • {detailPkg.itemLabel}
              </p>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {detailPkg.items.map((item) => (
                  <li key={item} className="flex items-center gap-2 text-xs text-slate-700">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDetailPkg(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => openSimulatorFor(detailPkg.code)}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
              >
                Hitung Simulasi Cicilan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: SIMULASI CICILAN */}
      {simModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setSimModalOpen(false);
          }}
          className="fixed inset-0 z-40 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="simModalTitle"
            className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="flex items-start justify-between gap-4 px-5 py-4 bg-gradient-to-r from-blue-600 to-blue-700 text-white">
              <div>
                <h3 id="simModalTitle" className="text-lg font-bold">
                  Simulasi Cicilan Paket
                </h3>
                <p className="text-xs text-blue-100 mt-0.5">
                  Pilih paket &amp; tenor 10, 11, atau 12 bulan untuk estimasi setoran bulanan.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup simulasi"
                onClick={() => setSimModalOpen(false)}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <label htmlFor="simPkgModal" className="block text-xs font-bold text-slate-800 mb-1.5">
                  Pilih Paket
                </label>
                <select
                  id="simPkgModal"
                  value={simPkgCode}
                  onChange={(e) => setSimPkgCode(e.target.value)}
                  className="w-full h-10 rounded-xl border border-blue-200 bg-blue-50/40 px-3 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                >
                  {CATALOG_PACKAGES.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} — {p.name} ({rupiah(p.total)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-xs font-bold text-slate-800 mb-1.5">Pilih Tenor</span>
                <div className="grid grid-cols-3 gap-2.5">
                  {([10, 11, 12] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setSimTenor(t)}
                      className={`py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        simTenor === t
                          ? 'border border-blue-600 bg-blue-50 text-blue-700'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {t} Bulan
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
                <div>
                  <p className="text-[11px] font-semibold text-slate-500">Cicilan / Bulan</p>
                  <p className="text-base font-extrabold text-blue-600 font-mono mt-0.5 tabular-nums">
                    {rupiah(simMonthly)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-slate-500">Total Paket</p>
                  <p className="text-sm font-bold text-slate-900 font-mono mt-1 tabular-nums">
                    {rupiah(activeSimPkg.total)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-slate-500">Jumlah Isi</p>
                  <p className="text-sm font-bold text-slate-900 mt-1">{activeSimPkg.itemLabel}</p>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setSimModalOpen(false);
                  setDetailPkg(activeSimPkg);
                }}
                className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
              >
                Lihat Rincian Isi Paket
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSimModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Tutup
                </button>
                <a
                  href={waAdminHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
                >
                  Daftar via Admin
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: CARA IKUT PROGRAM (3 LANGKAH) */}
      {howItWorksOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setHowItWorksOpen(false);
          }}
          className="fixed inset-0 z-40 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="howModalTitle"
            className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden"
          >
            <div className="flex items-start justify-between gap-4 px-5 py-4 bg-gradient-to-r from-blue-600 to-blue-700 text-white">
              <div>
                <h3 id="howModalTitle" className="text-lg font-bold">
                  Cara Ikut Program {brandName}
                </h3>
                <p className="text-xs text-blue-100 mt-0.5">
                  3 langkah mudah menabung paket sembako Hari Raya.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup cara ikut"
                onClick={() => setHowItWorksOpen(false)}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
                  <ClipboardList className="h-4.5 w-4.5" />
                </span>
                <div>
                  <p className="text-xs font-bold text-slate-900">1. Pilih Paket &amp; Tenor</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Pilih paket PKT-A, PKT-B, atau PKT-C dengan tenor 10, 11, atau 12 bulan.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                  <Wallet className="h-4.5 w-4.5" />
                </span>
                <div>
                  <p className="text-xs font-bold text-slate-900">2. Setor Rutin Terverifikasi</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Setoran dicatat resmi ke sistem dengan bukti kuitansi &amp; kartu cicilan digital.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
                  <Truck className="h-4.5 w-4.5" />
                </span>
                <div>
                  <p className="text-xs font-bold text-slate-900">3. Serah Terima Paket (BAST)</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Paket sembako diantar rapi sebelum Hari Raya lengkap dengan Berita Acara &amp; foto bukti.
                  </p>
                </div>
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex justify-end">
              <button
                type="button"
                onClick={() => setHowItWorksOpen(false)}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SMART LOGIN SLIDE-OVER DRAWER (RIGHT PANEL — TERBUKA SAAT KLIK "MASUK AKUN" DI HEADER) */}
      <div
        className={`fixed inset-0 z-50 flex justify-end transition-opacity duration-200 ${
          loginOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        aria-hidden={!loginOpen}
      >
        <div
          onClick={() => setLoginOpen(false)}
          className="fixed inset-0 bg-slate-900/45 backdrop-blur-[1px]"
        />

        <aside
          role="dialog"
          aria-modal="true"
          aria-labelledby="loginModalTitle"
          className={`relative z-10 w-full max-w-md h-dvh bg-white border-l border-slate-200 flex flex-col justify-between p-6 sm:p-7 shadow-2xl overflow-y-auto transition-transform duration-250 ease-out ${
            loginOpen ? 'translate-x-0' : 'translate-x-full'
          }`}
        >
          <div>
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 pb-5 border-b border-slate-200/80">
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-blue-700 text-white flex items-center justify-center shrink-0 shadow-sm shadow-blue-600/20">
                    <Gift className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <span className="text-base font-extrabold text-slate-900">{brandName}</span>
                </div>
                <span className="inline-flex items-center gap-1.5 self-start px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-[11px] font-semibold">
                  {periodLabel}
                </span>
                <h2
                  id="loginModalTitle"
                  className="text-xl font-extrabold tracking-tight text-slate-900 mt-0.5"
                >
                  {authMode === 'login'
                    ? 'Masuk Sistem'
                    : authMode === 'activate'
                      ? 'Aktivasi Akun Undangan'
                      : 'Reset Kata Sandi'}
                </h2>
                <p className="text-xs text-slate-500">
                  {authMode === 'login'
                    ? 'Satu pintu masuk untuk Super Admin, Owner, Admin & Kolektor Lapangan'
                    : authMode === 'activate'
                      ? 'Buat kata sandi baru Anda untuk mengaktifkan akun yang diundang Admin Tenant.'
                      : 'Masukkan email akun Anda untuk menerima tautan pengaturan ulang sandi.'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup panel masuk"
                onClick={() => setLoginOpen(false)}
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {authError && (
              <div className="mt-4 p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 flex items-start gap-2.5 text-xs leading-relaxed">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
                <p>{authError}</p>
              </div>
            )}

            {authSuccess && (
              <div className="mt-4 p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900 flex items-start gap-2.5 text-xs leading-relaxed">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                <p>{authSuccess}</p>
              </div>
            )}

            {authMode === 'activate' && inviteChecking && (
              <div className="mt-4 p-3 rounded-xl border border-blue-200 bg-blue-50 text-blue-800 text-xs">
                Memverifikasi tautan undangan Anda...
              </div>
            )}

            {authMode === 'activate' && invitePreview?.valid && (
              <div className="mt-4 p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/80 text-emerald-950 text-xs space-y-0.5">
                <p className="font-bold flex items-center gap-1.5 text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  Undangan Terverifikasi — Halo, {invitePreview.full_name}!
                </p>
                <p className="text-[11px] text-emerald-900">
                  Tenant: <strong>{invitePreview.tenant_name}</strong> • Role:{' '}
                  <strong>{invitePreview.role_name}</strong>
                </p>
              </div>
            )}

            <form onSubmit={handleLoginSubmit} className="mt-5 flex flex-col gap-4" noValidate>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-bold text-slate-800">Email Akun</span>
                <input
                  ref={emailInputRef}
                  type="email"
                  required
                  autoComplete="email"
                  readOnly={authMode === 'activate' && Boolean(invitePreview?.valid)}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@usaha.com"
                  className="w-full h-11 rounded-xl border border-blue-200/80 bg-blue-50/35 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:outline-none read-only:opacity-80"
                />
              </label>

              {authMode === 'activate' && !invitePreview?.valid && (
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-bold text-slate-800">Token Undangan (dari Link WA)</span>
                  <input
                    type="text"
                    required
                    value={inviteToken}
                    onChange={(e) => setInviteToken(e.target.value)}
                    placeholder="Tempel kode token undangan dari Admin"
                    className="w-full h-11 rounded-xl border border-blue-200/80 bg-blue-50/35 px-3.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
                  />
                </label>
              )}

              {(authMode === 'login' || authMode === 'activate') && (
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-bold text-slate-800">
                    {authMode === 'activate' ? 'Buat Kata Sandi Baru (min. 8 karakter)' : 'Kata Sandi'}
                  </span>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete={authMode === 'activate' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        authMode === 'activate' ? 'Minimal 8 karakter' : 'Masukkan kata sandi'
                      }
                      className="w-full h-11 rounded-xl border border-blue-200/80 bg-blue-50/35 pl-3.5 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1.5 rounded-lg cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </label>
              )}

              {authMode === 'activate' && (
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-bold text-slate-800">Ulangi Kata Sandi Baru</span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ketik ulang kata sandi baru"
                    className="w-full h-11 rounded-xl border border-blue-200/80 bg-blue-50/35 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
                  />
                </label>
              )}

              <div className="flex items-center justify-between gap-2 pt-0.5">
                {authMode === 'login' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError(null);
                        setAuthSuccess(null);
                        setAuthMode('activate');
                      }}
                      className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                    >
                      Aktivasi Undangan
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError(null);
                        setAuthSuccess(null);
                        setAuthMode('forgot');
                      }}
                      className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                    >
                      Lupa kata sandi?
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setAuthSuccess(null);
                      setAuthMode('login');
                    }}
                    className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    ← Kembali ke Masuk Akun
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="mt-1 w-full h-11 inline-flex items-center justify-center gap-2 px-5 rounded-xl bg-blue-600 text-white text-sm font-semibold shadow-sm shadow-blue-600/20 transition-colors hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {authMode === 'login' ? (
                  <span>{authLoading ? 'Memverifikasi akun...' : 'Masuk Sekarang →'}</span>
                ) : authMode === 'activate' ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{authLoading ? 'Mengaktifkan akun...' : 'Aktifkan Akun & Masuk →'}</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-4 h-4" />
                    <span>{authLoading ? 'Mengirim tautan...' : 'Kirim Tautan Reset Sandi'}</span>
                  </>
                )}
              </button>
            </form>

            <div className="relative my-5 flex items-center">
              <div className="flex-grow border-t border-slate-200" />
              <span className="mx-3 shrink-0 text-[11px] font-semibold text-slate-400">
                butuh bantuan akses?
              </span>
              <div className="flex-grow border-t border-slate-200" />
            </div>

            <a
              href={waAdminHref}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full h-10 inline-flex items-center justify-center gap-2 px-5 rounded-xl border border-emerald-500 bg-white text-emerald-700 text-xs font-semibold transition-colors hover:bg-emerald-50"
            >
              <MessageCircle className="w-4 h-4 text-emerald-600" aria-hidden="true" />
              <span>Hubungi Admin Utama via WhatsApp</span>
            </a>
          </div>

          <footer className="mt-6 pt-4 border-t border-slate-200/80 flex flex-col gap-2">
            <p className="text-xs text-slate-600">
              Belum memiliki akun sistem?{' '}
              <a
                href={waAdminHref}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-blue-600 hover:underline"
              >
                Hubungi Admin Utama
              </a>
            </p>
            <p className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-blue-600 shrink-0" aria-hidden="true" />
              <span>
                Akun Anda otomatis diarahkan ke Dashboard Web Admin atau Mobile PWA Kolektor.
              </span>
            </p>
          </footer>
        </aside>
      </div>
    </div>
  );
}
