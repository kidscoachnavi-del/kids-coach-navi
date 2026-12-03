import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import nodemailer from 'nodemailer';
import type Stripe from 'stripe';
import type { BookingStatus, CoachReviewStatus, CoachConnectStatus } from '../src/types/kids-coach-db';

// Stripe / Supabase テスト環境変数をルート読込前に設定
const TEST_WEBHOOK_SECRET_PRIMARY = 'whsec_test_primary_secret_007';
const TEST_WEBHOOK_SECRET_CONNECT = 'whsec_test_connect_secret_007';
const MOCK_SUPABASE_URL = 'https://mock-supabase-007.local';

process.env.STRIPE_SECRET_KEY_TEST = 'sk_test_webhook_expired_007';
process.env.STRIPE_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET_PRIMARY;
process.env.STRIPE_CONNECT_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET_CONNECT;
process.env.NEXT_PUBLIC_SUPABASE_URL = MOCK_SUPABASE_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service_role_test_key_007';

interface SimBookingRow {
  id: string;
  service_id: string;
  slot_id: string;
  parent_id: string;
  coach_id: string;
  status: BookingStatus;
  total_amount: number;
  platform_fee: number;
  coach_payout: number;
  student_name: string | null;
  student_age: string | null;
  notes: string | null;
  stripe_payment_intent_id: string | null;
}

interface SimSlotRow {
  id: string;
  service_id: string;
  coach_id: string;
  start_time: string;
  end_time: string;
  is_booked: boolean;
}

interface SimCoachRow {
  id: string;
  display_name: string;
  review_status: CoachReviewStatus;
  stripe_account_id: string | null;
  stripe_payouts_enabled: boolean;
  connect_status: CoachConnectStatus;
  total_completed_lessons: number;
}

/**
 * ACT-01 の部分一意制約（有効予約: status IN ('pending', 'confirmed', 'completion_reported', 'completed') の slot_id 一意）
 * を含め、PostgREST / Supabase REST API の挙動をインメモリで忠実に再現するシミュレータ
 */
