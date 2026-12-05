import crypto from 'node:crypto';
import { sanitizeUtmValue } from '@/lib/kcn-utm';
import { buildSnsRedirectUrl } from '@/lib/sns-redirect';
import { createAdminClient } from '@/lib/supabase/admin';

/** ファネル計測で許可される全イベント種別 */
export const FUNNEL_EVENT_TYPES = [
  'go_sns_click',
  'recruit_view',
  'onboarding_view',
  'onboarding_input_start',
  'onboarding_photo_reached',
  'onboarding_submit_attempt',
  'onboarding_validation_error',
  'onboarding_split_submit',
] as const;

export type FunnelEventType = (typeof FUNNEL_EVENT_TYPES)[number];

/** クライアント経由の POST /api/kcn/track で許可するイベント種別 */
export const CLIENT_TRACKABLE_EVENT_TYPES = [
  'recruit_view',
  'onboarding_view',
  'onboarding_input_start',
  'onboarding_photo_reached',
  'onboarding_submit_attempt',
  'onboarding_validation_error',
  'onboarding_split_submit',
] as const;

export type ClientTrackableEventType =
  (typeof CLIENT_TRACKABLE_EVENT_TYPES)[number];

/** onboarding_validation_error で記録を許可する項目キー（個人情報混入防止のため固定列挙） */
export const ONBOARDING_VALIDATION_FIELD_KEYS = [
  'display_name',
  'email',
  'title',
  'coaching_experience_years',
  'sports',
  'areas',
  'photos',
  'terms',
  'server_validation',
] as const;

export type OnboardingValidationFieldKey =
  (typeof ONBOARDING_VALIDATION_FIELD_KEYS)[number];

/** 記録対象のデバイス種別（2値のみ） */
export type FunnelDeviceType = 'mobile' | 'desktop';

/** kcn_funnel_events に保存する非個人情報レコード */
export interface FunnelEventRecord {
  event_type: FunnelEventType;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  referrer_host: string | null;
  device: FunnelDeviceType;
  session_id: string | null;
  field_key: OnboardingValidationFieldKey | null;
}

/** ファネル集計 API が返すカウント結果（既存4指標の形式を維持しつつ新5イベントを追加） */
export interface FunnelStatsCounts {
  go_sns_click: number;
  recruit_view: number;
  onboarding_view: number;
  coach_applications: number;
  onboarding_input_start: number;
  onboarding_photo_reached: number;
  onboarding_submit_attempt: number;
  onboarding_validation_error: number;
  onboarding_split_submit: number;
}

/** ファネル集計対象期間（JST 基準・半開区間） */
export interface FunnelStatsPeriod {
  from: string;
  to: string;
  timezone: 'Asia/Tokyo';
  start_iso: string;
  end_exclusive_iso: string;
}

export type InsertFunnelEventFn = (
  record: FunnelEventRecord
) => Promise<{ error: { message: string } | null }>;

export type FetchFunnelCountsFn = (
  period: FunnelStatsPeriod
) => Promise<FunnelStatsCounts>;

export interface FunnelCountFilterChain {
  eq(column: string, value: string): FunnelCountFilterChain;
  gte(column: string, value: string): FunnelCountFilterChain;
  lt(
    column: string,
    value: string
  ): PromiseLike<{ count: number | null; error: { message: string } | null }>;
}

export interface FunnelCountQueryBuilder {
  select(
    columns: string,
    options: { count: 'exact'; head: true }
  ): FunnelCountFilterChain;
}

export interface FunnelCountClientLike {
  from(table: string): FunnelCountQueryBuilder;
}

const BOT_USER_AGENT_PATTERN =
  /bot|crawler|spider|slurp|bingpreview|mediapartners-google|adsbot|facebookexternalhit|facebot|meta-externalagent|twitterbot|linkedinbot|whatsapp|line-poker|discordbot|slackbot|telegrambot|applebot|yandex|baiduspider|duckduckbot|semrush|ahrefs|mj12bot|dotbot|petalbot|bytespider|gptbot|claudebot|headlesschrome|phantomjs|lighthouse|pingdom|uptimerobot|curl|wget|python-requests|go-http-client|axios|node-fetch|undici/i;

const MOBILE_USER_AGENT_PATTERN =
  /android|iphone|ipad|ipod|mobile|windows phone|blackberry|opera mini|iemobile/i;

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const SESSION_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * クライアントから送信可能な event_type か判定する（go_sns_click はサーバー専用のため除外）
 */
export function isClientTrackableEventType(
  value: unknown
): value is ClientTrackableEventType {
  return (
    typeof value === 'string' &&
    (CLIENT_TRACKABLE_EVENT_TYPES as readonly string[]).includes(value)
  );
}

