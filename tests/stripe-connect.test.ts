import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildConnectedAccountCreateParams,
  canCoachPublishOrConfirmBooking,
  completeBookingWithTransfer,
  createOrResumeCoachConnectOnboarding,
  deriveConnectStatus,
  handleChargeRefundedWebhook,
  KcnConnectDbAdapter,
  KcnStripeClientLike,
  ConnectBookingRecord,
  ConnectCoachRecord,
  refundBookingWithReversalGuard,
  retryFailedBookingTransfer,
  syncCoachConnectStatusFromAccount,
} from '../src/lib/kcn-stripe-connect';

/**
 * インメモリ DB アダプター（原子的 CAS 遷移を含む本番同等の状態遷移を忠実に再現）
 */
function createInMemoryDb() {
  const coaches = new Map<string, ConnectCoachRecord>();
  const emails = new Map<string, string>();
  const bookings = new Map<string, ConnectBookingRecord>();
  const slotsBooked = new Map<string, boolean>();

  const db: KcnConnectDbAdapter = {
    async getCoachById(coachId) {
      const c = coaches.get(coachId);
      return c ? { ...c } : null;
    },
    async getCoachEmailById(coachId) {
      return emails.get(coachId) || null;
    },
    async updateCoachStripeState(coachId, patch) {
      const c = coaches.get(coachId);
      if (!c) return;
      coaches.set(coachId, {
        ...c,
        ...(patch.stripe_account_id !== undefined
          ? { stripe_account_id: patch.stripe_account_id }
          : {}),
        connect_status: patch.connect_status,
        stripe_payouts_enabled: patch.stripe_payouts_enabled,
      });
    },
    async updateCoachByStripeAccountId(stripeAccountId, patch) {
      for (const [id, c] of coaches.entries()) {
        if (c.stripe_account_id === stripeAccountId) {
          coaches.set(id, {
            ...c,
            connect_status: patch.connect_status,
            stripe_payouts_enabled: patch.stripe_payouts_enabled,
          });
        }
      }
    },
    async incrementCoachCompletedLessons(coachId) {
      const c = coaches.get(coachId);
      if (!c) return;
      coaches.set(coachId, {
        ...c,
        total_completed_lessons: c.total_completed_lessons + 1,
      });
    },
    async getBookingById(bookingId) {
      const b = bookings.get(bookingId);
      return b ? { ...b } : null;
    },
    async getBookingByPaymentIntentId(paymentIntentId) {
      for (const b of bookings.values()) {
        if (b.stripe_payment_intent_id === paymentIntentId) {
          return { ...b };
        }
      }
      return null;
    },
    async markBookingCompletedIfConfirmed(bookingId) {
      // JS イベントループ上で同期的に status==='confirmed' をチェック＆更新（CAS）
      const b = bookings.get(bookingId);
      if (!b || b.status !== 'confirmed') {
        return false;
      }
      bookings.set(bookingId, {
        ...b,
        status: 'completed',
      });
      return true;
    },
    async updateBookingTransferFields(bookingId, patch) {
      const b = bookings.get(bookingId);
      if (!b) return;
      bookings.set(bookingId, {
        ...b,
        ...patch,
      });
    },
    async setSlotBooked(slotId, isBooked) {
      slotsBooked.set(slotId, isBooked);
    },
  };

  return { db, coaches, emails, bookings, slotsBooked };
}

/**
 * ステートフルな Stripe テストモード・シミュレーター
 */
