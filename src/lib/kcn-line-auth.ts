import crypto from 'node:crypto';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveAppOrigin, sanitizeRedirectPath } from '@/lib/kcn-auth-guards';
import { isDeliverableNotificationEmail } from '@/lib/kcn-email';
import type { UserRole } from '@/types/kids-coach-db';

export const LINE_AUTHORIZE_URL =
  'https://access.line.me/oauth2/v2.1/authorize';
export const LINE_TOKEN_URL = 'https://api.line.me/oauth2/v2.1/token';
export const LINE_PROFILE_URL = 'https://api.line.me/v2/profile';
export const LINE_VERIFY_ID_TOKEN_URL =
  'https://api.line.me/oauth2/v2.1/verify';

export const LINE_CALLBACK_PATH = '/api/auth/line/callback';
export const LINE_DEFAULT_CALLBACK_URL =
  'https://kids-coach-navi.com/api/auth/line/callback';
export const LINE_OAUTH_STATE_COOKIE = 'kcn_line_oauth_state';
export const LINE_OAUTH_STATE_TTL_SEC = 10 * 60;

const LINE_HTTP_TIMEOUT_MS = 10000;

export interface LineLoginEnvConfig {
  channelId: string;
  channelSecret: string;
}

export function getLineLoginConfig(env?: {
  LINE_LOGIN_CHANNEL_ID?: string;
  LINE_LOGIN_CHANNEL_SECRET?: string;
}): LineLoginEnvConfig | null {
  const channelId = (
    env?.LINE_LOGIN_CHANNEL_ID ?? process.env.LINE_LOGIN_CHANNEL_ID ?? ''
  ).trim();
  const channelSecret = (
    env?.LINE_LOGIN_CHANNEL_SECRET ??
    process.env.LINE_LOGIN_CHANNEL_SECRET ??
    ''
  ).trim();

  if (!channelId || !channelSecret) {
    return null;
  }

  return { channelId, channelSecret };
}

export function isLineLoginConfigured(env?: {
  LINE_LOGIN_CHANNEL_ID?: string;
  LINE_LOGIN_CHANNEL_SECRET?: string;
}): boolean {
  return getLineLoginConfig(env) !== null;
}

/**
 * LINE 認可コードフローのコールバック URL を解決する
 * 本番環境では https://kids-coach-navi.com/api/auth/line/callback へ固定される
 */
export function resolveLineCallbackUrl(requestOrigin?: string | null): string {
  const appOrigin = resolveAppOrigin(requestOrigin, {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  });
  return `${appOrigin}${LINE_CALLBACK_PATH}`;
}

/**
 * メールアドレス未取得の LINE ユーザーを Supabase Auth (auth.users) 上で一意管理するための
 * RFC 2606 / 6761 予約済み .invalid ドメイン内部識別アドレス
 */
export function buildSyntheticLineAuthEmail(lineUserId: string): string {
  const normalized = lineUserId.trim();
  const slug =
    normalized
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 40) || 'user';
  const digest = crypto
    .createHash('sha256')
    .update(normalized)
    .digest('hex')
    .slice(0, 16);
  return `line-${slug}-${digest}@line-login.kids-coach-navi.invalid`;
}

export interface LineOAuthStatePayload {
  state: string;
  nonce: string;
  codeVerifier: string;
  redirectTo: string;
  intent: 'login' | 'link';
  linkUserId: string | null;
  retriedWithoutEmail: boolean;
  issuedAt: number;
}

function signStatePayloadB64(payloadB64: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');
}

