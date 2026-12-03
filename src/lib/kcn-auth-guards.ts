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
 * - 本番環境では環境変数（NEXT_PUBLIC_APP_URL / NEXT_PUBLIC_SITE_URL）を最優先し、
 *   Origin / Host ヘッダ改ざんによるリンクハイジャックを防止する
 */
export function resolveAppOrigin(
  headerOrigin?: string | null,
  env?: { NEXT_PUBLIC_APP_URL?: string; NEXT_PUBLIC_SITE_URL?: string }
): string {
  const isProduction = process.env.NODE_ENV === 'production';
  const candidates = isProduction
    ? [
        env?.NEXT_PUBLIC_APP_URL,
        env?.NEXT_PUBLIC_SITE_URL,
        headerOrigin,
        'https://kids-coach-navi.com',
      ]
    : [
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

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitBucket>();

/**
 * リクエストヘッダからクライアントIPアドレスを抽出する（レート制限キー用）
 */
export function extractClientIp(headers: {
  get(name: string): string | null;
}): string {
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'unknown';
}

/**
 * 軽量なプロセス内スライディングウィンドウ型レート制限
 * （同一インスタンス内でのバースト送信・悪用を緩和する）
 */
export function checkInMemoryRateLimit(params: {
  key: string;
  limit: number;
  windowMs: number;
  nowMs?: number;
}): { allowed: boolean; retryAfterSec: number } {
  const now = params.nowMs ?? Date.now();

  // メモリ肥大防止のため、エントリ数が増えたら期限切れを掃除する
  if (rateLimitStore.size > 2000) {
    for (const [k, bucket] of rateLimitStore.entries()) {
      if (bucket.resetAt <= now) {
        rateLimitStore.delete(k);
      }
    }
  }

  const current = rateLimitStore.get(params.key);
  if (!current || current.resetAt <= now) {
    rateLimitStore.set(params.key, {
      count: 1,
      resetAt: now + params.windowMs,
    });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (current.count >= params.limit) {
    const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  current.count += 1;
  return { allowed: true, retryAfterSec: 0 };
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
