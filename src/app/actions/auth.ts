'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { resolveAppOrigin, sanitizeRedirectPath } from '@/lib/kcn-auth-guards'

export async function updatePassword(formData: FormData) {
    const password = formData.get('password') as string
    const confirmPassword = formData.get('confirmPassword') as string
    const safeRedirect = sanitizeRedirectPath(formData.get('redirectTo') as string, '')

    if (password !== confirmPassword) {
        return { error: 'パスワードが一致しません。' }
    }

    if (password.length < 6) {
        return { error: 'パスワードは6文字以上である必要があります。' }
    }

    const supabase = await createClient()

    // 1. Supabase Auth のパスワードを更新
    const { error: authError } = await supabase.auth.updateUser({
        password: password
    })

    if (authError) {
        return { error: `パスワード更新エラー: ${authError.message}` }
    }

    // 2. プロフィールフラグとロールを取得
    const { data: { user } } = await supabase.auth.getUser()
    let targetPath = safeRedirect || '/'

    if (user) {
        const { error: profileError } = await supabase
            .from('profiles')
            .update({ must_change_password: false })
            .eq('id', user.id)

        if (profileError) {
            console.error('Profile flag update error:', profileError)
        }

        if (!safeRedirect) {
            const { data: kcnUser } = await supabase
                .from('kcn_users')
                .select('role')
                .eq('id', user.id)
                .maybeSingle()

            if (kcnUser?.role === 'admin' || user.email?.toLowerCase() === 'info@swim-partners.com') {
                targetPath = '/admin/kcn'
            } else if (kcnUser?.role === 'coach') {
                targetPath = '/coach/dashboard'
            } else if (kcnUser?.role === 'parent') {
                targetPath = '/chat'
            }
        }
    }

    // 3. 指定先またはロール別の画面へ遷移
    redirect(targetPath)
}

export async function resetPassword(formData: FormData) {
    const email = (formData.get('email') as string | null)?.trim() || ''
    const safeRedirect = sanitizeRedirectPath(formData.get('redirectTo') as string, '')
    const supabase = await createClient()
    const headersList = await headers()
    const origin = resolveAppOrigin(headersList.get('origin'), {
        NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
        NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    })

    if (!email) {
        return { error: 'メールアドレスを入力してください。' }
    }

    const nextTarget = safeRedirect
        ? `/update-password?redirectTo=${encodeURIComponent(safeRedirect)}`
        : '/update-password'

    const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(nextTarget)}`,
    })

    if (error) {
        console.error('Reset Password Error:', error)
        return { error: 'メールの送信に失敗しました。時間をおいて再試行してください。' }
    }

    return { success: true }
}
