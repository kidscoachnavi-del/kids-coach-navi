import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  BookingPayoutMethod,
  BookingStatus,
  CoachConnectStatus,
  CoachReviewStatus,
} from '@/types/kids-coach-db';

export const CONNECT_STATUS_LABELS: Record<CoachConnectStatus, string> = {
  not_started: '未登録',
  onboarding: '手続き中',
  active: '有効',
  restricted: '要対応',
};

export interface StripeAccountStatusFields {
  charges_enabled?: boolean | null;
  payouts_enabled?: boolean | null;
  details_submitted?: boolean | null;
  requirements?: {
    disabled_reason?: string | null;
  } | null;
}

export interface ConnectCoachRecord {
  id: string;
  display_name: string;
  review_status: CoachReviewStatus;
  stripe_account_id: string | null;
  stripe_payouts_enabled: boolean;
  connect_status: CoachConnectStatus;
  total_completed_lessons: number;
}

export interface ConnectBookingRecord {
  id: string;
  coach_id: string;
  parent_id: string;
  slot_id: string;
  status: BookingStatus;
  total_amount: number;
  platform_fee: number;
  coach_payout: number;
  stripe_payment_intent_id: string | null;
  stripe_transfer_id: string | null;
  transfer_created_at: string | null;
  transfer_attempted_at: string | null;
  transfer_error: string | null;
  payout_method: BookingPayoutMethod | null;
  stripe_transfer_reversal_id: string | null;
  reversal_manual_required: boolean;
  reversal_error: string | null;
  stripe_refund_id: string | null;
  refunded_at: string | null;
  slot_start_time?: string | null;
  slot_end_time: string | null;
}

/**
 * Stripe アカウントの charges_enabled / payouts_enabled / details_submitted から
 * connect_status (not_started / onboarding / active / restricted) を一意に導出する。
 */
export function deriveConnectStatus(
  stripeAccountId: string | null | undefined,
  account?: StripeAccountStatusFields | null
): CoachConnectStatus {
  const trimmedId = typeof stripeAccountId === 'string' ? stripeAccountId.trim() : '';
  if (!trimmedId) {
    return 'not_started';
  }
  if (!account) {
    return 'onboarding';
  }
  if (Boolean(account.charges_enabled) && Boolean(account.payouts_enabled)) {
    return 'active';
  }
  if (!account.details_submitted) {
    const disabledReason = account.requirements?.disabled_reason || '';
    if (disabledReason.startsWith('rejected.')) {
      return 'restricted';
    }
    return 'onboarding';
  }
  return 'restricted';
}

/**
 * DB行から実効 connect_status を解決する（マイグレーション適用前後の双方で安全に動作）
 */
export function resolveEffectiveConnectStatus(profile: {
  stripe_account_id?: string | null;
  stripe_payouts_enabled?: boolean | null;
  connect_status?: string | null;
} | null | undefined): CoachConnectStatus {
  const hasAccount = Boolean(
    profile?.stripe_account_id && profile.stripe_account_id.trim().length > 0
  );
  if (!hasAccount) {
    return 'not_started';
  }
  const raw = profile?.connect_status;
  if (
    raw === 'not_started' ||
    raw === 'onboarding' ||
    raw === 'active' ||
    raw === 'restricted'
  ) {
    return raw === 'not_started' ? 'onboarding' : raw;
  }
  return profile?.stripe_payouts_enabled ? 'active' : 'onboarding';
}

/**
 * 決定事項1: 空き枠の公開と予約の確定は review_status = 'approved' かつ connect_status = 'active' を条件とする
 */
export function canCoachPublishOrConfirmBooking(profile: {
  review_status?: string | null;
  stripe_account_id?: string | null;
  stripe_payouts_enabled?: boolean | null;
  connect_status?: string | null;
} | null | undefined): boolean {
  if (!profile) return false;
  return (
    profile.review_status === 'approved' &&
    resolveEffectiveConnectStatus(profile) === 'active'
  );
}

/**
 * 実装仕様A / 決定事項2・3:
 * 旧来の type='express' ではなく Stripe 推奨の controller プロパティを用いて Express 相当アカウントを構成する。
 * - stripe_dashboard.type: 'express'（Express ダッシュボード）
 * - requirement_collection: 'stripe'（ホスト型オンボーディングで本人確認・要件収集）
 * - fees.payer: 'application'（Connect 料金はプラットフォーム負担）
 * - losses.payments: 'application'（マイナス残高等の損失責任はプラットフォーム負担）
 * - payouts.schedule: { interval: 'monthly', monthly_anchor: 10 }（毎月10日口座入金）
 */
export function buildConnectedAccountCreateParams(params: {
  coachId: string;
  email?: string;
}): Stripe.AccountCreateParams {
  return {
    country: 'JP',
    ...(params.email ? { email: params.email } : {}),
    controller: {
      stripe_dashboard: { type: 'express' },
      fees: { payer: 'application' },
      losses: { payments: 'application' },
      requirement_collection: 'stripe',
    },
    capabilities: {
      card_payments: { requested: true },
      transfers: { requested: true },
    },
    settings: {
      payouts: {
        schedule: {
          interval: 'monthly',
          monthly_anchor: 10,
        },
      },
    },
    metadata: {
      kcn_coach_id: params.coachId,
    },
  };
}