export function encodeSignedLineOAuthState(
  payload: LineOAuthStatePayload,
  secret: string
): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = signStatePayloadB64(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

export function decodeSignedLineOAuthState(
  cookieValue: string | undefined | null,
  secret: string,
  nowMs = Date.now()
): LineOAuthStatePayload | null {
  if (!cookieValue || typeof cookieValue !== 'string') return null;
  const dotIndex = cookieValue.indexOf('.');
  if (dotIndex <= 0 || dotIndex === cookieValue.length - 1) return null;

  const payloadB64 = cookieValue.slice(0, dotIndex);
  const providedSig = cookieValue.slice(dotIndex + 1);
  const expectedSig = signStatePayloadB64(payloadB64, secret);

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as Partial<LineOAuthStatePayload>;

    if (
      typeof parsed.state !== 'string' ||
      !parsed.state ||
      typeof parsed.nonce !== 'string' ||
      !parsed.nonce ||
      typeof parsed.codeVerifier !== 'string' ||
      !parsed.codeVerifier ||
      typeof parsed.issuedAt !== 'number'
    ) {
      return null;
    }

    if (
      nowMs - parsed.issuedAt > LINE_OAUTH_STATE_TTL_SEC * 1000 ||
      parsed.issuedAt > nowMs + 60_000
    ) {
      return null;
    }

    return {
      state: parsed.state,
      nonce: parsed.nonce,
      codeVerifier: parsed.codeVerifier,
      redirectTo: sanitizeRedirectPath(parsed.redirectTo, ''),
      intent: parsed.intent === 'link' ? 'link' : 'login',
      linkUserId:
        typeof parsed.linkUserId === 'string' && parsed.linkUserId
          ? parsed.linkUserId
          : null,
      retriedWithoutEmail: Boolean(parsed.retriedWithoutEmail),
      issuedAt: parsed.issuedAt,
    };
  } catch {
    return null;
  }
}

export function generatePkceChallenge(codeVerifier: string): string {
  return crypto.createHash('sha256').update(codeVerifier).digest('base64url');
}

export function createFreshLineOAuthState(params: {
  redirectTo?: string | null;
  intent?: 'login' | 'link';
  linkUserId?: string | null;
  retriedWithoutEmail?: boolean;
  nowMs?: number;
}): LineOAuthStatePayload {
  return {
    // LINE 仕様上 state は URL エンコード不要な英数字のみで構成する
    state: crypto.randomBytes(24).toString('hex'),
    nonce: crypto.randomBytes(24).toString('hex'),
    codeVerifier: crypto.randomBytes(32).toString('base64url'),
    redirectTo: sanitizeRedirectPath(params.redirectTo, ''),
    intent: params.intent === 'link' ? 'link' : 'login',
    linkUserId: params.linkUserId || null,
    retriedWithoutEmail: Boolean(params.retriedWithoutEmail),
    issuedAt: params.nowMs ?? Date.now(),
  };
}

export function buildLineAuthorizeUrl(params: {
  channelId: string;
  callbackUrl: string;
  statePayload: LineOAuthStatePayload;
  includeEmailScope?: boolean;
}): string {
  const includeEmail = params.includeEmailScope ?? true;
  const scope = includeEmail ? 'profile openid email' : 'profile openid';
  const codeChallenge = generatePkceChallenge(params.statePayload.codeVerifier);

  const url = new URL(LINE_AUTHORIZE_URL);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', params.channelId);
  url.searchParams.set('redirect_uri', params.callbackUrl);
  url.searchParams.set('state', params.statePayload.state);
  url.searchParams.set('scope', scope);
  url.searchParams.set('nonce', params.statePayload.nonce);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  // 同一プロバイダー配下に LINE 公式アカウントがリンクされている場合、ログイン同意時に友だち追加を案内
  url.searchParams.set('bot_prompt', 'normal');

  return url.toString();
}

export interface VerifiedLineIdentity {
  lineUserId: string;
  displayName: string;
  pictureUrl: string | null;
  email: string | null;
}

/**
 * 認可コードをアクセストークン・IDトークンへ交換し、プロフィールおよび（取得できた場合は）確認済みメールを取得する
 */
export async function exchangeAndVerifyLineCode(params: {
  code: string;
  callbackUrl: string;
  channelId: string;
  channelSecret: string;
  codeVerifier: string;
  expectedNonce: string;
  fetchImpl?: typeof globalThis.fetch;
}): Promise<
  | { ok: true; identity: VerifiedLineIdentity }
  | { ok: false; errorCode: string; detail?: string }
