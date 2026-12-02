-- Stripe Connect コーチ報酬自動送金・返金Reversal連携マイグレーション (task-20261130-002)
-- 決定事項:
-- 1. プロフィール公開は review_status = 'approved' 時点（変更なし）
--    空き枠の公開と予約の確定は connect_status = 'active' を条件とする
-- 2. レッスン完了報告と同時に Stripe Transfer を作成し、stripe_transfer_id 等を記録
-- 3. 送金後の返金で Transfer Reversal が失敗した場合は reversal_manual_required = TRUE で管理画面に要手動対応表示

-- ============================================================================
-- 1. kcn_coach_profiles: stripe_account_id (UNIQUE, NULLABLE) & connect_status 追加
-- ============================================================================
ALTER TABLE public.kcn_coach_profiles
  ADD COLUMN IF NOT EXISTS stripe_account_id TEXT;

-- 空文字が入っている既存行があれば NULL に正規化してから UNIQUE 制約を付与
UPDATE public.kcn_coach_profiles
SET stripe_account_id = NULL
WHERE stripe_account_id IS NOT NULL AND BTRIM(stripe_account_id) = '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.kcn_coach_profiles'::regclass
      AND conname = 'kcn_coach_profiles_stripe_account_id_key'
  ) THEN
    ALTER TABLE public.kcn_coach_profiles
      ADD CONSTRAINT kcn_coach_profiles_stripe_account_id_key UNIQUE (stripe_account_id);
  END IF;
END
$$;

ALTER TABLE public.kcn_coach_profiles
  ADD COLUMN IF NOT EXISTS connect_status TEXT NOT NULL DEFAULT 'not_started';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.kcn_coach_profiles'::regclass
      AND conname = 'kcn_coach_profiles_connect_status_check'
  ) THEN
    ALTER TABLE public.kcn_coach_profiles
      ADD CONSTRAINT kcn_coach_profiles_connect_status_check
      CHECK (connect_status IN ('not_started', 'onboarding', 'active', 'restricted'));
  END IF;
END
$$;

-- 既存行のバックフィル（stripe_account_id と stripe_payouts_enabled から初期状態を整合）
UPDATE public.kcn_coach_profiles
SET connect_status = CASE
  WHEN stripe_account_id IS NULL THEN 'not_started'
  WHEN stripe_payouts_enabled = TRUE THEN 'active'
  ELSE 'onboarding'
END
WHERE connect_status = 'not_started'
  AND stripe_account_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_kcn_coach_profiles_connect_status
  ON public.kcn_coach_profiles (connect_status)
  WHERE review_status = 'approved';

-- ============================================================================
-- 2. kcn_bookings: 送金日時・送金エラー・支払い方式・Reversal要対応・返金記録カラム追加
-- ============================================================================
UPDATE public.kcn_bookings
SET stripe_transfer_id = NULL
WHERE stripe_transfer_id IS NOT NULL AND BTRIM(stripe_transfer_id) = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_kcn_bookings_stripe_transfer_id
  ON public.kcn_bookings (stripe_transfer_id)
  WHERE stripe_transfer_id IS NOT NULL;

ALTER TABLE public.kcn_bookings
  ADD COLUMN IF NOT EXISTS transfer_created_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS transfer_attempted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS transfer_error TEXT,
  ADD COLUMN IF NOT EXISTS payout_method TEXT,
  ADD COLUMN IF NOT EXISTS stripe_transfer_reversal_id TEXT,
  ADD COLUMN IF NOT EXISTS reversal_manual_required BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS reversal_error TEXT,
  ADD COLUMN IF NOT EXISTS stripe_refund_id TEXT,
  ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.kcn_bookings'::regclass
      AND conname = 'kcn_bookings_payout_method_check'
  ) THEN
    ALTER TABLE public.kcn_bookings
      ADD CONSTRAINT kcn_bookings_payout_method_check
      CHECK (payout_method IS NULL OR payout_method IN ('stripe_connect', 'manual_bank'));
  END IF;
END
$$;

-- 既存の送金済み行がある場合の整合補完
UPDATE public.kcn_bookings
SET payout_method = 'stripe_connect'
WHERE stripe_transfer_id IS NOT NULL
  AND payout_method IS NULL;

CREATE INDEX IF NOT EXISTS idx_kcn_bookings_transfer_failed
  ON public.kcn_bookings (created_at DESC)
  WHERE transfer_error IS NOT NULL AND stripe_transfer_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_kcn_bookings_reversal_manual_required
  ON public.kcn_bookings (created_at DESC)
  WHERE reversal_manual_required = TRUE;

-- ============================================================================
-- 3. RLS ポリシー更新: 空き枠の公開・登録は connect_status = 'active' を条件化
--    （※ kcn_coach_profiles の公開閲覧ポリシー review_status = 'approved' は維持）
-- ============================================================================
DROP POLICY IF EXISTS "kcn_slots_public_select" ON public.kcn_service_slots;
CREATE POLICY "kcn_slots_public_select" ON public.kcn_service_slots
  FOR SELECT USING (
    auth.uid() = coach_id
    OR EXISTS (
      SELECT 1 FROM public.kcn_coach_profiles cp
      WHERE cp.id = coach_id
        AND cp.review_status = 'approved'
        AND cp.connect_status = 'active'
    )
  );

DROP POLICY IF EXISTS "kcn_slots_coach_manage" ON public.kcn_service_slots;
DROP POLICY IF EXISTS "kcn_slots_coach_select_delete" ON public.kcn_service_slots;
DROP POLICY IF EXISTS "kcn_slots_coach_insert" ON public.kcn_service_slots;
DROP POLICY IF EXISTS "kcn_slots_coach_update" ON public.kcn_service_slots;

CREATE POLICY "kcn_slots_coach_select_delete" ON public.kcn_service_slots
  FOR DELETE USING (auth.uid() = coach_id AND is_booked = FALSE);

CREATE POLICY "kcn_slots_coach_insert" ON public.kcn_service_slots
  FOR INSERT WITH CHECK (
    auth.uid() = coach_id
    AND EXISTS (
      SELECT 1 FROM public.kcn_coach_profiles cp
      WHERE cp.id = coach_id
        AND cp.review_status = 'approved'
        AND cp.connect_status = 'active'
    )
  );

CREATE POLICY "kcn_slots_coach_update" ON public.kcn_service_slots
  FOR UPDATE USING (auth.uid() = coach_id)
  WITH CHECK (
    auth.uid() = coach_id
    AND EXISTS (
      SELECT 1 FROM public.kcn_coach_profiles cp
      WHERE cp.id = coach_id
        AND cp.review_status = 'approved'
        AND cp.connect_status = 'active'
    )
  );
