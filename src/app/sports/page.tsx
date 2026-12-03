import React from 'react';
import { Metadata } from 'next';
import Link from 'next/link';
import KidsCoachNavbar from '@/components/kids-coach/Navbar';
import DemandRequestCard from '@/components/kids-coach/DemandRequestCard';
import KidsCoachFooter from '@/components/kids-coach/Footer';
import JsonLd from '@/components/kids-coach/JsonLd';
import {
  SPORT_CATEGORIES,
  AREA_LIST,
  SPORT_VISUALS,
} from '@/data/kids-coach-master';
import { ChevronRight, Check, ArrowRight, MapPin } from 'lucide-react';

const SITE_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'https://kids-coach-navi.com';

const PAGE_TITLE =
  '種目一覧・子ども向け出張スポーツ指導 | キッズコーチナビ';
const PAGE_DESCRIPTION =
  'かけっこ・陸上、学校体育克服（逆上がり・跳び箱・縄跳び）、水泳の子ども向け出張マンツーマン指導。東京都内6区（世田谷区・目黒区・港区・渋谷区・品川区・新宿区）を中心に本人確認済みコーチが指導します。';

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: `${SITE_URL}/sports`,
  },
  openGraph: {
    type: 'website',
    locale: 'ja_JP',
    siteName: 'キッズコーチナビ',
    url: `${SITE_URL}/sports`,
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

export default function SportsIndexPage() {
  const itemListJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'キッズコーチナビ 対応種目一覧',
    itemListElement: SPORT_CATEGORIES.map((category, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: category.name,
      url: `${SITE_URL}/sports/${category.slug}`,
    })),
  };

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#2C2B29] flex flex-col font-sans">
      <JsonLd data={itemListJsonLd} />
      <KidsCoachNavbar />

      <main className="flex-1 py-8 md:py-12">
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
            <span className="text-[#2C2B29] font-bold truncate">種目一覧</span>
          </nav>

          {/* ページヘッダーHero */}
          <div className="bg-white rounded-3xl p-6 sm:p-10 border border-[#EADBCC] shadow-xs">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <span className="font-en text-[11px] font-extrabold tracking-widest text-[#E3644F] bg-orange-50 px-3 py-1 rounded-full">
                SPORTS CATEGORIES
              </span>
              <span className="text-xs font-bold text-[#3E8E84] bg-[#3E8E84]/10 px-3 py-1 rounded-full">
                全{SPORT_CATEGORIES.length}種目対応
              </span>
            </div>

            <h1 className="font-heading tracking-tight mb-3.5 space-y-1">
              <span className="block text-2xl sm:text-3xl lg:text-4xl font-extrabold text-[#2C2B29] leading-tight">
                種目から探す
              </span>
              <span className="block text-sm sm:text-base font-bold text-[#3E8E84] tracking-wide">
                子ども向け出張マンツーマンレッスン
              </span>
            </h1>

            <p className="text-xs sm:text-sm text-[#5E5B54] leading-relaxed max-w-3xl">
              お子様の年齢や「できるようになりたい！」に合わせて、事前審査を通過した本人確認済みコーチが60分間の個別カリキュラムで指導します。気になる種目を選んで、対応エリアや担当コーチをご覧ください。
            </p>
          </div>

          {/* 種目カード一覧 */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {SPORT_CATEGORIES.map((category) => {
              const visual =
                SPORT_VISUALS[category.slug] || SPORT_VISUALS.running;
              return (
                <Link
                  key={category.slug}
                  href={`/sports/${category.slug}`}
                  className="group bg-white rounded-3xl border border-[#EADBCC] hover:border-[#E3644F] shadow-xs transition-all duration-200 flex flex-col justify-between overflow-hidden"
                >
                  <div className="p-6 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-en text-[10px] font-extrabold tracking-widest text-[#E3644F] bg-orange-50 px-2.5 py-1 rounded-full">
                        {category.code}
                      </span>
                      <span className="text-[11px] font-bold text-[#3E8E84] bg-[#3E8E84]/10 px-2.5 py-1 rounded-full">
                        {category.badge}
                      </span>
                    </div>

                    {/* イラストモチーフ */}
                    <div className="relative w-32 h-32 mx-auto flex items-center justify-center my-2">
                      <div className={`absolute inset-2 ${visual.shapeClass}`} />
                      <img
                        src={visual.src}
                        alt={visual.alt}
                        className="relative z-10 w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>

                    <div>
                      <h2 className="font-heading text-xl font-extrabold text-[#2C2B29] group-hover:text-[#E3644F] transition-colors mb-2">
                        {category.name}
                      </h2>
                      <p className="text-xs text-[#5E5B54] leading-relaxed">
                        {category.shortDesc}
                      </p>
                    </div>

                    {/* サブカテゴリーピル */}
                    <div className="flex flex-wrap gap-1.5">
                      {category.subCategories.map((sub, i) => (
                        <span
                          key={i}
                          className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-[#FDFBF7] text-[#2C2B29] border border-[#EADBCC]"
                        >
                          <Check
                            className="w-3 h-3 text-[#3E8E84] shrink-0"
                            strokeWidth={2}
                          />
                          <span>{sub}</span>
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* カードフッター */}
                  <div className="px-6 py-4 bg-[#FDFBF7] border-t border-[#EADBCC]/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="text-[10px] text-[#5E5B54] font-bold block">
                        推奨年齢: {category.recommendedAges}
                      </span>
                      <span className="font-en text-sm font-extrabold text-[#E3644F]">
                        ¥{category.priceFrom.toLocaleString()}〜
                      </span>
                      <span className="text-[11px] text-[#5E5B54] ml-1">
                        / 60分
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 font-bold text-[#3E8E84] group-hover:text-[#E3644F] transition-colors whitespace-nowrap shrink-0">
                      <span>詳しく見る</span>
                      <ArrowRight
                        className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform shrink-0"
                        strokeWidth={1.75}
                      />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>

          {/* コーチ一覧・エリア案内 */}
          <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#EADBCC] shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <h2 className="font-heading text-base sm:text-lg font-bold text-[#2C2B29] flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#E3644F]" strokeWidth={1.75} />
                <span>対応エリア：{AREA_LIST.map((a) => a.name).join('・')}</span>
              </h2>
              <p className="text-xs text-[#5E5B54]">
                登録されている本人確認済みコーチの一覧からも、得意種目や空き枠をご確認いただけます。
              </p>
            </div>
            <Link
              href="/coaches"
              className="shrink-0 inline-flex items-center gap-1.5 bg-[#2C2B29] hover:bg-[#E3644F] text-white text-xs font-bold px-5 py-3 rounded-full transition-colors"
            >
              <span>コーチ一覧を見る</span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
            </Link>
          </div>

          {/* 種目・エリアリクエスト */}
          <DemandRequestCard />
        </div>
      </main>

      <KidsCoachFooter showCoachRecruit />
    </div>
  );
}
