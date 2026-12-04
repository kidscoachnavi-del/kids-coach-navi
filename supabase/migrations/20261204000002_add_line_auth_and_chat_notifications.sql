-- LINE ログイン連携およびチャット新着通知クールダウン管理マイグレーション (task-20261204-012)
-- 方針:
-- 1. public.kcn_users に line_user_id（TEXT, UNIQUE, NULL許容）を追加し、LINE ユーザーIDによる一意照合・紐付けを可能にする。
-- 2. LINE ログイン時にメールアドレス未取得のケースでも userId（kcn_users.id + line_user_id）でログイン成立させるため、
--    public.kcn_users.email の NOT NULL 制約を解除して NULL を許容する（既存レコードは不変）。
-- 3. public.kcn_chat_rooms に当事者別の最終新着通知日時（last_notified_parent_at / last_notified_coach_at）を追加し、
--    同一ルームで未読のまま連続送信されたメッセージに対する通知乱発防止（30分クールダウン）を管理する。
-- 4. RLS 方針は現行（SELECT のみ本人・当事者、書込はすべて Server API + service_role）を維持する。
-- 5. 本ファイルはマイグレーション定義の作成のみであり、本番環境への適用はオーナー承認後に実施する。

-- ============================================================================
-- 1. kcn_users: line_user_id 追加（UNIQUE・NULL許容）および email NULL許容化
-- ============================================================================
ALTER TABLE public.kcn_users
  ADD COLUMN IF NOT EXISTS line_user_id TEXT;

ALTER TABLE public.kcn_users
  ALTER COLUMN email DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'kcn_users_line_user_id_key'
      AND conrelid = 'public.kcn_users'::regclass
  ) THEN
    ALTER TABLE public.kcn_users
      ADD CONSTRAINT kcn_users_line_user_id_key UNIQUE (line_user_id);
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_kcn_users_line_user_id_unique
  ON public.kcn_users (line_user_id)
  WHERE line_user_id IS NOT NULL;

-- ============================================================================
-- 2. kcn_chat_rooms: 新着通知クールダウン用の最終通知タイムスタンプ追加
-- ============================================================================
ALTER TABLE public.kcn_chat_rooms
  ADD COLUMN IF NOT EXISTS last_notified_parent_at TIMESTAMPTZ;

ALTER TABLE public.kcn_chat_rooms
  ADD COLUMN IF NOT EXISTS last_notified_coach_at TIMESTAMPTZ;
