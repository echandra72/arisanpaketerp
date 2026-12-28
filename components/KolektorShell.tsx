'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, Gift, Home, LogOut, ReceiptText, ShieldAlert, Users } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  canPerformAction,
  getMenuKeyForPath,
  resolveEffectivePermissions,
  type AppMenuKey,
  type CrudAction,
  type PermissionMatrix,
} from '@/lib/permissions';
import { useSupabaseRealtime } from '@/lib/useRealtime';
import {
  NotificationCenter,
  type NotificationCenterState,
} from '@/components/NotificationCenter';
import {
  ComposeMessageModal,
  type ComposeMessagePreset,
} from '@/components/ComposeMessageModal';
import { AppLegalFooter } from '@/components/AppLegalFooter';
import type { SessionProfile } from '@/lib/types';

const NAV_ITEMS = [
  { href: '/kolektor', label: 'Beranda', icon: Home, exact: true, accent: 'blue' as const, menuKey: 'kolektor_beranda' as AppMenuKey },
  { href: '/kolektor/konsumen', label: 'Konsumen', icon: Users, exact: false, accent: 'blue' as const, menuKey: 'kolektor_konsumen' as AppMenuKey },
  { href: '/kolektor/setoran', label: 'Setoran', icon: ReceiptText, exact: false, accent: 'blue' as const, menuKey: 'kolektor_setoran' as AppMenuKey },
  { href: '/kolektor/reward', label: 'Reward', icon: Gift, exact: false, accent: 'emerald' as const, menuKey: 'kolektor_reward' as AppMenuKey },
];

export interface KolektorShellContextValue {
  session: SessionProfile;
  collectorArea: string | null;
  collectorCode: string | null;
  collectorCustomRewardRate: number | null;
  overdueCount: number;
  unreadMessageCount: number;
  totalBadgeCount: number;
  justPinged: boolean;
  openNotifications: () => void;
  openComposeMessage: (preset?: ComposeMessagePreset) => void;
  logout: () => Promise<void>;
  signingOut: boolean;
  permissions: PermissionMatrix;
  can: (menuKey: AppMenuKey, action?: CrudAction) => boolean;
}

const KolektorShellContext = React.createContext<KolektorShellContextValue | null>(null);

export function useKolektorShell() {
  return React.useContext(KolektorShellContext);
}

/**
 * Mobile PWA Shell untuk Kolektor — selaras 5 screenshot Mobile-APP
 * Container mobile-first terpusat (max-w-[480px]) + 4 tab bottom navigation (Beranda, Konsumen, Setoran, Reward).
 * Memasang 1 engine Pusat Notifikasi Realtime persisten di level shell agar Toast & pesan masuk aktif di semua halaman.
 */
