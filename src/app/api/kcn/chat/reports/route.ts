import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { sendKcnMail, KCN_CONTACT_EMAIL } from '@/lib/kcn-email';
import { resolveAppOrigin } from '@/lib/kcn-auth-guards';
import {
  getSafetyReportCategoryLabel,
  isValidSafetyReportCategory,
} from '@/lib/kcn-chat-safety';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * チャット安全通報API（POST /api/kcn/chat/reports）
 * - ログイン済みかつ対象チャットルームの当事者（parent_id または coach_id）のみ通報可能（DoS防止）
 * - 通報受付時は対象チャットルーム（kcn_chat_rooms）のみ一時停止（is_suspended = true）とし、
 *   コーチの公開プロフィール（kcn_coach_profiles）は自動停止せず管理者が精査して判断する。
 */
export async function POST(req: NextRequest) {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return NextResponse.json(
      { error: '本番環境変数（Supabase）が未設定です。' },
      { status: 503 }
    );
  }

  try {
    const authClient = await createClient();
    const {
      data: { user },
      error: authError,
    } = await authClient.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: 'ログインが必要です。' },
        { status: 401 }
      );
    }

    const body = (await req.json().catch(() => null)) as {
      roomId?: unknown;
      bookingId?: unknown;
      category?: unknown;
      details?: unknown;
    } | null;

    const roomId = typeof body?.roomId === 'string' ? body.roomId.trim() : '';
    const bookingId =
      typeof body?.bookingId === 'string' && UUID_REGEX.test(body.bookingId.trim())
        ? body.bookingId.trim()
        : null;
    const category = body?.category;
    const details = typeof body?.details === 'string' ? body.details.trim() : '';

    if (!UUID_REGEX.test(roomId)) {
      return NextResponse.json(
        { error: '対象のチャットルームIDが不正です。' },
        { status: 400 }
      );
    }

    if (!isValidSafetyReportCategory(category)) {
      return NextResponse.json(
        { error: '通報カテゴリを正しく選択してください。' },
        { status: 400 }
      );
    }

    if (details.length < 5 || details.length > 2000) {
      return NextResponse.json(
        { error: '通報内容は5文字以上2000文字以内で入力してください。' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data: room, error: roomErr } = await admin
      .from('kcn_chat_rooms')
      .select('id, parent_id, coach_id')
      .eq('id', roomId)
      .maybeSingle();

    if (roomErr) {
      console.error('kcn chat report room lookup error:', roomErr);
      return NextResponse.json(
        { error: 'チャットルームの確認に失敗しました。' },
        { status: 500 }
      );
    }

    if (!room) {
      return NextResponse.json(
        { error: 'チャットルームが見つかりません。' },
        { status: 404 }
      );
    }

    // 当事者限定（部外者による嫌がらせ・DoS通報を禁止）
    if (user.id !== room.parent_id && user.id !== room.coach_id) {
      return NextResponse.json(
        { error: 'このチャットの当事者のみ通報できます。' },
        { status: 403 }
      );
    }

    const reporterRole: 'parent' | 'coach' =
      user.id === room.coach_id ? 'coach' : 'parent';
    const reportedUserId =
      reporterRole === 'coach' ? room.parent_id : room.coach_id;
    const categoryLabel = getSafetyReportCategoryLabel(category);
    const nowIso = new Date().toISOString();

    const { data: createdReport, error: insertErr } = await admin
      .from('kcn_safety_reports')
      .insert({
        room_id: room.id,
        booking_id: bookingId,
        reporter_id: user.id,
        reporter_role: reporterRole,
        reported_user_id: reportedUserId,
        category,
        details,
        status: 'open',
      })
      .select('id, created_at')
      .single();

    if (insertErr || !createdReport) {
      console.error('kcn_safety_reports insert error:', insertErr);
      return NextResponse.json(
        {
          error:
            '現在、通報システムのDB反映待ちのため記録できませんでした。お急ぎの場合は /contact より運営事務局へご連絡ください。',
        },
        { status: 503 }
      );
    }

    // 対象チャットルームのみ即時一時停止（kcn_coach_profiles は変更しない）
    const { error: suspendErr } = await admin
      .from('kcn_chat_rooms')
      .update({
        is_suspended: true,
        suspended_at: nowIso,
        suspended_reason: categoryLabel,
        suspended_report_id: createdReport.id,
      })
      .eq('id', room.id);

    if (suspendErr) {
      console.warn(
        'kcn_chat_rooms suspend update warning:',
        suspendErr.message
      );
    }

    // 運営事務局へ緊急メール通知（ベストエフォート）
    const appUrl = resolveAppOrigin(
      process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin,
      {
        NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
        NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
      }
    );
    try {
      await sendKcnMail({
        to: KCN_CONTACT_EMAIL,
        subject: `【緊急・安全通報】チャット一時停止（通報ID: ${createdReport.id.slice(0, 8)}）`,
        text: [
          `キッズコーチナビのチャット画面から安全通報が送信され、対象チャットルームを一時停止しました。`,
          ``,
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `通報ID：${createdReport.id}`,
          `ルームID：${room.id}`,
          `予約ID：${bookingId || '指定なし'}`,
          `通報者ロール：${reporterRole === 'parent' ? '保護者' : 'コーチ'} (${user.id})`,
          `対象ユーザーID：${reportedUserId}`,
          `カテゴリ：${categoryLabel}`,
          `受付日時：${nowIso}`,
          `━━━━━━━━━━━━━━━━━━━━━━`,
          ``,
          `■ 通報詳細`,
          details,
          ``,
          `▼ 管理画面（安全通報・停止管理）`,
          `${appUrl}/admin/kcn`,
        ].join('\n'),
      });
    } catch (mailErr) {
      console.warn('kcn chat report mail warning:', mailErr);
    }

    return NextResponse.json(
      {
        ok: true,
        reportId: createdReport.id,
        roomSuspended: !suspendErr,
        suspendedReason: categoryLabel,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('kcn chat report POST error:', err);
    return NextResponse.json(
      { error: '通報の送信中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
