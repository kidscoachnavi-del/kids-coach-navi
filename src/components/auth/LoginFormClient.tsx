'use client';

import { useActionState, useState, useEffect } from 'react';
import { login, sendMagicLink } from '@/app/(auth)/login/actions';
import LineLoginButton from '@/components/auth/LineLoginButton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Eye,
  EyeOff,
  Mail,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Checkbox } from '@/components/ui/checkbox';

const initialState = {
  error: '',
};

const initialMagicLinkState = {
  error: '',
  success: false,
  message: '',
};

function resolveLineErrorMessage(errorCode?: string | null): string | null {
  switch (errorCode) {
    case 'line_cancelled':
      return 'LINEログインがキャンセルされました。もう一度お試しいただくか、下のメールリンクからログインしてください。';
    case 'line_state_mismatch':
      return '認証セッションの有効期限が切れました。もう一度「LINEでログイン」ボタンを押してお試しください。';
    case 'line_email_conflict':
      return 'ご登録メールアドレスには既に別のLINEアカウントが連携されています。メールリンクからログインしてご確認ください。';
    case 'line_unavailable':
      return '現在LINEログインは準備中です。メールリンクまたはパスワードからログインしてください。';
    case 'rate_limited':
      return '短時間に多数のアクセスがありました。しばらく時間をおいて再度お試しください。';
    case 'line_oauth_error':
    case 'line_missing_code':
    case 'line_verify_failed':
    case 'line_account_error':
    case 'line_session_failed':
      return 'LINEログインの処理中にエラーが発生しました。時間をおいて再度お試しいただくか、メールリンクをご利用ください。';
    default:
      return null;
  }
}

export interface LoginFormClientProps {
  lineLoginEnabled: boolean;
}

