import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { formatLegacyCoachApplicationNumber } from '@/lib/kcn-application-number';
import {
  createSupabaseCoachApplicationDbAdapter,
  submitCoachApplication,
} from '@/lib/kcn-coach-applications';
import {
  formatCoachQualifications,
  isValidCoachingExperienceYears,
  normalizeCoachQualificationsInput,
} from '@/lib/kcn-coach-qualifications';
import { evaluateCoachRegistrationIdentity } from '@/lib/kcn-auth-guards';
import { sanitizeUtmValue } from '@/lib/kcn-utm';
import {
  hashOpaqueToken,
  isMissingPhotoTokenTableError,
  issueCoachPhotoToken,
  isValidOpaqueTokenFormat,
  safeCompareHexHash,
  validatePhotoDataUrl,
} from '@/lib/kcn-photo-token';

const CONTACT_RECIPIENT =
  process.env.CONTACT_TO_EMAIL || 'info.swimpartners@gmail.com';

// 軽量IPレート制限（15分あたり最大10回）
const REGISTER_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const REGISTER_RATE_LIMIT_MAX_REQUESTS = 10;
const registerRateLimitMap = new Map<string, number[]>();

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

function checkRegisterRateLimit(ip: string): boolean {
  const now = Date.now();
  const cutoff = now - REGISTER_RATE_LIMIT_WINDOW_MS;
  const timestamps = (registerRateLimitMap.get(ip) || []).filter(
    (ts) => ts > cutoff
  );
  if (timestamps.length >= REGISTER_RATE_LIMIT_MAX_REQUESTS) {
    registerRateLimitMap.set(ip, timestamps);
    return false;
  }
  timestamps.push(now);
  registerRateLimitMap.set(ip, timestamps);

  if (registerRateLimitMap.size > 500) {
    for (const [key, list] of registerRateLimitMap.entries()) {
      const valid = list.filter((ts) => ts > cutoff);
      if (valid.length === 0) {
        registerRateLimitMap.delete(key);
      } else {
        registerRateLimitMap.set(key, valid);
      }
    }
  }
  return true;
}

/**
 * Supabase Auth の全ユーザーをページネーション走査してメールアドレス一致ユーザーを検索する
 */
async function findAuthUserByEmail(
  supabase: ReturnType<typeof createAdminClient>,
  email: string
): Promise<{ id: string; email?: string | null } | null> {
  const target = email.toLowerCase();
  const perPage = 1000;
  const maxPages = 20;

  for (let page = 1; page <= maxPages; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error || !data?.users || data.users.length === 0) {
      break;
    }
    const matched = data.users.find(
      (u) => u.email?.toLowerCase() === target
    );
    if (matched) {
      return matched;
    }
    if (data.users.length < perPage) {
      break;
    }
  }
  return null;
}

/**
 * 本人確認済みコーチ新規登録・審査申請 API (POST /api/kcn/coach/register)
 * - 申請データは専用テーブル kcn_coach_applications へ保存し、公開プロフィールには一切触れない
 * - 承認済みコーチの再申請も許可しつつ、未処理申請（awaiting_photos / pending_review）がある場合は二重申請を防止（409）
 * - 運営（info.swimpartners@gmail.com / Google Chat）へ目視審査依頼を通知
 */
