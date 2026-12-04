import { after, NextResponse, type NextRequest } from 'next/server';
import { handleGoSnsRedirectRequest } from '@/lib/kcn-funnel';
import { SNS_GO_DESTINATION_ENV } from '@/lib/sns-redirect';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * SNSプロフィールリンク用の計測リダイレクトエンドポイント (/go/sns)
 * 環境変数 SNS_GO_DESTINATION の向き先へ UTM パラメータを付与して 302 リダイレクトし、
 * レスポンス後に fail-open で go_sns_click イベントを記録する。
 */
export function GET(request: NextRequest) {
  const targetUrl = handleGoSnsRedirectRequest(
    {
      requestUrl: request.nextUrl,
      destination: process.env[SNS_GO_DESTINATION_ENV],
      userAgent: request.headers.get('user-agent'),
      referer: request.headers.get('referer'),
    },
    {
      schedule: (task) => {
        try {
          after(task);
        } catch {
          void task();
        }
      },
    }
  );

  const response = NextResponse.redirect(targetUrl, { status: 302 });
  response.headers.set(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, max-age=0'
  );
  response.headers.set('Pragma', 'no-cache');
  return response;
}
