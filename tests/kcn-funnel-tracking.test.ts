import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildFunnelEventRecord,
  CLIENT_TRACKABLE_EVENT_TYPES,
  detectDeviceType,
  extractReferrerHost,
  fetchFunnelCountsFromClient,
  FUNNEL_EVENT_TYPES,
  handleGoSnsRedirectRequest,
  isBotUserAgent,
  ONBOARDING_VALIDATION_FIELD_KEYS,
  parseStatsDateRange,
  processClientTrackRequest,
  processStatsRequest,
  sanitizeFieldKey,
  sanitizeSessionId,
  type FunnelCountClientLike,
  type FunnelEventRecord,
  type FunnelEventType,
  type FunnelStatsCounts,
  type FunnelStatsPeriod,
} from '../src/lib/kcn-funnel';

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

interface RawFunnelEventRow {
  id: string;
  event_type: FunnelEventType;
  created_at: string;
  session_id: string | null;
  field_key: string | null;
}

interface RawApplicationRow {
  id: string;
  created_at: string;
}

/**
 * 生テーブル行配列に対して SQL の WHERE created_at >= start AND created_at < end_exclusive GROUP BY event_type 相当を直接計算する
 */
function groupByRawTablesJstHalfOpen(
  funnelRows: RawFunnelEventRow[],
  applicationRows: RawApplicationRow[],
  period: FunnelStatsPeriod
): FunnelStatsCounts {
  const startMs = Date.parse(period.start_iso);
  const endExclusiveMs = Date.parse(period.end_exclusive_iso);

  const grouped = new Map<FunnelEventType, number>();
  for (const row of funnelRows) {
    const ts = Date.parse(row.created_at);
    if (ts >= startMs && ts < endExclusiveMs) {
      grouped.set(row.event_type, (grouped.get(row.event_type) ?? 0) + 1);
    }
  }

  let applicationCount = 0;
  for (const app of applicationRows) {
    const ts = Date.parse(app.created_at);
    if (ts >= startMs && ts < endExclusiveMs) {
      applicationCount += 1;
    }
  }

  return {
    go_sns_click: grouped.get('go_sns_click') ?? 0,
    recruit_view: grouped.get('recruit_view') ?? 0,
    onboarding_view: grouped.get('onboarding_view') ?? 0,
    coach_applications: applicationCount,
    onboarding_input_start: grouped.get('onboarding_input_start') ?? 0,
    onboarding_photo_reached: grouped.get('onboarding_photo_reached') ?? 0,
    onboarding_submit_attempt: grouped.get('onboarding_submit_attempt') ?? 0,
    onboarding_validation_error: grouped.get('onboarding_validation_error') ?? 0,
    onboarding_split_submit: grouped.get('onboarding_split_submit') ?? 0,
  };
}

/**
 * fetchFunnelCountsFromClient 用のインメモリ Supabase モック（生テーブルに対して eq / gte / lt を評価）
 */
function createInMemoryFunnelCountClient(
  funnelRows: RawFunnelEventRow[],
  applicationRows: RawApplicationRow[]
): FunnelCountClientLike {
  return {
    from(table: string) {
      return {
        select(_columns: string, _options: { count: 'exact'; head: true }) {
          let eventTypeFilter: string | null = null;
          let gteIso: string | null = null;

          const chain = {
            eq(column: string, value: string) {
              if (column === 'event_type') {
                eventTypeFilter = value;
              }
              return chain;
            },
            gte(column: string, value: string) {
              if (column === 'created_at') {
                gteIso = value;
              }
              return chain;
            },
            async lt(column: string, value: string) {
              if (column !== 'created_at' || !gteIso) {
                return { count: null, error: { message: 'Invalid range query' } };
              }
              const startMs = Date.parse(gteIso);
              const endExclusiveMs = Date.parse(value);

              if (table === 'kcn_funnel_events') {
                const count = funnelRows.filter((r) => {
                  const ts = Date.parse(r.created_at);
                  const matchesType =
                    eventTypeFilter === null || r.event_type === eventTypeFilter;
                  return matchesType && ts >= startMs && ts < endExclusiveMs;
                }).length;
                return { count, error: null };
              }

              if (table === 'kcn_coach_applications') {
                const count = applicationRows.filter((r) => {
                  const ts = Date.parse(r.created_at);
                  return ts >= startMs && ts < endExclusiveMs;
                }).length;
                return { count, error: null };
              }

              return { count: null, error: { message: `Unknown table: ${table}` } };
            },
          };

          return chain;
        },
      };
    },
  };
}