> {
  const fetchFn = params.fetchImpl ?? globalThis.fetch;

  // 1. トークン交換
  const tokenForm = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: params.callbackUrl,
    client_id: params.channelId,
    client_secret: params.channelSecret,
    code_verifier: params.codeVerifier,
  });

  let accessToken = '';
  let idToken = '';

  try {
    const tokenRes = await fetchFn(LINE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenForm.toString(),
      signal: AbortSignal.timeout(LINE_HTTP_TIMEOUT_MS),
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text().catch(() => '');
      return {
        ok: false,
        errorCode: 'token_exchange_failed',
        detail: `${tokenRes.status}: ${errText.slice(0, 200)}`,
      };
    }

    const tokenJson = (await tokenRes.json()) as {
      access_token?: unknown;
      id_token?: unknown;
    };
    accessToken =
      typeof tokenJson.access_token === 'string'
        ? tokenJson.access_token.trim()
        : '';
    idToken =
      typeof tokenJson.id_token === 'string' ? tokenJson.id_token.trim() : '';

    if (!accessToken) {
      return {
        ok: false,
        errorCode: 'missing_access_token',
      };
    }
  } catch (err) {
    return {
      ok: false,
      errorCode: 'token_exchange_network_error',
      detail: err instanceof Error ? err.message : String(err),
    };
  }

  // 2. プロフィール取得（userId 主キー確定）
  let lineUserId = '';
  let displayName = '';
  let pictureUrl: string | null = null;

  try {
    const profileRes = await fetchFn(LINE_PROFILE_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(LINE_HTTP_TIMEOUT_MS),
    });

    if (!profileRes.ok) {
      const errText = await profileRes.text().catch(() => '');
      return {
        ok: false,
        errorCode: 'profile_fetch_failed',
        detail: `${profileRes.status}: ${errText.slice(0, 200)}`,
      };
    }

    const profileJson = (await profileRes.json()) as {
      userId?: unknown;
      displayName?: unknown;
      pictureUrl?: unknown;
    };

    lineUserId =
      typeof profileJson.userId === 'string' ? profileJson.userId.trim() : '';
    displayName =
      typeof profileJson.displayName === 'string'
        ? profileJson.displayName.trim()
        : '';
    pictureUrl =
      typeof profileJson.pictureUrl === 'string' && profileJson.pictureUrl.trim()
        ? profileJson.pictureUrl.trim()
        : null;

    if (!lineUserId) {
      return {
        ok: false,
        errorCode: 'missing_line_user_id',
      };
    }
  } catch (err) {
    return {
      ok: false,
      errorCode: 'profile_fetch_network_error',
      detail: err instanceof Error ? err.message : String(err),
    };
  }

  // 3. IDトークン検証（email 取得および sub / nonce 一致確認。email 未付与でもログイン自体は成立させる）
  let verifiedEmail: string | null = null;

  if (idToken) {
    try {
      const verifyForm = new URLSearchParams({
        id_token: idToken,
        client_id: params.channelId,
        nonce: params.expectedNonce,
      });

      const verifyRes = await fetchFn(LINE_VERIFY_ID_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: verifyForm.toString(),
        signal: AbortSignal.timeout(LINE_HTTP_TIMEOUT_MS),
      });

      if (!verifyRes.ok) {
        const errText = await verifyRes.text().catch(() => '');
        return {
          ok: false,
          errorCode: 'id_token_invalid',
          detail: `${verifyRes.status}: ${errText.slice(0, 200)}`,
        };
      }

      const verifyJson = (await verifyRes.json()) as {
        sub?: unknown;
        name?: unknown;
        picture?: unknown;
        email?: unknown;
      };

      const sub =
        typeof verifyJson.sub === 'string' ? verifyJson.sub.trim() : '';
      if (!sub || sub !== lineUserId) {
        return {
          ok: false,
          errorCode: 'id_token_sub_mismatch',
        };
      }

      if (!displayName && typeof verifyJson.name === 'string') {
        displayName = verifyJson.name.trim();
      }
      if (!pictureUrl && typeof verifyJson.picture === 'string') {
        pictureUrl = verifyJson.picture.trim() || null;
      }

      if (
        typeof verifyJson.email === 'string' &&
        isDeliverableNotificationEmail(verifyJson.email)
      ) {
        verifiedEmail = verifyJson.email.trim().toLowerCase();
      }
    } catch (err) {
      return {
        ok: false,
        errorCode: 'id_token_verify_network_error',
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return {
    ok: true,
    identity: {
      lineUserId,
      displayName: displayName || 'LINEユーザー',
      pictureUrl,
      email: verifiedEmail,
    },
  };
}

export interface KcnLineUserRow {
  id: string;
  role: UserRole;
  name: string;
  email: string | null;
  line_user_id: string | null;
}

async function findAuthUserByEmail(
  supabase: ReturnType<typeof createAdminClient>,
  email: string
): Promise<{
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown>;
} | null> {
  const target = email.toLowerCase();
  const perPage = 1000;
  const maxPages = 20;

  for (let page = 1; page <= maxPages; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error || !data?.users || data.users.length === 0) {
      break;
    }
    const matched = data.users.find(
      (u) => u.email?.toLowerCase() === target
    );
    if (matched) {
      return matched;
    }
    if (data.users.length < perPage) {
      break;
    }
  }
  return null;
}

