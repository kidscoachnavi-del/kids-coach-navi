-- コーチ本人確認フローの離脱対策：分割提出（写真待ちステータス）＋写真提出専用ワンタイムトークン (task-20261129-010)

-- 1. kcn_coach_profiles の写真関連カラムを NULL 許容化（分割提出時に対応）
ALTER TABLE public.kcn_coach_profiles
  ALTER COLUMN avatar_url DROP NOT NULL,
  ALTER COLUMN compliance_selfie_path DROP NOT NULL,
  ALTER COLUMN selfie_captured_at DROP NOT NULL;

-- 2. review_status の CHECK 制約に 'awaiting_photos'（写真待ち）を追加
DO $$
DECLARE
  v_constraint_name TEXT;
BEGIN
  FOR v_constraint_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.kcn_coach_profiles'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%review_status%'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.kcn_coach_profiles DROP CONSTRAINT IF EXISTS %I',
      v_constraint_name
    );
  END LOOP;

  ALTER TABLE public.kcn_coach_profiles
    ADD CONSTRAINT kcn_coach_profiles_review_status_check
    CHECK (
      review_status IN ('awaiting_photos', 'pending_review', 'approved', 'rejected')
    );
END
$$;

-- 3. 写真提出専用ワンタイムトークンテーブル (kcn_coach_photo_tokens)
-- - トークン本体・PCポーリング用シークレットは SHA-256 ハッシュのみ保存（平文は発行レスポンス・メールのみ）
-- - RLS を有効化し、service_role（サーバーサイドAPI）以外からの直接アクセスを全面禁止
CREATE TABLE IF NOT EXISTS public.kcn_coach_photo_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash TEXT NOT NULL UNIQUE,
  session_secret_hash TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('qr_handoff', 'application_followup')),
  coach_id UUID REFERENCES public.kcn_coach_profiles(id) ON DELETE CASCADE,
  application_number TEXT,
  avatar_url TEXT,
  compliance_selfie_path TEXT,
  selfie_captured_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  submitted_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kcn_coach_photo_tokens_coach_id
  ON public.kcn_coach_photo_tokens (coach_id)
  WHERE coach_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_kcn_coach_photo_tokens_expires_at
  ON public.kcn_coach_photo_tokens (expires_at);

ALTER TABLE public.kcn_coach_photo_tokens ENABLE ROW LEVEL SECURITY;
