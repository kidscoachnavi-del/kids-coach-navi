import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { evaluateIntegratedRoomChatState } from '../src/lib/kcn-chat-safety';
import { validateChatMessage } from '../src/types/kids-coach-db';

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

// 1. 統合ルーム24時間ロック境界・再開放・削除ブロックテスト
{
  const now = new Date('2026-12-10T12:00:00.000Z');
  const end23h59mAgo = new Date(
    now.getTime() - (23 * 60 + 59) * 60 * 1000
  ).toISOString();
  const end24h01mAgo = new Date(
    now.getTime() - (24 * 60 + 1) * 60 * 1000
  ).toISOString();
  const end10hAgo = new Date(now.getTime() - 10 * 60 * 60 * 1000).toISOString();

  // 終了23時間59分後 → 送信可能・削除可能
  const within24h = evaluateIntegratedRoomChatState({
    bookings: [{ status: 'completed', slotEndTime: end23h59mAgo }],
    now,
  });
  assert.equal(within24h.isWritable, true);
  assert.equal(within24h.reason, 'active');
  assert.equal(within24h.canDelete, true);

  // 終了24時間01分後 → 自動ロック
  const over24h = evaluateIntegratedRoomChatState({
    bookings: [{ status: 'completed', slotEndTime: end24h01mAgo }],
    now,
  });
  assert.equal(over24h.isWritable, false);
  assert.equal(over24h.reason, 'locked_24h');
  assert.equal(over24h.canDelete, true);

  // 1件目が24h超でも、2件目に確定予約があれば統合ルームは再開放（削除はブロック）
  const repeatUpcoming = evaluateIntegratedRoomChatState({
    bookings: [
      { status: 'completed', slotEndTime: end24h01mAgo },
      { status: 'confirmed', slotEndTime: '2026-12-15T10:00:00.000Z' },
    ],
    now,
  });
  assert.equal(repeatUpcoming.isWritable, true);
  assert.equal(repeatUpcoming.reason, 'active');
  assert.equal(repeatUpcoming.canDelete, false);

  // 1件目が24h超でも、2件目が終了10時間後なら送信可能
  const repeatWithin24h = evaluateIntegratedRoomChatState({
    bookings: [
      { status: 'completed', slotEndTime: end24h01mAgo },
      { status: 'completed', slotEndTime: end10hAgo },
    ],
    now,
  });
  assert.equal(repeatWithin24h.isWritable, true);
  assert.equal(repeatWithin24h.reason, 'active');
  assert.equal(repeatWithin24h.canDelete, true);

  // 一時停止中は確定予約があっても送信不可＆削除不可
  const suspended = evaluateIntegratedRoomChatState({
    bookings: [{ status: 'confirmed', slotEndTime: '2026-12-15T10:00:00.000Z' }],
    isSuspended: true,
    hasOpenSafetyReport: true,
    now,
  });
  assert.equal(suspended.isWritable, false);
  assert.equal(suspended.reason, 'suspended');
  assert.equal(suspended.canDelete, false);

  // 未対応の安全通報がある場合は24hロック後でも削除不可（証拠保全）
  const openReportOnly = evaluateIntegratedRoomChatState({
    bookings: [{ status: 'completed', slotEndTime: end24h01mAgo }],
    hasOpenSafetyReport: true,
    now,
  });
  assert.equal(openReportOnly.isWritable, false);
  assert.equal(openReportOnly.reason, 'locked_24h');
  assert.equal(openReportOnly.canDelete, false);

  // 削除済ルームは送信不可
  const deleted = evaluateIntegratedRoomChatState({
    bookings: [{ status: 'completed', slotEndTime: end10hAgo }],
    deletedByRole: 'coach',
    now,
  });
  assert.equal(deleted.isWritable, false);
  assert.equal(deleted.reason, 'deleted');
  assert.equal(deleted.canDelete, false);

  // 全予約キャンセル時は送信ロック・削除可
  const allCancelled = evaluateIntegratedRoomChatState({
    bookings: [{ status: 'cancelled', slotEndTime: '2026-12-15T10:00:00.000Z' }],
    now,
  });
  assert.equal(allCancelled.isWritable, false);
  assert.equal(allCancelled.reason, 'locked_24h');
  assert.equal(allCancelled.canDelete, true);

  console.log('PASS [1]: 統合ルーム24hロック・再開放・停止・証拠保全判定');
}

