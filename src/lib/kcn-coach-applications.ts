import type { createAdminClient } from '@/lib/supabase/admin';
import {
  extractMonthlySeq,
  formatLegacyCoachApplicationNumber,
  formatSequentialCoachApplicationNumber,
  getCurrentYearMonthJst,
} from '@/lib/kcn-application-number';
import type {
  CoachApplication,
  CoachApplicationStatus,
  CoachConnectStatus,
  CoachReviewStatus,
} from '@/types/kids-coach-db';

export interface PublishedCoachProfileRecord {
  id: string;
  display_name: string;
  title: string;
  bio: string;
  avatar_url: string | null;
  compliance_selfie_path: string | null;
  selfie_captured_at: string | null;
  sport_categories: string[];
  target_areas: string[];
  review_status: CoachReviewStatus;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  stripe_account_id?: string | null;
  stripe_payouts_enabled: boolean;
  connect_status?: CoachConnectStatus;
  avg_rating: number;
  total_completed_lessons: number;
  application_number?: string | null;
  coaching_experience_years?: string | null;
  qualifications?: string[] | null;
  qualification_other?: string | null;
  created_at: string;
}

export interface InsertCoachApplicationInput {
  coach_id: string;
  application_number: string | null;
  display_name: string;
  title: string;
  bio: string;
  avatar_url: string | null;
  compliance_selfie_path: string | null;
  selfie_captured_at: string | null;
  sport_categories: string[];
  target_areas: string[];
  coaching_experience_years: string | null;
  qualifications: string[] | null;
  qualification_other: string | null;
  status: CoachApplicationStatus;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
}

export interface DbErrorLike {
  code?: string | null;
  message?: string | null;
}

export interface KcnCoachApplicationDbAdapter {
  findActiveApplicationByCoachId(coachId: string): Promise<CoachApplication | null>;
  getApplicationById(applicationId: string): Promise<CoachApplication | null>;
  getLatestApplicationByCoachId(
    coachId: string,
    statuses?: CoachApplicationStatus[]
  ): Promise<CoachApplication | null>;
  issueApplicationNumber(yearMonth: string): Promise<{
    applicationNumber: string | null;
    usedRpc: boolean;
  }>;
  insertApplication(input: InsertCoachApplicationInput): Promise<{
    data: CoachApplication | null;
    error: DbErrorLike | null;
  }>;
  updateApplication(
    applicationId: string,
    patch: Partial<
      Pick<
        CoachApplication,
        | 'avatar_url'
        | 'compliance_selfie_path'
        | 'selfie_captured_at'
        | 'status'
        | 'rejection_reason'
        | 'reviewed_by'
        | 'reviewed_at'
        | 'updated_at'
      >
    >
  ): Promise<{
    data: CoachApplication | null;
    error: DbErrorLike | null;
  }>;
  getPublishedProfileById(coachId: string): Promise<PublishedCoachProfileRecord | null>;
  upsertPublishedProfileFromApplication(
    app: CoachApplication,
    reviewerUserId: string,
    reviewedAt: string
  ): Promise<{
    data: PublishedCoachProfileRecord | null;
    error: DbErrorLike | null;
  }>;
}

export function isMissingCoachApplicationsTableError(err: DbErrorLike | null): boolean {
  if (!err) return false;
  const code = err.code || '';
  const message = err.message || '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    message.includes('kcn_coach_applications')
  );
}

function isMissingQualificationColumnError(err: DbErrorLike | null): boolean {
  if (!err) return false;
  const code = err.code || '';
  const message = err.message || '';
  return (
    (code === '42703' || code === 'PGRST204') &&
    (message.includes('coaching_experience_years') ||
      message.includes('qualifications') ||
      message.includes('qualification_other'))
  );
}

function isMissingApplicationNumberColumnError(err: DbErrorLike | null): boolean {
  if (!err) return false;
  const code = err.code || '';
  const message = err.message || '';
  return (
    (code === '42703' || code === 'PGRST204') &&
    message.includes('application_number')
  );
}

export interface SubmitCoachApplicationParams {
  coachId: string;
  displayName: string;
  title: string;
  bio: string;
  avatarUrl: string | null;
  complianceSelfiePath: string | null;
  selfieCapturedAt: string | null;
  sportCategories: string[];
  targetAreas: string[];
  coachingExperienceYears: string | null;
  qualifications: string[] | null;
  qualificationOther: string | null;
  status: 'awaiting_photos' | 'pending_review';
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  yearMonth?: string;
}

