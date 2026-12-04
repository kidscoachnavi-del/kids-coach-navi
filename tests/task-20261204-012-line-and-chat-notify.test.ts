import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import nodemailer from 'nodemailer';
import {
  buildChatNewMessageNotificationContent,
  CHAT_NOTIFICATION_COOLDOWN_MS,
  notifyChatMessageRecipient,
  shouldSuppressChatNotification,
} from '../src/lib/kcn-chat-notifications';
import { isDeliverableNotificationEmail } from '../src/lib/kcn-email';
import {
  LINE_MESSAGING_PUSH_URL,
  sendLinePushMessage,
} from '../src/lib/kcn-line-messaging';
import {
  buildSyntheticLineAuthEmail,
  decodeSignedLineOAuthState,
  isLineLoginConfigured,
  LINE_AUTHORIZE_URL,
  LINE_DEFAULT_CALLBACK_URL,
  LINE_OAUTH_STATE_COOKIE,
  LINE_PROFILE_URL,
  LINE_TOKEN_URL,
  LINE_VERIFY_ID_TOKEN_URL,
  resolveLineCallbackUrl,
} from '../src/lib/kcn-line-auth';
import { createAdminClient } from '../src/lib/supabase/admin';

const ROOT = path.resolve(__dirname, '..');
const MOCK_SUPABASE_URL = 'https://mock-supabase-012.local';

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

interface SimKcnUser {
  id: string;
  role: 'parent' | 'coach' | 'admin';
  name: string;
  email: string | null;
  line_user_id: string | null;
}

interface SimAuthUser {
  id: string;
  email: string;
  user_metadata: Record<string, unknown>;
}

interface SimChatMessage {
  id: string;
  room_id: string;
  booking_id: string | null;
  sender_id: string;
  sender_role: 'parent' | 'coach';
  message: string;
  is_read: boolean;
  created_at: string;
}