/**
 * LINE ユーザー情報から kcn_users を解決・紐付け・新規作成する
 * 優先順位：
 *   0. 既存ログイン中ユーザーの明示的アカウント連携（intent='link'）
 *   1. kcn_users.line_user_id 一致
 *   2. メールアドレス一致（kcn_users.email / auth.users.email）→ line_user_id 紐付け保存
 *   3. 新規ユーザー作成（メール未取得でも lineUserId 主キーで auth.users + kcn_users を作成）
 */
export async function resolveOrCreateLineKcnUser(params: {
  supabase: ReturnType<typeof createAdminClient>;
  identity: VerifiedLineIdentity;
  redirectTo?: string;
  intent?: 'login' | 'link';
  authenticatedUserId?: string | null;
}): Promise<
  | {
      ok: true;
      user: KcnLineUserRow;
      matchType: 'linked_session' | 'line_user_id' | 'email_linked' | 'created';
    }
  | { ok: false; errorCode: string; detail?: string }
> {
  const { supabase, identity } = params;
  const { lineUserId, displayName, pictureUrl, email: lineEmail } = identity;
  const safeRedirect = sanitizeRedirectPath(params.redirectTo, '');

  // 1. まず line_user_id で既存連携ユーザーを照合
  const { data: matchedByLine, error: lineLookupErr } = await supabase
    .from('kcn_users')
    .select('id, role, name, email, line_user_id')
    .eq('line_user_id', lineUserId)
    .maybeSingle();

  if (lineLookupErr) {
    return {
      ok: false,
      errorCode: 'db_line_lookup_failed',
      detail: lineLookupErr.message,
    };
  }

  // 0. ログイン済みアカウントへの明示的 LINE 連携モード（コーチダッシュボード等から実行）
  if (params.intent === 'link' && params.authenticatedUserId) {
    if (matchedByLine && matchedByLine.id !== params.authenticatedUserId) {
      return {
        ok: false,
        errorCode: 'line_already_linked',
      };
    }
    if (matchedByLine && matchedByLine.id === params.authenticatedUserId) {
      return {
        ok: true,
        user: matchedByLine as KcnLineUserRow,
        matchType: 'linked_session',
      };
    }

    const { data: selfRow, error: selfErr } = await supabase
      .from('kcn_users')
      .select('id, role, name, email, line_user_id')
      .eq('id', params.authenticatedUserId)
      .maybeSingle();

    if (selfErr) {
      return {
        ok: false,
        errorCode: 'db_self_lookup_failed',
        detail: selfErr.message,
      };
    }

    if (selfRow) {
      if (selfRow.line_user_id && selfRow.line_user_id !== lineUserId) {
        return {
          ok: false,
          errorCode: 'account_already_has_other_line',
        };
      }

      const { data: updatedSelf, error: updateSelfErr } = await supabase
        .from('kcn_users')
        .update({ line_user_id: lineUserId })
        .eq('id', selfRow.id)
        .select('id, role, name, email, line_user_id')
        .single();

      if (updateSelfErr || !updatedSelf) {
        return {
          ok: false,
          errorCode: 'db_link_update_failed',
          detail: updateSelfErr?.message,
        };
      }

      return {
        ok: true,
        user: updatedSelf as KcnLineUserRow,
        matchType: 'linked_session',
      };
    }
  }

  if (matchedByLine) {
    return {
      ok: true,
      user: matchedByLine as KcnLineUserRow,
      matchType: 'line_user_id',
    };
  }

  // 新規作成時のデフォルトロール：LINEログインの主対象は「コーチ」（決済導線からの明示遷移時のみ parent）
  const defaultNewRole: UserRole = safeRedirect.startsWith('/checkout')
    ? 'parent'
    : 'coach';

  // 2. メールアドレスが取得できた場合は既存ユーザーと照合して line_user_id を紐付ける
  if (lineEmail) {
    const { data: matchedByEmail, error: emailLookupErr } = await supabase
      .from('kcn_users')
      .select('id, role, name, email, line_user_id')
      .ilike('email', lineEmail)
      .maybeSingle();

    if (emailLookupErr) {
      return {
        ok: false,
        errorCode: 'db_email_lookup_failed',
        detail: emailLookupErr.message,
      };
    }

    if (matchedByEmail) {
      if (
        matchedByEmail.line_user_id &&
        matchedByEmail.line_user_id !== lineUserId
      ) {
        return {
          ok: false,
          errorCode: 'line_email_conflict',
        };
      }

      const { data: linkedRow, error: linkErr } = await supabase
        .from('kcn_users')
        .update({ line_user_id: lineUserId })
        .eq('id', matchedByEmail.id)
        .select('id, role, name, email, line_user_id')
        .single();

      if (linkErr || !linkedRow) {
        return {
          ok: false,
          errorCode: 'db_email_link_failed',
          detail: linkErr?.message,
        };
      }

      return {
        ok: true,
        user: linkedRow as KcnLineUserRow,
        matchType: 'email_linked',
      };
    }

    // auth.users 側にのみ同一メールが存在するケースの補完連携
    const matchedAuth = await findAuthUserByEmail(supabase, lineEmail);
    if (matchedAuth) {
      const inferredRole: UserRole =
        lineEmail === 'info@swim-partners.com' ? 'admin' : defaultNewRole;

      const { data: insertedFromAuth, error: insertAuthErr } = await supabase
        .from('kcn_users')
        .insert({
          id: matchedAuth.id,
          role: inferredRole,
          name: displayName,
          email: lineEmail,
          line_user_id: lineUserId,
        })
        .select('id, role, name, email, line_user_id')
        .single();

      if (insertAuthErr || !insertedFromAuth) {
        return {
          ok: false,
          errorCode: 'db_insert_existing_auth_failed',
          detail: insertAuthErr?.message,
        };
      }

      return {
        ok: true,
        user: insertedFromAuth as KcnLineUserRow,
        matchType: 'email_linked',
      };
    }
  }

  // 3. 一致なし → 新規作成（メール未取得時も synthetic auth email で userId ログインを成立させる）
  const syntheticAuthEmail = buildSyntheticLineAuthEmail(lineUserId);
  const authEmail = lineEmail || syntheticAuthEmail;
  const kcnEmail: string | null = lineEmail || null;

  let authUserId: string | null = null;
  const { data: createdAuth, error: createAuthErr } =
    await supabase.auth.admin.createUser({
      email: authEmail,
      email_confirm: true,
      user_metadata: {
        name: displayName,
        role: defaultNewRole,
        line_user_id: lineUserId,
        ...(pictureUrl ? { avatar_url: pictureUrl } : {}),
      },
    });

  if (createdAuth?.user?.id) {
    authUserId = createdAuth.user.id;
  } else {
    // 途中失敗後の再試行等で auth.users のみ作成済みだった場合の冪等リカバリ
    const existingAuth = await findAuthUserByEmail(supabase, authEmail);
    if (
      existingAuth &&
      (authEmail === syntheticAuthEmail ||
        existingAuth.user_metadata?.line_user_id === lineUserId)
    ) {
      authUserId = existingAuth.id;
    } else {
      return {
        ok: false,
        errorCode: 'auth_create_user_failed',
        detail: createAuthErr?.message,
      };
    }
  }

  const insertAttempt = await supabase
    .from('kcn_users')
    .insert({
      id: authUserId,
      role: defaultNewRole,
      name: displayName,
      email: kcnEmail,
      line_user_id: lineUserId,
    })
    .select('id, role, name, email, line_user_id')
    .single();

  if (!insertAttempt.error && insertAttempt.data) {
    return {
      ok: true,
      user: insertAttempt.data as KcnLineUserRow,
      matchType: 'created',
    };
  }

  // 同時実行競合（23505）時は再取得して冪等に返す
  if (insertAttempt.error?.code === '23505') {
    const { data: racedRow } = await supabase
      .from('kcn_users')
      .select('id, role, name, email, line_user_id')
      .eq('line_user_id', lineUserId)
      .maybeSingle();

    if (racedRow) {
      return {
        ok: true,
        user: racedRow as KcnLineUserRow,
        matchType: 'line_user_id',
      };
    }
  }

  return {
    ok: false,
    errorCode: 'db_create_user_failed',
    detail: insertAttempt.error?.message,
  };
}

