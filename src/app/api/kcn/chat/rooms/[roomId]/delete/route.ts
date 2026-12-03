import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { evaluateIntegratedRoomChatState } from '@/lib/kcn-chat-safety';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * チャットルーム削除API（POST /api/kcn/chat/rooms/[roomId]/delete）
 * - 当事者のみ実行可能
 * - 通報対応中（open/investigating）・一時停止中（is_suspended）・進行中予約がある場合は 409 で拒否
 */
export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ roomId: string }> }
) {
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

    const { roomId: rawRoomId } = await context.params;
    const roomId = typeof rawRoomId === 'string' ? rawRoomId.trim() : '';
    if (!UUID_REGEX.test(roomId)) {
      return NextResponse.json(
        { error: 'チャットルームIDが不正です。' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const roomInitial = await admin
      .from('kcn_chat_rooms')
      .select('id, parent_id, coach_id, deleted_by_role, deleted_at, is_suspended')
      .eq('id', roomId)
      .maybeSingle();

    let room: {
      id: string;
      parent_id: string;
      coach_id: string;
      deleted_by_role?: string | null;
      deleted_at: string | null;
      is_suspended?: boolean | null;
    } | null = roomInitial.data as {
      id: string;
      parent_id: string;
      coach_id: string;
      deleted_by_role?: string | null;
      deleted_at: string | null;
      is_suspended?: boolean | null;
    } | null;

    if (roomInitial.error) {
      const roomFallback = await admin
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
        { error: 'このチャットを削除する権限がありません。' },
        { status: 403 }
      );
    }

    const [bookingsRes, openReportsRes] = await Promise.all([
      admin
        .from('kcn_bookings')
        .select('id, status, created_at')
        .eq('parent_id', room.parent_id)
        .eq('coach_id', room.coach_id),
      admin
        .from('kcn_safety_reports')
        .select('id')
        .eq('room_id', room.id)
        .in('status', ['open', 'investigating'])
        .limit(1),
    ]);

    if (bookingsRes.error) {
      console.error('kcn chat room delete bookings error:', bookingsRes.error);
      return NextResponse.json(
        { error: '予約状態の確認に失敗しました。' },
        { status: 500 }
      );
    }

    const hasOpenSafetyReport =
      !openReportsRes.error && (openReportsRes.data || []).length > 0;
    const deletedByRole =
      room.deleted_at &&
      (room.deleted_by_role === 'parent' || room.deleted_by_role === 'coach')
        ? room.deleted_by_role
        : null;

    const chatState = evaluateIntegratedRoomChatState({
      bookings: (bookingsRes.data || []).map((b) => ({
        status: b.status,
        createdAt: b.created_at ?? null,
      })),
      deletedByRole,
      deletedAt: room.deleted_at,
      isSuspended: Boolean(room.is_suspended),
      hasOpenSafetyReport,
    });

    if (!chatState.canDelete) {
      return NextResponse.json(
        {
          error:
            chatState.deleteBlockReason ||
            (deletedByRole
              ? 'このチャットはすでに削除済みです。'
              : 'このチャットは現在削除できません。'),
        },
        { status: 409 }
      );
    }

    const actorRole: 'parent' | 'coach' =
      user.id === room.coach_id ? 'coach' : 'parent';
    const deletedAt = new Date().toISOString();

    const { error: updateErr } = await admin
      .from('kcn_chat_rooms')
      .update({
        deleted_by_role: actorRole,
        deleted_at: deletedAt,
      })
      .eq('id', room.id);

    if (updateErr) {
      console.error('kcn chat room delete update error:', updateErr);
      return NextResponse.json(
        { error: 'チャットの削除に失敗しました。' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      roomId: room.id,
      deletedByRole: actorRole,
      deletedAt,
    });
  } catch (err) {
    console.error('kcn chat room delete POST error:', err);
    return NextResponse.json(
      { error: 'チャット削除中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
