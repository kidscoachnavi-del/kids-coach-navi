import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  checkInMemoryRateLimit,
  extractClientIp,
} from '@/lib/kcn-auth-guards';

const MAX_SPORT_LENGTH = 80;
const MAX_AREA_LENGTH = 100;
const MAX_NOTE_LENGTH = 1000;
const MAX_EMAIL_LENGTH = 254;
const DEMAND_RATE_LIMIT = 10;
const DEMAND_RATE_WINDOW_MS = 10 * 60 * 1000;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 保護者リクエスト（希望種目・エリア）を Supabase kcn_demand_requests へ保存する API
 */
export async function POST(req: NextRequest) {
  const clientIp = extractClientIp(req.headers);
  const rateLimit = checkInMemoryRateLimit({
    key: `demand:${clientIp}`,
    limit: DEMAND_RATE_LIMIT,
    windowMs: DEMAND_RATE_WINDOW_MS,
  });
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error:
          '短時間に多数のリクエストが送信されました。しばらく時間をおいて再度お試しください。',
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rateLimit.retryAfterSec) },
      }
    );
  }

  try {
    const body = await req.json();
    const sportName = typeof body?.sportName === 'string' ? body.sportName.trim() : '';
    const areaName = typeof body?.areaName === 'string' ? body.areaName.trim() : '';
    const note = typeof body?.note === 'string' ? body.note.trim() : '';
    const contactEmail =
      typeof body?.contactEmail === 'string' ? body.contactEmail.trim() : '';

    if (!sportName || !areaName) {
      return NextResponse.json(
        { error: 'ご希望の種目とエリアをご入力ください。' },
        { status: 400 }
      );
    }

    if (
      sportName.length > MAX_SPORT_LENGTH ||
      areaName.length > MAX_AREA_LENGTH ||
      note.length > MAX_NOTE_LENGTH ||
      contactEmail.length > MAX_EMAIL_LENGTH
    ) {
      return NextResponse.json(
        { error: '入力文字数が上限を超えています。短く入力して再度お試しください。' },
        { status: 400 }
      );
    }

    if (contactEmail && !EMAIL_REGEX.test(contactEmail)) {
      return NextResponse.json(
        { error: 'メールアドレスの形式が正しくありません。' },
        { status: 400 }
      );
    }

    if (
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.SUPABASE_SERVICE_ROLE_KEY
    ) {
      return NextResponse.json(
        { error: '現在リクエスト受付システムが一時的に利用できません。時間をおいて再度お試しください。' },
        { status: 503 }
      );
    }

    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from('kcn_demand_requests')
      .insert({
        sport_name: sportName,
        area_name: areaName,
        note: note || null,
        contact_email: contactEmail || null,
      })
      .select('id')
      .single();

    if (error) {
      console.error('kcn_demand_requests insert error:', error);
      return NextResponse.json(
        { error: 'リクエストの保存に失敗しました。' },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, id: data?.id, savedToDb: true });
  } catch (err) {
    console.error('kcn demand POST error:', err);
    return NextResponse.json(
      { error: 'リクエストの送信に失敗しました。' },
      { status: 500 }
    );
  }
}