export interface KcnStripeClientLike {
  accounts: {
    create(params: Stripe.AccountCreateParams): Promise<{
      id: string;
      charges_enabled?: boolean;
      payouts_enabled?: boolean;
      details_submitted?: boolean;
      requirements?: { disabled_reason?: string | null } | null;
      settings?: {
        payouts?: {
          schedule?: {
            interval?: string;
            monthly_anchor?: number;
          };
        };
      } | null;
    }>;
    retrieve(id: string): Promise<{
      id: string;
      charges_enabled?: boolean;
      payouts_enabled?: boolean;
      details_submitted?: boolean;
      requirements?: { disabled_reason?: string | null } | null;
      settings?: {
        payouts?: {
          schedule?: {
            interval?: string;
            monthly_anchor?: number;
          };
        };
      } | null;
    }>;
    update(
      id: string,
      params: Stripe.AccountUpdateParams
    ): Promise<{
      id: string;
      charges_enabled?: boolean;
      payouts_enabled?: boolean;
      details_submitted?: boolean;
      requirements?: { disabled_reason?: string | null } | null;
    }>;
  };
  accountLinks: {
    create(params: Stripe.AccountLinkCreateParams): Promise<{ url: string }>;
  };
  paymentIntents: {
    retrieve(
      id: string,
      params?: Stripe.PaymentIntentRetrieveParams
    ): Promise<{
      id: string;
      transfer_group?: string | null;
      latest_charge?:
        | string
        | {
            id: string;
            transfer_group?: string | null;
          }
        | null;
    }>;
  };
  transfers: {
    create(
      params: Stripe.TransferCreateParams,
      options?: Stripe.RequestOptions
    ): Promise<{
      id: string;
      amount: number;
      created: number;
      destination: string | Stripe.Account | null;
      transfer_group: string | null;
      source_transaction: string | Stripe.Charge | null;
    }>;
    retrieve(id: string): Promise<{
      id: string;
      amount: number;
      amount_reversed: number;
      reversed: boolean;
      reversals?: {
        data?: Array<{ id: string }>;
      };
    }>;
    list(params: Stripe.TransferListParams): Promise<{
      data: Array<{
        id: string;
        amount: number;
        amount_reversed: number;
        reversed: boolean;
        created: number;
        destination: string | Stripe.Account | null;
        metadata?: Record<string, string>;
      }>;
    }>;
    createReversal(
      id: string,
      params?: Stripe.TransferCreateReversalParams,
      options?: Stripe.RequestOptions
    ): Promise<{
      id: string;
      amount: number;
      transfer: string | Stripe.Transfer;
    }>;
  };
  refunds: {
    create(
      params: Stripe.RefundCreateParams,
      options?: Stripe.RequestOptions
    ): Promise<{
      id: string;
      status: string | null;
    }>;
  };
}

export interface KcnConnectDbAdapter {
  getCoachById(coachId: string): Promise<ConnectCoachRecord | null>;
  getCoachEmailById(coachId: string): Promise<string | null>;
  updateCoachStripeState(
    coachId: string,
    patch: {
      stripe_account_id?: string | null;
      connect_status: CoachConnectStatus;
      stripe_payouts_enabled: boolean;
    }
  ): Promise<void>;
  updateCoachByStripeAccountId(
    stripeAccountId: string,
    patch: {
      connect_status: CoachConnectStatus;
      stripe_payouts_enabled: boolean;
    }
  ): Promise<void>;
  incrementCoachCompletedLessons(coachId: string): Promise<void>;
  getBookingById(bookingId: string): Promise<ConnectBookingRecord | null>;
  getBookingByPaymentIntentId(paymentIntentId: string): Promise<ConnectBookingRecord | null>;
  markBookingCompletedIfConfirmed(bookingId: string, nowIso: string): Promise<boolean>;
  updateBookingTransferFields(
    bookingId: string,
    patch: Partial<{
      status: BookingStatus;
      stripe_transfer_id: string | null;
      transfer_created_at: string | null;
      transfer_attempted_at: string | null;
      transfer_error: string | null;
      payout_method: BookingPayoutMethod | null;
      stripe_transfer_reversal_id: string | null;
      reversal_manual_required: boolean;
      reversal_error: string | null;
      stripe_refund_id: string | null;
      refunded_at: string | null;
    }>
  ): Promise<void>;
  setSlotBooked(slotId: string, isBooked: boolean): Promise<void>;
}

function isMissingColumnError(err: { code?: string | null; message?: string | null } | null): boolean {
  if (!err) return false;
  return err.code === '42703' || err.code === 'PGRST204';
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const m = (err as { message?: unknown }).message;
    if (typeof m === 'string' && m.trim()) return m;
  }
  return '不明なStripeエラーが発生しました。';
}

/**
 * Supabase Admin Client アダプター（マイグレーション未適用時のフォールバックも内包）
 */
