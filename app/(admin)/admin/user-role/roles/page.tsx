'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Building2,
  Copy,
  Edit3,
  Globe2,
  Lock,
  Plus,
  Power,
  Search,
  ShieldCheck,
  Trash2,
  UserCog,
  Users,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { fetchAppRoles, fetchProfiles, fetchTenants } from '@/lib/queries';
import {
  defaultPermissionsForBaseRole,
  parsePermissionMatrix,
  ROLE_LEVEL_META,
  serializePermissionsForLevel,
  summarizePermissions,
  type PermissionMatrix,
  type RoleLevel,
} from '@/lib/permissions';
import { USER_ROLE_LABELS } from '@/lib/constants';
import type { AppRole, Json, Profile, Tenant, UserRole } from '@/lib/types';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Input,
  Modal,
  Select,
  Spinner,
  Table,
  Tbody,
  Td,
  Textarea,
  Th,
  Thead,
  Tr,
  useToast,
} from '@/components/ui';
import { TenantBadge, useAdminTenant, useMenuPermission } from '@/components/AdminShell';
import { PermissionMatrixEditor } from '@/components/PermissionMatrixEditor';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { useSupabaseRealtime } from '@/lib/useRealtime';

type LevelFilter = 'all' | RoleLevel;
type StatusFilter = 'all' | 'active' | 'inactive';

/**
 * Halaman Role & Permission (/admin/user-role/roles)
 * Membuat & mengatur template role berdasarkan Level Tenant (akses semua kolektor & konsumen tenant)
 * dan Level Kolektor (akses binaan kolektor sendiri, 0% HPP).
 */
