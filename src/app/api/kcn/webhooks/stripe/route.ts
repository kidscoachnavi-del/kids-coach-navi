import { NextRequest, NextResponse } from 'next/server';
import { stripe, hasStripeSecretKey } from '@/lib/stripe';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  canCoachPublishOrConfirmBooking,
  createSupabaseConnectDbAdapter,
  handleChargeRefundedWebhook,
  syncCoachConnectStatusFromAccount,
} from '@/lib/kcn-stripe-connect';
import { KCN_CONTACT_EMAIL, sendKcnMail } from '@/lib/kcn-email';
import Stripe from 'stripe';

/**
 * ISO日時文字列を日本時間（Asia/Tokyo）の読みやすい表記へ整形する
 */
function formatLessonJstLabel(startIso?: string | null, endIso?: string | null): string {
  if (!startIso) return '日程確認中';
  const startDate = new Date(startIso);
  if (Number.isNaN(startDate.getTime())) return '日程確認中';

  const dateStr = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).format(startDate);

  const timeFormatter = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const startTime = timeFormatter.format(startDate);
  if (endIso) {
    const endDate = new Date(endIso);
    if (!Number.isNaN(endDate.getTime())) {
      return `${dateStr} ${startTime}〜${timeFormatter.format(endDate)}`;
    }
  }
  return `${dateStr} ${startTime}`;
}

/**
 * 確定不能（枠競合・コーチConnect無効化等）となった決済済み予約を自動返金し、
 * 予約を cancelled へ更新したうえで運営および保護者へ通知する
 */