export function createSupabaseConnectDbAdapter(supabase: SupabaseClient): KcnConnectDbAdapter {
  return {
    async getCoachById(coachId: string) {
      const { data, error } = await supabase
        .from('kcn_coach_profiles')
        .select('*')
        .eq('id', coachId)
        .maybeSingle();

      if (error || !data) return null;
      const row = data as Record<string, unknown>;
      return {
        id: String(row.id),
        display_name: String(row.display_name || ''),
        review_status: (row.review_status as CoachReviewStatus) || 'pending_review',
        stripe_account_id:
          typeof row.stripe_account_id === 'string' && row.stripe_account_id.trim()
            ? row.stripe_account_id.trim()
            : null,
        stripe_payouts_enabled: Boolean(row.stripe_payouts_enabled),
        connect_status: resolveEffectiveConnectStatus({
          stripe_account_id:
            typeof row.stripe_account_id === 'string' ? row.stripe_account_id : null,
          stripe_payouts_enabled: Boolean(row.stripe_payouts_enabled),
          connect_status:
            typeof row.connect_status === 'string' ? row.connect_status : null,
        }),
        total_completed_lessons: Number(row.total_completed_lessons || 0),
      };
    },

    async getCoachEmailById(coachId: string) {
      const { data } = await supabase
        .from('kcn_users')
        .select('email')
        .eq('id', coachId)
        .maybeSingle();
      if (data?.email && typeof data.email === 'string' && data.email.trim()) {
        return data.email.trim();
      }
      return null;
    },

    async updateCoachStripeState(coachId, patch) {
      const payload: Record<string, unknown> = {
        connect_status: patch.connect_status,
        stripe_payouts_enabled: patch.stripe_payouts_enabled,
      };
      if (patch.stripe_account_id !== undefined) {
        payload.stripe_account_id = patch.stripe_account_id;
      }

      const first = await supabase
        .from('kcn_coach_profiles')
        .update(payload)
        .eq('id', coachId);

      if (first.error && isMissingColumnError(first.error)) {
        const legacyPayload: Record<string, unknown> = {
          stripe_payouts_enabled: patch.stripe_payouts_enabled,
        };
        if (patch.stripe_account_id !== undefined) {
          legacyPayload.stripe_account_id = patch.stripe_account_id;
        }
        await supabase
          .from('kcn_coach_profiles')
          .update(legacyPayload)
          .eq('id', coachId);
      }
    },

    async updateCoachByStripeAccountId(stripeAccountId, patch) {
      const first = await supabase
        .from('kcn_coach_profiles')
        .update({
          connect_status: patch.connect_status,
          stripe_payouts_enabled: patch.stripe_payouts_enabled,
        })
        .eq('stripe_account_id', stripeAccountId);

      if (first.error && isMissingColumnError(first.error)) {
        await supabase
          .from('kcn_coach_profiles')
          .update({
            stripe_payouts_enabled: patch.stripe_payouts_enabled,
          })
          .eq('stripe_account_id', stripeAccountId);
      }
    },

    async incrementCoachCompletedLessons(coachId: string) {
      const { data } = await supabase
        .from('kcn_coach_profiles')
        .select('total_completed_lessons')
        .eq('id', coachId)
        .maybeSingle();
      const current = Number(data?.total_completed_lessons || 0);
      await supabase
        .from('kcn_coach_profiles')
        .update({ total_completed_lessons: current + 1 })
        .eq('id', coachId);
    },

    async getBookingById(bookingId: string) {
      const { data, error } = await supabase
        .from('kcn_bookings')
        .select('*, slot:kcn_service_slots(start_time, end_time)')
        .eq('id', bookingId)
        .maybeSingle();

      if (error || !data) return null;
      return mapRawBookingRow(data as Record<string, unknown>);
    },

    async getBookingByPaymentIntentId(paymentIntentId: string) {
      const { data, error } = await supabase
        .from('kcn_bookings')
        .select('*, slot:kcn_service_slots(start_time, end_time)')
        .eq('stripe_payment_intent_id', paymentIntentId)
        .maybeSingle();

      if (error || !data) return null;
      return mapRawBookingRow(data as Record<string, unknown>);
    },

    async markBookingCompletedIfConfirmed(bookingId: string, nowIso: string) {
      const { data, error } = await supabase
        .from('kcn_bookings')
        .update({
          status: 'completed',
          completion_reported_at: nowIso,
          completed_at: nowIso,
        })
        .eq('id', bookingId)
        .eq('status', 'confirmed')
        .select('id');

      if (error) {
        throw new Error(`完了報告の保存に失敗しました: ${error.message}`);
      }
      return Array.isArray(data) && data.length > 0;
    },

    async updateBookingTransferFields(bookingId, patch) {
      const first = await supabase
        .from('kcn_bookings')
        .update(patch)
        .eq('id', bookingId);

      if (first.error && isMissingColumnError(first.error)) {
        const legacyPatch: Record<string, unknown> = {};
        if (patch.status !== undefined) legacyPatch.status = patch.status;
        if (patch.stripe_transfer_id !== undefined) {
          legacyPatch.stripe_transfer_id = patch.stripe_transfer_id;
        }
        if (Object.keys(legacyPatch).length > 0) {
          await supabase
            .from('kcn_bookings')
            .update(legacyPatch)
            .eq('id', bookingId);
        }
      }
    },

    async setSlotBooked(slotId: string, isBooked: boolean) {
      await supabase
        .from('kcn_service_slots')
        .update({ is_booked: isBooked })
        .eq('id', slotId);
    },
  };
}

function mapRawBookingRow(row: Record<string, unknown>): ConnectBookingRecord {
  const rawSlot = row.slot;
  const slotObj = Array.isArray(rawSlot) ? rawSlot[0] : rawSlot;
  const slotStartTime =
    slotObj && typeof slotObj === 'object' && 'start_time' in slotObj
      ? String((slotObj as { start_time?: unknown }).start_time || '')
      : null;
  const slotEndTime =
    slotObj && typeof slotObj === 'object' && 'end_time' in slotObj
      ? String((slotObj as { end_time?: unknown }).end_time || '')
      : null;

  return {
    id: String(row.id),
    coach_id: String(row.coach_id),
    parent_id: String(row.parent_id),
    slot_id: String(row.slot_id),
    status: (row.status as BookingStatus) || 'pending',
    total_amount: Number(row.total_amount || 0),
    platform_fee: Number(row.platform_fee || 0),
    coach_payout: Number(row.coach_payout || 0),
    stripe_payment_intent_id:
      typeof row.stripe_payment_intent_id === 'string' && row.stripe_payment_intent_id.trim()
        ? row.stripe_payment_intent_id.trim()
        : null,
    stripe_transfer_id:
      typeof row.stripe_transfer_id === 'string' && row.stripe_transfer_id.trim()
        ? row.stripe_transfer_id.trim()
        : null,
    transfer_created_at:
      typeof row.transfer_created_at === 'string' ? row.transfer_created_at : null,
    transfer_attempted_at:
      typeof row.transfer_attempted_at === 'string' ? row.transfer_attempted_at : null,
    transfer_error: typeof row.transfer_error === 'string' ? row.transfer_error : null,
    payout_method:
      row.payout_method === 'stripe_connect' || row.payout_method === 'manual_bank'
        ? row.payout_method
        : null,
    stripe_transfer_reversal_id:
      typeof row.stripe_transfer_reversal_id === 'string' && row.stripe_transfer_reversal_id.trim()
        ? row.stripe_transfer_reversal_id.trim()
        : null,
    reversal_manual_required: Boolean(row.reversal_manual_required),
    reversal_error: typeof row.reversal_error === 'string' ? row.reversal_error : null,
    stripe_refund_id:
      typeof row.stripe_refund_id === 'string' && row.stripe_refund_id.trim()
        ? row.stripe_refund_id.trim()
        : null,
    refunded_at: typeof row.refunded_at === 'string' ? row.refunded_at : null,
    slot_start_time: slotStartTime || null,
    slot_end_time: slotEndTime || null,
  };
}