export default function LoginFormClient({
  lineLoginEnabled,
}: LoginFormClientProps) {
  const [loginMode, setLoginMode] = useState<'magic_link' | 'password'>(
    'magic_link'
  );
  const [state, formAction, isPending] = useActionState(login, initialState);
  const [magicState, magicAction, isMagicPending] = useActionState(
    sendMagicLink,
    initialMagicLinkState
  );
  const [showPassword, setShowPassword] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = searchParams.get('redirectTo') || '';
  const queryError = searchParams.get('error');
  const lineErrorMessage = resolveLineErrorMessage(queryError);
  const isCoachRedirect = redirectTo.startsWith('/coach');

  useEffect(() => {
    router.prefetch('/admin/kcn');
    router.prefetch('/coach/dashboard');
    router.prefetch('/chat');
  }, [router]);

  const forgotPasswordHref = redirectTo
    ? `/forgot-password?redirectTo=${encodeURIComponent(redirectTo)}`
    : '/forgot-password';

  // コーチ主対象のため、redirectTo 未指定の LINE ログイン時は /coach/dashboard（既存保護者のメール紐付け時は callback 側でロール判定）
  const effectiveLineRedirect = redirectTo || '';

  return (
    <div className="relative min-h-screen flex items-center justify-center p-4 overflow-hidden bg-[#FDFBF7] font-sans text-[#2C2B29]">
      {/* Login Card */}
      <div className="bg-white w-full max-w-md p-6 sm:p-8 rounded-3xl border border-[#EADBCC] shadow-sm relative z-10">
        <div className="text-center mb-6 space-y-2">
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-3 group"
          >
            <div className="relative w-7 h-9 shrink-0">
              <div className="absolute inset-0 bg-[#F7D668] rounded-md rotate-12 group-hover:rotate-6 transition-transform" />
              <div className="absolute top-1.5 left-1 w-2 h-2 bg-[#3E8E84] rounded-full" />
              <div className="absolute top-1.5 right-1 w-2 h-2 bg-[#E3644F] rotate-45" />
              <div className="absolute bottom-1.5 left-2.5 w-2 h-2 bg-[#88C8D8] rounded-xs" />
            </div>
            <div className="text-left">
              <span className="font-logo font-bold text-xl tracking-tight text-[#2C2B29] block leading-none">
                Kids Coach Navi
              </span>
              <span className="text-[11px] text-[#5E5B54] font-bold tracking-wider block mt-0.5">
                キッズコーチナビ
              </span>
            </div>
          </Link>
          <h1 className="font-heading text-base font-bold text-[#2C2B29] pt-2">
            ログイン
          </h1>
        </div>

        {lineErrorMessage && (
          <Alert
            variant="destructive"
            className="mb-5 bg-red-50 border-red-200 text-red-600"
          >
            <AlertCircle className="h-4 w-4 text-red-500" />
            <AlertTitle>LINEログインエラー</AlertTitle>
            <AlertDescription>{lineErrorMessage}</AlertDescription>
          </Alert>
        )}

        {/* コーチ向け LINE ログイン導線（既存タブ上部・env 未設定時は非表示） */}
        {lineLoginEnabled && (
          <div className="mb-6 space-y-4">
            <div
              className={`rounded-2xl p-4 border space-y-2.5 ${
                isCoachRedirect
                  ? 'bg-[#06C755]/5 border-[#06C755]/35'
                  : 'bg-[#FDFBF7] border-[#EADBCC]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#2C2B29]">
                  コーチの方（ダッシュボード・新着チャット通知）
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#06C755]/15 text-[#047a34]">
                  コーチ推奨
                </span>
              </div>
              <LineLoginButton
                redirectTo={effectiveLineRedirect}
                label="LINEでログイン"
              />
              <p className="text-[11px] text-[#5E5B54] leading-relaxed">
                コーチ登録時のメールと自動照合してワンタップでログインできます。連携すると保護者様からのチャット新着通知もLINEで届きます。
              </p>
            </div>

            <div className="relative flex items-center py-0.5">
              <div className="grow border-t border-[#EADBCC]" />
              <span className="shrink-0 mx-3 text-[11px] font-bold text-[#5E5B54]">
                保護者の方・メールアドレスでログイン
              </span>
              <div className="grow border-t border-[#EADBCC]" />
            </div>
          </div>
        )}

        {/* ログイン方法切替タブ（初回・パスワード未設定の方も迷わないよう両方式を提供） */}
        <div className="grid grid-cols-2 gap-1.5 p-1 mb-6 rounded-2xl bg-[#FDFBF7] border border-[#EADBCC]">
          <button
            type="button"
            onClick={() => setLoginMode('magic_link')}
            className={`px-2.5 py-2.5 rounded-xl text-xs font-bold leading-snug transition-colors cursor-pointer ${
              loginMode === 'magic_link'
                ? 'bg-[#2C2B29] text-white shadow-2xs'
                : 'text-[#5E5B54] hover:text-[#2C2B29]'
            }`}
          >
            メールリンク
            <span className="block text-[10px] font-normal opacity-85">
              初回・PW未設定の方
            </span>
          </button>
          <button
            type="button"
            onClick={() => setLoginMode('password')}
            className={`px-2.5 py-2.5 rounded-xl text-xs font-bold leading-snug transition-colors cursor-pointer ${
              loginMode === 'password'
                ? 'bg-[#2C2B29] text-white shadow-2xs'
                : 'text-[#5E5B54] hover:text-[#2C2B29]'
            }`}
          >
            パスワード
            <span className="block text-[10px] font-normal opacity-85">
              設定済みの方
            </span>
          </button>
        </div>

        {loginMode === 'magic_link' ? (
          <form action={magicAction} className="space-y-5">
            <input type="hidden" name="redirectTo" value={redirectTo} />
            <p className="text-xs text-[#5E5B54] leading-relaxed bg-[#FDFBF7] p-3.5 rounded-xl border border-[#EADBCC]">
              ご予約時・コーチ登録時のメールアドレスを入力すると、パスワード不要のログイン用リンクをお送りします。
            </p>

            <div className="space-y-2">
              <Label
                htmlFor="magic-email"
                className="text-slate-600 text-xs uppercase tracking-wider font-semibold ml-1"
              >
                メールアドレス
              </Label>
              <Input
                id="magic-email"
                name="email"
                type="email"
                placeholder="coach@example.com"
                required
                className="bg-[#FDFBF7] border-[#EADBCC] text-slate-800 placeholder:text-slate-400 h-12 rounded-xl"
              />
            </div>

            {magicState?.error && (
              <Alert
                variant="destructive"
                className="bg-red-50 border-red-200 text-red-600"
              >
                <AlertCircle className="h-4 w-4 text-red-500" />
                <AlertTitle>送信エラー</AlertTitle>
                <AlertDescription>{magicState.error}</AlertDescription>
              </Alert>
            )}

            {magicState?.success && (
              <Alert className="bg-[#D2E7DF]/40 border-[#3E8E84]/40 text-[#2C2B29]">
                <CheckCircle2 className="h-4 w-4 text-[#3E8E84]" />
                <AlertTitle>メールを送信しました</AlertTitle>
                <AlertDescription>{magicState.message}</AlertDescription>
              </Alert>
            )}

            <Button
              type="submit"
              className="w-full h-12 bg-[#3E8E84] hover:bg-[#32756d] text-white font-bold tracking-wide rounded-xl shadow-sm transition-colors"
              disabled={isMagicPending}
            >
              {isMagicPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  送信中...
                </>
              ) : (
                <>
                  <Mail className="mr-2 h-4 w-4" />
                  ログインリンクを送信
                </>
              )}
            </Button>
          </form>
        ) : (
          <form action={formAction} className="space-y-6">
            <input type="hidden" name="redirectTo" value={redirectTo} />
            <div className="space-y-4">
              <div className="space-y-2">
                <Label
                  htmlFor="email"
                  className="text-slate-600 text-xs uppercase tracking-wider font-semibold ml-1"
                >
                  メールアドレス
                </Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  placeholder="coach@example.com"
                  required
                  className="bg-[#FDFBF7] border-[#EADBCC] text-slate-800 placeholder:text-slate-400 h-12 rounded-xl transition-all"
                />
              </div>
              <div className="space-y-2">
                <Label
                  htmlFor="password"
                  className="text-slate-600 text-xs uppercase tracking-wider font-semibold ml-1"
                >
                  パスワード
                </Label>
                <div className="relative">
                  <Input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    className="bg-[#FDFBF7] border-[#EADBCC] text-slate-800 placeholder:text-slate-400 h-12 rounded-xl pr-10 transition-all"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="absolute right-1 top-1 h-10 w-10 text-slate-400 hover:text-primary hover:bg-transparent"
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                    <span className="sr-only">
                      {showPassword ? 'パスワードを隠す' : 'パスワードを表示'}
                    </span>
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex items-center space-x-2">
              <Checkbox
                id="remember"
                name="remember"
                value="true"
                className="border-slate-300 data-[state=checked]:bg-primary data-[state=checked]:border-primary"
              />
              <Label
                htmlFor="remember"
                className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 text-slate-500 cursor-pointer"
              >
                ログイン状態を維持する
              </Label>
            </div>

            {state?.error && (
              <Alert
                variant="destructive"
                className="bg-red-50 border-red-200 text-red-600"
              >
                <AlertCircle className="h-4 w-4 text-red-500" />
                <AlertTitle>エラー</AlertTitle>
                <AlertDescription>{state.error}</AlertDescription>
              </Alert>
            )}

            <Button
              type="submit"
              className="w-full h-12 bg-gradient-to-r from-primary to-blue-500 hover:from-primary/90 hover:to-blue-600 text-white font-bold tracking-wide rounded-xl shadow-lg shadow-primary/20 hover:shadow-primary/40 transition-all duration-300"
              disabled={isPending}
            >
              {isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  認証中...
                </>
              ) : (
                'ログイン'
              )}
            </Button>
          </form>
        )}

        <div className="mt-8 text-center space-y-2.5">
          <Link
            href={forgotPasswordHref}
            className="block text-xs text-slate-500 hover:text-primary transition-colors"
          >
            パスワードの設定・再設定はこちら
          </Link>
          <Link
            href="/coach/onboarding"
            className="block text-xs font-bold text-[#3E8E84] hover:underline"
          >
            コーチ新規登録・審査申請はこちら →
          </Link>
        </div>
      </div>
    </div>
  );
}