function createPostgrestSimulator() {
  const bookings = new Map<string, SimBookingRow>();
  const slots = new Map<string, SimSlotRow>();
  const coaches = new Map<string, SimCoachRow>();
  const chatRooms = new Map<string, { id: string; parent_id: string; coach_id: string; deleted_at: string | null; is_suspended: boolean }>();

  const tableMutations: Array<{ method: string; table: string; body: unknown; query: string }> = [];
  let dbRequestsCount = 0;
  let nextBookingPatchError: { code: string; message: string } | null = null;

  const ACTIVE_SLOT_STATUSES = new Set<BookingStatus>([
    'pending',
    'confirmed',
    'completion_reported',
    'completed',
  ]);

  function hasActiveSlotConflict(slotId: string, excludeBookingId?: string): boolean {
    for (const row of bookings.values()) {
      if (
        row.slot_id === slotId &&
        row.id !== excludeBookingId &&
        ACTIVE_SLOT_STATUSES.has(row.status)
      ) {
        return true;
      }
    }
    return false;
  }

  function insertBookingWithAct01Constraint(row: SimBookingRow): { ok: true } | { ok: false; code: string; message: string } {
    if (ACTIVE_SLOT_STATUSES.has(row.status) && hasActiveSlotConflict(row.slot_id, row.id)) {
      return {
        ok: false,
        code: '23505',
        message:
          'duplicate key value violates unique constraint "idx_kcn_bookings_active_slot_unique"',
      };
    }
    bookings.set(row.id, { ...row });
    return { ok: true };
  }

  function parseEqFilter(searchParams: URLSearchParams, column: string): string | null {
    const raw = searchParams.get(column);
    if (!raw) return null;
    if (raw.startsWith('eq.')) return raw.slice(3);
    return null;
  }

  function jsonResponse(payload: unknown, status = 200): Response {
    return new Response(JSON.stringify(payload), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }

  const fetchImpl: typeof globalThis.fetch = async (input, init) => {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const url = new URL(rawUrl);

    if (url.origin !== MOCK_SUPABASE_URL) {
      throw new Error(`Unexpected external HTTP request in unit test: ${init?.method || 'GET'} ${rawUrl}`);
    }

    dbRequestsCount += 1;
    const method = (init?.method || 'GET').toUpperCase();
    const table = url.pathname.replace(/^\/rest\/v1\//, '');
    const prefer = new Headers(init?.headers).get('prefer') || '';
    const wantsSingleObject =
      (new Headers(init?.headers).get('accept') || '').includes(
        'application/vnd.pgrst.object+json'
      );
    const bodyText = typeof init?.body === 'string' ? init.body : '';
    const parsedBody = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : null;

    if (method !== 'GET' && method !== 'HEAD') {
      tableMutations.push({
        method,
        table,
        body: parsedBody,
        query: url.search,
      });
    }

    if (table === 'kcn_bookings') {
      if (method === 'PATCH' && parsedBody) {
        if (nextBookingPatchError) {
          const err = nextBookingPatchError;
          nextBookingPatchError = null;
          return jsonResponse(err, 500);
        }

        const idEq = parseEqFilter(url.searchParams, 'id');
        const statusEq = parseEqFilter(url.searchParams, 'status');
        const updated: SimBookingRow[] = [];

        for (const row of bookings.values()) {
          if (idEq !== null && row.id !== idEq) continue;
          if (statusEq !== null && row.status !== statusEq) continue;

          const nextStatus = (parsedBody.status as BookingStatus | undefined) ?? row.status;
          if (
            ACTIVE_SLOT_STATUSES.has(nextStatus) &&
            hasActiveSlotConflict(row.slot_id, row.id)
          ) {
            return jsonResponse(
              {
                code: '23505',
                message:
                  'duplicate key value violates unique constraint "idx_kcn_bookings_active_slot_unique"',
              },
              409
            );
          }

          const merged: SimBookingRow = {
            ...row,
            ...(parsedBody as Partial<SimBookingRow>),
          };
          bookings.set(row.id, merged);
          updated.push({ ...merged });
        }

        if (prefer.includes('return=representation')) {
          return jsonResponse(updated, 200);
        }
        return new Response(null, { status: 204 });
      }

      if (method === 'GET') {
        const idEq = parseEqFilter(url.searchParams, 'id');
        const matched = Array.from(bookings.values()).filter(
          (r) => idEq === null || r.id === idEq
        );
        if (wantsSingleObject) {
          return matched[0]
            ? jsonResponse(matched[0], 200)
            : jsonResponse({ code: 'PGRST116', message: '0 rows' }, 406);
        }
        return jsonResponse(matched, 200);
      }
    }

    if (table === 'kcn_service_slots') {
      const idEq = parseEqFilter(url.searchParams, 'id');
      if (method === 'PATCH' && parsedBody) {
        const updated: SimSlotRow[] = [];
        for (const slot of slots.values()) {
          if (idEq !== null && slot.id !== idEq) continue;
          const merged: SimSlotRow = {
            ...slot,
            ...(parsedBody as Partial<SimSlotRow>),
          };
          slots.set(slot.id, merged);
          updated.push({ ...merged });
        }
        return prefer.includes('return=representation')
          ? jsonResponse(updated, 200)
          : new Response(null, { status: 204 });
      }
      if (method === 'GET') {
        const matched = Array.from(slots.values()).filter(
          (s) => idEq === null || s.id === idEq
        );
        return jsonResponse(wantsSingleObject ? matched[0] ?? null : matched, 200);
      }
    }

    if (table === 'kcn_coach_profiles') {
      const idEq = parseEqFilter(url.searchParams, 'id');
      const matched = Array.from(coaches.values()).filter(
        (c) => idEq === null || c.id === idEq
      );
      return jsonResponse(wantsSingleObject ? matched[0] ?? null : matched, 200);
    }

    if (table === 'kcn_chat_rooms') {
      if (method === 'POST' && parsedBody) {
        const parentId = String(parsedBody.parent_id || '');
        const coachId = String(parsedBody.coach_id || '');
        const key = `${parentId}:${coachId}`;
        if (!chatRooms.has(key)) {
          chatRooms.set(key, {
            id: `room-${chatRooms.size + 1}`,
            parent_id: parentId,
            coach_id: coachId,
            deleted_at: null,
            is_suspended: false,
          });
        }
        return new Response(null, { status: 201 });
      }
      if (method === 'GET') {
        const parentId = parseEqFilter(url.searchParams, 'parent_id');
        const coachId = parseEqFilter(url.searchParams, 'coach_id');
        const room = parentId && coachId ? chatRooms.get(`${parentId}:${coachId}`) ?? null : null;
        return jsonResponse(wantsSingleObject ? room : room ? [room] : [], 200);
      }
    }

    if (
      (table === 'kcn_services' || table === 'kcn_users') &&
      method === 'GET'
    ) {
      return jsonResponse(wantsSingleObject ? null : [], 200);
    }

    throw new Error(`Unhandled mock PostgREST call: ${method} ${url.pathname}${url.search}`);
  };

  return {
    bookings,
    slots,
    coaches,
    chatRooms,
    tableMutations,
    getDbRequestsCount: () => dbRequestsCount,
    resetTelemetry() {
      tableMutations.length = 0;
      dbRequestsCount = 0;
    },
    setNextBookingPatchError(err: { code: string; message: string } | null) {
      nextBookingPatchError = err;
    },
    insertBookingWithAct01Constraint,
    fetchImpl,
  };
}

function makeSimBooking(overrides: Partial<SimBookingRow>): SimBookingRow {
  return {
    id: '10000000-0000-4000-8000-000000000001',
    service_id: '20000000-0000-4000-8000-000000000001',
    slot_id: '30000000-0000-4000-8000-000000000001',
    parent_id: '40000000-0000-4000-8000-000000000001',
    coach_id: '50000000-0000-4000-8000-000000000001',
    status: 'pending',
    total_amount: 6000,
    platform_fee: 1500,
    coach_payout: 4500,
    student_name: '受講生A',
    student_age: '8歳',
    notes: '',
    stripe_payment_intent_id: null,
    ...overrides,
  };
}

async function main() {
  console.log('=== Stripe Webhook checkout.session.expired Verification (task-20261203-007) ===\n');

  const originalFetch = globalThis.fetch;
  const sim = createPostgrestSimulator();
  globalThis.fetch = sim.fetchImpl;

  const { stripe } = await import('../src/lib/stripe');
  const { POST } = await import('../src/app/api/kcn/webhooks/stripe/route');

  // 返金・メール送信が一切呼ばれないことをスパイ監視
  let refundCalls = 0;
  const originalRefundCreate = stripe.refunds.create.bind(stripe.refunds);
  stripe.refunds.create = (async (...args: Parameters<typeof originalRefundCreate>) => {
    refundCalls += 1;
    return originalRefundCreate(...args);
  }) as typeof stripe.refunds.create;

  let mailTransportCalls = 0;
  const originalCreateTransport = nodemailer.createTransport.bind(nodemailer);
  nodemailer.createTransport = ((...args: Parameters<typeof originalCreateTransport>) => {
    mailTransportCalls += 1;
    return originalCreateTransport(...args);
  }) as typeof nodemailer.createTransport;

  function buildSignedWebhookRequest(
    eventPayload: Record<string, unknown>,
    secret = TEST_WEBHOOK_SECRET_PRIMARY
  ): NextRequest {
    const rawBody = JSON.stringify(eventPayload);
    const signature = stripe.webhooks.generateTestHeaderString({
      payload: rawBody,
      secret,
    });
    return new NextRequest('http://localhost/api/kcn/webhooks/stripe', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': signature,
      },
      body: rawBody,
    });
  }

  try {
    const slotId = '30000000-0000-4000-8000-000000000001';
    const coachId = '50000000-0000-4000-8000-000000000001';
    const parentId = '40000000-0000-4000-8000-000000000001';
    const expiredBookingId = '10000000-0000-4000-8000-000000000001';

    sim.slots.set(slotId, {
      id: slotId,
      service_id: '20000000-0000-4000-8000-000000000001',
      coach_id: coachId,
      start_time: '2026-12-20T01:00:00.000Z',
      end_time: '2026-12-20T02:00:00.000Z',
      is_booked: false,
    });
    sim.coaches.set(coachId, {
      id: coachId,
      display_name: '検証コーチ',
      review_status: 'approved',
      stripe_account_id: 'acct_test_coach_007',
      stripe_payouts_enabled: true,
      connect_status: 'active',
      total_completed_lessons: 3,
    });

    // -------------------------------------------------------------------------
    // 1. 期限切れセッションで pending 予約が cancelled になり、枠フラグ・返金・メール・チャット不干渉で再予約可能になること
    // -------------------------------------------------------------------------
    const seedRes = sim.insertBookingWithAct01Constraint(
      makeSimBooking({
        id: expiredBookingId,
        slot_id: slotId,
        parent_id: parentId,
        coach_id: coachId,
        status: 'pending',
      })
    );
    assert.equal(seedRes.ok, true);

    // ACT-01 部分一意制約下では pending 予約が残っている間は同一 slot_id の新規予約が 23505 で拒否される
    const blockedBeforeExpire = sim.insertBookingWithAct01Constraint(
      makeSimBooking({
        id: '10000000-0000-4000-8000-000000000002',
        slot_id: slotId,
        status: 'pending',
      })
    );
    assert.equal(blockedBeforeExpire.ok, false);
    if (!blockedBeforeExpire.ok) {
      assert.equal(blockedBeforeExpire.code, '23505');
    }

    sim.resetTelemetry();
    const expiredEvent = {
      id: 'evt_expired_001',
      object: 'event',
      type: 'checkout.session.expired',
      data: {
        object: {
          id: 'cs_test_expired_001',
          object: 'checkout.session',
          status: 'expired',
          payment_status: 'unpaid',
          metadata: {
            kcn_booking_id: expiredBookingId,
            kcn_slot_id: slotId,
            kcn_parent_id: parentId,
            kcn_coach_id: coachId,
          },
        } satisfies Partial<Stripe.Checkout.Session>,
      },
    };

    const res1 = await POST(buildSignedWebhookRequest(expiredEvent));
    assert.equal(res1.status, 200);
    const json1 = (await res1.json()) as {
      received: boolean;
      expiredHandled: boolean;
      cancelled: boolean;
    };
    assert.deepEqual(json1, {
      received: true,
      expiredHandled: true,
      cancelled: true,
    });

    // pending -> cancelled 更新を確認
    assert.equal(sim.bookings.get(expiredBookingId)?.status, 'cancelled');

    // is_booked は false のまま、かつ kcn_service_slots / kcn_chat_rooms への書込ゼロ
    assert.equal(sim.slots.get(slotId)?.is_booked, false);
    assert.equal(
      sim.tableMutations.some((m) => m.table === 'kcn_service_slots'),
      false,
      'expired 側で枠フラグ（kcn_service_slots）を操作しないこと'
    );
    assert.equal(
      sim.tableMutations.some((m) => m.table === 'kcn_chat_rooms'),
      false,
      'expired 側でチャットルーム（kcn_chat_rooms）を操作しないこと'
    );
    assert.equal(refundCalls, 0, 'expired 側で返金APIを呼ばないこと');
    assert.equal(mailTransportCalls, 0, 'expired 側でメール送信を行わないこと');

    // ACT-01 の部分一意制約（有効予約の slot_id 一意）から外れ、同一 slot_id が再び予約可能になること
    const rebookId = '10000000-0000-4000-8000-000000000002';
    const rebookRes = sim.insertBookingWithAct01Constraint(
      makeSimBooking({
        id: rebookId,
        slot_id: slotId,
        parent_id: '40000000-0000-4000-8000-000000000099',
        coach_id: coachId,
        status: 'pending',
      })
    );
    assert.equal(
      rebookRes.ok,
      true,
      'cancelled 遷移後は ACT-01 部分一意制約から外れ、同一枠が再予約可能になること'
    );
    console.log(
      'PASS [1]: checkout.session.expired で pending 予約が cancelled になり、枠未操作・返金/メール/チャット不干渉のまま再予約可能になること'
    );

    // -------------------------------------------------------------------------
    // 2. 冪等性: pending 以外のステータス（cancelled / confirmed / completion_reported / completed）は変更しないこと
    // -------------------------------------------------------------------------
    // 2-a. 同一 expired イベント再送（既に cancelled）
    const resDup = await POST(buildSignedWebhookRequest(expiredEvent));
    assert.equal(resDup.status, 200);
    const jsonDup = (await resDup.json()) as {
      received: boolean;
      expiredHandled: boolean;
      cancelled: boolean;
    };
    assert.deepEqual(jsonDup, {
      received: true,
      expiredHandled: true,
      cancelled: false,
    });
    assert.equal(sim.bookings.get(expiredBookingId)?.status, 'cancelled');

    // 2-b. confirmed / completion_reported / completed は expired 受信でも絶対に変更されない
    const immutableStatuses: BookingStatus[] = [
      'confirmed',
      'completion_reported',
      'completed',
    ];
    for (let i = 0; i < immutableStatuses.length; i += 1) {
      const st = immutableStatuses[i];
      const bid = `10000000-0000-4000-8000-00000000001${i}`;
      const sid = `30000000-0000-4000-8000-00000000001${i}`;
      const ins = sim.insertBookingWithAct01Constraint(
        makeSimBooking({ id: bid, slot_id: sid, status: st })
      );
      assert.equal(ins.ok, true);

      const resImmutable = await POST(
        buildSignedWebhookRequest({
          id: `evt_expired_immutable_${i}`,
          object: 'event',
          type: 'checkout.session.expired',
          data: {
            object: {
              id: `cs_test_immutable_${i}`,
              object: 'checkout.session',
              metadata: { kcn_booking_id: bid },
            },
          },
        })
      );
      assert.equal(resImmutable.status, 200);
      const bodyImmutable = (await resImmutable.json()) as { cancelled: boolean };
      assert.equal(bodyImmutable.cancelled, false);
      assert.equal(
        sim.bookings.get(bid)?.status,
        st,
        `status='${st}' の予約は checkout.session.expired で変更されてはならない`
      );
    }
    console.log(
      'PASS [2]: 冪等性検証（cancelled 再送・confirmed / completion_reported / completed 不変）'
    );

    // -------------------------------------------------------------------------
    // 3. metadata に kcn_booking_id が無い（または空白のみ）場合はDB更新せず 200 を返すこと
    // -------------------------------------------------------------------------
    sim.resetTelemetry();
    const resNoMeta = await POST(
      buildSignedWebhookRequest({
        id: 'evt_expired_nometa',
        object: 'event',
        type: 'checkout.session.expired',
        data: {
          object: {
            id: 'cs_test_nometa',
            object: 'checkout.session',
            metadata: { kcn_booking_id: '   ' },
          },
        },
      })
    );
    assert.equal(resNoMeta.status, 200);
    assert.deepEqual(await resNoMeta.json(), {
      received: true,
      expiredHandled: false,
      cancelled: false,
    });
    assert.equal(sim.getDbRequestsCount(), 0);
    console.log('PASS [3]: metadata.kcn_booking_id 未設定・空白時はDBアクセスなしで安全に200応答');

    // -------------------------------------------------------------------------
    // 4. 署名検証および両 Webhook Secret（STRIPE_WEBHOOK_SECRET / STRIPE_CONNECT_WEBHOOK_SECRET）受け入れ維持
    // -------------------------------------------------------------------------
    const resMissingSig = await POST(
      new NextRequest('http://localhost/api/kcn/webhooks/stripe', {
        method: 'POST',
        body: '{}',
      })
    );
    assert.equal(resMissingSig.status, 400);

    const resInvalidSig = await POST(
      new NextRequest('http://localhost/api/kcn/webhooks/stripe', {
        method: 'POST',
        headers: { 'stripe-signature': 't=1700000000,v1=deadbeef' },
        body: '{}',
      })
    );
    assert.equal(resInvalidSig.status, 400);

    const connectSignedBookingId = '10000000-0000-4000-8000-000000000020';
    sim.insertBookingWithAct01Constraint(
      makeSimBooking({
        id: connectSignedBookingId,
        slot_id: '30000000-0000-4000-8000-000000000020',
        status: 'pending',
      })
    );
    const resConnectSecret = await POST(
      buildSignedWebhookRequest(
        {
          id: 'evt_expired_connect_secret',
          object: 'event',
          type: 'checkout.session.expired',
          data: {
            object: {
              id: 'cs_test_connect_secret',
              object: 'checkout.session',
              metadata: { kcn_booking_id: connectSignedBookingId },
            },
          },
        },
        TEST_WEBHOOK_SECRET_CONNECT
      )
    );
    assert.equal(resConnectSecret.status, 200);
    assert.equal(sim.bookings.get(connectSignedBookingId)?.status, 'cancelled');
    console.log('PASS [4]: 署名検証（未指定/不正400）および両 Webhook Secret 受け入れ維持');

    // -------------------------------------------------------------------------
    // 5. DB障害時は 200 で握り潰さず 500 を返して Stripe 再送対象にすること
    // -------------------------------------------------------------------------
    const dbErrBookingId = '10000000-0000-4000-8000-000000000030';
    sim.insertBookingWithAct01Constraint(
      makeSimBooking({
        id: dbErrBookingId,
        slot_id: '30000000-0000-4000-8000-000000000030',
        status: 'pending',
      })
    );
    sim.setNextBookingPatchError({
      code: '57014',
      message: 'canceling statement due to statement timeout',
    });
    const resDbErr = await POST(
      buildSignedWebhookRequest({
        id: 'evt_expired_db_err',
        object: 'event',
        type: 'checkout.session.expired',
        data: {
          object: {
            id: 'cs_test_db_err',
            object: 'checkout.session',
            metadata: { kcn_booking_id: dbErrBookingId },
          },
        },
      })
    );
    assert.equal(resDbErr.status, 500);
    assert.equal(sim.bookings.get(dbErrBookingId)?.status, 'pending');
    console.log('PASS [5]: DB一時障害時は500を返しStripe自動リトライを保証');

    // -------------------------------------------------------------------------
    // 6. 回帰確認: 再予約された pending 予約が checkout.session.completed で confirmed ＆ is_booked=true になること
    // -------------------------------------------------------------------------
    const resCompleted = await POST(
      buildSignedWebhookRequest({
        id: 'evt_completed_rebook',
        object: 'event',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_test_completed_rebook',
            object: 'checkout.session',
            payment_status: 'paid',
            payment_intent: 'pi_test_rebook_007',
            metadata: {
              kcn_booking_id: rebookId,
              kcn_slot_id: slotId,
              kcn_parent_id: '40000000-0000-4000-8000-000000000099',
              kcn_coach_id: coachId,
            },
          },
        },
      })
    );
    assert.equal(resCompleted.status, 200);
    assert.equal(sim.bookings.get(rebookId)?.status, 'confirmed');
    assert.equal(sim.bookings.get(rebookId)?.stripe_payment_intent_id, 'pi_test_rebook_007');
    assert.equal(sim.slots.get(slotId)?.is_booked, true);
    console.log('PASS [6]: 期限切れ解放枠への再予約が checkout.session.completed で正常に確定・is_booked=true 化');

    assert.equal(refundCalls, 0);
    assert.equal(mailTransportCalls, 0);
    console.log('\nALL TESTS PASSED: task-20261203-007 checkout.session.expired verification');
  } finally {
    globalThis.fetch = originalFetch;
    stripe.refunds.create = originalRefundCreate;
    nodemailer.createTransport = originalCreateTransport;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
