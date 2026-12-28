'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Award,
  BarChart3,
  Box,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Database,
  Gift,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  Truck,
  UserCog,
  UserRound,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { USER_ROLE_LABELS } from '@/lib/constants';
import { headerTanggalJamWIB } from '@/lib/format';
import {
  canPerformAction,
  getMenuKeyForPath,
  resolveEffectivePermissions,
  type AppMenuKey,
  type CrudAction,
  type PermissionMatrix,
} from '@/lib/permissions';
import { useSupabaseRealtime } from '@/lib/useRealtime';
import { NotificationCenter } from '@/components/NotificationCenter';
import { AppLegalFooter } from '@/components/AppLegalFooter';
import {
  ComposeMessageModal,
  type ComposeMessagePreset,
} from '@/components/ComposeMessageModal';
import type { SessionProfile } from '@/lib/types';

interface NavChildItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  menuKey: AppMenuKey;
}

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  menuKey?: AppMenuKey;
  superAdminOnly?: boolean;
  matchPrefixes?: string[];
  children?: NavChildItem[];
}

const SIDEBAR_ITEMS: NavItem[] = [
  { href: '/admin/dashboard', label: 'Dashboard', icon: LayoutGrid, menuKey: 'dashboard' },
  {
    href: '/admin/master-barang',
    label: 'Master Barang',
    icon: Box,
    menuKey: 'master_barang',
    matchPrefixes: ['/admin/master-barang', '/admin/analisa-harga'],
  },
  { href: '/admin/paket', label: 'Paket & HPP', icon: Package, menuKey: 'paket' },
  {
    href: '/admin/logistik',
    label: 'Pengadaan & Logistik',
    icon: Truck,
    matchPrefixes: ['/admin/logistik'],
    children: [
      {
        href: '/admin/logistik/pembelian',
        label: 'Order & Pembelian',
        icon: ShoppingCart,
        menuKey: 'logistik_pembelian',
      },
      {
        href: '/admin/logistik/persediaan',
        label: 'Persediaan & Stok',
        icon: Warehouse,
        menuKey: 'logistik_persediaan',
      },
      {
        href: '/admin/logistik/penyerahan',
        label: 'Penyerahan Paket',
        icon: ClipboardCheck,
        menuKey: 'logistik_penyerahan',
      },
    ],
  },
  { href: '/admin/kolektor', label: 'Kolektor', icon: Users, menuKey: 'kolektor' },
  {
    href: '/admin/konsumen',
    label: 'Konsumen',
    icon: UserRound,
    menuKey: 'konsumen',
    matchPrefixes: ['/admin/konsumen', '/admin/kontrak'],
  },
  { href: '/admin/cicilan', label: 'Cicilan', icon: CalendarDays, menuKey: 'cicilan' },
  { href: '/admin/verifikasi-setoran', label: 'Verifikasi (Setoran)', icon: CheckCircle2, menuKey: 'verifikasi_setoran' },
  { href: '/admin/reward', label: 'Reward', icon: Award, menuKey: 'reward' },
  { href: '/admin/laporan', label: 'Laporan & Analitik', icon: BarChart3, menuKey: 'laporan' },
  { href: '/admin/pesan', label: 'Pesan & Notifikasi', icon: MessageSquare, menuKey: 'pesan' },
  {
    href: '/admin/user-role',
    label: 'User & Role',
    icon: ShieldCheck,
    matchPrefixes: ['/admin/user-role'],
    children: [
      {
        href: '/admin/user-role/roles',
        label: 'Role & Permission',
        icon: ShieldCheck,
        menuKey: 'user_role_roles',
      },
      {
        href: '/admin/user-role/users',
        label: 'Manajemen User',
        icon: UserCog,
        menuKey: 'user_role_users',
      },
    ],
  },
  { href: '/admin/pengaturan', label: 'Pengaturan', icon: Settings, menuKey: 'pengaturan' },
  { href: '/admin/tenant', label: 'Tenant & Undangan', icon: Building2, menuKey: 'tenant', superAdminOnly: true },
];

export interface AdminTenantOption {
  id: string;
  name: string;
  status: string;
}

