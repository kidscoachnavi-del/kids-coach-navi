import React from 'react';
import { Metadata } from 'next';
import Link from 'next/link';
import KidsCoachNavbar from '@/components/kids-coach/Navbar';
import KidsCoachFooter from '@/components/kids-coach/Footer';
import { ArrowLeft } from 'lucide-react';

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://kids-coach-navi.com';

export const metadata: Metadata = {
  title: 'プライバシーポリシー | キッズコーチナビ',
  description: 'キッズコーチナビ（運営：SWIM PARTNERS）のプライバシーポリシーです。',
  alternates: {
    canonical: `${SITE_URL}/privacy`,
  },
};

export default function PrivacyPage() {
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
                PRIVACY POLICY
              </span>
              <h1 className="font-heading text-xl sm:text-2xl font-bold text-[#2C2B29]">
                プライバシーポリシー
              </h1>
              <p className="text-[11px] text-[#8A857B]">
                運営事業者：SWIM PARTNERS ／ 運営責任者：新吉 航大（〒150-0021 東京都渋谷区恵比寿西２丁目４−８ ウィンド恵比寿ビル 8F）
              </p>
              <p className="text-[11px] text-[#8A857B]">
                制定日：2026年12月1日 ／ 最終改定日：2026年12月3日
              </p>
            </header>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">1. 収集する個人情報</h2>
              <p>
                当社は、本サービスの提供にあたり、保護者様・お子様・コーチの氏名、メールアドレス、電話番号、年齢・学年、レッスンのご希望内容・お問い合わせ内容、およびコーチのプロフィール用顔写真・登録時カメラ撮影画像・経歴・資格情報を取得します。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">2. 個人情報の利用目的</h2>
              <p>当社は、取得した個人情報を以下の目的の範囲内で利用します。</p>
              <ul className="list-disc pl-5 space-y-1">
                <li>レッスンの予約受付、担当コーチとのマッチングおよび専用チャットによる実施場所・日程調整のため</li>
                <li>受講料の事前決済、返金処理、およびコーチへの報酬送金手続のため</li>
                <li>コーチの登録審査、なりすまし防止、公的身分証等による本人確認および安全管理・通報対応のため</li>
                <li>お問い合わせ、キャンセル・振替依頼、種目・エリアリクエストへの回答およびご案内連絡のため</li>
                <li>利用規約違反・不正行為の調査・防止、および本サービスの品質向上・機能改善のため</li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">3. クレジットカード情報・身分証・銀行口座の非保持</h2>
              <p>
                クレジットカード番号（PAN）・セキュリティコード、およびコーチの公的身分証明書・振込先銀行口座番号の入力・保管・管理はすべて決済代行会社である Stripe（ストライプ）にて行われます。当社サーバーにはこれらの機密情報を一切保持いたしません。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">4. コーチの顔写真・撮影画像・チャットログの保管期間と閲覧制限</h2>
              <p>
                コーチ登録時に撮影されたカメラ画像は、なりすまし防止および当社の目視本人確認審査の目的のみに利用し、非公開領域にて厳重に保管します。審査用撮影画像およびサービス内チャットログの閲覧権限は、当社の本人確認・安全対応担当者に限定され、原則として退会または最終利用から法令・安全対応上必要な最大1年間保管した後に削除いたします（未解決のトラブル・通報事案に係る記録は解決完了まで保全します）。公開プロフィール用顔写真のみ、予約検討中の保護者様への表示に使用します。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">5. Cookie・アクセス解析（Google Analytics 4）および外部送信</h2>
              <p>
                1. 本サービスでは、ログインセッションの維持、利便性の向上、および利用状況の把握のために Cookie 等の技術を使用します。<br />
                2. 本サービスでは、サイト利用状況の計測・改善のため Google LLC が提供する「Google Analytics 4」を利用しています。Google Analytics 4 は Cookie 等を通じて閲覧ページ、参照元、端末情報等のアクセス情報を収集し、Google LLC（米国等）へ送信しますが、個人を直接特定する氏名・メールアドレス等は含みません。収集されたデータは Google 社のプライバシーポリシーに基づいて管理されます。<br />
                3. 利用者は、ブラウザの Cookie 無効化設定または Google アナリティクス オプトアウト アドオン（
                <a
                  href="https://tools.google.com/dlpage/gaoptout?hl=ja"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-[#3E8E84] underline hover:text-[#2f7169]"
                >
                  https://tools.google.com/dlpage/gaoptout?hl=ja
                </a>
                ）を利用することでデータ収集を停止できます。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">6. 外部委託先の管理・第三者提供</h2>
              <p>
                当社は、法令に基づく場合または利用者の同意がある場合を除き、個人情報を第三者へ提供しません。ただし、利用目的の達成に必要な範囲内で、決済代行（Stripe）、認証・データベース基盤（Supabase）、ホスティングおよびメール・通知配信基盤等の外部事業者に業務を委託する場合があり（海外サーバーを含む場合があります）、委託先に対して適切な安全管理措置を講じます。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">7. 保有個人データの開示・訂正・削除請求窓口</h2>
              <p>
                ご自身の個人情報の開示・訂正・利用停止・削除をご希望の場合は、本サービス内の
                <Link
                  href="/contact"
                  className="font-bold text-[#3E8E84] underline hover:text-[#2f7169] mx-0.5"
                >
                  お問い合わせフォーム
                </Link>
                、またはメール（
                <a
                  href="mailto:info.swimpartners@gmail.com"
                  className="font-en font-bold text-[#3E8E84] underline hover:text-[#2f7169]"
                >
                  info.swimpartners@gmail.com
                </a>
                ）よりご連絡ください。ご本人確認の上、遅滞なく対応いたします。
              </p>
            </section>
          </article>
        </div>
      </main>

      <KidsCoachFooter />
    </div>
  );
}