export async function POST(req: NextRequest) {
  if (!checkRegisterRateLimit(getClientIp(req))) {
    return NextResponse.json(
      {
        error:
          '短時間に多数の申請リクエストが送信されました。しばらく時間をおいて再度お試しください。',
      },
      { status: 429 }
    );
  }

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
      ? body.selectedSports
          .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s: string) => s.trim())
          .slice(0, 3)
      : [];
    const targetAreas = Array.isArray(body?.selectedAreas)
      ? body.selectedAreas
          .filter((a: unknown): a is string => typeof a === 'string' && a.trim().length > 0)
          .map((a: string) => a.trim())
      : [];
    const rawExperience =
      typeof body?.coachingExperienceYears === 'string'
        ? body.coachingExperienceYears.trim()
        : '';
    if (!rawExperience || !isValidCoachingExperienceYears(rawExperience)) {
      return NextResponse.json(
        { error: '指導経験年数を選択してください。' },
        { status: 400 }
      );
    }
    const coachingExperienceYears = rawExperience;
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

    if (sportCategories.length === 0) {
      return NextResponse.json(
        { error: '指導できるメイン種目を1つ以上選択してください。' },
        { status: 400 }
      );
    }

    if (targetAreas.length === 0) {
      return NextResponse.json(
        { error: '対応エリアを1つ以上選択してください。' },
        { status: 400 }
      );
    }

    // 直接送信された写真データがある場合は形式・サイズ上限を厳格に検証する
    if (avatarUrl) {
      const avatarCheck = validatePhotoDataUrl(avatarUrl, '公開プロフィール用 顔写真');
      if (!avatarCheck.ok) {
        return NextResponse.json({ error: avatarCheck.error }, { status: 400 });
      }
      avatarUrl = avatarCheck.value;
    }
    if (liveSelfieUrl) {
      const selfieCheck = validatePhotoDataUrl(
        liveSelfieUrl,
        'リアルタイム顔撮影画像'
      );
      if (!selfieCheck.ok) {
        return NextResponse.json({ error: selfieCheck.error }, { status: 400 });
      }
      liveSelfieUrl = selfieCheck.value;
    }

    const supabase = createAdminClient();
    const appDb = createSupabaseCoachApplicationDbAdapter(supabase);

    // ログイン中ユーザーがいる場合は、先に kcn_coach_applications の未処理申請を確認（二重申請防止）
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
      const activeAuthApp = await appDb.findActiveApplicationByCoachId(
        authenticatedUserId
      );
      if (activeAuthApp) {
        const appNo =
          activeAuthApp.application_number ||
          formatLegacyCoachApplicationNumber(authenticatedUserId);
        return NextResponse.json(
          {
            error: `現在審査中または写真提出待ちの申請があります（申請番号: ${appNo}）。審査結果の通知までお待ちいただくか、運営までご連絡ください。`,
          },
          { status: 409 }
        );
      }
    }

    let { data: existingUser } = await supabase
      .from('kcn_users')
      .select('id, email, name, role')
      .ilike('email', email)
      .maybeSingle();

    if (existingUser?.id) {
      const identityCheck = evaluateCoachRegistrationIdentity({
        authenticatedUserId,
        existingUserId: existingUser.id,
      });
      if (!identityCheck.allowed) {
        return NextResponse.json(
          {
            error: identityCheck.error,
            requiresLogin: identityCheck.requiresLogin,
          },
          { status: identityCheck.status }
        );
      }
    }

    if (existingUser?.id && existingUser.id !== authenticatedUserId) {
      const activeExistingApp = await appDb.findActiveApplicationByCoachId(
        existingUser.id
      );
      if (activeExistingApp) {
        const appNo =
          activeExistingApp.application_number ||
          formatLegacyCoachApplicationNumber(existingUser.id);
        return NextResponse.json(
          {
            error: `現在審査中または写真提出待ちの申請があります（申請番号: ${appNo}）。審査結果の通知までお待ちいただくか、運営までご連絡ください。`,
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

    // 1. kcn_users の取得または新規作成（既存ユーザーの名前・ロールは上書きしない）
    // LINEログイン等で先にアカウント作成済みのログイン中コーチが後からメールアドレスを入力して申請した場合、
    // 別UUIDを二重作成せずログイン中の既存ユーザーIDへメールアドレスと申請を紐付ける
    if (!existingUser && authenticatedUserId) {
      const matchedAuthByEmail = await findAuthUserByEmail(supabase, email);
      if (matchedAuthByEmail && matchedAuthByEmail.id !== authenticatedUserId) {
        const conflictCheck = evaluateCoachRegistrationIdentity({
          authenticatedUserId,
          existingUserId: matchedAuthByEmail.id,
        });
        if (!conflictCheck.allowed) {
          return NextResponse.json(
            {
              error: conflictCheck.error,
              requiresLogin: conflictCheck.requiresLogin,
            },
            { status: conflictCheck.status }
          );
        }
      }

      const { data: currentAuthKcnUser } = await supabase
        .from('kcn_users')
        .select('id, email, name, role')
        .eq('id', authenticatedUserId)
        .maybeSingle();

      if (currentAuthKcnUser) {
        if (!currentAuthKcnUser.email) {
          await supabase
            .from('kcn_users')
            .update({ email })
            .eq('id', authenticatedUserId);
          await supabase.auth.admin
            .updateUserById(authenticatedUserId, {
              email,
              email_confirm: true,
            })
            .catch((err) =>
              console.warn(
                '[KCN Coach Register] LINEユーザーのAuthメール更新警告:',
                err
              )
            );
          existingUser = { ...currentAuthKcnUser, email };
        } else {
          existingUser = currentAuthKcnUser;
        }
      }
    }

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
        // 既に Supabase Auth に存在するメールアドレスの場合は全ページ走査で既存ユーザーIDを取得して連携する
        console.warn('kcn coach createUser fallback:', authErr?.message);
        const matchedAuth = await findAuthUserByEmail(supabase, email);
        if (matchedAuth) {
          const matchedIdentityCheck = evaluateCoachRegistrationIdentity({
            authenticatedUserId,
            existingUserId: matchedAuth.id,
          });
          if (!matchedIdentityCheck.allowed) {
            return NextResponse.json(
              {
                error: matchedIdentityCheck.error,
                requiresLogin: matchedIdentityCheck.requiresLogin,
              },
              { status: matchedIdentityCheck.status }
            );
          }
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
        const activeMatchedApp = await appDb.findActiveApplicationByCoachId(
          authUserId
        );
        if (activeMatchedApp) {
          const appNo =
            activeMatchedApp.application_number ||
            formatLegacyCoachApplicationNumber(authUserId);
          return NextResponse.json(
            {
              error: `現在審査中または写真提出待ちの申請があります（申請番号: ${appNo}）。審査結果の通知までお待ちいただくか、運営までご連絡ください。`,
            },
            { status: 409 }
          );
        }
      }

      const { data: userById } = await supabase
        .from('kcn_users')
        .select('id, email, name, role')
        .eq('id', authUserId)
        .maybeSingle();

      if (userById) {
        existingUser = userById;
      } else {
        const { data: insertedUser, error: userErr } = await supabase
          .from('kcn_users')
          .insert({
            id: authUserId,
            role: 'coach',
            name: displayName,
            email,
          })
          .select('id, email, name, role')
          .single();

        if (userErr || !insertedUser) {
          console.error('kcn_users insert error:', userErr);
          return NextResponse.json(
            { error: 'ユーザー情報の保存に失敗しました。' },
            { status: 500 }
          );
        }
        existingUser = insertedUser;
      }
    }

    // 2. 申請ごとに一意な月次連番の申請番号（KCN-C-YYYYMM-XXXX）を発行し、kcn_coach_applications へ保存
    const parsedSelfieDate = selfieTimestamp ? new Date(selfieTimestamp) : null;
    const selfieCapturedAtIso = liveSelfieUrl
      ? parsedSelfieDate && !Number.isNaN(parsedSelfieDate.getTime())
        ? parsedSelfieDate.toISOString()
        : new Date().toISOString()
      : null;

    const appResult = await submitCoachApplication(appDb, {
      coachId: existingUser.id,
      displayName,
      title,
      bio,
      avatarUrl: avatarUrl || null,
      complianceSelfiePath: liveSelfieUrl || null,
      selfieCapturedAt: selfieCapturedAtIso,
      sportCategories,
      targetAreas,
      coachingExperienceYears,
      qualifications,
      qualificationOther,
      status: reviewStatus,
      utmSource: sanitizeUtmValue(body?.utmSource),
      utmMedium: sanitizeUtmValue(body?.utmMedium),
      utmCampaign: sanitizeUtmValue(body?.utmCampaign),
    });

    if (!appResult.ok) {
      return NextResponse.json(
        { error: appResult.error },
        { status: appResult.status }
      );
    }

    const createdApplication = appResult.application;
    const applicationNumber = appResult.applicationNumber;

    // QR連携トークンを使用済みにマークし、一時保存していた画像データを削除する
    if (consumedHandoffTokenId) {
      await supabase
        .from('kcn_coach_photo_tokens')
        .update({
          coach_id: existingUser.id,
          application_id: createdApplication.id,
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
        applicationId: createdApplication.id,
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
            `申請ID: ${createdApplication.id}`,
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
      applicationId: createdApplication.id,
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
