import type { Metadata } from 'next';
import Link from 'next/link';
import JsonLd from '@/components/kids-coach/JsonLd';
import {
    ArrowRight,
    Building2,
    CalendarClock,
    CheckCircle2,
    CreditCard,
    HelpCircle,
    Layers,
    ShieldCheck,
    Users,
    Wallet,
} from 'lucide-react';

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://kids-coach-navi.com';
const CONTACT_GYM_URL = '/contact?category=gym_listing';
const ONBOARDING_GYM_URL =
    '/coach/onboarding?utm_source=for_gyms&utm_medium=lp&utm_campaign=gym_pilot';

const PAGE_TITLE =
    'ジム・教室・スタジオの掲載案内｜掲載費¥0・事前決済で集客と空き枠活用 | キッズコーチナビ';
const PAGE_DESCRIPTION =
    '東京都内6区（世田谷区・目黒区・港区・渋谷区・品川区・新宿区）で水泳・かけっこ・体育対策の子ども向け教室を開催するジム・スタジオ・スクール様向けの掲載案内。掲載料・月額費¥0、予約管理とクレジットカード事前決済・専用チャットをWebで完結できます。';

export const metadata: Metadata = {
    title: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
    alternates: {
        canonical: `${SITE_URL}/for-gyms`,
    },
    openGraph: {
        type: 'website',
        locale: 'ja_JP',
        siteName: 'キッズコーチナビ',
        url: `${SITE_URL}/for-gyms`,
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

const GYM_BENEFITS = [
    {
        icon: Wallet,
        title: '掲載費・月額費¥0の完全成果報酬',
        description:
            '初期費用・月額固定費は¥0です。予約と事前決済が成立したレッスンに対してのみシステム手数料25%が発生し、売上の75%をStripe Connect経由で毎月10日に自動入金します。',
    },
    {
        icon: CreditCard,
        title: '事前決済＋専用チャットで事務負荷を軽減',
        description:
            '予約受付、クレジットカード事前決済、保護者様との事前確認チャットをWebシステム上で完結できます。当日の現金授受や無断キャンセルの抑止にもつながります。',
    },
    {
        icon: CalendarClock,
        title: '平日日中や土日端枠などの空き時間を活用',
        description:
            'スタジオやプールの空き時間帯を、マンツーマン指導や短期集中スポット枠として公開できます。施設設備や器具を活かした指導で稼働率向上を目指せます。',
    },
];

const TARGET_GYMS = [
    '子ども向け体操教室・運動スタジオを運営する事業者様',
    'キッズ向け指導コースを併設するパーソナルジム様',
    '小規模のスイミング教室・かけっこ教室・体育スクール様',
    '平日日中や土日の空き時間帯の稼働を高めたいスポーツ施設様',
];

const PILOT_STEPS = [
    {
        step: '1',
        title: '掲載相談フォーム送信',
        desc: '専用のお問い合わせフォームより、施設名・エリア（区）・対象種目・ご希望の掲載イメージをお送りください（約1分）。',
    },
    {
        step: '2',
        title: '条件確認・ヒアリング',
        desc: '運営事務局よりメールにてご連絡し、60分スポット枠での即時掲載または体験・少人数枠の条件をご相談します。',
    },
    {
        step: '3',
        title: '審査・口座連携のうえ掲載開始',
        desc: '安全確認・審査ののち、Stripe Connect（法人・個人事業主対応）で振込口座を連携いただき、公開ページに掲載されます。',
    },
];

const GYM_FAQS = [
    {
        q: '掲載費や月額費用はかかりますか？',
        a: 'いいえ、初期登録料・掲載料・月額固定費はすべて¥0です。予約および事前決済が成立したレッスンに対してのみ、プラットフォーム手数料25%を差し引いた75%をお支払いする完全成果報酬型です。',
    },
    {
        q: '報酬率と振込スケジュールを教えてください。',
        a: '現行の標準プランでは、1コマ60分 ¥5,000以上でお好きな料金を設定でき、売上の75%が施設・指導者側の報酬となります。レッスン完了報告により Stripe Connect で送金が作成され、毎月10日にご登録口座へ自動入金されます。',
    },
    {
        q: '個人コーチ募集ページ（/coach-recruit）との違いは何ですか？',
        a: '個人コーチ向けは公共施設や公園等への出張指導が中心ですが、本ページは実店舗のジム・体操スタジオ・スクール施設をお持ちの法人・事業者様向けの案内です。施設の設備や器具を活かしたレッスン掲載について個別にご案内しています。',
    },
    {
        q: '体験レッスンや少人数グループレッスン枠も相談できますか？',
        a: 'はい、ご相談可能です。現行システムで即公開できる「60分個別スポット枠」に加え、体験レッスンや少人数グループ枠の料金・定員・成果報酬条件については、パイロット運用として施設様のご希望を伺いながら柔軟に検討しています。',
    },
    {
        q: '安全基準や保険の条件はありますか？',
        a: '全レッスンにおいて保護者様の見学・立ち会い必須（店舗・スタジオおよび利用許可のあるスポーツ施設限定、自宅・密室・送迎禁止）を徹底しています。また、担当指導者の本人確認・安全管理研修へのご協力と、施設側の賠償責任保険へのご加入状況を確認しています。',
    },
];

export default function ForGymsPage() {
    const faqJsonLd = {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: GYM_FAQS.map((item) => ({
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
                name: 'ジム・教室・スタジオ掲載案内',
                item: `${SITE_URL}/for-gyms`,
            },
        ],
    };

    const serviceJsonLd = {
        '@context': 'https://schema.org',
        '@type': 'Service',
        '@id': `${SITE_URL}/for-gyms#service`,
        url: `${SITE_URL}/for-gyms`,
        name: 'キッズコーチナビ ジム・教室・スタジオ向け掲載プラットフォーム',
        serviceType: '子ども向け水泳・かけっこ・体育対策 教室・施設掲載および予約決済システム',
        description: PAGE_DESCRIPTION,
        provider: {
            '@type': 'Organization',
            name: 'SWIM PARTNERS',
            url: SITE_URL,
        },
        areaServed: [
            '東京都世田谷区',
            '東京都目黒区',
            '東京都港区',
            '東京都渋谷区',
            '東京都品川区',
            '東京都新宿区',
        ].map((areaName) => ({
            '@type': 'AdministrativeArea',
            name: areaName,
        })),
        offers: {
            '@type': 'Offer',
            price: '0',
            priceCurrency: 'JPY',
            description:
                '初期登録料・掲載料・月額固定費¥0（予約・決済成立時のみプラットフォーム手数料25%・報酬75%の完全成果報酬型）',
        },
    };

    return (
        <div className="min-h-screen bg-[#FAF8F5] text-[#1C1917]">
            <JsonLd data={[faqJsonLd, breadcrumbJsonLd, serviceJsonLd]} />

            {/* ヘッダー */}
            <header className="sticky top-0 z-20 border-b border-[#E6E1D8] bg-[#FAF8F5]/95 backdrop-blur-sm">
                <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 sm:px-6 py-3.5">
                    <Link href="/" className="flex flex-col min-w-0">
                        <span className="text-base sm:text-lg font-extrabold tracking-tight text-[#1C1917] truncate">
                            Kids Coach Navi
                        </span>
                        <span className="text-[10px] font-medium tracking-wider text-[#0D9488]">
                            キッズコーチナビ
                        </span>
                    </Link>

                    <Link
                        href={CONTACT_GYM_URL}
                        className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#F26B5B] hover:bg-[#E05A4A] px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-xs transition-colors whitespace-nowrap shrink-0"
                    >
                        <span>掲載相談へ</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                    </Link>
                </div>
            </header>

            {/* ヒーローセクション */}
            <section className="border-b border-[#E6E1D8] bg-gradient-to-b from-[#FAF8F5] to-[#F3EFE6]">
                <div className="mx-auto max-w-4xl px-4 py-12 sm:py-20 text-center space-y-6">
                    <div className="space-y-2">
                        <p className="text-xs font-bold tracking-[0.2em] text-[#0D9488] uppercase">
                            FOR GYMS &amp; STUDIOS
                        </p>
                        <span className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-xl sm:rounded-full border border-[#0D9488]/30 bg-[#0D9488]/10 px-3.5 py-1.5 text-[11px] sm:text-xs font-bold text-[#0F766E] text-center">
                            <Building2 className="h-3.5 w-3.5 shrink-0" />
                            <span>
                                水泳・かけっこ・体育対策｜
                                <br className="sm:hidden" />
                                都内6区 パイロット施設募集中
                            </span>
                        </span>
                    </div>

                    <h1 className="text-2xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-[#1C1917] leading-snug">
                        子ども向け教室の集客・
                        <br className="sm:hidden" />
                        空き枠活用を、
                        <br />
                        掲載費¥0から。
                    </h1>

                    <p className="mx-auto max-w-xl text-sm sm:text-base text-stone-600 leading-relaxed">
                        東京都内6区（世田谷区・目黒区・港区・渋谷区・品川区・新宿区）で
                        <br className="hidden sm:inline" />
                        水泳・かけっこ・体育対策の教室やキッズコースを開催する
                        <br className="hidden sm:inline" />
                        ジム・スタジオ・スクール様向けの掲載案内です。
                        <br />
                        予約管理・クレジットカード事前決済・専用チャットをWebで完結できます。
                    </p>

                    <div className="pt-2 flex flex-col items-center justify-center gap-3">
                        <Link
                            href={CONTACT_GYM_URL}
                            className="w-full sm:w-auto max-w-full px-4 sm:px-8 py-3.5 sm:py-4 rounded-full bg-[#F26B5B] hover:bg-[#E05A4A] text-white font-bold text-xs sm:text-sm shadow-sm transition-colors whitespace-nowrap inline-flex items-center justify-center gap-2"
                        >
                            <span>無料で掲載を相談する（約1分）</span>
                            <ArrowRight className="h-4 w-4 shrink-0" />
                        </Link>
                        <Link
                            href={ONBOARDING_GYM_URL}
                            className="inline-flex items-center justify-center gap-1 text-xs font-bold text-[#0F766E] hover:underline underline-offset-4 py-1"
                        >
                            <span>60分個別枠ですぐ登録申請へ進む</span>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                        </Link>
                    </div>
                </div>
            </section>

            <main className="mx-auto max-w-4xl lg:max-w-5xl px-4 sm:px-6 py-12 sm:py-16 space-y-14">
                {/* 3つのメリット */}
                <section className="space-y-6">
                    <div className="text-center space-y-2">
                        <p className="text-xs font-bold tracking-[0.18em] text-[#0D9488] uppercase">
                            WHY PARTNER WITH US
                        </p>
                        <h2 className="text-xl sm:text-2xl font-extrabold text-[#1C1917]">
                            ジム・教室がキッズコーチナビに
                            <br className="sm:hidden" />
                            掲載する3つのメリット
                        </h2>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {GYM_BENEFITS.map((item) => {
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

                {/* スモールスタート2つの掲載イメージ */}
                <section className="space-y-6">
                    <div className="text-center space-y-2">
                        <p className="text-xs font-bold tracking-[0.18em] text-[#0D9488] uppercase">
                            LISTING PATTERNS
                        </p>
                        <h2 className="text-xl sm:text-2xl font-extrabold text-[#1C1917]">
                            スモールスタートで選べる
                            <br className="sm:hidden" />
                            2つの掲載イメージ
                        </h2>
                        <p className="mx-auto max-w-2xl text-xs sm:text-sm text-stone-600 leading-relaxed">
                            既存の決済・予約基盤で今すぐ始められるスポット枠と、施設様のご要望に合わせて柔軟に相談できる体験・少人数枠をご用意しています。
                        </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* パターンA */}
                        <div className="rounded-2xl border-2 border-[#0D9488]/30 bg-white p-6 shadow-xs space-y-4 overflow-hidden">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0D9488]/10 px-3 py-1 text-[11px] font-bold text-[#0F766E] w-fit">
                                    <Layers className="h-3.5 w-3.5 shrink-0" />
                                    <span>パターンA｜今すぐ掲載可能</span>
                                </span>
                                <span className="text-[11px] font-bold text-stone-500">
                                    現行システムそのまま対応
                                </span>
                            </div>

                            <h3 className="text-lg font-extrabold text-[#1C1917]">
                                スポット・短期集中 個別枠
                            </h3>

                            <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                                逆上がり・跳び箱・運動会前かけっこ・水泳個別など、1コマ60分のマンツーマン／個別枠として掲載します。既存の登録フローから最短で公開可能です。
                            </p>

                            <ul className="space-y-2 text-xs text-[#1C1917]">
                                <li className="flex items-start gap-2">
                                    <CheckCircle2 className="h-4 w-4 text-[#0D9488] shrink-0 mt-0.5" />
                                    <span className="min-w-0 flex-1">
                                        料金設定：1コマ60分 ¥5,000〜（施設側で自由設定）
                                    </span>
                                </li>
                                <li className="flex items-start gap-2">
                                    <CheckCircle2 className="h-4 w-4 text-[#0D9488] shrink-0 mt-0.5" />
                                    <span className="min-w-0 flex-1">
                                        報酬・入金：売上の75%（毎月10日 Stripe Connect 自動振込）
                                    </span>
                                </li>
                                <li className="flex items-start gap-2">
                                    <CheckCircle2 className="h-4 w-4 text-[#0D9488] shrink-0 mt-0.5" />
                                    <span className="min-w-0 flex-1">
                                        登録料・掲載料・月額費用：¥0
                                    </span>
                                </li>
                            </ul>
                        </div>

                        {/* パターンB */}
                        <div className="rounded-2xl border border-[#E6E1D8] bg-white p-6 shadow-xs space-y-4 overflow-hidden">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F26B5B]/10 px-3 py-1 text-[11px] font-bold text-[#D95545] w-fit">
                                    <Building2 className="h-3.5 w-3.5 shrink-0" />
                                    <span>パターンB｜パイロット個別相談</span>
                                </span>
                                <span className="text-[11px] font-bold text-stone-500">
                                    施設ごとのご希望をヒアリング
                                </span>
                            </div>

                            <h3 className="text-lg font-extrabold text-[#1C1917]">
                                体験レッスン・少人数グループ枠
                            </h3>

                            <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                                「まずは既存クラスの体験レッスンや少人数グループ枠から集客したい」という施設様向けの相談枠です。パイロット運用として条件を個別に設計します。
                            </p>

                            <ul className="space-y-2 text-xs text-[#1C1917]">
                                <li className="flex items-start gap-2">
                                    <CheckCircle2 className="h-4 w-4 text-[#F26B5B] shrink-0 mt-0.5" />
                                    <span className="min-w-0 flex-1">
                                        メニュー形式：体験参加・少人数グループ枠も相談可
                                    </span>
                                </li>
                                <li className="flex items-start gap-2">
                                    <CheckCircle2 className="h-4 w-4 text-[#F26B5B] shrink-0 mt-0.5" />
                                    <span className="min-w-0 flex-1">
                                        料金・成果報酬条件：施設様の運用に合わせて個別調整
                                    </span>
                                </li>
                                <li className="flex items-start gap-2">
                                    <CheckCircle2 className="h-4 w-4 text-[#F26B5B] shrink-0 mt-0.5" />
                                    <span className="min-w-0 flex-1">
                                        まずは掲載相談フォームよりご希望をお聞かせください
                                    </span>
                                </li>
                            </ul>
                        </div>
                    </div>
                </section>

                {/* おすすめの施設・事業者 */}
                <section className="rounded-2xl border border-[#E6E1D8] bg-white p-6 sm:p-8 shadow-xs space-y-5">
                    <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F26B5B]/10 text-[#F26B5B]">
                            <Users className="h-5 w-5 shrink-0" />
                        </div>
                        <h2 className="text-lg sm:text-xl font-extrabold text-[#1C1917]">
                            こんなジム・教室におすすめです
                        </h2>
                    </div>

                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {TARGET_GYMS.map((text) => (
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

                {/* 安全基準・掲載条件 */}
                <section className="rounded-2xl border border-[#E6E1D8] bg-white p-6 sm:p-8 shadow-xs space-y-4">
                    <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0D9488]/10 text-[#0D9488] mt-0.5">
                            <ShieldCheck className="h-5 w-5 shrink-0" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-[11px] font-bold tracking-[0.18em] text-[#0D9488] uppercase">
                                SAFETY &amp; COMPLIANCE
                            </p>
                            <h2 className="text-lg sm:text-xl font-extrabold text-[#1C1917]">
                                安心・安全のための掲載基準
                            </h2>
                        </div>
                    </div>

                    <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                        キッズコーチナビでは、保護者の皆様が安心して子ども向けレッスンを予約できるよう、施設掲載においても共通の安全基準へのご協力をお願いしています。
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="rounded-xl bg-[#FAF8F5] border border-[#E6E1D8] p-4 space-y-1.5">
                            <p className="text-xs font-bold text-[#1C1917]">
                                保護者見学・立ち会い必須
                            </p>
                            <p className="text-[11px] text-stone-600 leading-relaxed">
                                全年齢・全回で保護者様が見学・立ち会いできる環境での実施を必須としています（自宅・密室・送迎禁止）。
                            </p>
                        </div>
                        <div className="rounded-xl bg-[#FAF8F5] border border-[#E6E1D8] p-4 space-y-1.5">
                            <p className="text-xs font-bold text-[#1C1917]">
                                本人確認と標準安全研修
                            </p>
                            <p className="text-[11px] text-stone-600 leading-relaxed">
                                担当指導者の本人確認審査および、プラットフォーム所定の安全管理研修・安全遵守誓約へのご協力をお願いしています。
                            </p>
                        </div>
                        <div className="rounded-xl bg-[#FAF8F5] border border-[#E6E1D8] p-4 space-y-1.5">
                            <p className="text-xs font-bold text-[#1C1917]">
                                対象種目・エリア・保険確認
                            </p>
                            <p className="text-[11px] text-stone-600 leading-relaxed">
                                対象は水泳・かけっこ・体育対策の3領域、初期エリアは都内6区（世田谷・目黒・港・渋谷・品川・新宿）です。賠償責任保険の加入状況を確認しています。
                            </p>
                        </div>
                    </div>
                </section>

                {/* 掲載開始までの3ステップ */}
                <section className="space-y-6">
                    <div className="text-center space-y-2">
                        <p className="text-xs font-bold tracking-[0.18em] text-[#0D9488] uppercase">
                            ONBOARDING FLOW
                        </p>
                        <h2 className="text-xl sm:text-2xl font-extrabold text-[#1C1917]">
                            パイロット掲載までの3ステップ
                        </h2>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {PILOT_STEPS.map((s) => (
                            <div
                                key={s.step}
                                className="rounded-2xl border border-[#E6E1D8] bg-white p-5 space-y-2"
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

                {/* よくある質問 */}
                <section id="faq" className="space-y-6">
                    <div className="text-center space-y-2">
                        <p className="text-xs font-bold tracking-[0.18em] text-[#0D9488] uppercase">
                            FAQ FOR GYMS
                        </p>
                        <h2 className="text-xl sm:text-2xl font-extrabold text-[#1C1917] inline-flex items-center justify-center gap-2">
                            <HelpCircle className="h-5 w-5 text-[#F26B5B] shrink-0" />
                            <span>ジム・教室掲載に関するよくある質問</span>
                        </h2>
                    </div>

                    <div className="space-y-3">
                        {GYM_FAQS.map((item) => (
                            <div
                                key={item.q}
                                className="rounded-2xl border border-[#E6E1D8] bg-white p-5 sm:p-6 shadow-xs space-y-2.5"
                            >
                                <h3 className="text-xs sm:text-sm font-bold text-[#1C1917] flex items-start gap-2.5">
                                    <span className="font-extrabold text-[#F26B5B] shrink-0">
                                        Q.
                                    </span>
                                    <span className="min-w-0 flex-1">{item.q}</span>
                                </h3>
                                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed flex items-start gap-2.5">
                                    <span className="font-extrabold text-[#0D9488] shrink-0">
                                        A.
                                    </span>
                                    <span className="min-w-0 flex-1">{item.a}</span>
                                </p>
                            </div>
                        ))}
                    </div>
                </section>

                {/* 下部CTA */}
                <section className="rounded-2xl border border-[#0D9488]/25 bg-white p-6 sm:p-10 text-center space-y-5 shadow-sm">
                    <h2 className="text-xl sm:text-2xl font-extrabold text-[#1C1917]">
                        まずは掲載のご相談から
                    </h2>
                    <p className="mx-auto max-w-lg text-xs sm:text-sm text-stone-600 leading-relaxed">
                        「空き時間帯に個別スポット枠を出したい」「体験レッスンや少人数コースの掲載を相談したい」など、
                        <br className="hidden sm:inline" />
                        ご状況に合わせて運営事務局より個別にご案内します。
                    </p>
                    <div className="pt-1 flex flex-col items-center justify-center gap-3">
                        <Link
                            href={CONTACT_GYM_URL}
                            className="w-full sm:w-auto max-w-full px-4 sm:px-10 py-4 rounded-full bg-[#F26B5B] hover:bg-[#E05A4A] text-white font-bold text-xs sm:text-sm shadow-sm transition-colors whitespace-nowrap inline-flex items-center justify-center gap-2"
                        >
                            <span>ジム・教室の掲載を相談する（無料）</span>
                            <ArrowRight className="h-4 w-4 shrink-0" />
                        </Link>
                        <Link
                            href={ONBOARDING_GYM_URL}
                            className="inline-flex items-center justify-center gap-1 text-xs font-bold text-[#0F766E] hover:underline underline-offset-4 py-1"
                        >
                            <span>60分個別枠ですぐ登録申請へ進む</span>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                        </Link>
                    </div>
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
                        <Link href="/coach-recruit" className="hover:text-[#1C1917] transition-colors">
                            コーチ募集・登録
                        </Link>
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
