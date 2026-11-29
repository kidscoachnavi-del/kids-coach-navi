/**
 * コーチ指導経験年数・保有資格の選択肢マスタおよび正規化・表示ユーティリティ
 */

export const COACHING_EXPERIENCE_OPTIONS = [
  '1年未満',
  '1〜3年',
  '3〜5年',
  '5〜10年',
  '10年以上',
] as const;

export type CoachingExperienceYears = (typeof COACHING_EXPERIENCE_OPTIONS)[number];

export const COACH_QUALIFICATION_OPTIONS = [
  '公認水泳コーチ',
  '水泳指導員',
  '教員免許',
  '保育士・幼稚園教諭',
  'その他',
] as const;

export type CoachQualificationOption = (typeof COACH_QUALIFICATION_OPTIONS)[number];

export const QUALIFICATION_OTHER_OPTION: CoachQualificationOption = 'その他';

const VALID_EXPERIENCE_SET = new Set<string>(COACHING_EXPERIENCE_OPTIONS);
const VALID_QUALIFICATION_SET = new Set<string>(COACH_QUALIFICATION_OPTIONS);

export function isValidCoachingExperienceYears(
  value: unknown
): value is CoachingExperienceYears {
  return typeof value === 'string' && VALID_EXPERIENCE_SET.has(value);
}

/**
 * 入力された保有資格配列と「その他」自由記述をサニタイズしてDB保存用の形式へ正規化する
 */
export function normalizeCoachQualificationsInput(
  rawQualifications: unknown,
  rawQualificationOther: unknown
): {
  qualifications: CoachQualificationOption[] | null;
  qualificationOther: string | null;
} {
  const uniqueSelected: CoachQualificationOption[] = [];
  if (Array.isArray(rawQualifications)) {
    for (const item of rawQualifications) {
      if (
        typeof item === 'string' &&
        VALID_QUALIFICATION_SET.has(item) &&
        !uniqueSelected.includes(item as CoachQualificationOption)
      ) {
        uniqueSelected.push(item as CoachQualificationOption);
      }
    }
  }

  const trimmedOther =
    typeof rawQualificationOther === 'string'
      ? rawQualificationOther.trim().slice(0, 200)
      : '';

  const hasOther = uniqueSelected.includes(QUALIFICATION_OTHER_OPTION);
  const qualificationOther = hasOther && trimmedOther ? trimmedOther : null;

  return {
    qualifications: uniqueSelected.length > 0 ? uniqueSelected : null,
    qualificationOther,
  };
}

/**
 * DB保持値から表示用の保有資格ラベル一覧を生成する。
 * 既存コーチ（NULL）や未選択時は空配列を返す。
 */
export function formatCoachQualifications(
  qualifications?: string[] | null,
  qualificationOther?: string | null
): string[] {
  const trimmedOther =
    typeof qualificationOther === 'string' ? qualificationOther.trim() : '';

  if (!Array.isArray(qualifications) || qualifications.length === 0) {
    return trimmedOther ? [`その他（${trimmedOther}）`] : [];
  }

  const result: string[] = [];
  let handledOther = false;

  for (const item of qualifications) {
    const trimmed = typeof item === 'string' ? item.trim() : '';
    if (!trimmed) continue;

    if (trimmed === QUALIFICATION_OTHER_OPTION) {
      handledOther = true;
      result.push(trimmedOther ? `その他（${trimmedOther}）` : QUALIFICATION_OTHER_OPTION);
    } else {
      result.push(trimmed);
    }
  }

  if (!handledOther && trimmedOther) {
    result.push(`その他（${trimmedOther}）`);
  }

  return result;
}
