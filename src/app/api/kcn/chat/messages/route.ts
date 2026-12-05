import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { validateChatMessage } from '@/types/kids-coach-db';
import { evaluateIntegratedRoomChatState } from '@/lib/kcn-chat-safety';
import { resolveAndFetchChatData } from '@/lib/kcn-chat';
import { isUuid, resolveAppOrigin } from '@/lib/kcn-auth-guards';
import { notifyChatMessageRecipient } from '@/lib/kcn-chat-notifications';

const MAX_CHAT_MESSAGE_LENGTH = 2000;

interface ChatRoomLookupRow {
  id: string;
  parent_id: string;
  coach_id: string;
  deleted_by_role?: string | null;
  deleted_at: string | null;
  is_suspended?: boolean | null;
  suspended_reason?: string | null;
}

async function fetchRoomWithSafetyFallback(
  supabase: ReturnType<typeof createAdminClient>,
  query: { roomId?: string; parentId?: string; coachId?: string }
): Promise<ChatRoomLookupRow | null> {
  const run = async (withSafetyCols: boolean) => {
    const cols = withSafetyCols
      ? 'id, parent_id, coach_id, deleted_by_role, deleted_at, is_suspended, suspended_reason'
      : 'id, parent_id, coach_id, deleted_by_role, deleted_at';
    let q = supabase.from('kcn_chat_rooms').select(cols);
    if (query.roomId) {
      q = q.eq('id', query.roomId);
    } else if (query.parentId && query.coachId) {
      q = q.eq('parent_id', query.parentId).eq('coach_id', query.coachId);
    } else {
      return { data: null, error: null };
    }
    return q.maybeSingle();
  };

  const initial = await run(true);
  if (!initial.error) {
    return (initial.data as unknown as ChatRoomLookupRow | null) || null;
  }
  const fallback = await run(false);
  return (fallback.data as unknown as ChatRoomLookupRow | null) || null;
}

/**
 * チャット最新データ取得API（ポーリング・手動更新用）
 * GET /api/kcn/chat/messages
 */
