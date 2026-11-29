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
  const smtpUser = process.env.SMTP_USER || process.env.GMAIL_USER;
  const smtpPass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
  const smtpHost =
    process.env.SMTP_HOST ||
    (smtpUser?.endsWith('@gmail.com') ? 'smtp.gmail.com' : undefined);
  const smtpPort = parseInt(process.env.SMTP_PORT || '465', 10);

  if (!smtpHost || !smtpUser || !smtpPass) {
    console.warn(
      '[KCN Mail] SMTP環境変数未設定のためメール送信をスキップしました:',
      { to, subject }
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
      from: `"${fromName}" <${smtpUser}>`,
      to,
      replyTo,
      subject,
      text,
    });

    return true;
  } catch (error) {
    console.error('[KCN Mail] メール送信エラー:', { to, subject, error });
    return false;
  }
}
