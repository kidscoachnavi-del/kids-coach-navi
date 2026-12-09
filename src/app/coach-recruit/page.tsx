import type { Metadata } from 'next';
import Link from 'next/link';
import JsonLd from '@/components/kids-coach/JsonLd';
import CoachRecruitCtaLink from '@/components/kids-coach/CoachRecruitCtaLink';
import FunnelPageTracker from '@/components/kids-coach/FunnelPageTracker';
import {
    ArrowRight,
    CalendarClock,
    CheckCircle2,
    CreditCard,
    HelpCircle,
    ShieldCheck,
    Sparkles,
    Users,
    Wallet,
} from 'lucide-react';

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://kids-coach-navi.com';

const PAGE_TITLE =
    '水泳・かけっこ・体育対策のコーチ募集｜都内6区・1コマ60分から指導・報酬75% | キッズコーチナビ';
const PAGE_DESCRIPTION =
    'キッズコーチナビの本人確認済みコーチ募集。水泳・かけっこ・体育対策の個人指導プラットフォームとして、予約管理・事前決済・専用チャットをWebで完結できます。レッスン料金は1コマ60分 ¥5,000〜で自由設定、報酬は売上の75%（毎月10日自動振込）。兼業・専業を問わず、体育教員・スクール講師・競技経験者が空き枠だけ公開可能。対応は都内6区（世田谷・目黒・港・渋谷・品川・新宿）、登録料・掲載料・月額費用は¥0です。';

