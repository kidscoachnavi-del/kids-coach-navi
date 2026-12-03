'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Menu, X, ArrowUpRight, LogIn, LogOut, LayoutDashboard, MessageSquare } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

interface NavLinkItem {
  href: string;
  label: string;
  mobileLabel?: string;
  tone?: 'default' | 'accent' | 'muted';
}

const NAV_LINKS: NavLinkItem[] = [
  { href: '/#about', label: '選ばれる理由' },
  { href: '/coaches', label: 'コーチ一覧', mobileLabel: 'コーチ一覧・空き枠' },
  { href: '/sports', label: '種目一覧', mobileLabel: '種目から探す' },
  { href: '/#price', label: '料金・流れ', mobileLabel: '料金・ご利用の流れ' },
  {
    href: '/coach-recruit',
    label: 'コーチ募集・登録',
    mobileLabel: 'コーチ募集・登録',
    tone: 'muted',
  },
];

// 自然な活版フォント＆温かみのあるアイボリー調グローバルナビゲーション（認証状態に応じた導線表示対応）
export default function KidsCoachNavbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  useEffect(() => {
    // 環境変数未設定時もエラーを出さず未ログイン扱いへ安全フォールバック
    if (
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ) {
      return;
    }

    let mounted = true;
    const supabase = createClient();

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (mounted) {
          setIsAuthenticated(Boolean(data.session?.user));
        }
      })
      .catch(() => {
        if (mounted) {
          setIsAuthenticated(false);
        }
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) {
        setIsAuthenticated(Boolean(session?.user));
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  return (
    <header className="sticky top-0 z-40 bg-[#FDFBF7]/95 backdrop-blur-md border-b border-[#EADBCC]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between gap-3">
        {/* ブランドロゴ（幾何学カードアイコン ＋ Kids Coach Navi） */}
        <Link href="/" className="flex items-center gap-2.5 sm:gap-3 group shrink-0 min-w-0">
          <div className="relative w-7 h-9 shrink-0">
            <div className="absolute inset-0 bg-[#F7D668] rounded-md rotate-12 group-hover:rotate-6 transition-transform" />
            <div className="absolute top-1.5 left-1 w-2 h-2 bg-[#3E8E84] rounded-full" />
            <div className="absolute top-1.5 right-1 w-2 h-2 bg-[#E3644F] rotate-45" />
            <div className="absolute bottom-1.5 left-2.5 w-2 h-2 bg-[#88C8D8] rounded-xs" />
          </div>
          <div className="min-w-0">
            <span className="font-logo font-bold text-lg sm:text-xl xl:text-2xl tracking-tight text-[#2C2B29] block leading-none whitespace-nowrap">
              Kids Coach Navi
            </span>
            <span className="text-[10px] xl:text-xs text-[#5E5B54] font-bold tracking-wider block mt-0.5 whitespace-nowrap">
              キッズコーチナビ
            </span>
          </div>
        </Link>

        {/* PCナビゲーション（lg以上で1行横並び・折り返し禁止・縮小によるリンク重なり防止） */}
        <nav className="hidden lg:flex shrink-0 items-center gap-3.5 xl:gap-5 text-xs xl:text-sm font-bold text-[#2C2B29]">
          {NAV_LINKS.map((item) => {
            const toneClass =
              item.tone === 'accent'
                ? 'text-[#3E8E84] hover:text-[#2C2B29]'
                : item.tone === 'muted'
                ? 'text-[#5E5B54] hover:text-[#2C2B29]'
                : 'hover:text-[#E3644F]';
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`${toneClass} transition-colors whitespace-nowrap`}
              >
                {item.label}
              </Link>
            );
          })}
          {isAuthenticated && (
            <>
              <Link
                href="/chat"
                className="text-[#3E8E84] hover:text-[#2C2B29] transition-colors whitespace-nowrap"
              >
                予約・チャット
              </Link>
              <Link
                href="/coach/dashboard"
                className="text-[#5E5B54] hover:text-[#2C2B29] transition-colors whitespace-nowrap"
              >
                コーチ管理
              </Link>
            </>
          )}
        </nav>

        {/* 右側CTA・認証ボタン ＆ タブレット/モバイルメニューボタン */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {isAuthenticated ? (
            <form action="/auth/signout" method="post" className="hidden lg:block">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 border border-[#EADBCC] bg-white hover:border-[#2C2B29]/40 text-[#5E5B54] hover:text-[#2C2B29] text-xs font-bold px-3 py-2 rounded-full transition-colors whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                <span>ログアウト</span>
              </button>
            </form>
          ) : (
            <Link
              href="/login"
              className="hidden sm:inline-flex items-center gap-1.5 border border-[#EADBCC] bg-white hover:border-[#3E8E84] text-[#2C2B29] text-xs font-bold px-3.5 py-2 rounded-full transition-colors whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5 text-[#3E8E84] shrink-0" strokeWidth={1.75} />
              <span>ログイン</span>
            </Link>
          )}

          <Link
            href="/coaches"
            className="hidden sm:inline-flex items-center gap-1.5 bg-[#E3644F] hover:bg-[#d05540] text-white text-xs font-bold px-3.5 xl:px-4 py-2 xl:py-2.5 rounded-full shadow-xs transition-all whitespace-nowrap shrink-0"
          >
            <span>空き枠から探す</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
          </Link>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label={mobileMenuOpen ? 'メニューを閉じる' : 'メニューを開く'}
            aria-expanded={mobileMenuOpen}
            className="w-10 h-10 rounded-full border border-[#2C2B29]/30 flex lg:hidden items-center justify-center hover:bg-[#FCE7A2]/60 transition-colors cursor-pointer shrink-0"
          >
            {mobileMenuOpen ? (
              <X className="w-5 h-5 text-[#2C2B29]" strokeWidth={1.75} />
            ) : (
              <Menu className="w-5 h-5 text-[#2C2B29]" strokeWidth={1.75} />
            )}
          </button>
        </div>
      </div>

      {/* タブレット・モバイル用ドロワーメニュー（lg未満） */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-[#FDFBF7] border-b border-[#EADBCC] px-4 py-4 space-y-1.5">
          {NAV_LINKS.map((item) => {
            const toneClass =
              item.tone === 'accent'
                ? 'text-[#3E8E84]'
                : item.tone === 'muted'
                ? 'text-[#5E5B54]'
                : 'text-[#2C2B29]';
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`block py-2 px-3 rounded-xl font-bold text-sm ${toneClass} hover:bg-[#FCE7A2]/40`}
              >
                {item.mobileLabel || item.label}
              </Link>
            );
          })}

          {isAuthenticated ? (
            <div className="pt-2 mt-2 border-t border-[#EADBCC]/70 space-y-1.5">
              <Link
                href="/chat"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 py-2 px-3 rounded-xl font-bold text-sm text-[#3E8E84] hover:bg-[#FCE7A2]/40"
              >
                <MessageSquare className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span>予約・チャット</span>
              </Link>
              <Link
                href="/coach/dashboard"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 py-2 px-3 rounded-xl font-bold text-sm text-[#2C2B29] hover:bg-[#FCE7A2]/40"
              >
                <LayoutDashboard className="w-4 h-4 text-[#5E5B54] shrink-0" strokeWidth={1.75} />
                <span>コーチ管理画面</span>
              </Link>
              <form action="/auth/signout" method="post" className="pt-1">
                <button
                  type="submit"
                  className="w-full py-2.5 px-4 rounded-full border border-[#EADBCC] bg-white text-[#5E5B54] hover:text-[#2C2B29] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  <span>ログアウト</span>
                </button>
              </form>
            </div>
          ) : (
            <div className="pt-2 mt-2 border-t border-[#EADBCC]/70">
              <Link
                href="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="py-2.5 px-4 rounded-full border border-[#EADBCC] bg-white text-[#2C2B29] font-bold text-xs flex items-center justify-center gap-1.5 hover:border-[#3E8E84]"
              >
                <LogIn className="w-3.5 h-3.5 text-[#3E8E84] shrink-0" strokeWidth={1.75} />
                <span>ログイン</span>
              </Link>
            </div>
          )}

          <Link
            href="/coaches"
            onClick={() => setMobileMenuOpen(false)}
            className="sm:hidden mt-2 py-2.5 px-4 rounded-full bg-[#E3644F] text-white font-bold text-xs flex items-center justify-center gap-1.5"
          >
            <span>空き枠から探す</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
          </Link>
        </div>
      )}
    </header>
  );
}