export interface CookieMutation {
  name: string;
  value: string;
  options?: CookieOptions;
}

/**
 * 解決された kcn_users に対して Supabase Auth の正規セッションを発行し、
 * @supabase/ssr 互換の Cookie 群を生成する
 */
export async function issueSupabaseSsrSessionCookies(params: {
  req: NextRequest;
  adminSupabase: ReturnType<typeof createAdminClient>;
  userId: string;
  lineUserId: string;
  preferredEmail?: string | null;
}): Promise<
  | { ok: true; cookiesToSet: CookieMutation[] }
  | { ok: false; errorCode: string; detail?: string }
> {
  const { req, adminSupabase, userId, lineUserId, preferredEmail } = params;

  let authEmail = preferredEmail?.trim() || '';

  const { data: authUserData, error: getUserErr } =
    await adminSupabase.auth.admin.getUserById(userId);

  if (getUserErr || !authUserData?.user) {
    return {
      ok: false,
      errorCode: 'auth_user_not_found',
      detail: getUserErr?.message,
    };
  }

  if (authUserData.user.email?.trim()) {
    authEmail = authUserData.user.email.trim();
  } else {
    const fallbackSynthetic = buildSyntheticLineAuthEmail(lineUserId);
    const { data: updatedAuth, error: updateAuthErr } =
      await adminSupabase.auth.admin.updateUserById(userId, {
        email: fallbackSynthetic,
        email_confirm: true,
      });

    if (updateAuthErr || !updatedAuth?.user?.email) {
      return {
        ok: false,
        errorCode: 'auth_user_email_init_failed',
        detail: updateAuthErr?.message,
      };
    }
    authEmail = updatedAuth.user.email;
  }

  const { data: linkData, error: linkErr } =
    await adminSupabase.auth.admin.generateLink({
      type: 'magiclink',
      email: authEmail,
    });

  const hashedToken = linkData?.properties?.hashed_token;
  if (linkErr || !hashedToken) {
    return {
      ok: false,
      errorCode: 'auth_generate_link_failed',
      detail: linkErr?.message,
    };
  }

  const collectedCookies: CookieMutation[] = [];

  const ssrSupabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return req.cookies.getAll();
        },
        setAll(cookiesFromSupabase) {
          for (const c of cookiesFromSupabase) {
            collectedCookies.push({
              name: c.name,
              value: c.value,
              options: c.options,
            });
          }
        },
      },
    }
  );

  const { data: otpData, error: otpErr } = await ssrSupabase.auth.verifyOtp({
    token_hash: hashedToken,
    type: 'magiclink',
  });

  if (otpErr || !otpData.session) {
    return {
      ok: false,
      errorCode: 'auth_verify_otp_failed',
      detail: otpErr?.message,
    };
  }

  // ミドルウェア（src/lib/supabase/middleware.ts）のセッション維持仕様に合わせて sb-remember-me を付与
  collectedCookies.push({
    name: 'sb-remember-me',
    value: 'true',
    options: {
      maxAge: 60 * 60 * 24 * 30,
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
    },
  });

  return {
    ok: true,
    cookiesToSet: collectedCookies,
  };
}

