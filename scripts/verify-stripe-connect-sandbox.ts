import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Stripe from 'stripe';
import {
  completeBookingWithTransfer,
  createOrResumeCoachConnectOnboarding,
  deriveConnectStatus,
  refundBookingWithReversalGuard,
  type ConnectBookingRecord,
  type ConnectCoachRecord,
  type KcnConnectDbAdapter,
  type KcnStripeClientLike,
} from '../src/lib/kcn-stripe-connect';

/**
 * .env.local / 環境変数から非本番テスト用 Stripe Secret Key（sk_test_ 限定）を取得する
 */
function resolveSandboxSecretKey(): string {
  const envFromFile: Record<string, string> = {};
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) {
        envFromFile[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
      }
    }
  }

  const candidate =
    process.env.STRIPE_SECRET_KEY_TEST ||
    process.env.STRIPE_SECRET_KEY ||
    envFromFile.STRIPE_SECRET_KEY_TEST ||
    envFromFile.STRIPE_SECRET_KEY ||
    '';

  if (!candidate.startsWith('sk_test_')) {
    throw new Error(
      '非本番検証は sk_test_ で始まるテストキーのみ許可されています（本番キーでの実行を防止するため中断）。'
    );
  }
  return candidate;
}

/**
 * 本番Supabase DBへテスト行を一切入れないためのインメモリ DB アダプター
 */
function createMemoryAdapter(seed: {
  coach: ConnectCoachRecord;
  email: string;
  booking: ConnectBookingRecord;
}): {
  adapter: KcnConnectDbAdapter;
  getCoach: () => ConnectCoachRecord;
  getBooking: () => ConnectBookingRecord;
  isSlotBooked: () => boolean;
} {
  let coach = { ...seed.coach };
  let booking = { ...seed.booking };
  let slotBooked = true;

  const adapter: KcnConnectDbAdapter = {
    async getCoachById(coachId) {
      return coachId === coach.id ? { ...coach } : null;
    },
    async getCoachEmailById(coachId) {
      return coachId === coach.id ? seed.email : null;
    },
    async updateCoachStripeState(coachId, patch) {
      if (coachId !== coach.id) return;
      coach = {
        ...coach,
        ...(patch.stripe_account_id !== undefined
          ? { stripe_account_id: patch.stripe_account_id }
          : {}),
        connect_status: patch.connect_status,
        stripe_payouts_enabled: patch.stripe_payouts_enabled,
      };
    },
    async updateCoachByStripeAccountId(stripeAccountId, patch) {
      if (coach.stripe_account_id !== stripeAccountId) return;
      coach = {
        ...coach,
        connect_status: patch.connect_status,
        stripe_payouts_enabled: patch.stripe_payouts_enabled,
      };
    },
    async incrementCoachCompletedLessons(coachId) {
      if (coachId === coach.id) {
        coach.total_completed_lessons += 1;
      }
    },
    async getBookingById(bookingId) {
      return bookingId === booking.id ? { ...booking } : null;
    },
    async getBookingByPaymentIntentId(paymentIntentId) {
      return booking.stripe_payment_intent_id === paymentIntentId
        ? { ...booking }
        : null;
    },
    async markBookingCompletedIfConfirmed(bookingId) {
      if (bookingId !== booking.id || booking.status !== 'confirmed') {
        return false;
      }
      booking = { ...booking, status: 'completed' };
      return true;
    },
    async updateBookingTransferFields(bookingId, patch) {
      if (bookingId !== booking.id) return;
      booking = { ...booking, ...patch };
    },
    async setSlotBooked(slotId, isBooked) {
      if (slotId === booking.slot_id) {
        slotBooked = isBooked;
      }
    },
  };

  return {
    adapter,
    getCoach: () => ({ ...coach }),
    getBooking: () => ({ ...booking }),
    isSlotBooked: () => slotBooked,
  };
}