/**
 * 返金時に予約枠を解放してよいか判定する（過去枠の再オープンを防止）
 */
function shouldReleaseSlotOnRefund(
  booking: ConnectBookingRecord,
  now: Date
): boolean {
  if (!booking.slot_start_time) {
    return true;
  }
  const startMs = new Date(booking.slot_start_time).getTime();
  if (Number.isNaN(startMs)) {
    return false;
  }
  return startMs > now.getTime();
}

/**
 * 実装仕様C: 管理者承認済みコーチの Stripe Connect 開始・再開（Account Link を毎回新規発行）
 */
export async function createOrResumeCoachConnectOnboarding(params: {
  coachId: string;
  emailHint?: string;
  appUrl: string;
  db: KcnConnectDbAdapter;
  stripeClient: KcnStripeClientLike;
}): Promise<
  | {
      ok: true;
      coachId: string;
      accountId: string;
      connectStatus: CoachConnectStatus;
      onboardingUrl: string;
    }
  | {
      ok: false;
      httpStatus: 403 | 404 | 500;
      error: string;
    }
> {
  const coach = await params.db.getCoachById(params.coachId);
  if (!coach) {
    return {
      ok: false,
      httpStatus: 404,
      error: 'コーチプロフィールが見つかりません。',
    };
  }

  if (coach.review_status !== 'approved') {
    return {
      ok: false,
      httpStatus: 403,
      error: '運営による審査承認後に Stripe Connect の本人確認・口座登録を開始できます。',
    };
  }

  try {
    let accountId = coach.stripe_account_id;
    let connectStatus: CoachConnectStatus = coach.connect_status;

    if (!accountId) {
      const email =
        params.emailHint?.trim() || (await params.db.getCoachEmailById(coach.id)) || undefined;
      const createdAccount = await params.stripeClient.accounts.create(
        buildConnectedAccountCreateParams({
          coachId: coach.id,
          email,
        })
      );
      accountId = createdAccount.id;
      connectStatus = deriveConnectStatus(accountId, createdAccount);
      await params.db.updateCoachStripeState(coach.id, {
        stripe_account_id: accountId,
        connect_status: connectStatus,
        stripe_payouts_enabled: Boolean(createdAccount.payouts_enabled),
      });
    } else {
      const existingAccount = await params.stripeClient.accounts.retrieve(accountId);
      const currentSchedule = existingAccount.settings?.payouts?.schedule;
      let latestAccount: StripeAccountStatusFields = existingAccount;

      if (
        currentSchedule?.interval !== 'monthly' ||
        currentSchedule?.monthly_anchor !== 10
      ) {
        try {
          latestAccount = await params.stripeClient.accounts.update(accountId, {
            settings: {
              payouts: {
                schedule: {
                  interval: 'monthly',
                  monthly_anchor: 10,
                },
              },
            },
          });
        } catch (scheduleErr) {
          console.warn('kcn connect payout schedule update skipped:', scheduleErr);
        }
      }

      connectStatus = deriveConnectStatus(accountId, latestAccount);
      await params.db.updateCoachStripeState(coach.id, {
        connect_status: connectStatus,
        stripe_payouts_enabled: Boolean(latestAccount.payouts_enabled),
      });
    }

    const cleanAppUrl = params.appUrl.replace(/\/+$/, '');
    const accountLink = await params.stripeClient.accountLinks.create({
      account: accountId,
      refresh_url: `${cleanAppUrl}/coach/dashboard?connect=refresh`,
      return_url: `${cleanAppUrl}/coach/dashboard?connect=return`,
      type: 'account_onboarding',
    });

    return {
      ok: true,
      coachId: coach.id,
      accountId,
      connectStatus,
      onboardingUrl: accountLink.url,
    };
  } catch (err) {
    console.error('createOrResumeCoachConnectOnboarding error:', err);
    return {
      ok: false,
      httpStatus: 500,
      error: 'Stripe Connect 連携URLの生成に失敗しました。',
    };
  }
}

/**
 * Webhook account.updated でコーチの connect_status / stripe_payouts_enabled を同期する
 */
export async function syncCoachConnectStatusFromAccount(params: {
  account: { id: string } & StripeAccountStatusFields;
  db: KcnConnectDbAdapter;
}): Promise<CoachConnectStatus> {
  const nextStatus = deriveConnectStatus(params.account.id, params.account);
  await params.db.updateCoachByStripeAccountId(params.account.id, {
    connect_status: nextStatus,
    stripe_payouts_enabled: Boolean(params.account.payouts_enabled),
  });
  return nextStatus;
}

export type TransferOutcome =
  | 'transferred'
  | 'already_transferred'
  | 'skipped_no_account'
  | 'failed';

