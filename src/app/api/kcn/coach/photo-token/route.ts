import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  isMissingPhotoTokenTableError,
  issueCoachPhotoToken,
} from '@/lib/kcn-photo-token';

/**
 * PCフォーム画面向け スマホQR連携ワンタイムトークン発行 API
 * POST /api/kcn/coach/photo-token
 */
export async function POST(req: NextRequest) {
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
