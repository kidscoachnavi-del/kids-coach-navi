import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, Mail } from 'lucide-react';

export default function AuthCodeErrorPage() {
    return (
        <div className="min-h-screen bg-[#FDFBF7] flex items-center justify-center p-4 font-sans text-[#2C2B29]">
            <Card className="w-full max-w-md shadow-sm border border-[#EADBCC] rounded-3xl overflow-hidden bg-white text-center p-6 sm:p-8">
                <CardHeader className="space-y-4 pt-4">
                    <div className="w-16 h-16 bg-rose-50 rounded-full flex items-center justify-center mx-auto border border-rose-200">
                        <AlertCircle className="h-8 w-8 text-[#E3644F]" />
                    </div>
                    <div className="space-y-2">
                        <h1 className="font-heading text-xl font-bold text-[#2C2B29] tracking-tight">
                            認証リンクの有効期限切れ・無効
                        </h1>
                        <CardDescription className="text-[#5E5B54] text-xs sm:text-sm leading-relaxed">
                            メールリンクまたはパスワード再設定リンクの有効期限が切れているか、別ブラウザ・端末で開かれたため認証を完了できませんでした。
                        </CardDescription>
                    </div>
                </CardHeader>
                <CardContent className="space-y-5 pb-6">
                    <p className="text-xs text-[#5E5B54] bg-[#FDFBF7] border border-[#EADBCC] p-4 rounded-2xl leading-relaxed text-left">
                        お手数ですが、ログイン画面の「メールリンク」タブまたはパスワード再設定画面から、同じ端末・ブラウザで再度リンクを発行してお試しください。
                    </p>
                    <div className="space-y-2.5">
                        <Button
                            asChild
                            className="w-full bg-[#3E8E84] hover:bg-[#32756d] text-white font-bold h-12 rounded-xl text-sm shadow-xs"
                        >
                            <Link href="/login">
                                <Mail className="mr-2 h-4 w-4" />
                                ログイン画面でメールリンクを再送信
                            </Link>
                        </Button>
                        <Button
                            asChild
                            variant="outline"
                            className="w-full border-[#EADBCC] text-[#2C2B29] hover:bg-[#FDFBF7] font-bold h-11 rounded-xl text-xs"
                        >
                            <Link href="/forgot-password">
                                パスワード設定・再設定画面へ
                            </Link>
                        </Button>
                        <Button asChild variant="link" className="w-full text-[#5E5B54] hover:text-[#2C2B29] text-xs font-bold">
                            <Link href="/">
                                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" /> トップページへ戻る
                            </Link>
                        </Button>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}
