import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateCheckoutCustomerIdentity,
  evaluateCoachRegistrationIdentity,
  isUuid,
  ONE_CLICK_CHECKOUT_DISABLED_MESSAGE,
  resolveAppOrigin,
  sanitizeRedirectPath,
} from '../src/lib/kcn-auth-guards';
import { validateChatMessage } from '../src/types/kids-coach-db';

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

// 1. UUID・リダイレクトサニタイズ・Origin解決テスト
{
  assert.equal(isUuid('07f961c0-5ec7-4209-9296-4011362452ed'), true);
  assert.equal(isUuid('slot-1'), false);
  assert.equal(isUuid(''), false);

  assert.equal(sanitizeRedirectPath('/coach/dashboard'), '/coach/dashboard');
  assert.equal(sanitizeRedirectPath('/chat?room=abc&paid=1'), '/chat?room=abc&paid=1');
  assert.equal(sanitizeRedirectPath('https://evil.example.com'), '/');
  assert.equal(sanitizeRedirectPath('//evil.example.com'), '/');
  assert.equal(sanitizeRedirectPath('/chat\r\nSet-Cookie: a=b'), '/');

  assert.equal(
    resolveAppOrigin(null, {
      NEXT_PUBLIC_APP_URL: 'https://kids-coach-navi.com/',
      NEXT_PUBLIC_SITE_URL: 'https://old.example.com',
    }),
    'https://kids-coach-navi.com'
  );
  assert.equal(
    resolveAppOrigin('http://localhost:3000', {
      NEXT_PUBLIC_APP_URL: 'https://kids-coach-navi.com',
    }),
    'http://localhost:3000'
  );
  console.log('PASS [1]: UUID・オープンリダイレクト防止・Origin解決');
}

// 2. コーチ申請の既存ユーザー乗っ取り防止テスト
{
  const rejectedUnauth = evaluateCoachRegistrationIdentity({
    authenticatedUserId: null,
    existingUserId: 'coach-uuid-1',
  });
  assert.equal(rejectedUnauth.allowed, false);
  if (!rejectedUnauth.allowed) {
    assert.equal(rejectedUnauth.status, 409);
    assert.equal(rejectedUnauth.requiresLogin, true);
  }

  const rejectedOther = evaluateCoachRegistrationIdentity({
    authenticatedUserId: 'coach-uuid-2',
    existingUserId: 'coach-uuid-1',
  });
  assert.equal(rejectedOther.allowed, false);

  const allowedSelf = evaluateCoachRegistrationIdentity({
    authenticatedUserId: 'coach-uuid-1',
    existingUserId: 'coach-uuid-1',
  });
  assert.equal(allowedSelf.allowed, true);

  const allowedNew = evaluateCoachRegistrationIdentity({
    authenticatedUserId: null,
    existingUserId: null,
  });
  assert.equal(allowedNew.allowed, true);
  console.log('PASS [2]: コーチ申請時の未認証・別アカウント上書き409拒否');
}

// 3. Checkout 顧客本人性検証テスト
{
  const authMode = evaluateCheckoutCustomerIdentity({
    authenticatedUserId: 'parent-uuid-1',
    existingEmailUserId: 'parent-uuid-1',
  });
  assert.deepEqual(authMode, { mode: 'authenticated', userId: 'parent-uuid-1' });

  const rejectedUnauth = evaluateCheckoutCustomerIdentity({
    authenticatedUserId: null,
    existingEmailUserId: 'parent-uuid-1',
  });
  assert.equal(rejectedUnauth.mode, 'reject');
  if (rejectedUnauth.mode === 'reject') {
    assert.equal(rejectedUnauth.status, 409);
    assert.equal(rejectedUnauth.requiresLogin, true);
  }

  const guestNew = evaluateCheckoutCustomerIdentity({
    authenticatedUserId: null,
    existingEmailUserId: null,
  });
  assert.deepEqual(guestNew, { mode: 'guest_new' });
  console.log('PASS [3]: Checkout 顧客本人性検証（未認証既存顧客409拒否）');
}

// 4. チャット警告文から虚偽保険文言が削除されていること
{
  const lineResult = validateChatMessage('LINE教えて');
  assert.equal(lineResult.hasViolation, true);
  assert.ok(lineResult.reason);
  assert.equal(lineResult.reason.includes('保険'), false);

  const ngResult = validateChatMessage('現金で支払います');
  assert.equal(ngResult.hasViolation, true);
  assert.ok(ngResult.reason);
  assert.equal(ngResult.reason.includes('保険'), false);
  console.log('PASS [4]: チャット警告文の虚偽保険文言撤去');
}

// 5. ソース静的リグレッション検査
{
  const oneClickSrc = readRepoFile('src/app/api/kcn/checkout/one-click/route.ts');
  assert.ok(oneClickSrc.includes('ONE_CLICK_CHECKOUT_DISABLED_MESSAGE'));
  assert.ok(oneClickSrc.includes('403'));
  assert.ok(ONE_CLICK_CHECKOUT_DISABLED_MESSAGE.length > 0);
  assert.equal(oneClickSrc.includes('paymentIntents.create'), false);

  const checkoutSessionSrc = readRepoFile('src/app/api/kcn/checkout/session/route.ts');
  assert.equal(checkoutSessionSrc.includes(".eq('membership_number'"), false);
  assert.ok(checkoutSessionSrc.includes('evaluateCheckoutCustomerIdentity'));

  const forbiddenStrings = [
    'テスト太郎',
    '0035',
    '07f961c0-5ec7-4209-9296-4011362452ed',
    'demo=1',
    '全枠 賠償保険付',
    '自転車',
    '練馬区',
  ];
  const targetFiles = [
    'src/app/checkout/[slotId]/page.tsx',
    'src/components/kids-coach/BookingModal.tsx',
    'src/components/kids-coach/DemandRequestCard.tsx',
    'src/components/kids-coach/HeroSection.tsx',
  ];

  for (const file of targetFiles) {
    const content = readRepoFile(file);
    for (const token of forbiddenStrings) {
      assert.equal(
        content.includes(token),
        false,
        `${file} に禁止文字列「${token}」が残存しています`
      );
    }
  }

  const bookingModalSrc = readRepoFile('src/components/kids-coach/BookingModal.tsx');
  assert.equal(bookingModalSrc.includes('studentName: parentName'), false);
  assert.ok(bookingModalSrc.includes('studentName: studentName.trim()'));

  const calendarSrc = readRepoFile('src/components/kids-coach/BookingCalendarSection.tsx');
  assert.equal(calendarSrc.includes('minutes: 90'), false);
  assert.equal(calendarSrc.includes('minutes: 120'), false);

  console.log('PASS [5]: ソース静的リグレッション検査（one-click停止・テスト文字列撤去・60分固定）');
}

console.log('\nALL TESTS PASSED: ACT-03b security, auth & booking verification');
