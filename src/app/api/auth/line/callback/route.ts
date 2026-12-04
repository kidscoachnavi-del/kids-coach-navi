import { createServerClient } from '@supabase/ssr';
import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  checkInMemoryRateLimit,
  extractClientIp,
  resolveAppOrigin,
} from '@/lib/kcn-auth-guards';
import {
  attachCookiesAndClearLineState,
  buildLineAuthorizeUrl,
  createFreshLineOAuthState,
  decodeSignedLineOAuthState,
  encodeSignedLineOAuthState,
  exchangeAndVerifyLineCode,
  getLineLoginConfig,
  issueSupabaseSsrSessionCookies,
  LINE_OAUTH_STATE_COOKIE,
  LINE_OAUTH_STATE_TTL_SEC,
  resolveLineCallbackUrl,
  resolveOrCreateLineKcnUser,
  resolvePostLineLoginTargetPath,
} from '@/lib/kcn-line-auth';

function buildLoginErrorRedirect(
  appOrigin: string,
  errorCode: string,
  redirectTo?: string | null
): NextResponse {
  const loginUrl = new URL('/login', appOrigin);
  loginUrl.searchParams.set('error', errorCode);
  if (redirectTo && redirectTo !== '/') {
    loginUrl.searchParams.set('redirectTo', redirectTo);
  }
  const res = NextResponse.redirect(loginUrl.toString());
  res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  return attachCookiesAndClearLineState(res);
}

/**
 * LINE ログイン認可コード コールバックエンドポイント
 * GET https://kids-coach-navi.com/api/auth/line/callback
 */
