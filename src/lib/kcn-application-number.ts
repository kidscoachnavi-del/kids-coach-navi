/**
 * コーチ登録申請番号のフォーマット・解決ユーティリティ
 * - 新形式: KCN-C-YYYYMM-XXXX（例: KCN-C-202611-0001）
 * - 旧形式（既存発行済みレコード向けフォールバック）: KCN-C-XXXXXXXX
 */

export function formatLegacyCoachApplicationNumber(coachId: string): string {
  return `KCN-C-${coachId.slice(0, 8).toUpperCase()}`;
}

export function resolveCoachApplicationNumber(coach: {
  id: string;
  application_number?: string | null;
}): string {
  const stored =
    typeof coach.application_number === 'string'
      ? coach.application_number.trim()
      : '';
  return stored || formatLegacyCoachApplicationNumber(coach.id);
}

export function getCurrentYearMonthJst(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${year}${month}`;
}

export function formatSequentialCoachApplicationNumber(
  yearMonth: string,
  seq: number
): string {
  return `KCN-C-${yearMonth}-${String(seq).padStart(4, '0')}`;
}

export function extractMonthlySeq(
  applicationNumber: string | null | undefined,
  yearMonth: string
): number {
  if (!applicationNumber) return 0;
  const match = new RegExp(`^KCN-C-${yearMonth}-(\\d+)$`).exec(
    applicationNumber.trim()
  );
  if (!match) return 0;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}
