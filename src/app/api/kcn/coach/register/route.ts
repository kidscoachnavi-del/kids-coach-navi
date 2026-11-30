import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import {
  extractMonthlySeq,
  formatLegacyCoachApplicationNumber,
  formatSequentialCoachApplicationNumber,
  getCurrentYearMonthJst,
} from '@/lib/kcn-application-number';
import {
  formatCoachQualifications,
  isValidCoachingExperienceYears,
  normalizeCoachQualificationsInput,
} from '@/lib/kcn-coach-qualifications';
import {
  hashOpaqueToken,
  isMissingPhotoTokenTableError,
  issueCoachPhotoToken,
  isValidOpaqueTokenFormat,
  safeCompareHexHash,
} from '@/lib/kcn-photo-token';

const CONTACT_RECIPIENT =
  process.env.CONTACT_TO_EMAIL || 'info.swimpartners@gmail.com';

function isMissingApplicationNumberColumnError(err: {
  code?: string | null;
  message?: string | null;
} | null): boolean {
  if (!err) return false;
  const code = err.code || '';
  const message = err.message || '';
  return (
    (code === '42703' || code === 'PGRST204') &&
    message.includes('application_number')
  );
}

function isMissingQualificationColumnError(err: {
  code?: string | null;
  message?: string | null;
} | null): boolean {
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

/**
 * 月次連番の申請番号（KCN-C-YYYYMM-XXXX）を採番する。
 * 1. DB側の原子的RPC（next_kcn_coach_application_number）を最優先で使用
 * 2. RPC未適用だがカラムのみ存在する場合は同月最大値+1で採番
 * 3. マイグレーション未適用時は null を返し、呼び出し側で旧形式フォールバック
 */
async function issueCoachApplicationNumber(
  supabase: ReturnType<typeof createAdminClient>,
  yearMonth: string
): Promise<{ applicationNumber: string | null; usedRpc: boolean }> {
  const { data: rpcNumber, error: rpcErr } = await supabase.rpc(
    'next_kcn_coach_application_number',
    { p_year_month: yearMonth }
  );

  if (!rpcErr && typeof rpcNumber === 'string' && rpcNumber.trim()) {
    return { applicationNumber: rpcNumber.trim(), usedRpc: true };
  }

  console.warn(
    '[KCN Coach Register] next_kcn_coach_application_number RPC 利用不可のためフォールバック採番を試行します:',
    rpcErr?.message
  );

  const { data: existingRows, error: selectErr } = await supabase
    .from('kcn_coach_profiles')
    .select('application_number')
    .like('application_number', `KCN-C-${yearMonth}-%`);

  if (selectErr) {
    if (isMissingApplicationNumberColumnError(selectErr)) {
      console.warn(
        '[KCN Coach Register] application_number カラム未適用（マイグレーション待ち）のため旧形式申請番号へフォールバックします。'
      );
      return { applicationNumber: null, usedRpc: false };
    }
    console.warn(
      '[KCN Coach Register] 既存申請番号の参照に失敗しました:',
      selectErr.message
    );
    return { applicationNumber: null, usedRpc: false };
  }

  const maxSeq = (existingRows || []).reduce(
    (max, row) => Math.max(max, extractMonthlySeq(row.application_number, yearMonth)),
    0
  );
  return {
    applicationNumber: formatSequentialCoachApplicationNumber(yearMonth, maxSeq + 1),
    usedRpc: false,
  };
}

/**
 * 本人確認済みコーチ新規登録・審査申請 API (POST /api/kcn/coach/register)
 * - kcn_users（role: 'coach'）と kcn_coach_profiles（review_status: 'pending_review'）を保存
 * - 運営（info.swimpartners@gmail.com / Google Chat）へ目視審査依頼を通知
 */
export async function POST(req: NextRequest) {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return NextResponse.json(
      { error: 'Supabase 環境変数が未設定です。' },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();
    const displayName =
      typeof body?.displayName === 'string' ? body.displayName.trim() : '';
    const email = typeof body?.email === 'string' ? body.email.trim() : '';
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const bio = typeof body?.bio === 'string' ? body.bio.trim() : '';
    let avatarUrl =
      typeof body?.avatarUrl === 'string' ? body.avatarUrl.trim() : '';
    let liveSelfieUrl =
      typeof body?.liveSelfieUrl === 'string' ? body.liveSelfieUrl.trim() : '';
    let selfieTimestamp =
      typeof body?.selfieTimestamp === 'string' && body.selfieTimestamp
        ? body.selfieTimestamp
        : '';
    const allowIncompletePhotos = Boolean(body?.allowIncompletePhotos);
    const photoHandoffToken = body?.photoHandoffToken;
    const photoHandoffSecret = body?.photoHandoffSecret;
    const sportCategories = Array.isArray(body?.selectedSports)
      ? body.selectedSports.filter((s: unknown): s is string => typeof s === 'string').slice(0, 3)
      : [];
    const targetAreas = Array.isArray(body?.selectedAreas)
      ? body.selectedAreas.filter((a: unknown): a is string => typeof a === 'string')
      : [];
    const rawExperience =
      typeof body?.coachingExperienceYears === 'string'
        ? body.coachingExperienceYears.trim()
        : '';
    if (rawExperience && !isValidCoachingExperienceYears(rawExperience)) {
      return NextResponse.json(
        { error: '指導経験年数の選択値が不正です。' },
        { status: 400 }
      );
    }
    const coachingExperienceYears = rawExperience || null;
    const { qualifications, qualificationOther } =
      normalizeCoachQualificationsInput(
        body?.qualifications,
        body?.qualificationOther
      );
    const formattedQualifications = formatCoachQualifications(
      qualifications,
      qualificationOther
    );

    if (!displayName || !email || !title) {
      return NextResponse.json(
        { error: '必須項目（お名前・メール・肩書き）が不足しています。' },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();

    // 承認済みプロフィールの再申請による上書きを防止（既存行・kcn_users とも更新しない）
    let authenticatedUserId: string | null = null;
    try {
      const authClient = await createClient();
      const {
        data: { user: authUser },
      } = await authClient.auth.getUser();
      if (authUser?.id) {
        authenticatedUserId = authUser.id;
      }
    } catch {
      // セッション未取得時はメールアドレスベースの既存ユーザー確認へフォールバック
    }

    if (authenticatedUserId) {
      const { data: authProfile } = await supabase
        .from('kcn_coach_profiles')
        .select('review_status')
        .eq('id', authenticatedUserId)
        .maybeSingle();

      if (authProfile?.review_status === 'approved') {
        return NextResponse.json(
          {
            error:
              'すでに承認済みのプロフィールがあります。内容の変更は運営までご連絡ください。',
          },
          { status: 409 }
        );
      }
    }

    let { data: existingUser } = await supabase
      .from('kcn_users')
      .select('id, email, name')
      .ilike('email', email)
      .maybeSingle();

    if (existingUser?.id && existingUser.id !== authenticatedUserId) {
      const { data: existingProfile } = await supabase
        .from('kcn_coach_profiles')
        .select('review_status')
        .eq('id', existingUser.id)
        .maybeSingle();

      if (existingProfile?.review_status === 'approved') {
        return NextResponse.json(
          {
            error:
              'すでに承認済みのプロフィールがあります。内容の変更は運営までご連絡ください。',
          },
          { status: 409 }
        );
      }
    }

    // QRコード連携トークン経由で提出済みの写真がある場合はサーバー側で安全に取得する
    let consumedHandoffTokenId: string | null = null;
    if (
      isValidOpaqueTokenFormat(photoHandoffToken) &&
      isValidOpaqueTokenFormat(photoHandoffSecret)
    ) {
      const tokenHash = hashOpaqueToken(photoHandoffToken);
      const secretHash = hashOpaqueToken(photoHandoffSecret);
      const { data: handoffRow } = await supabase
        .from('kcn_coach_photo_tokens')
        .select(
          'id, purpose, session_secret_hash, avatar_url, compliance_selfie_path, selfie_captured_at, submitted_at, consumed_at'
        )
        .eq('token_hash', tokenHash)
        .maybeSingle();

      if (
        handoffRow &&
        handoffRow.purpose === 'qr_handoff' &&
        !handoffRow.consumed_at &&
        handoffRow.submitted_at &&
        safeCompareHexHash(handoffRow.session_secret_hash, secretHash)
      ) {
        if (!avatarUrl && handoffRow.avatar_url) {
          avatarUrl = handoffRow.avatar_url;
        }
        if (!liveSelfieUrl && handoffRow.compliance_selfie_path) {
          liveSelfieUrl = handoffRow.compliance_selfie_path;
        }
        if (!selfieTimestamp && handoffRow.selfie_captured_at) {
          selfieTimestamp = handoffRow.selfie_captured_at;
        }
        consumedHandoffTokenId = handoffRow.id;
      }
    }

    const hasBothPhotos = Boolean(avatarUrl && liveSelfieUrl);
    if (!hasBothPhotos && !allowIncompletePhotos) {
      return NextResponse.json(
        { error: '必須項目（お名前・メール・肩書き・顔写真・カメラ撮影）が不足しています。' },
        { status: 400 }
      );
    }

    const reviewStatus: 'awaiting_photos' | 'pending_review' = hasBothPhotos
      ? 'pending_review'
      : 'awaiting_photos';

    // 1. kcn_users の取得または新規作成（既存Authユーザーがいる場合はそのIDを再利用）
    if (!existingUser) {
      let authUserId: string | null = null;

      const { data: authCreated, error: authErr } =
        await supabase.auth.admin.createUser({
          email,
          email_confirm: true,
          user_metadata: { name: displayName, role: 'coach' },
        });

      if (authCreated?.user) {
        authUserId = authCreated.user.id;
      } else {
        // 既に Supabase Auth に存在するメールアドレスの場合は既存ユーザーIDを取得して連携する
        console.warn('kcn coach createUser fallback:', authErr?.message);
        const { data: listData } = await supabase.auth.admin.listUsers({
          page: 1,
          perPage: 1000,
        });
        const matchedAuth = listData?.users?.find(
          (u) => u.email?.toLowerCase() === email.toLowerCase()
        );
        if (matchedAuth) {
          authUserId = matchedAuth.id;
        } else {
          console.error('kcn coach createUser failed:', authErr);
          return NextResponse.json(
            {
              error: `コーチアカウントの作成に失敗しました。${authErr?.message ? `(${authErr.message})` : ''}`,
            },
            { status: 500 }
          );
        }
      }

      if (authUserId && authUserId !== authenticatedUserId) {
        const { data: matchedProfile } = await supabase
          .from('kcn_coach_profiles')
          .select('review_status')
          .eq('id', authUserId)
          .maybeSingle();

        if (matchedProfile?.review_status === 'approved') {
          return NextResponse.json(
            {
              error:
                'すでに承認済みのプロフィールがあります。内容の変更は運営までご連絡ください。',
            },
            { status: 409 }
          );
        }
      }

      const { data: insertedUser, error: userErr } = await supabase
        .from('kcn_users')
        .upsert(
          {
            id: authUserId,
            role: 'coach',
            name: displayName,
            email,
          },
          { onConflict: 'id' }
        )
        .select('id, email, name')
        .single();

      if (userErr || !insertedUser) {
        console.error('kcn_users upsert error:', userErr);
        return NextResponse.json(
          { error: 'ユーザー情報の保存に失敗しました。' },
          { status: 500 }
        );
      }
      existingUser = insertedUser;
    }

    // 2. 申請ごとに一意な月次連番の申請番号（KCN-C-YYYYMM-XXXX）を発行し、kcn_coach_profiles へ保存
    const parsedSelfieDate = selfieTimestamp ? new Date(selfieTimestamp) : null;
    const selfieCapturedAtIso = liveSelfieUrl
      ? parsedSelfieDate && !Number.isNaN(parsedSelfieDate.getTime())
        ? parsedSelfieDate.toISOString()
        : new Date().toISOString()
      : null;

    const coreProfilePayload = {
      id: existingUser.id,
      display_name: displayName,
      title,
      bio,
      avatar_url: avatarUrl || null,
      compliance_selfie_path: liveSelfieUrl || null,
      selfie_captured_at: selfieCapturedAtIso,
      sport_categories: sportCategories,
      target_areas: targetAreas,
      review_status: reviewStatus,
    };

    const qualificationFields = {
      coaching_experience_years: coachingExperienceYears,
      qualifications,
      qualification_other: qualificationOther,
    };

    const upsertWithQualificationFallback = async (
      extraPayload: Record<string, unknown>
    ) => {
      const firstTry = await supabase
        .from('kcn_coach_profiles')
        .upsert(
          {
            ...coreProfilePayload,
            ...qualificationFields,
            ...extraPayload,
          },
          { onConflict: 'id' }
        );

      if (!firstTry.error || !isMissingQualificationColumnError(firstTry.error)) {
        return firstTry;
      }

      console.warn(
        '[KCN Coach Register] 指導経験・資格カラム未適用（マイグレーション待ち）のため基本項目のみで保存します。'
      );
      return supabase
        .from('kcn_coach_profiles')
        .upsert(
          {
            ...coreProfilePayload,
            ...extraPayload,
          },
          { onConflict: 'id' }
        );
    };

    const yearMonth = getCurrentYearMonthJst();
    let applicationNumber = formatLegacyCoachApplicationNumber(existingUser.id);
    let profileErr: { code?: string; message?: string } | null = null;

    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const issued = await issueCoachApplicationNumber(supabase, yearMonth);

      if (!issued.applicationNumber) {
        // DBマイグレーション未適用時フォールバック（既存動作を維持）
        const { error } = await upsertWithQualificationFallback({});
        profileErr = error;
        applicationNumber = formatLegacyCoachApplicationNumber(existingUser.id);
        break;
      }

      const { error } = await upsertWithQualificationFallback({
        application_number: issued.applicationNumber,
      });

      if (!error) {
        applicationNumber = issued.applicationNumber;
        profileErr = null;
        break;
      }

      if (isMissingApplicationNumberColumnError(error)) {
        console.warn(
          '[KCN Coach Register] application_number カラム未適用のため旧形式で保存します。'
        );
        const { error: fallbackErr } = await upsertWithQualificationFallback({});
        profileErr = fallbackErr;
        applicationNumber = formatLegacyCoachApplicationNumber(existingUser.id);
        break;
      }

      // フォールバック採番時のユニーク制約衝突（23505）はリトライ
      if (error.code === '23505' && !issued.usedRpc && attempt < maxAttempts) {
        continue;
      }

      profileErr = error;
      break;
    }

    if (profileErr) {
      console.error('kcn_coach_profiles upsert error:', profileErr);
      if (
        reviewStatus === 'awaiting_photos' &&
        (profileErr.code === '23514' || profileErr.code === '23502')
      ) {
        return NextResponse.json(
          {
            error:
              '写真待ち（分割提出）用のDBマイグレーションが未適用です。マイグレーションSQL適用後にご利用ください。',
          },
          { status: 503 }
        );
      }
      return NextResponse.json(
        { error: 'コーチプロフィールの保存に失敗しました。' },
        { status: 500 }
      );
    }

    // QR連携トークンを使用済みにマークし、一時保存していた画像データを削除する
    if (consumedHandoffTokenId) {
      await supabase
        .from('kcn_coach_photo_tokens')
        .update({
          coach_id: existingUser.id,
          application_number: applicationNumber,
          avatar_url: null,
          compliance_selfie_path: null,
          consumed_at: new Date().toISOString(),
        })
        .eq('id', consumedHandoffTokenId);
    }

    const origin =
      process.env.NEXT_PUBLIC_APP_URL ||
      req.nextUrl.origin ||
      'https://kids-coach-navi.com';

    // 分割提出（写真待ち）の場合：後続の写真提出用ワンタイムリンク（7日間有効）を発行
    let photoUploadUrl: string | null = null;
    let photoToken: string | null = null;
    let photoSessionSecret: string | null = null;
    let photoTokenExpiresAt: string | null = null;

    if (reviewStatus === 'awaiting_photos') {
      const issuedToken = await issueCoachPhotoToken(supabase, {
        purpose: 'application_followup',
        coachId: existingUser.id,
        applicationNumber,
      });

      if (issuedToken.data) {
        photoToken = issuedToken.data.token;
        photoSessionSecret = issuedToken.data.sessionSecret;
        photoTokenExpiresAt = issuedToken.data.expiresAt;
        photoUploadUrl = `${origin}/coach/onboarding/photo/${issuedToken.data.token}`;
      } else if (isMissingPhotoTokenTableError(issuedToken.error)) {
        console.warn(
          '[KCN Coach Register] kcn_coach_photo_tokens テーブル未適用（マイグレーション待ち）のため写真提出リンクを発行できませんでした。'
        );
      } else {
        console.error(
          '[KCN Coach Register] 写真提出用トークン発行エラー:',
          issuedToken.error
        );
      }
    }

    // 3. 申請者本人への受付確認メール ＋ 運営への審査申請通知（メール / Google Chat）
    let confirmationEmailSent = false;
    const smtpUser = process.env.SMTP_USER || process.env.GMAIL_USER;
    const smtpPass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
    const smtpHost =
      process.env.SMTP_HOST ||
      (smtpUser?.endsWith('@gmail.com') ? 'smtp.gmail.com' : undefined);
    const smtpPort = parseInt(process.env.SMTP_PORT || '465', 10);

    if (smtpHost && smtpUser && smtpPass) {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });

      const applicantEmailText =
        reviewStatus === 'awaiting_photos'
          ? [
              `${displayName} 様`,
              ``,
              `キッズコーチナビへの本人確認済みコーチ登録申請をいただき、誠にありがとうございます。`,
              `基本情報の申請を受け付けいたしました（現在：写真提出待ち）。`,
              ``,
              `━━━━━━━━━━━━━━━━━━━━━━`,
              `申請番号：${applicationNumber}`,
              `お名前：${displayName}`,
              `肩書き：${title}`,
              ...(coachingExperienceYears ? [`指導経験年数：${coachingExperienceYears}`] : []),
              ...(formattedQualifications.length > 0
                ? [`保有資格：${formattedQualifications.join(' / ')}`]
                : []),
              `指導種目：${sportCategories.join(' / ') || '未設定'}`,
              `対応エリア：${targetAreas.join(' / ') || '未設定'}`,
              `ステータス：写真提出待ち`,
              `━━━━━━━━━━━━━━━━━━━━━━`,
              ``,
              `■ 本人確認用写真の提出について（必須）`,
              `審査へ進むため、スマートフォンまたはカメラ付き端末より以下の専用リンクから「プロフィール用顔写真」と「リアルタイム顔撮影」の2点をご提出ください。`,
              photoUploadUrl
                ? `▼ 写真提出専用リンク（1回限り・7日間有効）\n${photoUploadUrl}`
                : `※ 写真提出リンクの発行に問題が発生しました。お手数ですが ${CONTACT_RECIPIENT} まで申請番号を添えてご連絡ください。`,
              ``,
              `■ 今後の流れ`,
              `1. 上記リンクから写真2点をご提出いただくと、通常の「運営目視審査待ち」へ移行します。`,
              `2. 運営事務局にて目視審査を行います（通常1〜2営業日以内）。`,
              `3. 審査承認後、本メールアドレス宛に承認のご連絡をお送りします。`,
              ``,
              `ご不明点がございましたら、お問い合わせフォーム（${origin}/contact）または ${CONTACT_RECIPIENT} までご連絡ください。`,
              ``,
              `--`,
              `キッズコーチナビ（運営：SWIM PARTNERS）`,
              `${origin}`,
            ].join('\n')
          : [
              `${displayName} 様`,
              ``,
              `キッズコーチナビへの本人確認済みコーチ登録・審査申請をいただき、誠にありがとうございます。`,
              `以下の内容にて申請を受け付けいたしました。`,
              ``,
              `━━━━━━━━━━━━━━━━━━━━━━`,
              `申請番号：${applicationNumber}`,
              `お名前：${displayName}`,
              `肩書き：${title}`,
              ...(coachingExperienceYears ? [`指導経験年数：${coachingExperienceYears}`] : []),
              ...(formattedQualifications.length > 0
                ? [`保有資格：${formattedQualifications.join(' / ')}`]
                : []),
              `指導種目：${sportCategories.join(' / ') || '未設定'}`,
              `対応エリア：${targetAreas.join(' / ') || '未設定'}`,
              `━━━━━━━━━━━━━━━━━━━━━━`,
              ``,
              `■ 今後の流れ`,
              `1. 運営事務局にて、ご提出いただいた顔写真・カメラ撮影画像の目視審査を行います（通常1〜2営業日以内）。`,
              `2. 審査承認後、本メールアドレス宛に承認のご連絡をお送りします。`,
              `3. 承認後にコーチダッシュボードより、振込先口座（Stripe Connect）の連携およびレッスン枠の公開が可能になります。`,
              ``,
              `ご不明点がございましたら、お問い合わせフォーム（${origin}/contact）または ${CONTACT_RECIPIENT} までご連絡ください。`,
              ``,
              `--`,
              `キッズコーチナビ（運営：SWIM PARTNERS）`,
              `${origin}`,
            ].join('\n');

      const adminSubject =
        reviewStatus === 'awaiting_photos'
          ? `【キッズコーチナビ】新規コーチ申請（写真提出待ち）: ${displayName} [${applicationNumber}]`
          : `【キッズコーチナビ】新規コーチ登録（目視審査待ち）: ${displayName} [${applicationNumber}]`;

      const [applicantMailResult] = await Promise.allSettled([
        transporter.sendMail({
          from: `"キッズコーチナビ運営事務局（SWIM PARTNERS）" <${smtpUser}>`,
          to: email,
          replyTo: CONTACT_RECIPIENT,
          subject: `【キッズコーチナビ】本人確認済みコーチ登録申請を受け付けました（申請番号: ${applicationNumber}）`,
          text: applicantEmailText,
        }),
        transporter.sendMail({
          from: `"キッズコーチナビ 審査通知" <${smtpUser}>`,
          to: CONTACT_RECIPIENT,
          subject: adminSubject,
          text: [
            reviewStatus === 'awaiting_photos'
              ? `新規コーチのフォーム先行申請（写真提出待ち）が届きました。写真が揃うまで承認できません。`
              : `新規コーチの登録・本人確認審査申請が届きました。`,
            ``,
            `申請番号: ${applicationNumber}`,
            `ステータス: ${reviewStatus === 'awaiting_photos' ? '写真提出待ち' : '目視審査待ち'}`,
            `コーチID: ${existingUser.id}`,
            `お名前: ${displayName}`,
            `メールアドレス: ${email}`,
            `肩書き: ${title}`,
            ...(coachingExperienceYears ? [`指導経験年数: ${coachingExperienceYears}`] : []),
            ...(formattedQualifications.length > 0
              ? [`保有資格: ${formattedQualifications.join(' / ')}`]
              : []),
            `指導種目: ${sportCategories.join(' / ') || '未設定'}`,
            `対応エリア: ${targetAreas.join(' / ') || '未設定'}`,
            ``,
            `審査ページ: ${origin}/admin/kcn`,
          ].join('\n'),
        }),
      ]);

      if (applicantMailResult.status === 'fulfilled') {
        confirmationEmailSent = true;
      } else {
        console.error('coach applicant confirmation mail error:', applicantMailResult.reason);
      }
    } else {
      console.warn(
        '[KCN Coach Register] SMTP環境変数未設定のため受付確認メール送信をスキップしました:',
        { applicationNumber, email, reviewStatus }
      );
    }

    const gchatWebhookUrl = process.env.GOOGLE_CHAT_WEBHOOK_URL;
    if (gchatWebhookUrl) {
      await fetch(gchatWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: [
            reviewStatus === 'awaiting_photos'
              ? `📝 *【キッズコーチナビ】新規コーチ申請（写真提出待ち）*`
              : `🏅 *【キッズコーチナビ】新規コーチ審査申請*`,
            `• 申請番号: ${applicationNumber}`,
            `• お名前: ${displayName}`,
            `• Email: ${email}`,
            ...(coachingExperienceYears ? [`• 指導経験年数: ${coachingExperienceYears}`] : []),
            ...(formattedQualifications.length > 0
              ? [`• 保有資格: ${formattedQualifications.join(', ')}`]
              : []),
            `• 種目: ${sportCategories.join(', ') || '未設定'}`,
            `• エリア: ${targetAreas.join(', ') || '未設定'}`,
            `• 審査ページ: ${origin}/admin/kcn`,
          ].join('\n'),
        }),
      }).catch((err) => console.error('coach register gchat error:', err));
    }

    return NextResponse.json({
      ok: true,
      coachId: existingUser.id,
      applicationNumber,
      confirmationEmailSent,
      reviewStatus,
      ...(photoUploadUrl
        ? {
            photoUploadUrl,
            photoToken,
            photoSessionSecret,
            photoTokenExpiresAt,
          }
        : {}),
    });
  } catch (err) {
    console.error('kcn coach register error:', err);
    return NextResponse.json(
      { error: '登録申請の処理中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
