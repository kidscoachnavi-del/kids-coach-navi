/**
 * キッズコーチナビ LINE Messaging API Push 通知ユーティリティ
 * - LINE_MESSAGING_CHANNEL_ACCESS_TOKEN 未設定時または送信先 line_user_id 未指定時はエラーにせず安全にスキップする。
 * - 送信失敗時も例外を外へ投げずベストエフォートで false を返す。
 */

export const LINE_MESSAGING_PUSH_URL =
  'https://api.line.me/v2/bot/message/push';

const LINE_PUSH_TIMEOUT_MS = 8000;

export interface SendLinePushMessageOptions {
  to?: string | null;
  text: string;
  channelAccessToken?: string | null;
  fetchImpl?: typeof globalThis.fetch;
}

export interface SendLinePushResult {
  sent: boolean;
  skipped: boolean;
  status?: number;
}

export function isLineMessagingConfigured(
  channelAccessToken = process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN
): boolean {
  return Boolean(channelAccessToken && channelAccessToken.trim().length > 0);
}

/**
 * LINE Messaging API で単一ユーザー（line_user_id）へテキストメッセージを push 送信する
 */
export async function sendLinePushMessage({
  to,
  text,
  channelAccessToken = process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN,
  fetchImpl = globalThis.fetch,
}: SendLinePushMessageOptions): Promise<SendLinePushResult> {
  const targetUserId = typeof to === 'string' ? to.trim() : '';
  const token =
    typeof channelAccessToken === 'string' ? channelAccessToken.trim() : '';
  const bodyText = typeof text === 'string' ? text.trim() : '';

  if (!token || !targetUserId || !bodyText) {
    return { sent: false, skipped: true };
  }

  try {
    const response = await fetchImpl(LINE_MESSAGING_PUSH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        to: targetUserId,
        messages: [
          {
            type: 'text',
            text: bodyText.slice(0, 4500),
          },
        ],
      }),
      signal: AbortSignal.timeout(LINE_PUSH_TIMEOUT_MS),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      console.error('[KCN LINE Push] Messaging API エラー応答:', {
        status: response.status,
        error: errorText.slice(0, 300),
      });
      return { sent: false, skipped: false, status: response.status };
    }

    return { sent: true, skipped: false, status: response.status };
  } catch (error) {
    console.error('[KCN LINE Push] メッセージ送信失敗（ベストエフォート継続）:', {
      error: error instanceof Error ? error.message : String(error),
    });
    return { sent: false, skipped: false };
  }
}
