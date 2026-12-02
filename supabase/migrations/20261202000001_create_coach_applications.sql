-- コーチ登録申請と公開プロフィールの分離マイグレーション (task-20261130-001 修正③ B案)
-- 方針:
-- 1. 申請専用テーブル kcn_coach_applications を新設し、登録・写真待ち・再提出・審査は全て本テーブルで管理する。
-- 2. 公開プロフィールテーブル kcn_coach_profiles への反映は承認フローのみが行い、却下や再申請で公開行を上書き・非公開化しない。
-- 3. kcn_coach_photo_tokens の外部キーを kcn_coach_profiles(id) から kcn_users(id) へ付け替え、application_id を関連付ける。
-- 4. 月次連番採番 RPC (next_kcn_coach_application_number) を両テーブル横断で最大連番を参照するよう更新する。

-- ============================================================================
-- 1. コーチ登録申請テーブル (kcn_coach_applications)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.kcn_coach_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  coach_id UUID NOT NULL REFERENCES public.kcn_users(id) ON DELETE CASCADE,
  application_number TEXT,
  display_name TEXT NOT NULL,
  title TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  compliance_selfie_path TEXT,
  selfie_captured_at TIMESTAMPTZ,
  sport_categories TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(sport_categories) <= 3),
  target_areas TEXT[] NOT NULL DEFAULT '{}',
  coaching_experience_years TEXT CHECK (
    coaching_experience_years IS NULL
    OR coaching_experience_years IN (
      '1年未満',
      '1〜3年',
      '3〜5年',
      '5〜10年',
      '10年以上'
    )
  ),
  qualifications TEXT[],
  qualification_other TEXT,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (
    status IN ('draft', 'awaiting_photos', 'pending_review', 'approved', 'rejected')
  ),
  rejection_reason TEXT,
  reviewed_by UUID REFERENCES public.kcn_users(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kcn_coach_applications_coach_id
  ON public.kcn_coach_applications (coach_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_kcn_coach_applications_status_created
  ON public.kcn_coach_applications (status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_kcn_coach_applications_application_number
  ON public.kcn_coach_applications (application_number)
  WHERE application_number IS NOT NULL;

-- 同一コーチによる未処理申請（写真待ち・目視審査待ち）の二重作成を DB レベルで防止
CREATE UNIQUE INDEX IF NOT EXISTS idx_kcn_coach_applications_active_per_coach
  ON public.kcn_coach_applications (coach_id)
  WHERE status IN ('awaiting_photos', 'pending_review');

ALTER TABLE public.kcn_coach_applications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "kcn_coach_applications_self_select" ON public.kcn_coach_applications;
CREATE POLICY "kcn_coach_applications_self_select" ON public.kcn_coach_applications
  FOR SELECT USING ((SELECT auth.uid()) = coach_id);

-- ============================================================================
-- 2. 写真提出トークンテーブル (kcn_coach_photo_tokens) の参照先更新
--    ※ 未承認の新規コーチ（kcn_coach_profiles 未作成）でもトークン発行・保持できるよう
--       coach_id の FK を kcn_users(id) へ付け替え、application_id カラムを追加する。
-- ============================================================================
ALTER TABLE public.kcn_coach_photo_tokens
  ADD COLUMN IF NOT EXISTS application_id UUID REFERENCES public.kcn_coach_applications(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_kcn_coach_photo_tokens_application_id
  ON public.kcn_coach_photo_tokens (application_id)
  WHERE application_id IS NOT NULL;

DO $$
DECLARE
  v_fk_name TEXT;
BEGIN
  FOR v_fk_name IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.kcn_coach_photo_tokens'::regclass
      AND contype = 'f'
      AND confrelid = 'public.kcn_coach_profiles'::regclass
  LOOP
    EXECUTE format(
      'ALTER TABLE public.kcn_coach_photo_tokens DROP CONSTRAINT IF EXISTS %I',
      v_fk_name
    );
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.kcn_coach_photo_tokens'::regclass
      AND conname = 'kcn_coach_photo_tokens_coach_id_fkey'
  ) THEN
    ALTER TABLE public.kcn_coach_photo_tokens
      ADD CONSTRAINT kcn_coach_photo_tokens_coach_id_fkey
      FOREIGN KEY (coach_id) REFERENCES public.kcn_users(id) ON DELETE CASCADE;
  END IF;
END
$$;

-- ============================================================================
-- 3. 申請番号採番 RPC の更新（profiles / applications 両テーブルの既存最大連番を参照）
-- ============================================================================
CREATE OR REPLACE FUNCTION public.next_kcn_coach_application_number(
  p_year_month TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ym TEXT;
  v_profile_max INTEGER;
  v_app_max INTEGER;
  v_existing_max INTEGER;
  v_seq INTEGER;
BEGIN
  v_ym := COALESCE(
    NULLIF(TRIM(p_year_month), ''),
    TO_CHAR(NOW() AT TIME ZONE 'Asia/Tokyo', 'YYYYMM')
  );

  IF v_ym !~ '^[0-9]{6}$' THEN
    RAISE EXCEPTION 'Invalid year_month format: % (expected YYYYMM)', v_ym;
  END IF;

  SELECT COALESCE(
    MAX(
      CASE
        WHEN application_number ~ ('^KCN-C-' || v_ym || '-[0-9]+$')
          THEN SUBSTRING(application_number FROM ('^KCN-C-' || v_ym || '-([0-9]+)$'))::INTEGER
        ELSE 0
      END
    ),
    0
  )
  INTO v_profile_max
  FROM public.kcn_coach_profiles
  WHERE application_number LIKE ('KCN-C-' || v_ym || '-%');

  SELECT COALESCE(
    MAX(
      CASE
        WHEN application_number ~ ('^KCN-C-' || v_ym || '-[0-9]+$')
          THEN SUBSTRING(application_number FROM ('^KCN-C-' || v_ym || '-([0-9]+)$'))::INTEGER
        ELSE 0
      END
    ),
    0
  )
  INTO v_app_max
  FROM public.kcn_coach_applications
  WHERE application_number LIKE ('KCN-C-' || v_ym || '-%');

  v_existing_max := GREATEST(COALESCE(v_profile_max, 0), COALESCE(v_app_max, 0));

  INSERT INTO public.kcn_coach_application_sequences (year_month, last_seq, updated_at)
  VALUES (v_ym, v_existing_max + 1, NOW())
  ON CONFLICT (year_month)
  DO UPDATE SET
    last_seq = GREATEST(public.kcn_coach_application_sequences.last_seq, v_existing_max) + 1,
    updated_at = NOW()
  RETURNING last_seq INTO v_seq;

  RETURN 'KCN-C-' || v_ym || '-' || LPAD(v_seq::TEXT, 4, '0');
END;
$$;

REVOKE ALL ON FUNCTION public.next_kcn_coach_application_number(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.next_kcn_coach_application_number(TEXT) TO service_role;
