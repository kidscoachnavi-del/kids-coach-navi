import { createAdminClient } from '@/lib/supabase/admin';
import {
  isDeliverableNotificationEmail,
  sendKcnMail,
} from '@/lib/kcn-email';
import { sendLinePushMessage } from '@/lib/kcn-line-messaging';

/**
 * 同一チャットルームで相手方が未読のまま連続送信されたメッセージに対する通知抑制クールダウン（30分）
 */
export const CHAT_NOTIFICATION_COOLDOWN_MS = 30 * 60 * 1000;

export interface ShouldSuppressChatNotificationInput {
  /** 今回投稿したメッセージ以外に、同一送信者ロールからの未読メッセージが既に存在するか */
  hasPriorUnreadFromSender: boolean;
  /** kcn_chat_rooms に記録された当該受信者への最終通知日時（ISO文字列） */
  lastNotifiedAt?: string | null;
  /** マイグレーション未適用環境向けのフォールバック：既存の未読メッセージの最新作成日時（ISO文字列） */
  latestPriorUnreadCreatedAt?: string | null;
  /** 現在時刻（テスト注入用） */
  nowMs?: number;
}

/**
 * チャット新着通知の乱発防止判定
 * - 受信者側に未読メッセージが残っていない場合（初回送信または既読化後の返信）は通知する。
 * - 受信者側に同一送信者からの未読メッセージが既に残っている場合は、前回通知（または直近未読作成）から
 *   30分以内の連続投稿に対する通知を抑制する。30分経過後に再度フォロー連絡があった場合は再通知する。
 */
export function shouldSuppressChatNotification({
  hasPriorUnreadFromSender,
  lastNotifiedAt,
  latestPriorUnreadCreatedAt,
  nowMs = Date.now(),
}: ShouldSuppressChatNotificationInput): boolean {
  if (!hasPriorUnreadFromSender) {
    return false;
  }

  const parsedLastNotified = lastNotifiedAt
    ? Date.parse(lastNotifiedAt)
    : Number.NaN;
  const parsedPriorUnread = latestPriorUnreadCreatedAt
    ? Date.parse(latestPriorUnreadCreatedAt)
    : Number.NaN;

  const referenceMs = Number.isFinite(parsedLastNotified)
    ? parsedLastNotified
    : parsedPriorUnread;

  if (!Number.isFinite(referenceMs)) {
    return false;
  }

  return nowMs - referenceMs < CHAT_NOTIFICATION_COOLDOWN_MS;
}

export interface ChatNewMessageNotificationMailAndLineContent {
  emailSubject: string;
  emailText: string;
  lineText: string;
  chatUrl: string;
}

/**
 * チャット新着通知のメール件名・メール本文・LINE文面を生成する
 * ※ プライバシー・安全保護のため、チャットメッセージ本文（全文・抜粋とも）は一切含めない。
 */
export function buildChatNewMessageNotificationContent(params: {
  senderRole: 'parent' | 'coach';
  senderDisplayName: string;
  recipientDisplayName: string;
  appOrigin: string;
  roomTargetId: string;
}): ChatNewMessageNotificationMailAndLineContent {
  const {
    senderRole,
    senderDisplayName,
    recipientDisplayName,
    appOrigin,
    roomTargetId,
  } = params;

  const normalizedOrigin = appOrigin.replace(/\/+$/, '');
  const recipientRole: 'parent' | 'coach' =
    senderRole === 'coach' ? 'parent' : 'coach';

  const senderLabel =
    senderRole === 'coach'
      ? `${senderDisplayName} コーチ`
      : `${senderDisplayName} 様`;
  const recipientGreeting =
    recipientRole === 'coach'
      ? `${recipientDisplayName} コーチ`
      : `${recipientDisplayName} 様`;

  const chatUrl =
    recipientRole === 'coach'
      ? `${normalizedOrigin}/chat?room=${encodeURIComponent(roomTargetId)}&role=coach`
      : `${normalizedOrigin}/chat?room=${encodeURIComponent(roomTargetId)}`;

  const loginHint =
    recipientRole === 'coach'
      ? '※未ログインの場合は、ログイン画面の「LINEでログイン」または「メールリンク」からログインしてご確認ください。'
      : '※未ログインの場合は、ログイン画面の「メールリンク」または「パスワード」からログインしてご確認ください。';

  const emailSubject = `【キッズコーチナビ】新着メッセージが届きました（${senderLabel}）`;

  const emailText = [
    recipientGreeting,
    '',
    'キッズコーチナビの専用チャットに新しいメッセージが届きました。',
    '',
    '━━━━━━━━━━━━━━━━━━━━━━',
    `送信者：${senderLabel}`,
    '━━━━━━━━━━━━━━━━━━━━━━',
    '※安全および個人情報保護のため、メッセージ本文はメール内に記載しておりません。以下の専用チャットURLより内容をご確認ください。',
    '',
    '▼ 専用チャットを開く',
    chatUrl,
    '',
    loginHint,
    '',
    '--',
    'キッズコーチナビ運営事務局（SWIM PARTNERS）',
    normalizedOrigin,
  ].join('\n');

  const lineText = [
    '【キッズコーチナビ】新着メッセージが届きました',
    '',
    `${senderLabel}から専用チャットに新しいメッセージが届いています。`,
    '以下のリンクより内容をご確認ください。',
    '',
    chatUrl,
  ].join('\n');

  return {
    emailSubject,
    emailText,
    lineText,
    chatUrl,
  };
}