export const metadata: Metadata = {
    title: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
    alternates: {
        canonical: `${SITE_URL}/coach-recruit`,
    },
    openGraph: {
        type: 'website',
        locale: 'ja_JP',
        siteName: 'キッズコーチナビ',
        url: `${SITE_URL}/coach-recruit`,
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

const ONBOARDING_URL =
    process.env.NEXT_PUBLIC_COACH_ONBOARDING_URL || '/coach/onboarding';

const BENEFITS = [
    {
        icon: CreditCard,
        title: '予約管理・事前決済・チャットをWebで完結',
        description:
            '予約受付、クレジットカード事前決済、保護者様との連絡チャットをシステム上で完結できます。面倒な事務手続きの負担を減らし、指導準備に時間を使えます。',
    },
    {
        icon: CalendarClock,
        title: '週末1コマ・平日の隙間時間からOK',
        description:
            'シフトの拘束はありません。兼業・専業を問わず、本業や学業の合間、週末1コマからご自身の裁量で空き枠だけ公開して活動できます。',
    },
    {
        icon: Sparkles,
        title: '初期パートナーとしてのプロフィール掲載と運用サポート',
        description:
            '初期パートナーとしてご登録・本人確認を完了いただいたコーチは、対応エリアの公開ページに掲載されます。出品内容やプロフィール作成も運営が個別にサポートします。',
    },
];

const TARGET_COACHES = [
    '現役・元スイミングスクール／体操教室のコーチ',
    '体育大学・教育学部の学生、教員志望の方',
    '水泳部・陸上部・体操部などの競技経験者',
    '兼業・専業・フリーランスで子どもへの個人指導を始めたい方',
];

const ONBOARDING_STEPS = [
    {
        step: '1',
        title: '情報登録',
        desc: 'プロフィール・種目・対応エリアを入力（約3分）。入力と規約同意で申請番号が発行されます。顔写真と登録時の顔撮影は、スマホ連携や後日提出も可能です',
    },
    {
        step: '2',
        title: '運営審査',
        desc: '安全のため、運営が登録内容と顔撮影を確認します。審査結果はメールでお知らせします',
    },
    {
        step: '3',
        title: '本人確認・口座登録',
        desc: '承認後、コーチダッシュボードから公的身分証による本人確認と、報酬の振込口座の登録（Stripe）を行います',
    },
    {
        step: '4',
        title: '公開・指導スタート',
        desc: '本人確認が完了するとプロフィールが公開されます。空き枠を設定して、レッスンの受付を始めましょう',
    },
];

const COACH_FAQS = [
    {
        q: '報酬はいくらですか？手数料はかかりますか？',
        a: 'レッスン料金は1コマ60分 ¥5,000を下限にコーチ自身が設定でき、売上の75%がコーチの報酬です。残りの25%はプラットフォーム手数料で、集客・予約管理・クレジットカード決済・チャット基盤の運営に充てられます。登録料・掲載料・月額費用はかかりません。',
    },
    {
        q: '報酬はいつ、どのように支払われますか？',
        a: 'レッスン終了時刻経過後の完了報告により Stripe Connect で即時送金（Transfer）が作成され、毎月10日に登録口座へ自動入金されます（システム利用料25%、コーチ報酬75%）。',
    },
    {
        q: '本業や学業と両立できますか？週末だけでも大丈夫ですか？',
        a: 'はい。シフトの拘束はなく、空き枠はコーチ自身が設定します。週末1コマだけ、平日の夕方だけといった活動も可能です。対応できる日時だけを公開してください。',
    },
    {
        q: '対応エリアと種目を教えてください。',
        a: '種目は水泳・かけっこ・体育対策（跳び箱・鉄棒・縄跳び等）の3つです。初期の対応エリアは東京都内の世田谷区・目黒区・港区・渋谷区・品川区・新宿区で、順次拡大予定です。',
    },
    {
        q: 'レッスン場所はどうやって決まりますか？',
        a: 'かけっこや鉄棒は近くの公園・広場、水泳は個人指導が可能なプール・施設など、対応エリア内で実施できる場所をコーチから提案し、保護者とサイト内チャットで相談して決定します。公営施設など指導が認められていない場所では実施しません。',
    },
    {
        q: '本人確認はどのように行いますか？',
        a: '登録時に顔写真の登録と、その場でカメラによる顔撮影（なりすまし防止）を行い、運営が目視で審査します。承認後は、コーチダッシュボードから公的身分証による本人確認と振込口座の登録（Stripe）を行っていただきます。本人確認が完了したコーチのみが「本人確認済みコーチ」として公開されます。',
    },
    {
        q: '日本版DBS（こども性暴力防止法）への対応はどうなっていますか？',
        a: 'キッズコーチナビは、2026年12月25日施行の日本版DBS（こども性暴力防止法）の趣旨を踏まえ、対象事業該当性の確認を進めるとともに、全コーチを対象としたこども家庭庁標準動画・確認テストによる研修および自主安全基準の整備を推進しています。',
    },
    {
        q: '資格がなくても登録できますか？',
        a: '資格の有無は登録の必須条件ではありません（保有資格は任意で登録できます）。競技経験・指導経験と本人確認、運営審査をもとに総合的に判断します。ただし、子どもへの指導にあたるため、審査の結果、ご登録をお断りする場合があります。',
    },
    {
        q: '登録にはどのくらい時間がかかりますか？',
        a: '入力は約3分です。入力と規約同意で申請番号（KCN-C-から始まる番号）が発行され、受付確認メールが届きます。顔写真と顔撮影はメールの専用リンクから後日提出も可能です。運営審査の結果はメールでお知らせします。',
    },
    {
        q: '本業の合間の副業・兼業として、週末1コマから活動できますか？',
        a: 'はい。キッズコーチナビは雇用契約ではなく、コーチ自身が指導サービスを出品するプラットフォームモデルです。シフトの拘束はなく、本業や学業の合間に週末1コマ（60分）から空き枠を公開して活動できます。登録料・掲載料・月額費用は¥0で、レッスン成約時のみ売上の75%が報酬として支払われます（システム利用料25%）。※本業の就業規則（副業・兼業規定）は事前にご自身でご確認ください。',
    },
];

export default function CoachRecruitPage() {
    const faqJsonLd = {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: COACH_FAQS.map((item) => ({
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: {
                '@type': 'Answer',
                text: item.a,
            },
        })),
    };

    const breadcrumbJsonLd = {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
            {
                '@type': 'ListItem',
                position: 1,
                name: 'ホーム',
                item: `${SITE_URL}/`,
            },
            {
                '@type': 'ListItem',
                position: 2,
                name: '本人確認済みコーチ募集',
                item: `${SITE_URL}/coach-recruit`,
            },
        ],
    };

    const webPageJsonLd = {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${SITE_URL}/coach-recruit`,
        url: `${SITE_URL}/coach-recruit`,
        name: PAGE_TITLE,
        description: PAGE_DESCRIPTION,
        inLanguage: 'ja',
        isPartOf: {
            '@type': 'WebSite',
            name: 'キッズコーチナビ',
            url: SITE_URL,
        },
        about: {
            '@type': 'Service',
            name: 'キッズコーチナビ 本人確認済みコーチ登録プラットフォーム',
            serviceType: '子ども向け水泳・かけっこ・体育対策 出張個人指導マッチング',
            provider: {
                '@type': 'Organization',
                name: 'SWIM PARTNERS',
                url: SITE_URL,
            },
        },
    };

    const howToJsonLd = {
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        name: 'キッズコーチナビ 本人確認済みコーチ登録・公開の4ステップ',
        description:
            '情報登録・運営審査・Stripe Connect による本人確認と振込口座登録を経て、空き枠を公開するまでの手順です。登録料・掲載料・月額費用は¥0です。',
        estimatedCost: {
            '@type': 'MonetaryAmount',
            currency: 'JPY',
            value: '0',
        },
        step: ONBOARDING_STEPS.map((s) => ({
            '@type': 'HowToStep',
            position: Number(s.step),
            name: s.title,
            text: s.desc,
            url: `${SITE_URL}/coach-recruit`,
        })),
    };

    return (
        <div className="min-h-screen bg-[#FAF8F5] text-[#1C1917]">
            <JsonLd data={[faqJsonLd, breadcrumbJsonLd, webPageJsonLd, howToJsonLd]} />
            <FunnelPageTracker eventType="recruit_view" />
            {/* ヘッダー */}
            <header className="sticky top-0 z-20 border-b border-[#E6E1D8] bg-[#FAF8F5]/95 backdrop-blur-sm">
                <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 sm:px-6 py-3.5">
                    <Link
                        href="/"
                        className="flex flex-col min-w-0"
                    >
                        <span className="text-base sm:text-lg font-extrabold tracking-tight text-[#1C1917] truncate">
                            Kids Coach Navi
                        </span>
                        <span className="text-[10px] font-medium tracking-wider text-[#0D9488]">
                            キッズコーチナビ
                        </span>
                    </Link>

                    <CoachRecruitCtaLink
                        baseUrl={ONBOARDING_URL}
                        className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#F26B5B] hover:bg-[#E05A4A] px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-xs transition-colors whitespace-nowrap shrink-0"
                    >
                        <span>コーチ登録へ</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                    </CoachRecruitCtaLink>
                </div>
            </header>

            {/* ヒーローセクション */}
            <section className="border-b border-[#E6E1D8] bg-gradient-to-b from-[#FAF8F5] to-[#F3EFE6]">
                <div className="mx-auto max-w-4xl px-4 py-12 sm:py-20 text-center space-y-6">
                    <div className="space-y-2">
                        <p className="text-xs font-bold tracking-[0.2em] text-[#0D9488] uppercase">
                            COACH RECRUITMENT
                        </p>
                        <span className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-xl sm:rounded-full border border-[#0D9488]/30 bg-[#0D9488]/10 px-3.5 py-1.5 text-[11px] sm:text-xs font-bold text-[#0F766E] text-center">
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                            <span>水泳・かけっこ・体育対策｜初期パートナー募集中</span>
                        </span>
                    </div>

                    <h1 className="text-2xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-[#1C1917] leading-snug">
                        あなたの指導スキルを、
                        <br />
                        子どもたちの「できた！」へ。
                    </h1>

                    <p className="mx-auto max-w-xl text-sm sm:text-base text-stone-600 leading-relaxed">
                        キッズコーチナビは、スポーツを教えたい指導者と
                        <br className="hidden sm:inline" />
                        お子さまの成長を願う保護者をつなぐ個別指導サービスです。
                        <br />
                        予約管理やクレジットカード決済はWebシステムで完結し、週末1コマから指導を始められます。
                        <br />
                        対応エリアは東京都内の世田谷区・目黒区・港区・渋谷区・品川区・新宿区、種目は水泳・かけっこ・体育対策です。
                    </p>

                    <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                        <CoachRecruitCtaLink
                            baseUrl={ONBOARDING_URL}
                            className="w-full sm:w-auto max-w-full px-4 sm:px-8 py-3.5 sm:py-4 rounded-full bg-[#F26B5B] hover:bg-[#E05A4A] text-white font-bold text-xs sm:text-sm shadow-sm transition-colors whitespace-nowrap inline-flex items-center justify-center gap-2"
                        >
                            <span>本人確認済みコーチ登録へ進む（無料）</span>
                            <ArrowRight className="h-4 w-4 shrink-0" />
                        </CoachRecruitCtaLink>
                    </div>
                </div>
            </section>

            <main className="mx-auto max-w-4xl lg:max-w-5xl px-4 sm:px-6 py-12 sm:py-16 space-y-14">
                {/* 選ばれる3つの理由 */}
                <section className="space-y-6">
                    <div className="text-center space-y-2">
                        <p className="text-xs font-bold tracking-[0.18em] text-[#0D9488] uppercase">
                            WHY KIDS COACH NAVI
                        </p>
                        <h2 className="text-xl sm:text-2xl font-extrabold text-[#1C1917]">
                            キッズコーチナビで教える
                            <br className="sm:hidden" />
                            3つのメリット
                        </h2>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {BENEFITS.map((item) => {
                            const Icon = item.icon;
                            return (
                                <div
                                    key={item.title}
                                    className="rounded-2xl border border-[#E6E1D8] bg-white p-6 shadow-xs space-y-3 overflow-hidden"
                                >
                                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0D9488]/10 text-[#0D9488]">
                                        <Icon className="h-5 w-5 shrink-0" />
                                    </div>
                                    <h3 className="text-base font-bold text-[#1C1917]">
                                        {item.title}
                                    </h3>
                                    <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                                        {item.description}
                                    </p>
                                </div>
                            );
                        })}
                    </div>
                </section>

                {/* 報酬と仕組み */}
                <section className="rounded-2xl border border-[#E6E1D8] bg-white p-6 sm:p-8 shadow-xs space-y-5">
                    <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0D9488]/10 text-[#0D9488] mt-0.5">
                            <Wallet className="h-5 w-5 shrink-0" />
                        </div>
                        <div className="space-y-1">
                            <p className="text-[11px] font-bold tracking-[0.18em] text-[#0D9488] uppercase">
                                REWARD &amp; STRUCTURE
                            </p>
                            <h2 className="text-lg sm:text-xl font-extrabold text-[#1C1917]">
                                報酬は売上の75%。料金設定はコーチ自身で
                            </h2>
                        </div>
                    </div>

                    <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                        レッスン料金は、1コマ60分 ¥5,000を下限にコーチ自身が設定できます（コーチご自身の出張交通費および施設入場料を見込んで設定してください）。売上の75%がコーチの報酬、25%がプラットフォーム手数料です。手数料には、システム上の予約管理・クレジットカード決済・保護者とのチャット基盤の運営が含まれます。登録料・掲載料・月額費用はかかりません。承認後に Stripe Connect で本人確認・振込口座を登録いただき、レッスン完了報告により即時送金（Transfer）が作成され、毎月10日に登録口座へ自動入金されます。
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                        <div className="rounded-xl bg-[#FAF8F5] border border-[#E6E1D8] px-4 py-3 text-center">
                            <p className="text-[11px] font-bold text-stone-500">コーチ報酬率</p>
                            <p className="text-lg font-extrabold text-[#0D9488] mt-0.5">売上の75%</p>
                        </div>
                        <div className="rounded-xl bg-[#FAF8F5] border border-[#E6E1D8] px-4 py-3 text-center">
                            <p className="text-[11px] font-bold text-stone-500">レッスン料金設定</p>
                            <p className="text-lg font-extrabold text-[#1C1917] mt-0.5">¥5,000〜 / 60分</p>
                        </div>
                        <div className="rounded-xl bg-[#FAF8F5] border border-[#E6E1D8] px-4 py-3 text-center">
                            <p className="text-[11px] font-bold text-stone-500">登録料・掲載料・月額</p>
                            <p className="text-lg font-extrabold text-[#F26B5B] mt-0.5">¥0</p>
                        </div>
                    </div>
                </section>

                {/* こんな方におすすめ */}
                <section className="rounded-2xl border border-[#E6E1D8] bg-white p-6 sm:p-8 shadow-xs space-y-5">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F26B5B]/10 text-[#F26B5B]">
                            <Users className="h-5 w-5 shrink-0" />
                        </div>
                        <h2 className="text-lg sm:text-xl font-extrabold text-[#1C1917]">
                            こんな方を募集しています
                        </h2>
                    </div>

                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {TARGET_COACHES.map((text) => (
                            <li
                                key={text}
                                className="flex items-start gap-2.5 rounded-xl bg-[#FAF8F5] px-4 py-3 text-xs sm:text-sm font-medium text-[#1C1917]"
                            >
                                <CheckCircle2 className="h-4 w-4 text-[#0D9488] shrink-0 mt-0.5" />
                                <span className="min-w-0 flex-1">{text}</span>
                            </li>
                        ))}
                    </ul>
                </section>

                {/* 登録フロー（/coach/onboarding の4ステップと完全同期） */}
                <section className="space-y-6">
                    <div className="text-center space-y-2">
                        <p className="text-xs font-bold tracking-[0.18em] text-[#0D9488] uppercase">
                            ONBOARDING FLOW
                        </p>
                        <h2 className="text-xl sm:text-2xl font-extrabold text-[#1C1917]">
                            本人確認済みコーチ登録・審査の4ステップ
                        </h2>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                        {ONBOARDING_STEPS.map((s) => (
                            <div
                                key={s.step}
                                className="rounded-2xl border border-[#E6E1D8] bg-white p-4 space-y-2"
                            >
                                <span className="inline-flex items-center rounded-full bg-[#1C1917] px-2.5 py-0.5 text-[11px] font-bold text-white">
                                    STEP {s.step}
                                </span>
                                <h3 className="text-sm font-bold text-[#1C1917]">{s.title}</h3>
                                <p className="text-xs text-stone-600 leading-relaxed">{s.desc}</p>
                            </div>
                        ))}
                    </div>
                </section>

                {/* コーチ向けFAQ */}
                <section id="faq" className="space-y-6">
                    <div className="text-center space-y-2">
                        <p className="text-xs font-bold tracking-[0.18em] text-[#0D9488] uppercase">
                            FAQ FOR COACHES
                        </p>
                        <h2 className="text-xl sm:text-2xl font-extrabold text-[#1C1917] inline-flex items-center justify-center gap-2">
                            <HelpCircle className="h-5 w-5 text-[#F26B5B] shrink-0" />
                            <span>コーチ登録に関するよくある質問</span>
                        </h2>
                    </div>

                    <div className="space-y-3">
                        {COACH_FAQS.map((item) => (
                            <div
                                key={item.q}
                                className="rounded-2xl border border-[#E6E1D8] bg-white p-5 sm:p-6 shadow-xs space-y-2.5"
                            >
                                <h3 className="text-xs sm:text-sm font-bold text-[#1C1917] flex items-start gap-2.5">
                                    <span className="font-extrabold text-[#F26B5B] shrink-0">
                                        Q.
                                    </span>
                                    <span>{item.q}</span>
                                </h3>
                                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed flex items-start gap-2.5">
                                    <span className="font-extrabold text-[#0D9488] shrink-0">
                                        A.
                                    </span>
                                    <span>{item.a}</span>
                                </p>
                            </div>
                        ))}
                    </div>
                </section>

                {/* 下部CTA */}
                <section className="rounded-2xl border border-[#0D9488]/25 bg-white p-6 sm:p-10 text-center space-y-5 shadow-sm">
                    <h2 className="text-xl sm:text-2xl font-extrabold text-[#1C1917]">
                        まずは本人確認済みコーチ登録へ
                    </h2>
                    <p className="mx-auto max-w-lg text-xs sm:text-sm text-stone-600 leading-relaxed">
                        ご登録内容をもとに簡単な審査を行ったあと、レッスン受付を開始できます。
                        <br className="hidden sm:inline" />
                        下のボタンから公式の「本人確認済みコーチ登録・審査フロー」へお進みください。
                    </p>
                    <div className="pt-1 flex justify-center">
                        <CoachRecruitCtaLink
                            baseUrl={ONBOARDING_URL}
                            className="w-full sm:w-auto max-w-full px-4 sm:px-10 py-4 rounded-full bg-[#F26B5B] hover:bg-[#E05A4A] text-white font-bold text-xs sm:text-sm shadow-sm transition-colors whitespace-nowrap inline-flex items-center justify-center gap-2"
                        >
                            <span>本人確認済みコーチ登録・審査へ進む</span>
                            <ArrowRight className="h-4 w-4 shrink-0" />
                        </CoachRecruitCtaLink>
                    </div>
                    <p className="text-xs text-stone-500">
                        子ども向け教室を開催するジム・スタジオ・法人様向けの掲載案内は
                        <Link
                            href="/for-gyms"
                            className="font-bold text-[#0F766E] underline underline-offset-4 hover:text-[#0D9488] ml-1"
                        >
                            こちら
                        </Link>
                    </p>
                </section>
            </main>

            <footer className="border-t border-[#E6E1D8] bg-[#F3EFE6] py-10 text-center text-xs text-stone-500">
                <div className="mx-auto max-w-4xl px-4 space-y-4">
                    <div>
                        <p className="font-bold text-[#1C1917] text-sm">
                            キッズコーチナビ（Kids Coach Navi）
                        </p>
                        <p className="text-[11px] text-stone-500 mt-0.5">
                            運営事業者：SWIM PARTNERS
                        </p>
                    </div>
                    <nav
                        aria-label="フッターナビゲーション"
                        className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs font-medium text-stone-600"
                    >
                        <Link href="/faq" className="hover:text-[#1C1917] transition-colors">
                            よくある質問
                        </Link>
                        <Link href="/contact" className="hover:text-[#1C1917] transition-colors">
                            お問い合わせ
                        </Link>
                        <Link href="/terms" className="hover:text-[#1C1917] transition-colors">
                            利用規約
                        </Link>
                        <Link href="/coach/terms" className="hover:text-[#1C1917] transition-colors">
                            コーチ利用規約
                        </Link>
                        <Link href="/privacy" className="hover:text-[#1C1917] transition-colors">
                            プライバシー
                        </Link>
                        <Link href="/tokushoho" className="hover:text-[#1C1917] transition-colors">
                            特定商取引法
                        </Link>
                    </nav>
                    <p className="text-[11px] text-stone-500 pt-1">
                        © {new Date().getFullYear()} SWIM PARTNERS. All rights reserved.
                    </p>
                </div>
            </footer>
        </div>
    );
}
