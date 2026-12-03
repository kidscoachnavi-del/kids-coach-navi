import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { sendKcnMail, KCN_CONTACT_EMAIL } from '@/lib/kcn-email';
import { resolveCoachApplicationNumber } from '@/lib/kcn-application-number';
import { assertKcnAdmin } from '@/lib/kcn-admin-auth';
import { isUuid, resolveAppOrigin } from '@/lib/kcn-auth-guards';
import { resolveEffectiveConnectStatus } from '@/lib/kcn-stripe-connect';
import {
  isMissingPhotoTokenTableError,
  issueCoachPhotoToken,
} from '@/lib/kcn-photo-token';
import {
  createSupabaseCoachApplicationDbAdapter,
  reviewCoachApplication,
} from '@/lib/kcn-coach-applications';

function stripInlineImageForList(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Base64 Data URL 等の巨大文字列は一覧レスポンスから除外（4.5MB上限対策）
  if (trimmed.startsWith('data:') || trimmed.length > 500) {
    return null;
  }
  return trimmed;
}

/**
 * キッズコーチナビ 管理者用データ取得 API (GET /api/admin/kcn)
 * - ?photoTarget=application|coach&id=<uuid> 指定時は該当レコードの顔写真・セルフィーのみオンデマンド返却
 */
