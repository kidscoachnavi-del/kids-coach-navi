-- ACT-01: Supabase 本番 RLS 抜本是正・直接書込遮断・予約一意制約追加
-- 方針:
-- 1. public.sns_benchmark_accounts の RLS を有効化（service_role 専用とし Critical 警告を解消）
-- 2. kcn_coach_profiles の FOR ALL ポリシー（kcn_coach_self_upsert）を削除し、本人による review_status / connect_status 改ざんを防止
-- 3. kcn_users の直接 UPDATE ポリシー（kcn_users_self_update）を削除し、本人による role 昇格を防止（全書込は Server API + service_role 統一）
-- 4. kcn_services / kcn_service_slots / kcn_chat_messages のクライアント直接書込ポリシーを削除（SELECT のみ維持）
-- 5. kcn_bookings に有効予約（cancelled 以外）の slot_id 部分一意制約を追加し二重予約を DB レベルで防止
-- 6. 残存 SELECT ポリシーを (SELECT auth.uid()) 形式に最適化

-- 1. sns_benchmark_accounts RLS 有効化（Critical 解消）
ALTER TABLE public.sns_benchmark_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "sns_benchmark_accounts_service_only" ON public.sns_benchmark_accounts;
CREATE POLICY "sns_benchmark_accounts_service_only" ON public.sns_benchmark_accounts
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- 2. kcn_coach_profiles: FOR ALL 削除（SELECT のみ維持）
DROP POLICY IF EXISTS "kcn_coach_self_upsert" ON public.kcn_coach_profiles;

DROP POLICY IF EXISTS "kcn_coach_public_select" ON public.kcn_coach_profiles;
CREATE POLICY "kcn_coach_public_select" ON public.kcn_coach_profiles
  FOR SELECT USING (review_status = 'approved' OR (SELECT auth.uid()) = id);

-- 3. kcn_users: 直接 UPDATE 削除（SELECT のみ維持）
DROP POLICY IF EXISTS "kcn_users_self_update" ON public.kcn_users;

DROP POLICY IF EXISTS "kcn_users_self_select" ON public.kcn_users;
CREATE POLICY "kcn_users_self_select" ON public.kcn_users
  FOR SELECT USING ((SELECT auth.uid()) = id);

-- 4. kcn_services / kcn_service_slots / kcn_chat_messages: 直接書込ポリシー削除（SELECT のみ維持）
DROP POLICY IF EXISTS "kcn_services_coach_manage" ON public.kcn_services;

DROP POLICY IF EXISTS "kcn_slots_coach_manage" ON public.kcn_service_slots;
DROP POLICY IF EXISTS "kcn_slots_coach_insert" ON public.kcn_service_slots;
DROP POLICY IF EXISTS "kcn_slots_coach_update" ON public.kcn_service_slots;
DROP POLICY IF EXISTS "kcn_slots_coach_select_delete" ON public.kcn_service_slots;

DROP POLICY IF EXISTS "kcn_messages_party_insert" ON public.kcn_chat_messages;

-- 5. kcn_bookings: 有効予約の slot_id 部分一意制約（二重予約の DB レベル防止）
CREATE UNIQUE INDEX IF NOT EXISTS idx_kcn_bookings_active_slot_unique
  ON public.kcn_bookings (slot_id)
  WHERE slot_id IS NOT NULL
    AND status IN ('pending', 'confirmed', 'completion_reported', 'completed');

-- 6. 採番 RPC の anon / authenticated 直接実行権限を剥奪（WARN 2件解消）
REVOKE ALL ON FUNCTION public.next_kcn_coach_application_number(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_kcn_coach_application_number(TEXT) TO service_role;
