import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  appendUtmToUrl,
  inferFallbackUtmFromReferrer,
  resolveClientUtm,
} from '../src/lib/kcn-utm';

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

// 1. inferFallbackUtmFromReferrer の検索エンジン / AI検索 / 外部紹介 / 直接流入判定
{
  for (const ref of [
    'https://www.google.com/search?q=kids+coach',
    'https://www.google.co.jp/',
    'https://search.yahoo.co.jp/search?p=swim',
    'https://www.yahoo.co.jp/',
    'https://www.bing.com/search?q=running',
    'https://duckduckgo.com/?q=pe',
  ]) {
    assert.deepEqual(
      inferFallbackUtmFromReferrer(ref, 'kids-coach-navi.com'),
      { utm_source: 'organic_search', utm_medium: 'organic', utm_campaign: null },
      `検索エンジン判定失敗: ${ref}`
    );
  }

  for (const aiRef of [
    'https://www.perplexity.ai/search/test',
    'https://chatgpt.com/c/12345',
    'https://gemini.google.com/app',
  ]) {
    assert.deepEqual(
      inferFallbackUtmFromReferrer(aiRef, 'kids-coach-navi.com'),
      { utm_source: 'organic_search', utm_medium: 'ai_search', utm_campaign: null },
      `AI検索判定失敗: ${aiRef}`
    );
  }

  assert.deepEqual(
    inferFallbackUtmFromReferrer('https://note.com/example', 'kids-coach-navi.com'),
    { utm_source: 'referral', utm_medium: 'referral', utm_campaign: null }
  );

  for (const directRef of [
    '',
    null,
    undefined,
    'https://kids-coach-navi.com/sports/swimming',
    'javascript:alert(1)',
  ]) {
    assert.deepEqual(
      inferFallbackUtmFromReferrer(directRef, 'kids-coach-navi.com'),
      { utm_source: 'direct', utm_medium: 'none', utm_campaign: null },
      `直接/同一ホスト判定失敗: ${String(directRef)}`
    );
  }

  console.log('PASS [1]: inferFallbackUtmFromReferrer 判定テスト');
}

// 2. resolveClientUtm の優先順位・フォールバック上書き・URL引き継ぎテスト
{
  // クエリ明示 UTM がフォールバック由来 stored を上書きし、utm_medium='none' を引きずらない
  assert.deepEqual(
    resolveClientUtm({
      search: '?utm_source=threads',
      stored: { utm_source: 'direct', utm_medium: 'none', utm_campaign: null },
      referrer: 'https://www.google.com/',
      currentHost: 'kids-coach-navi.com',
    }),
    { utm_source: 'threads', utm_medium: null, utm_campaign: null }
  );

  // クエリなし・stored に organic_search がある状態で自サイト遷移しても維持される
  assert.deepEqual(
    resolveClientUtm({
      search: '',
      stored: { utm_source: 'organic_search', utm_medium: 'organic', utm_campaign: null },
      referrer: 'https://kids-coach-navi.com/coach-recruit',
      currentHost: 'kids-coach-navi.com',
    }),
    { utm_source: 'organic_search', utm_medium: 'organic', utm_campaign: null }
  );

  // クエリなし・stored なし・Googleリファラ時は organic_search / organic となりオンボーディングURLへ引き継がれる
  const organicResolved = resolveClientUtm({
    search: '',
    stored: null,
    referrer: 'https://www.google.co.jp/',
    currentHost: 'kids-coach-navi.com',
  });
  assert.deepEqual(organicResolved, {
    utm_source: 'organic_search',
    utm_medium: 'organic',
    utm_campaign: null,
  });
  assert.equal(
    appendUtmToUrl('/coach/onboarding', organicResolved),
    '/coach/onboarding?utm_source=organic_search&utm_medium=organic'
  );

  console.log('PASS [2]: resolveClientUtm 優先順位・URL引き継ぎテスト');
}

// 3. スキル定義の文脈限定ルール同期と計測コンポーネント実装の静的検査
{
  for (const skillPath of [
    '.agents/skills/kids-coach-navi-sns-guardrails/SKILL.md',
    '.agents/skills/kcn-mkt-director/SKILL.md',
    '.agents/skills/kcn-mkt-threads-writer/SKILL.md',
    '.agents/skills/kcn-mkt-x-writer/SKILL.md',
  ]) {
    const content = readRepoFile(skillPath);
    assert.ok(
      content.includes('副業・兼業'),
      `${skillPath} に「副業・兼業」文脈限定ルールがありません`
    );
  }

  for (const schemaGuardSkill of [
    '.agents/skills/kids-coach-navi-sns-guardrails/SKILL.md',
    '.agents/skills/kcn-mkt-director/SKILL.md',
  ]) {
    const content = readRepoFile(schemaGuardSkill);
    assert.ok(
      content.includes('JobPosting'),
      `${schemaGuardSkill} に JobPosting 不使用ルールがありません`
    );
  }

  for (const trackingFile of [
    'src/components/kids-coach/CoachRecruitCtaLink.tsx',
    'src/lib/kcn-funnel-client.ts',
    'src/components/kids-coach/CoachOnboardingDemo.tsx',
  ]) {
    const content = readRepoFile(trackingFile);
    assert.ok(
      content.includes('resolveAndPersistClientUtm'),
      `${trackingFile} が resolveAndPersistClientUtm を使用していません`
    );
  }

  console.log('PASS [3]: スキル定義・計測コンポーネント静的検査');
}

console.log('\nALL TESTS PASSED: SEO/AIO P1-4 organic UTM & skill sync verification');
