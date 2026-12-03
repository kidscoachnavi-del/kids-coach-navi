'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertCircle, RotateCcw, Home } from 'lucide-react';

export default function ErrorBoundary({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    useEffect(() => {
        // 開発者用ログ出力
        console.error('Unhandled Server Component render error caught by error.tsx:', error);
    }, [error]);

    return (
        <div className="min-h-[60vh] bg-[#FDFBF7] text-[#2C2B29] flex items-center justify-center p-4 font-sans">
            <div className="max-w-md w-full bg-white rounded-3xl border border-[#EADBCC] shadow-sm p-6 sm:p-8 text-center space-y-6">
                <div className="w-16 h-16 rounded-2xl bg-[#FCE7A2]/80 border border-[#EADBCC] text-[#E3644F] flex items-center justify-center mx-auto shadow-xs">
                    <AlertCircle className="w-8 h-8" strokeWidth={1.75} />
                </div>

                <div className="space-y-2">
                    <h2 className="font-heading text-xl font-bold text-[#2C2B29] tracking-tight">
                        一時的なエラーが発生しました
                    </h2>
                    <p className="text-sm text-[#5E5B54] leading-relaxed">
                        ページの読み込み中に一時的な通信エラーまたはタイムアウトが発生しました。再度お試しいただくか、しばらく経ってからアクセスしてください。
                    </p>
                    {error.digest && (
                        <p className="text-[11px] font-mono text-[#5E5B54] bg-[#FDFBF7] border border-[#EADBCC] py-1 px-2.5 rounded-md inline-block">
                            エラー識別コード: {error.digest}
                        </p>
                    )}
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                    <button
                        type="button"
                        onClick={() => reset()}
                        className="w-full sm:w-auto px-5 py-2.5 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white font-bold text-sm transition-all shadow-xs flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                        <RotateCcw className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                        <span>再試行する</span>
                    </button>
                    <Link
                        href="/"
                        className="w-full sm:w-auto px-5 py-2.5 rounded-full bg-[#FDFBF7] hover:bg-[#FCE7A2]/45 border border-[#EADBCC] hover:border-[#3E8E84] text-[#2C2B29] font-bold text-sm transition-all flex items-center justify-center gap-2 whitespace-nowrap"
                    >
                        <Home className="w-4 h-4 text-[#3E8E84] shrink-0" strokeWidth={1.75} />
                        <span>トップページへ戻る</span>
                    </Link>
                </div>
            </div>
        </div>
    );
}
