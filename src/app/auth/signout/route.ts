import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

export async function POST() {
    const supabase = await createClient()

    // セッション有無に関わらず無条件で signOut を実行し、期限切れ・破損クッキーも確実に破棄する
    try {
        await supabase.auth.signOut()
    } catch (err) {
        console.error('Auth signout error:', err)
    }

    // ログイン画面へリダイレクト
    return redirect('/login')
}