export function KolektorShell({
  session,
  collectorArea,
  collectorCode,
  collectorCustomRewardRate,
  overdueCount,
  children,
}: {
  session: SessionProfile;
  collectorArea: string | null;
  collectorCode: string | null;
  collectorCustomRewardRate: number | null;
  overdueCount: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [signingOut, setSigningOut] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [composeOpen, setComposeOpen] = React.useState(false);
  const [composePreset, setComposePreset] = React.useState<ComposeMessagePreset | null>(null);
  const [notifState, setNotifState] = React.useState<NotificationCenterState>({
    totalBadgeCount: overdueCount,
    unreadMessages: 0,
    pendingPayments: 0,
    pendingPayouts: 0,
    overdueCount,
    justPinged: false,
  });
  const [livePermissions, setLivePermissions] = React.useState<PermissionMatrix>(() =>
    resolveEffectivePermissions(
      session.profile.role,
      session.customRole?.permissions ?? null,
      session.profile.menu_permissions ?? null
    )
  );

  const refreshMyPermissions = React.useCallback(async () => {
    try {
      const supabase = createClient();
      const { data: prof } = await supabase
        .from('profiles')
        .select('role, custom_role_id, menu_permissions')
        .eq('id', session.userId)
        .maybeSingle();
      if (!prof) return;
      let rolePerms = null;
      if (prof.custom_role_id) {
        const { data: roleRow } = await supabase
          .from('app_roles')
          .select('permissions')
          .eq('id', prof.custom_role_id)
          .maybeSingle();
        rolePerms = roleRow?.permissions ?? null;
      }
      setLivePermissions(
        resolveEffectivePermissions(prof.role, rolePerms, prof.menu_permissions ?? null)
      );
    } catch {
      // Abaikan gangguan jaringan sementara
    }
  }, [session.userId]);

  useSupabaseRealtime(['profiles', 'app_roles'], () => {
    void refreshMyPermissions();
  });

  const can = React.useCallback(
    (menuKey: AppMenuKey, action: CrudAction = 'view') =>
      canPerformAction(livePermissions, menuKey, action),
    [livePermissions]
  );

  const visibleNavItems = React.useMemo(
    () => NAV_ITEMS.filter((it) => can(it.menuKey, 'view')),
    [can]
  );

  const activeMenuKey = React.useMemo(() => getMenuKeyForPath(pathname), [pathname]);
  const isRouteAllowed = !activeMenuKey || can(activeMenuKey, 'view');

  React.useEffect(() => {
    setNotifState((prev) => ({
      ...prev,
      overdueCount,
      totalBadgeCount: prev.unreadMessages + overdueCount,
    }));
  }, [overdueCount]);

  const openNotifications = React.useCallback(() => {
    setNotifOpen((v) => !v);
  }, []);

  const openComposeMessage = React.useCallback((preset?: ComposeMessagePreset) => {
    setNotifOpen(false);
    setComposePreset(preset ?? { sourceModule: 'notification_panel' });
    setComposeOpen(true);
  }, []);

  const logout = React.useCallback(async () => {
    setSigningOut(true);
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.replace('/login');
  }, []);

  const hideBottomNav = pathname.startsWith('/kolektor/kontrak/baru');

  const ctxValue = React.useMemo<KolektorShellContextValue>(
    () => ({
      session,
      collectorArea,
      collectorCode,
      collectorCustomRewardRate,
      overdueCount: notifState.overdueCount,
      unreadMessageCount: notifState.unreadMessages,
      totalBadgeCount: notifState.totalBadgeCount,
      justPinged: notifState.justPinged,
      openNotifications,
      openComposeMessage,
      logout,
      signingOut,
      permissions: livePermissions,
      can,
    }),
    [
      session,
      collectorArea,
      collectorCode,
      collectorCustomRewardRate,
      notifState,
      openNotifications,
      openComposeMessage,
      logout,
      signingOut,
      livePermissions,
      can,
    ]
  );

  return (
    <KolektorShellContext.Provider value={ctxValue}>
      <div className="min-h-screen bg-[#F6F8FC] text-slate-900">
        {/* Mobile Viewport Frame */}
        <div
          className={`mx-auto min-h-screen w-full max-w-[480px] bg-[#F6F8FC] sm:border-x sm:border-slate-200/70 sm:shadow-sm ${
            hideBottomNav ? 'pb-8' : 'pb-24'
          }`}
        >
          <main className="px-4 pt-4">
            {isRouteAllowed ? (
              children
            ) : (
              <div className="mt-10 rounded-2xl border border-rose-200/80 bg-white p-6 text-center shadow-xs">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
                  <ShieldAlert className="h-5 w-5" />
                </div>
                <h2 className="mt-3 text-base font-bold text-slate-900">Akses Menu Dibatasi</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Admin tenant membatasi akses halaman ini untuk akun Anda. Hubungi Admin jika
                  diperlukan.
                </p>
              </div>
            )}
          </main>

          {/* Footer Resmi Mobile Kolektor: Copyright CV. Sulut Palakat Jaya (kiri) & Hak Pakai Tenant + S&K (kanan) */}
          <AppLegalFooter context="collector" tenantName={session.tenantName} />
        </div>

        {/* Engine Pusat Notifikasi Realtime Persisten (Sheet + Toast Live di semua halaman kolektor) */}
        <NotificationCenter
          variant="kolektor"
          session={session}
          initialBadgeCount={overdueCount}
          hideTriggerButton
          externalOpen={notifOpen}
          onExternalOpenChange={setNotifOpen}
          onStateChange={setNotifState}
        />

        {/* Modal Tulis Pesan Cepat ke Admin Tenant */}
        <ComposeMessageModal
          open={composeOpen}
          onClose={() => setComposeOpen(false)}
          session={session}
          preset={composePreset}
        />

        {/* Fixed Mobile Bottom Navigation */}
        {!hideBottomNav && visibleNavItems.length > 0 && (
          <nav
            aria-label="Navigasi Kolektor"
            className="fixed bottom-0 inset-x-0 z-30 border-t border-slate-200/80 bg-white/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
          >
            <div
              className="mx-auto grid max-w-[480px]"
              style={{ gridTemplateColumns: `repeat(${visibleNavItems.length}, minmax(0, 1fr))` }}
            >
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = item.exact
                  ? pathname === item.href
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
                const activeColor =
                  item.accent === 'emerald' ? 'text-emerald-600' : 'text-blue-600';

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`relative flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] transition-colors ${
                      active
                        ? `${activeColor} font-semibold`
                        : 'text-slate-500 font-medium hover:text-slate-800'
                    }`}
                  >
                    {active && item.accent === 'emerald' && (
                      <span className="absolute top-1 h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    )}
                    <Icon
                      className={`h-5 w-5 ${
                        active ? activeColor : 'text-slate-400'
                      }`}
                    />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>
        )}
      </div>
    </KolektorShellContext.Provider>
  );
}

/**
 * Tombol Lonceng Pusat Notifikasi reusable untuk header halaman Mobile Kolektor
 */
export function KolektorNotificationBellButton() {
  const ctx = useKolektorShell();
  const totalBadgeCount = ctx?.totalBadgeCount ?? 0;
  const justPinged = ctx?.justPinged ?? false;

  return (
    <button
      type="button"
      onClick={() => ctx?.openNotifications()}
      aria-label="Pusat Notifikasi"
      title="Pusat Notifikasi & Pesan Realtime"
      className="relative flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
    >
      <Bell className={`h-5 w-5 ${justPinged ? 'animate-bounce text-blue-600' : ''}`} />
      {totalBadgeCount > 0 && (
        <span className="absolute top-0.5 right-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-xs">
          {totalBadgeCount > 99 ? '99+' : totalBadgeCount}
        </span>
      )}
      {justPinged && (
        <span className="pointer-events-none absolute top-0.5 right-0.5 flex h-4.5 w-4.5 rounded-full bg-rose-400 opacity-75 animate-ping" />
      )}
    </button>
  );
}

/**
 * Header sapaan khas Mobile-APP (Avatar + "Halo, Nama" + Area + Bell Pusat Notifikasi/Logout)
 */
export function KolektorGreetingHeader({
  subtitle,
  showPwaPill = false,
  showPwaSquare = false,
  rightExtra,
}: {
  subtitle: string;
  showPwaPill?: boolean;
  showPwaSquare?: boolean;
  rightExtra?: React.ReactNode;
}) {
  const ctx = useKolektorShell();
  const [menuOpen, setMenuOpen] = React.useState(false);

  const fullName = ctx?.session.profile.full_name ?? 'Kolektor';
  const tenantName = ctx?.session.tenantName ?? 'Arisan Paket';

  const initials = fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="space-y-3">
      {showPwaPill && (
        <div className="inline-flex items-center rounded-lg bg-slate-200/70 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
          {tenantName} Kolektor • PWA
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <div className="relative flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            title="Menu akun & keluar"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-blue-700 text-sm font-bold text-white shadow-xs cursor-pointer"
          >
            {initials || 'KL'}
          </button>

          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold tracking-tight text-slate-900">
              Halo, {fullName}
            </h1>
            <p className="truncate text-xs text-slate-500">{subtitle}</p>
          </div>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
              <div className="absolute left-0 top-13 z-40 w-56 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg">
                <div className="border-b border-slate-100 px-3 py-2">
                  <p className="text-xs font-semibold text-slate-900 truncate">{fullName}</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {ctx?.collectorCode ? `${ctx.collectorCode} • ` : ''}
                    {tenantName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => ctx?.logout()}
                  disabled={ctx?.signingOut}
                  className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{ctx?.signingOut ? 'Keluar...' : 'Keluar dari Aplikasi'}</span>
                </button>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {rightExtra}
          <KolektorNotificationBellButton />
          {showPwaSquare && (
            <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white px-2 py-1 text-center leading-none shadow-2xs">
              <span className="text-[9px] font-bold text-blue-600">PWA</span>
              <span className="mt-0.5 text-[8px] font-medium text-slate-500 max-w-[52px] truncate">
                Kolektor
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
