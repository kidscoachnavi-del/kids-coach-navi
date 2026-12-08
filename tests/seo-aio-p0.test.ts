import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import robots from '../src/app/robots';

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

// 1. robots.ts の許可・除外ルール検証
{
  const result = robots();
  const rules = Array.isArray(result.rules) ? result.rules[0] : result.rules;
  const allow = Array.isArray(rules.allow) ? rules.allow : [rules.allow];
  const disallow = Array.isArray(rules.disallow)
    ? rules.disallow
    : [rules.disallow];

  assert.ok(allow.includes('/for-gyms'), 'robots.ts の allow に /for-gyms がありません');
  assert.ok(
    allow.includes('/coach-recruit'),
    'robots.ts の allow に /coach-recruit がありません'
  );
  for (const blocked of ['/go/', '/coach/', '/admin/']) {
    assert.ok(
      disallow.includes(blocked),
      `robots.ts の disallow に ${blocked} がありません`
    );
  }
  console.log('PASS [1]: robots.ts の allow/disallow ルール検証');
}

// 2. sitemap.ts の recruit フェーズ優先度・更新頻度検証
{
  const sitemap = readRepoFile('src/app/sitemap.ts');
  const recruitMatch = sitemap.match(
    /url:\s*`\$\{baseUrl\}\/coach-recruit`[\s\S]*?changeFrequency:\s*'weekly'[\s\S]*?priority:\s*0\.9/
  );
  const forGymsMatch = sitemap.match(
    /url:\s*`\$\{baseUrl\}\/for-gyms`[\s\S]*?changeFrequency:\s*'weekly'[\s\S]*?priority:\s*0\.9/
  );

  assert.ok(
    recruitMatch,
    'sitemap.ts の /coach-recruit が changeFrequency: weekly, priority: 0.9 になっていません'
  );
  assert.ok(
    forGymsMatch,
    'sitemap.ts の /for-gyms が changeFrequency: weekly, priority: 0.9 になっていません'
  );
  console.log('PASS [2]: sitemap.ts の /coach-recruit, /for-gyms 優先度検証');
}

// 3. public/llms.txt のエンティティ分離・SSoT表現・禁止語チェック
{
  const llmsTxt = readRepoFile('public/llms.txt');
  const firstLine = llmsTxt.split(/\r?\n/)[0];
  assert.equal(
    firstLine,
    '# キッズコーチナビ（Kids Coach Navi）',
    'llms.txt の1行目がブランド分離タイトルと一致していません'
  );

  const requiredPhrases = [
    '本人確認済みコーチ募集',
    '/for-gyms',
    '未導入',
    '毎月10日',
    'Stripe Connect',
    '75%',
    '副業・兼業',
    '出品',
  ];
  for (const phrase of requiredPhrases) {
    assert.ok(
      llmsTxt.includes(phrase),
      `llms.txt に必須表現「${phrase}」が含まれていません`
    );
  }

  const forbiddenPhrases = [
    'パートナーコーチ募集',
    '副業OK',
    '副業バイト',
    '週末副業',
    '高時給',
    '稼げる',
    '認定コーチ',
    '認定プロ',
    '保険完備',
  ];
  for (const forbidden of forbiddenPhrases) {
    assert.equal(
      llmsTxt.includes(forbidden),
      false,
      `llms.txt に禁止表現「${forbidden}」が含まれています`
    );
  }
  console.log('PASS [3]: public/llms.txt のエンティティ分離・SSoT表現チェック');
}

// 4. /coach-recruit ページの SEOメタ・構造化データ・禁止語チェック
{
  const coachRecruit = readRepoFile('src/app/coach-recruit/page.tsx');
  const forbiddenPhrases = [
    '副業OK',
    '副業バイト',
    '週末副業',
    '高時給',
    '稼げる',
    'JobPosting',
    '認定コーチ',
    '認定プロ',
  ];
  for (const forbidden of forbiddenPhrases) {
    assert.equal(
      coachRecruit.includes(forbidden),
      false,
      `coach-recruit に禁止表現/スキーマ「${forbidden}」が含まれています`
    );
  }

  for (const required of [
    '本業の合間の副業・兼業として、週末1コマから活動できますか？',
    'プラットフォームモデル',
    '売上の75%',
    '月額費用は¥0',
    '対象事業該当性の確認を進めるとともに',
  ]) {
    assert.ok(
      coachRecruit.includes(required),
      `coach-recruit に必須表現「${required}」が含まれていません`
    );
  }

  for (const schemaType of ['FAQPage', 'BreadcrumbList', 'WebPage', 'HowTo']) {
    assert.ok(
      coachRecruit.includes(schemaType),
      `coach-recruit に構造化データ「${schemaType}」がありません`
    );
  }
  console.log('PASS [4]: /coach-recruit のメタ情報・構造化データ・禁止語チェック');
}

// 5. /for-gyms ページの構造化データ・JobPosting非使用チェック
{
  const forGyms = readRepoFile('src/app/for-gyms/page.tsx');
  for (const schemaType of ['FAQPage', 'BreadcrumbList', 'Service']) {
    assert.ok(
      forGyms.includes(schemaType),
      `for-gyms に構造化データ「${schemaType}」がありません`
    );
  }
  assert.equal(
    forGyms.includes('JobPosting'),
    false,
    'for-gyms に JobPosting が含まれています'
  );
  console.log('PASS [5]: /for-gyms の構造化データチェック');
}

// 6. docs/coach-acquisition-playbook-2026-12.md の URL 誤記修正・副業OK排除確認
{
  const playbook = readRepoFile('docs/coach-acquisition-playbook-2026-12.md');
  assert.ok(
    playbook.includes('/sports/school-pe'),
    'coach-acquisition-playbook に /sports/school-pe がありません'
  );
  assert.ok(
    playbook.includes('/for-gyms'),
    'coach-acquisition-playbook に /for-gyms がありません'
  );
  assert.equal(
    /\/sports\/pe(?:\s|$|`)/.test(playbook),
    false,
    'coach-acquisition-playbook に誤記 /sports/pe が残存しています'
  );
  assert.equal(
    playbook.includes('副業OK'),
    false,
    'coach-acquisition-playbook に禁止表現「副業OK」が残存しています'
  );
  console.log('PASS [6]: プレイブックの URL 誤記是正・副業OK排除確認');
}

console.log('\nALL TESTS PASSED: SEO/AIO P0 verification');
