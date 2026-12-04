import { NextRequest, NextResponse } from 'next/server';
import { processStatsRequest } from '@/lib/kcn-funnel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * サイト側ファネル計測集計 API (GET /api/kcn/track/stats?from=YYYY-MM-DD&to=YYYY-MM-DD)
 * - x-sns-secret ヘッダと SNS_POST_SECRET の一致を検証（不一致時は 401）
 * - 指定期間内の event_type 別件数と kcn_coach_applications の申請件数を返す
 */
export async function GET(request: NextRequest) {
  const result = await processStatsRequest({
    providedSecret: request.headers.get('x-sns-secret'),
    expectedSecret: process.env.SNS_POST_SECRET,
    fromParam: request.nextUrl.searchParams.get('from'),
    toParam: request.nextUrl.searchParams.get('to'),
  });

  return NextResponse.json(result.payload, {
    status: result.status,
    headers: { 'Cache-Control': 'no-store' },
  });
}