/**
 * 匿名セッションIDをサニタイズする（英数字・ハイフン・アンダースコア 8〜64文字のみ許可）
 */
export function sanitizeSessionId(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!SESSION_ID_PATTERN.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * 検証エラー時の項目キーを許可リストでサニタイズする（onboarding_validation_error 以外は常に null）
 */
export function sanitizeFieldKey(
  eventType: FunnelEventType,
  value: unknown
): OnboardingValidationFieldKey | null {
  if (eventType !== 'onboarding_validation_error' || typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  if (
    (ONBOARDING_VALIDATION_FIELD_KEYS as readonly string[]).includes(normalized)
  ) {
    return normalized as OnboardingValidationFieldKey;
  }
  return null;
}

/**
 * 明らかな bot / クローラ / CLI 取得ツールの User-Agent か判定する
 */
export function isBotUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent || typeof userAgent !== 'string') {
    return false;
  }
  const trimmed = userAgent.trim();
  if (!trimmed) {
    return false;
  }
  return BOT_USER_AGENT_PATTERN.test(trimmed);
}

/**
 * User-Agent から mobile / desktop の2値のみを判定する（UA全文は保存しない）
 */
export function detectDeviceType(
  userAgent: string | null | undefined
): FunnelDeviceType {
  if (!userAgent || typeof userAgent !== 'string') {
    return 'desktop';
  }
  return MOBILE_USER_AGENT_PATTERN.test(userAgent) ? 'mobile' : 'desktop';
}

/**
 * リファラ URL からホスト名のみを抽出し、パス・クエリ・認証情報は破棄する
 */
export function extractReferrerHost(
  referrer: string | null | undefined
): string | null {
  if (!referrer || typeof referrer !== 'string') {
    return null;
  }
  const trimmed = referrer.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname.trim().toLowerCase().slice(0, 255);
    return host.length > 0 ? host : null;
  } catch {
    return null;
  }
}

/**
 * DB 保存用のファネルイベントレコードを組み立てる（個人情報を含めない）
 */
export function buildFunnelEventRecord(input: {
  eventType: FunnelEventType;
  utmSource?: unknown;
  utmMedium?: unknown;
  utmCampaign?: unknown;
  referrer?: string | null;
  userAgent?: string | null;
  sessionId?: unknown;
  fieldKey?: unknown;
}): FunnelEventRecord {
  return {
    event_type: input.eventType,
    utm_source: sanitizeUtmValue(input.utmSource),
    utm_medium: sanitizeUtmValue(input.utmMedium),
    utm_campaign: sanitizeUtmValue(input.utmCampaign),
    referrer_host: extractReferrerHost(input.referrer),
    device: detectDeviceType(input.userAgent),
    session_id: sanitizeSessionId(input.sessionId),
    field_key: sanitizeFieldKey(input.eventType, input.fieldKey),
  };
}

/**
 * x-sns-secret ヘッダ値と SNS_POST_SECRET を定数時間比較で検証する
 */
export function verifySnsSecret(
  provided: string | null,
  expected: string | undefined
): boolean {
  if (!provided || !expected) {
    return false;
  }
  const providedDigest = crypto
    .createHash('sha256')
    .update(provided, 'utf8')
    .digest();
  const expectedDigest = crypto
    .createHash('sha256')
    .update(expected, 'utf8')
    .digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * YYYY-MM-DD がカレンダー上実在する日付か検証する（例: 2026-02-30 は false）
 */
function parseCalendarDateParts(
  dateStr: string
): { year: number; month: number; day: number } | null {
  const match = ISO_DATE_PATTERN.exec(dateStr);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function formatUtcParts(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDaysToDateString(dateStr: string, deltaDays: number): string {
  const parts = parseCalendarDateParts(dateStr);
  if (!parts) {
    throw new Error(`Invalid date string: ${dateStr}`);
  }
  const next = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + deltaDays));
  return formatUtcParts(next);
}

function getTodayJstDateString(now: Date): string {
  const jstShifted = new Date(now.getTime() + JST_OFFSET_MS);
  return formatUtcParts(jstShifted);
}

/**
 * 集計 API 用の from / to クエリを検証し、JST 基準の半開区間を生成する
 */
export function parseStatsDateRange(
  fromParam: string | null,
  toParam: string | null,
  now: Date = new Date()
): { ok: true; period: FunnelStatsPeriod } | { ok: false; error: string } {
  const rawFrom = fromParam?.trim() || null;
  const rawTo = toParam?.trim() || null;

  if (rawFrom && !parseCalendarDateParts(rawFrom)) {
    return { ok: false, error: 'from must be a valid YYYY-MM-DD date' };
  }
  if (rawTo && !parseCalendarDateParts(rawTo)) {
    return { ok: false, error: 'to must be a valid YYYY-MM-DD date' };
  }

  let from: string;
  let to: string;

  if (!rawFrom && !rawTo) {
    to = getTodayJstDateString(now);
    from = addDaysToDateString(to, -6);
  } else if (rawFrom && !rawTo) {
    from = rawFrom;
    to = getTodayJstDateString(now);
  } else if (!rawFrom && rawTo) {
    to = rawTo;
    from = addDaysToDateString(to, -6);
  } else {
    from = rawFrom!;
    to = rawTo!;
  }

  if (from > to) {
    return { ok: false, error: 'from must be less than or equal to to' };
  }

  const endExclusiveDate = addDaysToDateString(to, 1);

  return {
    ok: true,
    period: {
      from,
      to,
      timezone: 'Asia/Tokyo',
      start_iso: `${from}T00:00:00.000+09:00`,
      end_exclusive_iso: `${endExclusiveDate}T00:00:00.000+09:00`,
    },
  };
}

function createDefaultInsertEvent(): InsertFunnelEventFn | null {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return null;
  }
  return async (record) => {
    const admin = createAdminClient();
    const { error } = await admin.from('kcn_funnel_events').insert(record);
    return { error: error ? { message: error.message } : null };
  };
}