async function autoRefundUnconfirmableBooking(params: {
  supabase: ReturnType<typeof createAdminClient>;
  bookingId: string | undefined;
  parentId: string | undefined;
  coachId: string | undefined;
  paymentIntentId: string | null;
  reasonCode: 'coach_connect_not_active' | 'slot_conflict' | 'booking_already_cancelled';
  reasonLabel: string;
}): Promise<{ refunded: boolean; refundId: string | null }> {
  const {
    supabase,
    bookingId,
    parentId,
    coachId,
    paymentIntentId,
    reasonCode,
    reasonLabel,
  } = params;

  let refundId: string | null = null;
  let refundError: string | null = null;

  if (paymentIntentId) {
    try {
      const refund = await stripe.refunds.create(
        {
          payment_intent: paymentIntentId,
          reason: 'requested_by_customer',
          metadata: {
            ...(bookingId ? { kcn_booking_id: bookingId } : {}),
            auto_refund_reason: reasonCode,
          },
        },
        {
          idempotencyKey: `kcn_auto_refund_${reasonCode}_${bookingId || paymentIntentId}`,
        }
      );
      refundId = refund.id;
    } catch (err) {
      refundError = err instanceof Error ? err.message : String(err);
      console.error('[KCN Webhook] 自動返金に失敗しました:', {
        bookingId,
        paymentIntentId,
        reasonCode,
        error: refundError,
      });
    }
  }

  const nowIso = new Date().toISOString();
  if (bookingId) {
    const updatePayload: Record<string, unknown> = {
      status: 'cancelled',
      ...(paymentIntentId ? { stripe_payment_intent_id: paymentIntentId } : {}),
      ...(refundId ? { stripe_refund_id: refundId, refunded_at: nowIso } : {}),
    };
    const { error: updateErr } = await supabase
      .from('kcn_bookings')
      .update(updatePayload)
      .eq('id', bookingId)
      .in('status', ['pending', 'cancelled']);

    if (updateErr) {
      // マイグレーション未適用カラムがある場合は最小フィールドでフォールバック
      await supabase
        .from('kcn_bookings')
        .update({
          status: 'cancelled',
          ...(paymentIntentId ? { stripe_payment_intent_id: paymentIntentId } : {}),
        })
        .eq('id', bookingId)
        .in('status', ['pending', 'cancelled']);
    }
  }

  // 運営・保護者へ通知（ベストエフォート）
  const appUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'https://kids-coach-navi.com'
  ).replace(/\/+$/, '');

  try {
    await sendKcnMail({
      to: KCN_CONTACT_EMAIL,
      subject: `【緊急・自動返金${refundId ? '完了' : '要手動確認'}】予約確定不能 (${reasonCode})`,
      text: [
        `Stripe決済完了後の予約確定処理が不可となったため、自動キャンセル・返金処理を実行しました。`,
        ``,
        `理由: ${reasonLabel} (${reasonCode})`,
        `予約ID: ${bookingId || '不明'}`,
        `コーチID: ${coachId || '不明'}`,
        `保護者ID: ${parentId || '不明'}`,
        `PaymentIntent: ${paymentIntentId || 'なし'}`,
        `返金結果: ${refundId ? `自動返金成功 (${refundId})` : `自動返金失敗（手動確認必須）: ${refundError || 'PaymentIntent不明'}`}`,
        ``,
        `管理画面: ${appUrl}/admin/kcn`,
      ].join('\n'),
    });

    if (parentId) {
      const { data: parentRow } = await supabase
        .from('kcn_users')
        .select('email, name')
        .eq('id', parentId)
        .maybeSingle();

      const parentEmail = parentRow?.email?.trim();
      if (parentEmail) {
        await sendKcnMail({
          to: parentEmail,
          subject: '【キッズコーチナビ】ご予約不成立およびご返金のご案内',
          text: [
            `${parentRow?.name || '保護者'} 様`,
            ``,
            `キッズコーチナビをご利用いただきありがとうございます。`,
            `大変恐れ入りますが、決済手続きと入れ違いで「${reasonLabel}」となったため、今回のご予約を確定できませんでした。`,
            ``,
            refundId
              ? `お支払いいただいた代金は Stripe 経由で自動的に全額返金手続きを完了しております（返金ID: ${refundId}）。カード会社への反映には数日かかる場合がございます。`
              : `お支払いいただいた代金につきましては、運営事務局にて早急に全額返金手続きを行います。確認次第ご連絡いたします。`,
            ``,
            `恐れ入りますが、別の日時枠またはコーチ一覧より改めてご検討いただけますと幸いです。`,
            `${appUrl}/#coaches`,
            ``,
            `ご不明点はお問い合わせフォーム（${appUrl}/contact）または ${KCN_CONTACT_EMAIL} までご連絡ください。`,
            ``,
            `--`,
            `キッズコーチナビ運営事務局（SWIM PARTNERS）`,
          ].join('\n'),
        });
      }
    }
  } catch (mailErr) {
    console.error('[KCN Webhook] 自動返金通知メール送信エラー:', mailErr);
  }

  return { refunded: Boolean(refundId), refundId };
}

/**
 * 予約確定時（pending -> confirmed 初回遷移時）に保護者・コーチ双方へ確認メールを送信する
 * メール送信の失敗はログ出力のみとし、Webhook 応答自体は阻害しない
 */
