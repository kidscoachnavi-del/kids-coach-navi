import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildFunnelEventRecord,
  detectDeviceType,
  extractReferrerHost,
  handleGoSnsRedirectRequest,
  isBotUserAgent,
  parseStatsDateRange,
  processClientTrackRequest,
  processStatsRequest,
  type FunnelEventRecord,
  type FunnelStatsPeriod,
} from '../src/lib/kcn-funnel';

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

async function runTests() {
  // 1. track 正常系・サニタイズ・非個人情報・バリデーション・fail-open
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
    });

    // 保存レコードに個人情報用キーが含まれないことを確認
    const keys = Object.keys(inserted[0]).sort();
    assert.deepEqual(keys, [
      'device',
      'event_type',
      'referrer_host',
      'utm_campaign',
      'utm_medium',
      'utm_campaign',
      'utm_source',
    ].filter((v, idx, arr) => arr.indexOf(v) === idx).sort());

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
    });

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
    assert.equal(inserted.length, 2);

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
    assert.equal(extractReferrerHost('https://user:pass@Sub.Example.COM:8443/path?a=1'), 'sub.example.com');
    assert.equal(detectDeviceType(null), 'desktop');
    assert.equal(
      buildFunnelEventRecord({
        eventType: 'recruit_view',
        userAgent: 'Mozilla/5.0 (Linux; Android 14)',
      }).device,
      'mobile'
    );

    console.log('PASS [1]: track 正常系・サニタイズ・バリデーション・fail-open');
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
          body: { event_type: 'recruit_view', utm_source: 'x' },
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
    const mockFetch = async () => {
      fetchCalled += 1;
      return {
        go_sns_click: 1,
        recruit_view: 1,
        onboarding_view: 1,
        coach_applications: 1,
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

  // 4. stats 集計・期間境界・不正日付テスト
  {
    const sampleEvents = [
      { event_type: 'go_sns_click', created_at: '2026-11-30T14:59:59.999Z' }, // JST 11/30 23:59:59 (期間外)
      { event_type: 'go_sns_click', created_at: '2026-11-30T15:00:00.000Z' }, // JST 12/01 00:00:00 (期間内)
      { event_type: 'go_sns_click', created_at: '2026-12-04T03:00:00.000Z' }, // JST 12/04 12:00:00 (期間内)
      { event_type: 'recruit_view', created_at: '2026-12-01T01:00:00.000Z' }, // 期間内
      { event_type: 'recruit_view', created_at: '2026-12-07T14:59:59.999Z' }, // JST 12/07 23:59:59 (期間内)
      { event_type: 'recruit_view', created_at: '2026-12-07T15:00:00.000Z' }, // JST 12/08 00:00:00 (期間外)
      { event_type: 'onboarding_view', created_at: '2026-12-03T10:00:00.000Z' }, // 期間内
    ];
    const sampleApplications = [
      { created_at: '2026-11-30T10:00:00.000Z' }, // 期間外
      { created_at: '2026-12-02T05:00:00.000Z' }, // 期間内
      { created_at: '2026-12-06T08:00:00.000Z' }, // 期間内
    ];

    const inPeriod = (iso: string, period: FunnelStatsPeriod) => {
      const t = Date.parse(iso);
      return (
        t >= Date.parse(period.start_iso) &&
        t < Date.parse(period.end_exclusive_iso)
      );
    };

    const statsRes = await processStatsRequest(
      {
        providedSecret: 'secret-ok',
        expectedSecret: 'secret-ok',
        fromParam: '2026-12-01',
        toParam: '2026-12-07',
      },
      {
        fetchCounts: async (period) => ({
          go_sns_click: sampleEvents.filter(
            (e) => e.event_type === 'go_sns_click' && inPeriod(e.created_at, period)
          ).length,
          recruit_view: sampleEvents.filter(
            (e) => e.event_type === 'recruit_view' && inPeriod(e.created_at, period)
          ).length,
          onboarding_view: sampleEvents.filter(
            (e) => e.event_type === 'onboarding_view' && inPeriod(e.created_at, period)
          ).length,
          coach_applications: sampleApplications.filter((a) =>
            inPeriod(a.created_at, period)
          ).length,
        }),
      }
    );

    assert.equal(statsRes.status, 200);
    assert.deepEqual(statsRes.payload, {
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

    console.log('PASS [4]: stats 期間境界集計と不正日付バリデーション');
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

  // 6. マイグレーション・ページ設置・ルート静的検査
  {
    const migrationSql = readRepoFile(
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
      assert.ok(migrationSql.includes(token), `マイグレーション必須記述不足: ${token}`);
    }
    assert.equal(migrationSql.includes('CREATE POLICY'), false);
    assert.equal(migrationSql.includes('ip_address'), false);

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

    console.log('PASS [6]: マイグレーション・設置コンポーネント・ルート静的検査');
  }

  console.log('\nALL TESTS PASSED: KCN funnel tracking verification');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
