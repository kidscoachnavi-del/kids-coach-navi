import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

// 1. /for-gyms ページの存在と SSoT 必須文言の確認
{
  const forGyms = readRepoFile('src/app/for-gyms/page.tsx');
  const requiredPhrases = [
    '毎月10日',
    'Stripe Connect',
    '75%',
    '¥5,000',
    '世田谷',
    '/contact?category=gym_listing',
    'FAQPage',
  ];

  for (const phrase of requiredPhrases) {
    assert.ok(
      forGyms.includes(phrase),
      `for-gyms に必須文言「${phrase}」が含まれていません`
    );
  }

  const forbiddenPhrases = [
    '認定コーチ',
    '認定プロ',
    'すべて丸投げ',
    'すべてお任せ',
    '優先案内',
    '政府の認定取得を目指して準備',
    'LINE',
  ];

  for (const forbidden of forbiddenPhrases) {
    assert.equal(
      forGyms.includes(forbidden),
      false,
      `for-gyms に禁止表現「${forbidden}」が含まれています`
    );
  }
  console.log('PASS [1]: /for-gyms の必須SSoT文言および禁止表現チェック');
}

// 2. お問い合わせフォーム（ContactFormClient / contact page）の施設相談対応
{
  const contactForm = readRepoFile(
    'src/components/kids-coach/ContactFormClient.tsx'
  );
  const expectedCategories = [
    'レッスン・予約に関するご質問',
    'キャンセル・返金・振替について',
    'ジム・教室・スタジオの掲載について',
    'その他のお問い合わせ',
  ];

  for (const category of expectedCategories) {
    assert.ok(
      contactForm.includes(category),
      `ContactFormClient にカテゴリ「${category}」が見つかりません`
    );
  }

  const contactPage = readRepoFile('src/app/contact/page.tsx');
  assert.ok(
    contactPage.includes('gym_listing'),
    'contact/page.tsx が gym_listing クエリを処理していません'
  );
  assert.ok(
    contactPage.includes('GYM_LISTING_CATEGORY'),
    'contact/page.tsx が GYM_LISTING_CATEGORY を参照していません'
  );
  console.log('PASS [2]: /contact お問い合わせフォームの施設相談対応チェック');
}

// 3. サイト内導線（Footer / coach-recruit / sitemap）とプレイブックの存在確認
{
  const footer = readRepoFile('src/components/kids-coach/Footer.tsx');
  assert.ok(footer.includes('href="/for-gyms"'), 'Footer に /for-gyms リンクがありません');

  const coachRecruit = readRepoFile('src/app/coach-recruit/page.tsx');
  assert.ok(
    coachRecruit.includes('href="/for-gyms"'),
    'coach-recruit に /for-gyms リンクがありません'
  );

  const sitemap = readRepoFile('src/app/sitemap.ts');
  assert.ok(
    sitemap.includes('/for-gyms'),
    'sitemap.ts に /for-gyms ルートがありません'
  );

  const playbookPath = path.join(
    ROOT,
    'docs/gym-partner-pilot-playbook-2026-12.md'
  );
  assert.ok(
    fs.existsSync(playbookPath),
    'docs/gym-partner-pilot-playbook-2026-12.md が存在しません'
  );
  console.log('PASS [3]: 導線リンク・サイトマップ・パイロットプレイブック確認');
}

console.log('\nALL TESTS PASSED: for-gyms pilot verification');
