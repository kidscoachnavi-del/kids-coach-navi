import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import LoginFormClient from '@/components/auth/LoginFormClient';
import { isLineLoginConfigured } from '@/lib/kcn-line-auth';

export const dynamic = 'force-dynamic';

export default function LoginPage() {
  const lineLoginEnabled = isLineLoginConfigured();

  return (
    <Suspense
      fallback={
        <div className="relative min-h-screen flex items-center justify-center p-4 bg-slate-50 font-sans">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <LoginFormClient lineLoginEnabled={lineLoginEnabled} />
    </Suspense>
  );
}
