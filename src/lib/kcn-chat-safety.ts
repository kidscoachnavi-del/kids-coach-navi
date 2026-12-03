/**
 * 統合チャットルーム（parent_id × coach_id 単位）の24時間自動ロック・削除可否・安全通報カテゴリ定義
 */

export const CHAT_POST_LESSON_LOCK_HOURS = 24;
export const CHAT_POST_LESSON_LOCK_MS =
  CHAT_POST_LESSON_LOCK_HOURS * 60 * 60 * 1000;

export type SafetyReportCategory =
  | 'external_contact'
  | 'safety_rule_violation'
  | 'inappropriate_behavior'
  | 'no_show_or_trouble'
  | 'other';

export const SAFETY_REPORT_CATEGORIES: ReadonlyArray<{
  value: SafetyReportCategory;
  label: string;
  description: string;
}> = [
  {
    value: 'external_contact',
    label: '外部連絡先への誘導・直接取引の打診',
    description: 'LINE・SNSの交換、プラットフォーム外での直接決済・送金の提案など',
  },
  {
    value: 'safety_rule_violation',
    label: '安全ルール違反（密室・自宅訪問・車同乗・着替え同行等）',
    description: '保護者不在での実施要求、自宅・個室・車への誘導など',
  },
  {
    value: 'inappropriate_behavior',
    label: '不適切な言動・ハラスメント',
    description: '暴言、威圧的な態度、不快または不適切なメッセージ・指導行為など',
  },
  {
    value: 'no_show_or_trouble',
    label: '無断欠席・連絡不通・当日トラブル',
    description: 'レッスン当日の無断キャンセル、著しい遅刻、約束事項の不履行など',
  },
  {
    value: 'other',
    label: 'その他の安全上の懸念',
    description: '上記以外の安全・運営上の確認が必要な事象',
  },
];

const SAFETY_REPORT_CATEGORY_SET = new Set<string>(
  SAFETY_REPORT_CATEGORIES.map((c) => c.value)
);

export function isValidSafetyReportCategory(
  value: unknown
): value is SafetyReportCategory {
  return typeof value === 'string' && SAFETY_REPORT_CATEGORY_SET.has(value);
}

export function getSafetyReportCategoryLabel(category: string): string {
  const matched = SAFETY_REPORT_CATEGORIES.find((c) => c.value === category);
  return matched ? matched.label : 'その他の安全上の懸念';
}

export type ChatLockReason = 'active' | 'deleted' | 'suspended' | 'locked_24h';

export interface IntegratedRoomBookingInput {
  status: string;
  slotEndTime?: string | null;
  createdAt?: string | null;
}

export interface EvaluateIntegratedRoomChatStateParams {
  bookings: IntegratedRoomBookingInput[];
  deletedByRole?: 'parent' | 'coach' | null;
  deletedAt?: string | null;
  isSuspended?: boolean;
  suspendedReason?: string | null;
  hasOpenSafetyReport?: boolean;
  now?: Date;
}

export interface IntegratedRoomChatState {
  isWritable: boolean;
  reason: ChatLockReason;
  lockMessage: string | null;
  canDelete: boolean;
  deleteBlockReason: string | null;
  hasUpcomingBooking: boolean;
  hasWithin24hBooking: boolean;
  latestWritableUntil: string | null;
}

const UPCOMING_OR_ACTIVE_STATUSES = new Set<string>([
  'pending',
  'confirmed',
  'completion_reported',
]);

/**
 * 保護者×コーチの統合ルーム単位で、送信可否（一時停止／削除／進行中または終了後24h以内／24h超過ロック）と
 * ルーム削除可否を判定する。
 */
