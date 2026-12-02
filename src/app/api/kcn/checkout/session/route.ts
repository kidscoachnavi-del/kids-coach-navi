import { NextRequest, NextResponse } from 'next/server';
import { stripe, hasStripeSecretKey } from '@/lib/stripe';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import {
  evaluateCheckoutCustomerIdentity,
  isUuid,
  resolveAppOrigin,
} from '@/lib/kcn-auth-guards';
import {
  canCoachPublishOrConfirmBooking,
  createSupabaseConnectDbAdapter,
} from '@/lib/kcn-stripe-connect';

/**
 * 初回決済・通常決済用の Stripe Checkout Session 作成API
 * クレジットカード情報の入力・保管はすべて Stripe 側へ委任し、当サイトでは一切保持しない
 */
export async function POST(req: NextRequest) {
  if (
    !hasStripeSecretKey() ||
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return NextResponse.json(
      { error: '本番環境変数（Stripe / Supabase）が未設定です。' },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();
    const {
      slotId,
      parentName,
      parentEmail,
      parentPhone,
      membershipNumber,
      studentName,
      studentAge,
      notes,
      saveForFuture = true,
    } = body as {
      slotId: string;
      parentName?: string;
      parentEmail?: string;
      parentPhone?: string;
      membershipNumber?: string;
      studentName: string;
      studentAge: string;
      notes?: string;
      saveForFuture?: boolean;
    };

    const trimmedStudentName = typeof studentName === 'string' ? studentName.trim() : '';
    const trimmedParentEmail = typeof parentEmail === 'string' ? parentEmail.trim() : '';
    const trimmedParentName = typeof parentName === 'string' ? parentName.trim() : '';

    if (!slotId || !trimmedStudentName) {
      return NextResponse.json(
        { error: '必須パラメータ（予約枠・お子様のお名前）が不足しています。' },
        { status: 400 }
      );
    }

    if (!isUuid(slotId)) {
      return NextResponse.json(
        { error: '予約枠IDの形式が不正です。' },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const appUrl = resolveAppOrigin(req.nextUrl.origin, {
      NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
      NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    });

    // UUID で対象予約枠を厳格に解決（非UUIDフォールバック・サービス/コーチ差し替えは禁止）
    const { data: resolvedSlot } = await supabase
      .from('kcn_service_slots')
      .select('id, service_id, coach_id, is_booked')
      .eq('id', slotId.trim())
      .maybeSingle();

    if (!resolvedSlot) {
      return NextResponse.json(
        { error: '予約可能なレッスン枠が見つかりません。' },
        { status: 404 }
      );
    }
    if (resolvedSlot.is_booked) {
      return NextResponse.json(
        { error: 'この時間枠はすでに予約されています。' },
        { status: 409 }
      );
    }

    const resolvedServiceId = resolvedSlot.service_id;
    const resolvedCoachId = resolvedSlot.coach_id;

    // 決定事項1: 予約の確定は担当コーチの review_status='approved' かつ connect_status='active' を条件とする
    const connectDb = createSupabaseConnectDbAdapter(supabase);
    const coachRecord = await connectDb.getCoachById(resolvedCoachId);
    if (!canCoachPublishOrConfirmBooking(coachRecord)) {
      return NextResponse.json(
        {
          error:
            '担当コーチの本人確認・受取口座連携（Stripe Connect）が完了していないため、現在この枠は予約できません。',
        },
        { status: 403 }
      );
    }

    // ログインセッションを確認（未認証リクエストによる既存顧客・他者IDの引き当てを遮断）
    let authUser: { id: string; email?: string | null; user_metadata?: Record<string, unknown> } | null = null;
    try {
      const authClient = await createClient();
      const {
        data: { user },
      } = await authClient.auth.getUser();
      if (user?.id) {
        authUser = user;
      }
    } catch {
      // 未ログインとして扱う
    }

    let parentUser: { id: string; email: string; name: string; stripe_customer_id: string | null } | null = null;

    if (authUser?.id) {
      const { data: existingAuthUser } = await supabase
        .from('kcn_users')
        .select('id, email, name, stripe_customer_id')
        .eq('id', authUser.id)
        .maybeSingle();

      if (existingAuthUser) {
        parentUser = existingAuthUser;
      } else {
        const resolvedEmail = trimmedParentEmail || authUser.email || '';
        const metaName =
          typeof authUser.user_metadata?.name === 'string'
            ? authUser.user_metadata.name
            : '';
        const { data: inserted, error: insertErr } = await supabase
          .from('kcn_users')
          .insert({
            id: authUser.id,
            role: 'parent',
            name: trimmedParentName || metaName || '保護者様',
            email: resolvedEmail,
            phone: parentPhone?.trim() || null,
            membership_number: membershipNumber?.trim() || null,
          })
          .select('id, email, name, stripe_customer_id')
          .single();

        if (insertErr || !inserted) {
          return NextResponse.json(
            { error: 'ユーザー情報の保存に失敗しました。' },
            { status: 500 }
          );
        }
        parentUser = inserted;
      }
    } else {
      if (!trimmedParentEmail || !trimmedParentEmail.includes('@')) {
        return NextResponse.json(
          { error: '正しいメールアドレスをご入力ください。' },
          { status: 400 }
        );
      }

      const { data: emailMatch } = await supabase
        .from('kcn_users')
        .select('id')
        .ilike('email', trimmedParentEmail)
        .maybeSingle();

      const identityCheck = evaluateCheckoutCustomerIdentity({
        authenticatedUserId: null,
        existingEmailUserId: emailMatch?.id ?? null,
      });

      if (identityCheck.mode === 'reject') {
        return NextResponse.json(
          { error: identityCheck.error, requiresLogin: identityCheck.requiresLogin },
          { status: identityCheck.status }
        );
      }

      const { data: authCreated, error: authErr } = await supabase.auth.admin.createUser({
        email: trimmedParentEmail,
        email_confirm: true,
        user_metadata: { name: trimmedParentName || '保護者様', role: 'parent' },
      });

      if (authErr || !authCreated?.user) {
        return NextResponse.json(
          {
            error:
              'このメールアドレスは既に登録されているか、アカウントを作成できませんでした。ログインしてから予約を進めてください。',
            requiresLogin: true,
          },
          { status: 409 }
        );
      }

      const { data: inserted, error: insertErr } = await supabase
        .from('kcn_users')
        .insert({
          id: authCreated.user.id,
          role: 'parent',
          name: trimmedParentName || '保護者様',
          email: trimmedParentEmail,
          phone: parentPhone?.trim() || null,
          membership_number: membershipNumber?.trim() || null,
        })
        .select('id, email, name, stripe_customer_id')
        .single();

      if (insertErr || !inserted) {
        return NextResponse.json(
          { error: '保護者アカウントの作成に失敗しました。' },
          { status: 500 }
        );
      }
      parentUser = inserted;
    }

    const { data: service } = await supabase
      .from('kcn_services')
      .select('id, title, price, duration_minutes')
      .eq('id', resolvedServiceId)
      .single();

    if (!service || !parentUser) {
      return NextResponse.json(
        { error: '対象のレッスンまたは保護者情報が見つかりません。メールアドレスをご入力ください。' },
        { status: 404 }
      );
    }

    const slot = resolvedSlot;
    const finalCoachId = resolvedCoachId;

    // Stripe Customer 取得または新規作成
    let stripeCustomerId = parentUser.stripe_customer_id;
    if (!stripeCustomerId) {
      const customer = await stripe.customers.create({
        email: parentUser.email,
        name: parentUser.name,
        metadata: { kcn_user_id: parentUser.id },
      });
      stripeCustomerId = customer.id;
      await supabase
        .from('kcn_users')
        .update({ stripe_customer_id: stripeCustomerId })
        .eq('id', parentUser.id);
    }

    const totalAmount = service.price;
    const platformFee = Math.round(totalAmount * 0.25);
    const coachPayout = totalAmount - platformFee;

    // 仮予約（pending）を作成
    const { data: booking, error: bookingError } = await supabase
      .from('kcn_bookings')
      .insert({
        service_id: service.id,
        slot_id: slot.id,
        parent_id: parentUser.id,
        coach_id: finalCoachId,
        status: 'pending',
        total_amount: totalAmount,
        platform_fee: platformFee,
        coach_payout: coachPayout,
        student_name: trimmedStudentName,
        student_age: studentAge || '',
        notes: notes || '',
      })
      .select('id')
      .single();

    if (bookingError || !booking) {
      return NextResponse.json(
        { error: '予約レコードの作成に失敗しました。' },
        { status: 500 }
      );
    }

    const shouldSaveForFuture = Boolean(authUser?.id) && Boolean(saveForFuture);

    // Stripe Checkout Session 作成
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer: stripeCustomerId,
      line_items: [
        {
          price_data: {
            currency: 'jpy',
            product_data: {
              name: service.title,
              description: `${service.duration_minutes}分 マンツーマン指導（税込・交通費込）`,
            },
            unit_amount: totalAmount,
          },
          quantity: 1,
        },
      ],
      payment_intent_data: {
        ...(shouldSaveForFuture ? { setup_future_usage: 'off_session' } : {}),
        transfer_group: booking.id,
        metadata: {
          kcn_booking_id: booking.id,
          kcn_slot_id: slot.id,
          kcn_parent_id: parentUser.id,
          kcn_coach_id: finalCoachId,
        },
      },
      metadata: {
        kcn_booking_id: booking.id,
        kcn_slot_id: slot.id,
        kcn_parent_id: parentUser.id,
        kcn_coach_id: finalCoachId,
      },
      success_url: `${appUrl}/chat?room=${booking.id}&paid=1`,
      cancel_url: `${appUrl}/checkout/${slot.id}`,
    });

    return NextResponse.json({
      checkoutUrl: session.url,
      sessionId: session.id,
      bookingId: booking.id,
    });
  } catch (err) {
    console.error('kcn checkout session error:', err);
    return NextResponse.json(
      { error: '決済セッションの作成中にエラーが発生しました。' },
      { status: 500 }
    );
  }
}