function createStripeSimulator() {
  let seq = 1;
  const createdAccounts = new Map<
    string,
    {
      id: string;
      createParams: unknown;
      charges_enabled: boolean;
      payouts_enabled: boolean;
      details_submitted: boolean;
      settings: { payouts: { schedule: { interval: string; monthly_anchor?: number } } };
    }
  >();
  const issuedAccountLinks: Array<{ account: string; url: string }> = [];
  const paymentIntents = new Map<
    string,
    { id: string; chargeId: string; transfer_group: string | null }
  >();
  const transfers = new Map<
    string,
    {
      id: string;
      amount: number;
      amount_reversed: number;
      reversed: boolean;
      created: number;
      destination: string;
      transfer_group: string | null;
      source_transaction: string | null;
      metadata: Record<string, string>;
      reversals: Array<{ id: string; amount: number }>;
    }
  >();
  const refunds: Array<{ id: string; payment_intent: string }> = [];

  let nextTransferError: string | null = null;
  let nextReversalError: string | null = null;

  const client: KcnStripeClientLike = {
    accounts: {
      async create(params) {
        const id = `acct_test_${seq++}`;
        const acc = {
          id,
          createParams: params,
          charges_enabled: false,
          payouts_enabled: false,
          details_submitted: false,
          settings: {
            payouts: {
              schedule: {
                interval: params.settings?.payouts?.schedule?.interval || 'daily',
                monthly_anchor: params.settings?.payouts?.schedule?.monthly_anchor,
              },
            },
          },
        };
        createdAccounts.set(id, acc);
        return acc;
      },
      async retrieve(id) {
        const acc = createdAccounts.get(id);
        if (!acc) throw new Error(`No such account: ${id}`);
        return acc;
      },
      async update(id, params) {
        const acc = createdAccounts.get(id);
        if (!acc) throw new Error(`No such account: ${id}`);
        if (params.settings?.payouts?.schedule?.interval) {
          acc.settings.payouts.schedule = {
            interval: params.settings.payouts.schedule.interval,
            monthly_anchor: params.settings.payouts.schedule.monthly_anchor,
          };
        }
        return acc;
      },
    },
    accountLinks: {
      async create(params) {
        const url = `https://connect.stripe.com/setup/e/${params.account}/link_${seq++}`;
        issuedAccountLinks.push({ account: params.account, url });
        return { url };
      },
    },
    paymentIntents: {
      async retrieve(id) {
        const pi = paymentIntents.get(id);
        if (!pi) throw new Error(`No such payment_intent: ${id}`);
        return {
          id: pi.id,
          transfer_group: pi.transfer_group,
          latest_charge: {
            id: pi.chargeId,
            transfer_group: pi.transfer_group,
          },
        };
      },
    },
    transfers: {
      async create(params) {
        if (nextTransferError) {
          const msg = nextTransferError;
          nextTransferError = null;
          throw new Error(msg);
        }
        const id = `tr_test_${seq++}`;
        const record = {
          id,
          amount: params.amount || 0,
          amount_reversed: 0,
          reversed: false,
          created: Math.floor(Date.now() / 1000),
          destination: params.destination,
          transfer_group: params.transfer_group || null,
          source_transaction: params.source_transaction || null,
          metadata: (params.metadata as Record<string, string>) || {},
          reversals: [],
        };
        transfers.set(id, record);
        return record;
      },
      async retrieve(id) {
        const tr = transfers.get(id);
        if (!tr) throw new Error(`No such transfer: ${id}`);
        return {
          id: tr.id,
          amount: tr.amount,
          amount_reversed: tr.amount_reversed,
          reversed: tr.reversed,
          reversals: { data: tr.reversals.map((r) => ({ id: r.id })) },
        };
      },
      async list(params) {
        const items = Array.from(transfers.values()).filter(
          (t) => !params.transfer_group || t.transfer_group === params.transfer_group
        );
        return { data: items };
      },
      async createReversal(id, params) {
        if (nextReversalError) {
          const msg = nextReversalError;
          nextReversalError = null;
          throw new Error(msg);
        }
        const tr = transfers.get(id);
        if (!tr) throw new Error(`No such transfer: ${id}`);
        const amount = params?.amount ?? tr.amount - tr.amount_reversed;
        const revId = `trr_test_${seq++}`;
        tr.amount_reversed += amount;
        tr.reversed = tr.amount_reversed >= tr.amount;
        tr.reversals.push({ id: revId, amount });
        return { id: revId, amount, transfer: id };
      },
    },
    refunds: {
      async create(params) {
        const id = `re_test_${seq++}`;
        refunds.push({
          id,
          payment_intent: String(params.payment_intent || ''),
        });
        return { id, status: 'succeeded' };
      },
    },
  };

  return {
    client,
    createdAccounts,
    issuedAccountLinks,
    paymentIntents,
    transfers,
    refunds,
    setNextTransferError(msg: string | null) {
      nextTransferError = msg;
    },
    setNextReversalError(msg: string | null) {
      nextReversalError = msg;
    },
  };
}

function makeBaseBooking(overrides: Partial<ConnectBookingRecord>): ConnectBookingRecord {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    coach_id: 'coach-approved-1',
    parent_id: 'parent-1',
    slot_id: 'slot-1',
    status: 'confirmed',
    total_amount: 6000,
    platform_fee: 1500,
    coach_payout: 4500,
    stripe_payment_intent_id: 'pi_test_001',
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
    slot_end_time: '2026-11-30T06:00:00.000Z',
    ...overrides,
  };
}

