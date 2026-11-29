-- コーチ登録申請番号の月次連番化 (task-20261129-009)
-- 形式: KCN-C-YYYYMM-XXXX（例: KCN-C-202611-0001）
-- ※ 既存レコードの application_number は NULL のままとし、過去に発行済みの番号（KCN-C-XXXXXXXX）は変更しない。

-- 1. kcn_coach_profiles に申請番号カラムを追加（既存行は NULL 許容）
ALTER TABLE public.kcn_coach_profiles
  ADD COLUMN IF NOT EXISTS application_number TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_kcn_coach_profiles_application_number
  ON public.kcn_coach_profiles (application_number)
  WHERE application_number IS NOT NULL;

-- 2. 月次連番カウンターテーブル（再申請・同時申請でも一意な連番を保証）
CREATE TABLE IF NOT EXISTS public.kcn_coach_application_sequences (
  year_month TEXT PRIMARY KEY,
  last_seq INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.kcn_coach_application_sequences ENABLE ROW LEVEL SECURITY;

-- 3. 次の申請番号を原子的に採番する RPC 関数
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

  -- 同月の既存連番レコードがある場合はその最大値を下回らないよう初期化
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
  INTO v_existing_max
  FROM public.kcn_coach_profiles
  WHERE application_number LIKE ('KCN-C-' || v_ym || '-%');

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
