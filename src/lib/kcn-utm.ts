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

const FALLBACK_UTM_SOURCES = new Set(['organic_search', 'direct', 'referral']);

const SEARCH_ENGINE_HOST_PATTERNS: RegExp[] = [
  /^(?:www\.|m\.)?google\.(?:com|co\.jp|jp|com\.[a-z]{2}|co\.[a-z]{2}|[a-z]{2})$/,
  /^google\.(?:com|co\.jp|jp)$/,
  /^(?:[a-z0-9-]+\.)?search\.yahoo\.(?:co\.jp|com)$/,
  /^(?:www\.)?yahoo\.co\.jp$/,
  /(?:^|\.)bing\.com$/,
  /(?:^|\.)duckduckgo\.com$/,
  /(?:^|\.)ecosia\.org$/,
  /(?:^|\.)baidu\.com$/,
  /(?:^|\.)yandex\.(?:com|ru)$/,
];

const AI_SEARCH_HOST_PATTERNS: RegExp[] = [
  /(?:^|\.)perplexity\.ai$/,
  /(?:^|\.)chatgpt\.com$/,
  /^chat\.openai\.com$/,
  /^gemini\.google\.com$/,
  /^copilot\.microsoft\.com$/,
];

/**
 * document.referrer と現在ホストから、UTM未指定時のフォールバック流入元を推論する
 */
export function inferFallbackUtmFromReferrer(
  referrer?: string | null,
  currentHost?: string | null
): KcnUtmParams {
  const directUtm: KcnUtmParams = {
    utm_source: 'direct',
    utm_medium: 'none',
    utm_campaign: null,
  };

  if (!referrer || typeof referrer !== 'string') {
    return directUtm;
  }
  const trimmed = referrer.trim();
  if (!trimmed) {
    return directUtm;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return directUtm;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return directUtm;
  }

  const refHost = parsed.hostname.trim().toLowerCase();
  if (!refHost) {
    return directUtm;
  }

  const normalizedCurrentHost =
    typeof currentHost === 'string' ? currentHost.trim().toLowerCase() : '';
  if (normalizedCurrentHost && refHost === normalizedCurrentHost) {
    return directUtm;
  }

  if (AI_SEARCH_HOST_PATTERNS.some((pattern) => pattern.test(refHost))) {
    return {
      utm_source: 'organic_search',
      utm_medium: 'ai_search',
      utm_campaign: null,
    };
  }

  if (SEARCH_ENGINE_HOST_PATTERNS.some((pattern) => pattern.test(refHost))) {
    return {
      utm_source: 'organic_search',
      utm_medium: 'organic',
      utm_campaign: null,
    };
  }

  return {
    utm_source: 'referral',
    utm_medium: 'referral',
    utm_campaign: null,
  };
}

/**
 * URLクエリ・sessionStorage保持値・リファラの優先順位に従ってクライアントUTMを解決する（純粋関数）
 */
export function resolveClientUtm(input: {
  search: string | URLSearchParams;
  stored?: Partial<KcnUtmParams> | null;
  referrer?: string | null;
  currentHost?: string | null;
}): KcnUtmParams {
  const fromQuery = extractUtmFromSearchParams(input.search);
  const storedSource = sanitizeUtmValue(input.stored?.utm_source);
  const storedMedium = sanitizeUtmValue(input.stored?.utm_medium);
  const storedCampaign = sanitizeUtmValue(input.stored?.utm_campaign);

  if (fromQuery.utm_source) {
    if (storedSource && FALLBACK_UTM_SOURCES.has(storedSource)) {
      return fromQuery;
    }
    return {
      utm_source: fromQuery.utm_source,
      utm_medium: fromQuery.utm_medium ?? storedMedium,
      utm_campaign: fromQuery.utm_campaign ?? storedCampaign,
    };
  }

  if (fromQuery.utm_medium || fromQuery.utm_campaign) {
    if (storedSource) {
      return {
        utm_source: storedSource,
        utm_medium: fromQuery.utm_medium ?? storedMedium,
        utm_campaign: fromQuery.utm_campaign ?? storedCampaign,
      };
    }
    const fallback = inferFallbackUtmFromReferrer(
      input.referrer,
      input.currentHost
    );
    return {
      utm_source: fallback.utm_source,
      utm_medium: fromQuery.utm_medium ?? fallback.utm_medium,
      utm_campaign: fromQuery.utm_campaign ?? fallback.utm_campaign,
    };
  }

  if (storedSource) {
    return {
      utm_source: storedSource,
      utm_medium: storedMedium,
      utm_campaign: storedCampaign,
    };
  }

  return inferFallbackUtmFromReferrer(input.referrer, input.currentHost);
}

/**
 * クライアント環境で UTM を解決して sessionStorage へ保存する
 */
export function resolveAndPersistClientUtm(options?: {
  search?: string;
  referrer?: string | null;
  currentHost?: string | null;
}): KcnUtmParams {
  if (typeof window === 'undefined') {
    return {
      utm_source: null,
      utm_medium: null,
      utm_campaign: null,
    };
  }

  const search = options?.search ?? window.location.search;
  const referrer =
    options?.referrer !== undefined ? options.referrer : document.referrer;
  const currentHost =
    options?.currentHost !== undefined
      ? options.currentHost
      : window.location.hostname;
  const stored = readUtmFromSessionStorage();

  const resolved = resolveClientUtm({
    search,
    stored,
    referrer,
    currentHost,
  });

  try {
    window.sessionStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(resolved));
  } catch {
    // ストレージ無効環境は無視
  }

  return resolved;
}
