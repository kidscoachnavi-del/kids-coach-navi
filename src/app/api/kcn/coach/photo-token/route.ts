import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  isMissingPhotoTokenTableError,
  issueCoachPhotoToken,
} from '@/lib/kcn-photo-token';

// 軽量IPレート制限（10分あたり最大15回）
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 15;
const ipRateLimitMap = new Map<string, number[]>();

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const timestamps = (ipRateLimitMap.get(ip) || []).filter((ts) => ts > cutoff);
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipRateLimitMap.set(ip, timestamps);
    return false;
  }
  timestamps.push(now);
  ipRateLimitMap.set(ip, timestamps);

  // メモリ肥大化防止のため古いエントリを適宜掃除
  if (ipRateLimitMap.size > 500) {
    for (const [key, list] of ipRateLimitMap.entries()) {
      const valid = list.filter((ts) => ts > cutoff);
      if (valid.length === 0) {
        ipRateLimitMap.delete(key);
      } else {
        ipRateLimitMap.set(key, valid);
      }
    }
  }
  return true;
}

/**
 * PCフォーム画面向け スマホQR連携ワンタイムトークン発行 API
 * POST /api/kcn/coach/photo-token
 */
export async function POST(req: NextRequest) {
  if (!checkRateLimit(getClientIp(req))) {
    return NextResponse.json(
      {
        error:
          '短時間に多数のQRコード発行が行われました。しばらく時間をおいて再度お試しください。',
      },
      { status: 429, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return NextResponse.json(
      { error: 'Supabase 環境変数が未設定です。' },
      { status: 503 }
    );
  }

  try {
    const supabase = createAdminClient();
    const { data, error } = await issueCoachPhotoToken(supabase, {
      purpose: 'qr_handoff',
    });

    if (error || !data) {
      if (isMissingPhotoTokenTableError(error)) {
        return NextResponse.json(
          {
            error:
              'スマホ連携用テーブル（kcn_coach_photo_tokens）が未適用です。マイグレーションSQL適用後にご利用ください。',
          },
          { status: 503 }
        );
      }
      console.error('[KCN Photo Token] 発行エラー:', error);
      return NextResponse.json(
        { error: 'QR連携トークンの発行に失敗しました。' },
        { status: 500 }
      );
    }

    const origin =
      process.env.NEXT_PUBLIC_APP_URL ||
      req.nextUrl.origin ||
      'https://kids-coach-navi.com';
    const photoUrl = `${origin}/coach/onboarding/photo/${data.token}`;

    return NextResponse.json(
      {
        ok: true,
        token: data.token,
        sessionSecret: data.sessionSecret,
        expiresAt: data.expiresAt,
        photoUrl,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[KCN Photo Token] 予期せぬエラー:', err);
    return NextResponse.json(
      { error: 'QR連携トークンの発行中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
