import { NextRequest, NextResponse } from 'next/server';
import { stripe, hasStripeSecretKey } from '@/lib/stripe';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  canCoachPublishOrConfirmBooking,
  createSupabaseConnectDbAdapter,
  handleChargeRefundedWebhook,
  syncCoachConnectStatusFromAccount,
} from '@/lib/kcn-stripe-connect';
import Stripe from 'stripe';

/**
 * キッズコーチナビ用 Stripe Webhook 受信エンドポイント
 * - checkout.session.completed: 予約確定（connect_status = 'active' を確認）・空き枠確保・統合チャットルーム作成
 * - account.updated: charges_enabled / payouts_enabled / details_submitted から connect_status を導出して同期
 * - charge.refunded: Stripe ダッシュボード等からの返金時に Transfer Reversal 試行、失敗時は要手動対応フラグ記録
 */
export async function POST(req: NextRequest) {
  const webhookSecrets = [
    process.env.STRIPE_WEBHOOK_SECRET,
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET,
  ].filter((s): s is string => Boolean(s && s.trim().length > 0));

  if (webhookSecrets.length === 0 || !hasStripeSecretKey()) {
    return NextResponse.json(
      { error: 'Stripe Webhook 環境変数が未設定です。' },
      { status: 503 }
    );
  }

  const signature = req.headers.get('stripe-signature');
  if (!signature) {
    return NextResponse.json({ error: 'Missing signature' }, { status: 400 });
  }

  const rawBody = await req.text();
  let event: Stripe.Event | null = null;
  let lastVerifyErr: unknown = null;
  for (const secret of webhookSecrets) {
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, secret);
      break;
    } catch (err) {
      lastVerifyErr = err;
    }
  }
  if (!event) {
    console.error('kcn webhook signature verification failed:', lastVerifyErr);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  const supabase = createAdminClient();
  const db = createSupabaseConnectDbAdapter(supabase);

  try {
    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const bookingId = session.metadata?.kcn_booking_id;
      const slotId = session.metadata?.kcn_slot_id;
      const parentId = session.metadata?.kcn_parent_id;
      const coachId = session.metadata?.kcn_coach_id;
      const paymentIntentId =
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : session.payment_intent?.id || null;

      // 決定事項1: 予約の確定は connect_status = 'active'（かつ review_status = 'approved'）を条件とする
      let canConfirm = true;
      if (coachId) {
        const coach = await db.getCoachById(coachId);
        canConfirm = canCoachPublishOrConfirmBooking(coach);
      } else if (bookingId) {
        const existingBooking = await db.getBookingById(bookingId);
        if (existingBooking) {
          const coach = await db.getCoachById(existingBooking.coach_id);
          canConfirm = canCoachPublishOrConfirmBooking(coach);
        }
      }

      if (!canConfirm) {
        console.warn(
          '[KCN Webhook] Coach is not active on Stripe Connect; keeping booking unconfirmed:',
          { bookingId, coachId, paymentIntentId }
        );
        if (bookingId && paymentIntentId) {
          await supabase
            .from('kcn_bookings')
            .update({
              stripe_payment_intent_id: paymentIntentId,
            })
            .eq('id', bookingId)
            .eq('status', 'pending');
        }
        return NextResponse.json({
          received: true,
          confirmed: false,
          reason: 'coach_connect_not_active',
        });
      }

      if (bookingId) {
        await supabase
          .from('kcn_bookings')
          .update({
            status: 'confirmed',
            stripe_payment_intent_id: paymentIntentId,
          })
          .eq('id', bookingId)
          .eq('status', 'pending');
      }

      if (slotId) {
        await supabase
          .from('kcn_service_slots')
          .update({ is_booked: true })
          .eq('id', slotId);
      }

      if (parentId && coachId) {
        await supabase.from('kcn_chat_rooms').upsert(
          { parent_id: parentId, coach_id: coachId },
          { onConflict: 'parent_id,coach_id', ignoreDuplicates: true }
        );
      }
    } else if (event.type === 'account.updated') {
      const account = event.data.object as Stripe.Account;
      await syncCoachConnectStatusFromAccount({
        account,
        db,
      });
    } else if (event.type === 'charge.refunded') {
      const charge = event.data.object as Stripe.Charge;
      const paymentIntentId =
        typeof charge.payment_intent === 'string'
          ? charge.payment_intent
          : charge.payment_intent?.id || null;
      const refundId = charge.refunds?.data?.[0]?.id || null;
      await handleChargeRefundedWebhook({
        paymentIntentId,
        bookingIdHint: charge.metadata?.kcn_booking_id || null,
        refundId,
        isFullRefund: Boolean(charge.refunded),
        db,
        stripeClient: stripe,
      });
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error('kcn webhook processing error:', err);
    return NextResponse.json(
      { error: 'Webhook processing failed' },
      { status: 500 }
    );
  }
}
