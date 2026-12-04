import CoachOnboardingDemo from '@/components/kids-coach/CoachOnboardingDemo'
import FunnelPageTracker from '@/components/kids-coach/FunnelPageTracker'

export const dynamic = 'force-dynamic'

export default function CoachOnboardingPage() {
    return (
        <>
            <FunnelPageTracker eventType="onboarding_view" />
            <CoachOnboardingDemo />
        </>
    )
}