/**
 * ファネルイベントを fail-open で記録する（失敗しても例外を投げない）
 */
export async function recordFunnelEventSafe(
  record: FunnelEventRecord,
  deps?: { insertEvent?: InsertFunnelEventFn }
): Promise<{ recorded: boolean; reason?: string }> {
  try {
    const insertEvent = deps?.insertEvent ?? createDefaultInsertEvent();
    if (!insertEvent) {
      return { recorded: false, reason: 'supabase_not_configured' };
    }
    const { error } = await insertEvent(record);
    if (error) {
      console.warn('[KCN Funnel] イベント記録に失敗（fail-open）:', error.message);
      return { recorded: false, reason: 'insert_error' };
    }
    return { recorded: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[KCN Funnel] イベント記録で例外発生（fail-open）:', message);
    return { recorded: false, reason: 'exception' };
  }
}

/**
 * POST /api/kcn/track のリクエスト処理（許可イベントのみ記録・bot除外・fail-open）
 */
export async function processClientTrackRequest(
  input: {
    body: unknown;
    userAgent: string | null;
    headerReferer: string | null;
  },
  deps?: { insertEvent?: InsertFunnelEventFn }
): Promise<{
  status: number;
  payload:
    | { ok: true; recorded: boolean; skipped?: 'bot' }
    | { ok: false; error: string };
}> {
  if (!input.body || typeof input.body !== 'object' || Array.isArray(input.body)) {
    return {
      status: 400,
      payload: { ok: false, error: 'Request body must be a JSON object' },
    };
  }

  const bodyObj = input.body as Record<string, unknown>;
  if (!isClientTrackableEventType(bodyObj.event_type)) {
    return {
      status: 400,
      payload: {
        ok: false,
        error: `event_type must be one of: ${CLIENT_TRACKABLE_EVENT_TYPES.join(', ')}`,
      },
    };
  }

  if (isBotUserAgent(input.userAgent)) {
    return {
      status: 200,
      payload: { ok: true, recorded: false, skipped: 'bot' },
    };
  }

  const rawReferrer =
    typeof bodyObj.referrer === 'string' && bodyObj.referrer.trim().length > 0
      ? bodyObj.referrer
      : input.headerReferer;

  const record = buildFunnelEventRecord({
    eventType: bodyObj.event_type,
    utmSource: bodyObj.utm_source,
    utmMedium: bodyObj.utm_medium,
    utmCampaign: bodyObj.utm_campaign,
    referrer: rawReferrer,
    userAgent: input.userAgent,
    sessionId: bodyObj.session_id,
    fieldKey: bodyObj.field_key,
  });

  const result = await recordFunnelEventSafe(record, deps);
  return {
    status: 200,
    payload: { ok: true, recorded: result.recorded },
  };
}

/**
 * Supabase クライアント経由で指定期間（JST 半開区間）のイベント別件数と申請件数を集計する
 */
export async function fetchFunnelCountsFromClient(
  client: FunnelCountClientLike,
  period: FunnelStatsPeriod
): Promise<FunnelStatsCounts> {
  // PostgREST の 1000 行取得上限を避けるため count: 'exact', head: true を使用する
  const [eventResults, applicationsRes] = await Promise.all([
    Promise.all(
      FUNNEL_EVENT_TYPES.map(async (eventType) => {
        const res = await client
          .from('kcn_funnel_events')
          .select('id', { count: 'exact', head: true })
          .eq('event_type', eventType)
          .gte('created_at', period.start_iso)
          .lt('created_at', period.end_exclusive_iso);
        return { eventType, count: res.count ?? 0, error: res.error };
      })
    ),
    client
      .from('kcn_coach_applications')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', period.start_iso)
      .lt('created_at', period.end_exclusive_iso),
  ]);

  const errors = [
    ...eventResults.map((r) => r.error),
    applicationsRes.error,
  ].filter((e): e is NonNullable<typeof e> => Boolean(e));

  if (errors.length > 0) {
    throw new Error(errors.map((e) => e.message).join('; '));
  }

  const countByEvent = Object.fromEntries(
    eventResults.map((r) => [r.eventType, r.count])
  ) as Record<FunnelEventType, number>;

  return {
    go_sns_click: countByEvent.go_sns_click ?? 0,
    recruit_view: countByEvent.recruit_view ?? 0,
    onboarding_view: countByEvent.onboarding_view ?? 0,
    coach_applications: applicationsRes.count ?? 0,
    onboarding_input_start: countByEvent.onboarding_input_start ?? 0,
    onboarding_photo_reached: countByEvent.onboarding_photo_reached ?? 0,
    onboarding_submit_attempt: countByEvent.onboarding_submit_attempt ?? 0,
    onboarding_validation_error: countByEvent.onboarding_validation_error ?? 0,
    onboarding_split_submit: countByEvent.onboarding_split_submit ?? 0,
  };
}

async function fetchDefaultFunnelCounts(
  period: FunnelStatsPeriod
): Promise<FunnelStatsCounts> {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    throw new Error('Supabase configuration is missing');
  }

  const admin = createAdminClient();
  return fetchFunnelCountsFromClient(
    admin as unknown as FunnelCountClientLike,
    period
  );
}

