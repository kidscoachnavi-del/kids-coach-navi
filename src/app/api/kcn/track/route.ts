import { NextRequest, NextResponse } from 'next/server';
import { processClientTrackRequest } from '@/lib/kcn-funnel';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * サイト側ファネル計測イベント記録 API (POST /api/kcn/track)
 * - クライアント許可イベント（recruit_view / onboarding_view / オンボーディングステップ5種）のみ許可
 * - bot UA は記録スキップ、DB 失敗時は fail-open で 200 を返す
 */
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON body' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const result = await processClientTrackRequest({
    body,
    userAgent: request.headers.get('user-agent'),
    headerReferer: request.headers.get('referer'),
  });

  return NextResponse.json(result.payload, {
    status: result.status,
    headers: { 'Cache-Control': 'no-store' },
  });
}