function createTask012Simulator() {
  const kcnUsers = new Map<string, SimKcnUser>();
  const authUsers = new Map<string, SimAuthUser>();
  const coachProfiles = new Map<string, { id: string; display_name: string }>();
  const chatRooms = new Map<
    string,
    {
      id: string;
      parent_id: string;
      coach_id: string;
      deleted_by_role: string | null;
      deleted_at: string | null;
      is_suspended: boolean;
      suspended_reason: string | null;
      last_notified_parent_at: string | null;
      last_notified_coach_at: string | null;
    }
  >();
  const chatMessages: SimChatMessage[] = [];
  const linePushPayloads: Array<{
    authHeader: string;
    to: string;
    text: string;
  }> = [];

  let linePushShouldFail = false;
  let userSeq = 0;

  // LINE OAuth モック設定
  let mockLineTokenResponse: {
    status: number;
    body: Record<string, unknown>;
  } = {
    status: 200,
    body: {
      access_token: 'line_access_token_test',
      id_token: 'line_id_token_test',
    },
  };
  let mockLineProfileResponse: {
    status: number;
    body: Record<string, unknown>;
  } = {
    status: 200,
    body: {
      userId: 'U_line_default',
      displayName: 'LINE テストコーチ',
      pictureUrl: 'https://profile.line-scdn.net/test',
    },
  };
  let mockLineVerifyResponse: {
    status: number;
    body: Record<string, unknown>;
  } = {
    status: 200,
    body: {
      sub: 'U_line_default',
      name: 'LINE テストコーチ',
      email: 'coach@example.com',
    },
  };

  function jsonRes(payload: unknown, status = 200): Response {
    return new Response(JSON.stringify(payload), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }

  function parseFilterVal(raw: string | null, prefix: string): string | null {
    if (!raw || !raw.startsWith(prefix)) return null;
    return raw.slice(prefix.length);
  }

  const fetchImpl: typeof globalThis.fetch = async (input, init) => {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    // 1. LINE Messaging API Push モック
    if (rawUrl === LINE_MESSAGING_PUSH_URL) {
      if (linePushShouldFail) {
        return jsonRes({ message: 'Internal LINE Error' }, 500);
      }
      const headers = new Headers(init?.headers);
      const parsed = JSON.parse(String(init?.body || '{}')) as {
        to: string;
        messages: Array<{ type: string; text: string }>;
      };
      linePushPayloads.push({
        authHeader: headers.get('authorization') || '',
        to: parsed.to,
        text: parsed.messages?.[0]?.text || '',
      });
      return jsonRes({}, 200);
    }

    // 2. LINE OAuth API モック
    if (rawUrl === LINE_TOKEN_URL) {
      return jsonRes(mockLineTokenResponse.body, mockLineTokenResponse.status);
    }
    if (rawUrl === LINE_PROFILE_URL) {
      return jsonRes(
        mockLineProfileResponse.body,
        mockLineProfileResponse.status
      );
    }
    if (rawUrl === LINE_VERIFY_ID_TOKEN_URL) {
      return jsonRes(
        mockLineVerifyResponse.body,
        mockLineVerifyResponse.status
      );
    }

    const url = new URL(rawUrl);
    if (url.origin !== MOCK_SUPABASE_URL) {
      throw new Error(`Unexpected external fetch in unit test: ${rawUrl}`);
    }

    const method = (init?.method || 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const wantsSingle = (headers.get('accept') || '').includes(
      'application/vnd.pgrst.object+json'
    );
    const prefer = headers.get('prefer') || '';
    const bodyText = typeof init?.body === 'string' ? init.body : '';
    const parsedBody = bodyText
      ? (JSON.parse(bodyText) as Record<string, unknown>)
      : null;

    // 3. Supabase Auth GoTrue Admin / Verify エンドポイントモック
    if (url.pathname.startsWith('/auth/v1/')) {
      const authPath = url.pathname.replace(/^\/auth\/v1/, '');

      if (authPath === '/admin/users' && method === 'GET') {
        return jsonRes({
          users: Array.from(authUsers.values()).map((u) => ({
            id: u.id,
            aud: 'authenticated',
            role: 'authenticated',
            email: u.email,
            user_metadata: u.user_metadata,
            app_metadata: {},
            created_at: new Date().toISOString(),
          })),
          aud: 'authenticated',
        });
      }

      if (authPath === '/admin/users' && method === 'POST' && parsedBody) {
        const email = String(parsedBody.email || '').toLowerCase();
        const dup = Array.from(authUsers.values()).find(
          (u) => u.email.toLowerCase() === email
        );
        if (dup) {
          return jsonRes(
            { msg: 'A user with this email address has already been registered' },
            422
          );
        }
        userSeq += 1;
        const id = `80000000-0000-4000-8000-${String(userSeq).padStart(12, '0')}`;
        const created: SimAuthUser = {
          id,
          email: String(parsedBody.email || ''),
          user_metadata:
            (parsedBody.user_metadata as Record<string, unknown>) || {},
        };
        authUsers.set(id, created);
        return jsonRes({
          id: created.id,
          aud: 'authenticated',
          role: 'authenticated',
          email: created.email,
          user_metadata: created.user_metadata,
          app_metadata: {},
          created_at: new Date().toISOString(),
        });
      }

      const userByIdMatch = authPath.match(/^\/admin\/users\/([^/]+)$/);
      if (userByIdMatch) {
        const uid = decodeURIComponent(userByIdMatch[1]);
        const target = authUsers.get(uid);
        if (!target) {
          return jsonRes({ msg: 'User not found' }, 404);
        }
        if (method === 'PUT' && parsedBody) {
          if (typeof parsedBody.email === 'string') {
            target.email = parsedBody.email;
          }
          authUsers.set(uid, target);
        }
        return jsonRes({
          id: target.id,
          aud: 'authenticated',
          role: 'authenticated',
          email: target.email,
          user_metadata: target.user_metadata,
          app_metadata: {},
          created_at: new Date().toISOString(),
        });
      }

      if (authPath === '/admin/generate_link' && method === 'POST' && parsedBody) {
        const email = String(parsedBody.email || '').toLowerCase();
        const found = Array.from(authUsers.values()).find(
          (u) => u.email.toLowerCase() === email
        );
        if (!found) {
          return jsonRes({ msg: 'User not found' }, 404);
        }
        const tokenHash = `th_${found.id}`;
        return jsonRes({
          id: found.id,
          aud: 'authenticated',
          role: 'authenticated',
          email: found.email,
          user_metadata: found.user_metadata,
          app_metadata: {},
          created_at: new Date().toISOString(),
          action_link: `${MOCK_SUPABASE_URL}/auth/v1/verify?token=${tokenHash}&type=magiclink`,
          email_otp: '123456',
          hashed_token: tokenHash,
          redirect_to: MOCK_SUPABASE_URL,
          verification_type: 'magiclink',
        });
      }

      if (authPath === '/verify' && method === 'POST' && parsedBody) {
        const tokenHash = String(parsedBody.token_hash || '');
        const uid = tokenHash.replace(/^th_/, '');
        const found = authUsers.get(uid);
        if (!found) {
          return jsonRes({ msg: 'Invalid OTP token' }, 400);
        }
        return jsonRes({
          access_token: `sb_access_${found.id}`,
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          refresh_token: `sb_refresh_${found.id}`,
          user: {
            id: found.id,
            aud: 'authenticated',
            role: 'authenticated',
            email: found.email,
            user_metadata: found.user_metadata,
            app_metadata: {},
            created_at: new Date().toISOString(),
          },
        });
      }

      throw new Error(`Unhandled GoTrue mock call: ${method} ${authPath}`);
    }

    // 4. PostgREST テーブルモック
    const table = url.pathname.replace(/^\/rest\/v1\//, '');

    if (table === 'kcn_users') {
      if (method === 'GET') {
        const idEq = parseFilterVal(url.searchParams.get('id'), 'eq.');
        const lineEq = parseFilterVal(
          url.searchParams.get('line_user_id'),
          'eq.'
        );
        const emailIlike = parseFilterVal(
          url.searchParams.get('email'),
          'ilike.'
        );

        const rows = Array.from(kcnUsers.values()).filter((u) => {
          if (idEq !== null && u.id !== idEq) return false;
          if (lineEq !== null && u.line_user_id !== lineEq) return false;
          if (
            emailIlike !== null &&
            (u.email || '').toLowerCase() !== emailIlike.toLowerCase()
          ) {
            return false;
          }
          return true;
        });

        return jsonRes(wantsSingle ? rows[0] ?? null : rows, 200);
      }

      if (method === 'POST' && parsedBody) {
        const lineId =
          typeof parsedBody.line_user_id === 'string'
            ? parsedBody.line_user_id
            : null;
        if (lineId) {
          const dupLine = Array.from(kcnUsers.values()).find(
            (u) => u.line_user_id === lineId
          );
          if (dupLine) {
            return jsonRes(
              { code: '23505', message: 'duplicate line_user_id' },
              409
            );
          }
        }
        const row: SimKcnUser = {
          id: String(parsedBody.id),
          role: (parsedBody.role as SimKcnUser['role']) || 'coach',
          name: String(parsedBody.name || ''),
          email:
            typeof parsedBody.email === 'string' ? parsedBody.email : null,
          line_user_id: lineId,
        };
        kcnUsers.set(row.id, row);
        return jsonRes(wantsSingle ? row : [row], 201);
      }

      if (method === 'PATCH' && parsedBody) {
        const idEq = parseFilterVal(url.searchParams.get('id'), 'eq.');
        const updated: SimKcnUser[] = [];
        for (const u of kcnUsers.values()) {
          if (idEq !== null && u.id !== idEq) continue;
          const merged: SimKcnUser = {
            ...u,
            ...(parsedBody as Partial<SimKcnUser>),
          };
          kcnUsers.set(u.id, merged);
          updated.push(merged);
        }
        return prefer.includes('return=representation')
          ? jsonRes(wantsSingle ? updated[0] ?? null : updated, 200)
          : new Response(null, { status: 204 });
      }
    }

    if (table === 'kcn_coach_profiles' && method === 'GET') {
      const idEq = parseFilterVal(url.searchParams.get('id'), 'eq.');
      const matched = Array.from(coachProfiles.values()).filter(
        (c) => idEq === null || c.id === idEq
      );
      return jsonRes(wantsSingle ? matched[0] ?? null : matched, 200);
    }

    if (table === 'kcn_chat_rooms') {
      const idEq = parseFilterVal(url.searchParams.get('id'), 'eq.');
      if (method === 'GET') {
        const matched = Array.from(chatRooms.values()).filter(
          (r) => idEq === null || r.id === idEq
        );
        return jsonRes(wantsSingle ? matched[0] ?? null : matched, 200);
      }
      if (method === 'PATCH' && parsedBody) {
        for (const r of chatRooms.values()) {
          if (idEq !== null && r.id !== idEq) continue;
          chatRooms.set(r.id, {
            ...r,
            ...(parsedBody as Partial<typeof r>),
          });
        }
        return new Response(null, { status: 204 });
      }
    }

    if (table === 'kcn_chat_messages') {
      if (method === 'GET') {
        const roomEq = parseFilterVal(url.searchParams.get('room_id'), 'eq.');
        const senderEq = parseFilterVal(
          url.searchParams.get('sender_role'),
          'eq.'
        );
        const isReadEq = parseFilterVal(url.searchParams.get('is_read'), 'eq.');
        const idNeq = parseFilterVal(url.searchParams.get('id'), 'neq.');

        const filtered = chatMessages
          .filter((m) => {
            if (roomEq !== null && m.room_id !== roomEq) return false;
            if (senderEq !== null && m.sender_role !== senderEq) return false;
            if (isReadEq !== null && String(m.is_read) !== isReadEq)
              return false;
            if (idNeq !== null && m.id === idNeq) return false;
            return true;
          })
          .sort((a, b) => b.created_at.localeCompare(a.created_at));

        const limit = Number(url.searchParams.get('limit') || '0');
        const sliced = limit > 0 ? filtered.slice(0, limit) : filtered;
        return jsonRes(sliced, 200);
      }
    }

    throw new Error(`Unhandled PostgREST mock call: ${method} ${url.pathname}${url.search}`);
  };

  return {
    kcnUsers,
    authUsers,
    coachProfiles,
    chatRooms,
    chatMessages,
    linePushPayloads,
    setLinePushShouldFail(val: boolean) {
      linePushShouldFail = val;
    },
    setMockLineToken(status: number, body: Record<string, unknown>) {
      mockLineTokenResponse = { status, body };
    },
    setMockLineProfile(status: number, body: Record<string, unknown>) {
      mockLineProfileResponse = { status, body };
    },
    setMockLineVerify(status: number, body: Record<string, unknown>) {
      mockLineVerifyResponse = { status, body };
    },
    fetchImpl,
  };
}

async function main() {
  console.log(
    '=== task-20261204-012: Chat New Message Notifications + LINE Login Verification ===\n'
  );

  const originalFetch = globalThis.fetch;
  const originalCreateTransport = nodemailer.createTransport.bind(nodemailer);

  process.env.NEXT_PUBLIC_APP_URL = 'https://kids-coach-navi.com';
  process.env.NEXT_PUBLIC_SITE_URL = 'https://kids-coach-navi.com';
  process.env.NEXT_PUBLIC_SUPABASE_URL = MOCK_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon_test_key_012';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service_role_test_key_012';
  process.env.SMTP_HOST = 'smtp.example.com';
  process.env.SMTP_PORT = '465';
  process.env.SMTP_USER = 'notify@example.com';
  process.env.SMTP_PASS = 'smtp_secret_012';

  const sentMails: Array<{ to: string; subject: string; text: string }> = [];
  let smtpShouldFail = false;

  nodemailer.createTransport = (() => ({
    sendMail: async (mailOpts: {
      to: string;
      subject: string;
      text: string;
    }) => {
      if (smtpShouldFail) {
        throw new Error('Simulated SMTP connection failure');
      }
      sentMails.push({
        to: mailOpts.to,
        subject: mailOpts.subject,
        text: mailOpts.text,
      });
      return { messageId: `msg-${sentMails.length}` };
    },
  })) as unknown as typeof nodemailer.createTransport;

  const sim = createTask012Simulator();
  globalThis.fetch = sim.fetchImpl;

  try {
    // =========================================================================
    // 1. 単体ロジック検証：メール配送可否・文面秘匿・30分未読クールダウン抑制判定
    // =========================================================================
    {
      const synthetic = buildSyntheticLineAuthEmail('U1234567890abcdef');
      assert.ok(synthetic.endsWith('.invalid'));
      assert.equal(isDeliverableNotificationEmail(synthetic), false);
      assert.equal(isDeliverableNotificationEmail(''), false);
      assert.equal(isDeliverableNotificationEmail(null), false);
      assert.equal(
        isDeliverableNotificationEmail('coach@example.com'),
        true
      );

      const secretChatBody =
        '明日は世田谷区民プールの南側ベンチ前に14:50集合でお願いします！';
      const contentForCoach = buildChatNewMessageNotificationContent({
        senderRole: 'parent',
        senderDisplayName: '佐藤 花子',
        recipientDisplayName: '山田 健太',
        appOrigin: 'https://kids-coach-navi.com',
        roomTargetId: 'booking-uuid-001',
      });
      assert.ok(
        contentForCoach.emailSubject.startsWith(
          '【キッズコーチナビ】新着メッセージが届きました'
        )
      );
      assert.ok(contentForCoach.emailText.includes('佐藤 花子 様'));
      assert.ok(
        contentForCoach.emailText.includes(
          'https://kids-coach-navi.com/chat?room=booking-uuid-001&role=coach'
        )
      );
      assert.equal(
        contentForCoach.emailText.includes(secretChatBody),
        false,
        'メール本文にチャット本文を含めてはならない'
      );
      assert.equal(
        contentForCoach.lineText.includes(secretChatBody),
        false,
        'LINE push 文面にチャット本文を含めてはならない'
      );

      const baseMs = Date.parse('2026-12-04T10:00:00.000Z');
      // 未読なし → 抑制しない
      assert.equal(
        shouldSuppressChatNotification({
          hasPriorUnreadFromSender: false,
          lastNotifiedAt: '2026-12-04T09:59:00.000Z',
          nowMs: baseMs,
        }),
        false
      );
      // 未読あり＆前回通知10分前 → 抑制する
      assert.equal(
        shouldSuppressChatNotification({
          hasPriorUnreadFromSender: true,
          lastNotifiedAt: new Date(baseMs - 10 * 60 * 1000).toISOString(),
          nowMs: baseMs,
        }),
        true
      );
      // 未読あり＆前回通知31分前 → 抑制せず再通知する
      assert.equal(
        shouldSuppressChatNotification({
          hasPriorUnreadFromSender: true,
          lastNotifiedAt: new Date(
            baseMs - CHAT_NOTIFICATION_COOLDOWN_MS - 60_000
          ).toISOString(),
          nowMs: baseMs,
        }),
        false
      );

      console.log(
        'PASS [1]: チャット通知文面（本文非掲載・送信者名・URL）および未読30分クールダウン単体検証'
      );
    }

    // =========================================================================
    // 2. 機能A 結合検証：保護者⇔コーチ通知（メール＋LINE push）・env未設定スキップ・連続未読抑制・ベストエフォート
    // =========================================================================
    {
      const roomId = '11111111-1111-4111-8111-111111111111';
      const bookingId = '22222222-2222-4222-8222-222222222222';
      const parentId = '33333333-3333-4333-8333-333333333333';
      const coachId = '44444444-4444-4444-8444-444444444444';

      sim.kcnUsers.set(parentId, {
        id: parentId,
        role: 'parent',
        name: '田中 美咲',
        email: 'parent@example.com',
        line_user_id: null,
      });
      sim.kcnUsers.set(coachId, {
        id: coachId,
        role: 'coach',
        name: '鈴木 一郎',
        email: 'coach@example.com',
        line_user_id: 'U_coach_line_999',
      });
      sim.coachProfiles.set(coachId, {
        id: coachId,
        display_name: '鈴木 一郎',
      });
      sim.chatRooms.set(roomId, {
        id: roomId,
        parent_id: parentId,
        coach_id: coachId,
        deleted_by_role: null,
        deleted_at: null,
        is_suspended: false,
        suspended_reason: null,
        last_notified_parent_at: null,
        last_notified_coach_at: null,
      });

      const supabase = createAdminClient();
      const t0 = Date.parse('2026-12-04T12:00:00.000Z');

      // 2-a. LINE_MESSAGING_CHANNEL_ACCESS_TOKEN 設定時：保護者→コーチ送信でメール＋LINE push 両方送信
      process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN = 'line_msg_token_012';
      sentMails.length = 0;
      sim.linePushPayloads.length = 0;

      const msg1: SimChatMessage = {
        id: '55555555-5555-4555-8555-000000000001',
        room_id: roomId,
        booking_id: bookingId,
        sender_id: parentId,
        sender_role: 'parent',
        message: '秘密の相談内容ABC123',
        is_read: false,
        created_at: new Date(t0).toISOString(),
      };
      sim.chatMessages.push(msg1);

      const resNotify1 = await notifyChatMessageRecipient({
        supabase,
        roomId,
        parentId,
        coachId,
        senderRole: 'parent',
        createdMessageId: msg1.id,
        preferredBookingId: bookingId,
        appOrigin: 'https://kids-coach-navi.com',
        nowMs: t0,
      });

      assert.deepEqual(resNotify1, {
        suppressed: false,
        emailSent: true,
        lineSent: true,
      });
      assert.equal(sentMails.length, 1);
      assert.equal(sentMails[0].to, 'coach@example.com');
      assert.ok(
        sentMails[0].subject.includes('【キッズコーチナビ】新着メッセージが届きました')
      );
      assert.ok(sentMails[0].text.includes('田中 美咲 様'));
      assert.equal(sentMails[0].text.includes('秘密の相談内容ABC123'), false);
      assert.equal(sim.linePushPayloads.length, 1);
      assert.equal(sim.linePushPayloads[0].to, 'U_coach_line_999');
      assert.equal(
        sim.linePushPayloads[0].authHeader,
        'Bearer line_msg_token_012'
      );
      assert.ok(
        sim.linePushPayloads[0].text.includes(
          `https://kids-coach-navi.com/chat?room=${bookingId}&role=coach`
        )
      );
      assert.equal(
        sim.linePushPayloads[0].text.includes('秘密の相談内容ABC123'),
        false
      );

      // 2-b. 同一ルームで未読のまま2分後に2通目を送信 → 乱発防止で抑制されること
      const msg2: SimChatMessage = {
        id: '55555555-5555-4555-8555-000000000002',
        room_id: roomId,
        booking_id: bookingId,
        sender_id: parentId,
        sender_role: 'parent',
        message: '追記メッセージです',
        is_read: false,
        created_at: new Date(t0 + 2 * 60 * 1000).toISOString(),
      };
      sim.chatMessages.push(msg2);

      const resNotify2 = await notifyChatMessageRecipient({
        supabase,
        roomId,
        parentId,
        coachId,
        senderRole: 'parent',
        createdMessageId: msg2.id,
        preferredBookingId: bookingId,
        appOrigin: 'https://kids-coach-navi.com',
        nowMs: t0 + 2 * 60 * 1000,
      });
      assert.equal(resNotify2.suppressed, true);
      assert.equal(sentMails.length, 1, '抑制時はメール追加送信なし');
      assert.equal(sim.linePushPayloads.length, 1, '抑制時はLINE追加送信なし');

      // 2-c. コーチが既読にした後の3通目 → 再び通知が送られること
      msg1.is_read = true;
      msg2.is_read = true;
      const msg3: SimChatMessage = {
        id: '55555555-5555-4555-8555-000000000003',
        room_id: roomId,
        booking_id: bookingId,
        sender_id: parentId,
        sender_role: 'parent',
        message: '既読後の返信です',
        is_read: false,
        created_at: new Date(t0 + 5 * 60 * 1000).toISOString(),
      };
      sim.chatMessages.push(msg3);

      const resNotify3 = await notifyChatMessageRecipient({
        supabase,
        roomId,
        parentId,
        coachId,
        senderRole: 'parent',
        createdMessageId: msg3.id,
        preferredBookingId: bookingId,
        appOrigin: 'https://kids-coach-navi.com',
        nowMs: t0 + 5 * 60 * 1000,
      });
      assert.equal(resNotify3.suppressed, false);
      assert.equal(resNotify3.emailSent, true);
      assert.equal(resNotify3.lineSent, true);
      assert.equal(sentMails.length, 2);
      assert.equal(sim.linePushPayloads.length, 2);

      // 2-d. LINE_MESSAGING_CHANNEL_ACCESS_TOKEN 未設定時はエラーにせず安全にスキップ
      delete process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN;
      const skippedLine = await sendLinePushMessage({
        to: 'U_coach_line_999',
        text: 'テスト',
      });
      assert.deepEqual(skippedLine, { sent: false, skipped: true });

      // 2-e. SMTP失敗＋LINE API 500 発生時も例外を投げずベストエフォートで完了すること
      process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN = 'line_msg_token_012';
      smtpShouldFail = true;
      sim.setLinePushShouldFail(true);
      msg3.is_read = true;

      const msg4: SimChatMessage = {
        id: '55555555-5555-4555-8555-000000000004',
        room_id: roomId,
        booking_id: bookingId,
        sender_id: parentId,
        sender_role: 'parent',
        message: '障害時テスト',
        is_read: false,
        created_at: new Date(t0 + 10 * 60 * 1000).toISOString(),
      };
      sim.chatMessages.push(msg4);

      const resFailSafe = await notifyChatMessageRecipient({
        supabase,
        roomId,
        parentId,
        coachId,
        senderRole: 'parent',
        createdMessageId: msg4.id,
        preferredBookingId: bookingId,
        appOrigin: 'https://kids-coach-navi.com',
        nowMs: t0 + 10 * 60 * 1000,
      });
      assert.deepEqual(resFailSafe, {
        suppressed: false,
        emailSent: false,
        lineSent: false,
      });

      smtpShouldFail = false;
      sim.setLinePushShouldFail(false);

      console.log(
        'PASS [2]: 機能A 結合検証（メール＋LINE push・未読連続抑制・既読後再開・env未設定スキップ・障害時ベストエフォート）'
      );
    }

    // =========================================================================
    // 3. 機能B 検証：LINE ログイン（認可開始・state検証・line_user_id照合・メール一致紐付け・メールなし新規作成）
    // =========================================================================
    {
      const { GET: startGet } = await import('../src/app/api/auth/line/route');
      const { GET: callbackGet } = await import(
        '../src/app/api/auth/line/callback/route'
      );

      // 3-a. env 未設定時は isLineLoginConfigured() === false かつ /login へ安全リダイレクト
      delete process.env.LINE_LOGIN_CHANNEL_ID;
      delete process.env.LINE_LOGIN_CHANNEL_SECRET;
      assert.equal(isLineLoginConfigured(), false);

      const unavailRes = await startGet(
        new NextRequest('https://kids-coach-navi.com/api/auth/line')
      );
      assert.equal(unavailRes.status, 307);
      assert.equal(
        unavailRes.headers.get('location'),
        'https://kids-coach-navi.com/login?error=line_unavailable'
      );

      // 3-b. env 設定時の認可開始：コールバックURL https://kids-coach-navi.com/api/auth/line/callback と state Cookie 発行
      process.env.LINE_LOGIN_CHANNEL_ID = '2000012345';
      process.env.LINE_LOGIN_CHANNEL_SECRET = 'line_channel_secret_test_012';
      assert.equal(isLineLoginConfigured(), true);
      assert.equal(
        resolveLineCallbackUrl('https://kids-coach-navi.com'),
        LINE_DEFAULT_CALLBACK_URL
      );

      const startRes = await startGet(
        new NextRequest(
          'https://kids-coach-navi.com/api/auth/line?redirectTo=%2Fcoach%2Fdashboard'
        )
      );
      assert.equal(startRes.status, 307);
      const authLocation = new URL(startRes.headers.get('location') || '');
      assert.equal(
        `${authLocation.origin}${authLocation.pathname}`,
        LINE_AUTHORIZE_URL
      );
      assert.equal(
        authLocation.searchParams.get('redirect_uri'),
        'https://kids-coach-navi.com/api/auth/line/callback'
      );
      assert.equal(authLocation.searchParams.get('client_id'), '2000012345');
      assert.equal(
        authLocation.searchParams.get('scope'),
        'profile openid email'
      );

      const stateCookie = startRes.cookies.get(LINE_OAUTH_STATE_COOKIE)?.value;
      assert.ok(stateCookie, '署名付き state Cookie がセットされること');
      const decodedState = decodeSignedLineOAuthState(
        stateCookie,
        process.env.LINE_LOGIN_CHANNEL_SECRET
      );
      assert.ok(decodedState);
      assert.equal(decodedState.state, authLocation.searchParams.get('state'));

      // 3-c. state 不一致（CSRF防御）
      const badStateRes = await callbackGet(
        new NextRequest(
          'https://kids-coach-navi.com/api/auth/line/callback?code=abc&state=wrong_state',
          {
            headers: {
              cookie: `${LINE_OAUTH_STATE_COOKIE}=${stateCookie}`,
            },
          }
        )
      );
      assert.equal(badStateRes.status, 307);
      assert.ok(
        badStateRes.headers
          .get('location')
          ?.includes('/login?error=line_state_mismatch')
      );

      // 3-d. パターン①：メール一致で既存コーチに line_user_id を自動紐付けしてセッション確立
      const existingCoachId = '70000000-0000-4000-8000-000000000001';
      sim.authUsers.set(existingCoachId, {
        id: existingCoachId,
        email: 'applied-coach@example.com',
        user_metadata: { name: '申請済 コーチ', role: 'coach' },
      });
      sim.kcnUsers.set(existingCoachId, {
        id: existingCoachId,
        role: 'coach',
        name: '申請済 コーチ',
        email: 'applied-coach@example.com',
        line_user_id: null,
      });

      sim.setMockLineProfile(200, {
        userId: 'U_coach_email_match_001',
        displayName: '申請済 コーチ(LINE)',
      });
      sim.setMockLineVerify(200, {
        sub: 'U_coach_email_match_001',
        name: '申請済 コーチ(LINE)',
        email: 'APPLIED-COACH@example.com',
      });

      const cbEmailMatchRes = await callbackGet(
        new NextRequest(
          `https://kids-coach-navi.com/api/auth/line/callback?code=code_email_match&state=${decodedState.state}`,
          {
            headers: {
              cookie: `${LINE_OAUTH_STATE_COOKIE}=${stateCookie}`,
            },
          }
        )
      );
      assert.equal(cbEmailMatchRes.status, 307);
      assert.equal(
        cbEmailMatchRes.headers.get('location'),
        'https://kids-coach-navi.com/coach/dashboard'
      );
      assert.equal(
        sim.kcnUsers.get(existingCoachId)?.line_user_id,
        'U_coach_email_match_001',
        'メール一致した既存コーチに line_user_id が紐付けられること'
      );
      const setCookieHeader1 = cbEmailMatchRes.headers.get('set-cookie') || '';
      assert.ok(
        setCookieHeader1.includes('sb-') &&
          setCookieHeader1.includes('sb-remember-me=true'),
        'Supabase Auth セッション Cookie が発行されること'
      );

      // 3-e. パターン②：line_user_id 一致での2回目ログイン（メール変更・未返却でも同一ユーザーとしてログイン）
      const startRes2 = await startGet(
        new NextRequest('https://kids-coach-navi.com/api/auth/line')
      );
      const stateCookie2 = startRes2.cookies.get(LINE_OAUTH_STATE_COOKIE)?.value;
      const decodedState2 = decodeSignedLineOAuthState(
        stateCookie2,
        process.env.LINE_LOGIN_CHANNEL_SECRET
      )!;
      sim.setMockLineToken(200, {
        access_token: 'line_access_token_no_idtoken',
      });
      sim.setMockLineProfile(200, {
        userId: 'U_coach_email_match_001',
        displayName: '申請済 コーチ(LINE)',
      });

      const cbLineIdMatchRes = await callbackGet(
        new NextRequest(
          `https://kids-coach-navi.com/api/auth/line/callback?code=code_line_match&state=${decodedState2.state}`,
          {
            headers: {
              cookie: `${LINE_OAUTH_STATE_COOKIE}=${stateCookie2}`,
            },
          }
        )
      );
      assert.equal(cbLineIdMatchRes.status, 307);
      assert.equal(
        cbLineIdMatchRes.headers.get('location'),
        'https://kids-coach-navi.com/coach/dashboard'
      );

      // 3-f. パターン③：メール未取得の新規 LINE ユーザーでも userId 主キーで新規作成＆ログイン成立
      const startRes3 = await startGet(
        new NextRequest('https://kids-coach-navi.com/api/auth/line')
      );
      const stateCookie3 = startRes3.cookies.get(LINE_OAUTH_STATE_COOKIE)?.value;
      const decodedState3 = decodeSignedLineOAuthState(
        stateCookie3,
        process.env.LINE_LOGIN_CHANNEL_SECRET
      )!;
      sim.setMockLineToken(200, {
        access_token: 'line_access_token_brand_new_no_email',
      });
      sim.setMockLineProfile(200, {
        userId: 'U_brand_new_no_email_777',
        displayName: 'メール未設定 新規コーチ',
      });

      const cbNoEmailNewRes = await callbackGet(
        new NextRequest(
          `https://kids-coach-navi.com/api/auth/line/callback?code=code_new_no_email&state=${decodedState3.state}`,
          {
            headers: {
              cookie: `${LINE_OAUTH_STATE_COOKIE}=${stateCookie3}`,
            },
          }
        )
      );
      assert.equal(cbNoEmailNewRes.status, 307);
      assert.equal(
        cbNoEmailNewRes.headers.get('location'),
        'https://kids-coach-navi.com/coach/dashboard'
      );

      const createdNoEmailUser = Array.from(sim.kcnUsers.values()).find(
        (u) => u.line_user_id === 'U_brand_new_no_email_777'
      );
      assert.ok(
        createdNoEmailUser,
        'メール未取得でも kcn_users が新規作成されること'
      );
      assert.equal(createdNoEmailUser.email, null);
      assert.equal(createdNoEmailUser.role, 'coach');

      // 3-g. invalid_scope 発生時は 1 回だけ email スコープを外して自動リトライすること
      const startRes4 = await startGet(
        new NextRequest('https://kids-coach-navi.com/api/auth/line')
      );
      const stateCookie4 = startRes4.cookies.get(LINE_OAUTH_STATE_COOKIE)?.value;
      const decodedState4 = decodeSignedLineOAuthState(
        stateCookie4,
        process.env.LINE_LOGIN_CHANNEL_SECRET
      )!;
      const retryScopeRes = await callbackGet(
        new NextRequest(
          `https://kids-coach-navi.com/api/auth/line/callback?error=invalid_scope&state=${decodedState4.state}`,
          {
            headers: {
              cookie: `${LINE_OAUTH_STATE_COOKIE}=${stateCookie4}`,
            },
          }
        )
      );
      assert.equal(retryScopeRes.status, 307);
      const retryLoc = new URL(retryScopeRes.headers.get('location') || '');
      assert.equal(retryLoc.searchParams.get('scope'), 'profile openid');

      console.log(
        'PASS [3]: 機能B 結合検証（認可URL・state検証・メール一致紐付け・line_user_id再ログイン・メール未取得userId新規作成・invalid_scope自動フォールバック）'
      );
    }

    // =========================================================================
    // 4. 静的検査：.env.example・ログインUI・マイグレーション・既存Webhook無変更確認
    // =========================================================================
    {
      const envExample = readRepoFile('.env.example');
      for (const envName of [
        'LINE_LOGIN_CHANNEL_ID',
        'LINE_LOGIN_CHANNEL_SECRET',
        'LINE_MESSAGING_CHANNEL_ACCESS_TOKEN',
        'LINE_OPERATOR_USER_ID',
      ]) {
        const regex = new RegExp(`^${envName}=\\s*$`, 'm');
        assert.ok(
          regex.test(envExample),
          `.env.example に空値の ${envName}= が定義されていること`
        );
      }

      const lineBtnSrc = readRepoFile(
        'src/components/auth/LineLoginButton.tsx'
      );
      assert.ok(
        lineBtnSrc.includes('#06C755'),
        'LINEブランドカラー #06C755 が使用されていること'
      );
      assert.ok(lineBtnSrc.includes('LINEでログイン'));

      const loginClientSrc = readRepoFile(
        'src/components/auth/LoginFormClient.tsx'
      );
      const lineIdx = loginClientSrc.indexOf('<LineLoginButton');
      const tabIdx = loginClientSrc.indexOf(
        "onClick={() => setLoginMode('magic_link')}"
      );
      assert.ok(
        lineIdx > 0 && tabIdx > lineIdx,
        'LINEでログインボタンが既存タブの上部に配置されていること'
      );
      assert.ok(
        loginClientSrc.includes('{lineLoginEnabled && ('),
        'env 未設定時は LINEでログイン領域が非表示であること'
      );

      const chatMessagesRouteSrc = readRepoFile(
        'src/app/api/kcn/chat/messages/route.ts'
      );
      assert.ok(
        chatMessagesRouteSrc.includes('notifyChatMessageRecipient('),
        'チャット投稿APIから新着通知処理が呼び出されていること'
      );

      const migrationSql = readRepoFile(
        'supabase/migrations/20261204000002_add_line_auth_and_chat_notifications.sql'
      );
      assert.ok(migrationSql.includes('ADD COLUMN IF NOT EXISTS line_user_id TEXT'));
      assert.ok(migrationSql.includes('UNIQUE (line_user_id)'));
      assert.ok(migrationSql.includes('ALTER COLUMN email DROP NOT NULL'));
      assert.ok(migrationSql.includes('last_notified_parent_at'));
      assert.ok(migrationSql.includes('last_notified_coach_at'));

      const stripeWebhookSrc = readRepoFile(
        'src/app/api/kcn/webhooks/stripe/route.ts'
      );
      assert.ok(
        stripeWebhookSrc.includes('sendBookingConfirmedNotifications'),
        '既存の予約確定時 保護者・コーチ向け確認メール処理が維持されていること'
      );
      assert.equal(
        stripeWebhookSrc.includes('LINE_OPERATOR_USER_ID'),
        false,
        '仕様変更により Stripe Webhook に運営通知は追加しないこと'
      );

      console.log(
        'PASS [4]: .env.example・UI配置（#06C755 / タブ上部 / env未設定非表示）・マイグレーション・Stripe Webhook無変更確認'
      );
    }

    console.log(
      '\nALL TESTS PASSED: task-20261204-012 verification suite completed!'
    );
  } finally {
    globalThis.fetch = originalFetch;
    nodemailer.createTransport = originalCreateTransport;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
