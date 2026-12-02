import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

export async function assertKcnAdmin(): Promise<
  | { ok: true; status: 200; userId: string }
  | { ok: false; status: 401 | 403; userId: string | null }
> {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { ok: false, status: 401, userId: null };
  }

  const isAdminEmail = user.email?.toLowerCase() === 'info@swim-partners.com';
  const adminClient = createAdminClient();
  const [{ data: kcnUser }, { data: profile }] = await Promise.all([
    adminClient.from('kcn_users').select('role').eq('id', user.id).maybeSingle(),
    adminClient.from('profiles').select('role').eq('id', user.id).maybeSingle(),
  ]);

  if (!isAdminEmail && kcnUser?.role !== 'admin' && profile?.role !== 'admin') {
    return { ok: false, status: 403, userId: user.id };
  }

  return { ok: true, status: 200, userId: user.id };
}
