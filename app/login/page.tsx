import { redirect } from 'next/navigation';
import { getDefaultHomeForRole, getSessionProfile } from '@/lib/auth';
import { LandingLoginExperience } from '@/components/LandingLoginExperience';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const session = await getSessionProfile();
  if (session) {
    redirect(getDefaultHomeForRole(session.profile.role));
  }
  return <LandingLoginExperience defaultLoginOpen={false} />;
}
