import { createAdminClient } from '@/lib/supabase/admin';
import {
  Coach,
  AvailableSlot,
  PublishedCoachService,
} from '@/data/kids-coach-master';
import {
  hasSwimmingEvidence,
  mapAreaToSlugs,
  mapSportLabelToSlug,
  mapSportToSlugs,
  sanitizeCoachAreas,
} from '@/lib/kcn-sport-matching';
import { canCoachPublishOrConfirmBooking } from '@/lib/kcn-stripe-connect';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

function toAvailableSlot(
  row: {
    id: string;
    service_id?: string | null;
    coach_id: string;
    start_time: string;
    end_time: string;
    is_booked: boolean;
  },
  serviceMap: Map<string, PublishedCoachService>
): AvailableSlot {
  const start = new Date(row.start_time);
  const end = new Date(row.end_time);
  const jstStart = new Date(start.toLocaleString('en-US', { timeZone: 'Asia/Tokyo' }));
  const jstEnd = new Date(end.toLocaleString('en-US', { timeZone: 'Asia/Tokyo' }));
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${jstStart.getFullYear()}-${pad(jstStart.getMonth() + 1)}-${pad(jstStart.getDate())}`;
  const linkedService = row.service_id ? serviceMap.get(row.service_id) : undefined;

  return {
    id: row.id,
    coachId: row.coach_id,
    serviceId: row.service_id || undefined,
    serviceTitle: linkedService?.title || undefined,
    serviceCategory: linkedService?.sportCategory || undefined,
    price: linkedService?.price,
    durationMinutes: linkedService?.durationMinutes,
    date,
    dayOfWeek: WEEKDAYS[jstStart.getDay()] ?? '土',
    startTime: `${pad(jstStart.getHours())}:${pad(jstStart.getMinutes())}`,
    endTime: `${pad(jstEnd.getHours())}:${pad(jstEnd.getMinutes())}`,
    status: row.is_booked ? 'booked' : 'available',
  };
}

/**
 * 承認済みコーチ一覧と空き枠を取得（Supabase実データのみ）
 */
export async function fetchApprovedCoachesWithSlots(): Promise<{
  coaches: Coach[];
  slots: AvailableSlot[];
  fromDatabase: boolean;
}> {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return { coaches: [], slots: [], fromDatabase: false };
  }

  try {
    const supabase = createAdminClient();
    const [{ data: dbCoaches }, { data: dbServices }, { data: dbSlots }] =
      await Promise.all([
        supabase
          .from('kcn_coach_profiles')
          .select('*')
          .eq('review_status', 'approved')
          .order('created_at', { ascending: false }),
        supabase
          .from('kcn_services')
          .select(
            'id, coach_id, title, sport_category, description, target_areas, price, duration_minutes, target_ages, is_published'
          )
          .eq('is_published', true),
        supabase
          .from('kcn_service_slots')
          .select('id, service_id, coach_id, start_time, end_time, is_booked')
          .eq('is_booked', false)
          .gte('start_time', new Date().toISOString())
          .order('start_time', { ascending: true }),
      ]);

    if (!dbCoaches || dbCoaches.length === 0) {
      return { coaches: [], slots: [], fromDatabase: true };
    }

    // 公開条件統一：審査承認済みかつ Stripe Connect 有効（active）なコーチのみ公開一覧・詳細へ掲載
    const publishableCoaches = dbCoaches.filter((c) =>
      canCoachPublishOrConfirmBooking(c)
    );

    if (publishableCoaches.length === 0) {
      return { coaches: [], slots: [], fromDatabase: true };
    }

    const coaches: Coach[] = publishableCoaches.map((c) => {
      const coachServices = (dbServices || []).filter((s) => s.coach_id === c.id);
      const publishedServices: PublishedCoachService[] = coachServices.map((s) => ({
        id: s.id,
        title: s.title || '',
        sportCategory: s.sport_category || '',
        sportSlug: mapSportLabelToSlug(s.sport_category || ''),
        description: s.description || '',
        targetAreas: Array.isArray(s.target_areas) ? s.target_areas : [],
        price: Number(s.price || 5000),
        durationMinutes: Number(s.duration_minutes || 60),
        targetAges: s.target_ages || '3歳〜高校生（中心は小学生）',
      }));

      const minPrice =
        publishedServices.length > 0
          ? Math.min(...publishedServices.map((s) => s.price))
          : 5000;
      const primaryService = publishedServices[0];

      const profileSports = Array.isArray(c.sport_categories)
        ? c.sport_categories
        : [];
      const serviceSports = Array.from(
        new Set(publishedServices.map((s) => s.sportCategory).filter(Boolean))
      );

      // 公開レッスンがある場合は出品種目を優先し、未出品時はプロフィール種目から水泳整合性を確認
      const rawSports =
        serviceSports.length > 0
          ? serviceSports
          : profileSports.filter((label: string) => {
              if (mapSportLabelToSlug(label) === 'swimming') {
                return hasSwimmingEvidence(`${c.title || ''} ${c.bio || ''}`);
              }
              return true;
            });

      const rawAreas = Array.isArray(c.target_areas) ? c.target_areas : [];
      const areas = sanitizeCoachAreas(rawAreas);
      const reviewCount = Number(c.total_completed_lessons || 0);
      const bio = (c.bio || '').trim();

      return {
        id: c.id,
        name: c.display_name,
        kana: '',
        initial: c.display_name.slice(0, 1),
        title: c.title,
        avatar: c.avatar_url || '',
        rating: reviewCount > 0 ? Number(c.avg_rating || 0) : 0,
        reviewCount,
        hourlyRate: minPrice,
        durationMinutes: primaryService?.durationMinutes || 60,
        sports: rawSports,
        sportsSlugs: mapSportToSlugs(rawSports),
        specialties: rawSports,
        areas,
        areaSlugs: mapAreaToSlugs(areas),
        bio,
        achievements: [c.title],
        coachingHistory: ['本人確認・目視審査通過コーチ'],
        targetAges: primaryService?.targetAges || '3歳〜高校生（中心は小学生）',
        message: '',
        isVerified: true,
        coachingExperienceYears:
          typeof c.coaching_experience_years === 'string' &&
          c.coaching_experience_years.trim()
            ? c.coaching_experience_years.trim()
            : null,
        qualifications: Array.isArray(c.qualifications)
          ? c.qualifications.filter((q: unknown): q is string => typeof q === 'string')
          : null,
        qualificationOther:
          typeof c.qualification_other === 'string' && c.qualification_other.trim()
            ? c.qualification_other.trim()
            : null,
        publishedServices,
      };
    });

    // 決定事項1: プロフィール公開は review_status='approved' 時点（変更なし）、空き枠公開は connect_status='active' を条件とする
    const activeConnectCoachIds = new Set(
      dbCoaches
        .filter((c) => canCoachPublishOrConfirmBooking(c))
        .map((c) => c.id as string)
    );

    // 枠ごとに紐づくサービス情報（レッスン名・正確な料金・所要時間）を引けるようマップ化
    const serviceMap = new Map<string, PublishedCoachService>();
    for (const coach of coaches) {
      for (const svc of coach.publishedServices || []) {
        serviceMap.set(svc.id, svc);
      }
    }

    const slots: AvailableSlot[] = (dbSlots || [])
      .filter((row) => activeConnectCoachIds.has(row.coach_id))
      .map((row) => toAvailableSlot(row, serviceMap));

    return { coaches, slots, fromDatabase: true };
  } catch (err) {
    console.error('fetchApprovedCoachesWithSlots error:', err);
    return { coaches: [], slots: [], fromDatabase: false };
  }
}

/**
 * コーチ単体と空き枠を取得（Supabase実データのみ）
 */
export async function fetchCoachByIdWithSlots(id: string): Promise<{
  coach: Coach | undefined;
  slots: AvailableSlot[];
}> {
  const { coaches, slots } = await fetchApprovedCoachesWithSlots();
  const found = coaches.find((c) => c.id === id);
  const todayYmd = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const dbCoachSlots = slots.filter((s) => s.coachId === id && s.date >= todayYmd);

  return { coach: found, slots: dbCoachSlots };
}