interface RecipientUserLookupRow {
  id: string;
  name: string | null;
  email: string | null;
  line_user_id?: string | null;
}

async function fetchUserWithLineFallback(
  supabase: ReturnType<typeof createAdminClient>,
  userId: string
): Promise<RecipientUserLookupRow | null> {
  const withLine = await supabase
    .from('kcn_users')
    .select('id, name, email, line_user_id')
    .eq('id', userId)
    .maybeSingle();

  if (!withLine.error) {
    return (withLine.data as RecipientUserLookupRow | null) || null;
  }

  const withoutLine = await supabase
    .from('kcn_users')
    .select('id, name, email')
    .eq('id', userId)
    .maybeSingle();

  return (withoutLine.data as RecipientUserLookupRow | null) || null;
}

async function fetchRoomLastNotifiedAt(
  supabase: ReturnType<typeof createAdminClient>,
  roomId: string,
  recipientRole: 'parent' | 'coach'
): Promise<string | null> {
  const column =
    recipientRole === 'coach'
      ? 'last_notified_coach_at'
      : 'last_notified_parent_at';

  const { data, error } = await supabase
    .from('kcn_chat_rooms')
    .select(column)
    .eq('id', roomId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  const record = data as Record<string, unknown>;
  return typeof record[column] === 'string' ? (record[column] as string) : null;
}

async function updateRoomLastNotifiedAtBestEffort(
  supabase: ReturnType<typeof createAdminClient>,
  roomId: string,
  recipientRole: 'parent' | 'coach',
  notifiedIso: string
): Promise<void> {
  const column =
    recipientRole === 'coach'
      ? 'last_notified_coach_at'
      : 'last_notified_parent_at';

  const { error } = await supabase
    .from('kcn_chat_rooms')
    .update({ [column]: notifiedIso })
    .eq('id', roomId);

  if (error) {
    // マイグレーション未適用時は kcn_chat_messages ベースの未読判定へフォールバックするため警告に留める
    console.info(
      '[KCN Chat Notify] last_notified 更新スキップ（マイグレーション未適用または一時エラー）:',
      error.message
    );
  }
}

export interface NotifyChatMessageRecipientParams {
  supabase: ReturnType<typeof createAdminClient>;
  roomId: string;
  parentId: string;
  coachId: string;
  senderRole: 'parent' | 'coach';
  createdMessageId: string;
  preferredBookingId?: string | null;
  appOrigin?: string;
  nowMs?: number;
}

export interface NotifyChatMessageRecipientResult {
  suppressed: boolean;
  emailSent: boolean;
  lineSent: boolean;
}

/**
 * チャットメッセージ投稿成功後に相手方（コーチ⇔保護者）へメール・LINE push 通知をベストエフォートで送信する
 */
export async function notifyChatMessageRecipient(
  params: NotifyChatMessageRecipientParams
): Promise<NotifyChatMessageRecipientResult> {
  const {
    supabase,
    roomId,
    parentId,
    coachId,
    senderRole,
    createdMessageId,
    preferredBookingId,
    nowMs = Date.now(),
  } = params;

  try {
    const recipientRole: 'parent' | 'coach' =
      senderRole === 'coach' ? 'parent' : 'coach';
    const senderUserId = senderRole === 'coach' ? coachId : parentId;
    const recipientUserId = recipientRole === 'coach' ? coachId : parentId;

    // 1. 同一ルーム内の既存の未読メッセージ有無＋最終通知時刻を取得し、連続送信の乱発を抑制する
    const [priorUnreadRes, lastNotifiedAt] = await Promise.all([
      supabase
        .from('kcn_chat_messages')
        .select('id, created_at')
        .eq('room_id', roomId)
        .eq('sender_role', senderRole)
        .eq('is_read', false)
        .neq('id', createdMessageId)
        .order('created_at', { ascending: false })
        .limit(1),
      fetchRoomLastNotifiedAt(supabase, roomId, recipientRole),
    ]);

    const priorUnreadRows = Array.isArray(priorUnreadRes.data)
      ? priorUnreadRes.data
      : [];
    const hasPriorUnreadFromSender = priorUnreadRows.length > 0;
    const latestPriorUnreadCreatedAt =
      priorUnreadRows[0]?.created_at ?? null;

    if (
      shouldSuppressChatNotification({
        hasPriorUnreadFromSender,
        lastNotifiedAt,
        latestPriorUnreadCreatedAt,
        nowMs,
      })
    ) {
      return { suppressed: true, emailSent: false, lineSent: false };
    }

    // 2. 送信者表示名・受信者連絡先（メール / line_user_id）を取得
    const [senderUser, recipientUser, coachProfileRes] = await Promise.all([
      fetchUserWithLineFallback(supabase, senderUserId),
      fetchUserWithLineFallback(supabase, recipientUserId),
      supabase
        .from('kcn_coach_profiles')
        .select('display_name')
        .eq('id', coachId)
        .maybeSingle(),
    ]);

    const coachDisplayName =
      coachProfileRes.data?.display_name?.trim() ||
      (senderRole === 'coach'
        ? senderUser?.name?.trim()
        : recipientUser?.name?.trim()) ||
      '担当コーチ';

    const parentDisplayName =
      (senderRole === 'parent'
        ? senderUser?.name?.trim()
        : recipientUser?.name?.trim()) || '保護者';

    const senderDisplayName =
      senderRole === 'coach' ? coachDisplayName : parentDisplayName;
    const recipientDisplayName =
      recipientRole === 'coach' ? coachDisplayName : parentDisplayName;

    let recipientEmail = recipientUser?.email?.trim() || '';
    if (!isDeliverableNotificationEmail(recipientEmail)) {
      const authLookup = await supabase.auth.admin
        .getUserById(recipientUserId)
        .catch(() => ({ data: null }));
      const candidateAuthEmail = authLookup.data?.user?.email?.trim() || '';
      recipientEmail = isDeliverableNotificationEmail(candidateAuthEmail)
        ? candidateAuthEmail
        : '';
    }

    const recipientLineUserId = recipientUser?.line_user_id?.trim() || '';

    const appOrigin = (
      params.appOrigin ||
      process.env.NEXT_PUBLIC_APP_URL ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      'https://kids-coach-navi.com'
    ).replace(/\/+$/, '');

    const roomTargetId = preferredBookingId?.trim() || roomId;

    const content = buildChatNewMessageNotificationContent({
      senderRole,
      senderDisplayName,
      recipientDisplayName,
      appOrigin,
      roomTargetId,
    });

    // 3. メール通知 ＋ LINE push 通知を並列・ベストエフォートで実行
    const [emailOutcome, lineOutcome] = await Promise.all([
      recipientEmail
        ? sendKcnMail({
            to: recipientEmail,
            subject: content.emailSubject,
            text: content.emailText,
          })
        : Promise.resolve(false),
      recipientLineUserId
        ? sendLinePushMessage({
            to: recipientLineUserId,
            text: content.lineText,
          })
        : Promise.resolve({ sent: false, skipped: true }),
    ]);

    const emailSent = Boolean(emailOutcome);
    const lineSent = Boolean(lineOutcome.sent);

    if (emailSent || lineSent) {
      await updateRoomLastNotifiedAtBestEffort(
        supabase,
        roomId,
        recipientRole,
        new Date(nowMs).toISOString()
      );
    }

    return {
      suppressed: false,
      emailSent,
      lineSent,
    };
  } catch (error) {
    console.error('[KCN Chat Notify] 新着通知処理エラー（ベストエフォート継続）:', error);
    return {
      suppressed: false,
      emailSent: false,
      lineSent: false,
    };
  }
}
