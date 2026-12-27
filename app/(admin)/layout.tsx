import { requireAdminProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { AdminShell, type AdminTenantOption } from '@/components/AdminShell';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAdminProfile();
  const supabase = await createClient();
  const isSuperAdmin = session.profile.role === 'super_admin';

  const [{ data: periods }, { count: pendingCount }, tenantsRes] = await Promise.all([
    supabase
      .from('arisan_periods')
      .select('name')
      .eq('is_active', true)
      .order('start_date', { ascending: false })
      .limit(1),
    supabase
      .from('payments')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending'),
    isSuperAdmin
      ? supabase.from('tenants').select('id, name, status').order('name', { ascending: true })
      : Promise.resolve({ data: [] as AdminTenantOption[] }),
  ]);

  const activePeriodLabel = periods?.[0]?.name ?? 'Natal & Tahun Baru 2026/2027';
  const tenantOptions: AdminTenantOption[] = (tenantsRes.data ?? []) as AdminTenantOption[];

  return (
    <AdminShell
      session={session}
      activePeriodLabel={activePeriodLabel}
      pendingPaymentCount={pendingCount ?? 0}
      tenantOptions={tenantOptions}
    >
      {children}
    </AdminShell>
  );
}
