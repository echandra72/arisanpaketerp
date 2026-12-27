import { createClient } from '@/lib/supabase/server';
import { requireCollectorProfile } from '@/lib/auth';
import { KolektorShell } from '@/components/KolektorShell';

export const dynamic = 'force-dynamic';

export default async function KolektorLayout({ children }: { children: React.ReactNode }) {
  const session = await requireCollectorProfile();
  const supabase = await createClient();

  let collectorArea: string | null = null;
  let collectorCode: string | null = null;
  let overdueCount = 0;

  if (session.profile.collector_id) {
    const [{ data: col }, { count }] = await Promise.all([
      supabase
        .from('collectors')
        .select('address, collector_code')
        .eq('id', session.profile.collector_id)
        .maybeSingle(),
      supabase
        .from('v_installment_aging')
        .select('*', { count: 'exact', head: true })
        .eq('subscription_status', 'active')
        .in('installment_status', ['unpaid', 'partial'])
        .gt('days_overdue', 0),
    ]);
    collectorArea = col?.address ?? null;
    collectorCode = col?.collector_code ?? null;
    overdueCount = count ?? 0;
  }

  return (
    <KolektorShell
      session={session}
      collectorArea={collectorArea}
      collectorCode={collectorCode}
      overdueCount={overdueCount}
    >
      {children}
    </KolektorShell>
  );
}