async function executeBookingTransferInternal(params: {
  booking: ConnectBookingRecord;
  coach: ConnectCoachRecord | null;
  idempotencyKey: string;
  nowIso: string;
  db: KcnConnectDbAdapter;
  stripeClient: KcnStripeClientLike;
}): Promise<{
  outcome: TransferOutcome;
  stripeTransferId: string | null;
  transferCreatedAt: string | null;
  payoutMethod: BookingPayoutMethod;
  transferError: string | null;
}> {
  const { booking, coach, idempotencyKey, nowIso, db, stripeClient } = params;

  if (booking.stripe_transfer_id) {
    return {
      outcome: 'already_transferred',
      stripeTransferId: booking.stripe_transfer_id,
      transferCreatedAt: booking.transfer_created_at,
      payoutMethod: 'stripe_connect',
      transferError: null,
    };
  }

  // 実装仕様F: stripe_account_id が無いコーチは自動送金の対象外とし、手動支払い対象として記録
  if (!coach?.stripe_account_id) {
    await db.updateBookingTransferFields(booking.id, {
      payout_method: 'manual_bank',
      transfer_error: null,
    });
    return {
      outcome: 'skipped_no_account',
      stripeTransferId: null,
      transferCreatedAt: null,
      payoutMethod: 'manual_bank',
      transferError: null,
    };
  }

  try {
    // DB保存前に通信断があった場合の二重送金防止: 同一 transfer_group の既存 Transfer を確認
    const existingList = await stripeClient.transfers.list({
      transfer_group: booking.id,
      limit: 10,
    });
    const matchedExisting = existingList.data.find((t) => {
      const destId =
        typeof t.destination === 'string' ? t.destination : t.destination?.id;
      const matchesBookingMeta =
        !t.metadata?.kcn_booking_id || t.metadata.kcn_booking_id === booking.id;
      return (
        destId === coach.stripe_account_id &&
        matchesBookingMeta &&
        !t.reversed &&
        t.amount_reversed === 0
      );
    });

    if (matchedExisting) {
      const createdAtIso = matchedExisting.created
        ? new Date(matchedExisting.created * 1000).toISOString()
        : nowIso;
      await db.updateBookingTransferFields(booking.id, {
        stripe_transfer_id: matchedExisting.id,
        transfer_created_at: createdAtIso,
        transfer_attempted_at: nowIso,
        payout_method: 'stripe_connect',
        transfer_error: null,
      });
      return {
        outcome: 'already_transferred',
        stripeTransferId: matchedExisting.id,
        transferCreatedAt: createdAtIso,
        payoutMethod: 'stripe_connect',
        transferError: null,
      };
    }

    // 元決済 Charge (source_transaction) の解決（決済直後の保留残高期間でも残高不足エラーを防止）
    let sourceTransactionChargeId: string | undefined;
    let resolvedTransferGroup = booking.id;

    if (booking.stripe_payment_intent_id) {
      const pi = await stripeClient.paymentIntents.retrieve(
        booking.stripe_payment_intent_id,
        { expand: ['latest_charge'] }
      );
      if (typeof pi.latest_charge === 'string' && pi.latest_charge) {
        sourceTransactionChargeId = pi.latest_charge;
        if (pi.transfer_group) {
          resolvedTransferGroup = pi.transfer_group;
        }
      } else if (pi.latest_charge && typeof pi.latest_charge === 'object') {
        sourceTransactionChargeId = pi.latest_charge.id;
        if (pi.latest_charge.transfer_group) {
          resolvedTransferGroup = pi.latest_charge.transfer_group;
        } else if (pi.transfer_group) {
          resolvedTransferGroup = pi.transfer_group;
        }
      }
    }

    const transfer = await stripeClient.transfers.create(
      {
        amount: booking.coach_payout,
        currency: 'jpy',
        destination: coach.stripe_account_id,
        transfer_group: resolvedTransferGroup,
        ...(sourceTransactionChargeId
          ? { source_transaction: sourceTransactionChargeId }
          : {}),
        description: `キッズコーチナビ レッスン報酬 (予約ID: ${booking.id})`,
        metadata: {
          kcn_booking_id: booking.id,
          kcn_coach_id: booking.coach_id,
        },
      },
      { idempotencyKey }
    );

    const createdAtIso = transfer.created
      ? new Date(transfer.created * 1000).toISOString()
      : nowIso;

    await db.updateBookingTransferFields(booking.id, {
      stripe_transfer_id: transfer.id,
      transfer_created_at: createdAtIso,
      transfer_attempted_at: nowIso,
      payout_method: 'stripe_connect',
      transfer_error: null,
    });

    return {
      outcome: 'transferred',
      stripeTransferId: transfer.id,
      transferCreatedAt: createdAtIso,
      payoutMethod: 'stripe_connect',
      transferError: null,
    };
  } catch (err) {
    const errMsg = formatErrorMessage(err);
    console.error('executeBookingTransferInternal error:', {
      bookingId: booking.id,
      coachId: booking.coach_id,
      error: errMsg,
    });
    await db.updateBookingTransferFields(booking.id, {
      payout_method: 'stripe_connect',
      transfer_attempted_at: nowIso,
      transfer_error: errMsg,
    });
    return {
      outcome: 'failed',
      stripeTransferId: null,
      transferCreatedAt: null,
      payoutMethod: 'stripe_connect',
      transferError: errMsg,
    };
  }
}

/**
 * 実装仕様D: レッスン完了報告の登録と同時に status='completed' 確定＋即時 Transfer 作成（冪等）
 */