export type SubmitCoachApplicationResult =
  | {
      ok: true;
      application: CoachApplication;
      applicationNumber: string;
    }
  | {
      ok: false;
      status: 409 | 500 | 503;
      error: string;
      activeApplication?: CoachApplication;
    };

/**
 * コーチ登録申請を kcn_coach_applications へ保存する（kcn_coach_profiles には一切触れない）。
 * 同一コーチに未処理申請（awaiting_photos / pending_review）がある場合は二重申請を防止して 409 を返す。
 */
export async function submitCoachApplication(
  db: KcnCoachApplicationDbAdapter,
  params: SubmitCoachApplicationParams
): Promise<SubmitCoachApplicationResult> {
  const existingActive = await db.findActiveApplicationByCoachId(params.coachId);
  if (existingActive) {
    const appNo =
      existingActive.application_number ||
      formatLegacyCoachApplicationNumber(params.coachId);
    return {
      ok: false,
      status: 409,
      error: `現在審査中または写真提出待ちの申請があります（申請番号: ${appNo}）。審査結果の通知までお待ちいただくか、運営までご連絡ください。`,
      activeApplication: existingActive,
    };
  }

  const yearMonth = params.yearMonth || getCurrentYearMonthJst();
  const maxAttempts = 3;
  let lastError: DbErrorLike | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const issued = await db.issueApplicationNumber(yearMonth);
    const candidateNumber =
      issued.applicationNumber || formatLegacyCoachApplicationNumber(params.coachId);

    const { data, error } = await db.insertApplication({
      coach_id: params.coachId,
      application_number: candidateNumber,
      display_name: params.displayName,
      title: params.title,
      bio: params.bio,
      avatar_url: params.avatarUrl,
      compliance_selfie_path: params.complianceSelfiePath,
      selfie_captured_at: params.selfieCapturedAt,
      sport_categories: params.sportCategories,
      target_areas: params.targetAreas,
      coaching_experience_years: params.coachingExperienceYears,
      qualifications: params.qualifications,
      qualification_other: params.qualificationOther,
      status: params.status,
      ...(params.utmSource ? { utm_source: params.utmSource } : {}),
      ...(params.utmMedium ? { utm_medium: params.utmMedium } : {}),
      ...(params.utmCampaign ? { utm_campaign: params.utmCampaign } : {}),
    });

    if (!error && data) {
      return {
        ok: true,
        application: data,
        applicationNumber: data.application_number || candidateNumber,
      };
    }

    lastError = error;

    if (isMissingCoachApplicationsTableError(error)) {
      return {
        ok: false,
        status: 503,
        error:
          '申請テーブル（kcn_coach_applications）が未適用です。マイグレーションSQL適用後にご利用ください。',
      };
    }

    if (error?.code === '23505') {
      const msg = error.message || '';
      if (msg.includes('active_per_coach') || msg.includes('coach_id')) {
        return {
          ok: false,
          status: 409,
          error:
            '現在審査中または写真提出待ちの申請があります。審査結果の通知までお待ちください。',
        };
      }
      if (!issued.usedRpc && attempt < maxAttempts) {
        continue;
      }
    }

    break;
  }

  console.error('[KCN Coach Applications] insertApplication error:', lastError);
  return {
    ok: false,
    status: 500,
    error: 'コーチ登録申請の保存に失敗しました。',
  };
}

export type SubmitFollowupPhotosResult =
  | {
      ok: true;
      application: CoachApplication;
    }
  | {
      ok: false;
      status: 400 | 404 | 409 | 500;
      error: string;
    };

/**
 * 分割提出（写真待ち）のフォローアップ写真を kcn_coach_applications へ反映する。
 * kcn_coach_profiles には一切触れない。
 */