/**
 * ログイン成功後の遷移先パスをロール・指定パスに応じて決定する
 */
export function resolvePostLineLoginTargetPath(params: {
  redirectTo?: string | null;
  user: KcnLineUserRow;
  intent?: 'login' | 'link';
}): string {
  const safeRedirect = sanitizeRedirectPath(params.redirectTo, '');
  if (params.intent === 'link') {
    const base = safeRedirect && safeRedirect !== '/' ? safeRedirect : '/coach/dashboard';
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}line_linked=1`;
  }

  if (safeRedirect && safeRedirect !== '/') {
    return safeRedirect;
  }

  const isAdminEmail =
    params.user.email?.toLowerCase() === 'info@swim-partners.com';
  const role: UserRole = isAdminEmail ? 'admin' : params.user.role || 'coach';

  if (role === 'admin') return '/admin/kcn';
  if (role === 'parent') return '/chat';
  return '/coach/dashboard';
}

export function attachCookiesAndClearLineState(
  response: NextResponse,
  cookiesToSet: CookieMutation[] = []
): NextResponse {
  for (const cookie of cookiesToSet) {
    response.cookies.set(cookie.name, cookie.value, cookie.options);
  }
  response.cookies.set(LINE_OAUTH_STATE_COOKIE, '', {
    maxAge: 0,
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });
  return response;
}
