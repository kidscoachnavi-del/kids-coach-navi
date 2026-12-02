import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { sendKcnMail, KCN_CONTACT_EMAIL } from '@/lib/kcn-email';
import { resolveCoachApplicationNumber } from '@/lib/kcn-application-number';
import { assertKcnAdmin } from '@/lib/kcn-admin-auth';
import { resolveEffectiveConnectStatus } from '@/lib/kcn-stripe-connect';

/**
 * キッズコーチナビ 管理者用データ取得 API (GET /api/admin/kcn)
 */
export async function GET() {
  const auth = await assertKcnAdmin();
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.status === 401 ? 'Unauthorized' : 'Forbidden' },
      { status: auth.status }
    );
  }

  try {
    const admin = createAdminClient();
    const [
      { data: users },
      { data: coaches },
      { data: services },
      { data: bookings },
      { data: demands },
    ] = await Promise.all([
      admin.from('kcn_users').select('*').order('created_at', { ascending: false }),
      admin
        .from('kcn_coach_profiles')
        .select('*')
        .order('created_at', { ascending: false }),
      admin.from('kcn_services').select('id, title, price, sport_category'),
      admin
        .from('kcn_bookings')
        .select('*')
        .order('created_at', { ascending: false }),
      admin
        .from('kcn_demand_requests')
        .select('*')
        .order('created_at', { ascending: false }),
    ]);

    const userMap = new Map((users || []).map((u) => [u.id, u]));
    const coachMap = new Map((coaches || []).map((c) => [c.id, c]));
    const serviceMap = new Map((services || []).map((s) => [s.id, s]));

    const enrichedBookings = (bookings || []).map((b) => {
      const parent = userMap.get(b.parent_id);
      const coach = coachMap.get(b.coach_id);
      const service = serviceMap.get(b.service_id);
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

      return {
        ...c,
        stripe_account_id: stripeAccountId,
        connect_status: connectStatus,
        is_manual_payout_coach: !stripeAccountId,
        failed_transfer_count: failedTransferCount,
        reversal_manual_required_count: reversalManualRequiredCount,
        manual_payout_booking_count: manualPayoutBookingCount,
        application_number: resolveCoachApplicationNumber(c),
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
    const pendingReviewCount = enrichedCoaches.filter(
      (c) => c.review_status === 'pending_review'
    ).length;
    const awaitingPhotosCount = enrichedCoaches.filter(
      (c) => c.review_status === 'awaiting_photos'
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

    return NextResponse.json({
      summary: {
        totalSales,
        totalPlatformFee,
        totalBookings: (bookings || []).length,
        activeBookingsCount: activeBookings.length,
        parentCount: parents.length,
        coachCount: enrichedCoaches.length,
        pendingReviewCount,
        awaitingPhotosCount,
        demandCount: (demands || []).length,
        failedTransferCount,
        reversalManualRequiredCount,
        manualPayoutCount,
      },
      parents,
      coaches: enrichedCoaches,
      bookings: enrichedBookings,
      demands: demands || [],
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
    const coachId = typeof body?.coachId === 'string' ? body.coachId : '';
    const action = body?.action;
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';

    if (!coachId || (action !== 'approve' && action !== 'reject')) {
      return NextResponse.json(
        { error: 'coachId と action（approve / reject）を指定してください。' },
        { status: 400 }
      );
    }

    const nextStatus = action === 'approve' ? 'approved' : 'rejected';
    const admin = createAdminClient();

    // 承認時は顔写真＋リアルタイム撮影の2点が揃っていることをサーバー側でも強制チェック
    if (action === 'approve') {
      const { data: currentCoach, error: currentErr } = await admin
        .from('kcn_coach_profiles')
        .select('id, review_status, avatar_url, compliance_selfie_path')
        .eq('id', coachId)
        .maybeSingle();

      if (currentErr) {
        console.error('admin kcn PATCH precheck error:', currentErr);
        return NextResponse.json(
          { error: 'コーチ情報の確認に失敗しました。' },
          { status: 500 }
        );
      }

      if (!currentCoach) {
        return NextResponse.json(
          { error: '対象のコーチが見つかりません。' },
          { status: 404 }
        );
      }

      const hasAvatar =
        typeof currentCoach.avatar_url === 'string' &&
        currentCoach.avatar_url.trim().length > 0;
      const hasSelfie =
        typeof currentCoach.compliance_selfie_path === 'string' &&
        currentCoach.compliance_selfie_path.trim().length > 0;

      if (
        currentCoach.review_status === 'awaiting_photos' ||
        !hasAvatar ||
        !hasSelfie
      ) {
        return NextResponse.json(
          {
            error:
              '顔写真およびリアルタイム顔撮影が揃っていないため承認できません（写真提出待ち）。',
          },
          { status: 400 }
        );
      }
    }

    const { data: updatedCoach, error } = await admin
      .from('kcn_coach_profiles')
      .update({
        review_status: nextStatus,
        reviewed_by: auth.userId,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', coachId)
      .select('*')
      .maybeSingle();

    if (error) {
      console.error('admin kcn PATCH error:', error);
      return NextResponse.json(
        { error: '審査ステータスの更新に失敗しました。' },
        { status: 500 }
      );
    }

    // 承認・却下メール送信（送信に失敗しても審査ステータス更新自体は成功として扱う）
    let emailSent = false;
    try {
      const { data: coachUser } = await admin
        .from('kcn_users')
        .select('email, name')
        .eq('id', coachId)
        .maybeSingle();

      let recipientEmail = coachUser?.email?.trim() || '';
      if (!recipientEmail) {
        const { data: authData } = await admin.auth.admin
          .getUserById(coachId)
          .catch(() => ({ data: null }));
        recipientEmail = authData?.user?.email?.trim() || '';
      }

      const storedAppNumber =
        updatedCoach &&
        typeof (updatedCoach as Record<string, unknown>).application_number === 'string'
          ? ((updatedCoach as Record<string, unknown>).application_number as string).trim()
          : '';
      const applicationNumber =
        storedAppNumber || `KCN-C-${coachId.slice(0, 8).toUpperCase()}`;
      const displayName = updatedCoach?.display_name || coachUser?.name || 'コーチ';

      if (!recipientEmail) {
        console.warn(
          '[KCN Admin Review] 申請者のメールアドレスが取得できないため通知メールをスキップしました:',
          { coachId, action, applicationNumber }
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
            `コーチダッシュボードへログインのうえ、以下の設定をお願いいたします。`,
            `1. 振込先口座（Stripe Connect）の連携`,
            `2. レッスン枠の公開`,
            ``,
            `▼ コーチダッシュボード`,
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
        coachId,
        action,
        error: mailErr,
      });
    }

    return NextResponse.json({
      ok: true,
      coachId,
      review_status: nextStatus,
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