async function runTests() {
  // 1. track 正常系・サニタイズ・非個人情報・新5イベント・バリデーション・fail-open
  {
    const inserted: FunnelEventRecord[] = [];
    const mockInsert = async (record: FunnelEventRecord) => {
      inserted.push(record);
      return { error: null };
    };

    const resRecruit = await processClientTrackRequest(
      {
        body: {
          event_type: 'recruit_view',
          utm_source: '  threads \n',
          utm_medium: 'sns_profile',
          utm_campaign: 'coach_recruit',
          referrer: 'https://www.threads.net/@user/post/123?secret=abc#frag',
          session_id: '550e8400-e29b-41d4-a716-446655440000',
        },
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
        headerReferer: 'https://fallback.example.com/ignored',
      },
      { insertEvent: mockInsert }
    );

    assert.equal(resRecruit.status, 200);
    assert.deepEqual(resRecruit.payload, { ok: true, recorded: true });
    assert.equal(inserted.length, 1);
    assert.deepEqual(inserted[0], {
      event_type: 'recruit_view',
      utm_source: 'threads',
      utm_medium: 'sns_profile',
      utm_campaign: 'coach_recruit',
      referrer_host: 'www.threads.net',
      device: 'mobile',
      session_id: '550e8400-e29b-41d4-a716-446655440000',
      field_key: null,
    });

    // 保存レコードに個人情報用キーが含まれないことを確認
    const keys = Object.keys(inserted[0]).sort();
    assert.deepEqual(keys, [
      'device',
      'event_type',
      'field_key',
      'referrer_host',
      'session_id',
      'utm_campaign',
      'utm_medium',
      'utm_source',
    ]);

    const resOnboarding = await processClientTrackRequest(
      {
        body: {
          event_type: 'onboarding_view',
          utm_source: 'x',
        },
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
        headerReferer: 'https://kids-coach-navi.com/coach-recruit?utm_source=x',
      },
      { insertEvent: mockInsert }
    );

    assert.equal(resOnboarding.status, 200);
    assert.deepEqual(resOnboarding.payload, { ok: true, recorded: true });
    assert.equal(inserted.length, 2);
    assert.deepEqual(inserted[1], {
      event_type: 'onboarding_view',
      utm_source: 'x',
      utm_medium: null,
      utm_campaign: null,
      referrer_host: 'kids-coach-navi.com',
      device: 'desktop',
      session_id: null,
      field_key: null,
    });

    // 新5イベントがすべてクライアント track API で許可・記録されること
    const newStepEvents = [
      { event_type: 'onboarding_input_start', field_key: 'email' },
      { event_type: 'onboarding_photo_reached', field_key: 'photos' },
      { event_type: 'onboarding_submit_attempt', field_key: 'terms' },
      { event_type: 'onboarding_validation_error', field_key: 'email' },
      { event_type: 'onboarding_split_submit', field_key: null },
    ] as const;

    for (const ev of newStepEvents) {
      const res = await processClientTrackRequest(
        {
          body: {
            event_type: ev.event_type,
            session_id: 'sess_anon_20261205_abc',
            field_key: ev.field_key,
          },
          userAgent: 'Mozilla/5.0 Chrome/125.0.0.0',
          headerReferer: 'https://kids-coach-navi.com/coach/onboarding',
        },
        { insertEvent: mockInsert }
      );
      assert.equal(res.status, 200);
      assert.deepEqual(res.payload, { ok: true, recorded: true });
    }
    assert.equal(inserted.length, 7);
    // onboarding_validation_error 以外は field_key が常に null になること
    assert.equal(inserted[2].field_key, null);
    assert.equal(inserted[3].field_key, null);
    assert.equal(inserted[4].field_key, null);
    assert.equal(inserted[5].event_type, 'onboarding_validation_error');
    assert.equal(inserted[5].field_key, 'email');
    assert.equal(inserted[5].session_id, 'sess_anon_20261205_abc');
    assert.equal(inserted[6].event_type, 'onboarding_split_submit');
    assert.equal(inserted[6].field_key, null);

    // session_id / field_key に個人情報・不正値が渡されてもサニタイズで null 化されること
    assert.equal(sanitizeSessionId('user@example.com'), null);
    assert.equal(sanitizeSessionId('short'), null);
    assert.equal(sanitizeSessionId('a'.repeat(65)), null);
    assert.equal(sanitizeSessionId('invalid space 12345'), null);
    assert.equal(
      sanitizeSessionId('  550e8400-e29b-41d4-a716-446655440000  '),
      '550e8400-e29b-41d4-a716-446655440000'
    );
    assert.equal(
      sanitizeFieldKey('onboarding_validation_error', 'taro@example.com'),
      null
    );
    assert.equal(
      sanitizeFieldKey('onboarding_validation_error', '山田太郎'),
      null
    );
    assert.equal(
      sanitizeFieldKey('onboarding_validation_error', ' DISPLAY_NAME '),
      'display_name'
    );
    assert.equal(sanitizeFieldKey('onboarding_view', 'email'), null);

    // go_sns_click や未知 event_type は POST /api/kcn/track では 400 拒否
    for (const invalidBody of [
      null,
      [],
      'invalid',
      { event_type: 'go_sns_click' },
      { event_type: 'unknown_event' },
      {},
    ]) {
      const invalidRes = await processClientTrackRequest(
        {
          body: invalidBody,
          userAgent: 'Mozilla/5.0 Chrome/125.0.0.0',
          headerReferer: null,
        },
        { insertEvent: mockInsert }
      );
      assert.equal(invalidRes.status, 400);
      assert.equal(invalidRes.payload.ok, false);
    }
    assert.equal(inserted.length, 7);

    // DB エラー・例外でも fail-open で 200 を返す
    const dbErrorRes = await processClientTrackRequest(
      {
        body: { event_type: 'recruit_view' },
        userAgent: 'Mozilla/5.0 Chrome/125.0.0.0',
        headerReferer: null,
      },
      {
        insertEvent: async () => ({ error: { message: 'connection refused' } }),
      }
    );
    assert.equal(dbErrorRes.status, 200);
    assert.deepEqual(dbErrorRes.payload, { ok: true, recorded: false });

    const throwRes = await processClientTrackRequest(
      {
        body: { event_type: 'onboarding_view' },
        userAgent: 'Mozilla/5.0 Chrome/125.0.0.0',
        headerReferer: null,
      },
      {
        insertEvent: async () => {
          throw new Error('unexpected crash');
        },
      }
    );
    assert.equal(throwRes.status, 200);
    assert.deepEqual(throwRes.payload, { ok: true, recorded: false });

    // ヘルパー境界値検証
    assert.equal(extractReferrerHost('javascript:alert(1)'), null);
    assert.equal(extractReferrerHost('not-a-url'), null);
    assert.equal(
      extractReferrerHost('https://user:pass@Sub.Example.COM:8443/path?a=1'),
      'sub.example.com'
    );
    assert.equal(detectDeviceType(null), 'desktop');
    assert.equal(
      buildFunnelEventRecord({
        eventType: 'recruit_view',
        userAgent: 'Mozilla/5.0 (Linux; Android 14)',
      }).device,
      'mobile'
    );

    console.log(
      'PASS [1]: track 正常系・新5イベント・匿名session_id/field_keyサニタイズ・fail-open'
    );
  }

  // 2. bot 除外テスト
  {
    const botAgents = [
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
      'CustomCrawler/1.0',
      'WebSpider/3.2',
      'Twitterbot/1.0',
      'facebookexternalhit/1.1',
      'curl/8.4.0',
      'Mozilla/5.0 HeadlessChrome/120.0.0.0',
    ];

    let insertCalled = 0;
    for (const ua of botAgents) {
      assert.equal(isBotUserAgent(ua), true, `Bot判定漏れ: ${ua}`);
      const res = await processClientTrackRequest(
        {
          body: { event_type: 'onboarding_input_start', utm_source: 'x' },
          userAgent: ua,
          headerReferer: null,
        },
        {
          insertEvent: async () => {
            insertCalled += 1;
            return { error: null };
          },
        }
      );
      assert.equal(res.status, 200);
      assert.deepEqual(res.payload, { ok: true, recorded: false, skipped: 'bot' });
    }
    assert.equal(insertCalled, 0);

    // 通常のブラウザ UA は誤検知しない
    for (const humanUa of [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      null,
    ]) {
      assert.equal(isBotUserAgent(humanUa), false, `通常UA誤検知: ${humanUa}`);
    }

    console.log('PASS [2]: bot 除外判定と DB 書き込みスキップ');
  }

  // 3. secret 不一致 401 テスト
  {
    let fetchCalled = 0;
    const mockFetch = async (): Promise<FunnelStatsCounts> => {
      fetchCalled += 1;
      return {
        go_sns_click: 1,
        recruit_view: 1,
        onboarding_view: 1,
        coach_applications: 1,
        onboarding_input_start: 1,
        onboarding_photo_reached: 1,
        onboarding_submit_attempt: 1,
        onboarding_validation_error: 0,
        onboarding_split_submit: 1,
      };
    };

    for (const tc of [
      { provided: null, expected: 'super-secret-123' },
      { provided: '', expected: 'super-secret-123' },
      { provided: 'wrong-secret', expected: 'super-secret-123' },
      { provided: 'super-secret-124', expected: 'super-secret-123' },
      { provided: 'super-secret-123', expected: undefined },
      { provided: 'super-secret-123', expected: '' },
    ]) {
      const res = await processStatsRequest(
        {
          providedSecret: tc.provided,
          expectedSecret: tc.expected,
          fromParam: '2026-12-01',
          toParam: '2026-12-07',
        },
        { fetchCounts: mockFetch }
      );
      assert.equal(res.status, 401);
      assert.deepEqual(res.payload, { ok: false, error: 'Unauthorized' });
    }
    assert.equal(fetchCalled, 0);

    const okRes = await processStatsRequest(
      {
        providedSecret: 'super-secret-123',
        expectedSecret: 'super-secret-123',
        fromParam: '2026-12-01',
        toParam: '2026-12-07',
      },
      { fetchCounts: mockFetch }
    );
    assert.equal(okRes.status, 200);
    assert.equal(fetchCalled, 1);

    console.log('PASS [3]: x-sns-secret 認証不一致 401 / 一致 200');
  }

  // 4. stats 集計・生テーブル GROUP BY 突合（JST 半開区間）・不正日付テスト
  {
    const rawFunnelRows: RawFunnelEventRow[] = [
      // JST 2026-11-30 23:59:59.999（12/01〜12/07 期間外）
      { id: 'e1', event_type: 'go_sns_click', created_at: '2026-11-30T14:59:59.999Z', session_id: null, field_key: null },
      // JST 2026-12-01 00:00:00.000（下限ちょうど・期間内）
      { id: 'e2', event_type: 'go_sns_click', created_at: '2026-11-30T15:00:00.000Z', session_id: null, field_key: null },
      { id: 'e3', event_type: 'go_sns_click', created_at: '2026-12-04T03:00:00.000Z', session_id: null, field_key: null },
      { id: 'e4', event_type: 'recruit_view', created_at: '2026-12-01T01:00:00.000Z', session_id: 'sess-0001', field_key: null },
      // JST 2026-12-07 23:59:59.999（上限直前・期間内）
      { id: 'e5', event_type: 'recruit_view', created_at: '2026-12-07T14:59:59.999Z', session_id: 'sess-0002', field_key: null },
      // JST 2026-12-08 00:00:00.000（上限ちょうど・半開区間のため除外）
      { id: 'e6', event_type: 'recruit_view', created_at: '2026-12-07T15:00:00.000Z', session_id: 'sess-0003', field_key: null },
      { id: 'e7', event_type: 'onboarding_view', created_at: '2026-12-03T10:00:00.000Z', session_id: 'sess-0001', field_key: null },
      { id: 'e8', event_type: 'onboarding_input_start', created_at: '2026-12-03T10:01:00.000Z', session_id: 'sess-0001', field_key: null },
      { id: 'e9', event_type: 'onboarding_input_start', created_at: '2026-12-05T00:00:00.000Z', session_id: 'sess-0002', field_key: null },
      { id: 'e10', event_type: 'onboarding_photo_reached', created_at: '2026-12-03T10:02:00.000Z', session_id: 'sess-0001', field_key: null },
      { id: 'e11', event_type: 'onboarding_submit_attempt', created_at: '2026-12-03T10:03:00.000Z', session_id: 'sess-0001', field_key: null },
      { id: 'e12', event_type: 'onboarding_submit_attempt', created_at: '2026-12-03T10:04:00.000Z', session_id: 'sess-0001', field_key: null },
      { id: 'e13', event_type: 'onboarding_validation_error', created_at: '2026-12-03T10:03:01.000Z', session_id: 'sess-0001', field_key: 'email' },
      { id: 'e14', event_type: 'onboarding_split_submit', created_at: '2026-12-03T10:04:05.000Z', session_id: 'sess-0001', field_key: null },
      // 期間外のオンボーディングイベント
      { id: 'e15', event_type: 'onboarding_split_submit', created_at: '2026-12-07T15:00:00.000Z', session_id: 'sess-0003', field_key: null },
    ];

    const rawApplicationRows: RawApplicationRow[] = [
      { id: 'a1', created_at: '2026-11-30T14:59:59.999Z' }, // JST 11/30 23:59:59 (期間外)
      { id: 'a2', created_at: '2026-12-02T05:00:00.000Z' }, // 期間内
      { id: 'a3', created_at: '2026-12-06T08:00:00.000Z' }, // 期間内
      { id: 'a4', created_at: '2026-12-07T15:00:00.000Z' }, // JST 12/08 00:00:00 (期間外)
    ];

    const mockClient = createInMemoryFunnelCountClient(
      rawFunnelRows,
      rawApplicationRows
    );

    // 複数期間で「集計API結果 === 生テーブル GROUP BY 集計（JST 半開区間）」を突合
    const rangeCases = [
      { from: '2026-12-01', to: '2026-12-07' },
      { from: '2026-12-03', to: '2026-12-03' }, // 単日指定
      { from: '2026-12-08', to: '2026-12-08' }, // 上限ちょうど境界日
      { from: '2026-11-01', to: '2026-11-10' }, // 0件期間
    ];

    for (const tc of rangeCases) {
      const statsRes = await processStatsRequest(
        {
          providedSecret: 'secret-ok',
          expectedSecret: 'secret-ok',
          fromParam: tc.from,
          toParam: tc.to,
        },
        {
          fetchCounts: (period) => fetchFunnelCountsFromClient(mockClient, period),
        }
      );

      assert.equal(statsRes.status, 200);
      assert.equal(statsRes.payload.ok, true);
      if (statsRes.payload.ok) {
        const expectedFromGroupBy = groupByRawTablesJstHalfOpen(
          rawFunnelRows,
          rawApplicationRows,
          statsRes.payload.period
        );
        assert.deepEqual(
          statsRes.payload.counts,
          expectedFromGroupBy,
          `生テーブル GROUP BY 突合不一致 (${tc.from}..${tc.to})`
        );
      }
    }

    // 12/01〜12/07 の既存4指標＋新5指標の具体値とレスポンス形式を厳密検証
    const weeklyRes = await processStatsRequest(
      {
        providedSecret: 'secret-ok',
        expectedSecret: 'secret-ok',
        fromParam: '2026-12-01',
        toParam: '2026-12-07',
      },
      {
        fetchCounts: (period) => fetchFunnelCountsFromClient(mockClient, period),
      }
    );
    assert.equal(weeklyRes.status, 200);
    assert.deepEqual(weeklyRes.payload, {
      ok: true,
      period: {
        from: '2026-12-01',
        to: '2026-12-07',
        timezone: 'Asia/Tokyo',
        start_iso: '2026-12-01T00:00:00.000+09:00',
        end_exclusive_iso: '2026-12-08T00:00:00.000+09:00',
      },
      counts: {
        go_sns_click: 2,
        recruit_view: 2,
        onboarding_view: 1,
        coach_applications: 2,
        onboarding_input_start: 2,
        onboarding_photo_reached: 1,
        onboarding_submit_attempt: 2,
        onboarding_validation_error: 1,
        onboarding_split_submit: 1,
      },
    });

    // デフォルト期間（直近7日間 JST）
    const defaultRange = parseStatsDateRange(
      null,
      null,
      new Date('2026-12-04T01:00:00.000Z') // JST 2026-12-04 10:00
    );
    assert.equal(defaultRange.ok, true);
    if (defaultRange.ok) {
      assert.equal(defaultRange.period.from, '2026-11-28');
      assert.equal(defaultRange.period.to, '2026-12-04');
    }

    // 不正日付は 400
    for (const [f, t] of [
      ['2026-02-30', '2026-03-01'],
      ['2026/12/01', '2026-12-07'],
      ['2026-12-08', '2026-12-07'],
    ] as const) {
      const badRes = await processStatsRequest({
        providedSecret: 'secret-ok',
        expectedSecret: 'secret-ok',
        fromParam: f,
        toParam: t,
      });
      assert.equal(badRes.status, 400);
      assert.equal(badRes.payload.ok, false);
    }

    console.log(
      'PASS [4]: stats 集計と生テーブル GROUP BY（JST 半開区間）完全一致・不正日付バリデーション'
    );
  }

  // 5. /go/sns の go_sns_click 記録と fail-open
  {
    const recorded: FunnelEventRecord[] = [];
    const scheduledTasks: Array<() => Promise<void>> = [];

    const target = handleGoSnsRedirectRequest(
      {
        requestUrl: new URL('https://kids-coach-navi.com/go/sns?src=x'),
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148',
        referer: 'https://t.co/shortlink',
      },
      {
        schedule: (task) => {
          scheduledTasks.push(task);
        },
        insertEvent: async (rec) => {
          recorded.push(rec);
          return { error: null };
        },
      }
    );

    assert.equal(
      target.toString(),
      'https://kids-coach-navi.com/coach-recruit?utm_source=x&utm_medium=sns_profile&utm_campaign=coach_recruit'
    );
    assert.equal(scheduledTasks.length, 1);
    await scheduledTasks[0]();
    assert.equal(recorded.length, 1);
    assert.deepEqual(recorded[0], {
      event_type: 'go_sns_click',
      utm_source: 'x',
      utm_medium: 'sns_profile',
      utm_campaign: 'coach_recruit',
      referrer_host: 't.co',
      device: 'mobile',
      session_id: null,
      field_key: null,
    });

    // schedule や insertEvent が例外を投げても 302 先 URL を返す（fail-open）
    const failOpenTarget = handleGoSnsRedirectRequest(
      {
        requestUrl: new URL('https://kids-coach-navi.com/go/sns?src=threads'),
        userAgent: 'Mozilla/5.0 Chrome/125.0.0.0',
        referer: null,
      },
      {
        schedule: () => {
          throw new Error('after() outside request scope');
        },
      }
    );
    assert.equal(
      failOpenTarget.toString(),
      'https://kids-coach-navi.com/coach-recruit?utm_source=threads&utm_medium=sns_profile&utm_campaign=coach_recruit'
    );

    // bot UA の場合は記録タスクが積まれない
    let botScheduled = 0;
    const botTarget = handleGoSnsRedirectRequest(
      {
        requestUrl: new URL('https://kids-coach-navi.com/go/sns?src=threads'),
        userAgent: 'Twitterbot/1.0',
        referer: null,
      },
      {
        schedule: () => {
          botScheduled += 1;
        },
      }
    );
    assert.equal(botScheduled, 0);
    assert.equal(
      botTarget.toString(),
      'https://kids-coach-navi.com/coach-recruit?utm_source=threads&utm_medium=sns_profile&utm_campaign=coach_recruit'
    );

    console.log('PASS [5]: /go/sns の go_sns_click 記録と fail-open');
  }

  // 6. マイグレーション・オンボーディング計測/安心表示・ページ設置・ルート静的検査
  {
    const baseMigrationSql = readRepoFile(
      'supabase/migrations/20261204000001_create_kcn_funnel_events.sql'
    );
    for (const token of [
      'kcn_funnel_events',
      'event_type',
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'referrer_host',
      'device',
      'go_sns_click',
      'recruit_view',
      'onboarding_view',
      'ENABLE ROW LEVEL SECURITY',
      'REVOKE ALL ON TABLE public.kcn_funnel_events FROM PUBLIC, anon, authenticated',
    ]) {
      assert.ok(baseMigrationSql.includes(token), `既存マイグレーション必須記述不足: ${token}`);
    }
    assert.equal(baseMigrationSql.includes('CREATE POLICY'), false);
    assert.equal(baseMigrationSql.includes('ip_address'), false);

    // 拡張マイグレーション検査
    const extendMigrationSql = readRepoFile(
      'supabase/migrations/20261205000001_extend_kcn_funnel_events.sql'
    );
    for (const token of [
      'kcn_funnel_events',
      'session_id',
      'field_key',
      ...FUNNEL_EVENT_TYPES,
      ...ONBOARDING_VALIDATION_FIELD_KEYS,
    ]) {
      assert.ok(
        extendMigrationSql.includes(token),
        `拡張マイグレーション必須記述不足: ${token}`
      );
    }
    assert.equal(extendMigrationSql.includes('CREATE POLICY'), false);
    assert.equal(extendMigrationSql.includes('ip_address'), false);

    // オンボーディングコンポーネント：新5イベント＋安心表示文言（機能C）
    const onboardingDemo = readRepoFile(
      'src/components/kids-coach/CoachOnboardingDemo.tsx'
    );
    for (const ev of CLIENT_TRACKABLE_EVENT_TYPES.filter((e) =>
      e.startsWith('onboarding_') && e !== 'onboarding_view'
    )) {
      assert.ok(
        onboardingDemo.includes(ev),
        `CoachOnboardingDemo.tsx に計測イベント不足: ${ev}`
      );
    }
    assert.ok(
      onboardingDemo.includes(
        '入力は約3分／顔写真は後日提出できます／下書き保存できます'
      ),
      'フォーム冒頭の安心表示文言が不足しています'
    );
    assert.ok(
      onboardingDemo.includes('まずはフォームだけ先に送信できます'),
      '写真セクションの安心表示文言が不足しています'
    );

    const recruitPage = readRepoFile('src/app/coach-recruit/page.tsx');
    assert.ok(recruitPage.includes('FunnelPageTracker'));
    assert.ok(recruitPage.includes('eventType="recruit_view"'));

    const onboardingPage = readRepoFile('src/app/coach/onboarding/page.tsx');
    assert.ok(onboardingPage.includes('FunnelPageTracker'));
    assert.ok(onboardingPage.includes('eventType="onboarding_view"'));

    const goSnsRoute = readRepoFile('src/app/go/sns/route.ts');
    assert.ok(goSnsRoute.includes('status: 302'));
    assert.ok(goSnsRoute.includes('Cache-Control'));
    assert.ok(goSnsRoute.includes('Pragma'));

    const trackRoute = readRepoFile('src/app/api/kcn/track/route.ts');
    assert.ok(trackRoute.includes('processClientTrackRequest'));

    const statsRoute = readRepoFile('src/app/api/kcn/track/stats/route.ts');
    assert.ok(statsRoute.includes('processStatsRequest'));
    assert.ok(statsRoute.includes('x-sns-secret'));
    assert.ok(statsRoute.includes('SNS_POST_SECRET'));

    console.log(
      'PASS [6]: マイグレーション・オンボーディング計測/安心表示・設置コンポーネント・ルート静的検査'
    );
  }

  console.log('\nALL TESTS PASSED: KCN funnel tracking verification');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
