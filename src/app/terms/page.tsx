import React from 'react';
import { Metadata } from 'next';
import Link from 'next/link';
import KidsCoachNavbar from '@/components/kids-coach/Navbar';
import KidsCoachFooter from '@/components/kids-coach/Footer';
import { ArrowLeft } from 'lucide-react';

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://kids-coach-navi.com';

export const metadata: Metadata = {
  title: '利用規約（受講者・保護者様向け） | キッズコーチナビ',
  description: 'キッズコーチナビ（運営：SWIM PARTNERS）の受講者・保護者様向け利用規約です。',
  alternates: {
    canonical: `${SITE_URL}/terms`,
  },
};

export default function TermsPage() {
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

          <article className="bg-white rounded-3xl border border-[#EADBCC] p-6 sm:p-10 shadow-xs space-y-6 text-xs sm:text-sm leading-relaxed text-[#5E5B54]">
            <header className="border-b border-[#EADBCC] pb-5 space-y-1.5">
              <span className="font-en text-[10px] font-extrabold tracking-widest uppercase text-[#3E8E84] block">
                TERMS OF SERVICE (FOR PARENTS)
              </span>
              <h1 className="font-heading text-xl sm:text-2xl font-bold text-[#2C2B29]">
                キッズコーチナビ 利用規約（保護者・受講者様向け）
              </h1>
              <p className="text-[11px] text-[#8A857B]">
                運営事業者：SWIM PARTNERS ／ 制定日：2026年12月1日 ／ 最終改定日：2026年12月3日
              </p>
            </header>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第1条（適用・本サービスの性質）</h2>
              <p>
                1. 本規約は、SWIM PARTNERS（以下「当社」といいます）が運営する出張個別スポーツ指導マッチングサービス「キッズコーチナビ」（以下「本サービス」といいます）を保護者様およびお子様（以下総称して「利用者」といいます）が利用する際の条件を定めるものです。<br />
                2. 当社は、利用者と本人確認済みコーチとのマッチングの場および決済代行システムを提供するものであり、個別の指導契約は利用者と担当コーチの間で成立します（コーチは当社の従業員ではありません）。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第2条（予約・事前決済・直接取引の禁止）</h2>
              <p>
                1. 利用者は、公開されている空き枠を選択し、Stripe を用いたクレジットカード事前決済を完了することで予約を確定させます。決済確定後、サイト内の専用チャットが開き、担当コーチと具体的な実施場所・待ち合わせ詳細を調整します。レッスン当日の現金手渡しは禁止します。<br />
                2. 利用者は、本サービスを通じて知り合ったコーチと当社を介さずに直接契約・金銭の授受（中抜き行為）を行ってはならず、専用チャット上で電話番号・SNSアカウント・メールアドレス等の個人連絡先を交換する行為を禁止します。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第3条（キャンセル・場所不合意時の返金・雨天振替）</h2>
              <p>
                1. 利用者都合によるキャンセル・日程変更は、レッスン前日正午（12:00）までに専用チャットまたはお問い合わせフォーム（/contact）へ送信された受信タイムスタンプを基準に無料で承ります。前日正午以降のキャンセルは返金対象外となります。<br />
                2. 予約・決済後の専用チャット調整において、実施場所や受講条件が双方で合意に至らなかった場合は、レッスン実施前であればお支払いいただいた受講料を全額返金いたします。<br />
                3. 屋外レッスンにおいて雨天等により実施が困難な場合は、レッスン開始2時間前までに専用チャットまたはお問い合わせフォームよりご連絡いただくことで、原則として既存予約のキャンセル・全額返金のうえ振替先の新規枠を再予約（または運営調整）する形で無償振替に対応いたします。<br />
                4. 担当コーチの都合によりレッスンが中止・キャンセルされた場合は、お支払いいただいた受講料を全額返金いたします。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第4条（お子様の安全管理・健康申告・全回立ち会い必須）</h2>
              <p>
                1. 利用者は、お子様の持病・アレルギー・既往歴・運動制限など安全管理上必要な事項を事前に申告するものとし、当日体調が優れない場合は無理な受講をさせないものとします。<br />
                2. お子様の安全確保のため、年齢を問わず全回のレッスンにおいて保護者様が会場付近に立ち会い、直ちに連絡・合流できる体制を保つことを必須とします（お子様単独での置き去り受講は禁止します）。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第5条（指導場所・施設ルール・入場料の負担）</h2>
              <p>
                営利目的の指導・個人指導が禁止されている公園や公営プール等の施設ではレッスンを実施できません。有料施設を利用する場合、コーチ自身の出張交通費および施設入場料はレッスン料金に含まれており、利用者が実費負担するのは保護者様およびお子様ご自身の施設入場料のみとします。また、各施設の規則を遵守するものとします。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第6条（禁止事項・反社会的勢力の排除）</h2>
              <p>
                1. 利用者は、コーチに対するハラスメント、無断での営利撮影・SNS公開、虚偽の申告・不正な異議申し立てを行ってはなりません。<br />
                2. 利用者は、現在および将来にわたり反社会的勢力に該当しないことを表明・確約するものとします。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第7条（免責事項・損害賠償の上限）</h2>
              <p>
                レッスン中の負傷・盗難・施設トラブル等について、当社は当社の責めに帰すべき事由により利用者に損害が生じた場合を除き責任を負いません。当社に軽過失があり損害賠償責任を負う場合の賠償額は、当該予約にかかるレッスン料金相当額を上限とします（当社に故意または重過失がある場合はこの上限を適用しません。その他法令上責任を制限できない場合も同様とします）。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第8条（本規約の変更）</h2>
              <p>
                1. 当社は、法令の改正、サービス内容の変更その他合理的な必要がある場合、民法第548条の4の定めに従い本規約を変更することがあります。<br />
                2. 本規約を変更する場合は、変更後の規約の内容および効力発生日を、効力発生日までに本サービス上の掲示またはメール通知等の適切な方法により周知します。変更後の効力発生日以降に利用者が本サービスを利用した場合、変更後の規約に同意したものとみなします。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第9条（準拠法・管轄裁判所）</h2>
              <p>
                本規約は日本法を準拠法とし、本サービスに関する一切の紛争については東京地方裁判所を第一審の専属的合意管轄裁判所とします。
              </p>
            </section>
          </article>
        </div>
      </main>

      <KidsCoachFooter />
    </div>
  );
}