export async function GET() {
  const result = await resolveAndFetchChatData();
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  return NextResponse.json(result.data, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

/**
 * チャット既読更新API（当事者のみ・相手から届いた未読メッセージを既読へ永続化）
 * PATCH /api/kcn/chat/messages
 */
export async function PATCH(req: NextRequest) {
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
    } | null;
    const roomId = typeof body?.roomId === 'string' ? body.roomId.trim() : '';

    if (!isUuid(roomId)) {
      return NextResponse.json(
        { error: '有効な roomId を指定してください。' },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const room = await fetchRoomWithSafetyFallback(supabase, { roomId });

    if (!room) {
      return NextResponse.json(
        { error: 'チャットルームが見つかりません。' },
        { status: 404 }
      );
    }

    if (user.id !== room.parent_id && user.id !== room.coach_id) {
      return NextResponse.json(
        { error: 'このチャットの既読を更新する権限がありません。' },
        { status: 403 }
      );
    }

    const viewerRole: 'parent' | 'coach' =
      user.id === room.coach_id ? 'coach' : 'parent';

    const { error: updateErr } = await supabase
      .from('kcn_chat_messages')
      .update({ is_read: true })
      .eq('room_id', room.id)
      .neq('sender_role', viewerRole)
      .eq('is_read', false);

    if (updateErr) {
      console.error('kcn chat messages mark-read error:', updateErr);
      return NextResponse.json(
        { error: '既読状態の更新に失敗しました。' },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, roomId: room.id });
  } catch (err) {
    console.error('kcn chat messages PATCH error:', err);
    return NextResponse.json(
      { error: '既読更新の処理中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

/**
 * チャットメッセージ送信API（認証必須＋中抜き防止フィルター＋24時間ロック・停止ロックをサーバー側で強制）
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
      message?: unknown;
    } | null;

    const rawRoomId = typeof body?.roomId === 'string' ? body.roomId.trim() : '';
    const rawBookingId =
      typeof body?.bookingId === 'string' ? body.bookingId.trim() : '';
    const trimmedMessage =
      typeof body?.message === 'string' ? body.message.trim() : '';

    if ((!rawRoomId && !rawBookingId) || !trimmedMessage) {
      return NextResponse.json(
        { error: '必須パラメータが不足しています。' },
        { status: 400 }
      );
    }

    if (trimmedMessage.length > MAX_CHAT_MESSAGE_LENGTH) {
      return NextResponse.json(
        {
          error: `メッセージは${MAX_CHAT_MESSAGE_LENGTH}文字以内で入力してください。`,
        },
        { status: 400 }
      );
    }

    if (rawRoomId && !isUuid(rawRoomId)) {
      return NextResponse.json(
        { error: 'チャットルームIDの形式が不正です。' },
        { status: 400 }
      );
    }

    if (rawBookingId && !isUuid(rawBookingId)) {
      return NextResponse.json(
        { error: '予約IDの形式が不正です。' },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    let room: ChatRoomLookupRow | null = rawRoomId
      ? await fetchRoomWithSafetyFallback(supabase, { roomId: rawRoomId })
      : null;

    // Webhook遅延等でチャットルームが未作成の場合でも、当事者の予約が確認できれば自動作成する
    if (!room && rawBookingId) {
      const { data: targetBooking } = await supabase
        .from('kcn_bookings')
        .select('id, parent_id, coach_id, status')
        .eq('id', rawBookingId)
        .maybeSingle();

      if (targetBooking) {
        if (
          user.id !== targetBooking.parent_id &&
          user.id !== targetBooking.coach_id
        ) {
          return NextResponse.json(
            { error: '送信権限がありません。' },
            { status: 403 }
          );
        }

        if (
          targetBooking.status === 'pending' ||
          targetBooking.status === 'confirmed' ||
          targetBooking.status === 'completion_reported' ||
          targetBooking.status === 'completed'
        ) {
          await supabase.from('kcn_chat_rooms').upsert(
            {
              parent_id: targetBooking.parent_id,
              coach_id: targetBooking.coach_id,
            },
            { onConflict: 'parent_id,coach_id', ignoreDuplicates: true }
          );
          room = await fetchRoomWithSafetyFallback(supabase, {
            parentId: targetBooking.parent_id,
            coachId: targetBooking.coach_id,
          });
        }
      }
    }

    if (!room) {
      return NextResponse.json(
        {
          error:
            'チャットルームの準備中です。数秒後に画面を更新して再度お試しください。',
        },
        { status: 404 }
      );
    }
    if (user.id !== room.parent_id && user.id !== room.coach_id) {
      return NextResponse.json(
        { error: '送信権限がありません。' },
        { status: 403 }
      );
    }

    // 当該ペア（保護者×コーチ）の予約状況と枠終了時刻を取得し、統合ルーム24時間ロック・一時停止・削除状態を判定する
    const { data: pairBookings, error: pairBookingsErr } = await supabase
      .from('kcn_bookings')
      .select('id, status, slot_id, created_at')
      .eq('parent_id', room.parent_id)
      .eq('coach_id', room.coach_id);

    if (pairBookingsErr) {
      console.error('kcn chat message pairBookings error:', pairBookingsErr);
      return NextResponse.json(
        { error: '予約状態の確認に失敗しました。' },
        { status: 500 }
      );
    }

    // 指定された bookingId が当該ルームの予約ペアに属するか検証
    if (
      rawBookingId &&
      !(pairBookings || []).some((b) => b.id === rawBookingId)
    ) {
      return NextResponse.json(
        { error: '指定された予約IDはこのチャットルームに属していません。' },
        { status: 400 }
      );
    }

    const slotIds = Array.from(
      new Set((pairBookings || []).map((b) => b.slot_id).filter(Boolean))
    );
    const slotEndById = new Map<string, string>();
    if (slotIds.length > 0) {
      const { data: slotsData } = await supabase
        .from('kcn_service_slots')
        .select('id, end_time')
        .in('id', slotIds);
      for (const slot of slotsData || []) {
        if (slot.id && slot.end_time) {
          slotEndById.set(slot.id, slot.end_time);
        }
      }
    }

    const deletedByRole =
      room.deleted_at &&
      (room.deleted_by_role === 'parent' || room.deleted_by_role === 'coach')
        ? room.deleted_by_role
        : null;

    const chatState = evaluateIntegratedRoomChatState({
      bookings: (pairBookings || []).map((b) => ({
        status: b.status,
        slotEndTime: b.slot_id ? slotEndById.get(b.slot_id) ?? null : null,
        createdAt: b.created_at ?? null,
      })),
      deletedByRole,
      deletedAt: room.deleted_at,
      isSuspended: Boolean(room.is_suspended),
      suspendedReason: room.suspended_reason || null,
    });

    if (!chatState.isWritable) {
      return NextResponse.json(
        {
          error:
            chatState.lockMessage ||
            'このチャットは現在メッセージを送信できません。',
          lockReason: chatState.reason,
        },
        { status: 403 }
      );
    }

    const resolvedSenderRole: 'parent' | 'coach' =
      user.id === room.coach_id ? 'coach' : 'parent';

    // サーバー側で連絡先交換・直接取引ワードを検査して自動マスク
    const validation = validateChatMessage(trimmedMessage);
    const storedText = validation.hasViolation
      ? validation.maskedMessage
      : trimmedMessage;

    const { data: created, error: insertError } = await supabase
      .from('kcn_chat_messages')
      .insert({
        room_id: room.id,
        booking_id: rawBookingId || null,
        sender_id: user.id,
        sender_role: resolvedSenderRole,
        message: storedText,
      })
      .select('*')
      .single();

    if (insertError || !created) {
      return NextResponse.json(
        { error: 'メッセージの送信に失敗しました。' },
        { status: 500 }
      );
    }

    // 相手方（コーチ⇔保護者）へ新着通知（メール＋LINE push）をベストエフォートで送信
    try {
      const sortedActiveBookings = [...(pairBookings || [])]
        .filter((b) => b.status !== 'cancelled')
        .sort((a, b) =>
          String(b.created_at || '').localeCompare(String(a.created_at || ''))
        );
      const preferredBookingId =
        rawBookingId ||
        sortedActiveBookings[0]?.id ||
        pairBookings?.[0]?.id ||
        room.id;

      const appOrigin = resolveAppOrigin(req.nextUrl.origin, {
        NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
        NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
      });

      await notifyChatMessageRecipient({
        supabase,
        roomId: room.id,
        parentId: room.parent_id,
        coachId: room.coach_id,
        senderRole: resolvedSenderRole,
        createdMessageId: String(created.id),
        preferredBookingId,
        appOrigin,
      });
    } catch (notifyErr) {
      console.error(
        '[KCN Chat] 新着メッセージ通知の送信に失敗しました（ベストエフォート継続）:',
        notifyErr
      );
    }

    return NextResponse.json({
      roomId: room.id,
      message: created,
      hasViolation: validation.hasViolation,
      warningReason: validation.reason,
    });
  } catch (err) {
    console.error('kcn chat message post error:', err);
    return NextResponse.json(
      { error: 'メッセージ送信中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
