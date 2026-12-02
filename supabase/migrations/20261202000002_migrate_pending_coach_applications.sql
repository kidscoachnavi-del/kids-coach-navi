-- 既存の未承認・却下コーチ行を kcn_coach_profiles から kcn_coach_applications へ移行するマイグレーション
-- 前提: 20261202000001_create_coach_applications.sql を先に適用していること
-- 方針:
-- 1. kcn_coach_profiles の review_status IN ('awaiting_photos', 'pending_review', 'rejected') 行を
--    kcn_coach_applications へ冪等に移行する。
-- 2. kcn_coach_photo_tokens（purpose = 'application_followup'）の application_id をバックフィルする。
-- 3. 移行済みかつ業務データ（レッスン・枠・予約・チャット）参照がない未承認行のみを kcn_coach_profiles から削除する。
--    ※ review_status = 'approved' の公開プロフィール行には一切触れない。

BEGIN;

-- 1. 未承認・却下レコードを kcn_coach_applications へ移行（冪等）
INSERT INTO public.kcn_coach_applications (
  coach_id,
  application_number,
  display_name,
  title,
  bio,
  avatar_url,
  compliance_selfie_path,
  selfie_captured_at,
  sport_categories,
  target_areas,
  coaching_experience_years,
  qualifications,
  qualification_other,
  status,
  reviewed_by,
  reviewed_at,
  created_at,
  updated_at
)
SELECT
  cp.id AS coach_id,
  cp.application_number,
  cp.display_name,
  cp.title,
  COALESCE(cp.bio, '') AS bio,
  cp.avatar_url,
  cp.compliance_selfie_path,
  cp.selfie_captured_at,
  COALESCE(cp.sport_categories, '{}') AS sport_categories,
  COALESCE(cp.target_areas, '{}') AS target_areas,
  cp.coaching_experience_years,
  cp.qualifications,
  cp.qualification_other,
  cp.review_status AS status,
  cp.reviewed_by,
  cp.reviewed_at,
  cp.created_at,
  COALESCE(cp.reviewed_at, cp.created_at, NOW()) AS updated_at
FROM public.kcn_coach_profiles cp
WHERE cp.review_status IN ('awaiting_photos', 'pending_review', 'rejected')
  AND NOT EXISTS (
    SELECT 1
    FROM public.kcn_coach_applications ca
    WHERE ca.coach_id = cp.id
      AND (
        (cp.application_number IS NOT NULL AND ca.application_number = cp.application_number)
        OR (ca.status = cp.review_status AND ca.created_at = cp.created_at)
      )
  );

-- 2. フォローアップ用写真提出トークンの application_id をバックフィル
UPDATE public.kcn_coach_photo_tokens t
SET application_id = (
  SELECT ca.id
  FROM public.kcn_coach_applications ca
  WHERE ca.coach_id = t.coach_id
    AND (
      t.application_number IS NULL
      OR ca.application_number = t.application_number
    )
  ORDER BY ca.created_at DESC
  LIMIT 1
)
WHERE t.purpose = 'application_followup'
  AND t.coach_id IS NOT NULL
  AND t.application_id IS NULL;

-- 3. 移行済みかつ業務データの参照がない未承認・却下行のみ kcn_coach_profiles から削除
--    （承認済み review_status = 'approved' の行は対象外）
DELETE FROM public.kcn_coach_profiles cp
WHERE cp.review_status IN ('awaiting_photos', 'pending_review', 'rejected')
  AND EXISTS (
    SELECT 1
    FROM public.kcn_coach_applications ca
    WHERE ca.coach_id = cp.id
  )
  AND NOT EXISTS (SELECT 1 FROM public.kcn_services s WHERE s.coach_id = cp.id)
  AND NOT EXISTS (SELECT 1 FROM public.kcn_service_slots sl WHERE sl.coach_id = cp.id)
  AND NOT EXISTS (SELECT 1 FROM public.kcn_bookings b WHERE b.coach_id = cp.id)
  AND NOT EXISTS (SELECT 1 FROM public.kcn_chat_rooms r WHERE r.coach_id = cp.id);

COMMIT;
