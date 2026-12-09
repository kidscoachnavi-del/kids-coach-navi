import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * キッズコーチナビ（KCN）全単体テストの統合ランナー
 * - npm test から実行され、現行KCNの回帰テストを順次実行する
 */
const KCN_TEST_FILES = [
  'tests/coach-applications.test.ts',
  'tests/go-sns-redirect.test.ts',
  'tests/stripe-connect.test.ts',
  'tests/stripe-webhook-expired.test.ts',
  'tests/act03b-security-and-booking.test.ts',
  'tests/act09a-legal-ux-utm.test.ts',
  'tests/act09b-safety-chat-lock.test.ts',
  'tests/act05-sns-w49-guardrails.test.ts',
  'tests/act05-sns-w50-guardrails.test.ts',
  'tests/kcn-funnel-tracking.test.ts',
  'tests/for-gyms-pilot.test.ts',
  'tests/seo-aio-p0.test.ts',
  'tests/task-20261204-012-line-and-chat-notify.test.ts',
  'tests/seo-aio-p1-4-organic-utm.test.ts',
];

function resolveLocalTsxBin(): string | null {
  const binName = process.platform === 'win32' ? 'tsx.cmd' : 'tsx';
  const localPath = path.resolve(process.cwd(), 'node_modules/.bin', binName);
  return fs.existsSync(localPath) ? localPath : null;
}

function main() {
  const localTsx = resolveLocalTsxBin();
  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  let passed = 0;

  console.log('====================================================');
  console.log('  キッズコーチナビ (KCN) 統合テストスイート実行');
  console.log('====================================================');

  for (const testFile of KCN_TEST_FILES) {
    console.log(`\n▶ 実行中: ${testFile}`);
    const result = localTsx
      ? spawnSync(localTsx, [testFile], { stdio: 'inherit' })
      : spawnSync(npxCmd, ['--no-install', 'tsx', testFile], {
          stdio: 'inherit',
        });

    // ローカル/キャッシュ未ヒット時は通常の npx tsx へフォールバック
    const finalResult =
      result.status === 0 || localTsx
        ? result
        : spawnSync(npxCmd, ['tsx', testFile], { stdio: 'inherit' });

    if (finalResult.status !== 0) {
      console.error(
        `\n[FAILED] ${testFile} が終了コード ${finalResult.status ?? 1} で失敗しました。`
      );
      process.exit(finalResult.status ?? 1);
    }
    passed += 1;
  }

  console.log(
    `\n====================================================\nALL KCN TEST SUITES PASSED: ${passed} / ${KCN_TEST_FILES.length} 合格\n====================================================`
  );
}

main();
