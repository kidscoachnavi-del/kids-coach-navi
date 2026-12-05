// キッズコーチナビ データベース型定義 & マーケットプレイス共通型

export type UserRole = 'parent' | 'coach' | 'admin';

export interface User {
  id: string;
  role: UserRole;
  email: string | null;
  line_user_id?: string | null;
  phone?: string;
  name: string;
  created_at: string;
}

export type CoachReviewStatus =
  | 'awaiting_photos'
  | 'pending_review'
  | 'approved'
  | 'rejected';

export type CoachApplicationStatus =
  | 'draft'
  | 'awaiting_photos'
  | 'pending_review'
  | 'approved'
  | 'rejected';

export interface CoachApplication {
  id: string;
  coach_id: string;
  application_number: string | null;
  display_name: string;
  title: string;
  bio: string;
  avatar_url: string | null;
  compliance_selfie_path: string | null;
  selfie_captured_at: string | null;
  sport_categories: string[];
  target_areas: string[];
  coaching_experience_years: string | null;
  qualifications: string[] | null;
  qualification_other: string | null;
  status: CoachApplicationStatus;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  rejection_reason?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export type CoachConnectStatus =
  | 'not_started'
  | 'onboarding'
  | 'active'
  | 'restricted';

export type BookingPayoutMethod = 'stripe_connect' | 'manual_bank';

export interface CoachProfile {
  id: string;
  display_name: string;
  title: string;
  avatar_url: string | null;
  bio: string;
  stripe_account_id?: string | null;
  stripe_payouts_enabled: boolean;
  connect_status?: CoachConnectStatus;
  avg_rating: number;
  total_completed_lessons: number;
  application_number?: string | null;
  coaching_experience_years?: string | null;
  qualifications?: string[] | null;
  qualification_other?: string | null;
  review_status?: CoachReviewStatus;
  rejection_reason?: string | null;
  created_at: string;
}

export interface Service {
  id: string;
  coach_id: string;
  title: string;
  sport_category: string;
  target_areas: string[];
  price: number; // 最低5,000円以上（税込）
  duration_minutes: number; // デフォルト60分
  target_ages: string;
  description: string;
  requirements?: string;
  is_published: boolean;
  created_at: string;
  // リレーション用（任意）
  coach?: CoachProfile;
}

export interface ServiceSlot {
  id: string;
  service_id: string;
  coach_id: string;
  start_time: string; // ISO 8601
  end_time: string; // ISO 8601
  is_booked: boolean;
  service?: Service;
}

export type BookingStatus =
  | 'pending'
  | 'confirmed'
  | 'completion_reported'
  | 'completed'
  | 'cancelled';

/** レッスン終了時刻を過ぎているかを判定し、実施前のフライング完了報告を防ぐ */
export function canReportLessonCompletion(lessonEndTime?: string): boolean {
  if (!lessonEndTime) return false;
  const endMs = new Date(lessonEndTime).getTime();
  if (Number.isNaN(endMs)) return false;
  return Date.now() >= endMs;
}

export interface Booking {
  id: string;
  service_id: string;
  slot_id: string;
  parent_id: string;
  coach_id: string;
  status: BookingStatus;
  total_amount: number;
  platform_fee: number; // 25% (SWIM PARTNERS)
  coach_payout: number; // 75% (コーチ受取)
  stripe_payment_intent_id?: string | null;
  stripe_transfer_id?: string | null;
  transfer_created_at?: string | null;
  transfer_attempted_at?: string | null;
  transfer_error?: string | null;
  payout_method?: BookingPayoutMethod | null;
  stripe_transfer_reversal_id?: string | null;
  reversal_manual_required?: boolean;
  reversal_error?: string | null;
  stripe_refund_id?: string | null;
  refunded_at?: string | null;
  completion_reported_at?: string | null;
  completed_at?: string | null;
  student_name?: string;
  student_age?: string;
  notes?: string;
  created_at: string;
  service?: Service;
  slot?: ServiceSlot;
  coach?: CoachProfile;
  parent?: User;
}

export interface ChatMessage {
  id: string;
  booking_id: string;
  sender_id: string;
  sender_name?: string;
  sender_role?: 'parent' | 'coach';
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface Review {
  id: string;
  booking_id: string;
  coach_id: string;
  parent_id: string;
  rating: number;
  comment?: string;
  created_at: string;
}

// -------------------------------------------------------------
// 中抜き防止（プラットフォーム外直接取引防止）バリデーション
// -------------------------------------------------------------
export interface DisintermediationCheckResult {
  hasViolation: boolean;
  reason?: string;
  detectedWord?: string;
  maskedMessage: string;
}

export function validateChatMessage(text: string): DisintermediationCheckResult {
  let masked = text;
  let hasViolation = false;
  let reason = '';
  let detectedWord = '';

  // 1. 電話番号（日本の一般的なフォーマット、数字の羅列10〜11桁）
  const phoneRegex = /(0\d{1,4}[-\s]?\d{1,4}[-\s]?\d{4})|(\b0[789]0\d{8}\b)/g;
  if (phoneRegex.test(text)) {
    hasViolation = true;
    reason = '電話番号と思われる文字列が検出されました。安全のため個人情報の直接交換は禁止されています。';
    masked = masked.replace(phoneRegex, '【電話番号非表示】');
    detectedWord = '電話番号';
  }

  // 2. メールアドレス
  const emailRegex = /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g;
  if (emailRegex.test(text)) {
    hasViolation = true;
    reason = 'メールアドレスが検出されました。メッセージはプラットフォーム内の専用チャットをご利用ください。';
    masked = masked.replace(emailRegex, '【メールアドレス非表示】');
    detectedWord = 'メールアドレス';
  }

  // 3. LINE ID / 外部SNS・連絡先交換への誘導
  const lineRegex =
    /(line\s*id|ライン\s*id|ID\s*[:：]\s*[a-zA-Z0-9._-]{4,}|LINE教えて|ライン交換|instagram|インスタ|dmして|dmください|dmで|twitter|xのdm|カカオ|kakao|discord|ディスコード|telegram|テレグラム|tiktok|ティックトック|zoom|ズーム|skype|スカイプ|facetime|whatsapp|メッセンジャー|messenger|qrコード|id教えて|連絡先教えて|アカウント教えて)/gi;
  if (lineRegex.test(masked)) {
    hasViolation = true;
    reason = '外部SNSやLINE等への誘導が検出されました。トラブル防止および安全管理のため禁止されています。';
    masked = masked.replace(lineRegex, '【外部連絡先非表示】');
    detectedWord = 'LINE・外部SNS誘導';
  }

  // メールアドレス以外の SNS ハンドル表記（例: @coach_name）
  const handleRegex = /(^|\s)(@[a-zA-Z0-9._]{3,})\b/g;
  if (handleRegex.test(masked)) {
    hasViolation = true;
    reason = '外部SNSアカウントIDと思われる表記が検出されました。連絡先交換は禁止されています。';
    masked = masked.replace(handleRegex, '$1【外部連絡先非表示】');
    detectedWord = 'SNSアカウント表記';
  }

  // 4. 直接取引・直接金銭授受のNGワード（全該当語を大小文字非依存でマスク）
  const ngWords = [
    '直接取引', '直接振込', '手渡し', '個人間', '現金で', '直接会って',
    '手数料引いて', '安くします', '口座番号', 'paypay', 'ペイペイ', '銀行振込'
  ];
  for (const word of ngWords) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'gi');
    if (regex.test(masked)) {
      hasViolation = true;
      if (!reason) {
        reason = `直接金銭授受や中抜きを示唆する語句（「${word}」）が検出されました。全レッスンはプラットフォーム内のStripe決済をご利用ください。`;
        detectedWord = word;
      }
      masked = masked.replace(regex, '【規約禁止ワード】');
    }
  }

