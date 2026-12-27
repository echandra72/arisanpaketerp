'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Building2,
  Check,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  MailPlus,
  MessageCircle,
  Power,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Sliders,
  Trash2,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  fetchAppRoles,
  fetchCollectors,
  fetchProfileInvitations,
  fetchProfiles,
  fetchTenants,
} from '@/lib/queries';
import {
  adminActivateInvitationRpc,
  adminCreateUserRpc,
  adminResetUserPasswordRpc,
} from '@/lib/rpc';
import {
  defaultPermissionsForBaseRole,
  parsePermissionMatrix,
  resolveEffectivePermissions,
  ROLE_LEVEL_META,
  serializePermissionsForLevel,
  summarizePermissions,
  type PermissionMatrix,
  type RoleLevel,
} from '@/lib/permissions';
import { USER_ROLE_LABELS } from '@/lib/constants';
import { tanggalJamWIB } from '@/lib/format';
import { normalizePhoneIndonesia } from '@/lib/wa';
import type {
  AppRole,
  Collector,
  Json,
  Profile,
  ProfileInvitation,
  Tenant,
  UserRole,
} from '@/lib/types';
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
  Tabs,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  useToast,
} from '@/components/ui';
import { TenantBadge, useAdminTenant, useMenuPermission } from '@/components/AdminShell';
import { PermissionMatrixEditor } from '@/components/PermissionMatrixEditor';
import { UsageGuideBanner, UsageGuideToggleButton } from '@/components/UsageGuide';
import { useSupabaseRealtime } from '@/lib/useRealtime';

type UserTab = 'users' | 'invitations';
type UserLevelFilter = 'all' | 'super_admin' | 'tenant' | 'collector';
type PermModeFilter = 'all' | 'custom' | 'role';

function hasCustomOverride(raw: Json | null | undefined): boolean {
  return Boolean(
    raw && typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length > 0
  );
}

function generateStrongPassword(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  const words = ['Arisan', 'Paket', 'Berkah', 'Mitra', 'Ceria', 'Prima'];
  const w = words[Math.floor(Math.random() * words.length)];
  return `${w}#${num}!`;
}

function getAppOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return 'https://arisanpaketerp.vercel.app';
}

interface ShareAccessInfo {
  mode: 'direct' | 'invite' | 'reset';
  fullName: string;
  email: string;
  phone: string | null;
  tenantName: string;
  roleName: string;
  password?: string;
  activationUrl?: string;
}

/**
 * Halaman Manajemen User (/admin/user-role/users)
 * Mengelola akun pengguna aktif & undangan baru, menautkan Role Level Tenant/Kolektor,
 * serta mengatur hak akses CRUD (Lihat / Tambah / Ubah / Hapus) halaman semua menu per user.
 */
