'use client';

import { useEffect } from 'react';
import Link from 'next/link';

export default function GlobalError({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    useEffect(() => {
        console.error('Root Layout error caught by global-error.tsx:', error);
    }, [error]);

    return (
        <html lang="ja">
            <body className="min-h-screen bg-[#FDFBF7] flex items-center justify-center p-4 font-sans text-[#2C2B29]">
                <div className="max-w-md w-full bg-white rounded-3xl border border-[#EADBCC] shadow-sm p-8 text-center space-y-6">
                    <div className="w-16 h-16 rounded-2xl bg-[#FCE7A2]/80 border border-[#EADBCC] text-[#E3644F] flex items-center justify-center mx-auto text-2xl font-bold">
                        !
                    </div>

                    <div className="space-y-2">
                        <h2 className="text-xl font-bold text-[#2C2B29] tracking-tight">
                            システムエラーが発生しました
                        </h2>
                        <p className="text-sm text-[#5E5B54] leading-relaxed">
                            一時的なシステム障害が発生しました。ページの再読み込みをお試しください。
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
                            className="w-full sm:w-auto px-5 py-2.5 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white font-bold text-sm transition-all shadow-xs cursor-pointer whitespace-nowrap"
                        >
                            再読み込みする
                        </button>
                        <Link
                            href="/"
                            className="w-full sm:w-auto px-5 py-2.5 rounded-full bg-[#FDFBF7] hover:bg-[#FCE7A2]/45 border border-[#EADBCC] hover:border-[#3E8E84] text-[#2C2B29] font-bold text-sm transition-all whitespace-nowrap"
                        >
                            トップページへ戻る
                        </Link>
                    </div>
                </div>
            </body>
        </html>
    );
}
