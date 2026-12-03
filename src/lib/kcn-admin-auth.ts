import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

const DEFAULT_ADMIN_EMAILS = ['info@swim-partners.com'];

/**
 * 管理者メールアドレス一覧を環境変数 KCN_ADMIN_EMAILS（カンマ区切り）から解決する
 * 未設定時はデフォルトの info@swim-partners.com を維持する
 */
export function getKcnAdminEmails(): string[] {
  const raw = process.env.KCN_ADMIN_EMAILS;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const parsed = raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (parsed.length > 0) {
      return Array.from(new Set(parsed));
    }
  }
  return DEFAULT_ADMIN_EMAILS;
}

/**
 * メールアドレスが管理者として許可されているか判定する
 */
export function isKcnAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return getKcnAdminEmails().includes(normalized);
}

/**
 * ユーザーのメール・kcn_users.role・profiles.role から管理者権限を統一判定する
 */
export function isKcnAdminUser(params: {
  email?: string | null;
  kcnRole?: string | null;
  profileRole?: string | null;
}): boolean {
  return (
    isKcnAdminEmail(params.email) ||
    params.kcnRole === 'admin' ||
    params.profileRole === 'admin'
  );
}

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

  const adminClient = createAdminClient();
  const [{ data: kcnUser }, { data: profile }] = await Promise.all([
    adminClient.from('kcn_users').select('role').eq('id', user.id).maybeSingle(),
    adminClient.from('profiles').select('role').eq('id', user.id).maybeSingle(),
  ]);

  if (
    !isKcnAdminUser({
      email: user.email,
      kcnRole: kcnUser?.role,
      profileRole: profile?.role,
    })
  ) {
    return { ok: false, status: 403, userId: user.id };
  }

  return { ok: true, status: 200, userId: user.id };
}
