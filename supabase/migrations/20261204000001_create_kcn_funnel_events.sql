-- サイト側ファネル計測イベントテーブル (task-20261204-001)
-- 方針:
-- 1. 個人情報（IPアドレス・氏名・メールアドレス・UA全文・リファラのパス/クエリ等）は一切保存しない。
-- 2. RLS を有効化し、anon / authenticated 向けの直接読み書きポリシーは作成しない（service_role のみアクセス）。
-- 3. 本ファイルはマイグレーション定義の作成のみであり、本番環境への適用はオーナー承認後に実施する。

CREATE TABLE IF NOT EXISTS public.kcn_funnel_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  event_type TEXT NOT NULL CHECK (
    event_type IN ('go_sns_click', 'recruit_view', 'onboarding_view')
  ),
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  referrer_host TEXT,
  device TEXT NOT NULL DEFAULT 'desktop' CHECK (
    device IN ('mobile', 'desktop')
  )
);

CREATE INDEX IF NOT EXISTS idx_kcn_funnel_events_created_at
  ON public.kcn_funnel_events (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_kcn_funnel_events_event_type_created_at
  ON public.kcn_funnel_events (event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_kcn_funnel_events_utm_source_created_at
  ON public.kcn_funnel_events (utm_source, created_at DESC)
  WHERE utm_source IS NOT NULL;

ALTER TABLE public.kcn_funnel_events ENABLE ROW LEVEL SECURITY;

-- 直接読み書きポリシーは付与せず、anon / authenticated のテーブル権限を剥奪する
REVOKE ALL ON TABLE public.kcn_funnel_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.kcn_funnel_events TO service_role;
