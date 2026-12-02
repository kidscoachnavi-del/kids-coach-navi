import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { stripe, hasStripeSecretKey } from '@/lib/stripe';
import {
  createSupabaseConnectDbAdapter,
  deriveConnectStatus,
  resolveEffectiveConnectStatus,
} from '@/lib/kcn-stripe-connect';
import type { CoachProfile, Service, ServiceSlot, Booking } from '@/types/kids-coach-db';

const COACH_PROFILE_COLUMNS =
  'id, display_name, title, avatar_url, bio, stripe_account_id, stripe_payouts_enabled, connect_status, review_status, application_number, avg_rating, total_completed_lessons, created_at';

const COACH_PROFILE_LEGACY_COLUMNS =
  'id, display_name, title, avatar_url, bio, stripe_account_id, stripe_payouts_enabled, review_status, avg_rating, total_completed_lessons, created_at';

export interface CoachDashboardData {
  profile: CoachProfile;
  services: Service[];
  slots: ServiceSlot[];
  bookings: Booking[];
}

async function fetchCoachProfileRow(
  admin: ReturnType<typeof createAdminClient>,
  coachId?: string | null
): Promise<CoachProfile | null> {
  const runQuery = async (cols: string) => {
    if (coachId) {
      return admin.from('kcn_coach_profiles').select(cols).eq('id', coachId).maybeSingle();
    }
    return admin
      .from('kcn_coach_profiles')
      .select(cols)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
  };

  const first = await runQuery(COACH_PROFILE_COLUMNS);
  if (!first.error) {
    return (first.data as CoachProfile | null) || null;
  }

  const fallback = await runQuery(COACH_PROFILE_LEGACY_COLUMNS);
  return (fallback.data as CoachProfile | null) || null;
}

/**
 * 現在のログインユーザーから対象コーチのダッシュボード用データを最短クエリで取得する
 * - compliance_selfie_path 等の巨大バイナリは除外してペイロードを最小化
 * - stripe_account_id がある場合は最新の Stripe アカウント状態を確認して connect_status を補完同期
 */
export async function resolveAndFetchCoachDashboard(
  requestedCoachId?: string | null
): Promise<
  | { ok: true; data: CoachDashboardData; isAdmin: boolean }
  | { ok: false; error: string; status: 401 | 404 | 500 }
> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return { ok: false, error: 'ログインが必要です。', status: 401 };
    }

    const admin = createAdminClient();
    const [{ data: kcnUser }, ownCoach] = await Promise.all([
      admin.from('kcn_users').select('id, role, email').eq('id', user.id).maybeSingle(),
      fetchCoachProfileRow(admin, user.id),
    ]);

    const isAdmin =
      user.email?.toLowerCase() === 'info@swim-partners.com' ||
      kcnUser?.role === 'admin';

    let targetCoach = ownCoach;

    if ((!targetCoach || requestedCoachId) && isAdmin) {
      if (requestedCoachId) {
        const found = await fetchCoachProfileRow(admin, requestedCoachId);
        if (found) targetCoach = found;
      } else if (!targetCoach) {
        const latest = await fetchCoachProfileRow(admin, null);
        if (latest) targetCoach = latest;
      }
    }

    if (!targetCoach) {
      return {
        ok: false,
        error: isAdmin
          ? '登録されているコーチがまだありません。'
          : 'コーチプロフィールが見つかりません。先にコーチ新規登録を行ってください。',
        status: 404,
      };
    }

    let resolvedConnectStatus = resolveEffectiveConnectStatus(targetCoach);
    let resolvedPayoutsEnabled = Boolean(targetCoach.stripe_payouts_enabled);

    // オンボーディング return_url 直後等で Webhook 未達の場合でも最新状態を反映する
    if (
      targetCoach.stripe_account_id &&
      targetCoach.stripe_account_id.trim() &&
      hasStripeSecretKey()
    ) {
      try {
        const stripeAcc = await stripe.accounts.retrieve(
          targetCoach.stripe_account_id.trim()
        );
        const derived = deriveConnectStatus(targetCoach.stripe_account_id, stripeAcc);
        const payoutsEnabled = Boolean(stripeAcc.payouts_enabled);
        if (
          derived !== resolvedConnectStatus ||
          payoutsEnabled !== resolvedPayoutsEnabled
        ) {
          const connectDb = createSupabaseConnectDbAdapter(admin);
          await connectDb.updateCoachStripeState(targetCoach.id, {
            connect_status: derived,
            stripe_payouts_enabled: payoutsEnabled,
          });
          resolvedConnectStatus = derived;
          resolvedPayoutsEnabled = payoutsEnabled;
        }
      } catch (stripeSyncErr) {
        console.warn('kcn coach dashboard stripe sync skipped:', stripeSyncErr);
      }
    }

    const normalizedProfile: CoachProfile = {
      ...targetCoach,
      stripe_account_id: targetCoach.stripe_account_id?.trim() || null,
      stripe_payouts_enabled: resolvedPayoutsEnabled,
      connect_status: resolvedConnectStatus,
    };

    const coachId = normalizedProfile.id;
    const [{ data: rawServices }, { data: rawSlots }, { data: rawBookings }] =
      await Promise.all([
        admin
          .from('kcn_services')
          .select('*')
          .eq('coach_id', coachId)
          .order('created_at', { ascending: false }),
        admin
          .from('kcn_service_slots')
          .select('id, service_id, coach_id, start_time, end_time, is_booked')
          .eq('coach_id', coachId)
          .order('start_time', { ascending: true }),
        admin
          .from('kcn_bookings')
          .select('*')
          .eq('coach_id', coachId)
          .order('created_at', { ascending: false }),
      ]);

    const services = (rawServices || []) as Service[];
    const serviceMap = new Map(services.map((s) => [s.id, s]));

    const slots = ((rawSlots || []) as ServiceSlot[]).map((slot) => ({
      ...slot,
      service: serviceMap.get(slot.service_id),
    }));
    const slotMap = new Map(slots.map((s) => [s.id, s]));

    const bookings = ((rawBookings || []) as Booking[]).map((booking) => ({
      ...booking,
      service: serviceMap.get(booking.service_id),
      slot: slotMap.get(booking.slot_id),
    }));

    return {
      ok: true,
      isAdmin,
      data: {
        profile: normalizedProfile,
        services,
        slots,
        bookings,
      },
    };
  } catch (err) {
    console.error('resolveAndFetchCoachDashboard error:', err);
    return {
      ok: false,
      error: 'ダッシュボード情報の取得に失敗しました。',
      status: 500,
    };
  }
}
