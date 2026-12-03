'use client'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { checkUpdatePasswordSession, updatePassword } from '@/app/actions/auth'
import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Eye, EyeOff, Loader2, Lock } from 'lucide-react'

function UpdatePasswordForm() {
    const [error, setError] = useState<string | null>(null)
    const [loading, setLoading] = useState(false)
    const [sessionStatus, setSessionStatus] = useState<'checking' | 'authenticated' | 'unauthenticated'>('checking')
    const [showPassword, setShowPassword] = useState(false)
    const [showConfirmPassword, setShowConfirmPassword] = useState(false)
    const searchParams = useSearchParams()
    const redirectTo = searchParams.get('redirectTo') || ''

    // 未ログイン状態でのアクセスをガード
    useEffect(() => {
        let active = true
        checkUpdatePasswordSession()
            .then((res) => {
                if (!active) return
                setSessionStatus(res.authenticated ? 'authenticated' : 'unauthenticated')
            })
            .catch(() => {
                if (!active) return
                setSessionStatus('unauthenticated')
            })
        return () => {
            active = false
        }
    }, [])

    const handleSubmit = async (formData: FormData) => {
        setLoading(true)
        setError(null)

        const result = await updatePassword(formData)
        if (result && result.error) {
            setError(result.error)
            setLoading(false)
        }
    }

    if (sessionStatus === 'checking') {
        return (
            <div className="flex items-center justify-center min-h-screen bg-[#FDFBF7] px-4">
                <Loader2 className="h-8 w-8 animate-spin text-[#3E8E84]" />
            </div>
        )
    }

    if (sessionStatus === 'unauthenticated') {
        const loginHref = redirectTo
            ? `/login?redirectTo=${encodeURIComponent(`/update-password?redirectTo=${redirectTo}`)}`
            : '/login?redirectTo=%2Fupdate-password'
        return (
            <div className="flex items-center justify-center min-h-screen bg-[#FDFBF7] px-4">
                <Card className="w-full max-w-md border-[#EADBCC] rounded-3xl">
                    <CardHeader className="text-center space-y-2">
                        <div className="mx-auto w-12 h-12 rounded-full bg-[#FDFBF7] border border-[#EADBCC] flex items-center justify-center">
                            <Lock className="h-5 w-5 text-[#3E8E84]" />
                        </div>
                        <CardTitle className="text-lg">ログインが必要です</CardTitle>
                        <CardDescription className="text-xs leading-relaxed">
                            パスワードの設定・変更を行うには、ログイン済みであるか、パスワード再設定メール内のリンクからアクセスする必要があります。
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        <Button asChild className="w-full bg-[#3E8E84] hover:bg-[#32756d] text-white">
                            <Link href="/forgot-password">パスワード再設定メールを送信する</Link>
                        </Button>
                        <Button asChild variant="outline" className="w-full">
                            <Link href={loginHref}>ログイン画面へ進む</Link>
                        </Button>
                    </CardContent>
                </Card>
            </div>
        )
    }

    return (
        <div className="flex items-center justify-center min-h-screen bg-[#FDFBF7] px-4">
            <Card className="w-full max-w-md">
                <CardHeader>
                    <CardTitle>新しいパスワードの設定</CardTitle>
                    <CardDescription>
                        新しいパスワード（8文字以上）を入力してください。
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <form action={handleSubmit} className="space-y-4">
                        <input type="hidden" name="redirectTo" value={redirectTo} />
                        <div className="space-y-2">
                            <Label htmlFor="password">新しいパスワード（8文字以上）</Label>
                            <div className="relative">
                                <Input
                                    id="password"
                                    name="password"
                                    type={showPassword ? "text" : "password"}
                                    required
                                    minLength={8}
                                    className="pr-10"
                                />
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                                    onClick={() => setShowPassword(!showPassword)}
                                >
                                    {showPassword ? (
                                        <EyeOff className="h-4 w-4 text-gray-500" />
                                    ) : (
                                        <Eye className="h-4 w-4 text-gray-500" />
                                    )}
                                    <span className="sr-only">{showPassword ? 'パスワードを隠す' : 'パスワードを表示'}</span>
                                </Button>
                            </div>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="confirmPassword">パスワード（確認）</Label>
                            <div className="relative">
                                <Input
                                    id="confirmPassword"
                                    name="confirmPassword"
                                    type={showConfirmPassword ? "text" : "password"}
                                    required
                                    minLength={8}
                                    className="pr-10"
                                />
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                                >
                                    {showConfirmPassword ? (
                                        <EyeOff className="h-4 w-4 text-gray-500" />
                                    ) : (
                                        <Eye className="h-4 w-4 text-gray-500" />
                                    )}
                                    <span className="sr-only">{showConfirmPassword ? 'パスワードを隠す' : 'パスワードを表示'}</span>
                                </Button>
                            </div>
                        </div>

                        {error && (
                            <p className="text-sm text-red-500 font-medium">{error}</p>
                        )}

                        <Button type="submit" className="w-full" disabled={loading}>
                            {loading ? '更新中...' : 'パスワードを更新'}
                        </Button>
                    </form>
                </CardContent>
            </Card>
        </div>
    )
}

export default function UpdatePasswordPage() {
    return (
        <Suspense fallback={
            <div className="flex items-center justify-center min-h-screen bg-[#FDFBF7]">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
        }>
            <UpdatePasswordForm />
        </Suspense>
    )
}
