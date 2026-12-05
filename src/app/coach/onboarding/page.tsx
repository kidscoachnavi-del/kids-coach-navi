import CoachOnboardingDemo from '@/components/kids-coach/CoachOnboardingDemo';
import FunnelPageTracker from '@/components/kids-coach/FunnelPageTracker';
import { isLineLoginConfigured } from '@/lib/kcn-line-auth';

export const dynamic = 'force-dynamic';

export default function CoachOnboardingPage() {
  const lineLoginEnabled = isLineLoginConfigured();

  return (
    <>
      <FunnelPageTracker eventType="onboarding_view" />
      <CoachOnboardingDemo lineLoginEnabled={lineLoginEnabled} />
    </>
  );
}
