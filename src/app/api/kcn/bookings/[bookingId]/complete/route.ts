import { NextRequest, NextResponse } from 'next/server';
import { stripe, hasStripeSecretKey } from '@/lib/stripe';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  completeBookingWithTransfer,
  createSupabaseConnectDbAdapter,
  retryFailedBookingTransfer,
} from '@/lib/kcn-stripe-connect';

/**
 * レッスン完了報告・自動送金（Stripe Transfer）API
 * - POST: コーチによる完了報告登録（終了時刻経過後のみ受付 -> status='completed' 確定 ＋ 即時 Transfer 作成）
 *   - 二重送信時は冪等に既存結果を返却し、二重 Transfer を防止
 *   - stripe_account_id が無いコーチは自動送金をスキップし、手動振込対象（payout_method='manual_bank'）として記録
 *   - Transfer 失敗時は完了報告自体は保持し、transfer_error を記録して管理画面から再実行可能にする
 * - PATCH: 旧 completion_reported 行が残っている場合の後方互換確定ハンドラ
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ bookingId: string }> }
) {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json(
      { error: '本番環境変数（Supabase）が未設定です。' },
      { status: 503 }
    );
  }

  try {
    const { bookingId } = await context.params;
    const body = (await req.json().catch(() => ({}))) as { coachId?: string };

    if (!bookingId) {
      return NextResponse.json(
        { error: 'bookingId が必須です。' },
        { status: 400 }
      );
    }

    const supabaseAuth = await createClient();
    const {
      data: { user },
      error: authErr,
    } = await supabaseAuth.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json(
        { error: 'ログインが必要です。' },
        { status: 401 }
      );
    }

    const admin = createAdminClient();
    const { data: kcnUser } = await admin
      .from('kcn_users')
      .select('role')
      .eq('id', user.id)
      .maybeSingle();

    const isAdmin =
      user.email?.toLowerCase() === 'info@swim-partners.com' ||
      kcnUser?.role === 'admin';

    const actorCoachId =
      isAdmin && typeof body.coachId === 'string' && body.coachId.trim()
        ? body.coachId.trim()
        : user.id;

    const db = createSupabaseConnectDbAdapter(admin);
    const result = await completeBookingWithTransfer({
      bookingId,
      actorCoachId,
      isAdmin,
      db,
      stripeClient: hasStripeSecretKey() ? stripe : null,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.httpStatus }
      );
    }

    return NextResponse.json({
      success: true,
      alreadyCompleted: result.alreadyCompleted,
      status: result.status,
      transferOutcome: result.transferOutcome,
      stripeTransferId: result.stripeTransferId,
      transferCreatedAt: result.transferCreatedAt,
      payoutMethod: result.payoutMethod,
      transferError: result.transferError,
    });
  } catch (err) {
    console.error('kcn booking complete report error:', err);
    return NextResponse.json(
      { error: '完了報告の処理中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ bookingId: string }> }
) {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json(
      { error: '本番環境変数（Supabase）が未設定です。' },
      { status: 503 }
    );
  }

  try {
    const { bookingId } = await context.params;

    const supabaseAuth = await createClient();
    const {
      data: { user },
      error: authErr,
    } = await supabaseAuth.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json(
        { error: 'ログインが必要です。' },
        { status: 401 }
      );
    }

    const admin = createAdminClient();
    const [{ data: booking }, { data: kcnUser }] = await Promise.all([
      admin
        .from('kcn_bookings')
        .select('id, parent_id, status, stripe_transfer_id')
        .eq('id', bookingId)
        .maybeSingle(),
      admin.from('kcn_users').select('role').eq('id', user.id).maybeSingle(),
    ]);

    if (!booking) {
      return NextResponse.json(
        { error: '対象の予約が見つかりません。' },
        { status: 404 }
      );
    }

    const isAdmin =
      user.email?.toLowerCase() === 'info@swim-partners.com' ||
      kcnUser?.role === 'admin';

    // リクエストボディ由来の parentId は信用せず、認証済みユーザーIDとの一致のみで厳格に認可する
    if (!isAdmin && booking.parent_id !== user.id) {
      return NextResponse.json(
        { error: '保護者本人または管理者のみ確認できます。' },
        { status: 403 }
      );
    }

    if (booking.status === 'completed') {
      return NextResponse.json({
        success: true,
        status: 'completed',
        stripeTransferId: booking.stripe_transfer_id || null,
      });
    }

    if (booking.status !== 'completion_reported') {
      return NextResponse.json(
        { error: '完了報告済みの予約のみ確定できます。' },
        { status: 400 }
      );
    }

    // 原子的CAS遷移（completion_reported -> completed）で同時リクエストによる重複処理を防止
    const { data: updatedRows, error: updateError } = await admin
      .from('kcn_bookings')
      .update({
        status: 'completed',
        completed_at: new Date().toISOString(),
      })
      .eq('id', bookingId)
      .eq('status', 'completion_reported')
      .select('id');

    if (updateError) {
      return NextResponse.json(
        { error: '報酬確定の更新に失敗しました。' },
        { status: 500 }
      );
    }

    if (!updatedRows || updatedRows.length === 0) {
      const { data: latestBooking } = await admin
        .from('kcn_bookings')
        .select('status, stripe_transfer_id')
        .eq('id', bookingId)
        .maybeSingle();
      if (latestBooking?.status === 'completed') {
        return NextResponse.json({
          success: true,
          status: 'completed',
          stripeTransferId: latestBooking.stripe_transfer_id || null,
        });
      }
      return NextResponse.json(
        { error: '予約状態が変更されたため確定できませんでした。' },
        { status: 409 }
      );
    }

    let stripeTransferId: string | null = booking.stripe_transfer_id || null;
    if (!stripeTransferId && hasStripeSecretKey()) {
      const db = createSupabaseConnectDbAdapter(admin);
      const retryRes = await retryFailedBookingTransfer({
        bookingId,
        db,
        stripeClient: stripe,
      });
      if (retryRes.ok) {
        stripeTransferId = retryRes.stripeTransferId;
      }
    }

    return NextResponse.json({
      success: true,
      status: 'completed',
      stripeTransferId,
    });
  } catch (err) {
    console.error('kcn booking confirm error:', err);
    return NextResponse.json(
      { error: '報酬確定の処理中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
