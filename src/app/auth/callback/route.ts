import { NextResponse } from 'next/server'
import type { EmailOtpType } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { resolveAppOrigin, sanitizeRedirectPath } from '@/lib/kcn-auth-guards'

const VALID_EMAIL_OTP_TYPES = new Set<EmailOtpType>([
    'signup',
    'invite',
    'magiclink',
    'recovery',
    'email_change',
    'email',
])

export async function GET(request: Request) {
    const { searchParams, origin: requestOrigin } = new URL(request.url)
    const origin = resolveAppOrigin(requestOrigin, {
        NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
        NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    })
    const code = searchParams.get('code')
    const tokenHash = searchParams.get('token_hash')
    const rawType = searchParams.get('type')
    const rawNext = searchParams.get('next')
    const safeNext = sanitizeRedirectPath(rawNext, '')

    const supabase = await createClient()
    let authenticated = false

    // 1. クロスデバイス対応（メールアプリ等から別ブラウザで開いた場合）: token_hash + type で検証
    if (tokenHash && rawType && VALID_EMAIL_OTP_TYPES.has(rawType as EmailOtpType)) {
        const { error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: rawType as EmailOtpType,
        })
        if (!error) {
            authenticated = true
        } else {
            console.error('Auth callback verifyOtp error:', error)
        }
    } else if (code) {
        // 2. PKCE フロー: 認可コードをセッションへ交換
        const { error } = await supabase.auth.exchangeCodeForSession(code)
        if (!error) {
            authenticated = true
        } else {
            console.error('Auth callback code exchange error:', error)
        }
    } else {
        console.error('Auth callback missing code or token_hash parameter')
    }

    if (authenticated) {
        if (safeNext && safeNext !== '/') {
            return NextResponse.redirect(`${origin}${safeNext}`)
        }

        // recovery タイプで next 未指定の場合はパスワード設定画面へ誘導
        if (rawType === 'recovery') {
            return NextResponse.redirect(`${origin}/update-password`)
        }

        const { data: { user } } = await supabase.auth.getUser()
        let roleTarget = '/'
        if (user) {
            if (user.email?.toLowerCase() === 'info@swim-partners.com') {
                roleTarget = '/admin/kcn'
            } else {
                const { data: kcnUser } = await supabase
                    .from('kcn_users')
                    .select('role')
                    .eq('id', user.id)
                    .maybeSingle()

                if (kcnUser?.role === 'admin') {
                    roleTarget = '/admin/kcn'
                } else if (kcnUser?.role === 'coach') {
                    roleTarget = '/coach/dashboard'
                } else if (kcnUser?.role === 'parent') {
                    roleTarget = '/chat'
                }
            }
        }

        return NextResponse.redirect(`${origin}${roleTarget}`)
    }

    return NextResponse.redirect(`${origin}/auth/auth-code-error`)
}
