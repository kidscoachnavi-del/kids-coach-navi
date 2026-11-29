import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  hashOpaqueToken,
  isValidOpaqueTokenFormat,
  safeCompareHexHash,
} from '@/lib/kcn-photo-token';

/**
 * PC側ポーリング用：スマホ写真提出ステータス確認 API
 * POST /api/kcn/coach/photo-token/status
 * - token + sessionSecret の両方が一致したPCセッションのみステータス・プレビューを取得可能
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
    const body = await req.json();
    const token = body?.token;
    const sessionSecret = body?.sessionSecret;

    if (!isValidOpaqueTokenFormat(token) || !isValidOpaqueTokenFormat(sessionSecret)) {
      return NextResponse.json(
        { error: '無効な連携セッションです。' },
        { status: 400 }
      );
    }

    const tokenHash = hashOpaqueToken(token);
    const sessionSecretHash = hashOpaqueToken(sessionSecret);

    const supabase = createAdminClient();
    const { data: row, error } = await supabase
      .from('kcn_coach_photo_tokens')
      .select(
        'id, purpose, coach_id, session_secret_hash, avatar_url, compliance_selfie_path, selfie_captured_at, expires_at, submitted_at, consumed_at'
      )
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (error || !row || !safeCompareHexHash(row.session_secret_hash, sessionSecretHash)) {
      return NextResponse.json(
        { error: '連携セッションが見つかりません。' },
        { status: 404 }
      );
    }

    const nowMs = Date.now();
    const expiresMs = new Date(row.expires_at).getTime();

    if (row.purpose === 'application_followup') {
      if (row.submitted_at) {
        return NextResponse.json(
          {
            ok: true,
            status: 'submitted' as const,
            purpose: row.purpose,
            expiresAt: row.expires_at,
            submittedAt: row.submitted_at,
            selfieCapturedAt: row.selfie_captured_at || row.submitted_at,
            reviewStatus: 'pending_review',
          },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }
      if (row.consumed_at || expiresMs <= nowMs) {
        return NextResponse.json(
          {
            ok: true,
            status: 'expired' as const,
            purpose: row.purpose,
            expiresAt: row.expires_at,
          },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }
      return NextResponse.json(
        {
          ok: true,
          status: 'pending' as const,
          purpose: row.purpose,
          expiresAt: row.expires_at,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // qr_handoff（フォーム送信前のPC→スマホ連携）
    if (row.consumed_at) {
      return NextResponse.json(
        {
          ok: true,
          status: 'consumed' as const,
          purpose: row.purpose,
          expiresAt: row.expires_at,
          submittedAt: row.submitted_at,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (row.submitted_at) {
      return NextResponse.json(
        {
          ok: true,
          status: 'submitted' as const,
          purpose: row.purpose,
          expiresAt: row.expires_at,
          submittedAt: row.submitted_at,
          selfieCapturedAt: row.selfie_captured_at || row.submitted_at,
          avatarPreview: row.avatar_url || null,
          selfiePreview: row.compliance_selfie_path || null,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (expiresMs <= nowMs) {
      return NextResponse.json(
        {
          ok: true,
          status: 'expired' as const,
          purpose: row.purpose,
          expiresAt: row.expires_at,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        status: 'pending' as const,
        purpose: row.purpose,
        expiresAt: row.expires_at,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[KCN Photo Token Status] エラー:', err);
    return NextResponse.json(
      { error: '連携ステータスの確認中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
