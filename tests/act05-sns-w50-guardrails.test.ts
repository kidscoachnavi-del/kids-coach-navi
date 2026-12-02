import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const W49_PATH = path.join(ROOT, 'docs/sns-drafts/2026-w49.md');
const W50_PATH = path.join(ROOT, 'docs/sns-drafts/2026-w50.md');

interface ExtractedDraft {
  id: string;
  platform: 'x' | 'threads';
  text: string;
}

function extractDrafts(markdown: string): ExtractedDraft[] {
  const regex =
    /^###\s+((?:X|TH)-\d{2})\s*$[\s\S]*?```text\n([\s\S]*?)\n```/gm;
  const results: ExtractedDraft[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markdown)) !== null) {
    const id = match[1];
    const text = match[2].trim();
    const platform = id.startsWith('X-') ? 'x' : 'threads';
    results.push({ id, platform, text });
  }
  return results;
}

const w49Texts = new Set(
  extractDrafts(fs.readFileSync(W49_PATH, 'utf8')).map((d) => d.text)
);
const drafts = extractDrafts(fs.readFileSync(W50_PATH, 'utf8'));
const xDrafts = drafts.filter((d) => d.platform === 'x');
const thDrafts = drafts.filter((d) => d.platform === 'threads');

// 1. 本数検証
assert.equal(xDrafts.length, 7, 'W50 X投稿は7本であること');
assert.equal(thDrafts.length, 4, 'W50 Threads投稿は4本であること');
assert.equal(drafts.length, 11, 'W50 合計11本であること');

// 2. W49 と完全同一文面がないこと・禁止語/URL/対象外種目エリアが含まれないこと
const forbiddenPatterns: Array<{ label: string; regex: RegExp }> = [
  { label: 'URL(http)', regex: /https?:\/\//i },
  { label: 'URL(/go/sns)', regex: /\/go\/sns/i },
  { label: 'URL(/coach-recruit)', regex: /\/coach-recruit/i },
  { label: '認定コーチ/認定プロ/公式認定', regex: /(認定コーチ|認定プロ|公式認定)/ },
  { label: 'LINE誘導', regex: /(LINE|ライン公式|ライン追加)/ },
  { label: '誇大求人', regex: /(絶対稼げる|誰でも月収|放置で収入|必ず上達|日本一)/ },
  {
    label: 'エンゲージメントベイト',
    regex: /(いいねで|RTしたら|リプで「|フォローして待って|コメントで詳細)/,
  },
  { label: '対象外エリア/種目', regex: /(全国対応|サッカー|野球|自転車|練馬区)/ },
];

for (const draft of drafts) {
  assert.equal(
    w49Texts.has(draft.text),
    false,
    `${draft.id} が W49 の投稿文面と重複しています`
  );
  for (const { label, regex } of forbiddenPatterns) {
    assert.equal(
      regex.test(draft.text),
      false,
      `${draft.id} に禁止事項（${label}）が検出されました`
    );
  }
}

// 3. 媒体別ルール・文字数検証
const charReport: string[] = [];
for (const draft of xDrafts) {
  const len = draft.text.length;
  assert.ok(
    len >= 1 && len <= 140,
    `${draft.id} の文字数が140字を超えています（現在: ${len}字）`
  );
  const hashtagMatches = draft.text.match(/#[^\s#]+/g) || [];
  assert.ok(
    hashtagMatches.length <= 2,
    `${draft.id} のハッシュタグが2つを超えています（現在: ${hashtagMatches.length}個）`
  );
  charReport.push(`${draft.id}:${len}字(tag=${hashtagMatches.length})`);
}

for (const draft of thDrafts) {
  const len = draft.text.length;
  assert.ok(
    len >= 250 && len <= 420,
    `${draft.id} の文字数が250〜420字の範囲外です（現在: ${len}字）`
  );
  const hashtagMatches = draft.text.match(/#[^\s#]+/g) || [];
  assert.equal(
    hashtagMatches.length,
    0,
    `${draft.id} にハッシュタグが含まれています`
  );
  if (draft.id !== 'TH-01') {
    assert.ok(
      draft.text.includes('？') || draft.text.includes('?'),
      `${draft.id}（共感ストーリー型）に質問締め（？）がありません`
    );
  }
  charReport.push(`${draft.id}:${len}字(tag=0)`);
}

// 4. 募集の伝達性チェック（直接募集型：X 2本以上・Threads 1本以上）
const xDirect = xDrafts.filter((d) => d.text.startsWith('【コーチ募集】'));
assert.ok(
  xDirect.length >= 2,
  `X 直接募集型（【コーチ募集】開始）は2本以上必要です（現在: ${xDirect.length}本）`
);
for (const d of xDirect) {
  for (const keyword of [
    '水泳',
    'かけっこ',
    '体育',
    '6区',
    '5,000',
    '75%',
    'プロフィール',
  ]) {
    assert.ok(
      d.text.includes(keyword),
      `${d.id}（X直接募集型）に必須要素「${keyword}」が不足しています`
    );
  }
}

const thDirect = thDrafts.filter((d) =>
  d.text.startsWith('【コーチ募集のお知らせ】')
);
assert.ok(
  thDirect.length >= 1,
  `Threads 直接募集型（【コーチ募集のお知らせ】開始）は1本以上必要です（現在: ${thDirect.length}本）`
);
for (const d of thDirect) {
  for (const keyword of [
    '水泳',
    'かけっこ',
    '体育',
    '世田谷',
    '目黒',
    '港',
    '渋谷',
    '品川',
    '新宿',
    '5,000',
    '75%',
    '本人確認済みコーチ',
    '応募・詳細はプロフィールのリンクから',
  ]) {
    assert.ok(
      d.text.includes(keyword),
      `${d.id}（Threads直接募集型）に必須要素「${keyword}」が不足しています`
    );
  }
}

console.log('ALL PASS [W50 SNS Guardrails]:', charReport.join(', '));
