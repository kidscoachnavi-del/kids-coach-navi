import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  hashOpaqueToken,
  isValidOpaqueTokenFormat,
  validatePhotoDataUrl,
} from '@/lib/kcn-photo-token';
import { KCN_CONTACT_EMAIL, sendKcnMail } from '@/lib/kcn-email';
import { resolveCoachApplicationNumber } from '@/lib/kcn-application-number';

interface RouteContext {
  params: Promise<{ token: string }>;
}

/**
 * スマホ側写真提出ページ向け：ワンタイムトークン検証 API
 * GET /api/kcn/coach/photo-token/[token]
 * - 個人情報は一切返さない（必要最小限の状態・申請番号のみ返却）
 */
export async function GET(_req: NextRequest, context: RouteContext) {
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
    const { token } = await context.params;
    if (!isValidOpaqueTokenFormat(token)) {
      return NextResponse.json(
        { error: '無効なリンクです。PC画面からQRコードを再発行するか、最新のメールリンクをご確認ください。' },
        { status: 404 }
      );
    }

    const tokenHash = hashOpaqueToken(token);
    const supabase = createAdminClient();
    const { data: row, error } = await supabase
      .from('kcn_coach_photo_tokens')
      .select(
        'id, purpose, coach_id, application_number, expires_at, submitted_at, consumed_at'
      )
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (error || !row) {
      return NextResponse.json(
        { error: 'リンクが見つからないか、無効です。' },
        { status: 404 }
      );
    }

    if (row.submitted_at) {
      return NextResponse.json(
        {
          ok: true,
          status: 'submitted' as const,
          purpose: row.purpose,
          applicationNumber:
            row.purpose === 'application_followup' ? row.application_number : null,
          alreadyHasAvatar: false,
          expiresAt: row.expires_at,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (row.consumed_at || new Date(row.expires_at).getTime() <= Date.now()) {
      return NextResponse.json(
        {
          ok: true,
          status: 'expired' as const,
          purpose: row.purpose,
          applicationNumber:
            row.purpose === 'application_followup' ? row.application_number : null,
          alreadyHasAvatar: false,
          expiresAt: row.expires_at,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    let alreadyHasAvatar = false;
    if (row.purpose === 'application_followup' && row.coach_id) {
      const { data: coach } = await supabase
        .from('kcn_coach_profiles')
        .select('avatar_url')
        .eq('id', row.coach_id)
        .maybeSingle();
      alreadyHasAvatar = Boolean(
        typeof coach?.avatar_url === 'string' && coach.avatar_url.trim()
      );
    }

    return NextResponse.json(
      {
        ok: true,
        status: 'pending' as const,
        purpose: row.purpose,
        applicationNumber:
          row.purpose === 'application_followup' ? row.application_number : null,
        alreadyHasAvatar,
        expiresAt: row.expires_at,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[KCN Photo Token GET] エラー:', err);
    return NextResponse.json(
      { error: 'トークンの確認中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

/**
 * スマホ側写真提出ページ向け：顔写真＋リアルタイム顔撮影ワンタイム提出 API
 * POST /api/kcn/coach/photo-token/[token]
 */
export async function POST(req: NextRequest, context: RouteContext) {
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
    const { token } = await context.params;
    if (!isValidOpaqueTokenFormat(token)) {
      return NextResponse.json(
        { error: '無効なリンクです。' },
        { status: 404 }
      );
    }

    const body = await req.json();
    const rawAvatarUrl = typeof body?.avatarUrl === 'string' ? body.avatarUrl.trim() : '';
    const liveSelfieValidation = validatePhotoDataUrl(
      body?.liveSelfieUrl,
      'リアルタイム顔撮影画像'
    );
    if (!liveSelfieValidation.ok) {
      return NextResponse.json(
        { error: liveSelfieValidation.error },
        { status: 400 }
      );
    }

    const parsedSelfieDate =
      typeof body?.selfieTimestamp === 'string' && body.selfieTimestamp
        ? new Date(body.selfieTimestamp)
        : new Date();
    const selfieCapturedAtIso = Number.isNaN(parsedSelfieDate.getTime())
      ? new Date().toISOString()
      : parsedSelfieDate.toISOString();

    const tokenHash = hashOpaqueToken(token);
    const supabase = createAdminClient();
    const { data: row, error: fetchErr } = await supabase
      .from('kcn_coach_photo_tokens')
      .select(
        'id, purpose, coach_id, application_number, expires_at, submitted_at, consumed_at'
      )
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (fetchErr || !row) {
      return NextResponse.json(
        { error: 'リンクが見つからないか、無効です。' },
        { status: 404 }
      );
    }

    if (row.submitted_at) {
      return NextResponse.json(
        { error: 'このリンクからは既に写真が提出済みです。' },
        { status: 409 }
      );
    }

    if (row.consumed_at || new Date(row.expires_at).getTime() <= Date.now()) {
      return NextResponse.json(
        { error: 'このリンクの有効期限が切れています。PC画面または運営から再発行してください。' },
        { status: 410 }
      );
    }

    const nowIso = new Date().toISOString();

    // パターン1: フォーム送信前のPC→スマホQR連携（qr_handoff）
    if (row.purpose === 'qr_handoff') {
      const avatarValidation = validatePhotoDataUrl(rawAvatarUrl, '公開プロフィール用 顔写真');
      if (!avatarValidation.ok) {
        return NextResponse.json(
          { error: avatarValidation.error },
          { status: 400 }
        );
      }

      const { data: updatedToken, error: updateErr } = await supabase
        .from('kcn_coach_photo_tokens')
        .update({
          avatar_url: avatarValidation.value,
          compliance_selfie_path: liveSelfieValidation.value,
          selfie_captured_at: selfieCapturedAtIso,
          submitted_at: nowIso,
        })
        .eq('id', row.id)
        .is('submitted_at', null)
        .is('consumed_at', null)
        .gt('expires_at', nowIso)
        .select('id')
        .maybeSingle();

      if (updateErr || !updatedToken) {
        return NextResponse.json(
          { error: 'トークンの有効期限切れ、または既に提出済みです。' },
          { status: 409 }
        );
      }

      return NextResponse.json(
        {
          ok: true,
          purpose: 'qr_handoff',
          submittedAt: nowIso,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // パターン2: 分割提出後の写真追加提出（application_followup）
    if (!row.coach_id) {
      return NextResponse.json(
        { error: '対象の申請データが見つかりません。' },
        { status: 404 }
      );
    }

    const { data: existingCoach, error: coachErr } = await supabase
      .from('kcn_coach_profiles')
      .select('id, display_name, title, avatar_url, review_status, application_number')
      .eq('id', row.coach_id)
      .maybeSingle();

    if (coachErr || !existingCoach) {
      return NextResponse.json(
        { error: '対象のコーチ申請レコードが見つかりません。' },
        { status: 404 }
      );
    }

    let finalAvatarUrl = '';
    if (rawAvatarUrl) {
      const avatarValidation = validatePhotoDataUrl(rawAvatarUrl, '公開プロフィール用 顔写真');
      if (!avatarValidation.ok) {
        return NextResponse.json(
          { error: avatarValidation.error },
          { status: 400 }
        );
      }
      finalAvatarUrl = avatarValidation.value;
    } else if (
      typeof existingCoach.avatar_url === 'string' &&
      existingCoach.avatar_url.trim()
    ) {
      finalAvatarUrl = existingCoach.avatar_url.trim();
    } else {
      return NextResponse.json(
        { error: '公開プロフィール用 顔写真を選択してください。' },
        { status: 400 }
      );
    }

    // ワンタイムトークンを原子的に使用済みにマーク（二重送信防止）
    const { data: claimedToken, error: claimErr } = await supabase
      .from('kcn_coach_photo_tokens')
      .update({
        selfie_captured_at: selfieCapturedAtIso,
        submitted_at: nowIso,
        consumed_at: nowIso,
      })
      .eq('id', row.id)
      .is('submitted_at', null)
      .is('consumed_at', null)
      .gt('expires_at', nowIso)
      .select('id')
      .maybeSingle();

    if (claimErr || !claimedToken) {
      return NextResponse.json(
        { error: 'このリンクは既に提出済み、または有効期限切れです。' },
        { status: 409 }
      );
    }

    // 承認済みコーチは降格させず、写真待ち／審査待ち／却下からの再提出は pending_review へ遷移
    const nextReviewStatus =
      existingCoach.review_status === 'approved' ? 'approved' : 'pending_review';

    const { error: profileUpdateErr } = await supabase
      .from('kcn_coach_profiles')
      .update({
        avatar_url: finalAvatarUrl,
        compliance_selfie_path: liveSelfieValidation.value,
        selfie_captured_at: selfieCapturedAtIso,
        review_status: nextReviewStatus,
      })
      .eq('id', row.coach_id);

    if (profileUpdateErr) {
      console.error('[KCN Photo Token POST] プロフィール更新エラー:', profileUpdateErr);
      // 更新失敗時はトークンの消費を戻す
      await supabase
        .from('kcn_coach_photo_tokens')
        .update({ submitted_at: null, consumed_at: null })
        .eq('id', row.id);
      return NextResponse.json(
        { error: '写真データの保存に失敗しました。時間をおいて再度お試しください。' },
        { status: 500 }
      );
    }

    // 運営へ「写真提出完了・目視審査準備完了」通知
    const applicationNumber =
      row.application_number || resolveCoachApplicationNumber(existingCoach);
    const origin =
      process.env.NEXT_PUBLIC_APP_URL ||
      req.nextUrl.origin ||
      'https://kids-coach-navi.com';

    await sendKcnMail({
      to: KCN_CONTACT_EMAIL,
      subject: `【キッズコーチナビ】写真提出完了（目視審査待ちへ移行）: ${existingCoach.display_name} [${applicationNumber}]`,
      text: [
        `写真提出待ちだったコーチ申請の顔写真・リアルタイム撮影が揃い、目視審査待ちへ移行しました。`,
        ``,
        `申請番号: ${applicationNumber}`,
        `コーチID: ${existingCoach.id}`,
        `お名前: ${existingCoach.display_name}`,
        `肩書き: ${existingCoach.title || '未設定'}`,
        ``,
        `審査ページ: ${origin}/admin/kcn`,
      ].join('\n'),
    });

    const gchatWebhookUrl = process.env.GOOGLE_CHAT_WEBHOOK_URL;
    if (gchatWebhookUrl) {
      await fetch(gchatWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: [
            `📸 *【キッズコーチナビ】コーチ写真提出完了（目視審査待ち）*`,
            `• 申請番号: ${applicationNumber}`,
            `• お名前: ${existingCoach.display_name}`,
            `• 審査ページ: ${origin}/admin/kcn`,
          ].join('\n'),
        }),
      }).catch((err) => console.error('photo token followup gchat error:', err));
    }

    return NextResponse.json(
      {
        ok: true,
        purpose: 'application_followup',
        applicationNumber,
        reviewStatus: nextReviewStatus,
        submittedAt: nowIso,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[KCN Photo Token POST] エラー:', err);
    return NextResponse.json(
      { error: '写真提出の処理中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
