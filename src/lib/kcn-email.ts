import nodemailer from 'nodemailer';

export const KCN_CONTACT_EMAIL =
  process.env.CONTACT_TO_EMAIL || 'info.swimpartners@gmail.com';

export interface SendKcnMailOptions {
  to: string;
  subject: string;
  text: string;
  fromName?: string;
  replyTo?: string;
}

/**
 * メールヘッダインジェクション防止のため CR/LF を除去する
 */
function sanitizeMailHeader(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

/**
 * LINEログインのメール未取得ユーザー用内部識別アドレス（.invalid）や空文字を除外し、
 * 実配送可能なメールアドレスかどうかを判定する
 */
export function isDeliverableNotificationEmail(
  email?: string | null
): email is string {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (!trimmed || !trimmed.includes('@')) return false;
  if (trimmed.toLowerCase().endsWith('.invalid')) return false;
  return true;
}

/**
 * キッズコーチナビ向けメール送信ユーティリティ
 * SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS（および GMAIL_USER / GMAIL_APP_PASSWORD）を使用。
 * 送信に失敗した場合も例外を投げず false を返し、ログに記録する。
 */
export async function sendKcnMail({
  to,
  subject,
  text,
  fromName = 'キッズコーチナビ運営事務局（SWIM PARTNERS）',
  replyTo = KCN_CONTACT_EMAIL,
}: SendKcnMailOptions): Promise<boolean> {
  const safeFromName = sanitizeMailHeader(fromName).replace(/"/g, '');
  const safeSubject = sanitizeMailHeader(subject);
  const safeTo = sanitizeMailHeader(to);
  const safeReplyTo = sanitizeMailHeader(replyTo);

  if (!isDeliverableNotificationEmail(safeTo)) {
    console.warn(
      '[KCN Mail] 送信先メールアドレスが未設定または内部識別用アドレスのため送信をスキップしました:',
      { to: safeTo, subject: safeSubject }
    );
    return false;
  }

  const smtpUser = process.env.SMTP_USER || process.env.GMAIL_USER;
  const smtpPass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
  const smtpHost =
    process.env.SMTP_HOST ||
    (smtpUser?.endsWith('@gmail.com') ? 'smtp.gmail.com' : undefined);
  const smtpPort = parseInt(process.env.SMTP_PORT || '465', 10);

  if (!smtpHost || !smtpUser || !smtpPass) {
    console.warn(
      '[KCN Mail] SMTP環境変数未設定のためメール送信をスキップしました:',
      { to: safeTo, subject: safeSubject }
    );
    return false;
  }

  try {
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: { user: smtpUser, pass: smtpPass },
    });

    await transporter.sendMail({
      from: `"${safeFromName}" <${smtpUser}>`,
      to: safeTo,
      replyTo: safeReplyTo,
      subject: safeSubject,
      text,
    });

    return true;
  } catch (error) {
    console.error('[KCN Mail] メール送信エラー:', {
      to: safeTo,
      subject: safeSubject,
      error,
    });
    return false;
  }
}
