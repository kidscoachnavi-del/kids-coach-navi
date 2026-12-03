import { NextRequest, NextResponse } from 'next/server';
import { KCN_CONTACT_EMAIL, sendKcnMail } from '@/lib/kcn-email';
import {
  checkInMemoryRateLimit,
  extractClientIp,
} from '@/lib/kcn-auth-guards';

const MAX_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 254;
const MAX_CATEGORY_LENGTH = 80;
const MAX_MESSAGE_LENGTH = 4000;
const CONTACT_RATE_LIMIT = 5;
const CONTACT_RATE_WINDOW_MS = 10 * 60 * 1000;

/**
 * お問い合わせフォーム送信受付 API (/api/kcn/contact)
 * - 未ログインでも利用可能（IPレート制限・文字数上限あり）
 * - SMTP / Google Chat / GAS スプレッドシートを個別に実行し、一部失敗でも他チャネルへフォールバックする
 * - すべての通知チャネルが未設定または失敗した場合は HTTP 503 を返しサイレント消失を防止する
 */
export async function POST(req: NextRequest) {
  const clientIp = extractClientIp(req.headers);
  const rateLimit = checkInMemoryRateLimit({
    key: `contact:${clientIp}`,
    limit: CONTACT_RATE_LIMIT,
    windowMs: CONTACT_RATE_WINDOW_MS,
  });
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error:
          '短時間に多数の送信が行われました。しばらく時間をおいて再度お試しください。',
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rateLimit.retryAfterSec) },
      }
    );
  }

  try {
    const body = await req.json();
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const email = typeof body?.email === 'string' ? body.email.trim() : '';
    const category = typeof body?.category === 'string' ? body.category.trim() : '';
    const message = typeof body?.message === 'string' ? body.message.trim() : '';

    if (!name || !email || !category || !message) {
      return NextResponse.json(
        { error: '必須項目がすべて入力されていません。' },
        { status: 400 }
      );
    }

    if (
      name.length > MAX_NAME_LENGTH ||
      email.length > MAX_EMAIL_LENGTH ||
      category.length > MAX_CATEGORY_LENGTH ||
      message.length > MAX_MESSAGE_LENGTH
    ) {
      return NextResponse.json(
        { error: '入力文字数が上限を超えています。内容を短くして再度お試しください。' },
        { status: 400 }
      );
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return NextResponse.json(
        { error: 'メールアドレスの形式が正しくありません。' },
        { status: 400 }
      );
    }

    const safeCategory = category.replace(/[\r\n]+/g, ' ');
    const inquiryId = `KCN-${Date.now().toString(36).toUpperCase()}`;
    const receivedAt = new Date().toISOString();

    // 1. SMTP メール送信（個別エラー捕捉・sendKcnMail に一元化）
    let emailSent = false;
    try {
      emailSent = await sendKcnMail({
        to: KCN_CONTACT_EMAIL,
        fromName: 'キッズコーチナビ お問い合わせ',
        replyTo: email,
        subject: `【キッズコーチナビ】お問い合わせ（${safeCategory}）[${inquiryId}]`,
        text: [
          `キッズコーチナビのお問い合わせフォームより新規連絡がありました。`,
          ``,
          `受付番号: ${inquiryId}`,
          `受信日時: ${receivedAt}`,
          `種別: ${safeCategory}`,
          `お名前: ${name}`,
          `メールアドレス: ${email}`,
          ``,
          `--- お問い合わせ内容 ---`,
          message,
        ].join('\n'),
      });
    } catch (mailErr) {
      console.error('[KCN Contact Inquiry] メール送信例外:', mailErr);
    }

    // 2. Google Chat Webhook 通知（個別エラー捕捉）
    let gchatSent = false;
    const gchatWebhookUrl = process.env.GOOGLE_CHAT_WEBHOOK_URL;
    if (gchatWebhookUrl) {
      try {
        const gchatRes = await fetch(gchatWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: [
              `📩 *【キッズコーチナビ】新規お問い合わせ (${inquiryId})*`,
              `• 種別: ${safeCategory}`,
              `• お名前: ${name}`,
              `• Email: ${email}`,
              `• 内容:\n${message}`,
            ].join('\n'),
          }),
        });
        gchatSent = gchatRes.ok;
        if (!gchatRes.ok) {
          console.error('[KCN Contact Inquiry] Google Chat通知HTTPエラー:', gchatRes.status);
        }
      } catch (err) {
        console.error('[KCN Contact Inquiry] Google Chat通知エラー:', err);
      }
    }

    // 3. Google スプレッドシート（GAS Webhook）追記（個別エラー捕捉）
    let sheetRecorded = false;
    const gasWebhookUrl = process.env.CONTACT_GAS_WEBHOOK_URL;
    if (gasWebhookUrl) {
      const receivedAtJst = new Intl.DateTimeFormat('ja-JP', {
        timeZone: 'Asia/Tokyo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).format(new Date(receivedAt));

      try {
        const gasRes = await fetch(gasWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            inquiryId,
            receivedAt: receivedAtJst,
            category: safeCategory,
            name,
            email,
            message,
          }),
        });
        sheetRecorded = gasRes.ok;
      } catch (err) {
        console.error('[KCN Contact Inquiry] スプレッドシート記録エラー:', err);
      }
    }

    // すべての通知・記録チャネルが失敗／未設定の場合は 503 を返しサイレント消失を防止
    if (!emailSent && !gchatSent && !sheetRecorded) {
      console.error(
        '[KCN Contact Inquiry] 全通知チャネルへの送信に失敗しました:',
        { inquiryId, category: safeCategory, receivedAt }
      );
      return NextResponse.json(
        {
          error:
            '現在お問い合わせ受付システムが一時的に利用できません。お手数ですが時間をおいて再度お試しください。',
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      ok: true,
      inquiryId,
      receivedAt,
      emailSent,
      sheetRecorded,
    });
  } catch (error) {
    console.error('[KCN Contact Inquiry] Error:', error);
    return NextResponse.json(
      { error: 'リクエストの送信に失敗しました。時間をおいて再度お試しください。' },
      { status: 500 }
    );
  }
}
