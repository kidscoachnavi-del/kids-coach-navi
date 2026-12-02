import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { validateChatMessage } from '@/types/kids-coach-db';
import { evaluateIntegratedRoomChatState } from '@/lib/kcn-chat-safety';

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

    const { roomId, bookingId, message } =
      (await req.json()) as {
        roomId: string;
        bookingId?: string;
        message: string;
      };

    if (!roomId || !message?.trim()) {
      return NextResponse.json(
        { error: '必須パラメータが不足しています。' },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const roomInitial = await supabase
      .from('kcn_chat_rooms')
      .select('id, parent_id, coach_id, deleted_by_role, deleted_at, is_suspended, suspended_reason')
      .eq('id', roomId)
      .maybeSingle();

    let room: {
      id: string;
      parent_id: string;
      coach_id: string;
      deleted_by_role?: string | null;
      deleted_at: string | null;
      is_suspended?: boolean | null;
      suspended_reason?: string | null;
    } | null = roomInitial.data as {
      id: string;
      parent_id: string;
      coach_id: string;
      deleted_by_role?: string | null;
      deleted_at: string | null;
      is_suspended?: boolean | null;
      suspended_reason?: string | null;
    } | null;

    if (roomInitial.error) {
      const roomFallback = await supabase
        .from('kcn_chat_rooms')
        .select('id, parent_id, coach_id, deleted_by_role, deleted_at')
        .eq('id', roomId)
        .maybeSingle();
      room = roomFallback.data;
    }

    if (!room) {
      return NextResponse.json(
        { error: 'チャットルームが見つかりません。' },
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
      .select('id, status, slot_id')
      .eq('parent_id', room.parent_id)
      .eq('coach_id', room.coach_id);

    if (pairBookingsErr) {
      console.error('kcn chat message pairBookings error:', pairBookingsErr);
      return NextResponse.json(
        { error: '予約状態の確認に失敗しました。' },
        { status: 500 }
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
      })),
      deletedByRole,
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
    const validation = validateChatMessage(message.trim());
    const storedText = validation.hasViolation
      ? validation.maskedMessage
      : message.trim();

    const { data: created, error: insertError } = await supabase
      .from('kcn_chat_messages')
      .insert({
        room_id: room.id,
        booking_id: bookingId || null,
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

    return NextResponse.json({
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