async function sendBookingConfirmedNotifications(params: {
  supabase: ReturnType<typeof createAdminClient>;
  bookingId: string;
  slotId?: string | null;
  serviceId?: string | null;
  parentId?: string | null;
  coachId?: string | null;
  totalAmount?: number | null;
  studentName?: string | null;
  studentAge?: string | null;
  notes?: string | null;
}): Promise<void> {
  const {
    supabase,
    bookingId,
    slotId,
    serviceId,
    parentId,
    coachId,
    totalAmount,
    studentName,
    studentAge,
    notes,
  } = params;

  const appUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'https://kids-coach-navi.com'
  ).replace(/\/+$/, '');

  const [slotRes, serviceRes, parentRes, coachUserRes, coachProfileRes] =
    await Promise.all([
      slotId
        ? supabase
            .from('kcn_service_slots')
            .select('start_time, end_time')
            .eq('id', slotId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      serviceId
        ? supabase
            .from('kcn_services')
            .select('title, duration_minutes')
            .eq('id', serviceId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      parentId
        ? supabase
            .from('kcn_users')
            .select('name, email')
            .eq('id', parentId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      coachId
        ? supabase
            .from('kcn_users')
            .select('name, email')
            .eq('id', coachId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      coachId
        ? supabase
            .from('kcn_coach_profiles')
            .select('display_name')
            .eq('id', coachId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

  const lessonJst = formatLessonJstLabel(
    slotRes.data?.start_time,
    slotRes.data?.end_time
  );
  const serviceTitle = serviceRes.data?.title || 'マンツーマンレッスン';
  const coachName =
    coachProfileRes.data?.display_name || coachUserRes.data?.name || '担当コーチ';
  const parentName = parentRes.data?.name || '保護者';
  const parentEmail = parentRes.data?.email?.trim() || '';
  const coachEmail = coachUserRes.data?.email?.trim() || '';
  const chatUrl = `${appUrl}/chat?room=${encodeURIComponent(bookingId)}`;
  const loginUrl = `${appUrl}/login?redirectTo=${encodeURIComponent(`/chat?room=${bookingId}`)}`;
  const dashboardUrl = `${appUrl}/coach/dashboard`;
  const amountLabel =
    typeof totalAmount === 'number' && totalAmount > 0
      ? `¥${totalAmount.toLocaleString()}（税込・交通費込）`
      : '決済完了';

  const mailJobs: Array<Promise<boolean>> = [];

  if (parentEmail) {
    mailJobs.push(
      sendKcnMail({
        to: parentEmail,
        subject: `【キッズコーチナビ】ご予約が確定しました（${lessonJst}）`,
        text: [
          `${parentName} 様`,
          ``,
          `キッズコーチナビにてレッスンの決済・ご予約が確定いたしました。`,
          ``,
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `予約ID：${bookingId}`,
          `レッスン名：${serviceTitle}`,
          `担当コーチ：${coachName} コーチ`,
          `日時（日本時間）：${lessonJst}`,
          `お子様：${studentName || '未入力'}${studentAge ? `（${studentAge}）` : ''}`,
          `お支払い金額：${amountLabel}`,
          `━━━━━━━━━━━━━━━━━━━━━━`,
          ``,
          `■ 当日の待ち合わせ・持ち物の確認（専用チャット）`,
          `担当コーチとの連絡は、以下の専用チャットより行ってください。`,
          `▼ 専用チャットURL`,
          chatUrl,
          ``,
          `※初回ご利用・未ログインの方は、以下のログイン画面で「メールリンク」タブを選び、今回ご登録いただいたメールアドレス宛にログインリンクを送信してください。`,
          loginUrl,
          ``,
          `■ キャンセル規定`,
          `レッスン前日の正午（12:00）までのキャンセル・日程変更は無料です（お問い合わせ窓口の受信時刻基準）。`,
          `変更・キャンセルのご連絡：${appUrl}/contact`,
          ``,
          `--`,
          `キッズコーチナビ運営事務局（SWIM PARTNERS）`,
          appUrl,
        ].join('\n'),
      })
    );
  }

  if (coachEmail) {
    mailJobs.push(
      sendKcnMail({
        to: coachEmail,
        subject: `【キッズコーチナビ】新規レッスン予約が入りました（${lessonJst}）`,
        text: [
          `${coachName} コーチ`,
          ``,
          `新しいレッスン予約が決済確定いたしました。内容をご確認のうえ、専用チャットより保護者様へご挨拶と待ち合わせ場所のご案内をお願いいたします。`,
          ``,
          `━━━━━━━━━━━━━━━━━━━━━━`,
          `予約ID：${bookingId}`,
          `レッスン名：${serviceTitle}`,
          `日時（日本時間）：${lessonJst}`,
          `保護者様：${parentName} 様`,
          `お子様：${studentName || '未入力'}${studentAge ? `（${studentAge}）` : ''}`,
          ...(notes ? [`事前メモ・お悩み：${notes}`] : []),
          `━━━━━━━━━━━━━━━━━━━━━━`,
          ``,
          `▼ 専用チャット画面`,
          `${chatUrl}&role=coach`,
          `▼ コーチダッシュボード`,
          dashboardUrl,
          ``,
          `--`,
          `キッズコーチナビ運営事務局（SWIM PARTNERS）`,
          appUrl,
        ].join('\n'),
      })
    );
  }

  if (mailJobs.length > 0) {
    await Promise.allSettled(mailJobs);
  }
}

/**
 * キッズコーチナビ用 Stripe Webhook 受信エンドポイント
 * - checkout.session.completed: 決済完了検証・予約確定（枠競合/コーチ無効時は自動返金）・チャットルーム作成/復帰・確認メール送信
 * - checkout.session.expired: 期限切れ仮予約（pending）を自動キャンセル
 * - account.updated: charges_enabled / payouts_enabled / details_submitted から connect_status を導出して同期
 * - charge.refunded: Stripe ダッシュボード等からの返金時に Transfer Reversal 試行、失敗・部分返金時は要手動対応フラグ記録
 */
export async function POST(req: NextRequest) {
  const webhookSecrets = [
    process.env.STRIPE_WEBHOOK_SECRET,
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET,
  ].filter((s): s is string => Boolean(s && s.trim().length > 0));

  if (
    webhookSecrets.length === 0 ||
    !hasStripeSecretKey() ||
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return NextResponse.json(
      { error: 'Stripe / Supabase 環境変数が未設定です。' },
      { status: 503 }
    );
  }

  const signature = req.headers.get('stripe-signature');
  if (!signature) {
    return NextResponse.json({ error: 'Missing signature' }, { status: 400 });
  }

  const rawBody = await req.text();
  let event: Stripe.Event | null = null;
  let lastVerifyErr: unknown = null;
  for (const secret of webhookSecrets) {
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, secret);
      break;
    } catch (err) {
      lastVerifyErr = err;
    }
  }
  if (!event) {
    console.error('kcn webhook signature verification failed:', lastVerifyErr);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  const supabase = createAdminClient();
  const db = createSupabaseConnectDbAdapter(supabase);

  try {
    if (event.type === 'checkout.session.expired') {
      const session = event.data.object as Stripe.Checkout.Session;
      const bookingId = session.metadata?.kcn_booking_id?.trim();
      let cancelled = false;

      if (bookingId) {
        const { data: cancelledRows, error: expireErr } = await supabase
          .from('kcn_bookings')
          .update({ status: 'cancelled' })
          .eq('id', bookingId)
          .eq('status', 'pending')
          .select('id');

        if (expireErr) {
          console.error('[KCN Webhook] 期限切れ仮予約のキャンセル失敗:', {
            bookingId,
            error: expireErr.message,
          });
          throw new Error(
            `Expired booking cancellation failed: ${expireErr.message}`
          );
        }

        cancelled = Array.isArray(cancelledRows) && cancelledRows.length > 0;
      }

      return NextResponse.json({
        received: true,
        expiredHandled: Boolean(bookingId),
        cancelled,
      });
    }

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const bookingId = session.metadata?.kcn_booking_id;
      const slotId = session.metadata?.kcn_slot_id;
      const parentId = session.metadata?.kcn_parent_id;
      const coachId = session.metadata?.kcn_coach_id;
      const paymentIntentId =
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : session.payment_intent?.id || null;

      // 決済未完了セッションでは予約確定させない
      if (session.payment_status !== 'paid') {
        console.warn('[KCN Webhook] payment_status が paid ではないため確定を保留:', {
          bookingId,
          paymentStatus: session.payment_status,
        });
        return NextResponse.json({
          received: true,
          confirmed: false,
          reason: 'payment_not_paid',
        });
      }

      // 決定事項1: 予約の確定は connect_status = 'active'（かつ review_status = 'approved'）を条件とする
      let canConfirm = true;
      let resolvedCoachId = coachId;
      let resolvedParentId = parentId;
      let resolvedSlotId = slotId;

      if (resolvedCoachId) {
        const coach = await db.getCoachById(resolvedCoachId);
        canConfirm = canCoachPublishOrConfirmBooking(coach);
      } else if (bookingId) {
        const existingBooking = await db.getBookingById(bookingId);
        if (existingBooking) {
          resolvedCoachId = existingBooking.coach_id;
          resolvedParentId = resolvedParentId || existingBooking.parent_id;
          resolvedSlotId = resolvedSlotId || existingBooking.slot_id;
          const coach = await db.getCoachById(existingBooking.coach_id);
          canConfirm = canCoachPublishOrConfirmBooking(coach);
        }
      }

      if (!canConfirm) {
        console.warn(
          '[KCN Webhook] Coach is not active on Stripe Connect; auto-refunding paid session:',
          { bookingId, coachId: resolvedCoachId, paymentIntentId }
        );
        const refundRes = await autoRefundUnconfirmableBooking({
          supabase,
          bookingId,
          parentId: resolvedParentId,
          coachId: resolvedCoachId,
          paymentIntentId,
          reasonCode: 'coach_connect_not_active',
          reasonLabel: '担当コーチの受取口座設定が一時停止中',
        });
        return NextResponse.json({
          received: true,
          confirmed: false,
          refunded: refundRes.refunded,
          reason: 'coach_connect_not_active',
        });
      }

      let confirmedBooking: {
        id: string;
        service_id: string;
        slot_id: string;
        parent_id: string;
        coach_id: string;
        total_amount: number;
        student_name: string | null;
        student_age: string | null;
        notes: string | null;
      } | null = null;

      if (bookingId) {
        const { data: updatedRows, error: confirmErr } = await supabase
          .from('kcn_bookings')
          .update({
            status: 'confirmed',
            stripe_payment_intent_id: paymentIntentId,
          })
          .eq('id', bookingId)
          .eq('status', 'pending')
          .select(
            'id, service_id, slot_id, parent_id, coach_id, total_amount, student_name, student_age, notes'
          );

        if (confirmErr) {
          // 23505 (slot_id 確定系一意制約違反) など枠競合発生時は自動返金＋通知
          if (confirmErr.code === '23505') {
            console.warn(
              '[KCN Webhook] 予約枠の同時決済競合（23505）を検知したため自動返金します:',
              { bookingId, slotId: resolvedSlotId, paymentIntentId }
            );
            const refundRes = await autoRefundUnconfirmableBooking({
              supabase,
              bookingId,
              parentId: resolvedParentId,
              coachId: resolvedCoachId,
              paymentIntentId,
              reasonCode: 'slot_conflict',
              reasonLabel: '同一時間枠が他のお客様によって先に予約確定済み',
            });
            return NextResponse.json({
              received: true,
              confirmed: false,
              refunded: refundRes.refunded,
              reason: 'slot_conflict',
            });
          }

          console.error('[KCN Webhook] 予約確定UPDATEエラー:', confirmErr);
          throw new Error(`Booking confirmation update failed: ${confirmErr.message}`);
        }

        if (!updatedRows || updatedRows.length === 0) {
          // 既に確定済みのWebhook再送か、期限切れキャンセル後／別予約確定済みかを判別
          const { data: currentBooking } = await supabase
            .from('kcn_bookings')
            .select('id, status, slot_id, parent_id, coach_id')
            .eq('id', bookingId)
            .maybeSingle();

          if (
            currentBooking &&
            (currentBooking.status === 'confirmed' ||
              currentBooking.status === 'completion_reported' ||
              currentBooking.status === 'completed')
          ) {
            // 冪等再送: 既に確定済みのためメール再送せず 200 を返す
            return NextResponse.json({ received: true, alreadyConfirmed: true });
          }

          // 同一枠に他の確定予約があるか、既に cancelled 済みの場合は自動返金
          const reasonCode =
            currentBooking?.status === 'cancelled'
              ? 'booking_already_cancelled'
              : 'slot_conflict';
          const reasonLabel =
            reasonCode === 'booking_already_cancelled'
              ? '決済手続きの有効期限切れにより仮予約がキャンセル済み'
              : '同一時間枠が他のお客様によって先に予約確定済み';

          console.warn('[KCN Webhook] 予約確定対象が更新0件のため自動返金します:', {
            bookingId,
            currentStatus: currentBooking?.status || 'not_found',
            paymentIntentId,
          });
          const refundRes = await autoRefundUnconfirmableBooking({
            supabase,
            bookingId,
            parentId: currentBooking?.parent_id || resolvedParentId,
            coachId: currentBooking?.coach_id || resolvedCoachId,
            paymentIntentId,
            reasonCode,
            reasonLabel,
          });
          return NextResponse.json({
            received: true,
            confirmed: false,
            refunded: refundRes.refunded,
            reason: reasonCode,
          });
        }

        confirmedBooking = updatedRows[0];
        resolvedSlotId = confirmedBooking.slot_id || resolvedSlotId;
        resolvedParentId = confirmedBooking.parent_id || resolvedParentId;
        resolvedCoachId = confirmedBooking.coach_id || resolvedCoachId;
      }

      if (resolvedSlotId) {
        const { error: slotErr } = await supabase
          .from('kcn_service_slots')
          .update({ is_booked: true })
          .eq('id', resolvedSlotId);
        if (slotErr) {
          console.error('[KCN Webhook] スロット予約済み更新エラー:', slotErr);
        }
      }

      if (resolvedParentId && resolvedCoachId) {
        await supabase.from('kcn_chat_rooms').upsert(
          { parent_id: resolvedParentId, coach_id: resolvedCoachId },
          { onConflict: 'parent_id,coach_id', ignoreDuplicates: true }
        );

        // 再予約時: 過去削除済みのチャットルームで一時停止中（安全通報）でなければ自動復帰させる
        const { data: existingRoom, error: roomFetchErr } = await supabase
          .from('kcn_chat_rooms')
          .select('id, deleted_at, is_suspended')
          .eq('parent_id', resolvedParentId)
          .eq('coach_id', resolvedCoachId)
          .maybeSingle();

        if (
          !roomFetchErr &&
          existingRoom &&
          existingRoom.deleted_at &&
          !existingRoom.is_suspended
        ) {
          const { error: restoreErr } = await supabase
            .from('kcn_chat_rooms')
            .update({
              deleted_at: null,
              deleted_by_role: null,
            })
            .eq('id', existingRoom.id);

          if (restoreErr) {
            console.warn('[KCN Webhook] チャットルーム復帰警告:', restoreErr.message);
          }
        }
      }

      // 初回 pending -> confirmed 確定時に保護者・コーチへ予約確認メールを送信（失敗時はログのみ）
      if (confirmedBooking) {
        try {
          await sendBookingConfirmedNotifications({
            supabase,
            bookingId: confirmedBooking.id,
            slotId: confirmedBooking.slot_id,
            serviceId: confirmedBooking.service_id,
            parentId: confirmedBooking.parent_id,
            coachId: confirmedBooking.coach_id,
            totalAmount: confirmedBooking.total_amount,
            studentName: confirmedBooking.student_name,
            studentAge: confirmedBooking.student_age,
            notes: confirmedBooking.notes,
          });
        } catch (notifyErr) {
          console.error('[KCN Webhook] 予約確定通知メール処理エラー:', notifyErr);
        }
      }
    } else if (event.type === 'account.updated') {
      const account = event.data.object as Stripe.Account;
      await syncCoachConnectStatusFromAccount({
        account,
        db,
      });
    } else if (event.type === 'charge.refunded') {
      const charge = event.data.object as Stripe.Charge;
      const paymentIntentId =
        typeof charge.payment_intent === 'string'
          ? charge.payment_intent
          : charge.payment_intent?.id || null;
      const refundId = charge.refunds?.data?.[0]?.id || null;
      await handleChargeRefundedWebhook({
        paymentIntentId,
        bookingIdHint: charge.metadata?.kcn_booking_id || null,
        refundId,
        isFullRefund: Boolean(charge.refunded),
        db,
        stripeClient: stripe,
      });
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error('kcn webhook processing error:', err);
    return NextResponse.json(
      { error: 'Webhook processing failed' },
      { status: 500 }
    );
  }
}
