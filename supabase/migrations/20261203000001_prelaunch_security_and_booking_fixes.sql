-- サービス開始前 セキュリティ強化・予約枠ロック解消マイグレーション
-- 目的:
-- 1. kcn_bookings の slot_id 部分一意制約から 'pending' を除外し、決済途中離脱による予約枠の永久ロックを解消する
--    （確定系ステータス confirmed / completion_reported / completed の二重予約は引き続きDBレベルで厳格防止）
-- 2. kcn_coach_profiles の公開 SELECT ポリシー（kcn_coach_public_select）を削除し、本人確認セルフィー等の非公開カラム漏洩を遮断する
--    （公開プロフィール参照は Server 側 service_role 経由のみとし、本人参照用ポリシー＋機密カラム REVOKE を適用）
-- 3. kcn_demand_requests の anon/authenticated 直接 INSERT ポリシーを削除し、レート制限・検証付き Server API 経由に統一する

-- ============================================================================
-- 1. kcn_bookings: 確定系ステータスのみに対する slot_id 部分一意制約へ再作成
-- ============================================================================
DROP INDEX IF EXISTS public.idx_kcn_bookings_active_slot_unique;

CREATE UNIQUE INDEX IF NOT EXISTS idx_kcn_bookings_active_slot_unique
  ON public.kcn_bookings (slot_id)
  WHERE slot_id IS NOT NULL
    AND status IN ('confirmed', 'completion_reported', 'completed');

-- 期限切れ pending 予約の検索・自動キャンセルを高速化する部分インデックス
CREATE INDEX IF NOT EXISTS idx_kcn_bookings_pending_slot_created
  ON public.kcn_bookings (slot_id, created_at)
  WHERE status = 'pending';

-- ============================================================================
-- 2. kcn_coach_profiles: 公開 SELECT ポリシー削除 ＋ テーブル単位 SELECT 権限剥奪
-- ============================================================================
DROP POLICY IF EXISTS "kcn_coach_public_select" ON public.kcn_coach_profiles;

DROP POLICY IF EXISTS "kcn_coach_self_select" ON public.kcn_coach_profiles;
CREATE POLICY "kcn_coach_self_select" ON public.kcn_coach_profiles
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = id);

-- PostgreSQL 仕様上、テーブル単位の SELECT 権限を保有している場合は列単位 REVOKE が無効になるため、
-- 先にテーブル単位の SELECT 権限を anon / authenticated から全面剥奪する。
-- （※ アプリ側のプロフィール参照はすべてサーバー側 service_role 経由で実施）
REVOKE SELECT ON public.kcn_coach_profiles FROM anon, authenticated;

-- ============================================================================
-- 3. kcn_demand_requests: クライアント直接 INSERT ポリシー削除（Server API 経由統一）
-- ============================================================================
DROP POLICY IF EXISTS "kcn_demand_insert_public" ON public.kcn_demand_requests;
