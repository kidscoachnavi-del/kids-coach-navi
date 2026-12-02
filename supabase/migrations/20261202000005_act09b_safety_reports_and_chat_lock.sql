-- ACT-09b: 安全通報テーブル（kcn_safety_reports）作成・チャット一時停止カラム追加・直接削除RLS遮断
-- 方針:
-- 1. public.kcn_safety_reports を新設し、RLS有効化（当事者本人の自分の通報閲覧のみSELECT許可、書込は全てServer API + service_role）
-- 2. public.kcn_chat_rooms に一時停止管理カラム（is_suspended / suspended_at / suspended_reason / suspended_report_id）を追加
-- 3. 通報停止中・証拠保全中の不正削除を防止するため、kcn_chat_rooms のクライアント直接UPDATEポリシー（kcn_rooms_safe_delete_update）を削除し、Server API経由に統一

-- 1. 安全通報テーブル作成
CREATE TABLE IF NOT EXISTS public.kcn_safety_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.kcn_chat_rooms(id) ON DELETE CASCADE,
  booking_id UUID REFERENCES public.kcn_bookings(id) ON DELETE SET NULL,
  reporter_id UUID NOT NULL REFERENCES public.kcn_users(id) ON DELETE CASCADE,
  reporter_role TEXT NOT NULL CHECK (reporter_role IN ('parent', 'coach')),
  reported_user_id UUID NOT NULL REFERENCES public.kcn_users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (
    category IN (
      'external_contact',
      'safety_rule_violation',
      'inappropriate_behavior',
      'no_show_or_trouble',
      'other'
    )
  ),
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'investigating', 'resolved', 'dismissed')
  ),
  admin_note TEXT,
  resolved_by UUID REFERENCES public.kcn_users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. インデックス作成
CREATE INDEX IF NOT EXISTS idx_kcn_safety_reports_room_status
  ON public.kcn_safety_reports (room_id, status);

CREATE INDEX IF NOT EXISTS idx_kcn_safety_reports_status_created
  ON public.kcn_safety_reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_kcn_safety_reports_reporter
  ON public.kcn_safety_reports (reporter_id, created_at DESC);

-- 3. RLS有効化＋ポリシー設定（閲覧は通報者本人のみ、書込・更新・削除はservice_roleのみ）
ALTER TABLE public.kcn_safety_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "kcn_safety_reports_self_select" ON public.kcn_safety_reports;
CREATE POLICY "kcn_safety_reports_self_select" ON public.kcn_safety_reports
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = reporter_id);

-- 4. kcn_chat_rooms への一時停止カラム追加（冪等）
ALTER TABLE public.kcn_chat_rooms
  ADD COLUMN IF NOT EXISTS is_suspended BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.kcn_chat_rooms
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ;

ALTER TABLE public.kcn_chat_rooms
  ADD COLUMN IF NOT EXISTS suspended_reason TEXT;

ALTER TABLE public.kcn_chat_rooms
  ADD COLUMN IF NOT EXISTS suspended_report_id UUID REFERENCES public.kcn_safety_reports(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_kcn_chat_rooms_suspended
  ON public.kcn_chat_rooms (is_suspended)
  WHERE is_suspended = true;

-- 5. kcn_chat_rooms のクライアント直接削除UPDATEポリシーを削除（Server API + service_role統一）
DROP POLICY IF EXISTS "kcn_rooms_safe_delete_update" ON public.kcn_chat_rooms;
