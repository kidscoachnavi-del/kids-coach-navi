import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  formatSequentialCoachApplicationNumber,
} from '../src/lib/kcn-application-number';
import {
  InsertCoachApplicationInput,
  KcnCoachApplicationDbAdapter,
  PublishedCoachProfileRecord,
  reviewCoachApplication,
  submitApplicationFollowupPhotos,
  submitCoachApplication,
} from '../src/lib/kcn-coach-applications';
import { canCoachPublishOrConfirmBooking } from '../src/lib/kcn-stripe-connect';
import { loadDemandRequests } from '../src/lib/demand-requests';
import { AREA_LIST, SPORT_CATEGORIES } from '../src/data/kids-coach-master';
import type { CoachApplication, CoachApplicationStatus } from '../src/types/kids-coach-db';

/**
 * インメモリ DB アダプタ（kcn_coach_applications / kcn_coach_profiles 分離仕様の再現）
 */
function createInMemoryApplicationDb() {
  const applications = new Map<string, CoachApplication>();
  const profiles = new Map<string, PublishedCoachProfileRecord>();
  const seqByMonth = new Map<string, number>();
  let appCounter = 0;

  const db: KcnCoachApplicationDbAdapter = {
    async findActiveApplicationByCoachId(coachId) {
      const list = Array.from(applications.values())
        .filter(
          (a) =>
            a.coach_id === coachId &&
            (a.status === 'awaiting_photos' || a.status === 'pending_review')
        )
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      return list[0] ? { ...list[0] } : null;
    },

    async getApplicationById(applicationId) {
      const a = applications.get(applicationId);
      return a ? { ...a } : null;
    },

    async getLatestApplicationByCoachId(coachId, statuses?: CoachApplicationStatus[]) {
      const list = Array.from(applications.values())
        .filter((a) => {
          if (a.coach_id !== coachId) return false;
          if (statuses && statuses.length > 0) {
            return statuses.includes(a.status);
          }
          return true;
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      return list[0] ? { ...list[0] } : null;
    },

    async issueApplicationNumber(yearMonth) {
      const next = (seqByMonth.get(yearMonth) || 0) + 1;
      seqByMonth.set(yearMonth, next);
      return {
        applicationNumber: formatSequentialCoachApplicationNumber(yearMonth, next),
        usedRpc: true,
      };
    },

    async insertApplication(input: InsertCoachApplicationInput) {
      // 部分ユニークインデックス (awaiting_photos / pending_review) を模倣
      const activeDup = Array.from(applications.values()).find(
        (a) =>
          a.coach_id === input.coach_id &&
          (a.status === 'awaiting_photos' || a.status === 'pending_review')
      );
      if (activeDup) {
        return {
          data: null,
          error: {
            code: '23505',
            message: 'duplicate key value violates unique constraint "idx_kcn_coach_applications_active_per_coach"',
          },
        };
      }

      if (input.application_number) {
        const numDup = Array.from(applications.values()).find(
          (a) => a.application_number === input.application_number
        );
        if (numDup) {
          return {
            data: null,
            error: {
              code: '23505',
              message: 'duplicate key value violates unique constraint "idx_kcn_coach_applications_application_number"',
            },
          };
        }
      }

      appCounter += 1;
      const now = new Date(Date.UTC(2026, 11, 2, 0, 0, appCounter)).toISOString();
      const row: CoachApplication = {
        id: `app-${String(appCounter).padStart(4, '0')}`,
        coach_id: input.coach_id,
        application_number: input.application_number,
        display_name: input.display_name,
        title: input.title,
        bio: input.bio,
        avatar_url: input.avatar_url,
        compliance_selfie_path: input.compliance_selfie_path,
        selfie_captured_at: input.selfie_captured_at,
        sport_categories: [...input.sport_categories],
        target_areas: [...input.target_areas],
        coaching_experience_years: input.coaching_experience_years,
        qualifications: input.qualifications ? [...input.qualifications] : null,
        qualification_other: input.qualification_other,
        status: input.status,
        rejection_reason: null,
        reviewed_by: null,
        reviewed_at: null,
        created_at: now,
        updated_at: now,
      };
      applications.set(row.id, row);
      return { data: { ...row }, error: null };
    },

    async updateApplication(applicationId, patch) {
      const current = applications.get(applicationId);
      if (!current) {
        return { data: null, error: { code: 'PGRST116', message: 'not found' } };
      }
      const next: CoachApplication = {
        ...current,
        ...patch,
      };
      applications.set(applicationId, next);
      return { data: { ...next }, error: null };
    },

    async getPublishedProfileById(coachId) {
      const p = profiles.get(coachId);
      return p ? { ...p } : null;
    },

    async upsertPublishedProfileFromApplication(app, reviewerUserId, reviewedAt) {
      const existing = profiles.get(app.coach_id);
      if (existing) {
        const updated: PublishedCoachProfileRecord = {
          ...existing,
          display_name: app.display_name,
          title: app.title,
          bio: app.bio,
          avatar_url: app.avatar_url,
          compliance_selfie_path: app.compliance_selfie_path,
          selfie_captured_at: app.selfie_captured_at,
          sport_categories: [...app.sport_categories],
          target_areas: [...app.target_areas],
          coaching_experience_years: app.coaching_experience_years,
          qualifications: app.qualifications ? [...app.qualifications] : null,
          qualification_other: app.qualification_other,
          application_number: app.application_number,
          review_status: 'approved',
          reviewed_by: reviewerUserId,
          reviewed_at: reviewedAt,
        };
        profiles.set(app.coach_id, updated);
        return { data: { ...updated }, error: null };
      }

      const created: PublishedCoachProfileRecord = {
        id: app.coach_id,
        display_name: app.display_name,
        title: app.title,
        bio: app.bio,
        avatar_url: app.avatar_url,
        compliance_selfie_path: app.compliance_selfie_path,
        selfie_captured_at: app.selfie_captured_at,
        sport_categories: [...app.sport_categories],
        target_areas: [...app.target_areas],
        coaching_experience_years: app.coaching_experience_years,
        qualifications: app.qualifications ? [...app.qualifications] : null,
        qualification_other: app.qualification_other,
        application_number: app.application_number,
        review_status: 'approved',
        reviewed_by: reviewerUserId,
        reviewed_at: reviewedAt,
        stripe_account_id: null,
        stripe_payouts_enabled: false,
        connect_status: 'not_started',
        avg_rating: 0,
        total_completed_lessons: 0,
        created_at: reviewedAt,
      };
      profiles.set(app.coach_id, created);
      return { data: { ...created }, error: null };
    },
  };

  return { db, applications, profiles };
}

async function runTests() {
  const rootDir = path.resolve(__dirname, '..');

  // ---------------------------------------------------------------------------
  // 1. 修正②：サンプル／モックデータの根絶確認
  // ---------------------------------------------------------------------------
  assert.equal(
    fs.existsSync(path.join(rootDir, 'src/data/kids-coach-mock.ts')),
    false,
    'src/data/kids-coach-mock.ts は削除されていること'
  );
  assert.equal(
    fs.existsSync(path.join(rootDir, 'src/lib/kids-coach-store.ts')),
    false,
    'src/lib/kids-coach-store.ts は削除されていること'
  );
  assert.equal(
    fs.existsSync(path.join(rootDir, 'src/components/kids-coach/StripeMockModal.tsx')),
    false,
    'src/components/kids-coach/StripeMockModal.tsx は削除されていること'
  );
  assert.equal(
    fs.existsSync(path.join(rootDir, 'src/data/kids-coach-master.ts')),
    true,
    'src/data/kids-coach-master.ts が存在すること'
  );
  assert.equal(SPORT_CATEGORIES.length, 3, 'SPORT_CATEGORIES が保持されていること');
  assert.equal(AREA_LIST.length, 6, 'AREA_LIST が保持されていること');

  const demandList = loadDemandRequests();
  assert.deepEqual(
    demandList,
    [],
    'loadDemandRequests() は未保存環境で空配列を返しサンプル需要を混入させないこと'
  );

  const demandSource = fs.readFileSync(
    path.join(rootDir, 'src/lib/demand-requests.ts'),
    'utf8'
  );
  assert.equal(
    demandSource.includes('INITIAL_DEMAND_REQUESTS'),
    false,
    'demand-requests.ts に INITIAL_DEMAND_REQUESTS が残存しないこと'
  );

  const kcnCoachesSource = fs.readFileSync(
    path.join(rootDir, 'src/lib/kcn-coaches.ts'),
    'utf8'
  );
  assert.equal(
    kcnCoachesSource.includes('images.unsplash.com'),
    false,
    'kcn-coaches.ts に架空人物画像の Unsplash URL フォールバックが残存しないこと'
  );

  const dashboardClientSource = fs.readFileSync(
    path.join(rootDir, 'src/components/kids-coach/CoachDashboardClient.tsx'),
    'utf8'
  );
  assert.equal(
    dashboardClientSource.includes('INITIAL_DEMAND_REQUESTS'),
    false,
    'CoachDashboardClient.tsx に INITIAL_DEMAND_REQUESTS 参照が残存しないこと'
  );
  assert.equal(
    dashboardClientSource.includes('現在、保護者からの種目・エリアリクエストはありません。'),
    true,
    'CoachDashboardClient.tsx に需要0件時の空状態メッセージがあること'
  );

  // ---------------------------------------------------------------------------
  // 2. 修正③：申請 → 承認 → 公開の一連フロー（分離構成）
  // ---------------------------------------------------------------------------
  {
    const { db, profiles } = createInMemoryApplicationDb();
    const coachId = 'coach-user-001';

    const submit1 = await submitCoachApplication(db, {
      coachId,
      displayName: '新規申請 コーチA',
      title: '元水泳部主将 ｜ 指導歴4年',
      bio: '楽しく25m完泳を目指します',
      avatarUrl: 'data:image/jpeg;base64,AVATAR1',
      complianceSelfiePath: 'data:image/jpeg;base64,SELFIE1',
      selfieCapturedAt: '2026-12-02T10:00:00.000Z',
      sportCategories: ['水泳'],
      targetAreas: ['世田谷区'],
      coachingExperienceYears: '3〜5年',
      qualifications: ['日本スポーツ協会公認指導者'],
      qualificationOther: null,
      status: 'pending_review',
      yearMonth: '202612',
    });

    assert.equal(submit1.ok, true);
    if (!submit1.ok) throw new Error('unexpected failure');
    assert.equal(submit1.applicationNumber, 'KCN-C-202612-0001');
    assert.equal(submit1.application.status, 'pending_review');
    // 申請時点では公開プロフィールに行が作られないこと
    assert.equal(profiles.has(coachId), false);

    // 二重申請（未処理申請がある間の再申請）は 409 でブロック
    const dupSubmit = await submitCoachApplication(db, {
      coachId,
      displayName: '新規申請 コーチA 重複',
      title: '重複テスト',
      bio: '',
      avatarUrl: 'data:image/jpeg;base64,AVATAR_DUP',
      complianceSelfiePath: 'data:image/jpeg;base64,SELFIE_DUP',
      selfieCapturedAt: '2026-12-02T10:05:00.000Z',
      sportCategories: ['水泳'],
      targetAreas: ['世田谷区'],
      coachingExperienceYears: '3〜5年',
      qualifications: null,
      qualificationOther: null,
      status: 'pending_review',
      yearMonth: '202612',
    });
    assert.equal(dupSubmit.ok, false);
    if (!dupSubmit.ok) {
      assert.equal(dupSubmit.status, 409);
    }

    // 承認すると公開プロフィールが作成される
    const approved = await reviewCoachApplication(db, {
      applicationId: submit1.application.id,
      action: 'approve',
      reviewerUserId: 'admin-user-001',
    });
    assert.equal(approved.ok, true);
    if (!approved.ok) throw new Error('unexpected approve error');
    assert.equal(approved.application.status, 'approved');
    assert.equal(approved.publishedProfile?.review_status, 'approved');
    assert.equal(approved.publishedProfile?.display_name, '新規申請 コーチA');
    assert.equal(approved.publishedProfile?.application_number, 'KCN-C-202612-0001');
  }

  // ---------------------------------------------------------------------------
  // 3. 修正③：分割提出（写真待ち → 写真不足承認400拒否 → 写真提出 → 承認公開）
  // ---------------------------------------------------------------------------
  {
    const { db, profiles } = createInMemoryApplicationDb();
    const coachId = 'coach-user-002';

    const splitSubmit = await submitCoachApplication(db, {
      coachId,
      displayName: '分割提出 コーチB',
      title: 'かけっこ指導員',
      bio: '腕振りから丁寧に指導します',
      avatarUrl: null,
      complianceSelfiePath: null,
      selfieCapturedAt: null,
      sportCategories: ['かけっこ・走り方'],
      targetAreas: ['目黒区'],
      coachingExperienceYears: '1〜3年',
      qualifications: null,
      qualificationOther: null,
      status: 'awaiting_photos',
      yearMonth: '202612',
    });

    assert.equal(splitSubmit.ok, true);
    if (!splitSubmit.ok) throw new Error('unexpected split failure');
    assert.equal(splitSubmit.application.status, 'awaiting_photos');
    assert.equal(profiles.has(coachId), false);

    // 写真待ちのまま承認しようとすると 400
    const blockedApprove = await reviewCoachApplication(db, {
      applicationId: splitSubmit.application.id,
      action: 'approve',
      reviewerUserId: 'admin-user-001',
    });
    assert.equal(blockedApprove.ok, false);
    if (!blockedApprove.ok) {
      assert.equal(blockedApprove.status, 400);
    }

    // スマホからフォローアップ写真提出 → applications のみ pending_review へ遷移
    const photoFollowup = await submitApplicationFollowupPhotos(db, {
      applicationId: splitSubmit.application.id,
      coachId,
      avatarUrl: 'data:image/jpeg;base64,AVATAR_B',
      liveSelfieUrl: 'data:image/jpeg;base64,SELFIE_B',
      selfieCapturedAt: '2026-12-02T11:00:00.000Z',
    });
    assert.equal(photoFollowup.ok, true);
    if (!photoFollowup.ok) throw new Error('unexpected followup failure');
    assert.equal(photoFollowup.application.status, 'pending_review');
    assert.equal(profiles.has(coachId), false);

    // 承認後に公開プロフィールが作成される
    const approved = await reviewCoachApplication(db, {
      applicationId: splitSubmit.application.id,
      action: 'approve',
      reviewerUserId: 'admin-user-001',
    });
    assert.equal(approved.ok, true);
    assert.equal(profiles.get(coachId)?.review_status, 'approved');
  }

  // ---------------------------------------------------------------------------
  // 4. 【最重要受け入れ条件】承認済みコーチが再申請 → 却下されても公開プロフィールが不変であること
  // ---------------------------------------------------------------------------
  {
    const { db, profiles } = createInMemoryApplicationDb();
    const coachId = 'coach-user-approved-003';

    // 既に公開中・Stripe Connect 有効・評価実績ありの承認済みコーチをセット
    const originalProfile: PublishedCoachProfileRecord = {
      id: coachId,
      display_name: '公開中 コーチC',
      title: '元実業団陸上 ｜ 指導歴8年',
      bio: '公開中の自己紹介文',
      avatar_url: 'data:image/jpeg;base64,PUBLISHED_AVATAR',
      compliance_selfie_path: 'data:image/jpeg;base64,PUBLISHED_SELFIE',
      selfie_captured_at: '2026-11-20T09:00:00.000Z',
      sport_categories: ['かけっこ・走り方'],
      target_areas: ['世田谷区', '目黒区'],
      review_status: 'approved',
      reviewed_by: 'admin-user-001',
      reviewed_at: '2026-11-20T10:00:00.000Z',
      stripe_account_id: 'acct_live_coach_003',
      stripe_payouts_enabled: true,
      connect_status: 'active',
      avg_rating: 4.9,
      total_completed_lessons: 12,
      application_number: 'KCN-C-202611-0001',
      coaching_experience_years: '5〜10年',
      qualifications: ['中学校・高等学校教諭一種免許（保健体育）'],
      qualification_other: null,
      created_at: '2026-11-20T09:00:00.000Z',
    };
    profiles.set(coachId, { ...originalProfile });

    // 再申請を実行
    const reapp = await submitCoachApplication(db, {
      coachId,
      displayName: '改名テスト コーチC',
      title: '変更申請タイトル',
      bio: '変更申請の自己紹介文（却下されるべき内容）',
      avatarUrl: 'data:image/jpeg;base64,NEW_AVATAR',
      complianceSelfiePath: 'data:image/jpeg;base64,NEW_SELFIE',
      selfieCapturedAt: '2026-12-02T12:00:00.000Z',
      sportCategories: ['学校体育克服'],
      targetAreas: ['港区'],
      coachingExperienceYears: '10年以上',
      qualifications: null,
      qualificationOther: 'テスト資格',
      status: 'pending_review',
      yearMonth: '202612',
    });

    assert.equal(reapp.ok, true);
    if (!reapp.ok) throw new Error('reapplication should succeed');
    assert.equal(reapp.application.status, 'pending_review');
    assert.equal(reapp.applicationNumber, 'KCN-C-202612-0001');

    // 再申請中も公開プロフィールは一切不変
    assert.deepEqual(profiles.get(coachId), originalProfile);

    // 管理画面から再申請を却下
    const rejected = await reviewCoachApplication(db, {
      applicationId: reapp.application.id,
      action: 'reject',
      reviewerUserId: 'admin-user-001',
      reason: '提出写真の再撮影が必要です',
    });
    assert.equal(rejected.ok, true);
    if (!rejected.ok) throw new Error('reject should succeed');
    assert.equal(rejected.application.status, 'rejected');
    assert.equal(rejected.application.rejection_reason, '提出写真の再撮影が必要です');

    // 却下後も公開プロフィール（ページ 200 条件・slots API 公開条件）が完全に不変であること
    const profileAfterReject = profiles.get(coachId);
    assert.deepEqual(
      profileAfterReject,
      originalProfile,
      '承認済みコーチの再申請却下後も kcn_coach_profiles の全項目が不変であること'
    );
    assert.equal(
      canCoachPublishOrConfirmBooking(profileAfterReject),
      true,
      'slots API / checkout API が参照する公開・予約可能条件が引き続き true であること'
    );

    // 却下後に再々申請して承認した場合は、公開プロフィールが更新されつつ Stripe Connect / 評価 / 実績が保持されること
    const reapp2 = await submitCoachApplication(db, {
      coachId,
      displayName: '承認更新後 コーチC',
      title: '元実業団陸上 ｜ 指導歴9年',
      bio: '承認後に反映される自己紹介文',
      avatarUrl: 'data:image/jpeg;base64,NEW_AVATAR_2',
      complianceSelfiePath: 'data:image/jpeg;base64,NEW_SELFIE_2',
      selfieCapturedAt: '2026-12-02T13:00:00.000Z',
      sportCategories: ['かけっこ・走り方', '学校体育克服'],
      targetAreas: ['世田谷区', '港区'],
      coachingExperienceYears: '5〜10年',
      qualifications: ['中学校・高等学校教諭一種免許（保健体育）'],
      qualificationOther: null,
      status: 'pending_review',
      yearMonth: '202612',
    });
    assert.equal(reapp2.ok, true);
    if (!reapp2.ok) throw new Error('second reapplication should succeed');
    assert.equal(reapp2.applicationNumber, 'KCN-C-202612-0002');

    const approved2 = await reviewCoachApplication(db, {
      applicationId: reapp2.application.id,
      action: 'approve',
      reviewerUserId: 'admin-user-001',
    });
    assert.equal(approved2.ok, true);
    const updatedProfile = profiles.get(coachId);
    assert.equal(updatedProfile?.display_name, '承認更新後 コーチC');
    assert.equal(updatedProfile?.review_status, 'approved');
    assert.equal(updatedProfile?.stripe_account_id, 'acct_live_coach_003');
    assert.equal(updatedProfile?.connect_status, 'active');
    assert.equal(updatedProfile?.stripe_payouts_enabled, true);
    assert.equal(updatedProfile?.avg_rating, 4.9);
    assert.equal(updatedProfile?.total_completed_lessons, 12);
  }

  // ---------------------------------------------------------------------------
  // 5. マイグレーション SQL・API 境界の静的検証
  // ---------------------------------------------------------------------------
  const schemaSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/20261202000001_create_coach_applications.sql'),
    'utf8'
  );
  assert.equal(
    schemaSql.includes('CREATE TABLE IF NOT EXISTS public.kcn_coach_applications'),
    true
  );
  assert.equal(
    schemaSql.includes('idx_kcn_coach_applications_active_per_coach'),
    true
  );
  assert.equal(
    schemaSql.includes('FOREIGN KEY (coach_id) REFERENCES public.kcn_users(id) ON DELETE CASCADE'),
    true
  );
  assert.equal(
    schemaSql.includes('FROM public.kcn_coach_applications'),
    true
  );

  const migrateSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/20261202000002_migrate_pending_coach_applications.sql'),
    'utf8'
  );
  assert.equal(
    migrateSql.includes("WHERE cp.review_status IN ('awaiting_photos', 'pending_review', 'rejected')"),
    true
  );
  assert.equal(
    migrateSql.includes('DELETE FROM public.kcn_coach_profiles cp'),
    true
  );

  const registerRouteSource = fs.readFileSync(
    path.join(rootDir, 'src/app/api/kcn/coach/register/route.ts'),
    'utf8'
  );
  assert.equal(
    registerRouteSource.includes("from('kcn_coach_profiles')"),
    false,
    'register/route.ts は kcn_coach_profiles へ直接アクセスしないこと'
  );

  const photoTokenRouteSource = fs.readFileSync(
    path.join(rootDir, 'src/app/api/kcn/coach/photo-token/[token]/route.ts'),
    'utf8'
  );
  assert.equal(
    photoTokenRouteSource.includes("from('kcn_coach_profiles')"),
    false,
    'photo-token/[token]/route.ts は kcn_coach_profiles へ直接アクセスしないこと'
  );

  console.log('ALL TESTS PASSED: coach-applications & mock-removal verification');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