  // 5. 子ども安全ルール抵触ワード（自宅・車同乗・密室・保護者不在・着替え同行など・全該当語をマスク）
  const safetyViolationWords = [
    '自宅に呼',
    '自宅へ',
    '家に来て',
    '家に呼',
    '家まで送',
    '車に乗せ',
    '車で送',
    '送迎します',
    '二人きりで',
    '2人きりで',
    '保護者なし',
    '親御さんなし',
    '親なしで',
    '秘密に',
    '内緒で',
    '着替えを手伝',
    'トイレについて',
    '個室で',
  ];
  for (const word of safetyViolationWords) {
    if (masked.includes(word)) {
      hasViolation = true;
      if (!reason) {
        reason = `お子さまの安全ルール（保護者同伴・自宅や車内への立ち入り禁止・密室禁止等）に抵触するおそれのある表現（「${word}」）が検出されました。`;
        detectedWord = word;
      }
      masked = masked.replaceAll(word, '【安全規約警告ワード】');
    }
  }

  return {
    hasViolation,
    reason,
    detectedWord,
    maskedMessage: masked,
  };
}

// チャット利用可否判定（削除済またはレッスン終了24時間超過で自動ロック）
export function isChatActive(
  lessonEndTime: string,
  deletedBy?: 'parent' | 'coach' | null
): { isActive: boolean; deletedBy: 'parent' | 'coach' | null } {
  if (deletedBy) {
    return { isActive: false, deletedBy };
  }
  if (lessonEndTime) {
    const endMs = Date.parse(lessonEndTime);
    if (Number.isFinite(endMs) && endMs + 24 * 60 * 60 * 1000 <= Date.now()) {
      return { isActive: false, deletedBy: null };
    }
  }
  return { isActive: true, deletedBy: null };
}