async function main() {
  const testKey = resolveSandboxSecretKey();
  const stripe = new Stripe(testKey, {
    apiVersion: '2025-12-15.clover',
    typescript: true,
  });
  const stripeLike = stripe as unknown as KcnStripeClientLike;

  let createdAccountId: string | null = null;
  let createdPaymentIntentId: string | null = null;
  let refundedDone = false;

  try {
    console.log('=== 1. サンドボックスアカウント確認 ===');
    const platformAcc = await stripe.accounts.retrieve();
    assert.equal(platformAcc.country, 'JP');
    console.log(
      `PASS: platform=${platformAcc.id} (${platformAcc.business_profile?.name || platformAcc.settings?.dashboard?.display_name || 'sandbox'}), charges_enabled=${platformAcc.charges_enabled}, transfers=${platformAcc.capabilities?.transfers}`
    );

    const coachId = `sandbox_coach_${Date.now()}`;
    const bookingId = `sandbox_bk_${Date.now()}`;
    const mem = createMemoryAdapter({
      coach: {
        id: coachId,
        display_name: 'サンドボックス検証コーチ',
        review_status: 'approved',
        stripe_account_id: null,
        stripe_payouts_enabled: false,
        connect_status: 'not_started',
        total_completed_lessons: 0,
      },
      email: 'sandbox-verify@example.com',
      booking: {
        id: bookingId,
        coach_id: coachId,
        parent_id: 'sandbox_parent_1',
        slot_id: 'sandbox_slot_1',
        status: 'confirmed',
        total_amount: 5000,
        platform_fee: 1250,
        coach_payout: 3750,
        stripe_payment_intent_id: null,
        stripe_transfer_id: null,
        transfer_created_at: null,
        transfer_attempted_at: null,
        transfer_error: null,
        payout_method: null,
        stripe_transfer_reversal_id: null,
        reversal_manual_required: false,
        reversal_error: null,
        stripe_refund_id: null,
        refunded_at: null,
        slot_end_time: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      },
    });

    console.log('=== 2. Connected Account 作成 (controller + 毎月10日振込) & Account Link 発行 ===');
    const onboardRes = await createOrResumeCoachConnectOnboarding({
      coachId,
      emailHint: 'sandbox-verify@example.com',
      appUrl: 'https://kids-coach-navi.com',
      db: mem.adapter,
      stripeClient: stripeLike,
    });
    assert.equal(
      onboardRes.ok,
      true,
      `createOrResumeCoachConnectOnboarding failed: ${!onboardRes.ok ? onboardRes.error : ''}`
    );
    if (!onboardRes.ok) throw new Error(onboardRes.error);

    createdAccountId = onboardRes.accountId;
    assert.ok(onboardRes.onboardingUrl.startsWith('https://connect.stripe.com/'));

    const retrievedAcc = await stripe.accounts.retrieve(createdAccountId);
    const schedule = retrievedAcc.settings?.payouts?.schedule;
    assert.equal(schedule?.interval, 'monthly', '毎月スケジュールが反映されていること');
    assert.equal(schedule?.monthly_anchor, 10, '毎月10日アンカーが反映されていること');
    const derived = deriveConnectStatus(createdAccountId, retrievedAcc);
    console.log(
      `PASS: connectedAccount=${createdAccountId}, schedule=${schedule?.interval}:${schedule?.monthly_anchor}, status=${derived}, onboardingUrl=${onboardRes.onboardingUrl.slice(0, 48)}...`
    );

    console.log('=== 3. テスト決済 (¥5,000 PaymentIntent) & 送金ガード / 返金 API 検証 ===');
    const pi = await stripe.paymentIntents.create({
      amount: 5000,
      currency: 'jpy',
      payment_method: 'pm_card_visa',
      confirm: true,
      automatic_payment_methods: {
        enabled: true,
        allow_redirects: 'never',
      },
      transfer_group: bookingId,
      description: 'KCN sandbox Connect verification (auto-refunded)',
    });
    createdPaymentIntentId = pi.id;
    assert.equal(pi.status, 'succeeded');
    await mem.adapter.updateBookingTransferFields(bookingId, {});
    // PaymentIntent ID をインメモリ予約へ反映
    const currentBooking = mem.getBooking();
    currentBooking.stripe_payment_intent_id = pi.id;
    const memWithPi = createMemoryAdapter({
      coach: mem.getCoach(),
      email: 'sandbox-verify@example.com',
      booking: currentBooking,
    });

    // もしサンドボックス内に既存の transfers=active なテスト Connected Account があれば、実 Transfer + Reversal まで一周検証する
    const existingConnected = await stripe.accounts.list({ limit: 10 });
    const activeTestDest = existingConnected.data.find(
      (a) =>
        a.id !== createdAccountId &&
        a.capabilities?.transfers === 'active' &&
        Boolean(a.payouts_enabled)
    );

    if (activeTestDest) {
      await memWithPi.adapter.updateCoachStripeState(coachId, {
        stripe_account_id: activeTestDest.id,
        connect_status: 'active',
        stripe_payouts_enabled: true,
      });
      const completeRes = await completeBookingWithTransfer({
        bookingId,
        actorCoachId: coachId,
        db: memWithPi.adapter,
        stripeClient: stripeLike,
      });
      assert.equal(completeRes.ok, true);
      if (completeRes.ok) {
        assert.equal(completeRes.transferOutcome, 'transferred');
        assert.ok(completeRes.stripeTransferId);
      }

      const refundRes = await refundBookingWithReversalGuard({
        bookingId,
        reason: 'sandbox_e2e_verification',
        db: memWithPi.adapter,
        stripeClient: stripeLike,
      });
      assert.equal(refundRes.ok, true);
      if (refundRes.ok) {
        assert.equal(refundRes.mode, 'post_transfer_refund');
        assert.ok(refundRes.reversalId);
        assert.ok(refundRes.refundId);
      }
      refundedDone = true;
      console.log('PASS: 既存activeテストアカウントにて Transfer -> Reversal -> Refund 実API一周成功');
    } else {
      // 未オンボーディング直後のテストアカウントでの完了報告時は、Stripeエラーを捕捉して失敗記録し、その後送金前返金できることを実API検証
      const completeRes = await completeBookingWithTransfer({
        bookingId,
        actorCoachId: coachId,
        db: memWithPi.adapter,
        stripeClient: stripeLike,
      });
      assert.equal(completeRes.ok, true);
      if (completeRes.ok) {
        assert.equal(
          completeRes.transferOutcome,
          'failed',
          'KYC未完了アカウントへの送金試行は安全に失敗記録されること'
        );
        assert.ok(completeRes.transferError && completeRes.transferError.length > 0);
      }

      const refundRes = await refundBookingWithReversalGuard({
        bookingId,
        reason: 'sandbox_pre_transfer_verification',
        db: memWithPi.adapter,
        stripeClient: stripeLike,
      });
      assert.equal(refundRes.ok, true, '送金前全額返金が実Stripe APIで成功すること');
      if (refundRes.ok) {
        assert.equal(refundRes.mode, 'pre_transfer_refund');
        assert.ok(refundRes.refundId.startsWith('re_'));
        assert.equal(memWithPi.isSlotBooked(), false);
        console.log(
          `PASS: PaymentIntent=${pi.id}, 未完了アカウント送金ガード記録確認, 全額返金=${refundRes.refundId}, slot解放=true`
        );
      }
      refundedDone = true;
    }
  } finally {
    console.log('=== 4. サンドボックステストデータ後片付け ===');
    if (createdPaymentIntentId && !refundedDone) {
      try {
        await stripe.refunds.create({ payment_intent: createdPaymentIntentId });
        console.log(`Cleanup: refunded PaymentIntent ${createdPaymentIntentId}`);
      } catch (e) {
        console.warn('Cleanup refund warning:', (e as Error).message);
      }
    }
    if (createdAccountId) {
      const deleted = await stripe.accounts.del(createdAccountId);
      assert.equal(deleted.deleted, true, 'テストConnected Accountが削除されたこと');
      console.log(`Cleanup: deleted test connected account ${createdAccountId}`);
    }
  }

  console.log('ALL SANDBOX STRIPE CONNECT CHECKS PASSED!');
}

main().catch((err) => {
  console.error('Sandbox verification failed:', err);
  process.exit(1);
});
