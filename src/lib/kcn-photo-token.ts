import crypto from 'node:crypto';
import type { createAdminClient } from '@/lib/supabase/admin';

/**
 * コーチ本人確認写真提出用ワンタイムトークンの生成・検証ユーティリティ
 * - 256bit 暗号論的乱数（64文字 hex）を使用
 * - DBには SHA-256 ハッシュのみ保持し、平文は発行時レスポンス / 受付確認メールのみに出力
 * - PC ポーリング用の session_secret を分離し、スマホ側QR URLだけでは提出画像を取得不可にする
 */

export type PhotoTokenPurpose = 'qr_handoff' | 'application_followup';

/** フォーム入力中のPC→スマホQR連携トークン有効期限（30分） */
export const QR_HANDOFF_TTL_MS = 30 * 60 * 1000;

/** 分割提出後のメールリンク・QR写真提出トークン有効期限（7日間） */
export const APPLICATION_FOLLOWUP_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** 1画像あたりの最大データサイズ上限（Data URL 文字列長、約2.5MB相当） */
export const MAX_PHOTO_DATA_URL_LENGTH = 2_600_000;

const TOKEN_HEX_REGEX = /^[a-f0-9]{64}$/;

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashOpaqueToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function isValidOpaqueTokenFormat(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_HEX_REGEX.test(value);
}

export function safeCompareHexHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

export function validatePhotoDataUrl(
  value: unknown,
  label: string
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== 'string' || !value.trim()) {
    return { ok: false, error: `${label}が選択されていません。` };
  }
  const trimmed = value.trim();
  if (trimmed.length > MAX_PHOTO_DATA_URL_LENGTH) {
    return {
      ok: false,
      error: `${label}のデータサイズが大きすぎます。別の写真でお試しください。`,
    };
  }
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return {
      ok: false,
      error: `${label}の画像形式が正しくありません（JPEG / PNG / WebP 対応）。`,
    };
  }
  return { ok: true, value: trimmed };
}

export interface IssuedPhotoToken {
  id: string;
  token: string;
  sessionSecret: string;
  expiresAt: string;
}

export function isMissingPhotoTokenTableError(err: {
  code?: string | null;
  message?: string | null;
} | null): boolean {
  if (!err) return false;
  const code = err.code || '';
  const message = err.message || '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    message.includes('kcn_coach_photo_tokens')
  );
}

/**
 * 新規ワンタイム写真提出トークンを発行して kcn_coach_photo_tokens に保存する
 */
export async function issueCoachPhotoToken(
  supabase: ReturnType<typeof createAdminClient>,
  params: {
    purpose: PhotoTokenPurpose;
    coachId?: string | null;
    applicationId?: string | null;
    applicationNumber?: string | null;
  }
): Promise<{ data: IssuedPhotoToken | null; error: { code?: string; message?: string } | null }> {
  const token = generateOpaqueToken();
  const sessionSecret = generateOpaqueToken();
  const tokenHash = hashOpaqueToken(token);
  const sessionSecretHash = hashOpaqueToken(sessionSecret);
  const ttlMs =
    params.purpose === 'application_followup'
      ? APPLICATION_FOLLOWUP_TTL_MS
      : QR_HANDOFF_TTL_MS;
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();

  // 分割提出の再申請時は、同一申請（または同一コーチ）の未使用フォローアップトークンを無効化しておく
  if (params.purpose === 'application_followup') {
    if (params.applicationId) {
      await supabase
        .from('kcn_coach_photo_tokens')
        .update({ consumed_at: new Date().toISOString() })
        .eq('application_id', params.applicationId)
        .eq('purpose', 'application_followup')
        .is('consumed_at', null);
    } else if (params.coachId) {
      await supabase
        .from('kcn_coach_photo_tokens')
        .update({ consumed_at: new Date().toISOString() })
        .eq('coach_id', params.coachId)
        .eq('purpose', 'application_followup')
        .is('consumed_at', null);
    }
  }

  const { data, error } = await supabase
    .from('kcn_coach_photo_tokens')
    .insert({
      token_hash: tokenHash,
      session_secret_hash: sessionSecretHash,
      purpose: params.purpose,
      coach_id: params.coachId ?? null,
      application_id: params.applicationId ?? null,
      application_number: params.applicationNumber ?? null,
      expires_at: expiresAt,
    })
    .select('id, expires_at')
    .single();

  if (error || !data) {
    return { data: null, error: error ?? { message: 'token insert failed' } };
  }

  return {
    data: {
      id: data.id,
      token,
      sessionSecret,
      expiresAt: data.expires_at,
    },
    error: null,
  };
}
