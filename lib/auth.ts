import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { resolveEffectivePermissions } from '@/lib/permissions';
import type { AppRole, SessionProfile, UserRole } from '@/lib/types';

export function isAdminRole(role: UserRole): boolean {
  return role === 'super_admin' || role === 'owner' || role === 'admin';
}

export function getDefaultHomeForRole(role: UserRole): string {
  if (role === 'collector') return '/kolektor';
  return '/admin/dashboard';
}

/**
 * Ambil sesi user terverifikasi + profil role/tenant/collector dari public.profiles.
 * Mengembalikan null bila tidak login atau profil tidak aktif/belum terdaftar.
 */
export async function getSessionProfile(): Promise<SessionProfile | null> {
  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) return null;

  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .eq('is_active', true)
    .maybeSingle();

  if (!profile) return null;

  let tenantName: string | null = null;
  if (profile.tenant_id) {
    const { data: tenant } = await supabase
      .from('tenants')
      .select('name')
      .eq('id', profile.tenant_id)
      .maybeSingle();
    tenantName = tenant?.name ?? null;
  }

  let customRole: AppRole | null = null;
  if (profile.custom_role_id) {
    const { data: roleRow } = await supabase
      .from('app_roles')
      .select('*')
      .eq('id', profile.custom_role_id)
      .maybeSingle();
    customRole = roleRow ?? null;
  }

  const effectivePermissions = resolveEffectivePermissions(
    profile.role,
    customRole?.permissions ?? null,
    profile.menu_permissions ?? null
  );

  return {
    userId: user.id,
    email: user.email ?? profile.email ?? '',
    profile,
    tenantName,
    customRole,
    effectivePermissions,
  };
}

export async function requireAdminProfile(): Promise<SessionProfile> {
  const session = await getSessionProfile();
  if (!session) redirect('/login');
  if (!isAdminRole(session.profile.role)) {
    redirect(getDefaultHomeForRole(session.profile.role));
  }
  return session;
}

export async function requireSuperAdminProfile(): Promise<SessionProfile> {
  const session = await requireAdminProfile();
  if (session.profile.role !== 'super_admin') {
    redirect('/admin/dashboard');
  }
  return session;
}

export async function requireCollectorProfile(): Promise<SessionProfile> {
  const session = await getSessionProfile();
  if (!session) redirect('/login');
  if (session.profile.role !== 'collector') {
    redirect(getDefaultHomeForRole(session.profile.role));
  }
  return session;
}
