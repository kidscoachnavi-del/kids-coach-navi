import { createClient } from '@/lib/supabase/server'
import { resolveAppOrigin } from '@/lib/kcn-auth-guards'
import { NextResponse, type NextRequest } from 'next/server'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
    const supabase = await createClient()

    // セッション有無に関わらず無条件で signOut を実行し、期限切れ・破損クッキーも確実に破棄する
    try {
        await supabase.auth.signOut()
    } catch (err) {
        console.error('Auth signout error:', err)
    }

    const origin = resolveAppOrigin(request.nextUrl.origin, {
        NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
        NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    })

    // 303 See Other で POST -> GET へ変換し、/login での 405 Method Not Allowed を防止する
    return NextResponse.redirect(new URL('/login', origin), { status: 303 })
}
