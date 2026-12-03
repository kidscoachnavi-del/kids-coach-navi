import { NextRequest, NextResponse } from 'next/server';
import { stripe, hasStripeSecretKey } from '@/lib/stripe';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isKcnAdminUser } from '@/lib/kcn-admin-auth';
import {
  createOrResumeCoachConnectOnboarding,
  createSupabaseConnectDbAdapter,
} from '@/lib/kcn-stripe-connect';

/**
 * コーチ用 Stripe Connect アカウント連携・Account Link 再発行 API
 * - 管理者承認済み（review_status = 'approved'）のコーチのみ開始・再開可能
 * - アカウント作成は Stripe 推奨の controller プロパティ（Express相当・手数料/損失プラットフォーム負担）を使用
 * - 出金スケジュールは月次（monthly_anchor = 10）に設定
 * - Account Link は開くたびに毎回新規発行する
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
    const body = (await req.json().catch(() => ({}))) as {
      coachId?: string;
      email?: string;
    };

    const supabaseAuth = await createClient();
    const {
      data: { user },
      error: authErr,
    } = await supabaseAuth.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json(
        { error: 'ログインが必要です。' },
        { status: 401 }
      );
    }

    const admin = createAdminClient();
    const [{ data: kcnUser }, { data: profile }] = await Promise.all([
      admin
        .from('kcn_users')
        .select('id, role, email')
        .eq('id', user.id)
        .maybeSingle(),
      admin.from('profiles').select('role').eq('id', user.id).maybeSingle(),
    ]);

    const isAdmin = isKcnAdminUser({
      email: user.email,
      kcnRole: kcnUser?.role,
      profileRole: profile?.role,
    });

    const requestedCoachId =
      typeof body.coachId === 'string' && body.coachId.trim()
        ? body.coachId.trim()
        : '';

    const targetCoachId = isAdmin && requestedCoachId ? requestedCoachId : user.id;

    if (!isAdmin && requestedCoachId && requestedCoachId !== user.id) {
      return NextResponse.json(
        { error: 'ご自身のコーチアカウントのみ連携できます。' },
        { status: 403 }
      );
    }

    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL ||
      req.nextUrl.origin ||
      'https://kids-coach-navi.com';

    const db = createSupabaseConnectDbAdapter(admin);
    const result = await createOrResumeCoachConnectOnboarding({
      coachId: targetCoachId,
      emailHint:
        typeof body.email === 'string' && body.email.trim()
          ? body.email.trim()
          : targetCoachId === user.id
            ? user.email || kcnUser?.email || undefined
            : undefined,
      appUrl,
      db,
      stripeClient: stripe,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.httpStatus }
      );
    }

    return NextResponse.json({
      coachId: result.coachId,
      accountId: result.accountId,
      connectStatus: result.connectStatus,
      onboardingUrl: result.onboardingUrl,
    });
  } catch (err) {
    console.error('kcn coach connect error:', err);
    return NextResponse.json(
      { error: 'Stripe Connect 連携URLの生成に失敗しました。' },
      { status: 500 }
    );
  }
}
