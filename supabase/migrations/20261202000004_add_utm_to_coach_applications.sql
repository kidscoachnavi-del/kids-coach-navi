-- ACT-09a: kcn_coach_applications への流入経路（UTM）カラム追加および採番 RPC 権限整理
ALTER TABLE public.kcn_coach_applications
  ADD COLUMN IF NOT EXISTS utm_source TEXT,
  ADD COLUMN IF NOT EXISTS utm_medium TEXT,
  ADD COLUMN IF NOT EXISTS utm_campaign TEXT;

CREATE INDEX IF NOT EXISTS idx_kcn_coach_applications_utm_source
  ON public.kcn_coach_applications (utm_source)
  WHERE utm_source IS NOT NULL;

-- 採番 RPC の anon / authenticated 直接実行権限を剥奪（WARN 2件解消）
REVOKE ALL ON FUNCTION public.next_kcn_coach_application_number(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_kcn_coach_application_number(TEXT) TO service_role;
