'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { resolveAppOrigin, sanitizeRedirectPath } from '@/lib/kcn-auth-guards'

/**
 * Supabase Auth のパスワード更新エラーを日本語化する
 */
function localizePasswordUpdateError(message?: string): string {
    const normalized = (message || '').toLowerCase()
    if (normalized.includes('session missing') || normalized.includes('not authenticated')) {
        return 'ログインセッションが確認できません。再設定メールのリンクから開き直してください。'
    }
    if (normalized.includes('same password') || normalized.includes('different from the old')) {
        return '現在と同じパスワードは設定できません。別のパスワードを入力してください。'
    }
    if (normalized.includes('weak') || normalized.includes('short')) {
        return 'パスワードが脆弱です。8文字以上で推測されにくいパスワードを設定してください。'
    }
    return 'パスワードの更新に失敗しました。時間をおいて再度お試しください。'
}

/**
 * パスワード更新画面のログインセッション有無を確認する
 */
export async function checkUpdatePasswordSession(): Promise<{ authenticated: boolean }> {
    try {
        const supabase = await createClient()
        const {
            data: { user },
            error,
        } = await supabase.auth.getUser()
        return { authenticated: Boolean(!error && user) }
    } catch {
        return { authenticated: false }
    }
}

export async function updatePassword(formData: FormData) {
    const password = (formData.get('password') as string | null) ?? ''
    const confirmPassword = (formData.get('confirmPassword') as string | null) ?? ''
    const safeRedirect = sanitizeRedirectPath(formData.get('redirectTo') as string, '')

    if (password !== confirmPassword) {
        return { error: 'パスワードが一致しません。' }
    }

    if (password.length < 8) {
        return { error: 'パスワードは8文字以上である必要があります。' }
    }

    const supabase = await createClient()

    // 未ログイン状態での更新試行を事前にガード
    const {
        data: { user: currentUser },
        error: userError,
    } = await supabase.auth.getUser()
    if (userError || !currentUser) {
        return {
            error: 'ログインセッションが確認できません。再設定メールのリンクから開き直してください。',
        }
    }

    // 1. Supabase Auth のパスワードを更新
    const { error: authError } = await supabase.auth.updateUser({
        password: password
    })

    if (authError) {
        console.warn('Update Password Error:', authError.message)
        return { error: localizePasswordUpdateError(authError.message) }
    }

    // 2. プロフィールフラグとロールを取得
    const user = currentUser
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