export function evaluateIntegratedRoomChatState({
  bookings,
  deletedByRole = null,
  deletedAt = null,
  isSuspended = false,
  hasOpenSafetyReport = false,
  now = new Date(),
}: EvaluateIntegratedRoomChatStateParams): IntegratedRoomChatState {
  const nowMs = now.getTime();
  const deletedAtMs = deletedAt ? Date.parse(deletedAt) : Number.NaN;
  let hasUpcomingBooking = false;
  let hasWithin24hBooking = false;
  let hasBookingCreatedAfterDeletion = false;
  let maxWritableUntilMs: number | null = null;

  for (const booking of bookings) {
    if (UPCOMING_OR_ACTIVE_STATUSES.has(booking.status)) {
      hasUpcomingBooking = true;
      if (Number.isFinite(deletedAtMs) && booking.createdAt) {
        const createdMs = Date.parse(booking.createdAt);
        if (Number.isFinite(createdMs) && createdMs > deletedAtMs) {
          hasBookingCreatedAfterDeletion = true;
        }
      }
    }

    if (booking.status === 'cancelled') {
      continue;
    }

    if (booking.slotEndTime) {
      const endMs = Date.parse(booking.slotEndTime);
      if (Number.isFinite(endMs)) {
        const writableUntilMs = endMs + CHAT_POST_LESSON_LOCK_MS;
        if (maxWritableUntilMs === null || writableUntilMs > maxWritableUntilMs) {
          maxWritableUntilMs = writableUntilMs;
        }
        if (writableUntilMs > nowMs) {
          hasWithin24hBooking = true;
        }
      }
    }
  }

  // 削除後に新しい進行中予約が作成された場合は自動的にチャット利用を再開する（Webhook側の復帰処理と二重防御）
  const effectiveDeletedByRole =
    deletedByRole && hasBookingCreatedAfterDeletion ? null : deletedByRole;

  const latestWritableUntil =
    maxWritableUntilMs !== null ? new Date(maxWritableUntilMs).toISOString() : null;

  const canDelete =
    !isSuspended && !hasOpenSafetyReport && !hasUpcomingBooking && !effectiveDeletedByRole;

  let deleteBlockReason: string | null = null;
  if (isSuspended || hasOpenSafetyReport) {
    deleteBlockReason =
      '安全確認・証拠保全のため、通報対応中または一時停止中のチャットは削除できません。';
  } else if (hasUpcomingBooking) {
    deleteBlockReason =
      '予定中・確認保留中の予約があるため削除できません（連絡遮断・不正防止）。';
  }

  if (isSuspended) {
    return {
      isWritable: false,
      reason: 'suspended',
      lockMessage:
        '安全通報を受け付けたため、このチャットは一時停止中です。運営事務局による確認が完了するまでメッセージの送信はできません。',
      canDelete,
      deleteBlockReason,
      hasUpcomingBooking,
      hasWithin24hBooking,
      latestWritableUntil,
    };
  }

  if (effectiveDeletedByRole === 'coach' || effectiveDeletedByRole === 'parent') {
    return {
      isWritable: false,
      reason: 'deleted',
      lockMessage:
        effectiveDeletedByRole === 'coach'
          ? 'コーチがチャットを削除したため、新規メッセージは送信できません。'
          : '生徒・保護者がチャットを削除したため、新規メッセージは送信できません。',
      canDelete,
      deleteBlockReason,
      hasUpcomingBooking,
      hasWithin24hBooking,
      latestWritableUntil,
    };
  }

  if (hasUpcomingBooking || hasWithin24hBooking) {
    return {
      isWritable: true,
      reason: 'active',
      lockMessage: null,
      canDelete,
      deleteBlockReason,
      hasUpcomingBooking,
      hasWithin24hBooking,
      latestWritableUntil,
    };
  }

  return {
    isWritable: false,
    reason: 'locked_24h',
    lockMessage:
      'レッスン終了から24時間を経過したため、安全保護のためメッセージ送信を自動ロックしました（履歴の閲覧は可能です）。次回レッスンをご予約いただくと、同じルームで再度やり取りできるようになります。',
    canDelete,
    deleteBlockReason,
    hasUpcomingBooking,
    hasWithin24hBooking,
    latestWritableUntil,
  };
}