async function main() {
  console.log('=== Stripe Connect E2E Scenario Verification (task-20261130-002) ===\n');

  const store = createInMemoryDb();
  const sim = createStripeSimulator();

  // ---------------------------------------------------------------------------
  // 1. 承認 -> オンボーディング開始・再開 -> account.updated による active 化
  // ---------------------------------------------------------------------------
  store.coaches.set('coach-approved-1', {
    id: 'coach-approved-1',
    display_name: '検証太郎',
    review_status: 'pending_review',
    stripe_account_id: null,
    stripe_payouts_enabled: false,
    connect_status: 'not_started',
    total_completed_lessons: 0,
  });
  store.emails.set('coach-approved-1', 'coach1@example.com');

  // 1-a. 承認前は Connect 開始不可
  const beforeApproval = await createOrResumeCoachConnectOnboarding({
    coachId: 'coach-approved-1',
    appUrl: 'https://kids-coach-navi.com',
    db: store.db,
    stripeClient: sim.client,
  });
  assert.equal(beforeApproval.ok, false);
  if (!beforeApproval.ok) {
    assert.equal(beforeApproval.httpStatus, 403);
  }
  assert.equal(sim.createdAccounts.size, 0);

  // 1-b. 管理者承認: プロフィールは公開対象だが connect_status=not_started のため空き枠公開・予約確定は不可
  store.coaches.set('coach-approved-1', {
    ...store.coaches.get('coach-approved-1')!,
    review_status: 'approved',
  });
  assert.equal(
    canCoachPublishOrConfirmBooking(store.coaches.get('coach-approved-1')),
    false
  );

  // 1-c. Connect 開始: controller プロパティ + monthly_anchor=10 でアカウント作成 ＆ AccountLink 発行
  const firstOnboard = await createOrResumeCoachConnectOnboarding({
    coachId: 'coach-approved-1',
    appUrl: 'https://kids-coach-navi.com',
    db: store.db,
    stripeClient: sim.client,
  });
  assert.equal(firstOnboard.ok, true);
  if (!firstOnboard.ok) throw new Error('unexpected');
  assert.equal(firstOnboard.connectStatus, 'onboarding');
  assert.equal(sim.createdAccounts.size, 1);
  assert.equal(sim.issuedAccountLinks.length, 1);

  const createdParams = buildConnectedAccountCreateParams({
    coachId: 'coach-approved-1',
    email: 'coach1@example.com',
  });
  assert.equal(createdParams.type, undefined, 'legacy type must be omitted');
  assert.deepEqual(createdParams.controller, {
    stripe_dashboard: { type: 'express' },
    fees: { payer: 'application' },
    losses: { payments: 'application' },
    requirement_collection: 'stripe',
  });
  assert.deepEqual(createdParams.settings?.payouts?.schedule, {
    interval: 'monthly',
    monthly_anchor: 10,
  });

  // 1-d. 再開時は同一 Stripe アカウントのまま毎回新しい AccountLink を再発行
  const secondOnboard = await createOrResumeCoachConnectOnboarding({
    coachId: 'coach-approved-1',
    appUrl: 'https://kids-coach-navi.com',
    db: store.db,
    stripeClient: sim.client,
  });
  assert.equal(secondOnboard.ok, true);
  if (!secondOnboard.ok) throw new Error('unexpected');
  assert.equal(secondOnboard.accountId, firstOnboard.accountId);
  assert.equal(sim.createdAccounts.size, 1);
  assert.equal(sim.issuedAccountLinks.length, 2);
  assert.notEqual(secondOnboard.onboardingUrl, firstOnboard.onboardingUrl);

  // 1-e. details_submitted=true だが payouts_enabled=false の場合は restricted（要対応）
  const restrictedStatus = await syncCoachConnectStatusFromAccount({
    account: {
      id: firstOnboard.accountId,
      details_submitted: true,
      charges_enabled: true,
      payouts_enabled: false,
    },
    db: store.db,
  });
  assert.equal(restrictedStatus, 'restricted');
  assert.equal(
    canCoachPublishOrConfirmBooking(store.coaches.get('coach-approved-1')),
    false
  );

  // 1-f. charges_enabled=true & payouts_enabled=true で active 化 -> 空き枠公開・予約確定が可能に
  const activeStatus = await syncCoachConnectStatusFromAccount({
    account: {
      id: firstOnboard.accountId,
      details_submitted: true,
      charges_enabled: true,
      payouts_enabled: true,
    },
    db: store.db,
  });
  assert.equal(activeStatus, 'active');
  assert.equal(store.coaches.get('coach-approved-1')?.connect_status, 'active');
  assert.equal(store.coaches.get('coach-approved-1')?.stripe_payouts_enabled, true);
  assert.equal(
    canCoachPublishOrConfirmBooking(store.coaches.get('coach-approved-1')),
    true
  );
  console.log('PASS [1]: 承認 -> オンボーディング -> account.updated 同期 -> active 化 & 公開/予約ガード');

  // ---------------------------------------------------------------------------
  // 2. 予約・決済 -> 完了報告 -> Transfer 同額作成と stripe_transfer_id 保存（体験レッスン含む）
  // ---------------------------------------------------------------------------
  const booking1Id = '11111111-1111-4111-8111-111111111111';
  sim.paymentIntents.set('pi_test_001', {
    id: 'pi_test_001',
    chargeId: 'ch_test_001',
    transfer_group: booking1Id,
  });
  store.slotsBooked.set('slot-1', true);
  store.bookings.set(
    booking1Id,
    makeBaseBooking({
      id: booking1Id,
      total_amount: 6000,
      platform_fee: 1500,
      coach_payout: 4500,
      stripe_payment_intent_id: 'pi_test_001',
      slot_end_time: '2026-12-01T05:00:00.000Z',
    })
  );

  // 2-a. レッスン終了前は完了報告不可
  const earlyAttempt = await completeBookingWithTransfer({
    bookingId: booking1Id,
    actorCoachId: 'coach-approved-1',
    now: new Date('2026-12-01T04:59:00.000Z'),
    db: store.db,
    stripeClient: sim.client,
  });
  assert.equal(earlyAttempt.ok, false);
  assert.equal(sim.transfers.size, 0);

  // 2-b. 終了時刻経過後の完了報告 -> 即時 Transfer 同額作成 & stripe_transfer_id 保存
  const completed1 = await completeBookingWithTransfer({
    bookingId: booking1Id,
    actorCoachId: 'coach-approved-1',
    now: new Date('2026-12-01T06:00:00.000Z'),
    db: store.db,
    stripeClient: sim.client,
  });
  assert.equal(completed1.ok, true);
  if (!completed1.ok) throw new Error('unexpected');
  assert.equal(completed1.status, 'completed');
  assert.equal(completed1.transferOutcome, 'transferred');
  assert.ok(completed1.stripeTransferId?.startsWith('tr_test_'));

  const savedBooking1 = store.bookings.get(booking1Id)!;
  assert.equal(savedBooking1.stripe_transfer_id, completed1.stripeTransferId);
  assert.ok(savedBooking1.transfer_created_at);
  assert.equal(savedBooking1.payout_method, 'stripe_connect');

  const createdTr1 = sim.transfers.get(completed1.stripeTransferId!)!;
  assert.equal(createdTr1.amount, 4500);
  assert.equal(createdTr1.destination, firstOnboard.accountId);
  assert.equal(createdTr1.transfer_group, booking1Id);
  assert.equal(createdTr1.source_transaction, 'ch_test_001');

  // 2-c. 体験レッスン等（異なる比率の coach_payout 記録値）も記録額そのままを送金
  const trialBookingId = '22222222-2222-4222-8222-222222222222';
  sim.paymentIntents.set('pi_test_trial', {
    id: 'pi_test_trial',
    chargeId: 'ch_test_trial',
    transfer_group: trialBookingId,
  });
  store.bookings.set(
    trialBookingId,
    makeBaseBooking({
      id: trialBookingId,
      slot_id: 'slot-trial',
      total_amount: 5000,
      platform_fee: 800,
      coach_payout: 4200, // 84% 相当の特別記録額でも再計算せず 4200 円を送金
      stripe_payment_intent_id: 'pi_test_trial',
      slot_end_time: '2026-12-01T05:00:00.000Z',
    })
  );
  const completedTrial = await completeBookingWithTransfer({
    bookingId: trialBookingId,
    actorCoachId: 'coach-approved-1',
    now: new Date('2026-12-01T06:00:00.000Z'),
    db: store.db,
    stripeClient: sim.client,
  });
  assert.equal(completedTrial.ok, true);
  if (!completedTrial.ok) throw new Error('unexpected');
  assert.equal(sim.transfers.get(completedTrial.stripeTransferId!)?.amount, 4200);
  console.log('PASS [2]: 予約・決済 -> 完了報告 -> Transfer 同額作成（体験レッスン含む） & stripe_transfer_id 保存');

  // ---------------------------------------------------------------------------
  // 3. 完了報告の二重登録（順次呼び出し & 同時並列呼び出し）で二重作成されないこと
  // ---------------------------------------------------------------------------
  const duplicateSeq = await completeBookingWithTransfer({
    bookingId: booking1Id,
    actorCoachId: 'coach-approved-1',
    now: new Date('2026-12-01T06:05:00.000Z'),
    db: store.db,
    stripeClient: sim.client,
  });
  assert.equal(duplicateSeq.ok, true);
  if (!duplicateSeq.ok) throw new Error('unexpected');
  assert.equal(duplicateSeq.alreadyCompleted, true);
  assert.equal(duplicateSeq.transferOutcome, 'already_transferred');
  assert.equal(duplicateSeq.stripeTransferId, completed1.stripeTransferId);
  assert.equal(sim.transfers.size, 2); // booking1 + trialBooking の2件のみ

  // 同時並列リクエストの検証
  const raceBookingId = '33333333-3333-4333-8333-333333333333';
  sim.paymentIntents.set('pi_test_race', {
    id: 'pi_test_race',
    chargeId: 'ch_test_race',
    transfer_group: raceBookingId,
  });
  store.bookings.set(
    raceBookingId,
    makeBaseBooking({
      id: raceBookingId,
      slot_id: 'slot-race',
      coach_payout: 5250,
      total_amount: 7000,
      platform_fee: 1750,
      stripe_payment_intent_id: 'pi_test_race',
      slot_end_time: '2026-12-01T05:00:00.000Z',
    })
  );
  const lessonsBeforeRace = store.coaches.get('coach-approved-1')!.total_completed_lessons;

  const [r1, r2, r3] = await Promise.all([
    completeBookingWithTransfer({
      bookingId: raceBookingId,
      actorCoachId: 'coach-approved-1',
      now: new Date('2026-12-01T06:10:00.000Z'),
      db: store.db,
      stripeClient: sim.client,
    }),
    completeBookingWithTransfer({
      bookingId: raceBookingId,
      actorCoachId: 'coach-approved-1',
      now: new Date('2026-12-01T06:10:00.000Z'),
      db: store.db,
      stripeClient: sim.client,
    }),
    completeBookingWithTransfer({
      bookingId: raceBookingId,
      actorCoachId: 'coach-approved-1',
      now: new Date('2026-12-01T06:10:00.000Z'),
      db: store.db,
      stripeClient: sim.client,
    }),
  ]);
  assert.ok(r1.ok && r2.ok && r3.ok);
  assert.equal(sim.transfers.size, 3, '並列3リクエストでも作成される Transfer は1件のみ');
  assert.equal(
    store.coaches.get('coach-approved-1')!.total_completed_lessons,
    lessonsBeforeRace + 1
  );
  console.log('PASS [3]: 完了報告の二重登録（順次・並列）で Transfer が二重作成されないこと');

  // ---------------------------------------------------------------------------
  // 4. Transfer 失敗時のエラー記録 ＆ 管理画面からの再実行
  // ---------------------------------------------------------------------------
  const retryBookingId = '44444444-4444-4444-8444-444444444444';
  sim.paymentIntents.set('pi_test_retry', {
    id: 'pi_test_retry',
    chargeId: 'ch_test_retry',
    transfer_group: retryBookingId,
  });
  store.bookings.set(
    retryBookingId,
    makeBaseBooking({
      id: retryBookingId,
      slot_id: 'slot-retry',
      stripe_payment_intent_id: 'pi_test_retry',
      slot_end_time: '2026-12-01T05:00:00.000Z',
    })
  );
  sim.setNextTransferError('Insufficient funds in Stripe account');

  const failedComplete = await completeBookingWithTransfer({
    bookingId: retryBookingId,
    actorCoachId: 'coach-approved-1',
    now: new Date('2026-12-01T06:20:00.000Z'),
    db: store.db,
    stripeClient: sim.client,
  });
  assert.equal(failedComplete.ok, true);
  if (!failedComplete.ok) throw new Error('unexpected');
  assert.equal(failedComplete.status, 'completed');
  assert.equal(failedComplete.transferOutcome, 'failed');
  assert.equal(store.bookings.get(retryBookingId)?.stripe_transfer_id, null);
  assert.match(store.bookings.get(retryBookingId)?.transfer_error || '', /Insufficient funds/);

  const retried = await retryFailedBookingTransfer({
    bookingId: retryBookingId,
    now: new Date('2026-12-01T06:25:00.000Z'),
    db: store.db,
    stripeClient: sim.client,
  });
  assert.equal(retried.ok, true);
  if (!retried.ok) throw new Error('unexpected');
  assert.equal(retried.transferOutcome, 'transferred');
  assert.ok(store.bookings.get(retryBookingId)?.stripe_transfer_id);
  assert.equal(store.bookings.get(retryBookingId)?.transfer_error, null);
  console.log('PASS [4]: Transfer 失敗時のエラー記録と管理画面からの再実行');

  // ---------------------------------------------------------------------------
  // 5. 返金連携（送金前返金 / 送金後 Reversal 成功 / 送金後 Reversal 失敗時の返金停止・要手動対応）
  // ---------------------------------------------------------------------------
  // 5-a. 送金前返金
  const preTransferBookingId = '55555555-5555-4555-8555-555555555555';
  store.slotsBooked.set('slot-pre-refund', true);
  store.bookings.set(
    preTransferBookingId,
    makeBaseBooking({
      id: preTransferBookingId,
      slot_id: 'slot-pre-refund',
      status: 'confirmed',
      stripe_payment_intent_id: 'pi_pre_refund',
      stripe_transfer_id: null,
    })
  );
  const preRefundRes = await refundBookingWithReversalGuard({
    bookingId: preTransferBookingId,
    reason: '前日正午までの保護者キャンセル',
    db: store.db,
    stripeClient: sim.client,
  });
  assert.equal(preRefundRes.ok, true);
  if (!preRefundRes.ok) throw new Error('unexpected');
  assert.equal(preRefundRes.mode, 'pre_transfer_refund');
  assert.equal(preRefundRes.reversalId, null);
  assert.equal(store.bookings.get(preTransferBookingId)?.status, 'cancelled');
  assert.equal(store.slotsBooked.get('slot-pre-refund'), false);

  // 5-b. 送金後返金（Transfer Reversal 失敗時 -> 返金を止めて reversal_manual_required = true）
  const refundsCountBeforeFail = sim.refunds.length;
  sim.setNextReversalError('Connected account has insufficient available balance for reversal');
  const postRefundFailRes = await refundBookingWithReversalGuard({
    bookingId: booking1Id,
    reason: 'コーチ都合返金（残高出金済ケース）',
    db: store.db,
    stripeClient: sim.client,
  });
  assert.equal(postRefundFailRes.ok, false);
  if (postRefundFailRes.ok) throw new Error('unexpected');
  assert.equal(postRefundFailRes.httpStatus, 409);
  assert.equal(postRefundFailRes.reversalManualRequired, true);
  assert.equal(
    sim.refunds.length,
    refundsCountBeforeFail,
    'Reversal 失敗時は Refund を絶対実行せず停止すること'
  );
  assert.equal(store.bookings.get(booking1Id)?.status, 'completed');
  assert.equal(store.bookings.get(booking1Id)?.reversal_manual_required, true);
  assert.match(store.bookings.get(booking1Id)?.reversal_error || '', /insufficient/);

  // 5-c. 送金後返金（Transfer Reversal 成功 -> Refund 実行 & 要手動対応解除）
  const postRefundOkRes = await refundBookingWithReversalGuard({
    bookingId: booking1Id,
    reason: '残高回復後の再返金',
    db: store.db,
    stripeClient: sim.client,
  });
  assert.equal(postRefundOkRes.ok, true);
  if (!postRefundOkRes.ok) throw new Error('unexpected');
  assert.equal(postRefundOkRes.mode, 'post_transfer_refund');
  assert.ok(postRefundOkRes.reversalId?.startsWith('trr_test_'));
  assert.equal(sim.refunds.length, refundsCountBeforeFail + 1);
  assert.equal(store.bookings.get(booking1Id)?.status, 'cancelled');
  assert.equal(store.bookings.get(booking1Id)?.reversal_manual_required, false);
  assert.equal(
    sim.transfers.get(completed1.stripeTransferId!)?.reversed,
    true
  );

  // 5-d. Stripe ダッシュボード直接返金（charge.refunded Webhook）で Reversal 失敗時 -> 要手動対応フラグ記録
  sim.setNextReversalError('Account balance already paid out');
  const webhookRefundRes = await handleChargeRefundedWebhook({
    paymentIntentId: 'pi_test_trial',
    bookingIdHint: trialBookingId,
    refundId: 're_stripe_dashboard_1',
    isFullRefund: true,
    db: store.db,
    stripeClient: sim.client,
  });
  assert.equal(webhookRefundRes.matched, true);
  assert.equal(webhookRefundRes.reversalManualRequired, true);
  assert.equal(store.bookings.get(trialBookingId)?.status, 'cancelled');
  assert.equal(store.bookings.get(trialBookingId)?.reversal_manual_required, true);
  console.log('PASS [5]: 送金前返金・送金後 Transfer Reversal 成功・失敗時の返金停止と要手動対応記録');

  // ---------------------------------------------------------------------------
  // 6. 未登録コーチ（stripe_account_id なし）で送金が走らないこと（フォールバック）
  // ---------------------------------------------------------------------------
  store.coaches.set('coach-unregistered', {
    id: 'coach-unregistered',
    display_name: '手動振込コーチ',
    review_status: 'approved',
    stripe_account_id: null,
    stripe_payouts_enabled: false,
    connect_status: 'not_started',
    total_completed_lessons: 0,
  });
  assert.equal(
    deriveConnectStatus(null, null),
    'not_started'
  );

  const manualBookingId = '66666666-6666-4666-8666-666666666666';
  store.bookings.set(
    manualBookingId,
    makeBaseBooking({
      id: manualBookingId,
      coach_id: 'coach-unregistered',
      slot_id: 'slot-manual',
      stripe_payment_intent_id: 'pi_manual_1',
      slot_end_time: '2026-12-01T05:00:00.000Z',
    })
  );
  const transfersBeforeManual = sim.transfers.size;
  const manualCompleteRes = await completeBookingWithTransfer({
    bookingId: manualBookingId,
    actorCoachId: 'coach-unregistered',
    now: new Date('2026-12-01T06:30:00.000Z'),
    db: store.db,
    stripeClient: sim.client,
  });
  assert.equal(manualCompleteRes.ok, true);
  if (!manualCompleteRes.ok) throw new Error('unexpected');
  assert.equal(manualCompleteRes.transferOutcome, 'skipped_no_account');
  assert.equal(manualCompleteRes.stripeTransferId, null);
  assert.equal(manualCompleteRes.payoutMethod, 'manual_bank');
  assert.equal(
    sim.transfers.size,
    transfersBeforeManual,
    'stripe_account_id が無いコーチでは Transfer API が一切呼ばれないこと'
  );
  console.log('PASS [6]: stripe_account_id 未登録コーチで自動送金が走らず手動振込対象になること');

  // ---------------------------------------------------------------------------
  // 7. /coach-recruit FAQ 文言と FAQPage JSON-LD 一致確認
  // ---------------------------------------------------------------------------
  const recruitPagePath = path.resolve(
    __dirname,
    '../src/app/coach-recruit/page.tsx'
  );
  const recruitSource = fs.readFileSync(recruitPagePath, 'utf8');
  const expectedFaqAnswer =
    'レッスン終了時刻経過後の完了報告により Stripe Connect で即時送金（Transfer）が作成され、毎月10日に登録口座へ自動入金されます（システム利用料25%、コーチ報酬75%）。';
  assert.ok(
    recruitSource.includes(expectedFaqAnswer),
    '/coach-recruit の FAQ 回答が指定文言に更新されていること'
  );
  assert.ok(
    recruitSource.includes("mainEntity: COACH_FAQS.map((item) => ({") &&
      recruitSource.includes('text: item.a,'),
    'FAQPage JSON-LD が COACH_FAQS の同一テキストを参照していること'
  );
  console.log('PASS [7]: /coach-recruit FAQ 回答および FAQPage JSON-LD の一致確認');

  console.log('\nAll 7 Stripe Connect verification suites passed successfully!');
}

main().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
