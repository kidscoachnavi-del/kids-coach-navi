import { NextRequest, NextResponse } from 'next/server';
import { stripe, hasStripeSecretKey } from '@/lib/stripe';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertKcnAdmin } from '@/lib/kcn-admin-auth';
import {
  createSupabaseConnectDbAdapter,
  retryFailedBookingTransfer,
} from '@/lib/kcn-stripe-connect';

/**
 * 管理画面用: 送金失敗予約の Stripe Transfer 再実行 API
 * POST /api/admin/kcn/bookings/[bookingId]/retry-transfer
 */
export async function POST(
  _req: NextRequest,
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
    if (!bookingId) {
      return NextResponse.json(
        { error: 'bookingId が必要です。' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const db = createSupabaseConnectDbAdapter(admin);
    const result = await retryFailedBookingTransfer({
      bookingId,
      db,
      stripeClient: stripe,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.httpStatus }
      );
    }

    return NextResponse.json({
      ok: true,
      transferOutcome: result.transferOutcome,
      stripeTransferId: result.stripeTransferId,
      transferCreatedAt: result.transferCreatedAt,
    });
  } catch (err) {
    console.error('admin retry-transfer POST error:', err);
    return NextResponse.json(
      { error: '送金の再実行中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
