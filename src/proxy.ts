import { NextResponse, type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'

// 本番公開しない旧サービス資産パス（削除せず404で遮断）
const BLOCKED_LEGACY_PATHS = new Set([
    '/swim-step-lp-studio.html',
    '/images/flow_diagram.png',
])

export async function proxy(request: NextRequest) {
    const pathname = request.nextUrl.pathname
    if (BLOCKED_LEGACY_PATHS.has(pathname)) {
        return new NextResponse('Not Found', { status: 404 })
    }

    try {
        const response = await updateSession(request)
        const isProduction = process.env.NODE_ENV === 'production'

        // 本番環境では 'unsafe-eval' を排除し、クリックジャッキング防止を含めたCSPを適用
        const scriptSrc = isProduction
            ? "script-src 'self' 'unsafe-inline' https:;"
            : "script-src 'self' 'unsafe-eval' 'unsafe-inline' https:;"
        response.headers.set(
            'Content-Security-Policy',
            `${scriptSrc} object-src 'none'; base-uri 'self'; frame-ancestors 'none';`
        )
        response.headers.set('X-Content-Type-Options', 'nosniff')
        response.headers.set('X-Frame-Options', 'DENY')
        response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
        response.headers.set(
            'Permissions-Policy',
            'camera=(self), microphone=(), geolocation=()'
        )
        if (isProduction) {
            response.headers.set(
                'Strict-Transport-Security',
                'max-age=63072000; includeSubDomains; preload'
            )
        }

        return response
    } catch (e: unknown) {
        console.error('Proxy caught error:', e)
        return new NextResponse('Internal Server Error', { status: 500 })
    }
}

export const config = {
    matcher: [
        /*
         * 下記のパス以外すべてにミドルウェアを適用:
         * - _next/static (静的ファイル)
         * - _next/image (画像最適化)
         * - favicon.ico (ファビコン)
         * - publicフォルダ内の画像（ただし /images/flow_diagram.png は遮断対象に含める）、manifest.jsonなど
         */
        '/images/flow_diagram.png',
        '/((?!_next/static|_next/image|favicon.ico|manifest.json|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
    ],
}