export interface AdminTenantContextValue {
  session: SessionProfile | null;
  isSuperAdmin: boolean;
  tenants: AdminTenantOption[];
  selectedTenantId: string;
  setSelectedTenantId: (tenantId: string) => void;
  getTenantName: (tenantId: string | null | undefined) => string;
  openComposeMessage: (preset?: ComposeMessagePreset) => void;
  permissions: PermissionMatrix | null;
  can: (menuKey: AppMenuKey, action?: CrudAction) => boolean;
}

const AdminTenantContext = React.createContext<AdminTenantContextValue>({
  session: null,
  isSuperAdmin: false,
  tenants: [],
  selectedTenantId: '',
  setSelectedTenantId: () => {},
  getTenantName: () => '-',
  openComposeMessage: () => {},
  permissions: null,
  can: () => true,
});

export function useAdminTenant(): AdminTenantContextValue {
  return React.useContext(AdminTenantContext);
}

/**
 * Helper hook untuk memeriksa izin CRUD (view/create/update/delete) pada menu tertentu.
 */
export function useMenuPermission(menuKey: AppMenuKey) {
  const { can } = useAdminTenant();
  return React.useMemo(
    () => ({
      canView: can(menuKey, 'view'),
      canCreate: can(menuKey, 'create'),
      canUpdate: can(menuKey, 'update'),
      canDelete: can(menuKey, 'delete'),
    }),
    [can, menuKey]
  );
}

/**
 * Dropdown Filter Tenant khusus Super Admin (tersinkronisasi global antar halaman).
 * Untuk Owner/Admin biasa otomatis tidak dirender (null).
 */
