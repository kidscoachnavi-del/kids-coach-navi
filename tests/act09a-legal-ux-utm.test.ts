import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  appendUtmToUrl,
  extractUtmFromSearchParams,
  sanitizeUtmValue,
} from '../src/lib/kcn-utm';

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

// 1. UTM 抽出・正規化・引き継ぎテスト
{
  assert.equal(sanitizeUtmValue('  scout \n '), 'scout');
  assert.equal(sanitizeUtmValue(''), null);

  const utm = extractUtmFromSearchParams('?utm_source=scout&utm_campaign=dec');
  assert.deepEqual(utm, {
    utm_source: 'scout',
    utm_medium: null,
    utm_campaign: 'dec',
  });

  const forwarded = appendUtmToUrl(
    'https://kids-coach-navi.com/coach/onboarding',
    utm
  );
  assert.equal(
    forwarded,
    'https://kids-coach-navi.com/coach/onboarding?utm_source=scout&utm_campaign=dec'
  );
  console.log('PASS [1]: UTM 抽出・正規化・URL引き継ぎ');
}

// 2. 報酬支払矛盾解消（/coach/terms, /coach-recruit, llms.txt）
{
  const coachTerms = readRepoFile('src/app/coach/terms/page.tsx');
  assert.equal(coachTerms.includes('隔週'), false);
  assert.equal(coachTerms.includes('48時間'), false);
  assert.ok(coachTerms.includes('毎月10日'));
  assert.ok(coachTerms.includes('Stripe Connect'));

  const coachRecruit = readRepoFile('src/app/coach-recruit/page.tsx');
  assert.ok(coachRecruit.includes('毎月10日'));
  assert.ok(coachRecruit.includes('Stripe Connect'));

  const llmsTxt = readRepoFile('public/llms.txt');
  assert.ok(llmsTxt.includes('毎月10日'));
  assert.ok(llmsTxt.includes('Stripe Connect'));
  console.log('PASS [2]: 報酬支払条件の統一（毎月10日・Stripe Connect）');
}

// 3. 誇大表現・旧文言撤去
{
  const coachRecruit = readRepoFile('src/app/coach-recruit/page.tsx');
  for (const forbidden of ['すべて丸投げ', 'すべてお任せ', '優先案内']) {
    assert.equal(
      coachRecruit.includes(forbidden),
      false,
      `coach-recruit に禁止表現「${forbidden}」が残存`
    );
  }

  const features = readRepoFile('src/components/kids-coach/FeaturesSection.tsx');
  for (const forbidden of ['マイページからキャンセル', '原則として', '削除するまで利用']) {
    assert.equal(
      features.includes(forbidden),
      false,
      `FeaturesSection に旧文言「${forbidden}」が残存`
    );
  }
  console.log('PASS [3]: 誇大表現・FeaturesSection旧文言の撤去');
}

// 4. 事前決済→チャット順序の統一（全7箇所）
{
  const prePaymentFiles = [
    'src/app/page.tsx',
    'src/components/kids-coach/HomePageClient.tsx',
    'src/app/coaches/[id]/page.tsx',
    'src/app/sports/[sport_slug]/[area_slug]/page.tsx',
    'src/components/kids-coach/BookingCalendarSection.tsx',
    'src/components/kids-coach/CoachCard.tsx',
  ];
  const forbiddenOrderPhrases = [
    '決定後に事前決済',
    '日程調整後のカード決済',
    '決定後のカード事前決済',
  ];

  for (const file of prePaymentFiles) {
    const content = readRepoFile(file);
    for (const phrase of forbiddenOrderPhrases) {
      assert.equal(
        content.includes(phrase),
        false,
        `${file} に旧順序表現「${phrase}」が残存`
      );
    }
  }
  console.log('PASS [4]: 事前決済→チャット順序の全箇所統一');
}

// 5. 法務必須項目・DBS中立表現・公開導線・公開条件統一
{
  const terms = readRepoFile('src/app/terms/page.tsx');
  assert.ok(terms.includes('故意または重過失がある場合はこの上限を適用しません'));
  assert.ok(terms.includes('受信タイムスタンプ'));
  assert.ok(terms.includes('全額返金'));
  assert.equal(terms.includes('原則としてレッスン中'), false);

  const coachTerms = readRepoFile('src/app/coach/terms/page.tsx');
  assert.ok(coachTerms.includes('着替え・トイレへの同行は全面禁止'));
  assert.ok(coachTerms.includes('標準動画'));

  const coachRecruit = readRepoFile('src/app/coach-recruit/page.tsx');
  const llmsTxt = readRepoFile('public/llms.txt');
  assert.equal(coachRecruit.includes('政府の認定取得を目指して準備'), false);
  assert.equal(llmsTxt.includes('政府の認定取得を目指して準備'), false);

  const navbar = readRepoFile('src/components/kids-coach/Navbar.tsx');
  const footer = readRepoFile('src/components/kids-coach/Footer.tsx');
  assert.ok(navbar.includes("href: '/coach-recruit'"));
  assert.ok(footer.includes('href="/coach-recruit"'));

  const coachesLib = readRepoFile('src/lib/kcn-coaches.ts');
  assert.ok(coachesLib.includes('canCoachPublishOrConfirmBooking(c)'));

  const onboarding = readRepoFile('src/components/kids-coach/CoachOnboardingDemo.tsx');
  assert.ok(onboarding.includes('coach_application_submit'));
  console.log('PASS [5]: 法務条項・DBS中立表現・公開導線・GA4計測検証');
}

console.log('\nALL TESTS PASSED: ACT-09a legal, LP, UX & UTM verification');
