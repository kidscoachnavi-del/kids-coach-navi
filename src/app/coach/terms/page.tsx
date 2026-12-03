import React from 'react';
import { Metadata } from 'next';
import Link from 'next/link';
import KidsCoachNavbar from '@/components/kids-coach/Navbar';
import KidsCoachFooter from '@/components/kids-coach/Footer';
import { ArrowLeft } from 'lucide-react';

export const metadata: Metadata = {
  title: 'コーチ利用規約 | キッズコーチナビ',
  description: 'キッズコーチナビ（運営：SWIM PARTNERS）の本人確認済みコーチ向け利用規約です。',
  robots: {
    index: false,
    follow: false,
  },
};

export default function CoachTermsPage() {
  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#2C2B29] flex flex-col font-sans">
      <KidsCoachNavbar />

      <main className="flex-1 py-8 sm:py-12">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-6">
          <Link
            href="/coach-recruit"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#5E5B54] hover:text-[#E3644F] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
            <span>コーチ募集ページへ戻る</span>
          </Link>

          <article className="bg-white rounded-3xl border border-[#EADBCC] p-6 sm:p-10 shadow-xs space-y-6 text-xs sm:text-sm leading-relaxed text-[#5E5B54]">
            <header className="border-b border-[#EADBCC] pb-5 space-y-1.5">
              <span className="font-en text-[10px] font-extrabold tracking-widest uppercase text-[#E3644F] block">
                COACH TERMS OF SERVICE
              </span>
              <h1 className="font-heading text-xl sm:text-2xl font-bold text-[#2C2B29]">
                キッズコーチナビ 本人確認済みコーチ利用規約
              </h1>
              <p className="text-[11px] text-[#8A857B]">
                運営事業者：SWIM PARTNERS ／ 制定日：2026年12月1日 ／ 最終改定日：2026年12月3日
              </p>
            </header>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第1条（適用・契約関係）</h2>
              <p>
                1. 本規約は、SWIM PARTNERS（以下「当社」といいます）が運営する「キッズコーチナビ」に登録・出品するコーチ（以下「コーチ」といいます）に適用されます。<br />
                2. コーチは独立した事業者（個人事業主等）として指導を行うものであり、当社との間に雇用関係・指揮命令関係は生じません。税務申告・賠償責任保険や傷害保険への加入等はコーチ自身の責任で行うものとします。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第2条（登録審査・本人確認コンプライアンス）</h2>
              <p>
                1. コーチは情報登録時に、公開プロフィール用顔写真の登録および登録時リアルタイムカメラ撮影を行い、当社の目視審査を受けます。<br />
                2. 当社の目視審査で承認された後、コーチダッシュボードから Stripe Connect を用いた公的身分証による本人確認および振込口座連携を完了することで、プロフィールおよびレッスン枠を公開できます。なりすましや虚偽申告が発覚した場合、直ちにアカウントを停止します。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第3条（価格設定・手数料・毎月10日自動入金）</h2>
              <p>
                1. コーチは、コーチ自身の出張交通費および施設入場料等を見込んだ上で、最低5,000円（税込・交通費込）以上の範囲で自由にレッスン価格を設定できます（保護者様へコーチ分の交通費・入場料を別途現金請求することは禁止します）。<br />
                2. システム利用料（プラットフォーム手数料）は受講料の25%とし、残る75%をコーチの報酬とします。<br />
                3. 報酬は、レッスン終了時刻経過後の完了報告により Stripe Connect を通じて即時送金（Transfer）が作成され、毎月10日に登録口座へ自動入金されます。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第4条（コーチ都合キャンセルの制限・ペナルティ）</h2>
              <p>
                1. 予約確定後のコーチ都合によるキャンセルは原則禁止とします（急病・天災等やむを得ない場合を除く）。<br />
                2. コーチ都合によるキャンセルが重なった場合または無断欠席が発生した場合、当社は保護者様へ全額返金を行うとともに、コーチに対して以下の段階的ペナルティを課すことができます。<br />
                ・1回目：厳重注意および実績評価への記録<br />
                ・2回目：検索表示順位の低下および一定期間（14日間）の出品公開停止<br />
                ・3回目（または無断欠席1回）：掲載の永久停止およびアカウント強制退会
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第5条（安全遵守事項・通報対応・研修義務および解除）</h2>
              <p>
                1. コーチは指導にあたり、以下の安全基準を厳守するものとします。<br />
                ・指導上やむを得ず身体接触（フォーム補助等）が必要な場合は、事前に保護者様およびお子様へ内容・部位を説明し同意を得ること。<br />
                ・更衣室・着替え・トイレへの同行は全面禁止とし、年齢を問わず全回で保護者様の会場付近での立ち会いを確認すること。<br />
                ・お子様の体調不良・怪我等が発生した場合は直ちに指導を中止し、保護者様への合流および必要に応じた救急要請を行うこと。<br />
                ・指導予定の公園・プール等の施設について、営利・個人指導が許可されているか事前に確認すること。<br />
                2. 指導実施前または未実施にもかかわらず指導完了報告を行う虚偽報告、および受講者との直接取引（中抜き）・個人連絡先交換、ハラスメント・無断撮影・SNS投稿を厳禁とします。<br />
                3. 保護者様等からの通報または規約違反の疑いが生じた場合、当社は事実確認のためチャットログを保全し、当該チャットの一時停止、コーチ公開の一時停止、および必要に応じた受講料の返金措置を講じることができ、コーチはこれに同意します。<br />
                4. コーチは、当社が指定する安全管理研修（日本版DBS／こども性暴力防止法に関するこども家庭庁標準動画の視聴・確認テストおよび安全遵守誓約の提出を含む）を期限内に受講するものとします。未受講の場合または関連法令上の欠格事由に該当することが判明した場合、当社は公開停止または登録解除を行うことができます。<br />
                5. 違反が判明した場合、当社はアカウントの強制停止および不正取引・損害相当額の報酬留保・損害賠償請求を行うことができます。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第6条（本規約の変更）</h2>
              <p>
                1. 当社は、法令の改正、手数料・支払条件または安全基準の改定その他合理的な必要がある場合、民法第548条の4の定めに従い本規約を変更することがあります。<br />
                2. 本規約を変更する場合は、変更後の規約の内容および効力発生日を、効力発生日までに本サービス上の掲示、コーチ管理画面での通知または登録メールアドレスへの連絡により周知します。変更後の効力発生日以降にコーチが本サービスを継続利用した場合、変更後の規約に同意したものとみなします。
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-heading text-base font-bold text-[#2C2B29]">第7条（反社会的勢力の排除・準拠法・管轄）</h2>
              <p>
                コーチは反社会的勢力に該当しないことを確約するものとします。本規約は日本法を準拠法とし、紛争については東京地方裁判所を第一審の専属的合意管轄裁判所とします。
              </p>
            </section>
          </article>
        </div>
      </main>

      <KidsCoachFooter />
    </div>
  );
}
