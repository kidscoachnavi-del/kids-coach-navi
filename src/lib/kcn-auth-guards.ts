/**
 * キッズコーチナビ 認証・リダイレクト・本人性検証の共通ガード
 */

export const ONE_CLICK_CHECKOUT_DISABLED_MESSAGE =
  'ワンクリック決済はセキュリティ強化のため現在一時停止しています。通常のクレジットカード決済（Stripe Checkout）をご利用ください。';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * UUID 形式かどうかを検証する
 */
export function isUuid(value?: string | null): boolean {
  return Boolean(value && UUID_REGEX.test(value.trim()));
}

/**
 * オープンリダイレクトを防ぐため、アプリ内の安全な相対パスのみ許可する
 */
export function sanitizeRedirectPath(
  path?: string | null,
  fallback = '/'
): string {
  if (typeof path !== 'string') return fallback;
  const trimmed = path.trim();
  if (!trimmed) return fallback;
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  if (/[\r\n\t\0\\]/.test(trimmed)) return fallback;
  return trimmed;
}

/**
 * アプリのオリジン URL を環境変数・リクエストヘッダから安全に解決する
 */
export function resolveAppOrigin(
  headerOrigin?: string | null,
  env?: { NEXT_PUBLIC_APP_URL?: string; NEXT_PUBLIC_SITE_URL?: string }
): string {
  const candidates = [
    headerOrigin,
    env?.NEXT_PUBLIC_APP_URL,
    env?.NEXT_PUBLIC_SITE_URL,
    'https://kids-coach-navi.com',
  ];

  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const trimmed = candidate.trim().replace(/\/+$/, '');
    if (/^https?:\/\/[^/\s]+/i.test(trimmed)) {
      return trimmed;
    }
  }

  return 'https://kids-coach-navi.com';
}

export type CoachRegistrationIdentityResult =
  | { allowed: true }
  | {
      allowed: false;
      status: 409;
      requiresLogin: true;
      error: string;
    };

/**
 * コーチ申請時の既存ユーザー乗っ取りを防止する
 */
export function evaluateCoachRegistrationIdentity(params: {
  authenticatedUserId: string | null;
  existingUserId: string | null;
}): CoachRegistrationIdentityResult {
  const { authenticatedUserId, existingUserId } = params;
  if (existingUserId && existingUserId !== authenticatedUserId) {
    return {
      allowed: false,
      status: 409,
      requiresLogin: true,
      error:
        'このメールアドレスは既に登録されています。ログインしてから再申請・手続きを行ってください。',
    };
  }
  return { allowed: true };
}

export type CheckoutCustomerIdentityResult =
  | { mode: 'authenticated'; userId: string }
  | {
      mode: 'reject';
      status: 409;
      requiresLogin: true;
      error: string;
    }
  | { mode: 'guest_new' };

/**
 * 決済セッション作成時の顧客本人性を検証し、未ログインでの既存顧客紐付けを遮断する
 */
export function evaluateCheckoutCustomerIdentity(params: {
  authenticatedUserId: string | null;
  existingEmailUserId: string | null;
}): CheckoutCustomerIdentityResult {
  const { authenticatedUserId, existingEmailUserId } = params;
  if (authenticatedUserId) {
    return { mode: 'authenticated', userId: authenticatedUserId };
  }
  if (existingEmailUserId) {
    return {
      mode: 'reject',
      status: 409,
      requiresLogin: true,
      error:
        'このメールアドレスは既に登録されています。ログインしてから予約を進めてください。',
    };
  }
  return { mode: 'guest_new' };
}
