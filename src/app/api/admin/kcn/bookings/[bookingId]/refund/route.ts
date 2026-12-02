import { NextRequest, NextResponse } from 'next/server';
import { stripe, hasStripeSecretKey } from '@/lib/stripe';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertKcnAdmin } from '@/lib/kcn-admin-auth';
import {
  createSupabaseConnectDbAdapter,
  refundBookingWithReversalGuard,
} from '@/lib/kcn-stripe-connect';

/**
 * 管理画面用: 予約の返金・Transfer Reversal 連携 API
 * - POST: 返金実行（送金前: Refund、送金後: 先に Transfer Reversal -> 成功時のみ Refund、失敗時は返金停止＋要手動対応記録）
 * - PATCH: 要手動対応（reversal_manual_required）の手動対応完了消込
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ bookingId: string }> }
) {
  const auth = await assertKcnAdmin();
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.status === 401 ? 'Unauthorized' : 'Forbidden' },
      { status: auth.status }
    );
  }

  if (
    !hasStripeSecretKey() ||
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return NextResponse.json(
      { error: '本番環境変数（Stripe / Supabase）が未設定です。' },
      { status: 503 }
    );
  }

  try {
    const { bookingId } = await context.params;
    const body = (await req.json().catch(() => ({}))) as { reason?: string };

    if (!bookingId) {
      return NextResponse.json(
        { error: 'bookingId が必要です。' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const db = createSupabaseConnectDbAdapter(admin);
    const result = await refundBookingWithReversalGuard({
      bookingId,
      reason: typeof body.reason === 'string' ? body.reason.trim() : undefined,
      db,
      stripeClient: stripe,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error,
          detail: result.detail,
          reversalManualRequired: Boolean(result.reversalManualRequired),
        },
        { status: result.httpStatus }
      );
    }

    return NextResponse.json({
      ok: true,
      mode: result.mode,
      refundId: result.refundId,
      reversalId: result.reversalId,
    });
  } catch (err) {
    console.error('admin booking refund POST error:', err);
    return NextResponse.json(
      { error: '返金処理中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ bookingId: string }> }
) {
  const auth = await assertKcnAdmin();
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.status === 401 ? 'Unauthorized' : 'Forbidden' },
      { status: auth.status }
    );
  }

  try {
    const { bookingId } = await context.params;
    const body = (await req.json().catch(() => ({}))) as { action?: string };

    if (!bookingId || body.action !== 'resolve_manual_reversal') {
      return NextResponse.json(
        { error: '不正な操作です。' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const db = createSupabaseConnectDbAdapter(admin);
    await db.updateBookingTransferFields(bookingId, {
      reversal_manual_required: false,
      reversal_error: null,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('admin booking refund PATCH error:', err);
    return NextResponse.json(
      { error: '状態の更新に失敗しました。' },
      { status: 500 }
    );
  }
}
