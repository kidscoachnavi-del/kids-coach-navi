-- コーチプロフィールへの指導経験年数・保有資格カラム追加 (task-20261129-011)
-- 既存コーチの値は NULL のままとし、表示側は値がある場合のみ出力する。

ALTER TABLE public.kcn_coach_profiles
  ADD COLUMN IF NOT EXISTS coaching_experience_years TEXT,
  ADD COLUMN IF NOT EXISTS qualifications TEXT[],
  ADD COLUMN IF NOT EXISTS qualification_other TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'kcn_coach_profiles_coaching_experience_years_check'
  ) THEN
    ALTER TABLE public.kcn_coach_profiles
      ADD CONSTRAINT kcn_coach_profiles_coaching_experience_years_check
      CHECK (
        coaching_experience_years IS NULL
        OR coaching_experience_years IN (
          '1年未満',
          '1〜3年',
          '3〜5年',
          '5〜10年',
          '10年以上'
        )
      );
  END IF;
END
$$;
