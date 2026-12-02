import { NextResponse } from 'next/server';
import { ONE_CLICK_CHECKOUT_DISABLED_MESSAGE } from '@/lib/kcn-auth-guards';

/**
 * 2回目以降のワンクリック決済API
 * セキュリティ強化のため、本人認証と保存済み決済手段の再設計が完了するまで一時停止（403）
 */
export async function POST() {
  return NextResponse.json(
    { error: ONE_CLICK_CHECKOUT_DISABLED_MESSAGE },
    { status: 403 }
  );
}
