import React from 'react';
import { Metadata } from 'next';
import Link from 'next/link';
import KidsCoachNavbar from '@/components/kids-coach/Navbar';
import CoachCard from '@/components/kids-coach/CoachCard';
import DemandRequestCard from '@/components/kids-coach/DemandRequestCard';
import KidsCoachFooter from '@/components/kids-coach/Footer';
import JsonLd from '@/components/kids-coach/JsonLd';
import { fetchApprovedCoachesWithSlots } from '@/lib/kcn-coaches';
import { SPORT_CATEGORIES } from '@/data/kids-coach-master';
import { ChevronRight, ShieldCheck, ArrowRight } from 'lucide-react';

export const dynamic = 'force-dynamic';

const SITE_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'https://kids-coach-navi.com';

const PAGE_TITLE =
  'コーチ一覧・本人確認済みスポーツコーチ | キッズコーチナビ';
const PAGE_DESCRIPTION =
  'キッズコーチナビに登録されている本人確認・事前審査済みのスポーツコーチ一覧。かけっこ・陸上、学校体育、水泳のマンツーマン出張指導に対応しています。';

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: `${SITE_URL}/coaches`,
  },
  openGraph: {
    type: 'website',
    locale: 'ja_JP',
    siteName: 'キッズコーチナビ',
    url: `${SITE_URL}/coaches`,
    title: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
    images: [
      {
        url: '/og-default.png',
        width: 1200,
        height: 630,
        alt: PAGE_TITLE,
      },
    ],
  },
};

export default async function CoachesIndexPage() {
  const { coaches, slots } = await fetchApprovedCoachesWithSlots();

  const itemListJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'キッズコーチナビ 承認済みコーチ一覧',
    numberOfItems: coaches.length,
    itemListElement: coaches.map((coach, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: `${coach.name} コーチ`,
      url: `${SITE_URL}/coaches/${coach.id}`,
    })),
  };

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#2C2B29] flex flex-col font-sans">
      <JsonLd data={itemListJsonLd} />
      <KidsCoachNavbar />

      <main className="flex-1 py-8 md:py-12">
        {/* PC（xl以上）でカード3列を並べられるよう表示幅を拡張 */}
        <div className="max-w-5xl xl:max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          {/* パンくずリスト */}
          <nav className="flex items-center gap-1.5 text-xs text-[#5E5B54] overflow-x-auto whitespace-nowrap font-bold">
            <Link href="/" className="hover:text-[#E3644F] transition-colors">
              ホーム
            </Link>
            <ChevronRight
              className="w-3.5 h-3.5 text-[#5E5B54]/60 shrink-0"
              strokeWidth={1.75}
            />
            <span className="text-[#2C2B29] font-bold truncate">
              コーチ一覧
            </span>
          </nav>

          {/* ページヘッダーHero */}
          <div className="bg-white rounded-3xl p-6 sm:p-10 border border-[#EADBCC] shadow-xs">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <span className="font-en text-[11px] font-extrabold tracking-widest text-[#E3644F] bg-orange-50 px-3 py-1 rounded-full">
                VERIFIED COACHES
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-[#3E8E84] bg-[#3E8E84]/10 px-3 py-1 rounded-full">
                <ShieldCheck className="w-3.5 h-3.5" strokeWidth={2} />
                <span>本人確認・事前審査済み</span>
              </span>
            </div>

            <h1 className="font-heading tracking-tight mb-3.5 space-y-1">
              <span className="block text-2xl sm:text-3xl lg:text-4xl font-extrabold text-[#2C2B29] leading-tight">
                コーチ一覧（{coaches.length}名）
              </span>
              <span className="block text-sm sm:text-base font-bold text-[#3E8E84] tracking-wide">
                本人確認済みパートナーコーチ
              </span>
            </h1>

            <p className="text-xs sm:text-sm text-[#5E5B54] leading-relaxed max-w-3xl mb-5">
              事前審査を通過した本人確認済みコーチをご紹介します。ご希望の種目やエリア・空き枠を確認して、お子様に合ったコーチをお探しいただけます。
            </p>

            {/* 種目別ページへのクイックリンク */}
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/sports"
                className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#2C2B29] text-white border border-[#2C2B29] hover:bg-[#E3644F] hover:border-[#E3644F] transition-colors"
              >
                種目一覧を見る
              </Link>
              {SPORT_CATEGORIES.map((item) => (
                <Link
                  key={item.slug}
                  href={`/sports/${item.slug}`}
                  className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#FDFBF7] text-[#5E5B54] border border-[#EADBCC] hover:border-[#2C2B29]/40 hover:text-[#2C2B29] transition-colors"
                >
                  {item.name}
                </Link>
              ))}
            </div>
          </div>

          {/* コーチ一覧本体 */}
          <div>
            {coaches.length > 0 ? (
              coaches.length === 1 ? (
                <div className="space-y-6">
                  <CoachCard
                    coach={coaches[0]}
                    slots={slots.filter((s) => s.coachId === coaches[0].id)}
                    wide
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                  {coaches.map((coach) => (
                    <CoachCard
                      key={coach.id}
                      coach={coach}
                      slots={slots.filter((s) => s.coachId === coach.id)}
                    />
                  ))}
                </div>
              )
            ) : (
              <div className="p-8 text-center text-[#5E5B54] bg-white rounded-3xl border border-[#EADBCC] text-xs space-y-3">
                <p className="font-bold text-[#2C2B29]">
                  現在、本人確認済みコーチを順次募集・審査中です。
                </p>
                <p>
                  下記リクエストフォームよりご希望をお寄せいただくと、対応コーチが登録され次第優先的にご案内します。
                </p>
                <div>
                  <Link
                    href="/coach-recruit"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#3E8E84] hover:text-[#2C6B63] underline underline-offset-4"
                  >
                    <span>指導経験のある方へ：初期パートナーコーチ募集を見る</span>
                    <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </Link>
                </div>
              </div>
            )}
          </div>

          {/* 種目・エリアリクエスト（需要データ収集） */}
          <DemandRequestCard />
        </div>
      </main>

      <KidsCoachFooter showCoachRecruit />
    </div>
  );
}