export async function GET(req: NextRequest) {
  const auth = await assertKcnAdmin();
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.status === 401 ? 'Unauthorized' : 'Forbidden' },
      { status: auth.status }
    );
  }

  try {
    const admin = createAdminClient();

    // 拡大比較モーダル向けのオンデマンド写真取得
    const photoTarget = req.nextUrl.searchParams.get('photoTarget');
    const targetId = req.nextUrl.searchParams.get('id')?.trim() || '';
    if (photoTarget) {
      if (
        (photoTarget !== 'application' && photoTarget !== 'coach') ||
        !isUuid(targetId)
      ) {
        return NextResponse.json(
          { error: 'photoTarget（application / coach）と有効な id を指定してください。' },
          { status: 400 }
        );
      }

      const tableName =
        photoTarget === 'application'
          ? 'kcn_coach_applications'
          : 'kcn_coach_profiles';
      const { data: photoRow, error: photoErr } = await admin
        .from(tableName)
        .select('id, avatar_url, compliance_selfie_path')
        .eq('id', targetId)
        .maybeSingle();

      if (photoErr || !photoRow) {
        return NextResponse.json(
          { error: '対象の写真データが見つかりません。' },
          { status: 404 }
        );
      }

      return NextResponse.json(
        {
          ok: true,
          id: photoRow.id,
          avatar_url: photoRow.avatar_url || null,
          compliance_selfie_path: photoRow.compliance_selfie_path || null,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const [
      { data: users },
      { data: coaches },
      { data: applications, error: applicationsErr },
      { data: services },
      { data: bookings },
      { data: slots },
      { data: demands },
      safetyReportsRes,
      chatRoomsRes,
    ] = await Promise.all([
      admin.from('kcn_users').select('*').order('created_at', { ascending: false }),
      admin
        .from('kcn_coach_profiles')
        .select('*')
        .order('created_at', { ascending: false }),
      admin
        .from('kcn_coach_applications')
        .select('*')
        .order('created_at', { ascending: false }),
      admin.from('kcn_services').select('id, title, price, sport_category'),
      admin
        .from('kcn_bookings')
        .select('*')
        .order('created_at', { ascending: false }),
      admin.from('kcn_service_slots').select('id, start_time, end_time'),
      admin
        .from('kcn_demand_requests')
        .select('*')
        .order('created_at', { ascending: false }),
      admin
        .from('kcn_safety_reports')
        .select('*')
        .order('created_at', { ascending: false }),
      admin
        .from('kcn_chat_rooms')
        .select('id, parent_id, coach_id, is_suspended, suspended_reason, suspended_at'),
    ]);

    if (applicationsErr) {
      console.warn('[KCN Admin GET] kcn_coach_applications 取得警告:', applicationsErr.message);
    }
    if (safetyReportsRes.error) {
      console.warn('[KCN Admin GET] kcn_safety_reports 取得警告:', safetyReportsRes.error.message);
    }
    if (chatRoomsRes.error) {
      console.warn('[KCN Admin GET] kcn_chat_rooms 取得警告:', chatRoomsRes.error.message);
    }

    const userMap = new Map((users || []).map((u) => [u.id, u]));
    const coachMap = new Map((coaches || []).map((c) => [c.id, c]));
    const serviceMap = new Map((services || []).map((s) => [s.id, s]));
    const slotMap = new Map((slots || []).map((s) => [s.id, s]));

    const latestBookingIdByPair = new Map<string, string>();
    for (const b of bookings || []) {
      const key = `${b.parent_id}__${b.coach_id}`;
      if (!latestBookingIdByPair.has(key)) {
        latestBookingIdByPair.set(key, b.id);
      }
    }

    const enrichedBookings = (bookings || []).map((b) => {
      const parent = userMap.get(b.parent_id);
      const coach = coachMap.get(b.coach_id);
      const service = serviceMap.get(b.service_id);
      const slot = b.slot_id ? slotMap.get(b.slot_id) : undefined;
      const coachStripeAccountId =
        typeof coach?.stripe_account_id === 'string' && coach.stripe_account_id.trim()
          ? coach.stripe_account_id.trim()
          : null;
      const coachConnectStatus = resolveEffectiveConnectStatus(coach);
      const hasTransfer = Boolean(
        typeof b.stripe_transfer_id === 'string' && b.stripe_transfer_id.trim()
      );
      const isCompletedLike =
        b.status === 'completed' || b.status === 'completion_reported';
      const isTransferFailed = Boolean(
        b.transfer_error && !hasTransfer && b.status !== 'cancelled'
      );
      const isManualPayoutTarget = Boolean(
        isCompletedLike &&
          !hasTransfer &&
          !isTransferFailed &&
          (b.payout_method === 'manual_bank' || !coachStripeAccountId)
      );

      return {
        ...b,
        stripe_transfer_id: hasTransfer ? b.stripe_transfer_id.trim() : null,
        slot_start_time: slot?.start_time || null,
        slot_end_time: slot?.end_time || null,
        parent_name: parent?.name || b.student_name || '不明',
        parent_email: parent?.email || '',
        parent_phone: parent?.phone || '',
        membership_number: parent?.membership_number || '',
        coach_name: coach?.display_name || '担当コーチ',
        coach_stripe_account_id: coachStripeAccountId,
        coach_connect_status: coachConnectStatus,
        service_title: service?.title || 'マンツーマンレッスン',
        is_transfer_failed: isTransferFailed,
        is_manual_payout_target: isManualPayoutTarget,
        reversal_manual_required: Boolean(b.reversal_manual_required),
      };
    });

    const parents = (users || [])
      .filter((u) => u.role === 'parent')
      .map((p) => {
        const myBookings = (bookings || []).filter((b) => b.parent_id === p.id);
        const paidTotal = myBookings
          .filter((b) => ['confirmed', 'completion_reported', 'completed'].includes(b.status))
          .reduce((sum, b) => sum + (b.total_amount || 0), 0);
        return {
          ...p,
          booking_count: myBookings.length,
          paid_total: paidTotal,
        };
      });

    const enrichedCoaches = (coaches || []).map((c) => {
      const connectStatus = resolveEffectiveConnectStatus(c);
      const stripeAccountId =
        typeof c.stripe_account_id === 'string' && c.stripe_account_id.trim()
          ? c.stripe_account_id.trim()
          : null;
      const coachBookings = enrichedBookings.filter((b) => b.coach_id === c.id);
      const failedTransferCount = coachBookings.filter(
        (b) => b.is_transfer_failed
      ).length;
      const reversalManualRequiredCount = coachBookings.filter(
        (b) => b.reversal_manual_required
      ).length;
      const manualPayoutBookingCount = coachBookings.filter(
        (b) => b.is_manual_payout_target
      ).length;
      const hasAvatar =
        typeof c.avatar_url === 'string' && c.avatar_url.trim().length > 0;
      const hasComplianceSelfie =
        typeof c.compliance_selfie_path === 'string' &&
        c.compliance_selfie_path.trim().length > 0;

      return {
        ...c,
        avatar_url: stripInlineImageForList(c.avatar_url),
        compliance_selfie_path: null,
        has_avatar: hasAvatar,
        has_compliance_selfie: hasComplianceSelfie,
        stripe_account_id: stripeAccountId,
        connect_status: connectStatus,
        is_manual_payout_coach: !stripeAccountId,
        failed_transfer_count: failedTransferCount,
        reversal_manual_required_count: reversalManualRequiredCount,
        manual_payout_booking_count: manualPayoutBookingCount,
        application_number: resolveCoachApplicationNumber(c),
      };
    });

    const enrichedApplications = (applications || []).map((app) => {
      const publishedCoach = coachMap.get(app.coach_id);
      const coachUser = userMap.get(app.coach_id);
      const stripeAccountId =
        typeof publishedCoach?.stripe_account_id === 'string' &&
        publishedCoach.stripe_account_id.trim()
          ? publishedCoach.stripe_account_id.trim()
          : null;
      const hasAvatar =
        typeof app.avatar_url === 'string' && app.avatar_url.trim().length > 0;
      const hasComplianceSelfie =
        typeof app.compliance_selfie_path === 'string' &&
        app.compliance_selfie_path.trim().length > 0;

      return {
        ...app,
        avatar_url: stripInlineImageForList(app.avatar_url),
        compliance_selfie_path: null,
        has_avatar: hasAvatar,
        has_compliance_selfie: hasComplianceSelfie,
        coach_email: coachUser?.email || '',
        has_published_profile: publishedCoach?.review_status === 'approved',
        published_connect_status: publishedCoach
          ? resolveEffectiveConnectStatus(publishedCoach)
          : 'not_started',
        stripe_account_id: stripeAccountId,
        application_number: resolveCoachApplicationNumber({
          id: app.coach_id,
          application_number: app.application_number,
        }),
      };
    });

    const activeBookings = (bookings || []).filter((b) =>
      ['confirmed', 'completion_reported', 'completed'].includes(b.status)
    );
    const totalSales = activeBookings.reduce((sum, b) => sum + (b.total_amount || 0), 0);
    const totalPlatformFee = activeBookings.reduce(
      (sum, b) => sum + (b.platform_fee || 0),
      0
    );
    const pendingReviewCount = enrichedApplications.filter(
      (a) => a.status === 'pending_review'
    ).length;
    const awaitingPhotosCount = enrichedApplications.filter(
      (a) => a.status === 'awaiting_photos'
    ).length;
    const failedTransferCount = enrichedBookings.filter(
      (b) => b.is_transfer_failed
    ).length;
    const reversalManualRequiredCount = enrichedBookings.filter(
      (b) => b.reversal_manual_required
    ).length;
    const manualPayoutCount = enrichedBookings.filter(
      (b) => b.is_manual_payout_target
    ).length;

    const chatRoomsList = (!chatRoomsRes.error && chatRoomsRes.data) || [];
    const chatRoomMap = new Map(
      chatRoomsList.map((r) => [r.id, r])
    );

    const safetyReportsList =
      (!safetyReportsRes.error && safetyReportsRes.data) || [];
    const enrichedSafetyReports = safetyReportsList.map((rep) => {
      const reporterUser = userMap.get(rep.reporter_id);
      const reporterCoach = coachMap.get(rep.reporter_id);
      const reportedUser = userMap.get(rep.reported_user_id);
      const reportedCoach = coachMap.get(rep.reported_user_id);
      const roomInfo = chatRoomMap.get(rep.room_id);
      const pairKey = roomInfo
        ? `${roomInfo.parent_id}__${roomInfo.coach_id}`
        : '';
      const relatedBookingId =
        rep.booking_id || (pairKey ? latestBookingIdByPair.get(pairKey) || null : null);

      return {
        ...rep,
        related_booking_id: relatedBookingId,
        reporter_name:
          rep.reporter_role === 'coach'
            ? reporterCoach?.display_name || reporterUser?.name || 'コーチ'
            : reporterUser?.name || '保護者',
        reported_user_name:
          rep.reporter_role === 'coach'
            ? reportedUser?.name || '保護者'
            : reportedCoach?.display_name || reportedUser?.name || 'コーチ',
        room_is_suspended: Boolean(roomInfo?.is_suspended),
        room_suspended_reason: roomInfo?.suspended_reason || null,
        room_suspended_at: roomInfo?.suspended_at || null,
      };
    });

    const openSafetyReportCount = enrichedSafetyReports.filter(
      (r) => r.status === 'open' || r.status === 'investigating'
    ).length;
    const suspendedRoomCount = chatRoomsList.filter((r) =>
      Boolean(r.is_suspended)
    ).length;

    return NextResponse.json({
      summary: {
        totalSales,
        totalPlatformFee,
        totalBookings: (bookings || []).length,
        activeBookingsCount: activeBookings.length,
        parentCount: parents.length,
        coachCount: enrichedCoaches.length,
        applicationCount: enrichedApplications.length,
        pendingReviewCount,
        awaitingPhotosCount,
        demandCount: (demands || []).length,
        failedTransferCount,
        reversalManualRequiredCount,
        manualPayoutCount,
        openSafetyReportCount,
        suspendedRoomCount,
      },
      parents,
      coaches: enrichedCoaches,
      applications: enrichedApplications,
      bookings: enrichedBookings,
      demands: demands || [],
      safetyReports: enrichedSafetyReports,
    });
  } catch (err) {
    console.error('admin kcn GET error:', err);
    return NextResponse.json(
      { error: '管理データの取得に失敗しました。' },
      { status: 500 }
    );
  }
}

/**
 * コーチ目視審査ステータス更新 API (PATCH /api/admin/kcn)
 * - 申請レコード（kcn_coach_applications）を審査し、承認時のみ公開プロフィール（kcn_coach_profiles）を作成/更新する
 * - 却下時は kcn_coach_applications のみを更新し、既存の公開プロフィールには一切影響させない
 */
export async function PATCH(req: NextRequest) {
  const auth = await assertKcnAdmin();
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.status === 401 ? 'Unauthorized' : 'Forbidden' },
      { status: auth.status }
    );
  }

  try {
    const body = await req.json();
    const action = body?.action;

    // 安全通報のステータス更新＆チャットルーム一時停止解除
    if (action === 'resolve_safety_report') {
      const reportId =
        typeof body?.reportId === 'string' ? body.reportId.trim() : '';
      const status = body?.status;
      const adminNote =
        typeof body?.adminNote === 'string' ? body.adminNote.trim() : '';
      const unsuspendRoom = body?.unsuspendRoom === true;

      if (
        !reportId ||
        (status !== 'investigating' &&
          status !== 'resolved' &&
          status !== 'dismissed')
      ) {
        return NextResponse.json(
          {
            error:
              'reportId と status（investigating / resolved / dismissed）を指定してください。',
          },
          { status: 400 }
        );
      }

      const admin = createAdminClient();
      const { data: targetReport, error: lookupErr } = await admin
        .from('kcn_safety_reports')
        .select('id, room_id, status')
        .eq('id', reportId)
        .maybeSingle();

      if (lookupErr) {
        console.error('admin resolve_safety_report lookup error:', lookupErr);
        return NextResponse.json(
          { error: '通報データの取得に失敗しました。' },
          { status: 500 }
        );
      }
      if (!targetReport) {
        return NextResponse.json(
          { error: '対象の通報が見つかりません。' },
          { status: 404 }
        );
      }

      const nowIso = new Date().toISOString();
      const isFinalStatus = status === 'resolved' || status === 'dismissed';
      const { error: updateErr } = await admin
        .from('kcn_safety_reports')
        .update({
          status,
          admin_note: adminNote || null,
          resolved_by: isFinalStatus ? auth.userId : null,
          resolved_at: isFinalStatus ? nowIso : null,
        })
        .eq('id', targetReport.id);

      if (updateErr) {
        console.error('admin resolve_safety_report update error:', updateErr);
        return NextResponse.json(
          { error: '通報ステータスの更新に失敗しました。' },
          { status: 500 }
        );
      }

      let roomUnsuspended = false;
      let remainingOpenReports = 0;

      if (unsuspendRoom) {
        const { data: remainingReports } = await admin
          .from('kcn_safety_reports')
          .select('id')
          .eq('room_id', targetReport.room_id)
          .in('status', ['open', 'investigating']);

        remainingOpenReports = (remainingReports || []).length;

        if (remainingOpenReports === 0) {
          const { error: unsuspendErr } = await admin
            .from('kcn_chat_rooms')
            .update({
              is_suspended: false,
              suspended_at: null,
              suspended_reason: null,
              suspended_report_id: null,
            })
            .eq('id', targetReport.room_id);

          if (!unsuspendErr) {
            roomUnsuspended = true;
          } else {
            console.warn(
              'admin unsuspend room warning:',
              unsuspendErr.message
            );
          }
        }
      }

      return NextResponse.json({
        ok: true,
        reportId: targetReport.id,
        status,
        roomUnsuspended,
        remainingOpenReports,
      });
    }

    // 写真提出待ち（awaiting_photos）申請へのワンタイム写真提出リンク再発行＋メール再送
    if (action === 'reissue_photo_token') {
      const applicationId =
        typeof body?.applicationId === 'string' ? body.applicationId.trim() : '';
      if (!isUuid(applicationId)) {
        return NextResponse.json(
          { error: '有効な applicationId を指定してください。' },
          { status: 400 }
        );
      }

      const admin = createAdminClient();
      const appDb = createSupabaseCoachApplicationDbAdapter(admin);
      const targetApp = await appDb.getApplicationById(applicationId);

      if (!targetApp) {
        return NextResponse.json(
          { error: '対象のコーチ申請が見つかりません。' },
          { status: 404 }
        );
      }
      if (targetApp.status !== 'awaiting_photos') {
        return NextResponse.json(
          { error: '写真提出待ち（awaiting_photos）の申請のみ再発行できます。' },
          { status: 400 }
        );
      }

      const applicationNumber = resolveCoachApplicationNumber({
        id: targetApp.coach_id,
        application_number: targetApp.application_number,
      });

      const issued = await issueCoachPhotoToken(admin, {
        purpose: 'application_followup',
        coachId: targetApp.coach_id,
        applicationId: targetApp.id,
        applicationNumber,
      });

      if (!issued.data) {
        return NextResponse.json(
          {
            error: isMissingPhotoTokenTableError(issued.error)
              ? '写真提出トークンテーブルが未適用です。'
              : '写真提出リンクの再発行に失敗しました。',
          },
          { status: 500 }
        );
      }

      const appUrl = resolveAppOrigin(
        process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin,
        {
          NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
          NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
        }
      );
      const photoUploadUrl = `${appUrl}/coach/onboarding/photo/${issued.data.token}`;

      const { data: coachUser } = await admin
        .from('kcn_users')
        .select('email, name')
        .eq('id', targetApp.coach_id)
        .maybeSingle();

      let recipientEmail = coachUser?.email?.trim() || '';
      if (!recipientEmail) {
        const { data: authData } = await admin.auth.admin
          .getUserById(targetApp.coach_id)
          .catch(() => ({ data: null }));
        recipientEmail = authData?.user?.email?.trim() || '';
      }

      let emailSent = false;
      if (recipientEmail) {
        emailSent = await sendKcnMail({
          to: recipientEmail,
          replyTo: KCN_CONTACT_EMAIL,
          subject: `【キッズコーチナビ】本人確認写真提出リンクの再発行（申請番号: ${applicationNumber}）`,
          text: [
            `${targetApp.display_name || coachUser?.name || 'コーチ'} 様`,
            ``,
            `キッズコーチナビ運営事務局より、本人確認用写真提出リンクを再発行いたしました。`,
            `スマートフォンまたはカメラ付き端末より、以下の専用リンクから「プロフィール用顔写真」と「リアルタイム顔撮影」をご提出ください。`,
            ``,
            `━━━━━━━━━━━━━━━━━━━━━━`,
            `申請番号：${applicationNumber}`,
            `▼ 写真提出専用リンク（1回限り・7日間有効）`,
            photoUploadUrl,
            `━━━━━━━━━━━━━━━━━━━━━━`,
            ``,
            `ご不明点がございましたら、${KCN_CONTACT_EMAIL} までご連絡ください。`,
            ``,
            `--`,
            `キッズコーチナビ（運営：SWIM PARTNERS）`,
            appUrl,
          ].join('\n'),
        });
      }

      return NextResponse.json({
        ok: true,
        applicationId: targetApp.id,
        photoUploadUrl,
        expiresAt: issued.data.expiresAt,
        emailSent,
      });
    }

    // 公開済みコーチの公開／一時停止切替
    if (action === 'toggle_coach_publish') {
      const targetCoachId =
        typeof body?.coachId === 'string' ? body.coachId.trim() : '';
      const publish = body?.publish;

      if (!isUuid(targetCoachId) || typeof publish !== 'boolean') {
        return NextResponse.json(
          { error: '有効な coachId と publish（true / false）を指定してください。' },
          { status: 400 }
        );
      }

      const admin = createAdminClient();
      const { data: existingCoach } = await admin
        .from('kcn_coach_profiles')
        .select('id, review_status')
        .eq('id', targetCoachId)
        .maybeSingle();

      if (!existingCoach) {
        return NextResponse.json(
          { error: '対象のコーチプロフィールが見つかりません。' },
          { status: 404 }
        );
      }

      const nextReviewStatus = publish ? 'approved' : 'pending_review';
      const nowIso = new Date().toISOString();

      const [{ error: profileErr }, { error: servicesErr }] = await Promise.all([
        admin
          .from('kcn_coach_profiles')
          .update({
            review_status: nextReviewStatus,
            reviewed_by: auth.userId,
            reviewed_at: nowIso,
          })
          .eq('id', targetCoachId),
        admin
          .from('kcn_services')
          .update({ is_published: publish })
          .eq('coach_id', targetCoachId),
      ]);

      if (profileErr) {
        console.error('admin toggle_coach_publish profileErr:', profileErr);
        return NextResponse.json(
          { error: 'コーチ公開状態の更新に失敗しました。' },
          { status: 500 }
        );
      }
      if (servicesErr) {
        console.warn('admin toggle_coach_publish servicesErr:', servicesErr.message);
      }

      return NextResponse.json({
        ok: true,
        coachId: targetCoachId,
        published: publish,
        review_status: nextReviewStatus,
      });
    }

    const applicationId =
      typeof body?.applicationId === 'string' ? body.applicationId.trim() : '';
    const coachId = typeof body?.coachId === 'string' ? body.coachId.trim() : '';
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';

    if ((!applicationId && !coachId) || (action !== 'approve' && action !== 'reject')) {
      return NextResponse.json(
        { error: 'applicationId（または coachId）と action（approve / reject）を指定してください。' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const appDb = createSupabaseCoachApplicationDbAdapter(admin);

    const reviewResult = await reviewCoachApplication(appDb, {
      applicationId: applicationId || null,
      coachId: coachId || null,
      action,
      reviewerUserId: auth.userId,
      reason,
    });

    if (!reviewResult.ok) {
      return NextResponse.json(
        { error: reviewResult.error },
        { status: reviewResult.status }
      );
    }

    const reviewedApp = reviewResult.application;
    const targetCoachId = reviewedApp.coach_id;

    // 承認・却下メール送信（送信に失敗しても審査ステータス更新自体は成功として扱う）
    let emailSent = false;
    try {
      const { data: coachUser } = await admin
        .from('kcn_users')
        .select('email, name')
        .eq('id', targetCoachId)
        .maybeSingle();

      let recipientEmail = coachUser?.email?.trim() || '';
      if (!recipientEmail) {
        const { data: authData } = await admin.auth.admin
          .getUserById(targetCoachId)
          .catch(() => ({ data: null }));
        recipientEmail = authData?.user?.email?.trim() || '';
      }

      const applicationNumber = resolveCoachApplicationNumber({
        id: targetCoachId,
        application_number: reviewedApp.application_number,
      });
      const displayName = reviewedApp.display_name || coachUser?.name || 'コーチ';

      if (!recipientEmail) {
        console.warn(
          '[KCN Admin Review] 申請者のメールアドレスが取得できないため通知メールをスキップしました:',
          { applicationId: reviewedApp.id, coachId: targetCoachId, action, applicationNumber }
        );
      } else if (action === 'approve') {
        emailSent = await sendKcnMail({
          to: recipientEmail,
          replyTo: KCN_CONTACT_EMAIL,
          subject: `【キッズコーチナビ】審査が承認されました（申請番号: ${applicationNumber}）`,
          text: [
            `${displayName} 様`,
            ``,
            `キッズコーチナビ 本人確認済みコーチの登録審査が承認されました。`,
            `ご申請いただき誠にありがとうございます。`,
            ``,
            `━━━━━━━━━━━━━━━━━━━━━━`,
            `申請番号：${applicationNumber}`,
            `審査結果：承認`,
            `━━━━━━━━━━━━━━━━━━━━━━`,
            ``,
            `■ 次にやること`,
            `以下のログインページからコーチダッシュボードへログインのうえ、設定をお願いいたします。`,
            `※初回ログイン時（パスワード未設定の場合）は、ログイン画面の「メールリンク」タブからご登録メールアドレス宛にログインリンクを送信してください。`,
            `1. 振込先口座（Stripe Connect）の連携`,
            `2. レッスン枠の公開`,
            ``,
            `▼ ログイン画面（コーチダッシュボードへ移動）`,
            `https://kids-coach-navi.com/login?redirectTo=%2Fcoach%2Fdashboard`,
            `▼ コーチダッシュボード直リンク`,
            `https://kids-coach-navi.com/coach/dashboard`,
            ``,
            `ご不明点がございましたら、info.swimpartners@gmail.com までご連絡ください。`,
            ``,
            `--`,
            `キッズコーチナビ（運営：SWIM PARTNERS）`,
            `https://kids-coach-navi.com`,
          ].join('\n'),
        });
      } else {
        emailSent = await sendKcnMail({
          to: recipientEmail,
          replyTo: KCN_CONTACT_EMAIL,
          subject: `【キッズコーチナビ】審査結果のお知らせ（申請番号: ${applicationNumber}）`,
          text: [
            `${displayName} 様`,
            ``,
            `キッズコーチナビ 本人確認済みコーチの登録審査にご申請いただき、誠にありがとうございます。`,
            `厳正に審査を行いました結果、誠に恐縮ながら今回は承認を見送らせていただくこととなりました。`,
            ``,
            `━━━━━━━━━━━━━━━━━━━━━━`,
            `申請番号：${applicationNumber}`,
            ...(reason ? [`理由：${reason}`] : []),
            `━━━━━━━━━━━━━━━━━━━━━━`,
            ``,
            `ご不明点や再申請に関するご相談がございましたら、info.swimpartners@gmail.com までご連絡ください。`,
            ``,
            `--`,
            `キッズコーチナビ（運営：SWIM PARTNERS）`,
            `https://kids-coach-navi.com`,
          ].join('\n'),
        });
      }
    } catch (mailErr) {
      console.error('[KCN Admin Review] 審査結果メール送信処理エラー:', {
        applicationId: reviewedApp.id,
        coachId: targetCoachId,
        action,
        error: mailErr,
      });
    }

    return NextResponse.json({
      ok: true,
      applicationId: reviewedApp.id,
      coachId: targetCoachId,
      review_status: reviewedApp.status,
      emailSent,
    });
  } catch (err) {
    console.error('admin kcn PATCH error:', err);
    return NextResponse.json(
      { error: '処理中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
