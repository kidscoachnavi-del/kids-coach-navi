import React from 'react';
import { Metadata } from 'next';
import Link from 'next/link';
import KidsCoachNavbar from '@/components/kids-coach/Navbar';
import KidsCoachFooter from '@/components/kids-coach/Footer';
import { ArrowLeft } from 'lucide-react';

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://kids-coach-navi.com';

export const metadata: Metadata = {
  title: '特定商取引法に基づく表記 | キッズコーチナビ',
  description: 'キッズコーチナビ（運営：SWIM PARTNERS）の特定商取引法に基づく表記です。',
  alternates: {
    canonical: `${SITE_URL}/tokushoho`,
  },
};

export default function TokushohoPage() {
  const rows = [
    { label: '運営事業者', value: 'SWIM PARTNERS' },
    { label: '運営責任者', value: '新吉 航大' },
    { label: '所在地', value: '〒150-0021 東京都渋谷区恵比寿西２丁目４−８ ウィンド恵比寿ビル 8F' },
    { label: '電話番号', value: 'ご請求があった場合、遅滞なく開示いたします' },
    {
      label: 'お問い合わせ先',
      value: '本サービス内のお問い合わせフォーム（/contact）または info.swimpartners@gmail.com よりご連絡ください。',
    },
    {
      label: 'お問い合わせ受付時間',
      value: 'お問い合わせフォーム・メールは24時間受け付けております。運営事務局より通常1〜2営業日以内にご返信いたします（年末年始等の休業日を除く）。',
    },
    { label: 'サービス名称', value: 'キッズコーチナビ（Kids Coach Navi）' },
    {
      label: '販売価格（レッスン料金）',
      value: 'コーチ・レッスンごとに設定された金額（1コマ60分 最低5,000円〜／コーチの出張交通費およびコーチ分の施設入場料を含む税込料金）。入会金・月会費は無料です。',
    },
    {
      label: '商品代金以外の必要料金',
      value: 'プール等の有料施設を利用される場合の、保護者様およびお子様ご自身の施設入場料のみ実費をご負担いただきます。',
    },
    {
      label: 'お支払い方法・時期',
      value: 'クレジットカード事前決済（Stripe利用）。予約確定時に決済が行われます（引き落とし時期はご利用のカード会社の規定に準じます）。',
    },
    {
      label: '役務の提供時期',
      value: 'ご予約確定いただいた指定日時に担当コーチが出張指導を行います。',
    },
    {
      label: 'キャンセル・返金・振替について',
      value:
        '通常のご変更・キャンセルは、レッスン前日正午（12:00）までに専用チャットまたはお問い合わせフォーム（/contact）へ送信された受信タイムスタンプ基準で無料（全額返金）です。決済後のチャット調整で実施場所や条件が合意に至らなかった場合も、レッスン実施前であれば全額返金いたします。屋外レッスンの雨天時は開始2時間前までのご連絡で既存予約の返金・振替枠再予約（または運営調整）により無償振替に対応します。前日正午以降の保護者様都合キャンセルは返金対象外です。コーチ都合による中止の場合は全額返金いたします。',
    },
  ];

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#2C2B29] flex flex-col font-sans">
      <KidsCoachNavbar />

      <main className="flex-1 py-8 sm:py-12">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-6">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#5E5B54] hover:text-[#E3644F] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
            <span>トップページへ戻る</span>
          </Link>

          <article className="bg-white rounded-3xl border border-[#EADBCC] p-6 sm:p-10 shadow-xs space-y-6">
            <header className="border-b border-[#EADBCC] pb-5 space-y-1.5">
              <span className="font-en text-[10px] font-extrabold tracking-widest uppercase text-[#3E8E84] block">
                SPECIFIED COMMERCIAL TRANSACTIONS ACT
              </span>
              <h1 className="font-heading text-xl sm:text-2xl font-bold text-[#2C2B29]">
                特定商取引法に基づく表記
              </h1>
            </header>

            <dl className="divide-y divide-[#EADBCC]/70 text-xs sm:text-sm">
              {rows.map((row) => (
                <div
                  key={row.label}
                  className="py-3.5 grid grid-cols-1 sm:grid-cols-12 gap-1.5 sm:gap-4"
                >
                  <dt className="sm:col-span-4 font-bold text-[#2C2B29]">
                    {row.label}
                  </dt>
                  <dd className="sm:col-span-8 text-[#5E5B54] leading-relaxed">
                    {row.label === 'お問い合わせ先' ? (
                      <>
                        <Link
                          href="/contact"
                          className="font-bold text-[#3E8E84] underline hover:text-[#2f7169]"
                        >
                          お問い合わせフォーム
                        </Link>
                        、または{' '}
                        <a
                          href="mailto:info.swimpartners@gmail.com"
                          className="font-en font-bold text-[#3E8E84] underline hover:text-[#2f7169]"
                        >
                          info.swimpartners@gmail.com
                        </a>{' '}
                        よりご連絡ください（電話番号につきましてもご請求があった場合、遅滞なく開示いたします）。
                      </>
                    ) : row.label === 'キャンセル・返金・振替について' ? (
                      <>
                        通常のご変更・キャンセルは、レッスン前日正午（12:00）までに専用チャットまたは
                        <Link
                          href="/contact"
                          className="font-bold text-[#3E8E84] underline hover:text-[#2f7169] mx-0.5"
                        >
                          お問い合わせフォーム
                        </Link>
                        へ送信された受信タイムスタンプ基準で無料（全額返金）です。決済後のチャット調整で実施場所や条件が合意に至らなかった場合も、レッスン実施前であれば全額返金いたします。屋外レッスンの雨天時は開始2時間前までのご連絡で既存予約の返金・振替枠再予約（または運営調整）により無償振替に対応します。前日正午以降の保護者様都合キャンセルは返金対象外です。コーチ都合による中止の場合は全額返金いたします。
                      </>
                    ) : (
                      row.value
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </article>
        </div>
      </main>

      <KidsCoachFooter />
    </div>
  );
}