// 2. 拡張NGワード・安全ルール違反ワード検知テスト
{
  const snsSamples = [
    '連絡はInstagramでお願いします',
    'XのDMください',
    'DiscordのID送ります @coach_taro',
    'Zoomでやり取りしましょう',
    'カカオで連絡取りたいです',
  ];
  for (const sample of snsSamples) {
    const res = validateChatMessage(sample);
    assert.equal(res.hasViolation, true, `検知漏れ: ${sample}`);
    assert.ok(res.maskedMessage.includes('【外部連絡先非表示】'));
  }

  const safetySamples = [
    '今日は自宅に呼んでもらえますか？',
    '帰り道に車に乗せて送迎します',
    '保護者なしで二人きりで練習しましょう',
    '着替えを手伝いますよ',
  ];
  for (const sample of safetySamples) {
    const res = validateChatMessage(sample);
    assert.equal(res.hasViolation, true, `安全違反検知漏れ: ${sample}`);
    assert.ok(res.maskedMessage.includes('【安全規約警告ワード】'));
  }

  const legacyPhone = validateChatMessage('電話は 090-1234-5678 です');
  assert.equal(legacyPhone.hasViolation, true);
  assert.ok(legacyPhone.maskedMessage.includes('【電話番号非表示】'));

  const legacyEmail = validateChatMessage('parent@example.com に送って');
  assert.equal(legacyEmail.hasViolation, true);
  assert.ok(legacyEmail.maskedMessage.includes('【メールアドレス非表示】'));

  const clean = validateChatMessage(
    '土曜日の15時に駒沢公園の正門前で集合しましょう。水筒と動きやすい服をお願いします。'
  );
  assert.equal(clean.hasViolation, false);

  console.log('PASS [2]: Phase 1 拡張NGワード＆安全違反ワード検知');
}

// 3. サーバーAPI・UI・マイグレーションの統合検証
{
  const reportApi = readRepoFile('src/app/api/kcn/chat/reports/route.ts');
  assert.ok(reportApi.includes('user.id !== room.parent_id && user.id !== room.coach_id'));
  assert.ok(reportApi.includes('status: 403'));
  assert.ok(reportApi.includes('is_suspended: true'));
  assert.equal(reportApi.includes("from('kcn_coach_profiles')"), false);

  const msgApi = readRepoFile('src/app/api/kcn/chat/messages/route.ts');
  assert.ok(msgApi.includes('evaluateIntegratedRoomChatState'));
  assert.ok(msgApi.includes('!chatState.isWritable'));

  const deleteApi = readRepoFile(
    'src/app/api/kcn/chat/rooms/[roomId]/delete/route.ts'
  );
  assert.ok(deleteApi.includes('evaluateIntegratedRoomChatState'));
  assert.ok(deleteApi.includes('!chatState.canDelete'));
  assert.ok(deleteApi.includes('status: 409'));

  const chatClient = readRepoFile('src/components/kids-coach/ChatClient.tsx');
  assert.equal(
    chatClient.includes('予約後も削除するまでいつでもやり取りできます'),
    false
  );
  assert.equal(
    chatClient.includes('コーチまたは生徒がチャットを削除するまで利用可能'),
    false
  );
  assert.ok(chatClient.includes('evaluateIntegratedRoomChatState'));
  assert.ok(chatClient.includes('通報する'));

  const adminClient = readRepoFile(
    'src/components/admin/KcnAdminDashboardClient.tsx'
  );
  assert.ok(adminClient.includes('resolve_safety_report'));
  assert.ok(adminClient.includes('安全通報・停止管理'));

  const migration = readRepoFile(
    'supabase/migrations/20261202000005_act09b_safety_reports_and_chat_lock.sql'
  );
  assert.ok(migration.includes('ENABLE ROW LEVEL SECURITY'));
  assert.ok(
    migration.includes('DROP POLICY IF EXISTS "kcn_rooms_safe_delete_update"')
  );

  console.log('PASS [3]: API当事者検証・UI文言統一・SQLマイグレーション確認');
}