export default function AdminRolesPermissionPage() {
  const toast = useToast();
  const { session, isSuperAdmin, selectedTenantId } = useAdminTenant();
  const { canCreate, canUpdate, canDelete } = useMenuPermission('user_role_roles');
  const callerBaseRole: UserRole = session?.profile.role ?? 'admin';
  const callerTenantId = session?.profile.tenant_id ?? '';

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [roles, setRoles] = React.useState<AppRole[]>([]);
  const [profiles, setProfiles] = React.useState<Profile[]>([]);
  const [tenants, setTenants] = React.useState<Tenant[]>([]);
  const [showGuide, setShowGuide] = React.useState(false);

  // Filters
  const [search, setSearch] = React.useState('');
  const [levelFilter, setLevelFilter] = React.useState<LevelFilter>('all');
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>('all');

  // Modal Create / Edit Role
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editingRole, setEditingRole] = React.useState<AppRole | null>(null);
  const [isViewOnlyModal, setIsViewOnlyModal] = React.useState(false);
  const [formCode, setFormCode] = React.useState('');
  const [formName, setFormName] = React.useState('');
  const [formDesc, setFormDesc] = React.useState('');
  const [formLevel, setFormLevel] = React.useState<RoleLevel>('tenant');
  const [formBaseRole, setFormBaseRole] = React.useState<'owner' | 'admin' | 'collector'>('admin');
  const [formTenantId, setFormTenantId] = React.useState(''); // '' = Global template (Super Admin)
  const [formActive, setFormActive] = React.useState(true);
  const [formMatrix, setFormMatrix] = React.useState<PermissionMatrix>(() =>
    defaultPermissionsForBaseRole('admin')
  );
  const [saving, setSaving] = React.useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = React.useState<AppRole | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [rList, pList, tList] = await Promise.all([
        fetchAppRoles(supabase),
        fetchProfiles(supabase),
        fetchTenants(supabase),
      ]);
      setRoles(rList);
      setProfiles(pList);
      setTenants(tList);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Gagal memuat daftar role & permission.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load(false);
  }, [load]);

  useSupabaseRealtime(['app_roles', 'profiles', 'tenants'], () => {
    void load(true);
  });

  // Count users assigned per custom_role_id
  const userCountByRole = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const p of profiles) {
      if (selectedTenantId && p.tenant_id !== selectedTenantId) continue;
      if (p.custom_role_id) {
        m.set(p.custom_role_id, (m.get(p.custom_role_id) ?? 0) + 1);
      }
    }
    return m;
  }, [profiles, selectedTenantId]);

  // Scope roles: Super Admin sees all (or Global + selected tenant); Tenant admin sees Global + own tenant
  const scopedRoles = React.useMemo(() => {
    return roles.filter((r) => {
      if (isSuperAdmin && selectedTenantId) {
        return r.tenant_id === null || r.tenant_id === selectedTenantId;
      }
      return true;
    });
  }, [roles, isSuperAdmin, selectedTenantId]);

  const filteredRoles = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedRoles.filter((r) => {
      if (levelFilter !== 'all' && r.level !== levelFilter) return false;
      if (statusFilter === 'active' && !r.is_active) return false;
      if (statusFilter === 'inactive' && r.is_active) return false;
      if (q) {
        const hay = `${r.code} ${r.name} ${r.description ?? ''} ${r.level} ${r.base_role}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedRoles, search, levelFilter, statusFilter]);

  const activeRolesCount = scopedRoles.filter((r) => r.is_active).length;
  const tenantLevelCount = scopedRoles.filter((r) => r.level === 'tenant').length;
  const collectorLevelCount = scopedRoles.filter((r) => r.level === 'collector').length;
  const totalLinkedUsers = Array.from(userCountByRole.values()).reduce((s, n) => s + n, 0);

  const canModifyRole = (r: AppRole): boolean => {
    if (!canUpdate) return false;
    if (isSuperAdmin) return true;
    if (r.is_system || r.tenant_id === null) return false;
    if (r.tenant_id !== callerTenantId) return false;
    if (callerBaseRole === 'admin' && r.base_role === 'owner') return false;
    return true;
  };

  const canDeleteRole = (r: AppRole): boolean => {
    if (!canDelete || r.is_system) return false;
    if (isSuperAdmin) return true;
    if (r.tenant_id !== callerTenantId) return false;
    if (callerBaseRole === 'admin' && r.base_role === 'owner') return false;
    return true;
  };

  const openCreateModal = () => {
    setEditingRole(null);
    setIsViewOnlyModal(false);
    setFormCode('');
    setFormName('');
    setFormDesc('');
    setFormLevel('tenant');
    setFormBaseRole('admin');
    setFormTenantId(isSuperAdmin ? selectedTenantId || '' : callerTenantId);
    setFormActive(true);
    setFormMatrix(defaultPermissionsForBaseRole('admin'));
    setModalOpen(true);
  };

  const openEditModal = (r: AppRole) => {
    const editable = canModifyRole(r);
    const lvl = (r.level === 'collector' ? 'collector' : 'tenant') as RoleLevel;
    setEditingRole(r);
    setIsViewOnlyModal(!editable);
    setFormCode(r.code);
    setFormName(r.name);
    setFormDesc(r.description ?? '');
    setFormLevel(lvl);
    setFormBaseRole(r.base_role === 'owner' ? 'owner' : r.base_role === 'collector' ? 'collector' : 'admin');
    setFormTenantId(r.tenant_id ?? '');
    setFormActive(r.is_active);
    setFormMatrix(
      parsePermissionMatrix(r.permissions, defaultPermissionsForBaseRole(r.base_role))
    );
    setModalOpen(true);
  };

  const openDuplicateModal = (r: AppRole) => {
    const lvl = (r.level === 'collector' ? 'collector' : 'tenant') as RoleLevel;
    const nextBase: 'owner' | 'admin' | 'collector' =
      lvl === 'collector'
        ? 'collector'
        : r.base_role === 'owner' && (isSuperAdmin || callerBaseRole === 'owner')
          ? 'owner'
          : 'admin';
    setEditingRole(null);
    setIsViewOnlyModal(false);
    setFormCode(`${r.code}_KUSTOM`);
    setFormName(`${r.name} (Salinan)`);
    setFormDesc(r.description ?? '');
    setFormLevel(lvl);
    setFormBaseRole(nextBase);
    setFormTenantId(isSuperAdmin ? selectedTenantId || r.tenant_id || '' : callerTenantId);
    setFormActive(true);
    setFormMatrix(
      parsePermissionMatrix(r.permissions, defaultPermissionsForBaseRole(nextBase))
    );
    setModalOpen(true);
  };

  const handleSelectLevel = (nextLevel: RoleLevel) => {
    if (isViewOnlyModal || editingRole?.is_system) return;
    setFormLevel(nextLevel);
    if (nextLevel === 'collector') {
      setFormBaseRole('collector');
      setFormMatrix(defaultPermissionsForBaseRole('collector'));
    } else {
      const nextBase = formBaseRole === 'owner' && (isSuperAdmin || callerBaseRole === 'owner') ? 'owner' : 'admin';
      setFormBaseRole(nextBase);
      setFormMatrix(defaultPermissionsForBaseRole(nextBase));
    }
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewOnlyModal) {
      setModalOpen(false);
      return;
    }
    const cleanCode = formCode
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (cleanCode.length < 2) {
      toast.error('Kode role tidak valid', 'Minimal 2 karakter huruf/angka/garis bawah.');
      return;
    }
    if (formName.trim().length < 2) {
      toast.error('Nama role wajib diisi', 'Minimal 2 karakter.');
      return;
    }

    setSaving(true);
    try {
      const supabase = createClient();
      const serializedPerms = serializePermissionsForLevel(
        formMatrix,
        formLevel,
        false
      ) as unknown as Exclude<Json, null>;
      const effectiveBaseRole: UserRole =
        formLevel === 'collector' ? 'collector' : formBaseRole === 'owner' ? 'owner' : 'admin';
      const targetTenantId = isSuperAdmin ? formTenantId || null : callerTenantId || null;

      if (editingRole) {
        const { error: updErr } = await supabase
          .from('app_roles')
          .update({
            code: cleanCode,
            name: formName.trim(),
            description: formDesc.trim() || null,
            level: editingRole.is_system ? editingRole.level : formLevel,
            base_role: editingRole.is_system ? editingRole.base_role : effectiveBaseRole,
            tenant_id: editingRole.is_system ? editingRole.tenant_id : targetTenantId,
            permissions: serializedPerms,
            is_active: formActive,
          })
          .eq('id', editingRole.id);
        if (updErr) throw new Error(updErr.message);
        toast.success(
          'Role & Permission diperbarui',
          `Perubahan izin "${formName.trim()}" langsung berlaku real-time ke seluruh user terkait.`
        );
      } else {
        const { error: insErr } = await supabase.from('app_roles').insert({
          code: cleanCode,
          name: formName.trim(),
          description: formDesc.trim() || null,
          level: formLevel,
          base_role: effectiveBaseRole,
          tenant_id: targetTenantId,
          permissions: serializedPerms,
          is_active: formActive,
          is_system: false,
        });
        if (insErr) throw new Error(insErr.message);
        toast.success(
          'Role baru dibuat',
          `Role "${formName.trim()}" (${ROLE_LEVEL_META[formLevel].label}) siap ditetapkan di Manajemen User.`
        );
      }

      setModalOpen(false);
      await load(true);
    } catch (err) {
      toast.error('Gagal menyimpan role', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (r: AppRole) => {
    if (!canModifyRole(r)) return;
    try {
      const supabase = createClient();
      const { error: updErr } = await supabase
        .from('app_roles')
        .update({ is_active: !r.is_active })
        .eq('id', r.id);
      if (updErr) throw new Error(updErr.message);
      toast.success(
        r.is_active ? 'Role dinonaktifkan' : 'Role diaktifkan',
        r.name
      );
      await load(true);
    } catch (err) {
      toast.error('Gagal mengubah status role', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const supabase = createClient();
      const { error: delErr } = await supabase
        .from('app_roles')
        .delete()
        .eq('id', deleteTarget.id);
      if (delErr) throw new Error(delErr.message);
      toast.success('Role dihapus', `"${deleteTarget.name}" telah dihapus.`);
      setDeleteTarget(null);
      await load(true);
    } catch (err) {
      toast.error('Gagal menghapus role', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <Spinner label="Memuat daftar role & permission..." />;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 mb-1">
            <span>User &amp; Role</span>
            <span>/</span>
            <span>Role &amp; Permission</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Role &amp; Permission
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Buat dan atur template role berdasarkan <strong>Level Tenant</strong> (akses semua kolektor
            &amp; konsumen di bawah tenant) dan <strong>Level Kolektor</strong> (akses binaan sendiri).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <UsageGuideToggleButton
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
          />
          <Link href="/admin/user-role/users">
            <Button variant="outline" size="md">
              <UserCog className="h-4 w-4 text-blue-600" />
              Manajemen User
            </Button>
          </Link>
          {canCreate && (
            <Button size="md" onClick={openCreateModal}>
              <Plus className="h-4 w-4" />
              Buat Role Baru
            </Button>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load(false)} />}

      <UsageGuideBanner
        open={showGuide}
        onToggle={() => setShowGuide((v) => !v)}
        title="Petunjuk Pemakaian — Role & Permission (Level Tenant & Kolektor)"
        summary="Kelola template hak akses berbasis level cakupan data (Tenant vs Kolektor) serta matriks CRUD setiap halaman menu"
        steps={[
          <>
            <strong>Perbedaan 2 Level Role:</strong> <strong>Level Tenant</strong> (<code>Owner</code> /{' '}
            <code>Admin</code>) dapat mengakses <em>seluruh data kolektor, konsumen, kontrak, dan setoran di bawah
            tenant tersebut</em> (terisolasi aman dari tenant lain). Sedangkan <strong>Level Kolektor</strong> (
            <code>Collector</code>) hanya mengakses Mobile PWA untuk <em>konsumen &amp; setoran binaannya sendiri</em>{' '}
            tanpa akses HPP/margin.
          </>,
          <>
            <strong>Membuat Role Baru:</strong> Klik <strong>+ Buat Role Baru</strong>, pilih kartu{' '}
            <em>Level Tenant</em> atau <em>Level Kolektor</em>, isi kode &amp; nama role (mis.{' '}
            <em>Admin Verifikator</em>, <em>Koordinator Wilayah</em>), lalu centang hak akses{' '}
            <strong>Lihat / Tambah / Ubah / Hapus</strong> pada matriks menu di bawahnya.
          </>,
          <>
            <strong>Duplikasi Template Bawaan:</strong> Role bertanda <em>Sistem</em> bersifat global dan tidak bisa
            dihapus. Klik ikon <strong>Duplikat</strong> (<Copy className="inline h-3 w-3" />) pada baris role bawaan
            untuk menyalin seluruh matriks izinnya menjadi role kustom milik tenant Anda.
          </>,
          <>
            <strong>Penetapan ke User &amp; Kustomisasi Per-User:</strong> Setelah role dibuat, buka menu{' '}
            <strong>Manajemen User</strong> untuk menautkan role tersebut ke akun pengguna atau menyesuaikan hak CRUD
            menu secara spesifik per akun.
          </>,
        ]}
        noteLabel="Catatan Keamanan"
        note={
          <>
            Batas isolasi antar-tenant dan pemblokiran HPP bagi Kolektor tetap dijaga di level database oleh{' '}
            <strong>PostgreSQL Row Level Security (RLS)</strong>. Perubahan izin pada sebuah Role langsung tersinkron
            secara real-time ke seluruh user yang memakai role tersebut tanpa perlu logout.
          </>
        }
      />

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500">Total Role Aktif</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <ShieldCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {activeRolesCount} <span className="text-xs font-medium text-slate-400">/ {scopedRoles.length} role</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Template siap dipakai di Manajemen User</p>
        </div>

        <div className="rounded-2xl border border-blue-200/70 bg-blue-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-blue-800">Role Level Tenant</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
              <Building2 className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-blue-950">{tenantLevelCount} Role</p>
          <p className="mt-1 text-[11px] text-blue-800/80">
            Akses penuh semua kolektor &amp; konsumen tenant
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-emerald-800">Role Level Kolektor</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-emerald-950">{collectorLevelCount} Role</p>
          <p className="mt-1 text-[11px] text-emerald-800/80">
            Mobile PWA khusus konsumen binaan sendiri
          </p>
        </div>

        <div className="rounded-2xl border border-violet-200/70 bg-violet-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-violet-800">User Terhubung Role</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
              <UserCog className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-violet-950">{totalLinkedUsers} Akun</p>
          <p className="mt-1 text-[11px] text-violet-800/80">
            Dari total {profiles.length} profil pengguna terdaftar
          </p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'tenant', 'collector'] as LevelFilter[]).map((lvl) => {
            const active = levelFilter === lvl;
            const label =
              lvl === 'all'
                ? `Semua Level (${scopedRoles.length})`
                : lvl === 'tenant'
                  ? `Level Tenant (${tenantLevelCount})`
                  : `Level Kolektor (${collectorLevelCount})`;
            return (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevelFilter(lvl)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                }`}
              >
                {label}
              </button>
            );
          })}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            aria-label="Filter Status Role"
            className="h-8 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:bg-white focus:outline-none"
          >
            <option value="all">Semua Status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode atau nama role..."
            className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {/* Single-Monitor Roles DataTable */}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
        {filteredRoles.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="h-6 w-6 text-slate-400" />}
            title="Belum ada role yang sesuai filter"
            description="Ubah filter pencarian atau buat role baru berdasarkan level Tenant maupun Kolektor."
            action={
              canCreate ? (
                <Button size="sm" onClick={openCreateModal}>
                  <Plus className="h-4 w-4" />
                  Buat Role Baru
                </Button>
              ) : undefined
            }
          />
        ) : (
          <Table>
            <Thead>
              <Tr>
                <Th className="px-2.5">Kode Role</Th>
                <Th className="px-2.5">Nama &amp; Deskripsi Role</Th>
                <Th className="px-2.5">Level &amp; Cakupan Data</Th>
                <Th className="px-2.5">Role Dasar DB</Th>
                <Th className="px-2.5">Ringkasan Izin Menu (CRUD)</Th>
                <Th className="px-2.5 text-center">User</Th>
                <Th className="px-2.5">Status</Th>
                <Th className="px-2.5 text-right">Aksi</Th>
              </Tr>
            </Thead>
            <Tbody>
              {filteredRoles.map((r) => {
                const lvl = (r.level === 'collector' ? 'collector' : 'tenant') as RoleLevel;
                const matrix = parsePermissionMatrix(
                  r.permissions,
                  defaultPermissionsForBaseRole(r.base_role)
                );
                const sum = summarizePermissions(matrix, lvl, false);
                const linkedCount = userCountByRole.get(r.id) ?? 0;
                const editable = canModifyRole(r);
                const deletable = canDeleteRole(r);

                return (
                  <Tr key={r.id}>
                    <Td className="px-2.5 align-top">
                      <p className="font-mono text-xs font-bold text-slate-900">{r.code}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {r.is_system ? (
                          <span className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                            <Lock className="h-2.5 w-2.5" />
                            Sistem
                          </span>
                        ) : null}
                        {r.tenant_id === null ? (
                          <span className="inline-flex items-center gap-0.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                            <Globe2 className="h-2.5 w-2.5" />
                            Global
                          </span>
                        ) : (
                          isSuperAdmin && <TenantBadge tenantId={r.tenant_id} />
                        )}
                      </div>
                    </Td>

                    <Td className="px-2.5 align-top max-w-[260px]">
                      <p className="text-xs font-bold text-slate-900">{r.name}</p>
                      {r.description && (
                        <p className="mt-0.5 text-[11px] text-slate-500 line-clamp-2 leading-snug">
                          {r.description}
                        </p>
                      )}
                    </Td>

                    <Td className="px-2.5 align-top">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          lvl === 'tenant'
                            ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200/80'
                            : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80'
                        }`}
                      >
                        {lvl === 'tenant' ? (
                          <Building2 className="h-3 w-3" />
                        ) : (
                          <Users className="h-3 w-3" />
                        )}
                        {ROLE_LEVEL_META[lvl].label}
                      </span>
                      <p className="mt-1 text-[10.5px] text-slate-500 leading-tight">
                        {ROLE_LEVEL_META[lvl].scopeSummary}
                      </p>
                    </Td>

                    <Td className="px-2.5 align-top">
                      <Badge
                        tone={
                          r.base_role === 'owner'
                            ? 'info'
                            : r.base_role === 'admin'
                              ? 'neutral'
                              : 'success'
                        }
                      >
                        {USER_ROLE_LABELS[r.base_role]}
                      </Badge>
                    </Td>

                    <Td className="px-2.5 align-top">
                      <div className="flex flex-wrap gap-1 text-[10.5px] font-semibold">
                        <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-700">
                          V:{sum.viewable}/{sum.totalMenus}
                        </span>
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                          C:{sum.creatable}
                        </span>
                        <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">
                          U:{sum.updatable}
                        </span>
                        <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700">
                          D:{sum.deletable}
                        </span>
                      </div>
                    </Td>

                    <Td className="px-2.5 align-top text-center">
                      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-slate-100 px-2 text-xs font-bold text-slate-700">
                        {linkedCount}
                      </span>
                    </Td>

                    <Td className="px-2.5 align-top">
                      <Badge tone={r.is_active ? 'success' : 'neutral'}>
                        {r.is_active ? 'Aktif' : 'Nonaktif'}
                      </Badge>
                    </Td>

                    <Td className="px-2.5 align-top text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(r)}
                          title={editable ? 'Ubah Role & Matriks Permission' : 'Lihat Matriks Permission'}
                          aria-label={editable ? `Ubah ${r.name}` : `Lihat ${r.name}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>

                        {canCreate && (
                          <button
                            type="button"
                            onClick={() => openDuplicateModal(r)}
                            title="Duplikat Role sebagai Template Kustom"
                            aria-label={`Duplikat ${r.name}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100 transition-colors cursor-pointer"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        )}

                        {editable && (
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(r)}
                            title={r.is_active ? 'Nonaktifkan Role' : 'Aktifkan Role'}
                            aria-label={r.is_active ? `Nonaktifkan ${r.name}` : `Aktifkan ${r.name}`}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                              r.is_active
                                ? 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                          >
                            <Power className="h-3.5 w-3.5" />
                          </button>
                        )}

                        {deletable && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(r)}
                            title="Hapus Role Kustom"
                            aria-label={`Hapus ${r.name}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </Td>
                  </Tr>
                );
              })}
            </Tbody>
          </Table>
        )}
      </div>

      {/* Modal Tambah / Ubah Role & Permission */}
      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        maxWidth="2xl"
        headerTone="primary"
        title={
          isViewOnlyModal
            ? `Detail Role — ${editingRole?.name ?? ''}`
            : editingRole
              ? `Ubah Role & Permission — ${editingRole.name}`
              : 'Buat Role & Permission Baru'
        }
        subtitle="Tentukan level akses data (Tenant atau Kolektor) dan matriks CRUD setiap halaman menu."
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)} disabled={saving}>
              {isViewOnlyModal ? 'Tutup' : 'Batal'}
            </Button>
            {!isViewOnlyModal && (
              <Button type="submit" form="form-role-permission" loading={saving}>
                <ShieldCheck className="h-4 w-4" />
                {editingRole ? 'Simpan Perubahan Role' : 'Simpan Role Baru'}
              </Button>
            )}
          </>
        }
      >
        <form id="form-role-permission" onSubmit={handleSaveRole} className="space-y-4">
          {/* 1. Pemilihan Level Role (Tenant vs Kolektor) */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-800">
              1. Pilih Level Cakupan Data Role <span className="text-rose-500">*</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isViewOnlyModal || Boolean(editingRole?.is_system)}
                onClick={() => handleSelectLevel('tenant')}
                className={`rounded-xl border-2 p-3.5 text-left transition-all ${
                  formLevel === 'tenant'
                    ? 'border-blue-600 bg-blue-50/70 shadow-2xs'
                    : 'border-slate-200 bg-white hover:border-blue-300'
                } ${isViewOnlyModal || editingRole?.is_system ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-900">
                    <Building2 className="h-4 w-4 text-blue-600" />
                    Level Tenant (Web Admin)
                  </span>
                  {formLevel === 'tenant' && <Badge tone="info">Dipilih</Badge>}
                </div>
                <p className="mt-1.5 text-[11.5px] text-slate-600 leading-relaxed">
                  Dapat mengakses <strong>semua data kolektor &amp; konsumen di bawah tenant tersebut</strong>{' '}
                  beserta modul operasional Web Admin sesuai izin CRUD menu.
                </p>
              </button>

              <button
                type="button"
                disabled={isViewOnlyModal || Boolean(editingRole?.is_system)}
                onClick={() => handleSelectLevel('collector')}
                className={`rounded-xl border-2 p-3.5 text-left transition-all ${
                  formLevel === 'collector'
                    ? 'border-emerald-600 bg-emerald-50/70 shadow-2xs'
                    : 'border-slate-200 bg-white hover:border-emerald-300'
                } ${isViewOnlyModal || editingRole?.is_system ? 'opacity-75 cursor-not-allowed' : 'cursor-pointer'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                    <Users className="h-4 w-4 text-emerald-600" />
                    Level Kolektor (Mobile PWA)
                  </span>
                  {formLevel === 'collector' && <Badge tone="success">Dipilih</Badge>}
                </div>
                <p className="mt-1.5 text-[11.5px] text-slate-600 leading-relaxed">
                  Hanya mengakses data <strong>konsumen, kontrak, setoran &amp; reward binaan sendiri</strong>{' '}
                  di aplikasi Mobile Kolektor (HPP &amp; margin terkunci).
                </p>
              </button>
            </div>
          </div>

          {/* 2. Identitas & Scope Role */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Input
              label="Kode Role"
              tone="tinted"
              required
              disabled={isViewOnlyModal || Boolean(editingRole?.is_system)}
              placeholder={formLevel === 'tenant' ? 'ADMIN_VERIFIKATOR' : 'KOLEKTOR_SENIOR'}
              value={formCode}
              onChange={(e) => setFormCode(e.target.value.toUpperCase())}
              hint="Huruf kapital & garis bawah"
            />
            <Input
              label="Nama Role"
              tone="tinted"
              required
              disabled={isViewOnlyModal}
              placeholder={formLevel === 'tenant' ? 'Admin Verifikator Tenant' : 'Kolektor Senior'}
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
            />

            {formLevel === 'tenant' ? (
              <Select
                label="Role Dasar Database (RLS)"
                tone="tinted"
                disabled={isViewOnlyModal || Boolean(editingRole?.is_system)}
                value={formBaseRole}
                onChange={(e) => setFormBaseRole(e.target.value as 'owner' | 'admin')}
                options={[
                  { value: 'admin', label: 'Admin Tenant (Operasional)' },
                  ...(isSuperAdmin || callerBaseRole === 'owner'
                    ? [{ value: 'owner', label: 'Owner Tenant (Pemilik Penuh)' }]
                    : []),
                ]}
              />
            ) : (
              <Input
                label="Role Dasar Database (RLS)"
                tone="tinted"
                disabled
                value="Kolektor (collector)"
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {isSuperAdmin && (
              <Select
                label="Cakupan Tenant Pemilik Role"
                tone="tinted"
                disabled={isViewOnlyModal || Boolean(editingRole?.is_system)}
                value={formTenantId}
                onChange={(e) => setFormTenantId(e.target.value)}
                options={[
                  { value: '', label: 'Global — Berlaku untuk Semua Tenant' },
                  ...tenants.map((t) => ({ value: t.id, label: `Khusus Tenant: ${t.name}` })),
                ]}
              />
            )}
            <div className={isSuperAdmin ? '' : 'sm:col-span-2'}>
              <Textarea
                label="Deskripsi Singkat Role"
                tone="tinted"
                rows={2}
                disabled={isViewOnlyModal}
                placeholder="Jelaskan tanggung jawab dan ruang lingkup pengguna dengan role ini..."
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
              />
            </div>
          </div>

          {/* 3. Matriks Permission CRUD Menu */}
          <div className="space-y-2 pt-1">
            <label className="block text-xs font-bold text-slate-800">
              2. Matriks Permission CRUD Halaman Menu ({ROLE_LEVEL_META[formLevel].label})
            </label>
            <PermissionMatrixEditor
              level={formLevel}
              value={formMatrix}
              onChange={setFormMatrix}
              readOnly={isViewOnlyModal}
              compact
              resetLabel="Default Level"
              onResetDefault={() =>
                setFormMatrix(
                  defaultPermissionsForBaseRole(
                    formLevel === 'collector' ? 'collector' : formBaseRole
                  )
                )
              }
            />
          </div>
        </form>
      </Modal>

      {/* Confirm Delete Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        variant="danger"
        title={`Hapus Role "${deleteTarget?.name ?? ''}"?`}
        description={`Role ini akan dihapus permanen. ${
          deleteTarget && (userCountByRole.get(deleteTarget.id) ?? 0) > 0
            ? `${userCountByRole.get(deleteTarget.id)} pengguna yang menggunakan role ini akan kembali mengikuti hak akses bawaan role dasar database.`
            : 'Tidak ada pengguna aktif yang terhubung ke role ini.'
        }`}
        confirmLabel="Ya, Hapus Role"
      />
    </div>
  );
}