export async function GET(req: NextRequest) {
  const appOrigin = resolveAppOrigin(req.nextUrl.origin, {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  });

  const config = getLineLoginConfig();
  if (
    !config ||
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return buildLoginErrorRedirect(appOrigin, 'line_unavailable');
  }

  const clientIp = extractClientIp(req.headers);
  const rateLimit = checkInMemoryRateLimit({
    key: `line_auth_callback:${clientIp}`,
    limit: 30,
    windowMs: 5 * 60 * 1000,
  });
  if (!rateLimit.allowed) {
    return buildLoginErrorRedirect(appOrigin, 'rate_limited');
  }

  const rawStateCookie = req.cookies.get(LINE_OAUTH_STATE_COOKIE)?.value;
  const statePayload = decodeSignedLineOAuthState(
    rawStateCookie,
    config.channelSecret
  );

  const returnedState = req.nextUrl.searchParams.get('state') || '';
  if (!statePayload || !returnedState || statePayload.state !== returnedState) {
    return buildLoginErrorRedirect(appOrigin, 'line_state_mismatch');
  }

  const oauthError = (req.nextUrl.searchParams.get('error') || '').trim();
  if (oauthError) {
    // チャネル側で email スコープ未申請の場合（invalid_scope）は 1 回だけ profile openid のみで自動再試行し、
    // メール未取得でも userId 主キーでログイン成立できるようにする
    if (
      oauthError.toLowerCase() === 'invalid_scope' &&
      !statePayload.retriedWithoutEmail
    ) {
      const retryState = createFreshLineOAuthState({
        redirectTo: statePayload.redirectTo,
        intent: statePayload.intent,
        linkUserId: statePayload.linkUserId,
        retriedWithoutEmail: true,
      });
      const callbackUrl = resolveLineCallbackUrl(req.nextUrl.origin);
      const retryAuthorizeUrl = buildLineAuthorizeUrl({
        channelId: config.channelId,
        callbackUrl,
        statePayload: retryState,
        includeEmailScope: false,
      });
      const retryCookie = encodeSignedLineOAuthState(
        retryState,
        config.channelSecret
      );
      const retryRes = NextResponse.redirect(retryAuthorizeUrl);
      retryRes.headers.set(
        'Cache-Control',
        'no-store, no-cache, must-revalidate'
      );
      retryRes.cookies.set(LINE_OAUTH_STATE_COOKIE, retryCookie, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: LINE_OAUTH_STATE_TTL_SEC,
      });
      return retryRes;
    }

    const mappedError =
      oauthError.toLowerCase() === 'access_denied'
        ? 'line_cancelled'
        : 'line_oauth_error';
    return buildLoginErrorRedirect(
      appOrigin,
      mappedError,
      statePayload.redirectTo
    );
  }

  const code = (req.nextUrl.searchParams.get('code') || '').trim();
  if (!code) {
    return buildLoginErrorRedirect(
      appOrigin,
      'line_missing_code',
      statePayload.redirectTo
    );
  }

  const callbackUrl = resolveLineCallbackUrl(req.nextUrl.origin);
  const verifyResult = await exchangeAndVerifyLineCode({
    code,
    callbackUrl,
    channelId: config.channelId,
    channelSecret: config.channelSecret,
    codeVerifier: statePayload.codeVerifier,
    expectedNonce: statePayload.nonce,
  });

  if (!verifyResult.ok) {
    console.error('[KCN LINE Auth] コード交換・プロフィール検証エラー:', {
      errorCode: verifyResult.errorCode,
      detail: verifyResult.detail,
    });
    return buildLoginErrorRedirect(
      appOrigin,
      'line_verify_failed',
      statePayload.redirectTo
    );
  }

  // intent === 'link' の場合は現在のセッションユーザーも一致していることを再検証する
  let verifiedSessionUserId: string | null = null;
  if (statePayload.intent === 'link' && statePayload.linkUserId) {
    try {
      const ssrClient = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        {
          cookies: {
            getAll() {
              return req.cookies.getAll();
            },
            setAll() {
              // 読み取り専用
            },
          },
        }
      );
      const {
        data: { user },
      } = await ssrClient.auth.getUser();
      if (user?.id === statePayload.linkUserId) {
        verifiedSessionUserId = user.id;
      }
    } catch {
      verifiedSessionUserId = null;
    }
  }

  const adminSupabase = createAdminClient();
  const userResult = await resolveOrCreateLineKcnUser({
    supabase: adminSupabase,
    identity: verifyResult.identity,
    redirectTo: statePayload.redirectTo,
    intent: verifiedSessionUserId ? 'link' : 'login',
    authenticatedUserId: verifiedSessionUserId,
  });

  if (!userResult.ok) {
    console.error('[KCN LINE Auth] kcn_users 照合・作成エラー:', {
      errorCode: userResult.errorCode,
      detail: userResult.detail,
    });

    if (
      verifiedSessionUserId &&
      (userResult.errorCode === 'line_already_linked' ||
        userResult.errorCode === 'account_already_has_other_line')
    ) {
      const dashUrl = new URL('/coach/dashboard', appOrigin);
      dashUrl.searchParams.set('line_error', userResult.errorCode);
      return attachCookiesAndClearLineState(
        NextResponse.redirect(dashUrl.toString())
      );
    }

    const mappedErr =
      userResult.errorCode === 'line_email_conflict' ||
      userResult.errorCode === 'line_already_linked'
        ? 'line_email_conflict'
        : 'line_account_error';

    return buildLoginErrorRedirect(
      appOrigin,
      mappedErr,
      statePayload.redirectTo
    );
  }

  const sessionResult = await issueSupabaseSsrSessionCookies({
    req,
    adminSupabase,
    userId: userResult.user.id,
    lineUserId: verifyResult.identity.lineUserId,
    preferredEmail: userResult.user.email,
  });

  if (!sessionResult.ok) {
    console.error('[KCN LINE Auth] Supabase セッション確立エラー:', {
      errorCode: sessionResult.errorCode,
      detail: sessionResult.detail,
    });
    return buildLoginErrorRedirect(
      appOrigin,
      'line_session_failed',
      statePayload.redirectTo
    );
  }

  const targetPath = resolvePostLineLoginTargetPath({
    redirectTo: statePayload.redirectTo,
    user: userResult.user,
    intent: verifiedSessionUserId ? 'link' : 'login',
  });

  const redirectRes = NextResponse.redirect(`${appOrigin}${targetPath}`);
  redirectRes.headers.set(
    'Cache-Control',
    'no-store, no-cache, must-revalidate'
  );
  return attachCookiesAndClearLineState(redirectRes, sessionResult.cookiesToSet);
}
