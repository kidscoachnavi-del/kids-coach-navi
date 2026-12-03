import React from 'react';
import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { fetchCoachByIdWithSlots } from '@/lib/kcn-coaches';
import KidsCoachNavbar from '@/components/kids-coach/Navbar';
import CoachProfileHeader from '@/components/kids-coach/CoachProfileHeader';
import BookingCalendarSection from '@/components/kids-coach/BookingCalendarSection';
import KidsCoachFooter from '@/components/kids-coach/Footer';
import JsonLd from '@/components/kids-coach/JsonLd';
import { ChevronRight, Shield } from 'lucide-react';

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://kids-coach-navi.com';

interface CoachPageProps {
  params: Promise<{
    id: string;
  }>;
}

export async function generateMetadata({
  params,
}: CoachPageProps): Promise<Metadata> {
  const { id } = await params;
  const { coach } = await fetchCoachByIdWithSlots(id);

  if (!coach) {
    return {
      title: 'コーチが見つかりません | キッズコーチナビ',
    };
  }

  const title = `${coach.name} コーチの詳細・予約 | キッズコーチナビ`;
  const description = `${coach.name} コーチ（${coach.title}）のマンツーマン出張レッスン予約。${coach.specialties.join('、')}などの得意種目。直近の空き日程から都度払いで予約可能。`;

  return {
    title,
    description,
    alternates: {
      canonical: `${SITE_URL}/coaches/${coach.id}`,
    },
    openGraph: {
      type: 'profile',
      locale: 'ja_JP',
      siteName: 'キッズコーチナビ',
      url: `${SITE_URL}/coaches/${coach.id}`,
      title,
      description,
      images: [
        {
          url: '/og-default.png',
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
  };
}

export default async function CoachDetailPage({ params }: CoachPageProps) {
  const { id } = await params;
  const { coach, slots } = await fetchCoachByIdWithSlots(id);

  if (!coach) {
    notFound();
  }

  const hasAvailableSlots = slots.some((s) => s.status === 'available');

  // AIO・検索エンジン向けのコーチ構造化データ（Person / Service / BreadcrumbList）
  const coachJsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Service',
      name: `${coach.name} コーチ 出張マンツーマン指導`,
      serviceType: coach.sports.join('・'),
      provider: {
        '@type': 'Person',
        name: coach.name,
        jobTitle: coach.title,
        description: coach.bio,
      },
      areaServed: coach.areas,
      offers: {
        '@type': 'Offer',
        price: coach.hourlyRate,
        priceCurrency: 'JPY',
        availability: hasAvailableSlots
          ? 'https://schema.org/InStock'
          : 'https://schema.org/PreOrder',
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'ホーム', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'コーチ一覧', item: `${SITE_URL}/coaches` },
        { '@type': 'ListItem', position: 3, name: `${coach.name} コーチ`, item: `${SITE_URL}/coaches/${coach.id}` },
      ],
    },
  ];

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#2C2B29] flex flex-col font-sans">
      <JsonLd data={coachJsonLd} />
      <KidsCoachNavbar />

      <main className="flex-1 py-6 md:py-10">
        {/* PC（lg以上）では予約カレンダーを横並びにするため表示幅を拡張 */}
        <div className="max-w-4xl lg:max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          {/* パンくずリスト */}
          <nav className="flex items-center gap-1.5 text-xs text-[#5E5B54] overflow-x-auto whitespace-nowrap font-bold">
            <Link href="/" className="hover:text-[#E3644F] transition-colors">
              ホーム
            </Link>
            <ChevronRight className="w-3.5 h-3.5 text-[#5E5B54]/60 shrink-0" strokeWidth={1.75} />
            <Link href="/coaches" className="hover:text-[#E3644F] transition-colors">
              コーチ一覧
            </Link>
            <ChevronRight className="w-3.5 h-3.5 text-[#5E5B54]/60 shrink-0" strokeWidth={1.75} />
            <span className="text-[#2C2B29] font-bold truncate">
              {coach.name} コーチ
            </span>
          </nav>

          {/* 1. コーチプロフィール詳細 */}
          <CoachProfileHeader coach={coach} />

          {/* 2. 予約日程カレンダー（直近2週間スロット）＆受講情報入力・決済 */}
          <BookingCalendarSection coach={coach} initialSlots={slots} />

          {/* 安心保証バナー */}
          <div className="p-6 rounded-3xl bg-white border border-[#EADBCC] flex items-start gap-4 shadow-xs">
            <div className="w-10 h-10 rounded-2xl bg-[#3E8E84]/10 text-[#3E8E84] flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div className="text-xs sm:text-sm leading-relaxed space-y-1">
              <h4 className="font-heading font-bold text-[#2C2B29] text-base">
                安心のカード事前決済・チャット調整＆雨天振替制度
              </h4>
              <p className="text-[#5E5B54]">
                ご希望の空き枠を選んでオンライン事前決済を行うと予約が確定し、専用チャットで実施場所や待ち合わせ詳細を調整できます（万が一条件が合意に至らなかった場合は実施前であれば全額返金いたします）。通常キャンセルは前日正午まで無料（受信時刻基準）、屋外の雨天時は開始2時間前までのご連絡で無償振替に対応します。
              </p>
            </div>
          </div>
        </div>
      </main>

      <KidsCoachFooter />
    </div>
  );
}