export async function completeBookingWithTransfer(params: {
  bookingId: string;
  actorCoachId: string;
  isAdmin?: boolean;
  now?: Date;
  db: KcnConnectDbAdapter;
  stripeClient: KcnStripeClientLike | null;
}): Promise<
  | {
      ok: true;
      alreadyCompleted: boolean;
      status: 'completed' | 'completion_reported';
      transferOutcome: TransferOutcome;
      stripeTransferId: string | null;
      transferCreatedAt: string | null;
      payoutMethod: BookingPayoutMethod;
      transferError: string | null;
    }
  | {
      ok: false;
      httpStatus: 400 | 403 | 404 | 500;
      error: string;
    }
> {
  const now = params.now || new Date();
  const nowIso = now.toISOString();

  const booking = await params.db.getBookingById(params.bookingId);
  if (!booking) {
    return {
      ok: false,
      httpStatus: 404,
      error: '対象の予約が見つかりません。',
    };
  }

  if (!params.isAdmin && booking.coach_id !== params.actorCoachId) {
    return {
      ok: false,
      httpStatus: 403,
      error: '担当コーチ本人のみ完了報告できます。',
    };
  }

  // 既に完了報告済みの場合は二重送金せず現在の状態を冪等に返す
  if (booking.status === 'completed' || booking.status === 'completion_reported') {
    const existingOutcome: TransferOutcome = booking.stripe_transfer_id
      ? 'already_transferred'
      : booking.payout_method === 'manual_bank'
        ? 'skipped_no_account'
        : 'failed';
    return {
      ok: true,
      alreadyCompleted: true,
      status: booking.status,
      transferOutcome: existingOutcome,
      stripeTransferId: booking.stripe_transfer_id,
      transferCreatedAt: booking.transfer_created_at,
      payoutMethod: booking.payout_method || (booking.stripe_transfer_id ? 'stripe_connect' : 'manual_bank'),
      transferError: booking.transfer_error,
    };
  }

  if (booking.status !== 'confirmed') {
    return {
      ok: false,
      httpStatus: 400,
      error: '予約確定（実施待ち）の予約のみ完了報告できます。',
    };
  }

  if (!booking.slot_end_time) {
    return {
      ok: false,
      httpStatus: 403,
      error: 'レッスン終了時刻を過ぎるまで完了報告はできません（虚偽報告防止）。',
    };
  }
  const endMs = new Date(booking.slot_end_time).getTime();
  if (Number.isNaN(endMs) || now.getTime() < endMs) {
    return {
      ok: false,
      httpStatus: 403,
      error: 'レッスン終了時刻を過ぎるまで完了報告はできません（虚偽報告防止）。',
    };
  }

  // 原子的に status='confirmed' -> 'completed' へ更新し、同時リクエストによる二重送金を防ぐ
  const transitioned = await params.db.markBookingCompletedIfConfirmed(
    booking.id,
    nowIso
  );

  if (!transitioned) {
    const latest = await params.db.getBookingById(booking.id);
    return {
      ok: true,
      alreadyCompleted: true,
      status:
        latest?.status === 'completion_reported' ? 'completion_reported' : 'completed',
      transferOutcome: latest?.stripe_transfer_id
        ? 'already_transferred'
        : latest?.payout_method === 'manual_bank'
          ? 'skipped_no_account'
          : 'failed',
      stripeTransferId: latest?.stripe_transfer_id || null,
      transferCreatedAt: latest?.transfer_created_at || null,
      payoutMethod: latest?.payout_method || 'manual_bank',
      transferError: latest?.transfer_error || null,
    };
  }

  await params.db.incrementCoachCompletedLessons(booking.coach_id);

  const coach = await params.db.getCoachById(booking.coach_id);
  if (!coach?.stripe_account_id) {
    await params.db.updateBookingTransferFields(booking.id, {
      payout_method: 'manual_bank',
      transfer_error: null,
    });
    return {
      ok: true,
      alreadyCompleted: false,
      status: 'completed',
      transferOutcome: 'skipped_no_account',
      stripeTransferId: null,
      transferCreatedAt: null,
      payoutMethod: 'manual_bank',
      transferError: null,
    };
  }

  if (!params.stripeClient) {
    const errMsg = 'Stripe 環境変数が未設定のため自動送金を実行できませんでした。';
    await params.db.updateBookingTransferFields(booking.id, {
      payout_method: 'stripe_connect',
      transfer_attempted_at: nowIso,
      transfer_error: errMsg,
    });
    return {
      ok: true,
      alreadyCompleted: false,
      status: 'completed',
      transferOutcome: 'failed',
      stripeTransferId: null,
      transferCreatedAt: null,
      payoutMethod: 'stripe_connect',
      transferError: errMsg,
    };
  }

  const transferRes = await executeBookingTransferInternal({
    booking: { ...booking, status: 'completed' },
    coach,
    idempotencyKey: `kcn_transfer_init_${booking.id}`,
    nowIso,
    db: params.db,
    stripeClient: params.stripeClient,
  });

  return {
    ok: true,
    alreadyCompleted: false,
    status: 'completed',
    transferOutcome: transferRes.outcome,
    stripeTransferId: transferRes.stripeTransferId,
    transferCreatedAt: transferRes.transferCreatedAt,
    payoutMethod: transferRes.payoutMethod,
    transferError: transferRes.transferError,
  };
}

/**
 * 実装仕様D: 管理画面からの送金失敗予約の再実行
 */
export async function retryFailedBookingTransfer(params: {
  bookingId: string;
  now?: Date;
  db: KcnConnectDbAdapter;
  stripeClient: KcnStripeClientLike;
}): Promise<
  | {
      ok: true;
      transferOutcome: TransferOutcome;
      stripeTransferId: string | null;
      transferCreatedAt: string | null;
    }
  | {
      ok: false;
      httpStatus: 400 | 404 | 502;
      error: string;
    }
