/**
 * コーチ募集・登録導線における UTM パラメータ抽出・保持・引き継ぎヘルパー
 */

export interface KcnUtmParams {
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
}

const UTM_STORAGE_KEY = 'kcn_coach_utm_v1';

/**
 * UTM パラメータ値をトリム・制御文字除去・最大100文字で正規化する
 */
export function sanitizeUtmValue(raw?: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\r\n\t\0]/g, '').trim().slice(0, 100);
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * クエリ文字列または URLSearchParams から utm_source / utm_medium / utm_campaign を抽出する
 */
export function extractUtmFromSearchParams(
  search: string | URLSearchParams
): KcnUtmParams {
  const params =
    typeof search === 'string'
      ? new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
      : search;

  return {
    utm_source: sanitizeUtmValue(params.get('utm_source')),
    utm_medium: sanitizeUtmValue(params.get('utm_medium')),
    utm_campaign: sanitizeUtmValue(params.get('utm_campaign')),
  };
}

/**
 * 遷移先 URL に既存のパラメータを壊さず UTM パラメータを付与する
 */
export function appendUtmToUrl(
  baseUrl: string,
  utm: Partial<KcnUtmParams>
): string {
  const keys: (keyof KcnUtmParams)[] = [
    'utm_source',
    'utm_medium',
    'utm_campaign',
  ];
  const hasAny = keys.some((k) => Boolean(sanitizeUtmValue(utm[k])));
  if (!hasAny) return baseUrl;

  try {
    const isAbsolute = /^https?:\/\//i.test(baseUrl);
    const parsed = new URL(
      baseUrl,
      isAbsolute ? undefined : 'https://kids-coach-navi.com'
    );
    for (const key of keys) {
      const val = sanitizeUtmValue(utm[key]);
      if (val && !parsed.searchParams.has(key)) {
        parsed.searchParams.set(key, val);
      }
    }
    return isAbsolute
      ? parsed.toString()
      : `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return baseUrl;
  }
}

/**
 * UTM パラメータを sessionStorage に保存する
 */
export function persistUtmToSessionStorage(utm: KcnUtmParams): void {
  if (typeof window === 'undefined') return;
  if (!utm.utm_source && !utm.utm_medium && !utm.utm_campaign) return;
  try {
    const existing = readUtmFromSessionStorage();
    const merged: KcnUtmParams = {
      utm_source: utm.utm_source ?? existing.utm_source,
      utm_medium: utm.utm_medium ?? existing.utm_medium,
      utm_campaign: utm.utm_campaign ?? existing.utm_campaign,
    };
    window.sessionStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ストレージ無効環境は無視
  }
}

/**
 * sessionStorage から UTM パラメータを読み込む
 */
export function readUtmFromSessionStorage(): KcnUtmParams {
  const empty: KcnUtmParams = {
    utm_source: null,
    utm_medium: null,
    utm_campaign: null,
  };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.sessionStorage.getItem(UTM_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<KcnUtmParams>;
    return {
      utm_source: sanitizeUtmValue(parsed.utm_source),
      utm_medium: sanitizeUtmValue(parsed.utm_medium),
      utm_campaign: sanitizeUtmValue(parsed.utm_campaign),
    };
  } catch {
    return empty;
  }
}