export function SuperAdminTenantFilter({
  className = '',
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const { isSuperAdmin, tenants, selectedTenantId, setSelectedTenantId } = useAdminTenant();
  if (!isSuperAdmin || tenants.length === 0) return null;

  return (
    <div className={`relative inline-flex items-center ${className}`}>
      <Building2 className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-blue-600" />
      <select
        value={selectedTenantId}
        onChange={(e) => setSelectedTenantId(e.target.value)}
        aria-label="Filter Tenant"
        className={`${
          compact ? 'h-9 text-xs' : 'h-10 text-xs'
        } rounded-xl border border-blue-200 bg-blue-50/70 pl-8 pr-3 font-semibold text-blue-900 shadow-2xs focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer`}
      >
        <option value="">Tenant: Semua Tenant ({tenants.length})</option>
        {tenants.map((t) => (
          <option key={t.id} value={t.id}>
            Tenant: {t.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Badge nama Tenant ringkas untuk baris tabel/inspektor (hanya tampil bagi Super Admin).
 */
export function TenantBadge({ tenantId }: { tenantId: string | null | undefined }) {
  const { isSuperAdmin, getTenantName } = useAdminTenant();
  if (!isSuperAdmin || !tenantId) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-blue-700 ring-1 ring-blue-200/80 whitespace-nowrap">
      <Building2 className="h-2.5 w-2.5 shrink-0" />
      <span>{getTenantName(tenantId)}</span>
    </span>
  );
}

export function AdminShell({
  session,
  activePeriodLabel,
  pendingPaymentCount,
  tenantOptions = [],
  children,
}: {
  session: SessionProfile;
  activePeriodLabel: string;
  pendingPaymentCount: number;
  tenantOptions?: AdminTenantOption[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  // Accordion eksklusif: default tertutup (null), otomatis terbuka bila route berada di dalam sub-folder
  const [openAccordion, setOpenAccordion] = React.useState<string | null>(() => {
    const matched = SIDEBAR_ITEMS.find(
      (it) =>
        it.children &&
        it.children.length > 0 &&
        (it.matchPrefixes
          ? it.matchPrefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`))
          : pathname === it.href || pathname.startsWith(`${it.href}/`))
    );
    return matched ? matched.href : null;
  });
  const [profileMenuOpen, setProfileMenuOpen] = React.useState(false);
  const [quickSearch, setQuickSearch] = React.useState('');
  const [clockText, setClockText] = React.useState('');
  const [signingOut, setSigningOut] = React.useState(false);
  const [selectedTenantId, setSelectedTenantIdState] = React.useState('');
  const [livePendingCount, setLivePendingCount] = React.useState(pendingPaymentCount);
  const [liveUnreadMessages, setLiveUnreadMessages] = React.useState(0);
  const [livePeriodLabel, setLivePeriodLabel] = React.useState(activePeriodLabel);
  const [liveTenants, setLiveTenants] = React.useState<AdminTenantOption[]>(tenantOptions);
  const [livePermissions, setLivePermissions] = React.useState<PermissionMatrix>(() =>
    resolveEffectivePermissions(
      session.profile.role,
      session.customRole?.permissions ?? null,
      session.profile.menu_permissions ?? null
    )
  );
  const [liveCustomRoleName, setLiveCustomRoleName] = React.useState<string | null>(
    session.customRole?.name ?? null
  );
  const [globalComposeOpen, setGlobalComposeOpen] = React.useState(false);
  const [globalComposePreset, setGlobalComposePreset] =
    React.useState<ComposeMessagePreset | null>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const matched = SIDEBAR_ITEMS.find(
      (it) =>
        it.children &&
        it.children.length > 0 &&
        (it.matchPrefixes
          ? it.matchPrefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`))
          : pathname === it.href || pathname.startsWith(`${it.href}/`))
    );
    setOpenAccordion(matched ? matched.href : null);
  }, [pathname]);

  const openComposeMessage = React.useCallback((preset?: ComposeMessagePreset) => {
    setGlobalComposePreset(preset ?? null);
    setGlobalComposeOpen(true);
  }, []);

  const isSuperAdmin = session.profile.role === 'super_admin';

  React.useEffect(() => {
    setLivePendingCount(pendingPaymentCount);
  }, [pendingPaymentCount]);

  React.useEffect(() => {
    setLivePeriodLabel(activePeriodLabel);
  }, [activePeriodLabel]);

  React.useEffect(() => {
    setLiveTenants(tenantOptions);
  }, [tenantOptions]);

  // Sinkronisasi real-time badge antrian Verifikasi, Periode Aktif & daftar Tenant di Top Bar
  const refreshShellMeta = React.useCallback(async () => {
    try {
      const supabase = createClient();
      const pendingQuery = supabase
        .from('payments')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');
      if (isSuperAdmin && selectedTenantId) {
        pendingQuery.eq('tenant_id', selectedTenantId);
      }

      const periodQuery = supabase
        .from('arisan_periods')
        .select('name')
        .eq('is_active', true)
        .order('start_date', { ascending: false })
        .limit(1);
      if (isSuperAdmin && selectedTenantId) {
        periodQuery.eq('tenant_id', selectedTenantId);
      }

      const [pendingRes, periodRes, tenantsRes] = await Promise.all([
        pendingQuery,
        periodQuery,
        isSuperAdmin
          ? supabase.from('tenants').select('id, name, status').order('name', { ascending: true })
          : Promise.resolve({ data: null }),
      ]);

      if (typeof pendingRes.count === 'number') {
        setLivePendingCount(pendingRes.count);
      }
      if (periodRes.data?.[0]?.name) {
        setLivePeriodLabel(periodRes.data[0].name);
      }
      if (isSuperAdmin && Array.isArray(tenantsRes.data)) {
        setLiveTenants(tenantsRes.data as AdminTenantOption[]);
      }
    } catch {
      // Abaikan gangguan jaringan sementara pada background refresh
    }
  }, [isSuperAdmin, selectedTenantId]);

  React.useEffect(() => {
    if (isSuperAdmin) {
      void refreshShellMeta();
    }
  }, [isSuperAdmin, selectedTenantId, refreshShellMeta]);

  const refreshMyPermissions = React.useCallback(async () => {
    if (isSuperAdmin) return;
    try {
      const supabase = createClient();
      const { data: prof } = await supabase
        .from('profiles')
        .select('role, custom_role_id, menu_permissions')
        .eq('id', session.userId)
        .maybeSingle();
      if (!prof) return;
      let rolePerms = null;
      let roleName: string | null = null;
      if (prof.custom_role_id) {
        const { data: roleRow } = await supabase
          .from('app_roles')
          .select('name, permissions')
          .eq('id', prof.custom_role_id)
          .maybeSingle();
        rolePerms = roleRow?.permissions ?? null;
        roleName = roleRow?.name ?? null;
      }
      setLiveCustomRoleName(roleName);
      setLivePermissions(
        resolveEffectivePermissions(prof.role, rolePerms, prof.menu_permissions ?? null)
      );
    } catch {
      // Abaikan gangguan jaringan sementara
    }
  }, [isSuperAdmin, session.userId]);

  const realtimeStatus = useSupabaseRealtime(
    ['payments', 'arisan_periods', 'app_settings', 'tenants', 'profiles', 'app_roles'],
    () => {
      void refreshShellMeta();
      void refreshMyPermissions();
    }
  );

  // Pulihkan pilihan tenant Super Admin dari sessionStorage
  React.useEffect(() => {
    if (!isSuperAdmin || typeof window === 'undefined') return;
    try {
      const saved = window.sessionStorage.getItem('arisan_sa_tenant_id') ?? '';
      if (saved && tenantOptions.some((t) => t.id === saved)) {
        setSelectedTenantIdState(saved);
      }
    } catch {
      // Abaikan bila storage tidak tersedia
    }
  }, [isSuperAdmin, tenantOptions]);

  const setSelectedTenantId = React.useCallback((tid: string) => {
    setSelectedTenantIdState(tid);
    try {
      if (typeof window !== 'undefined') {
        if (tid) window.sessionStorage.setItem('arisan_sa_tenant_id', tid);
        else window.sessionStorage.removeItem('arisan_sa_tenant_id');
      }
    } catch {
      // Abaikan
    }
  }, []);

  const tenantNameMap = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const t of liveTenants) m.set(t.id, t.name);
    return m;
  }, [liveTenants]);

  const getTenantName = React.useCallback(
    (tid: string | null | undefined) => {
      if (!tid) return '-';
      return tenantNameMap.get(tid) ?? `${tid.slice(0, 8)}...`;
    },
    [tenantNameMap]
  );

  const can = React.useCallback(
    (menuKey: AppMenuKey, action: CrudAction = 'view') => {
      if (isSuperAdmin) return true;
      return canPerformAction(livePermissions, menuKey, action);
    },
    [isSuperAdmin, livePermissions]
  );

  const tenantCtxValue = React.useMemo<AdminTenantContextValue>(
    () => ({
      session,
      isSuperAdmin,
      tenants: liveTenants,
      selectedTenantId: isSuperAdmin ? selectedTenantId : '',
      setSelectedTenantId,
      getTenantName,
      openComposeMessage,
      permissions: livePermissions,
      can,
    }),
    [
      session,
      isSuperAdmin,
      liveTenants,
      selectedTenantId,
      setSelectedTenantId,
      getTenantName,
      openComposeMessage,
      livePermissions,
      can,
    ]
  );

  // Jam WIB hidup di top bar + shortcut F1 untuk Quick Search
  React.useEffect(() => {
    setClockText(headerTanggalJamWIB(new Date()));
    const timer = window.setInterval(() => {
      setClockText(headerTanggalJamWIB(new Date()));
    }, 30000);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickSearch.trim();
    if (!q) return;
    router.push(`/admin/konsumen?q=${encodeURIComponent(q)}`);
  };

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      window.sessionStorage.removeItem('arisan_sa_tenant_id');
    } catch {
      // Abaikan bila storage tidak tersedia
    }
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.replace('/login');
  };

  const visibleNav = React.useMemo(() => {
    const out: NavItem[] = [];
    for (const it of SIDEBAR_ITEMS) {
      if (it.superAdminOnly && !isSuperAdmin) continue;
      if (it.children && it.children.length > 0) {
        const visibleChildren = it.children.filter((c) => can(c.menuKey, 'view'));
        if (visibleChildren.length > 0) {
          out.push({ ...it, children: visibleChildren });
        }
        continue;
      }
      if (it.menuKey && !can(it.menuKey, 'view')) continue;
      out.push(it);
    }
    return out;
  }, [isSuperAdmin, can]);

  const activeRouteMenuKey = React.useMemo(() => getMenuKeyForPath(pathname), [pathname]);
  const isCurrentRouteAllowed = React.useMemo(() => {
    if (isSuperAdmin || !activeRouteMenuKey) return true;
    return can(activeRouteMenuKey, 'view');
  }, [isSuperAdmin, activeRouteMenuKey, can]);

  const firstAllowedHref = React.useMemo(() => {
    for (const item of visibleNav) {
      if (item.children && item.children.length > 0) return item.children[0].href;
      return item.href;
    }
    return '/admin/dashboard';
  }, [visibleNav]);

  const initials = session.profile.full_name
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? '')
    .join('');

  const renderSidebarContent = (isCompact: boolean, onItemClick?: () => void) => (
    <div className="flex h-full flex-col bg-gradient-to-b from-[#065F46] via-[#047857] to-[#0F766E] text-white">
      {/* Brand Header */}
      <div className={`flex items-center gap-3 border-b border-white/15 h-16 ${isCompact ? 'justify-center px-2' : 'px-5'}`}>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white ring-1 ring-white/25 shadow-sm">
          <Gift className="h-5 w-5" />
        </div>
        {!isCompact && (
          <div className="min-w-0">
            <p className="truncate text-[15px] font-bold tracking-tight text-white">
              Arisan Paket ERP
            </p>
            <p className="truncate text-[11px] font-medium text-emerald-100/80">
              {session.tenantName ?? 'Multi-Tenant SaaS'}
            </p>
          </div>
        )}
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Menu Utama Admin">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const active = item.matchPrefixes
            ? item.matchPrefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`))
            : pathname === item.href || pathname.startsWith(`${item.href}/`);

          // Sub-folder Accordion (default tertutup, animasi halus, eksklusif)
          if (item.children && item.children.length > 0) {
            const isOpen = openAccordion === item.href;
            const panelId = `accordion-${item.href.replace(/[^a-z0-9]+/gi, '-')}`;
            return (
              <div key={item.href} className="space-y-0.5">
                <button
                  type="button"
                  title={isCompact ? item.label : undefined}
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => {
                    if (isCompact) {
                      setCollapsed(false);
                      setOpenAccordion(item.href);
                    } else {
                      setOpenAccordion((prev) => (prev === item.href ? null : item.href));
                    }
                  }}
                  className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] transition-all cursor-pointer ${
                    active
                      ? 'bg-white/20 text-white font-semibold ring-1 ring-white/25'
                      : isOpen
                        ? 'bg-white/12 text-white font-semibold'
                        : 'text-emerald-50/90 font-medium hover:bg-white/10 hover:text-white'
                  } ${isCompact ? 'justify-center px-2' : ''}`}
                >
                  {active && (
                    <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-emerald-200" />
                  )}
                  <Icon
                    className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                      active || isOpen
                        ? 'text-white'
                        : 'text-emerald-200/85 group-hover:text-white'
                    }`}
                  />
                  {!isCompact && (
                    <>
                      <span className="truncate flex-1 text-left">{item.label}</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ease-out ${
                          isOpen
                            ? 'rotate-180 text-white'
                            : 'rotate-0 text-emerald-200/80'
                        }`}
                      />
                    </>
                  )}
                </button>

                {!isCompact && (
                  <div
                    id={panelId}
                    role="region"
                    aria-label={`Sub-menu ${item.label}`}
                    className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                      isOpen
                        ? 'grid-rows-[1fr] opacity-100'
                        : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                    }`}
                  >
                    <div className="overflow-hidden">
                      <div className="ml-4 mt-0.5 border-l-2 border-white/20 pl-2.5 py-0.5 space-y-0.5">
                        {item.children.map((child) => {
                          const ChildIcon = child.icon;
                          const childActive =
                            pathname === child.href || pathname.startsWith(`${child.href}/`);
                          return (
                            <Link
                              key={child.href}
                              href={child.href}
                              tabIndex={isOpen ? 0 : -1}
                              onClick={onItemClick}
                              className={`group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] transition-all ${
                                childActive
                                  ? 'bg-white text-emerald-900 font-semibold shadow-sm shadow-emerald-950/20'
                                  : 'text-emerald-50/85 font-medium hover:bg-white/10 hover:text-white'
                              }`}
                            >
                              <ChildIcon
                                className={`h-4 w-4 shrink-0 ${
                                  childActive
                                    ? 'text-emerald-700'
                                    : 'text-emerald-200/80 group-hover:text-white'
                                }`}
                              />
                              <span className="truncate">{child.label}</span>
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          }

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onItemClick}
              title={isCompact ? item.label : undefined}
              className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] transition-all ${
                active
                  ? 'bg-white text-emerald-900 font-semibold shadow-sm shadow-emerald-950/20'
                  : 'text-emerald-50/90 font-medium hover:bg-white/10 hover:text-white'
              } ${isCompact ? 'justify-center px-2' : ''}`}
            >
              <Icon
                className={`h-[18px] w-[18px] shrink-0 ${
                  active ? 'text-emerald-700' : 'text-emerald-200/85 group-hover:text-white'
                }`}
              />
              {!isCompact && <span className="truncate">{item.label}</span>}
              {!isCompact && item.href === '/admin/verifikasi-setoran' && livePendingCount > 0 && (
                <span
                  className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    active ? 'bg-amber-100 text-amber-900' : 'bg-amber-400 text-amber-950'
                  }`}
                >
                  {livePendingCount}
                </span>
              )}
              {!isCompact && item.href === '/admin/pesan' && liveUnreadMessages > 0 && (
                <span className="ml-auto rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white shadow-2xs">
                  {liveUnreadMessages > 99 ? '99+' : liveUnreadMessages}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );

  return (
    <AdminTenantContext.Provider value={tenantCtxValue}>
      <div className="min-h-screen flex bg-[#F6F8FC]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:flex-col border-r border-emerald-950/25 bg-[#065F46] transition-all duration-200 ${
          collapsed ? 'lg:w-[74px]' : 'lg:w-60'
        }`}
      >
        {renderSidebarContent(collapsed)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-slate-900/50 backdrop-blur-[1px]"
          onClick={() => setMobileOpen(false)}
        >
          <div
            className="relative w-64 max-w-[85vw] bg-[#065F46] shadow-2xl border-r border-emerald-950/25"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Tutup menu"
              className="absolute right-3 top-4 rounded-lg p-1.5 text-emerald-100 hover:bg-white/15 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
            {renderSidebarContent(false, () => setMobileOpen(false))}
          </div>
        </div>
      )}

      {/* Main Column */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${
          collapsed ? 'lg:pl-[74px]' : 'lg:pl-60'
        }`}
      >
        {/* Top Global Header Bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/95 px-4 sm:px-6 backdrop-blur">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Buka menu"
              className="lg:hidden rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? 'Perluas sidebar menu' : 'Ciutkan sidebar menu'}
              title={collapsed ? 'Perluas Sidebar' : 'Ciutkan Sidebar'}
              className="hidden lg:inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-blue-50 hover:border-blue-200 hover:text-blue-600 transition-colors cursor-pointer"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4.5 w-4.5" />
              ) : (
                <PanelLeftClose className="h-4.5 w-4.5" />
              )}
            </button>

            <form onSubmit={handleQuickSearch} className="relative hidden sm:block w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="search"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Cari konsumen, no. kontrak, kolektor..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-10 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-400">
                F1
              </kbd>
            </form>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Global Tenant Switcher khusus Super Admin (di sebelah Periode Aktif) */}
            {isSuperAdmin && liveTenants.length > 0 && (
              <div className="relative inline-flex items-center">
                <Building2 className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-blue-600" />
                <select
                  value={selectedTenantId}
                  onChange={(e) => setSelectedTenantId(e.target.value)}
                  aria-label="Pilih Tenant Aktif"
                  className="h-9 max-w-[190px] sm:max-w-none rounded-xl border border-blue-200 bg-blue-50/70 pl-8 pr-3 text-xs font-semibold text-blue-900 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
                >
                  <option value="">Semua Tenant ({liveTenants.length})</option>
                  {liveTenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Periode Aktif Pill */}
            <div className="hidden xl:inline-flex items-center gap-2 rounded-full border border-emerald-200/70 bg-emerald-50/70 px-3 py-1.5 text-xs font-medium text-emerald-800">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>Periode Aktif: {livePeriodLabel}</span>
            </div>

            {/* Tanggal & Jam WIB */}
            {clockText && (
              <span className="hidden md:inline-block text-xs font-medium text-slate-500 whitespace-nowrap">
                {clockText}
              </span>
            )}

            {/* Realtime Connected Pill */}
            <div
              title={
                realtimeStatus === 'subscribed'
                  ? 'Terhubung ke Supabase Realtime — data otomatis diperbarui tanpa refresh'
                  : 'Menghubungkan ke Supabase Realtime...'
              }
              className={`hidden lg:inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                realtimeStatus === 'subscribed'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : realtimeStatus === 'error'
                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-slate-50 text-slate-600'
              }`}
            >
              {realtimeStatus === 'subscribed' ? (
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                </span>
              ) : (
                <Database className="h-3.5 w-3.5" />
              )}
              <span>
                {realtimeStatus === 'subscribed'
                  ? 'Realtime Aktif'
                  : realtimeStatus === 'error'
                    ? 'DB Terhubung'
                    : 'Menghubungkan...'}
              </span>
            </div>

            {/* Panel Pusat Notifikasi Realtime (Lonceng + Badge Total + Dropdown + Toast) */}
            <NotificationCenter
              variant="admin"
              session={session}
              selectedTenantId={isSuperAdmin ? selectedTenantId : ''}
              tenants={liveTenants}
              initialBadgeCount={livePendingCount}
              onCountsChange={({ unreadMessages, pendingPayments }) => {
                setLiveUnreadMessages(unreadMessages);
                setLivePendingCount(pendingPayments);
              }}
            />

            {/* User Profile Pill + Logout Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                className="flex items-center gap-2.5 rounded-full border border-slate-200 bg-white py-1 pl-1.5 pr-3 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
                  {initials || 'AD'}
                </span>
                <div className="hidden sm:block text-left leading-tight">
                  <p className="text-xs font-semibold text-slate-900 max-w-[160px] truncate">
                    {session.profile.full_name}
                  </p>
                  <p className="text-[11px] text-slate-500 max-w-[160px] truncate">
                    Role: {liveCustomRoleName ?? USER_ROLE_LABELS[session.profile.role]}
                  </p>
                </div>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>

              {profileMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setProfileMenuOpen(false)}
                  />
                  <div className="absolute right-0 mt-2 w-56 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg z-40">
                    <div className="border-b border-slate-100 px-3 py-2">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {session.profile.full_name}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">{session.email}</p>
                      <p className="text-[11px] text-blue-600 font-medium mt-0.5">
                        {session.tenantName ?? 'Platform Multi-Tenant'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleLogout}
                      disabled={signingOut}
                      className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>{signingOut ? 'Keluar...' : 'Keluar dari Aplikasi'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Page Content — penuh mengikuti lebar monitor agar DataTable muat 1 layar */}
        <main className="flex-1 px-3 py-5 sm:px-5 lg:px-6 w-full">
          {isCurrentRouteAllowed ? (
            children
          ) : (
            <div className="mx-auto mt-12 max-w-lg rounded-2xl border border-rose-200/80 bg-white p-8 text-center shadow-xs">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
                <ShieldAlert className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-lg font-bold text-slate-900">Akses Halaman Dibatasi</h2>
              <p className="mt-1.5 text-sm text-slate-500">
                Akun Anda belum memiliki hak akses <strong>Lihat</strong> untuk menu ini berdasarkan
                pengaturan <strong>Role &amp; Permission</strong> atau <strong>Manajemen User</strong>.
              </p>
              <Link
                href={firstAllowedHref}
                className="mt-5 inline-flex h-10 items-center justify-center rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Kembali ke Menu Tersedia
              </Link>
            </div>
          )}
        </main>

        {/* Footer Resmi: Copyright CV. Sulut Palakat Jaya (kiri) & Hak Pakai Tenant + S&K (kanan) */}
        <AppLegalFooter
          context="admin"
          tenantName={session.tenantName}
          isSuperAdmin={isSuperAdmin}
        />
      </div>
      </div>

      {/* Modal Kirim Pesan Global — dapat dipicu dari modul sidebar mana pun */}
      <ComposeMessageModal
        open={globalComposeOpen}
        onClose={() => setGlobalComposeOpen(false)}
        session={session}
        tenants={liveTenants}
        preset={globalComposePreset}
      />
    </AdminTenantContext.Provider>
  );
}
