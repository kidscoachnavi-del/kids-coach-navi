import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { sanitizeRedirectPath } from '@/lib/kcn-auth-guards'

export async function GET(request: Request) {
    const { searchParams, origin } = new URL(request.url)
    const code = searchParams.get('code')
    const rawNext = searchParams.get('next')
    const safeNext = sanitizeRedirectPath(rawNext, '')

    if (code) {
        const supabase = await createClient()
        const { error } = await supabase.auth.exchangeCodeForSession(code)

        if (!error) {
            if (safeNext && safeNext !== '/') {
                return NextResponse.redirect(`${origin}${safeNext}`)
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
        } else {
            console.error('Auth callback code exchange error:', error)
        }
    } else {
        console.error('Auth callback missing code parameter')
    }

    return NextResponse.redirect(`${origin}/auth/auth-code-error`)
}