export async function submitApplicationFollowupPhotos(
  db: KcnCoachApplicationDbAdapter,
  params: {
    applicationId?: string | null;
    coachId?: string | null;
    avatarUrl?: string | null;
    liveSelfieUrl: string;
    selfieCapturedAt: string;
  }
): Promise<SubmitFollowupPhotosResult> {
  let targetApp: CoachApplication | null = null;
  if (params.applicationId) {
    targetApp = await db.getApplicationById(params.applicationId);
  }
  if (!targetApp && params.coachId) {
    targetApp =
      (await db.getLatestApplicationByCoachId(params.coachId, ['awaiting_photos'])) ||
      (await db.getLatestApplicationByCoachId(params.coachId));
  }

  if (!targetApp) {
    return {
      ok: false,
      status: 404,
      error: '対象のコーチ申請レコードが見つかりません。',
    };
  }

  if (targetApp.status === 'approved') {
    return {
      ok: false,
      status: 409,
      error: 'この申請はすでに審査承認済みです。',
    };
  }

  const resolvedAvatarUrl =
    (typeof params.avatarUrl === 'string' && params.avatarUrl.trim()) ||
    (typeof targetApp.avatar_url === 'string' && targetApp.avatar_url.trim()) ||
    '';

  if (!resolvedAvatarUrl) {
    return {
      ok: false,
      status: 400,
      error: '公開プロフィール用 顔写真を選択してください。',
    };
  }

  const nowIso = new Date().toISOString();
  const { data: updated, error } = await db.updateApplication(targetApp.id, {
    avatar_url: resolvedAvatarUrl,
    compliance_selfie_path: params.liveSelfieUrl,
    selfie_captured_at: params.selfieCapturedAt,
    status: 'pending_review',
    updated_at: nowIso,
  });

  if (error || !updated) {
    return {
      ok: false,
      status: 500,
      error: '写真データの保存に失敗しました。時間をおいて再度お試しください。',
    };
  }

  return { ok: true, application: updated };
}

export type ReviewCoachApplicationResult =
  | {
      ok: true;
      application: CoachApplication;
      publishedProfile: PublishedCoachProfileRecord | null;
    }
  | {
      ok: false;
      status: 400 | 404 | 500;
      error: string;
    };

/**
 * 管理者による審査（承認・却下）を実行する。
 * - approve: 写真2点の存在を強制検証し、kcn_coach_profiles へ承認済み公開プロフィールを反映する。
 * - reject : kcn_coach_applications のステータスと却下理由のみ更新し、既存の kcn_coach_profiles には一切触れない。
 */
export async function reviewCoachApplication(
  db: KcnCoachApplicationDbAdapter,
  params: {
    applicationId?: string | null;
    coachId?: string | null;
    action: 'approve' | 'reject';
    reviewerUserId: string;
    reason?: string;
    reviewedAt?: string;
  }
): Promise<ReviewCoachApplicationResult> {
  let targetApp: CoachApplication | null = null;
  if (params.applicationId) {
    targetApp = await db.getApplicationById(params.applicationId);
  } else if (params.coachId) {
    targetApp =
      (await db.getLatestApplicationByCoachId(params.coachId, [
        'pending_review',
        'awaiting_photos',
      ])) || (await db.getLatestApplicationByCoachId(params.coachId));
  }

  if (!targetApp) {
    return {
      ok: false,
      status: 404,
      error: '対象のコーチ申請が見つかりません。',
    };
  }

  const reviewedAt = params.reviewedAt || new Date().toISOString();

  if (params.action === 'reject') {
    const trimmedReason = params.reason?.trim() || null;
    const { data: rejectedApp, error: rejectErr } = await db.updateApplication(
      targetApp.id,
      {
        status: 'rejected',
        rejection_reason: trimmedReason,
        reviewed_by: params.reviewerUserId,
        reviewed_at: reviewedAt,
        updated_at: reviewedAt,
      }
    );

    if (rejectErr || !rejectedApp) {
      return {
        ok: false,
        status: 500,
        error: '審査ステータスの更新に失敗しました。',
      };
    }

    // 却下時は公開プロフィールを一切変更しない（既存の公開コーチをそのまま維持）
    const existingPublished = await db.getPublishedProfileById(targetApp.coach_id);
    return {
      ok: true,
      application: rejectedApp,
      publishedProfile: existingPublished,
    };
  }

  // 承認時は顔写真＋リアルタイム顔撮影の2点が揃っていることをサーバー側でも強制チェック
  const hasAvatar =
    typeof targetApp.avatar_url === 'string' &&
    targetApp.avatar_url.trim().length > 0;
  const hasSelfie =
    typeof targetApp.compliance_selfie_path === 'string' &&
    targetApp.compliance_selfie_path.trim().length > 0;

  if (targetApp.status === 'awaiting_photos' || !hasAvatar || !hasSelfie) {
    return {
      ok: false,
      status: 400,
      error:
        '顔写真およびリアルタイム顔撮影が揃っていないため承認できません（写真提出待ち）。',
    };
  }

  // 公開プロフィール（kcn_coach_profiles）への作成・更新は承認フローのみが実行する
  const { data: publishedProfile, error: publishErr } =
    await db.upsertPublishedProfileFromApplication(
      targetApp,
      params.reviewerUserId,
      reviewedAt
    );

  if (publishErr || !publishedProfile) {
    return {
      ok: false,
      status: 500,
      error: '公開プロフィールの反映に失敗しました。',
    };
  }

  const { data: approvedApp, error: appErr } = await db.updateApplication(
    targetApp.id,
    {
      status: 'approved',
      rejection_reason: null,
      reviewed_by: params.reviewerUserId,
      reviewed_at: reviewedAt,
      updated_at: reviewedAt,
    }
  );

  if (appErr || !approvedApp) {
    return {
      ok: false,
      status: 500,
      error: '申請ステータスの更新に失敗しました。',
    };
  }

  return {
    ok: true,
    application: approvedApp,
    publishedProfile,
  };
}

