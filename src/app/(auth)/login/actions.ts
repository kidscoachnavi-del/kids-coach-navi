'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { resolveAppOrigin, sanitizeRedirectPath } from '@/lib/kcn-auth-guards'
import { z } from 'zod'

const loginSchema = z.object({
    email: z.string().email(),
    password: z.string().min(8),
})

const magicLinkSchema = z.object({
    email: z.string().email(),
})

/**
 * Supabase Auth の英語エラーメッセージを日本語へ正規化する
 */
function localizeLoginError(message?: string): string {
    const normalized = (message || '').toLowerCase()
    if (normalized.includes('invalid login credentials')) {
        return 'メールアドレスまたはパスワードが正しくありません。'
    }
    if (normalized.includes('email not confirmed')) {
        return 'メールアドレスの確認が完了していません。受信メール内のリンクをご確認ください。'
    }
    if (normalized.includes('too many requests') || normalized.includes('rate limit')) {
        return 'ログイン試行回数が上限に達しました。しばらく時間をおいて再度お試しください。'
    }
    return 'ログインに失敗しました。入力内容をご確認のうえ再度お試しください。'
}

export async function login(prevState: { error?: string }, formData: FormData) {
    const remember = formData.get('remember') === 'true'
    const redirectTo = sanitizeRedirectPath(formData.get('redirectTo') as string, '')
    const supabase = await createClient(remember)

    const email = formData.get('email') as string
    const password = formData.get('password') as string

    const validation = loginSchema.safeParse({ email, password })

    if (!validation.success) {
        return { error: 'メールアドレスまたはパスワード（8文字以上）の形式が正しくありません。' }
    }

    const { data: { user }, error } = await supabase.auth.signInWithPassword({
        email,
        password,
    })

    if (error) {
        console.warn('Login signInWithPassword error:', error.message)
        return { error: localizeLoginError(error.message) }
    }

    if (!user) {
        return redirect('/login')
    }

    const [{ data: kcnUser }, { data: profile }] = await Promise.all([
        supabase
            .from('kcn_users')
            .select('role')
            .eq('id', user.id)
            .maybeSingle(),
        supabase
            .from('profiles')
            .select('role')
            .eq('id', user.id)
            .maybeSingle(),
    ])

    const isAdminEmail = user.email?.toLowerCase() === 'info@swim-partners.com'
    // ロール未取得時の安全なデフォルトは 'parent'（誤ってコーチ画面へ誘導しない）
    const role = isAdminEmail ? 'admin' : kcnUser?.role || profile?.role || 'parent'

    revalidatePath('/admin/kcn', 'page')
    revalidatePath('/coach/dashboard', 'page')
    revalidatePath('/chat', 'page')

    const defaultTarget =
        role === 'admin'
            ? '/admin/kcn'
            : role === 'parent'
                ? '/chat'
                : '/coach/dashboard'
    const targetUrl = redirectTo || defaultTarget

    redirect(targetUrl)
}

/**
 * 初回・パスワード未設定ユーザー向けに Magic Link（メールリンク）を送信する
 */
export async function sendMagicLink(
    prevState: { error?: string; success?: boolean; message?: string },
    formData: FormData
) {
    const rawEmail = (formData.get('email') as string | null)?.trim() || ''
    const safeNext = sanitizeRedirectPath(formData.get('redirectTo') as string, '')

    const validation = magicLinkSchema.safeParse({ email: rawEmail })
    if (!validation.success) {
        return { error: '正しいメールアドレスを入力してください。', success: false, message: '' }
    }

    const headersList = await headers()
    const origin = resolveAppOrigin(headersList.get('origin'), {
        NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
        NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    })

    const supabase = await createClient(true)
    const emailRedirectTo = safeNext
        ? `${origin}/auth/callback?next=${encodeURIComponent(safeNext)}`
        : `${origin}/auth/callback`

    const { error } = await supabase.auth.signInWithOtp({
        email: rawEmail,
        options: {
            shouldCreateUser: false,
            emailRedirectTo,
        },
    })

    if (error) {
        return {
            error:
                'ログインリンクの送信に失敗しました。ご登録済みのメールアドレスをご確認のうえ、少し時間をおいて再度お試しください。',
            success: false,
            message: '',
        }
    }

    return {
        error: '',
        success: true,
        message:
            'ログイン用リンクをメールでお送りしました。届いたメールのリンクをクリックしてログインしてください。',
    }
}