export default function AdminManajemenUserPage() {
  const toast = useToast();
  const { session, isSuperAdmin, selectedTenantId } = useAdminTenant();
  const { canCreate, canUpdate, canDelete } = useMenuPermission('user_role_users');
  const callerId = session?.userId ?? '';
  const callerRole: UserRole = session?.profile.role ?? 'admin';
  const callerTenantId = session?.profile.tenant_id ?? '';

  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [profiles, setProfiles] = React.useState<Profile[]>([]);
  const [invitations, setInvitations] = React.useState<ProfileInvitation[]>([]);
  const [roles, setRoles] = React.useState<AppRole[]>([]);
  const [tenants, setTenants] = React.useState<Tenant[]>([]);
  const [collectors, setCollectors] = React.useState<Collector[]>([]);

  const [tab, setTab] = React.useState<UserTab>('users');
  const [showGuide, setShowGuide] = React.useState(false);

  // Filters
  const [search, setSearch] = React.useState('');
  const [levelFilter, setLevelFilter] = React.useState<UserLevelFilter>('all');
  const [permFilter, setPermFilter] = React.useState<PermModeFilter>('all');

  // Modal 1: Atur CRUD Halaman Semua Menu per User
  const [crudModalOpen, setCrudModalOpen] = React.useState(false);
  const [crudUser, setCrudUser] = React.useState<Profile | null>(null);
  const [crudUseOverride, setCrudUseOverride] = React.useState(false);
  const [crudMatrix, setCrudMatrix] = React.useState<PermissionMatrix>(() =>
    defaultPermissionsForBaseRole('admin')
  );
  const [crudSaving, setCrudSaving] = React.useState(false);

  // Modal 2: Ubah Profil & Role User
  const [editModalOpen, setEditModalOpen] = React.useState(false);
  const [editingUser, setEditingUser] = React.useState<Profile | null>(null);
  const [editName, setEditName] = React.useState('');
  const [editPhone, setEditPhone] = React.useState('');
  const [editTenantId, setEditTenantId] = React.useState('');
  const [editRoleId, setEditRoleId] = React.useState('');
  const [editCollectorId, setEditCollectorId] = React.useState('');
  const [editActive, setEditActive] = React.useState(true);
  const [editSaving, setEditSaving] = React.useState(false);

  // Modal 3: Tambah / Undang User Baru (Opsi 1: Buat Langsung + Sandi | Opsi 2: Link Aktivasi WA)
  const [invModalOpen, setInvModalOpen] = React.useState(false);
  const [createMode, setCreateMode] = React.useState<'direct' | 'invite'>('direct');
  const [invEmail, setInvEmail] = React.useState('');
  const [invPassword, setInvPassword] = React.useState('');
  const [showInvPassword, setShowInvPassword] = React.useState(true);
  const [invName, setInvName] = React.useState('');
  const [invPhone, setInvPhone] = React.useState('');
  const [invTenantId, setInvTenantId] = React.useState('');
  const [invRoleId, setInvRoleId] = React.useState('');
  const [invCollectorId, setInvCollectorId] = React.useState('');
  const [invUseCustomCrud, setInvUseCustomCrud] = React.useState(false);
  const [invMatrix, setInvMatrix] = React.useState<PermissionMatrix>(() =>
    defaultPermissionsForBaseRole('admin')
  );
  const [invSaving, setInvSaving] = React.useState(false);

  // Modal 4: Aktifkan Undangan Pending (+ Buat Sandi) atau Reset Sandi User Aktif
  const [pwModalTarget, setPwModalTarget] = React.useState<
    | { kind: 'activate_inv'; inv: ProfileInvitation }
    | { kind: 'reset_user'; user: Profile }
    | null
  >(null);
  const [pwInput, setPwInput] = React.useState('');
  const [pwSaving, setPwSaving] = React.useState(false);

  // Modal 5: Bagikan Info Login / Link Aktivasi via WhatsApp 1-Klik
  const [shareInfo, setShareInfo] = React.useState<ShareAccessInfo | null>(null);
  const [copiedShare, setCopiedShare] = React.useState(false);

  // Delete invitation confirmation
  const [deleteInvTarget, setDeleteInvTarget] = React.useState<ProfileInvitation | null>(null);
  const [deletingInv, setDeletingInv] = React.useState(false);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const supabase = createClient();
      const [pList, invList, rList, tList, cList] = await Promise.all([
        fetchProfiles(supabase),
        fetchProfileInvitations(supabase),
        fetchAppRoles(supabase),
        fetchTenants(supabase),
        fetchCollectors(supabase),
      ]);
      setProfiles(pList);
      setInvitations(invList);
      setRoles(rList);
      setTenants(tList);
      setCollectors(cList);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Gagal memuat data manajemen user.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load(false);
  }, [load]);

  useSupabaseRealtime(['profiles', 'profile_invitations', 'app_roles', 'collectors', 'tenants'], () => {
    void load(true);
  });

  const roleMap = React.useMemo(() => {
    const m = new Map<string, AppRole>();
    for (const r of roles) m.set(r.id, r);
    return m;
  }, [roles]);

  const tenantMap = React.useMemo(() => {
    const m = new Map<string, Tenant>();
    for (const t of tenants) m.set(t.id, t);
    return m;
  }, [tenants]);

  const collectorMap = React.useMemo(() => {
    const m = new Map<string, Collector>();
    for (const c of collectors) m.set(c.id, c);
    return m;
  }, [collectors]);

  // Scope profiles & invitations by Top Bar selectedTenantId (for Super Admin)
  const scopedProfiles = React.useMemo(() => {
    if (!isSuperAdmin || !selectedTenantId) return profiles;
    return profiles.filter((p) => p.tenant_id === selectedTenantId);
  }, [profiles, isSuperAdmin, selectedTenantId]);

  const scopedInvitations = React.useMemo(() => {
    if (!isSuperAdmin || !selectedTenantId) return invitations;
    return invitations.filter((i) => i.tenant_id === selectedTenantId);
  }, [invitations, isSuperAdmin, selectedTenantId]);

  const filteredProfiles = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedProfiles.filter((p) => {
      if (levelFilter === 'super_admin' && p.role !== 'super_admin') return false;
      if (levelFilter === 'tenant' && p.role !== 'owner' && p.role !== 'admin') return false;
      if (levelFilter === 'collector' && p.role !== 'collector') return false;

      const isCustom = hasCustomOverride(p.menu_permissions);
      if (permFilter === 'custom' && !isCustom) return false;
      if (permFilter === 'role' && isCustom) return false;

      if (q) {
        const assignedRole = p.custom_role_id ? roleMap.get(p.custom_role_id) : null;
        const tenantName = p.tenant_id ? tenantMap.get(p.tenant_id)?.name ?? '' : '';
        const colName = p.collector_id ? collectorMap.get(p.collector_id)?.full_name ?? '' : '';
        const hay = `${p.full_name} ${p.email ?? ''} ${p.phone ?? ''} ${p.role} ${assignedRole?.name ?? ''} ${tenantName} ${colName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedProfiles, levelFilter, permFilter, search, roleMap, tenantMap, collectorMap]);

  // Helper: roles available for assignment for a specific tenant
  const getAssignableRolesForTenant = React.useCallback(
    (tid: string) => {
      return roles.filter((r) => {
        if (!r.is_active) return false;
        if (r.tenant_id !== null && r.tenant_id !== tid) return false;
        if (!isSuperAdmin && callerRole === 'admin' && r.base_role === 'owner') return false;
        return true;
      });
    },
    [roles, isSuperAdmin, callerRole]
  );

  // Can current admin modify target user?
  const canManageTargetUser = (p: Profile): boolean => {
    if (!canUpdate) return false;
    if (p.id === callerId && !isSuperAdmin) return false;
    if (p.role === 'super_admin') return false; // Super Admin tidak dibatasi CRUD-nya
    if (isSuperAdmin) return true;
    if (p.tenant_id !== callerTenantId) return false;
    if (callerRole === 'admin' && p.role === 'owner') return false;
    return true;
  };

  // KPI metrics
  const activeUsersCount = scopedProfiles.filter((p) => p.is_active).length;
  const tenantUsersCount = scopedProfiles.filter(
    (p) => p.role === 'super_admin' || p.role === 'owner' || p.role === 'admin'
  ).length;
  const collectorUsersCount = scopedProfiles.filter((p) => p.role === 'collector').length;
  const customOverrideCount = scopedProfiles.filter((p) => hasCustomOverride(p.menu_permissions)).length;
  const pendingInvCount = scopedInvitations.filter((i) => !i.accepted_at).length;

  // === HANDLERS: MODAL 1 — ATUR CRUD MENU PER USER ===
  const openCrudModal = (p: Profile) => {
    const roleRow = p.custom_role_id ? roleMap.get(p.custom_role_id) ?? null : null;
    const isCustom = hasCustomOverride(p.menu_permissions);
    const effective = resolveEffectivePermissions(
      p.role,
      roleRow?.permissions ?? null,
      p.menu_permissions ?? null
    );
    setCrudUser(p);
    setCrudUseOverride(isCustom);
    setCrudMatrix(effective);
    setCrudModalOpen(true);
  };

  const handleSaveCrudPermissions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!crudUser) return;
    if (crudUser.role === 'super_admin') {
      setCrudModalOpen(false);
      return;
    }

    setCrudSaving(true);
    try {
      const supabase = createClient();
      const targetLevel: RoleLevel = crudUser.role === 'collector' ? 'collector' : 'tenant';
      const payload = crudUseOverride
        ? (serializePermissionsForLevel(crudMatrix, targetLevel, false) as unknown as Json)
        : null;

      const { error: updErr } = await supabase
        .from('profiles')
        .update({ menu_permissions: payload })
        .eq('id', crudUser.id);
      if (updErr) throw new Error(updErr.message);

      toast.success(
        'Hak akses CRUD menu diperbarui',
        crudUseOverride
          ? `Kustomisasi CRUD halaman untuk ${crudUser.full_name} langsung aktif secara real-time.`
          : `${crudUser.full_name} dikembalikan mengikuti template Role bawaannya.`
      );
      setCrudModalOpen(false);
      await load(true);
    } catch (err) {
      toast.error(
        'Gagal menyimpan hak akses CRUD',
        err instanceof Error ? err.message : 'Terjadi kesalahan.'
      );
    } finally {
      setCrudSaving(false);
    }
  };

  // === HANDLERS: MODAL 2 — UBAH PROFIL & ROLE USER ===
  const openEditUserModal = (p: Profile) => {
    setEditingUser(p);
    setEditName(p.full_name);
    setEditPhone(p.phone ?? '');
    setEditTenantId(p.tenant_id ?? '');
    setEditRoleId(p.custom_role_id ?? '');
    setEditCollectorId(p.collector_id ?? '');
    setEditActive(p.is_active);
    setEditModalOpen(true);
  };

  const selectedEditRole = editRoleId ? roleMap.get(editRoleId) ?? null : null;
  const editEffectiveLevel: RoleLevel =
    selectedEditRole?.level === 'collector' || (!selectedEditRole && editingUser?.role === 'collector')
      ? 'collector'
      : 'tenant';

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;

    const targetRoleRow = editRoleId ? roleMap.get(editRoleId) ?? null : null;
    const isEditingSuperAdmin = editingUser.role === 'super_admin';
    const nextBaseRole: UserRole = isEditingSuperAdmin
      ? 'super_admin'
      : (targetRoleRow?.base_role ?? editingUser.role);
    const nextTenantId = isEditingSuperAdmin ? null : editTenantId || editingUser.tenant_id;
    const nextCollectorId = nextBaseRole === 'collector' ? editCollectorId || null : null;

    if (!isEditingSuperAdmin && !nextTenantId) {
      toast.error('Tenant wajib dipilih', 'User Level Tenant maupun Kolektor wajib terhubung ke 1 Tenant.');
      return;
    }
    if (nextBaseRole === 'collector' && !nextCollectorId) {
      toast.error('Kolektor wajib dipilih', 'User Level Kolektor wajib ditautkan ke data kolektor di tenant terkait.');
      return;
    }

    setEditSaving(true);
    try {
      const supabase = createClient();
      const updateBody: Record<string, unknown> = {
        full_name: editName.trim(),
        phone: editPhone.trim() || null,
      };
      // Jangan kirim kolom sensitif saat user mengedit dirinya sendiri (non-super_admin) agar tidak ditolak trigger
      if (isSuperAdmin || editingUser.id !== callerId) {
        updateBody.is_active = editActive;
        if (!isEditingSuperAdmin) {
          updateBody.tenant_id = nextTenantId;
          updateBody.role = nextBaseRole;
          updateBody.custom_role_id = targetRoleRow?.id ?? null;
          updateBody.collector_id = nextCollectorId;
        }
      }

      const { error: updErr } = await supabase
        .from('profiles')
        .update(updateBody)
        .eq('id', editingUser.id);
      if (updErr) throw new Error(updErr.message);

      toast.success('Data pengguna diperbarui', `${editName.trim()} berhasil disimpan.`);
      setEditModalOpen(false);
      await load(true);
    } catch (err) {
      toast.error('Gagal memperbarui pengguna', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setEditSaving(false);
    }
  };

  const handleToggleUserActive = async (p: Profile) => {
    if (!canManageTargetUser(p)) return;
    try {
      const supabase = createClient();
      const { error: updErr } = await supabase
        .from('profiles')
        .update({ is_active: !p.is_active })
        .eq('id', p.id);
      if (updErr) throw new Error(updErr.message);
      toast.success(
        p.is_active ? 'User dinonaktifkan' : 'User diaktifkan kembali',
        p.full_name
      );
      await load(true);
    } catch (err) {
      toast.error('Gagal mengubah status user', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    }
  };

  // === HANDLERS: MODAL 3 — TAMBAH / UNDANG USER BARU ===
  const openInviteModal = () => {
    const defaultTid = isSuperAdmin ? selectedTenantId || tenants[0]?.id || '' : callerTenantId;
    const assignable = getAssignableRolesForTenant(defaultTid);
    const defaultRole = assignable.find((r) => r.code === 'ADMIN_TENANT') ?? assignable[0] ?? null;

    setCreateMode('direct');
    setInvEmail('');
    setInvPassword(generateStrongPassword());
    setShowInvPassword(true);
    setInvName('');
    setInvPhone('');
    setInvTenantId(defaultTid);
    setInvRoleId(defaultRole?.id ?? '');
    setInvCollectorId('');
    setInvUseCustomCrud(false);
    setInvMatrix(
      defaultRole
        ? parsePermissionMatrix(
            defaultRole.permissions,
            defaultPermissionsForBaseRole(defaultRole.base_role)
          )
        : defaultPermissionsForBaseRole('admin')
    );
    setInvModalOpen(true);
  };

  const buildActivationLink = (emailAddr: string, token: string) =>
    `${getAppOrigin()}/login?aktivasi=${encodeURIComponent(emailAddr.trim().toLowerCase())}&token=${encodeURIComponent(token)}`;

  const buildShareMessageText = (info: ShareAccessInfo) => {
    const loginUrl = `${getAppOrigin()}/login`;
    if (info.mode === 'invite' && info.activationUrl) {
      return `Halo ${info.fullName},\nAnda diundang bergabung ke *Arisan Paket ERP* (${info.tenantName}) sebagai *${info.roleName}*.\n\nSilakan klik tautan berikut untuk membuat kata sandi dan mengaktifkan akun Anda:\n${info.activationUrl}\n\nEmail akun: ${info.email}\n(Tautan berlaku 14 hari & hanya untuk 1x aktivasi).`;
    }
    if (info.mode === 'reset') {
      return `Halo ${info.fullName},\nKata sandi akun *Arisan Paket ERP* (${info.tenantName}) Anda telah diperbarui oleh Admin:\n\n• URL Login: ${loginUrl}\n• Email: ${info.email}\n• Kata Sandi Baru: ${info.password}\n\nSilakan klik tombol "Masuk Akun" di kanan atas untuk login.`;
    }
    return `Halo ${info.fullName},\nAkun *Arisan Paket ERP* (${info.tenantName}) Anda sebagai *${info.roleName}* sudah AKTIF dan siap digunakan:\n\n• URL Login: ${loginUrl}\n• Email: ${info.email}\n• Kata Sandi: ${info.password}\n\nSilakan klik tombol "Masuk Akun" di kanan atas halaman untuk login.`;
  };

  const buildShareWaHref = (info: ShareAccessInfo) => {
    const msg = buildShareMessageText(info);
    const phoneDigits = normalizePhoneIndonesia(info.phone ?? '');
    return phoneDigits
      ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
  };

  const copyShareText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedShare(true);
      toast.success('Disalin ke clipboard!');
      window.setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      toast.error('Gagal menyalin otomatis', 'Silakan blok dan salin teks secara manual.');
    }
  };

  const selectedInvRole = invRoleId ? roleMap.get(invRoleId) ?? null : null;
  const invLevel: RoleLevel = selectedInvRole?.level === 'collector' ? 'collector' : 'tenant';

  const handleInviteRoleChange = (nextRoleId: string) => {
    setInvRoleId(nextRoleId);
    const r = roleMap.get(nextRoleId);
    if (r) {
      if (r.level !== 'collector') setInvCollectorId('');
      setInvMatrix(parsePermissionMatrix(r.permissions, defaultPermissionsForBaseRole(r.base_role)));
    }
  };

  const handleCreateInvitation = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetRole = invRoleId ? roleMap.get(invRoleId) ?? null : null;
    if (!invTenantId) {
      toast.error('Tenant wajib dipilih');
      return;
    }
    if (!targetRole) {
      toast.error('Role wajib dipilih', 'Pilih role dari daftar Role & Permission.');
      return;
    }
    if (targetRole.level === 'collector' && !invCollectorId) {
      toast.error('Kolektor wajib dipilih', 'Role Level Kolektor wajib ditautkan ke data kolektor.');
      return;
    }
    if (createMode === 'direct' && invPassword.length < 8) {
      toast.error('Kata sandi minimal 8 karakter');
      return;
    }

    setInvSaving(true);
    try {
      const supabase = createClient();
      const customPerms = invUseCustomCrud
        ? (serializePermissionsForLevel(invMatrix, invLevel, false) as unknown as Json)
        : null;
      const cleanEmail = invEmail.trim().toLowerCase();
      const tName = tenantMap.get(invTenantId)?.name ?? 'Tenant';

      if (createMode === 'direct') {
        // OPSI 1: Buat akun aktif langsung + kata sandi
        await adminCreateUserRpc(supabase, {
          p_tenant_id: invTenantId,
          p_email: cleanEmail,
          p_password: invPassword,
          p_full_name: invName.trim(),
          p_phone: invPhone.trim() || undefined,
          p_custom_role_id: targetRole.id,
          p_collector_id: targetRole.level === 'collector' ? invCollectorId : null,
          p_menu_permissions: customPerms,
        });

        toast.success(
          'Akun user langsung AKTIF!',
          `${cleanEmail} sudah bisa login sekarang. Kirim info login lewat tombol WhatsApp.`
        );
        setInvModalOpen(false);
        setTab('users');
        setShareInfo({
          mode: 'direct',
          fullName: invName.trim(),
          email: cleanEmail,
          phone: invPhone.trim() || null,
          tenantName: tName,
          roleName: targetRole.name,
          password: invPassword,
        });
        await load(true);
      } else {
        // OPSI 2: Simpan undangan + dapatkan invite_token untuk link aktivasi WA
        const { data: createdInv, error: insErr } = await supabase
          .from('profile_invitations')
          .insert({
            tenant_id: invTenantId,
            email: cleanEmail,
            role: targetRole.base_role,
            custom_role_id: targetRole.id,
            menu_permissions: customPerms,
            collector_id: targetRole.level === 'collector' ? invCollectorId : null,
            full_name: invName.trim(),
            phone: invPhone.trim() || null,
          })
          .select('invite_token')
          .single();
        if (insErr || !createdInv) throw new Error(insErr?.message ?? 'Gagal membuat undangan.');

        const actLink = buildActivationLink(cleanEmail, createdInv.invite_token);
        toast.success(
          'Tautan aktivasi undangan dibuat!',
          `Kirim link aktivasi ke ${invPhone.trim() || cleanEmail} agar user menentukan sandinya sendiri.`
        );
        setInvModalOpen(false);
        setTab('invitations');
        setShareInfo({
          mode: 'invite',
          fullName: invName.trim(),
          email: cleanEmail,
          phone: invPhone.trim() || null,
          tenantName: tName,
          roleName: targetRole.name,
          activationUrl: actLink,
        });
        await load(true);
      }
    } catch (err) {
      toast.error('Gagal memproses user baru', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setInvSaving(false);
    }
  };

  const handleSubmitPasswordModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwModalTarget) return;
    if (pwInput.length < 8) {
      toast.error('Kata sandi minimal 8 karakter');
      return;
    }

    setPwSaving(true);
    try {
      const supabase = createClient();
      if (pwModalTarget.kind === 'activate_inv') {
        const inv = pwModalTarget.inv;
        await adminActivateInvitationRpc(supabase, {
          p_invitation_id: inv.id,
          p_password: pwInput,
        });
        const rName =
          (inv.custom_role_id ? roleMap.get(inv.custom_role_id)?.name : null) ??
          USER_ROLE_LABELS[inv.role];
        const tName = tenantMap.get(inv.tenant_id)?.name ?? 'Tenant';
        toast.success('Undangan berhasil diaktifkan!', `${inv.email} kini langsung dapat login.`);
        setPwModalTarget(null);
        setTab('users');
        setShareInfo({
          mode: 'direct',
          fullName: inv.full_name,
          email: inv.email,
          phone: inv.phone,
          tenantName: tName,
          roleName: rName,
          password: pwInput,
        });
        await load(true);
      } else {
        const u = pwModalTarget.user;
        await adminResetUserPasswordRpc(supabase, {
          p_user_id: u.id,
          p_new_password: pwInput,
        });
        const rName =
          (u.custom_role_id ? roleMap.get(u.custom_role_id)?.name : null) ??
          USER_ROLE_LABELS[u.role];
        const tName = (u.tenant_id ? tenantMap.get(u.tenant_id)?.name : null) ?? 'Platform';
        toast.success('Kata sandi diperbarui', `Sandi baru untuk ${u.full_name} langsung berlaku.`);
        setPwModalTarget(null);
        setShareInfo({
          mode: 'reset',
          fullName: u.full_name,
          email: u.email ?? '',
          phone: u.phone,
          tenantName: tName,
          roleName: rName,
          password: pwInput,
        });
      }
    } catch (err) {
      toast.error('Gagal menyimpan kata sandi', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setPwSaving(false);
    }
  };

  const handleDeleteInvitation = async () => {
    if (!deleteInvTarget) return;
    setDeletingInv(true);
    try {
      const supabase = createClient();
      const { error: delErr } = await supabase
        .from('profile_invitations')
        .delete()
        .eq('id', deleteInvTarget.id);
      if (delErr) throw new Error(delErr.message);
      toast.success('Undangan dihapus', deleteInvTarget.email);
      setDeleteInvTarget(null);
      await load(true);
    } catch (err) {
      toast.error('Gagal menghapus undangan', err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setDeletingInv(false);
    }
  };

  if (loading) return <Spinner label="Memuat data manajemen user..." />;

  const crudRoleRow = crudUser?.custom_role_id ? roleMap.get(crudUser.custom_role_id) ?? null : null;
  const crudLevel: RoleLevel = crudUser?.role === 'collector' ? 'collector' : 'tenant';
  const crudReadOnly = !crudUser || crudUser.role === 'super_admin' || !canManageTargetUser(crudUser);

  const editAssignableRoles = getAssignableRolesForTenant(editTenantId || callerTenantId);
  const editTenantCollectors = collectors.filter((c) => c.tenant_id === editTenantId);

  const invAssignableRoles = getAssignableRolesForTenant(invTenantId || callerTenantId);
  const invTenantCollectors = collectors.filter((c) => c.tenant_id === invTenantId);

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 mb-1">
            <span>User &amp; Role</span>
            <span>/</span>
            <span>Manajemen User</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Manajemen User &amp; Hak Akses CRUD Menu
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Kelola akun pengguna, tautkan Role (Level Tenant / Kolektor), dan atur izin{' '}
            <strong>CRUD (Lihat, Tambah, Ubah, Hapus)</strong> untuk halaman semua menu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <UsageGuideToggleButton
            open={showGuide}
            onToggle={() => setShowGuide((v) => !v)}
          />
          <Link href="/admin/user-role/roles">
            <Button variant="outline" size="md">
              <ShieldCheck className="h-4 w-4 text-blue-600" />
              Role &amp; Permission
            </Button>
          </Link>
          {canCreate && (
            <Button size="md" onClick={openInviteModal}>
              <MailPlus className="h-4 w-4" />
              Tambah / Undang User
            </Button>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load(false)} />}

      <UsageGuideBanner
        open={showGuide}
        onToggle={() => setShowGuide((v) => !v)}
        title="Petunjuk Pemakaian — Manajemen User & Pengaturan CRUD Semua Menu"
        summary="Tetapkan role Level Tenant/Kolektor ke tiap akun dan atur hak akses Lihat, Tambah, Ubah, serta Hapus di seluruh halaman menu"
        steps={[
          <>
            <strong>Mengatur Hak Akses CRUD Halaman Semua Menu:</strong> Klik tombol ikon{' '}
            <strong>Atur CRUD Menu</strong> (<Sliders className="inline h-3 w-3 text-indigo-600" />) pada baris user
            mana pun. Pilih mode <em>Ikuti Template Role</em> (otomatis ikut izin Role) atau aktifkan{' '}
            <em>Kustomisasi CRUD Khusus User Ini</em> untuk mencentang/menghapus izin <strong>Lihat (R)</strong>,{' '}
            <strong>Tambah (C)</strong>, <strong>Ubah (U)</strong>, dan <strong>Hapus (D)</strong> per halaman menu.
          </>,
          <>
            <strong>Perubahan Aktif Real-Time Tanpa Logout:</strong> Begitu tombol <strong>Simpan Hak Akses CRUD</strong>{' '}
            diklik, sidebar dan proteksi halaman pada sesi user tersebut langsung diperbarui seketika via Supabase
            Realtime. Menu yang izin <em>Lihat</em>-nya dimatikan otomatis hilang dari sidebar user tersebut.
          </>,
          <>
            <strong>Mengubah Profil &amp; Role User:</strong> Klik ikon pensil (<Edit3 className="inline h-3 w-3" />)
            untuk mengganti nama, nomor WA, tenant, Role (Level Tenant atau Level Kolektor), atau penautan data
            Kolektor. User Level Tenant otomatis dapat mengakses semua kolektor &amp; konsumen di bawah tenant-nya.
          </>,
          <>
            <strong>Menambah / Mengaktifkan User Baru (Opsi 1 &amp; Opsi 2):</strong> Klik{' '}
            <strong>+ Tambah / Undang User</strong>, lalu pilih <strong>Opsi 1 (Buat Langsung + Sandi)</strong>{' '}
            agar akun langsung aktif &amp; siap login, atau pilih <strong>Opsi 2 (Link Aktivasi WA)</strong> agar user
            membuat kata sandinya sendiri lewat link unik bertoken. Untuk undangan yang masih <em>Menunggu</em> di Tab{' '}
            <strong>Undangan User</strong>, Anda bisa langsung klik <strong>Link WA</strong> atau{' '}
            <strong>Aktifkan</strong>, dan untuk user aktif tersedia tombol <strong>Reset Sandi</strong> (<KeyRound className="inline h-3 w-3 text-amber-600" />).
          </>,
        ]}
        noteLabel="Catatan Keamanan"
        note={
          <>
            Demi mencegah terkunci sendiri (<em>self-lockout</em>) dan eskalasi hak akses: akun{' '}
            <strong>Super Admin</strong> selalu memiliki akses penuh, pengguna tidak dapat mengubah role/izin akunnya
            sendiri, dan user <strong>Level Kolektor</strong> tetap dibatasi pada menu Mobile PWA tanpa akses HPP.
          </>
        }
      />

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500">User Aktif Terdaftar</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <UserCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {activeUsersCount}{' '}
            <span className="text-xs font-medium text-slate-400">/ {scopedProfiles.length} user</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Akun profil aktif pada cakupan ini</p>
        </div>

        <div className="rounded-2xl border border-blue-200/70 bg-blue-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-blue-800">User Level Tenant / Admin</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
              <Building2 className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-blue-950">{tenantUsersCount} Akun</p>
          <p className="mt-1 text-[11px] text-blue-800/80">
            Akses Web Admin (semua kolektor &amp; konsumen tenant)
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200/70 bg-emerald-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-emerald-800">User Level Kolektor</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-emerald-950">{collectorUsersCount} Akun</p>
          <p className="mt-1 text-[11px] text-emerald-800/80">Akses Mobile PWA binaan sendiri</p>
        </div>

        <div className="rounded-2xl border border-violet-200/70 bg-violet-50/40 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-violet-800">Kustom CRUD &amp; Undangan</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
              <KeyRound className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-violet-950">
            {customOverrideCount}{' '}
            <span className="text-xs font-medium text-violet-700">kustom</span>
          </p>
          <p className="mt-1 text-[11px] text-violet-800/80">
            {pendingInvCount} undangan menunggu aktivasi
          </p>
        </div>
      </div>

      {/* Tabs: Daftar User vs Undangan */}
      <Tabs
        value={tab}
        onChange={(v) => setTab(v as UserTab)}
        tabs={[
          { value: 'users', label: 'Daftar User Aktif', count: scopedProfiles.length },
          { value: 'invitations', label: 'Undangan User', count: scopedInvitations.length },
        ]}
      />

      {tab === 'users' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: `Semua (${scopedProfiles.length})` },
                  { id: 'tenant', label: 'Level Tenant' },
                  { id: 'collector', label: 'Level Kolektor' },
                  ...(isSuperAdmin ? [{ id: 'super_admin', label: 'Super Admin' }] : []),
                ] as { id: UserLevelFilter; label: string }[]
              ).map((it) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => setLevelFilter(it.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    levelFilter === it.id
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                  }`}
                >
                  {it.label}
                </button>
              ))}

              <select
                value={permFilter}
                onChange={(e) => setPermFilter(e.target.value as PermModeFilter)}
                aria-label="Filter Mode Izin CRUD"
                className="h-8 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:bg-white focus:outline-none"
              >
                <option value="all">Semua Mode CRUD</option>
                <option value="custom">Kustom Per-User</option>
                <option value="role">Ikuti Role</option>
              </select>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, email, role, tenant..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Single-Monitor Users Table */}
          <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
            {filteredProfiles.length === 0 ? (
              <EmptyState
                icon={<UserCog className="h-6 w-6 text-slate-400" />}
                title="Tidak ada user yang cocok"
                description="Coba ubah filter atau klik Tambah / Undang User untuk mendaftarkan akun baru."
              />
            ) : (
              <Table>
                <Thead>
                  <Tr>
                    <Th className="px-2.5">Nama &amp; Email Pengguna</Th>
                    <Th className="px-2.5">Level &amp; Role</Th>
                    <Th className="px-2.5">Tenant / Kolektor Terkait</Th>
                    <Th className="px-2.5">Hak Akses CRUD Menu</Th>
                    <Th className="px-2.5">Status</Th>
                    <Th className="px-2.5 text-right">Aksi</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {filteredProfiles.map((p) => {
                    const roleRow = p.custom_role_id ? roleMap.get(p.custom_role_id) ?? null : null;
                    const isCustom = hasCustomOverride(p.menu_permissions);
                    const lvl: RoleLevel = p.role === 'collector' ? 'collector' : 'tenant';
                    const effective = resolveEffectivePermissions(
                      p.role,
                      roleRow?.permissions ?? null,
                      p.menu_permissions ?? null
                    );
                    const sum = summarizePermissions(
                      effective,
                      lvl,
                      p.role === 'super_admin'
                    );
                    const tenantObj = p.tenant_id ? tenantMap.get(p.tenant_id) : null;
                    const collectorObj = p.collector_id ? collectorMap.get(p.collector_id) : null;
                    const manageable = canManageTargetUser(p);
                    const isSelf = p.id === callerId;

                    return (
                      <Tr key={p.id}>
                        <Td className="px-2.5 align-top">
                          <div className="flex items-center gap-1.5">
                            <p className="text-xs font-bold text-slate-900">{p.full_name}</p>
                            {isSelf && <Badge tone="info">Anda</Badge>}
                          </div>
                          <p className="text-[11px] text-slate-500 font-mono">
                            {p.email || `${p.id.slice(0, 8)}...`}
                          </p>
                          {p.phone && (
                            <p className="text-[10.5px] text-slate-400">{p.phone}</p>
                          )}
                        </Td>

                        <Td className="px-2.5 align-top">
                          {p.role === 'super_admin' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2.5 py-0.5 text-[11px] font-bold text-violet-700 ring-1 ring-violet-200">
                              <Shield className="h-3 w-3" />
                              Super Admin Platform
                            </span>
                          ) : (
                            <div className="space-y-1">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                                  lvl === 'tenant'
                                    ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200/80'
                                    : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80'
                                }`}
                              >
                                {lvl === 'tenant' ? (
                                  <Building2 className="h-2.5 w-2.5" />
                                ) : (
                                  <Users className="h-2.5 w-2.5" />
                                )}
                                {ROLE_LEVEL_META[lvl].label}
                              </span>
                              <p className="text-xs font-semibold text-slate-800">
                                {roleRow?.name ?? USER_ROLE_LABELS[p.role]}
                              </p>
                            </div>
                          )}
                        </Td>

                        <Td className="px-2.5 align-top">
                          {p.role === 'super_admin' ? (
                            <span className="text-[11px] font-medium text-slate-500">
                              Lintas Semua Tenant
                            </span>
                          ) : (
                            <div className="space-y-1">
                              {isSuperAdmin ? (
                                <TenantBadge tenantId={p.tenant_id} />
                              ) : (
                                <p className="text-xs font-semibold text-slate-800">
                                  {tenantObj?.name ?? '-'}
                                </p>
                              )}
                              {collectorObj ? (
                                <p className="text-[11px] text-emerald-700 font-medium">
                                  Kolektor: {collectorObj.full_name} ({collectorObj.collector_code})
                                </p>
                              ) : p.role === 'collector' ? (
                                <p className="text-[11px] text-rose-600">Belum ditautkan kolektor</p>
                              ) : (
                                <p className="text-[10.5px] text-slate-500">
                                  Semua kolektor &amp; konsumen tenant
                                </p>
                              )}
                            </div>
                          )}
                        </Td>

                        <Td className="px-2.5 align-top">
                          {p.role === 'super_admin' ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-2 py-0.5 text-[10.5px] font-semibold text-violet-700">
                              Akses Penuh Semua Menu (CRUD)
                            </span>
                          ) : (
                            <div className="space-y-1">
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
                              <span
                                className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                  isCustom
                                    ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/80'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {isCustom ? 'Kustom CRUD Per-User' : 'Ikuti Template Role'}
                              </span>
                            </div>
                          )}
                        </Td>

                        <Td className="px-2.5 align-top">
                          <Badge tone={p.is_active ? 'success' : 'danger'}>
                            {p.is_active ? 'Aktif' : 'Nonaktif'}
                          </Badge>
                        </Td>

                        <Td className="px-2.5 align-top text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openCrudModal(p)}
                              title={
                                manageable
                                  ? 'Atur Hak Akses CRUD Halaman Semua Menu'
                                  : 'Lihat Hak Akses CRUD Menu'
                              }
                              aria-label={`Atur CRUD Menu ${p.full_name}`}
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer"
                            >
                              <Sliders className="h-3 w-3" />
                              <span>CRUD</span>
                            </button>

                            {(manageable || isSelf) && (
                              <button
                                type="button"
                                onClick={() => openEditUserModal(p)}
                                title="Ubah Profil & Role User"
                                aria-label={`Ubah ${p.full_name}`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            )}

                            {manageable && !isSelf && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPwInput(generateStrongPassword());
                                  setPwModalTarget({ kind: 'reset_user', user: p });
                                }}
                                title="Reset Kata Sandi User"
                                aria-label={`Reset sandi ${p.full_name}`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 transition-colors cursor-pointer"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                              </button>
                            )}

                            {manageable && !isSelf && (
                              <button
                                type="button"
                                onClick={() => void handleToggleUserActive(p)}
                                title={p.is_active ? 'Nonaktifkan Akun User' : 'Aktifkan Akun User'}
                                aria-label={p.is_active ? `Nonaktifkan ${p.full_name}` : `Aktifkan ${p.full_name}`}
                                className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                                  p.is_active
                                    ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                }`}
                              >
                                <Power className="h-3.5 w-3.5" />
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
        </div>
      )}

      {tab === 'invitations' && (
        <div className="rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
          {scopedInvitations.length === 0 ? (
            <EmptyState
              icon={<MailPlus className="h-6 w-6 text-slate-400" />}
              title="Belum ada undangan user"
              description="Klik Tambah / Undang User untuk menyiapkan akun Owner, Admin Tenant, atau Kolektor lengkap dengan Role & izin CRUD menunya."
              action={
                canCreate ? (
                  <Button size="sm" onClick={openInviteModal}>
                    <MailPlus className="h-4 w-4" />
                    Tambah / Undang User
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <Table>
              <Thead>
                <Tr>
                  <Th className="px-2.5">Email &amp; Nama</Th>
                  <Th className="px-2.5">Tenant</Th>
                  <Th className="px-2.5">Role &amp; Kolektor</Th>
                  <Th className="px-2.5">Mode Izin CRUD</Th>
                  <Th className="px-2.5">Status</Th>
                  <Th className="px-2.5 text-right">Aksi</Th>
                </Tr>
              </Thead>
              <Tbody>
                {scopedInvitations.map((inv) => {
                  const rRow = inv.custom_role_id ? roleMap.get(inv.custom_role_id) ?? null : null;
                  const tRow = tenantMap.get(inv.tenant_id);
                  const cRow = inv.collector_id ? collectorMap.get(inv.collector_id) ?? null : null;
                  const isCustom = hasCustomOverride(inv.menu_permissions);
                  return (
                    <Tr key={inv.id}>
                      <Td className="px-2.5">
                        <p className="text-xs font-bold text-slate-900">{inv.full_name}</p>
                        <p className="font-mono text-[11px] text-slate-500">{inv.email}</p>
                        {inv.phone && <p className="text-[10.5px] text-slate-400">{inv.phone}</p>}
                      </Td>
                      <Td className="px-2.5 text-xs font-semibold text-slate-800">
                        {tRow?.name ?? inv.tenant_id.slice(0, 8)}
                      </Td>
                      <Td className="px-2.5">
                        <p className="text-xs font-semibold text-slate-900">
                          {rRow?.name ?? USER_ROLE_LABELS[inv.role]}
                        </p>
                        {cRow && (
                          <p className="text-[11px] text-emerald-700">
                            Kolektor: {cRow.full_name} ({cRow.collector_code})
                          </p>
                        )}
                      </Td>
                      <Td className="px-2.5">
                        <Badge tone={isCustom ? 'info' : 'neutral'}>
                          {isCustom ? 'Kustom CRUD' : 'Ikuti Role'}
                        </Badge>
                      </Td>
                      <Td className="px-2.5">
                        {inv.accepted_at ? (
                          <div>
                            <Badge tone="success">Sudah Aktif</Badge>
                            <p className="mt-0.5 text-[10px] text-slate-400">
                              {tanggalJamWIB(inv.accepted_at)}
                            </p>
                          </div>
                        ) : (
                          <Badge tone="warning">Menunggu Login/Daftar</Badge>
                        )}
                      </Td>
                      <Td className="px-2.5 text-right">
                        {!inv.accepted_at && (
                          <div className="inline-flex items-center justify-end gap-1">
                            {inv.invite_token && (
                              <button
                                type="button"
                                onClick={() => {
                                  const actUrl = buildActivationLink(inv.email, inv.invite_token);
                                  setShareInfo({
                                    mode: 'invite',
                                    fullName: inv.full_name,
                                    email: inv.email,
                                    phone: inv.phone,
                                    tenantName: tRow?.name ?? 'Tenant',
                                    roleName: rRow?.name ?? USER_ROLE_LABELS[inv.role],
                                    activationUrl: actUrl,
                                  });
                                }}
                                title="Kirim / Salin Link Aktivasi Undangan via WhatsApp (Opsi 2)"
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                <span>Link WA</span>
                              </button>
                            )}
                            {canUpdate && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPwInput(generateStrongPassword());
                                  setPwModalTarget({ kind: 'activate_inv', inv });
                                }}
                                title="Aktifkan & Buat Kata Sandi Langsung (Opsi 1)"
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                                <span>Aktifkan</span>
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => setDeleteInvTarget(inv)}
                                title="Hapus Undangan"
                                aria-label={`Hapus undangan ${inv.email}`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </Td>
                    </Tr>
                  );
                })}
              </Tbody>
            </Table>
          )}
        </div>
      )}

      {/* MODAL 1: ATUR HAK AKSES CRUD HALAMAN SEMUA MENU PER USER */}
      <Modal
        open={crudModalOpen}
        onClose={() => !crudSaving && setCrudModalOpen(false)}
        maxWidth="2xl"
        headerTone="primary"
        title={`Hak Akses CRUD Halaman Menu — ${crudUser?.full_name ?? ''}`}
        subtitle="Atur izin Lihat (Read), Tambah (Create), Ubah (Update), dan Hapus (Delete) untuk setiap halaman menu."
        footer={
          <>
            <Button variant="outline" onClick={() => setCrudModalOpen(false)} disabled={crudSaving}>
              {crudReadOnly ? 'Tutup' : 'Batal'}
            </Button>
            {!crudReadOnly && (
              <Button type="submit" form="form-user-crud" loading={crudSaving}>
                <Sliders className="h-4 w-4" />
                Simpan Hak Akses CRUD
              </Button>
            )}
          </>
        }
      >
        {crudUser && (
          <form id="form-user-crud" onSubmit={handleSaveCrudPermissions} className="space-y-4">
            {/* Ringkasan User */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
              <div>
                <p className="text-sm font-bold text-slate-900">{crudUser.full_name}</p>
                <p className="text-xs text-slate-500">
                  {crudUser.email || crudUser.id} • Role:{' '}
                  <strong>{crudRoleRow?.name ?? USER_ROLE_LABELS[crudUser.role]}</strong>
                  {crudUser.tenant_id && tenantMap.get(crudUser.tenant_id)
                    ? ` • Tenant: ${tenantMap.get(crudUser.tenant_id)?.name}`
                    : ''}
                </p>
              </div>
              <Badge
                tone={
                  crudUser.role === 'super_admin'
                    ? 'info'
                    : crudLevel === 'tenant'
                      ? 'info'
                      : 'success'
                }
              >
                {crudUser.role === 'super_admin'
                  ? 'Super Admin (Penuh)'
                  : ROLE_LEVEL_META[crudLevel].label}
              </Badge>
            </div>

            {crudUser.role === 'super_admin' ? (
              <div className="rounded-xl border border-violet-200 bg-violet-50/70 px-4 py-3 text-xs text-violet-900">
                <strong>Super Admin Platform</strong> selalu memiliki hak akses penuh CRUD pada seluruh
                menu Web Admin untuk mencegah penguncian sistem (<em>anti-lockout</em>).
              </div>
            ) : (
              <>
                {/* Pilihan Mode: Ikuti Role vs Kustomisasi CRUD */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={crudReadOnly}
                    onClick={() => {
                      setCrudUseOverride(false);
                      setCrudMatrix(
                        resolveEffectivePermissions(
                          crudUser.role,
                          crudRoleRow?.permissions ?? null,
                          null
                        )
                      );
                    }}
                    className={`rounded-xl border-2 p-3 text-left transition-all ${
                      !crudUseOverride
                        ? 'border-blue-600 bg-blue-50/70'
                        : 'border-slate-200 bg-white hover:border-blue-300'
                    } ${crudReadOnly ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">
                        Ikuti Template Role ({crudRoleRow?.name ?? USER_ROLE_LABELS[crudUser.role]})
                      </span>
                      {!crudUseOverride && <Badge tone="info">Aktif</Badge>}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Otomatis mewarisi matriks CRUD dari Role. Jika Role diubah, izin user ini ikut
                      diperbarui.
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={crudReadOnly}
                    onClick={() => setCrudUseOverride(true)}
                    className={`rounded-xl border-2 p-3 text-left transition-all ${
                      crudUseOverride
                        ? 'border-indigo-600 bg-indigo-50/70'
                        : 'border-slate-200 bg-white hover:border-indigo-300'
                    } ${crudReadOnly ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-indigo-950">
                        Kustomisasi CRUD Khusus User Ini
                      </span>
                      {crudUseOverride && <Badge tone="info">Kustom</Badge>}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Bebas centang Lihat, Tambah, Ubah, atau Hapus di setiap halaman menu khusus untuk{' '}
                      <strong>{crudUser.full_name}</strong>.
                    </p>
                  </button>
                </div>

                {/* Matriks CRUD Semua Menu */}
                <PermissionMatrixEditor
                  level={crudLevel}
                  value={crudMatrix}
                  onChange={(next) => {
                    if (!crudUseOverride) setCrudUseOverride(true);
                    setCrudMatrix(next);
                  }}
                  readOnly={crudReadOnly || !crudUseOverride}
                  compact
                  resetLabel="Salin dari Role"
                  onResetDefault={() =>
                    setCrudMatrix(
                      resolveEffectivePermissions(
                        crudUser.role,
                        crudRoleRow?.permissions ?? null,
                        null
                      )
                    )
                  }
                />
              </>
            )}
          </form>
        )}
      </Modal>

      {/* MODAL 2: UBAH PROFIL & ROLE USER */}
      <Modal
        open={editModalOpen}
        onClose={() => !editSaving && setEditModalOpen(false)}
        maxWidth="xl"
        headerTone="primary"
        title={`Ubah User — ${editingUser?.full_name ?? ''}`}
        subtitle="Perbarui identitas, tenant, Role (Level Tenant / Kolektor), dan penautan kolektor."
        footer={
          <>
            <Button variant="outline" onClick={() => setEditModalOpen(false)} disabled={editSaving}>
              Batal
            </Button>
            <Button type="submit" form="form-edit-user" loading={editSaving}>
              Simpan Perubahan User
            </Button>
          </>
        }
      >
        {editingUser && (
          <form id="form-edit-user" onSubmit={handleSaveEditUser} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Nama Lengkap"
                tone="tinted"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
              <Input
                label="No. Telepon / WhatsApp"
                tone="tinted"
                placeholder="0812xxxxxxxx"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
              />
            </div>

            {editingUser.role !== 'super_admin' && (isSuperAdmin || editingUser.id !== callerId) && (
              <>
                {isSuperAdmin && (
                  <Select
                    label="Tenant"
                    tone="tinted"
                    required
                    value={editTenantId}
                    onChange={(e) => {
                      setEditTenantId(e.target.value);
                      setEditCollectorId('');
                    }}
                    options={tenants.map((t) => ({ value: t.id, label: t.name }))}
                  />
                )}

                <Select
                  label="Role & Level Akses (dari Role & Permission)"
                  tone="tinted"
                  required
                  value={editRoleId}
                  onChange={(e) => {
                    setEditRoleId(e.target.value);
                    const r = roleMap.get(e.target.value);
                    if (r && r.level !== 'collector') setEditCollectorId('');
                  }}
                  placeholder="-- Pilih Role --"
                  options={editAssignableRoles.map((r) => ({
                    value: r.id,
                    label: `[${r.level === 'tenant' ? 'Level Tenant' : 'Level Kolektor'}] ${r.name}`,
                  }))}
                />

                {editEffectiveLevel === 'collector' && (
                  <Select
                    label="Tautkan Data Kolektor (Wajib untuk Level Kolektor)"
                    tone="tinted"
                    required
                    value={editCollectorId}
                    onChange={(e) => setEditCollectorId(e.target.value)}
                    placeholder="-- Pilih Kolektor di Tenant ini --"
                    options={editTenantCollectors.map((c) => ({
                      value: c.id,
                      label: `${c.full_name} (${c.collector_code})`,
                    }))}
                  />
                )}

                {editingUser.id !== callerId && (
                  <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editActive}
                      onChange={(e) => setEditActive(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    <span>Akun Aktif (dapat login ke aplikasi)</span>
                  </label>
                )}
              </>
            )}
          </form>
        )}
      </Modal>

      {/* MODAL 3: TAMBAH / UNDANG USER BARU (OPSI 1 + OPSI 2) */}
      <Modal
        open={invModalOpen}
        onClose={() => !invSaving && setInvModalOpen(false)}
        maxWidth="2xl"
        headerTone="primary"
        title="Tambah / Undang User Baru"
        subtitle="Pilih buat akun aktif langsung dengan kata sandi (Opsi 1) atau kirim link aktivasi mandiri via WhatsApp (Opsi 2)."
        footer={
          <>
            <Button variant="outline" onClick={() => setInvModalOpen(false)} disabled={invSaving}>
              Batal
            </Button>
            <Button type="submit" form="form-invite-user" loading={invSaving}>
              {createMode === 'direct' ? (
                <>
                  <UserPlus className="h-4 w-4" />
                  Buat Akun Aktif Sekarang
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4" />
                  Buat Link Aktivasi Undangan
                </>
              )}
            </Button>
          </>
        }
      >
        <form id="form-invite-user" onSubmit={handleCreateInvitation} className="space-y-4">
          {/* Pemilihan Mode Onboarding: Opsi 1 vs Opsi 2 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setCreateMode('direct')}
              className={`rounded-xl border-2 p-3 text-left transition-all cursor-pointer ${
                createMode === 'direct'
                  ? 'border-blue-600 bg-blue-50/70 shadow-2xs'
                  : 'border-slate-200 bg-white hover:border-blue-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-950">
                  <UserPlus className="h-4 w-4 text-blue-600" />
                  Buat Akun Aktif + Kata Sandi
                </span>
                {createMode === 'direct' && <Badge tone="info">Dipilih</Badge>}
              </div>
              <p className="mt-1 text-[11px] text-slate-600">
                Akun langsung aktif &amp; siap login seketika. Kirim email + sandi ke WA user dalam 1 klik.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setCreateMode('invite')}
              className={`rounded-xl border-2 p-3 text-left transition-all cursor-pointer ${
                createMode === 'invite'
                  ? 'border-emerald-600 bg-emerald-50/70 shadow-2xs'
                  : 'border-slate-200 bg-white hover:border-emerald-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-950">
                  <Link2 className="h-4 w-4 text-emerald-600" />
                  Kirim Link Aktivasi (User Buat Sandi)
                </span>
                {createMode === 'invite' && <Badge tone="success">Dipilih</Badge>}
              </div>
              <p className="mt-1 text-[11px] text-slate-600">
                Hasilkan tautan aktivasi unik bertoken untuk dikirim via WA agar user menentukan sandi sendiri.
              </p>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Email Login User"
              tone="tinted"
              type="email"
              required
              placeholder="admin@tenant.id"
              value={invEmail}
              onChange={(e) => setInvEmail(e.target.value)}
            />
            <Input
              label="Nama Lengkap"
              tone="tinted"
              required
              placeholder="Nama lengkap user"
              value={invName}
              onChange={(e) => setInvName(e.target.value)}
            />
            <Input
              label="No. Telepon / WA (untuk Kirim Akses)"
              tone="tinted"
              placeholder="0821xxxxxxxx"
              value={invPhone}
              onChange={(e) => setInvPhone(e.target.value)}
            />
          </div>

          {createMode === 'direct' && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-blue-950">
                  Kata Sandi Awal User (minimal 8 karakter) <span className="text-rose-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setInvPassword(generateStrongPassword())}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  Acak Sandi Kuat
                </button>
              </div>
              <div className="relative">
                <input
                  type={showInvPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={invPassword}
                  onChange={(e) => setInvPassword(e.target.value)}
                  placeholder="Minimal 8 karakter..."
                  className="w-full h-10 rounded-xl border border-blue-200 bg-white pl-3.5 pr-10 font-mono text-sm font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowInvPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showInvPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {isSuperAdmin && (
              <Select
                label="Tenant Tujuan"
                tone="tinted"
                required
                value={invTenantId}
                onChange={(e) => {
                  const nextTid = e.target.value;
                  setInvTenantId(nextTid);
                  setInvCollectorId('');
                  const nextRoles = getAssignableRolesForTenant(nextTid);
                  if (!nextRoles.some((r) => r.id === invRoleId)) {
                    const fallback = nextRoles[0];
                    if (fallback) handleInviteRoleChange(fallback.id);
                    else setInvRoleId('');
                  }
                }}
                placeholder="-- Pilih Tenant --"
                options={tenants.map((t) => ({ value: t.id, label: t.name }))}
              />
            )}

            <Select
              label="Role & Level Akses"
              tone="tinted"
              required
              value={invRoleId}
              onChange={(e) => handleInviteRoleChange(e.target.value)}
              placeholder="-- Pilih Role --"
              options={invAssignableRoles.map((r) => ({
                value: r.id,
                label: `[${r.level === 'tenant' ? 'Level Tenant' : 'Level Kolektor'}] ${r.name}`,
              }))}
            />
          </div>

          {invLevel === 'collector' && (
            <Select
              label="Tautkan Data Kolektor (Wajib untuk Level Kolektor)"
              tone="tinted"
              required
              value={invCollectorId}
              onChange={(e) => setInvCollectorId(e.target.value)}
              placeholder="-- Pilih Kolektor di Tenant ini --"
              options={invTenantCollectors.map((c) => ({
                value: c.id,
                label: `${c.full_name} (${c.collector_code})`,
              }))}
            />
          )}

          {/* Opsi Prasetel CRUD Menu */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={invUseCustomCrud}
                onChange={(e) => setInvUseCustomCrud(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <span>
                <strong className="text-slate-900">
                  Kustomisasi Hak Akses CRUD Menu Khusus User Ini (Opsional)
                </strong>
                <span className="block text-[11px] text-slate-500">
                  Biarkan tidak dicentang jika user cukup mengikuti matriks CRUD dari Role yang dipilih.
                </span>
              </span>
            </label>

            {invUseCustomCrud && (
              <PermissionMatrixEditor
                level={invLevel}
                value={invMatrix}
                onChange={setInvMatrix}
                compact
                resetLabel="Salin dari Role"
                onResetDefault={() => {
                  if (selectedInvRole) {
                    setInvMatrix(
                      parsePermissionMatrix(
                        selectedInvRole.permissions,
                        defaultPermissionsForBaseRole(selectedInvRole.base_role)
                      )
                    );
                  }
                }}
              />
            )}
          </div>
        </form>
      </Modal>

      {/* MODAL 4: AKTIFKAN UNDANGAN PENDING (+ SANDI) ATAU RESET SANDI USER */}
      <Modal
        open={Boolean(pwModalTarget)}
        onClose={() => !pwSaving && setPwModalTarget(null)}
        maxWidth="md"
        headerTone="primary"
        title={
          pwModalTarget?.kind === 'activate_inv'
            ? `Aktifkan Akun — ${pwModalTarget.inv.full_name}`
            : `Reset Kata Sandi — ${pwModalTarget?.user.full_name ?? ''}`
        }
        subtitle={
          pwModalTarget?.kind === 'activate_inv'
            ? `Tetapkan kata sandi awal untuk ${pwModalTarget.inv.email} agar langsung bisa login.`
            : `Tetapkan kata sandi baru untuk ${pwModalTarget?.user.email ?? ''}.`
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setPwModalTarget(null)} disabled={pwSaving}>
              Batal
            </Button>
            <Button type="submit" form="form-set-password" loading={pwSaving}>
              <KeyRound className="h-4 w-4" />
              {pwModalTarget?.kind === 'activate_inv' ? 'Aktifkan Akun Sekarang' : 'Simpan Sandi Baru'}
            </Button>
          </>
        }
      >
        <form id="form-set-password" onSubmit={handleSubmitPasswordModal} className="space-y-3.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-slate-800">
              Kata Sandi (minimal 8 karakter)
            </label>
            <button
              type="button"
              onClick={() => setPwInput(generateStrongPassword())}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              Acak Sandi
            </button>
          </div>
          <Input
            tone="tinted"
            type="text"
            required
            minLength={8}
            value={pwInput}
            onChange={(e) => setPwInput(e.target.value)}
            placeholder="Minimal 8 karakter..."
          />
          <p className="text-[11px] text-slate-500">
            Setelah disimpan, tombol <strong>Kirim via WhatsApp</strong> akan langsung muncul agar
            Anda mudah membagikannya ke pengguna.
          </p>
        </form>
      </Modal>

      {/* MODAL 5: BAGIKAN INFO LOGIN / LINK AKTIVASI VIA WHATSAPP 1-KLIK */}
      <Modal
        open={Boolean(shareInfo)}
        onClose={() => setShareInfo(null)}
        maxWidth="lg"
        headerTone="primary"
        title={
          shareInfo?.mode === 'invite'
            ? 'Tautan Aktivasi Siap Dikirim!'
            : shareInfo?.mode === 'reset'
              ? 'Kata Sandi Baru Siap Dikirim!'
              : 'Akun User Aktif & Siap Digunakan!'
        }
        subtitle={
          shareInfo ? `${shareInfo.fullName} (${shareInfo.email}) — ${shareInfo.tenantName}` : ''
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setShareInfo(null)}>
              Tutup
            </Button>
            {shareInfo && (
              <>
                <Button
                  variant="outline"
                  onClick={() => void copyShareText(buildShareMessageText(shareInfo))}
                >
                  {copiedShare ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-600" />
                      Tersalin!
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4 text-slate-600" />
                      Salin Pesan
                    </>
                  )}
                </Button>
                <a
                  href={buildShareWaHref(shareInfo)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700 shadow-xs"
                >
                  <MessageCircle className="h-4 w-4" />
                  Kirim via WhatsApp {shareInfo.phone ? `(${shareInfo.phone})` : ''}
                </a>
              </>
            )}
          </>
        }
      >
        {shareInfo && (
          <div className="space-y-3.5 text-xs">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-emerald-800">Email Login:</span>
                <strong className="font-mono text-emerald-950">{shareInfo.email}</strong>
              </div>
              {shareInfo.password && (
                <div className="flex justify-between gap-2">
                  <span className="text-emerald-800">Kata Sandi:</span>
                  <strong className="font-mono text-sm text-emerald-950 select-all">
                    {shareInfo.password}
                  </strong>
                </div>
              )}
              {shareInfo.activationUrl && (
                <div className="pt-1">
                  <span className="text-emerald-800 block mb-1">Tautan Aktivasi Mandiri:</span>
                  <p className="rounded-lg bg-white border border-emerald-200 p-2 font-mono text-[11px] break-all select-all text-slate-800">
                    {shareInfo.activationUrl}
                  </p>
                </div>
              )}
            </div>

            <div>
              <p className="font-semibold text-slate-700 mb-1.5">Pratinjau Pesan WhatsApp:</p>
              <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3 font-sans text-xs text-slate-700 leading-relaxed">
                {buildShareMessageText(shareInfo)}
              </pre>
            </div>
          </div>
        )}
      </Modal>

      {/* Confirm Delete Invitation */}
      <ConfirmDialog
        open={Boolean(deleteInvTarget)}
        onClose={() => !deletingInv && setDeleteInvTarget(null)}
        onConfirm={handleDeleteInvitation}
        loading={deletingInv}
        variant="danger"
        title={`Hapus Undangan "${deleteInvTarget?.email ?? ''}"?`}
        description="Undangan yang belum diaktifkan ini akan dihapus permanen dan tidak akan terhubung saat email tersebut mendaftar."
        confirmLabel="Ya, Hapus Undangan"
      />
    </div>
  );
}