/**
 * GET /api/kcn/track/stats のリクエスト処理（x-sns-secret 認証 + 期間集計）
 */
export async function processStatsRequest(
  input: {
    providedSecret: string | null;
    expectedSecret: string | undefined;
    fromParam: string | null;
    toParam: string | null;
    now?: Date;
  },
  deps?: { fetchCounts?: FetchFunnelCountsFn }
): Promise<{
  status: number;
  payload:
    | {
        ok: true;
        period: FunnelStatsPeriod;
        counts: FunnelStatsCounts;
      }
    | { ok: false; error: string };
}> {
  if (!verifySnsSecret(input.providedSecret, input.expectedSecret)) {
    return {
      status: 401,
      payload: { ok: false, error: 'Unauthorized' },
    };
  }

  const parsedRange = parseStatsDateRange(
    input.fromParam,
    input.toParam,
    input.now
  );
  if (!parsedRange.ok) {
    return {
      status: 400,
      payload: { ok: false, error: parsedRange.error },
    };
  }

  try {
    const fetchCounts = deps?.fetchCounts ?? fetchDefaultFunnelCounts;
    const counts = await fetchCounts(parsedRange.period);
    return {
      status: 200,
      payload: {
        ok: true,
        period: parsedRange.period,
        counts,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[KCN Funnel Stats] 集計クエリエラー:', message);
    return {
      status: 500,
      payload: { ok: false, error: 'Failed to fetch funnel stats' },
    };
  }
}

/**
 * /go/sns リダイレクト処理と go_sns_click の非ブロッキング記録（fail-open）
 */
export function handleGoSnsRedirectRequest(
  input: {
    requestUrl: URL;
    destination?: string;
    userAgent: string | null;
    referer: string | null;
  },
  deps?: {
    schedule?: (task: () => Promise<void>) => void;
    insertEvent?: InsertFunnelEventFn;
  }
): URL {
  const targetUrl = buildSnsRedirectUrl({
    requestUrl: input.requestUrl,
    destination: input.destination,
  });

  try {
    if (!isBotUserAgent(input.userAgent)) {
      const record = buildFunnelEventRecord({
        eventType: 'go_sns_click',
        utmSource: targetUrl.searchParams.get('utm_source'),
        utmMedium: targetUrl.searchParams.get('utm_medium'),
        utmCampaign: targetUrl.searchParams.get('utm_campaign'),
        referrer: input.referer,
        userAgent: input.userAgent,
      });

      const task = async () => {
        await recordFunnelEventSafe(record, { insertEvent: deps?.insertEvent });
      };

      if (deps?.schedule) {
        deps.schedule(task);
      } else {
        void task();
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[KCN Funnel] /go/sns 計測スケジュール失敗（fail-open）:', message);
  }

  return targetUrl;
}