/**
 * Supabase Admin Client 向けのアダプタ実装
 */
export function createSupabaseCoachApplicationDbAdapter(
  supabase: ReturnType<typeof createAdminClient>
): KcnCoachApplicationDbAdapter {
  return {
    async findActiveApplicationByCoachId(coachId) {
      const { data } = await supabase
        .from('kcn_coach_applications')
        .select('*')
        .eq('coach_id', coachId)
        .in('status', ['awaiting_photos', 'pending_review'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      return (data as CoachApplication | null) || null;
    },

    async getApplicationById(applicationId) {
      const { data } = await supabase
        .from('kcn_coach_applications')
        .select('*')
        .eq('id', applicationId)
        .maybeSingle();
      return (data as CoachApplication | null) || null;
    },

    async getLatestApplicationByCoachId(coachId, statuses) {
      let query = supabase
        .from('kcn_coach_applications')
        .select('*')
        .eq('coach_id', coachId);

      if (statuses && statuses.length > 0) {
        query = query.in('status', statuses);
      }

      const { data } = await query
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      return (data as CoachApplication | null) || null;
    },

    async issueApplicationNumber(yearMonth) {
      const { data: rpcNumber, error: rpcErr } = await supabase.rpc(
        'next_kcn_coach_application_number',
        { p_year_month: yearMonth }
      );

      if (!rpcErr && typeof rpcNumber === 'string' && rpcNumber.trim()) {
        return { applicationNumber: rpcNumber.trim(), usedRpc: true };
      }

      console.warn(
        '[KCN Coach Applications] next_kcn_coach_application_number RPC 利用不可のためフォールバック採番を試行します:',
        rpcErr?.message
      );

      const [{ data: appRows, error: appErr }, { data: profileRows, error: profileErr }] =
        await Promise.all([
          supabase
            .from('kcn_coach_applications')
            .select('application_number')
            .like('application_number', `KCN-C-${yearMonth}-%`),
          supabase
            .from('kcn_coach_profiles')
            .select('application_number')
            .like('application_number', `KCN-C-${yearMonth}-%`),
        ]);

      if (appErr && isMissingApplicationNumberColumnError(appErr)) {
        return { applicationNumber: null, usedRpc: false };
      }

      const allRows = [
        ...(appErr ? [] : appRows || []),
        ...(profileErr ? [] : profileRows || []),
      ];

      const maxSeq = allRows.reduce(
        (max, row) => Math.max(max, extractMonthlySeq(row.application_number, yearMonth)),
        0
      );

      return {
        applicationNumber: formatSequentialCoachApplicationNumber(yearMonth, maxSeq + 1),
        usedRpc: false,
      };
    },

    async insertApplication(input) {
      const { data, error } = await supabase
        .from('kcn_coach_applications')
        .insert(input)
        .select('*')
        .maybeSingle();

      // 本番DBへ utm_* カラム追加マイグレーションが未適用の場合でも申請自体を落とさないフォールバック
      const isMissingUtmColumn =
        error &&
        (input.utm_source !== undefined ||
          input.utm_medium !== undefined ||
          input.utm_campaign !== undefined) &&
        (error.code === '42703' ||
          error.code === 'PGRST204' ||
          (error.message || '').includes('utm_'));

      if (isMissingUtmColumn) {
        const {
          utm_source: _s,
          utm_medium: _m,
          utm_campaign: _c,
          ...fallbackInput
        } = input;
        const retry = await supabase
          .from('kcn_coach_applications')
          .insert(fallbackInput)
          .select('*')
          .maybeSingle();
        return {
          data: (retry.data as CoachApplication | null) || null,
          error: retry.error
            ? { code: retry.error.code, message: retry.error.message }
            : null,
        };
      }

      return {
        data: (data as CoachApplication | null) || null,
        error: error ? { code: error.code, message: error.message } : null,
      };
    },

    async updateApplication(applicationId, patch) {
      const { data, error } = await supabase
        .from('kcn_coach_applications')
        .update(patch)
        .eq('id', applicationId)
        .select('*')
        .maybeSingle();
      return {
        data: (data as CoachApplication | null) || null,
        error: error ? { code: error.code, message: error.message } : null,
      };
    },

    async getPublishedProfileById(coachId) {
      const { data } = await supabase
        .from('kcn_coach_profiles')
        .select('*')
        .eq('id', coachId)
        .maybeSingle();
      return (data as PublishedCoachProfileRecord | null) || null;
    },

    async upsertPublishedProfileFromApplication(app, reviewerUserId, reviewedAt) {
      const existing = await this.getPublishedProfileById(app.coach_id);

      const coreUpdateFields = {
        display_name: app.display_name,
        title: app.title,
        bio: app.bio || '',
        avatar_url: app.avatar_url,
        compliance_selfie_path: app.compliance_selfie_path,
        selfie_captured_at: app.selfie_captured_at,
        sport_categories: app.sport_categories || [],
        target_areas: app.target_areas || [],
        review_status: 'approved' as const,
        reviewed_by: reviewerUserId,
        reviewed_at: reviewedAt,
      };

      const extendedFields = {
        application_number: app.application_number,
        coaching_experience_years: app.coaching_experience_years,
        qualifications: app.qualifications,
        qualification_other: app.qualification_other,
      };

      if (existing) {
        // 既存公開行がある場合：Stripe Connect 状態・評価・実績件数・created_at はそのまま保持しプロフィール内容のみ反映
        const firstTry = await supabase
          .from('kcn_coach_profiles')
          .update({
            ...coreUpdateFields,
            ...extendedFields,
          })
          .eq('id', app.coach_id)
          .select('*')
          .maybeSingle();

        if (
          !firstTry.error ||
          (!isMissingQualificationColumnError(firstTry.error) &&
            !isMissingApplicationNumberColumnError(firstTry.error))
        ) {
          return {
            data: (firstTry.data as PublishedCoachProfileRecord | null) || null,
            error: firstTry.error
              ? { code: firstTry.error.code, message: firstTry.error.message }
              : null,
          };
        }

        const fallback = await supabase
          .from('kcn_coach_profiles')
          .update(coreUpdateFields)
          .eq('id', app.coach_id)
          .select('*')
          .maybeSingle();

        return {
          data: (fallback.data as PublishedCoachProfileRecord | null) || null,
          error: fallback.error
            ? { code: fallback.error.code, message: fallback.error.message }
            : null,
        };
      }

      // 新規公開行を作成
      const insertBase = {
        id: app.coach_id,
        ...coreUpdateFields,
        connect_status: 'not_started' as const,
        stripe_payouts_enabled: false,
        avg_rating: 0,
        total_completed_lessons: 0,
      };

      const firstInsert = await supabase
        .from('kcn_coach_profiles')
        .insert({
          ...insertBase,
          ...extendedFields,
        })
        .select('*')
        .maybeSingle();

      if (
        !firstInsert.error ||
        (!isMissingQualificationColumnError(firstInsert.error) &&
          !isMissingApplicationNumberColumnError(firstInsert.error))
      ) {
        return {
          data: (firstInsert.data as PublishedCoachProfileRecord | null) || null,
          error: firstInsert.error
            ? { code: firstInsert.error.code, message: firstInsert.error.message }
            : null,
        };
      }

      const fallbackInsert = await supabase
        .from('kcn_coach_profiles')
        .insert(insertBase)
        .select('*')
        .maybeSingle();

      return {
        data: (fallbackInsert.data as PublishedCoachProfileRecord | null) || null,
        error: fallbackInsert.error
          ? { code: fallbackInsert.error.code, message: fallbackInsert.error.message }
          : null,
      };
    },
  };
}