> {
  const now = params.now || new Date();
  const nowIso = now.toISOString();

  const booking = await params.db.getBookingById(params.bookingId);
  if (!booking) {
    return {
      ok: false,
      httpStatus: 404,
      error: '対象の予約が見つかりません。',
    };
  }

  if (booking.status !== 'completed' && booking.status !== 'completion_reported') {
    return {
      ok: false,
      httpStatus: 400,
      error: '完了報告済みの予約のみ送金を再実行できます。',
    };
  }

  if (booking.stripe_transfer_id) {
    return {
      ok: true,
      transferOutcome: 'already_transferred',
      stripeTransferId: booking.stripe_transfer_id,
      transferCreatedAt: booking.transfer_created_at,
    };
  }

  const coach = await params.db.getCoachById(booking.coach_id);
  if (!coach?.stripe_account_id) {
    return {
      ok: false,
      httpStatus: 400,
      error: '担当コーチの Stripe Connect アカウントが未登録のため自動送金できません（手動振込対象）。',
    };
  }

  // 決定論的な冪等キー（直前試行時刻ベース）を使用し、同時クリックによる二重送金を防止
  const retryAttemptSeed = booking.transfer_attempted_at || 'initial';
  const res = await executeBookingTransferInternal({
    booking,
    coach,
    idempotencyKey: `kcn_transfer_retry_${booking.id}_${retryAttemptSeed}`,
    nowIso,
    db: params.db,
    stripeClient: params.stripeClient,
  });

  if (res.outcome === 'failed') {
    return {
      ok: false,
      httpStatus: 502,
      error: res.transferError || 'Stripe Transfer の再実行に失敗しました。',
    };
  }

  return {
    ok: true,
    transferOutcome: res.outcome,
    stripeTransferId: res.stripeTransferId,
    transferCreatedAt: res.transferCreatedAt,
  };
}

/**
 * 実装仕様E / 決定事項4:
 * - 送金前（stripe_transfer_id 空）: そのまま Refund を実行し cancelled 化
 * - 送金後（stripe_transfer_id あり）: 先に Transfer Reversal を実行してから Refund
 *   Reversal 失敗時は返金を止めて reversal_manual_required = true を記録し、管理画面に要手動対応表示
 */
export async function refundBookingWithReversalGuard(params: {
  bookingId: string;
  reason?: string;
  now?: Date;
  db: KcnConnectDbAdapter;
  stripeClient: KcnStripeClientLike;
}): Promise<
  | {
      ok: true;
      mode: 'pre_transfer_refund' | 'post_transfer_refund';
      refundId: string;
      reversalId: string | null;
    }
  | {
      ok: false;
      httpStatus: 400 | 404 | 409 | 502;
      reversalManualRequired?: boolean;
      error: string;
      detail?: string;
    }
> {
  const now = params.now || new Date();
  const nowIso = now.toISOString();

  const booking = await params.db.getBookingById(params.bookingId);
  if (!booking) {
    return {
      ok: false,
      httpStatus: 404,
      error: '対象の予約が見つかりません。',
    };
  }

  if (booking.stripe_refund_id || booking.status === 'cancelled') {
    return {
      ok: false,
      httpStatus: 400,
      error: 'この予約はすでに返金・キャンセル済みです。',
    };
  }

  if (!booking.stripe_payment_intent_id) {
    return {
      ok: false,
      httpStatus: 400,
      error: 'Stripe PaymentIntent ID が存在しないため自動返金できません。',
    };
  }

  let reversalId: string | null = booking.stripe_transfer_reversal_id;

  // 送金後の返金: 先に Transfer Reversal を実行し、失敗時は返金を停止して要手動対応フラグを記録
  if (booking.stripe_transfer_id && !reversalId) {
    try {
      const currentTransfer = await params.stripeClient.transfers.retrieve(
        booking.stripe_transfer_id
      );

      if (
        currentTransfer.reversed ||
        currentTransfer.amount_reversed >= booking.coach_payout
      ) {
        reversalId =
          currentTransfer.reversals?.data?.[0]?.id || 'already_reversed';
      } else {
        const remainingToReverse = Math.max(
          0,
          booking.coach_payout - (currentTransfer.amount_reversed || 0)
        );
        const reversal = await params.stripeClient.transfers.createReversal(
          booking.stripe_transfer_id,
          {
            amount: remainingToReverse,
            description: `キッズコーチナビ 返金に伴う送金取消 (予約ID: ${booking.id})`,
            metadata: {
              kcn_booking_id: booking.id,
            },
          },
          {
            idempotencyKey: `kcn_reversal_${booking.id}_${remainingToReverse}_${booking.reversal_manual_required ? 'manual' : 'auto'}`,
          }
        );
        reversalId = reversal.id;
      }

      await params.db.updateBookingTransferFields(booking.id, {
        stripe_transfer_reversal_id: reversalId,
        reversal_manual_required: false,
        reversal_error: null,
      });
    } catch (reversalErr) {
      const detail = formatErrorMessage(reversalErr);
      console.error('refundBookingWithReversalGuard reversal failed:', {
        bookingId: booking.id,
        transferId: booking.stripe_transfer_id,
        detail,
      });

      await params.db.updateBookingTransferFields(booking.id, {
        reversal_manual_required: true,
        reversal_error: detail,
      });

      return {
        ok: false,
        httpStatus: 409,
        reversalManualRequired: true,
        error:
          'コーチ送金の取消（Transfer Reversal）に失敗したため返金を停止しました。管理画面に「要手動対応」として記録しました。',
        detail,
      };
    }
  }

  // Refund 実行（送金前、または Reversal 成功後）
  try {
    const refund = await params.stripeClient.refunds.create(
      {
        payment_intent: booking.stripe_payment_intent_id,
        reason: 'requested_by_customer',
        metadata: {
          kcn_booking_id: booking.id,
          ...(reversalId ? { stripe_transfer_reversal_id: reversalId } : {}),
          ...(params.reason ? { admin_reason: params.reason.slice(0, 400) } : {}),
        },
      },
      { idempotencyKey: `kcn_refund_${booking.id}` }
    );

    const postRefundTasks: Array<Promise<void>> = [
      params.db.updateBookingTransferFields(booking.id, {
        status: 'cancelled',
        stripe_refund_id: refund.id,
        refunded_at: nowIso,
        reversal_manual_required: false,
        reversal_error: null,
      }),
    ];
    // 開始時刻前の未来枠のみ解放（過去枠の再オープンを防止）
    if (shouldReleaseSlotOnRefund(booking, now)) {
      postRefundTasks.push(params.db.setSlotBooked(booking.slot_id, false));
    }
    await Promise.all(postRefundTasks);

    return {
      ok: true,
      mode: booking.stripe_transfer_id ? 'post_transfer_refund' : 'pre_transfer_refund',
      refundId: refund.id,
      reversalId,
    };
  } catch (refundErr) {
    const detail = formatErrorMessage(refundErr);
    console.error('refundBookingWithReversalGuard refund failed:', {
      bookingId: booking.id,
      detail,
    });
    return {
      ok: false,
      httpStatus: 502,
      error: `Stripe 返金処理に失敗しました: ${detail}`,
      detail,
    };
  }
}

