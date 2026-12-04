import { createServerClient } from '@supabase/ssr';
import { NextRequest, NextResponse } from 'next/server';
import {
  checkInMemoryRateLimit,
  extractClientIp,
  resolveAppOrigin,
  sanitizeRedirectPath,
} from '@/lib/kcn-auth-guards';
import {
  buildLineAuthorizeUrl,
  createFreshLineOAuthState,
  encodeSignedLineOAuthState,
  getLineLoginConfig,
  LINE_OAUTH_STATE_COOKIE,
  LINE_OAUTH_STATE_TTL_SEC,
  resolveLineCallbackUrl,
} from '@/lib/kcn-line-auth';

/**
 * LINE ログイン認可開始エンドポイント
 * GET /api/auth/line?redirectTo=/coach/dashboard[&intent=link]
 */
export async function GET(req: NextRequest) {
  const appOrigin = resolveAppOrigin(req.nextUrl.origin, {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  });

  const config = getLineLoginConfig();
  if (!config) {
    return NextResponse.redirect(`${appOrigin}/login?error=line_unavailable`);
  }

  const clientIp = extractClientIp(req.headers);
  const rateLimit = checkInMemoryRateLimit({
    key: `line_auth_start:${clientIp}`,
    limit: 20,
    windowMs: 5 * 60 * 1000,
  });
  if (!rateLimit.allowed) {
    return NextResponse.redirect(`${appOrigin}/login?error=rate_limited`);
  }

  const rawRedirect =
    req.nextUrl.searchParams.get('redirectTo') ||
    req.nextUrl.searchParams.get('next') ||
    '';
  const safeRedirectTo = sanitizeRedirectPath(rawRedirect, '');
  const rawIntent = req.nextUrl.searchParams.get('intent');
  const intent: 'login' | 'link' = rawIntent === 'link' ? 'link' : 'login';

  let linkUserId: string | null = null;
  if (
    intent === 'link' &&
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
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
      linkUserId = user?.id ?? null;
    } catch {
      linkUserId = null;
    }
  }

  const effectiveIntent: 'login' | 'link' = linkUserId ? 'link' : 'login';

  const statePayload = createFreshLineOAuthState({
    redirectTo: safeRedirectTo,
    intent: effectiveIntent,
    linkUserId,
  });

  const callbackUrl = resolveLineCallbackUrl(req.nextUrl.origin);
  const authorizeUrl = buildLineAuthorizeUrl({
    channelId: config.channelId,
    callbackUrl,
    statePayload,
    includeEmailScope: true,
  });

  const signedState = encodeSignedLineOAuthState(
    statePayload,
    config.channelSecret
  );

  const response = NextResponse.redirect(authorizeUrl);
  response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  response.cookies.set(LINE_OAUTH_STATE_COOKIE, signedState, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: LINE_OAUTH_STATE_TTL_SEC,
  });

  return response;
}
