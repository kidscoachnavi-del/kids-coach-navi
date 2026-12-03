import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  canCoachPublishOrConfirmBooking,
  createSupabaseConnectDbAdapter,
} from '@/lib/kcn-stripe-connect';

const isUuid = (v?: string) =>
  Boolean(v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v));

/**
 * 予約スロット詳細取得 API (GET /api/kcn/slots/[slotId])
 * - 実DB上の kcn_service_slots + kcn_services + kcn_coach_profiles を返す
 * - 決定事項1: 担当コーチが review_status='approved' かつ connect_status='active' でない枠は公開・予約不可とする
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slotId: string }> }
) {
  const { slotId } = await params;

  if (
    !isUuid(slotId) ||
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return NextResponse.json({ slot: null });
  }

  try {
    const supabase = createAdminClient();
    const { data: slot, error } = await supabase
      .from('kcn_service_slots')
      .select(
        `
        id,
        service_id,
        coach_id,
        start_time,
        end_time,
        is_booked,
        service:kcn_services (
          id,
          title,
          sport_category,
          target_areas,
          price,
          duration_minutes,
          target_ages,
          description
        ),
        coach:kcn_coach_profiles (
          id,
          display_name,
          title,
          avatar_url,
          avg_rating,
          total_completed_lessons
        )
      `
      )
      .eq('id', slotId)
      .maybeSingle();

    if (error || !slot) {
      return NextResponse.json(
        { slot: null, error: '予約枠が見つかりません。' },
        { status: 404 }
      );
    }

    // 予約済み枠は 409 で拒否
    if (slot.is_booked) {
      return NextResponse.json(
        {
          slot: null,
          reason: 'booked',
          error: 'この時間枠はすでに予約されています。別の日時をお選びください。',
        },
        { status: 409 }
      );
    }

    // 開始時刻が現在時刻以前の過去枠は 404 で拒否
    const startMs = new Date(slot.start_time).getTime();
    if (Number.isNaN(startMs) || startMs <= Date.now()) {
      return NextResponse.json(
        {
          slot: null,
          reason: 'expired',
          error: 'この予約枠は開始時刻を過ぎたため受付を終了しています。',
        },
        { status: 404 }
      );
    }

    const db = createSupabaseConnectDbAdapter(supabase);
    const coachRecord = await db.getCoachById(slot.coach_id);
    if (!canCoachPublishOrConfirmBooking(coachRecord)) {
      return NextResponse.json(
        { slot: null, error: '現在この予約枠は受付できません。' },
        { status: 404 }
      );
    }

    return NextResponse.json({ slot });
  } catch (err) {
    console.error('kcn slot detail fetch error:', err);
    return NextResponse.json({ slot: null });
  }
}