/**
 * Stripe ダッシュボード等から直接返金された場合（charge.refunded Webhook）の同期処理
 * - 送金済かつ未Reversalなら Transfer Reversal を試行し、失敗時は決定事項4に基づき reversal_manual_required=true を記録
 */
export async function handleChargeRefundedWebhook(params: {
  paymentIntentId: string | null;
  bookingIdHint?: string | null;
  refundId?: string | null;
  isFullRefund: boolean;
  now?: Date;
  db: KcnConnectDbAdapter;
  stripeClient: KcnStripeClientLike;
}): Promise<{ matched: boolean; reversalManualRequired: boolean }> {
  const now = params.now || new Date();
  const nowIso = now.toISOString();

  let booking: ConnectBookingRecord | null = null;
  if (params.bookingIdHint) {
    booking = await params.db.getBookingById(params.bookingIdHint);
  }
  if (!booking && params.paymentIntentId) {
    booking = await params.db.getBookingByPaymentIntentId(params.paymentIntentId);
  }
  if (!booking) {
    return { matched: false, reversalManualRequired: false };
  }

  let reversalManualRequired = booking.reversal_manual_required;
  let reversalId = booking.stripe_transfer_reversal_id;
  let reversalError = booking.reversal_error;

  if (booking.stripe_transfer_id && !reversalId) {
    if (!params.isFullRefund) {
      // 部分返金時は全額Reversalせず、運営による手動調整フラグを記録する
      reversalManualRequired = true;
      reversalError =
        '部分返金が検出されたため自動送金取消（全額Reversal）をスキップしました。返金額に応じて手動で調整してください。';
      console.warn('handleChargeRefundedWebhook partial refund requires manual reversal:', {
        bookingId: booking.id,
        transferId: booking.stripe_transfer_id,
        refundId: params.refundId || null,
      });
    } else {
      try {
        const currentTransfer = await params.stripeClient.transfers.retrieve(
          booking.stripe_transfer_id
        );
        if (
          currentTransfer.reversed ||
          currentTransfer.amount_reversed >= booking.coach_payout
        ) {
          reversalId =
            currentTransfer.reversals?.data?.[0]?.id || 'already_reversed';
          reversalManualRequired = false;
          reversalError = null;
        } else {
          const remainingToReverse = Math.max(
            0,
            booking.coach_payout - (currentTransfer.amount_reversed || 0)
          );
          const createdReversal = await params.stripeClient.transfers.createReversal(
            booking.stripe_transfer_id,
            {
              amount: remainingToReverse,
              description: `キッズコーチナビ Webhook返金に伴う送金取消 (予約ID: ${booking.id})`,
              metadata: {
                kcn_booking_id: booking.id,
                triggered_by: 'charge.refunded',
              },
            },
            {
              idempotencyKey: `kcn_webhook_reversal_${booking.id}_${params.refundId || 'full'}`,
            }
          );
          reversalId = createdReversal.id;
          reversalManualRequired = false;
          reversalError = null;
        }
      } catch (err) {
        reversalManualRequired = true;
        reversalError = formatErrorMessage(err);
        console.error('handleChargeRefundedWebhook reversal failed:', {
          bookingId: booking.id,
          transferId: booking.stripe_transfer_id,
          error: reversalError,
        });
      }
    }
  }

  if (params.isFullRefund) {
    const webhookRefundTasks: Array<Promise<void>> = [
      params.db.updateBookingTransferFields(booking.id, {
        status: 'cancelled',
        stripe_refund_id:
          params.refundId || booking.stripe_refund_id || 'refunded_via_webhook',
        refunded_at: booking.refunded_at || nowIso,
        stripe_transfer_reversal_id: reversalId,
        reversal_manual_required: reversalManualRequired,
        reversal_error: reversalError,
      }),
    ];
    // 開始時刻前の未来枠のみ解放（過去枠の再オープンを防止）
    if (shouldReleaseSlotOnRefund(booking, now)) {
      webhookRefundTasks.push(params.db.setSlotBooked(booking.slot_id, false));
    }
    await Promise.all(webhookRefundTasks);
  } else {
    await params.db.updateBookingTransferFields(booking.id, {
      stripe_transfer_reversal_id: reversalId,
      reversal_manual_required: reversalManualRequired,
      reversal_error: reversalError,
    });
  }

  return { matched: true, reversalManualRequired };
}
