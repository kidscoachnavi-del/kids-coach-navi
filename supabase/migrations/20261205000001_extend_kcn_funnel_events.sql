-- サイト側ファネル計測イベントテーブル拡張 (task-20261205-002)
-- 方針:
-- 1. 匿名 session_id 列と検証エラー項目キー用の field_key 列を追加する。
-- 2. 個人情報（IPアドレス・氏名・メールアドレス・UA全文・自由入力テキスト等）は一切保存しない。
-- 3. RLS は既存テーブルで有効化済み・anon / authenticated の直接読み書き権限なし（service_role のみ）。
-- 4. 本ファイルはマイグレーション定義の作成のみであり、本番環境への適用はオーナー承認後に実施する。

ALTER TABLE public.kcn_funnel_events
  ADD COLUMN IF NOT EXISTS session_id TEXT,
  ADD COLUMN IF NOT EXISTS field_key TEXT;

-- event_type CHECK 制約を新5イベント含む8種へ拡張
ALTER TABLE public.kcn_funnel_events
  DROP CONSTRAINT IF EXISTS kcn_funnel_events_event_type_check;

ALTER TABLE public.kcn_funnel_events
  ADD CONSTRAINT kcn_funnel_events_event_type_check CHECK (
    event_type IN (
      'go_sns_click',
      'recruit_view',
      'onboarding_view',
      'onboarding_input_start',
      'onboarding_photo_reached',
      'onboarding_submit_attempt',
      'onboarding_validation_error',
      'onboarding_split_submit'
    )
  );

-- field_key は onboarding_validation_error 用の固定項目キーのみ許可（自由入力・個人情報混入を防止）
ALTER TABLE public.kcn_funnel_events
  DROP CONSTRAINT IF EXISTS kcn_funnel_events_field_key_check;

ALTER TABLE public.kcn_funnel_events
  ADD CONSTRAINT kcn_funnel_events_field_key_check CHECK (
    field_key IS NULL OR field_key IN (
      'display_name',
      'email',
      'title',
      'coaching_experience_years',
      'sports',
      'areas',
      'photos',
      'terms',
      'server_validation'
    )
  );

CREATE INDEX IF NOT EXISTS idx_kcn_funnel_events_session_id_created_at
  ON public.kcn_funnel_events (session_id, created_at DESC)
  WHERE session_id IS NOT NULL;
