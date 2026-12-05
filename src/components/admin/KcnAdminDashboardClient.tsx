'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { formatCoachQualifications } from '@/lib/kcn-coach-qualifications';
import { getSafetyReportCategoryLabel } from '@/lib/kcn-chat-safety';
import type { CoachApplicationStatus, CoachConnectStatus } from '@/types/kids-coach-db';
import {
  Users,
  CalendarCheck2,
  ShieldCheck,
  ShieldAlert,
  Flag,
  Sparkles,
  Search,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  ExternalLink,
  Wallet,
  ZoomIn,
  X,
  AlertTriangle,
  RotateCcw,
} from 'lucide-react';

type TabKey = 'parents' | 'bookings' | 'coaches' | 'safety_reports' | 'demands';
type BookingFilterKey = 'all' | 'transfer_failed' | 'reversal_manual' | 'manual_payout';

interface KcnSummary {
  totalSales: number;
  totalPlatformFee: number;
  totalBookings: number;
  activeBookingsCount: number;
  parentCount: number;
  coachCount: number;
  applicationCount?: number;
  pendingReviewCount: number;
  awaitingPhotosCount?: number;
  demandCount: number;
  failedTransferCount?: number;
  reversalManualRequiredCount?: number;
  manualPayoutCount?: number;
  openSafetyReportCount?: number;
  suspendedRoomCount?: number;
}

interface KcnParent {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  membership_number: string | null;
  stripe_customer_id: string | null;
  created_at: string;
  booking_count: number;
  paid_total: number;
}

interface KcnCoach {
  id: string;
  display_name: string;
  title: string;
  bio: string;
  avatar_url: string | null;
  compliance_selfie_path: string | null;
  has_avatar?: boolean;
  has_compliance_selfie?: boolean;
  selfie_captured_at: string | null;
  sport_categories: string[];
  target_areas: string[];
  review_status: 'awaiting_photos' | 'pending_review' | 'approved' | 'rejected';
  stripe_account_id: string | null;
  stripe_payouts_enabled: boolean;
  connect_status?: CoachConnectStatus;
  is_manual_payout_coach?: boolean;
  failed_transfer_count?: number;
  reversal_manual_required_count?: number;
  manual_payout_booking_count?: number;
  application_number?: string | null;
  coaching_experience_years?: string | null;
  qualifications?: string[] | null;
  qualification_other?: string | null;
  created_at: string;
}

interface KcnCoachApplication {
  id: string;
  coach_id: string;
  application_number?: string | null;
  display_name: string;
  title: string;
  bio: string;
  avatar_url: string | null;
  compliance_selfie_path: string | null;
  has_avatar?: boolean;
  has_compliance_selfie?: boolean;
  selfie_captured_at: string | null;
  sport_categories: string[];
  target_areas: string[];
  coaching_experience_years?: string | null;
  qualifications?: string[] | null;
  qualification_other?: string | null;
  status: CoachApplicationStatus;
  rejection_reason?: string | null;
  coach_email?: string;
  has_published_profile?: boolean;
  published_connect_status?: CoachConnectStatus;
  stripe_account_id?: string | null;
  created_at: string;
  updated_at?: string;
}

interface KcnBooking {
  id: string;
  service_title: string;
  parent_name: string;
  parent_email: string;
  membership_number: string;
  coach_id: string;
  coach_name: string;
  coach_stripe_account_id?: string | null;
  coach_connect_status?: CoachConnectStatus;
  student_name: string;
  student_age: string;
  status: string;
  total_amount: number;
  platform_fee: number;
  coach_payout: number;
  stripe_payment_intent_id?: string | null;
  stripe_transfer_id?: string | null;
  transfer_created_at?: string | null;
  transfer_error?: string | null;
  payout_method?: 'stripe_connect' | 'manual_bank' | null;
  stripe_transfer_reversal_id?: string | null;
  reversal_manual_required?: boolean;
  reversal_error?: string | null;
  stripe_refund_id?: string | null;
  refunded_at?: string | null;
  slot_start_time?: string | null;
  slot_end_time?: string | null;
  is_transfer_failed?: boolean;
  is_manual_payout_target?: boolean;
  created_at: string;
}

interface KcnDemand {
  id: string;
  sport_name: string;
  area_name: string;
  note: string | null;
  contact_email: string | null;
  created_at: string;
}

type SafetyReportStatus = 'open' | 'investigating' | 'resolved' | 'dismissed';

interface KcnSafetyReport {
  id: string;
  room_id: string;
  booking_id: string | null;
  related_booking_id?: string | null;
  reporter_id: string;
  reporter_role: 'parent' | 'coach';
  reported_user_id: string;
  category: string;
  details: string;
  status: SafetyReportStatus;
  admin_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  reporter_name?: string;
  reported_user_name?: string;
  room_is_suspended?: boolean;
  room_suspended_reason?: string | null;
  room_suspended_at?: string | null;
}

const SAFETY_REPORT_STATUS_BADGE: Record<
  SafetyReportStatus,
  { label: string; className: string }
> = {
  open: {
    label: '未対応（新規通報）',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  investigating: {
    label: '調査中',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  resolved: {
    label: '対応完了',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  dismissed: {
    label: '却下・問題なし',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  pending: { label: '決済待ち', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  confirmed: { label: '予約確定', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  completion_reported: { label: '完了報告済', className: 'bg-sky-50 text-sky-700 border-sky-200' },
  completed: { label: '完了', className: 'bg-slate-100 text-slate-700 border-slate-200' },
  cancelled: { label: 'キャンセル・返金済', className: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const REVIEW_BADGE: Record<string, { label: string; className: string }> = {
  draft: { label: '下書き', className: 'bg-slate-100 text-slate-600 border-slate-200' },
  awaiting_photos: { label: '写真待ち', className: 'bg-sky-50 text-sky-700 border-sky-200' },
  pending_review: { label: '目視審査待ち', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  approved: { label: '承認済（公開反映済）', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  rejected: { label: '却下', className: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const CONNECT_BADGE: Record<CoachConnectStatus, { label: string; className: string }> = {
  not_started: {
    label: 'Connect: 未登録',
    className: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  onboarding: {
    label: 'Connect: 手続き中',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  active: {
    label: 'Connect: 有効',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  restricted: {
    label: 'Connect: 要対応',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};

const APPLICATION_SORT_ORDER: Record<CoachApplicationStatus, number> = {
  pending_review: 0,
  awaiting_photos: 1,
  rejected: 2,
  approved: 3,
  draft: 4,
};

function hasAvatarPhoto(app: {
  avatar_url: string | null;
  has_avatar?: boolean;
}): boolean {
  return Boolean(app.has_avatar) || Boolean(app.avatar_url?.trim());
}

function hasSelfiePhoto(app: {
  compliance_selfie_path: string | null;
  has_compliance_selfie?: boolean;
}): boolean {
  return (
    Boolean(app.has_compliance_selfie) ||
    Boolean(app.compliance_selfie_path?.trim())
  );
}

function hasBothApplicationPhotos(app: {
  avatar_url: string | null;
  compliance_selfie_path: string | null;
  has_avatar?: boolean;
  has_compliance_selfie?: boolean;
}): boolean {
  return hasAvatarPhoto(app) && hasSelfiePhoto(app);
}

function formatLessonSlotJst(
  startIso?: string | null,
  endIso?: string | null
): string {
  if (!startIso) return '日時未設定';
  const startDate = new Date(startIso);
  if (Number.isNaN(startDate.getTime())) return startIso;
  const datePart = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(startDate);
  const timeFmt = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const startTime = timeFmt.format(startDate);
  if (endIso) {
    const endDate = new Date(endIso);
    if (!Number.isNaN(endDate.getTime())) {
      return `${datePart} ${startTime}〜${timeFmt.format(endDate)}`;
    }
  }
  return `${datePart} ${startTime}`;
}

function canApproveApplication(app: KcnCoachApplication): boolean {
  return (
    app.status !== 'approved' &&
    app.status !== 'awaiting_photos' &&
    app.status !== 'draft' &&
    hasBothApplicationPhotos(app)
  );
}

function getCoachConnectStatus(coach: KcnCoach): CoachConnectStatus {
  if (!coach.stripe_account_id || !coach.stripe_account_id.trim()) return 'not_started';
  if (
    coach.connect_status === 'onboarding' ||
    coach.connect_status === 'active' ||
    coach.connect_status === 'restricted'
  ) {
    return coach.connect_status;
  }
  return coach.stripe_payouts_enabled ? 'active' : 'onboarding';
}

export default function KcnAdminDashboardClient() {
  const [activeTab, setActiveTab] = useState<TabKey>('parents');
  const [bookingFilter, setBookingFilter] = useState<BookingFilterKey>('all');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [updatingApplicationId, setUpdatingApplicationId] = useState<string | null>(null);
  const [reissuingPhotoAppId, setReissuingPhotoAppId] = useState<string | null>(null);
  const [togglingCoachId, setTogglingCoachId] = useState<string | null>(null);
  const [actingBookingId, setActingBookingId] = useState<string | null>(null);
  const [previewApplication, setPreviewApplication] = useState<KcnCoachApplication | null>(null);
  const [previewOnTop, setPreviewOnTop] = useState(false);
  const [photoCache, setPhotoCache] = useState<
    Record<string, { avatar_url: string | null; compliance_selfie_path: string | null }>
  >({});
  const [loadingPhotoId, setLoadingPhotoId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    application: KcnCoachApplication;
    action: 'approve' | 'reject';
  } | null>(null);
  const [photoCompareChecked, setPhotoCompareChecked] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  // 返金確認モーダル状態
  const [refundTarget, setRefundTarget] = useState<KcnBooking | null>(null);
  const [refundReason, setRefundReason] = useState('');

  useEffect(() => {
    if (!previewApplication && !confirmAction && !refundTarget) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (refundTarget && actingBookingId !== refundTarget.id) {
        setRefundTarget(null);
        setRefundReason('');
        return;
      }
      if (previewApplication && previewOnTop) {
        setPreviewApplication(null);
        setPreviewOnTop(false);
        return;
      }
      if (confirmAction) {
        if (updatingApplicationId !== confirmAction.application.id) {
          setConfirmAction(null);
          setPhotoCompareChecked(false);
          setRejectReason('');
        }
        return;
      }
      if (previewApplication) {
        setPreviewApplication(null);
        setPreviewOnTop(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    previewApplication,
    previewOnTop,
    confirmAction,
    updatingApplicationId,
    refundTarget,
    actingBookingId,
  ]);

  const [summary, setSummary] = useState<KcnSummary>({
    totalSales: 0,
    totalPlatformFee: 0,
    totalBookings: 0,
    activeBookingsCount: 0,
    parentCount: 0,
    coachCount: 0,
    applicationCount: 0,
    pendingReviewCount: 0,
    demandCount: 0,
  });
  const [parents, setParents] = useState<KcnParent[]>([]);
  const [coaches, setCoaches] = useState<KcnCoach[]>([]);
  const [applications, setApplications] = useState<KcnCoachApplication[]>([]);
  const [bookings, setBookings] = useState<KcnBooking[]>([]);
  const [demands, setDemands] = useState<KcnDemand[]>([]);
  const [safetyReports, setSafetyReports] = useState<KcnSafetyReport[]>([]);
  const [actingReportId, setActingReportId] = useState<string | null>(null);
  const [reportAdminNotes, setReportAdminNotes] = useState<Record<string, string>>({});
  const [safetyReportFilter, setSafetyReportFilter] = useState<'open' | 'all'>('open');

  const loadData = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/kcn', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || 'データの取得に失敗しました。');
        setLoading(false);
        return;
      }
      setSummary(data.summary);
      setParents(data.parents || []);
      setCoaches(data.coaches || []);
      setApplications(data.applications || []);
      setBookings(data.bookings || []);
      setDemands(data.demands || []);
      setSafetyReports(data.safetyReports || []);
    } catch {
      setErrorMsg('通信エラーが発生しました。');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  /** 拡大比較モーダルを開き、未取得のBase64写真をオンデマンド取得する */
  const openPreviewModal = async (
    application: KcnCoachApplication,
    onTop = false
  ) => {
    setPreviewApplication(application);
    setPreviewOnTop(onTop);

    const needsFetch =
      !photoCache[application.id] &&
      (hasAvatarPhoto(application) || hasSelfiePhoto(application));
    if (!needsFetch) return;

    setLoadingPhotoId(application.id);
    try {
      const res = await fetch(
        `/api/admin/kcn?photoTarget=application&id=${encodeURIComponent(application.id)}`,
        { cache: 'no-store' }
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setPhotoCache((prev) => ({
          ...prev,
          [application.id]: {
            avatar_url: data.avatar_url || null,
            compliance_selfie_path: data.compliance_selfie_path || null,
          },
        }));
      }
    } catch {
      // 読み込み失敗時はモーダル内で再試行を促す
    } finally {
      setLoadingPhotoId((current) =>
        current === application.id ? null : current
      );
    }
  };

  /** 写真提出待ち（awaiting_photos）申請へワンタイム写真提出リンクを再発行・メール送信する */
  const handleReissuePhotoToken = async (application: KcnCoachApplication) => {
    if (reissuingPhotoAppId) return;
    setReissuingPhotoAppId(application.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/admin/kcn', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reissue_photo_token',
          applicationId: application.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || '写真提出リンクの再発行に失敗しました。');
        return;
      }
      setSuccessMsg(
        data.emailSent
          ? `${application.display_name} コーチへ新しい写真提出リンク（7日間有効）をメール送信しました。`
          : `${application.display_name} コーチの新しい写真提出リンクを発行しました（メール未送信: ${data.photoUploadUrl}）。`
      );
    } catch {
      setErrorMsg('通信エラーが発生しました。');
    } finally {
      setReissuingPhotoAppId(null);
    }
  };

  /** 公開済みコーチの公開／一時停止を切り替える */
  const handleToggleCoachPublish = async (coach: KcnCoach) => {
    if (togglingCoachId) return;
    const isCurrentlyPublished = coach.review_status === 'approved';
    const nextPublish = !isCurrentlyPublished;
    const confirmText = nextPublish
      ? `${coach.display_name} コーチの公開を再開しますか？`
      : `${coach.display_name} コーチの公開を一時停止（一覧・予約受付から非公開化）しますか？`;
    if (!window.confirm(confirmText)) return;

    setTogglingCoachId(coach.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/admin/kcn', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'toggle_coach_publish',
          coachId: coach.id,
          publish: nextPublish,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || 'コーチ公開状態の更新に失敗しました。');
        return;
      }
      setSuccessMsg(
        nextPublish
          ? `${coach.display_name} コーチの公開を再開しました。`
          : `${coach.display_name} コーチの公開を一時停止しました。`
      );
      await loadData();
    } catch {
      setErrorMsg('通信エラーが発生しました。');
    } finally {
      setTogglingCoachId(null);
    }
  };

  const openConfirmModal = (
    application: KcnCoachApplication,
    action: 'approve' | 'reject'
  ) => {
    if (action === 'approve' && !canApproveApplication(application)) return;
    setPreviewOnTop(false);
    setPhotoCompareChecked(false);
    setRejectReason('');
    setConfirmAction({ application, action });
  };

  const closeConfirmModal = () => {
    if (confirmAction && updatingApplicationId === confirmAction.application.id) return;
    setConfirmAction(null);
    setPhotoCompareChecked(false);
    setRejectReason('');
  };

  const handleReviewAction = async (
    applicationId: string,
    coachId: string,
    action: 'approve' | 'reject',
    reason?: string
  ): Promise<boolean> => {
    setUpdatingApplicationId(applicationId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const trimmedReason = reason?.trim() || '';
      const res = await fetch('/api/admin/kcn', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationId,
          coachId,
          action,
          ...(action === 'reject' && trimmedReason ? { reason: trimmedReason } : {}),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setErrorMsg(data?.error || '審査ステータスの更新に失敗しました。');
        return false;
      }
      setSuccessMsg(
        action === 'approve'
          ? '申請を承認し、公開プロフィールへ反映しました。'
          : '申請を却下しました（公開プロフィールがある場合は維持されます）。'
      );
      await loadData();
      return true;
    } catch {
      setErrorMsg('通信エラーが発生しました。');
      return false;
    } finally {
      setUpdatingApplicationId(null);
    }
  };

  const handleConfirmReviewAction = async () => {
    if (!confirmAction) return;
    if (
      confirmAction.action === 'approve' &&
      (!photoCompareChecked || !canApproveApplication(confirmAction.application))
    ) {
      return;
    }
    const targetApplicationId = confirmAction.application.id;
    const targetCoachId = confirmAction.application.coach_id;
    const ok = await handleReviewAction(
      targetApplicationId,
      targetCoachId,
      confirmAction.action,
      confirmAction.action === 'reject' ? rejectReason : undefined
    );
    if (ok) {
      setConfirmAction(null);
      setPhotoCompareChecked(false);
      setRejectReason('');
      if (previewApplication?.id === targetApplicationId) {
        setPreviewApplication(null);
        setPreviewOnTop(false);
      }
    }
  };

  /** 送金失敗予約の Stripe Transfer 再実行 */
  const handleRetryTransfer = async (bookingId: string) => {
    if (actingBookingId) return;
    setActingBookingId(bookingId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(
        `/api/admin/kcn/bookings/${encodeURIComponent(bookingId)}/retry-transfer`,
        { method: 'POST' }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || '送金の再実行に失敗しました。');
        await loadData();
        return;
      }
      setSuccessMsg(
        `予約 ${bookingId.slice(0, 8)}... の Stripe Transfer を作成しました（${data.stripeTransferId || '完了'}）。`
      );
      await loadData();
    } catch {
      setErrorMsg('通信エラーが発生しました。');
    } finally {
      setActingBookingId(null);
    }
  };

  /** 返金実行（送金前: Refund、送金後: Reversal -> Refund、Reversal失敗時は返金停止＋要手動対応） */
  const handleExecuteRefund = async () => {
    if (!refundTarget || actingBookingId) return;
    const targetId = refundTarget.id;
    setActingBookingId(targetId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(
        `/api/admin/kcn/bookings/${encodeURIComponent(targetId)}/refund`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: refundReason.trim() }),
        }
      );
      const data = await res.json().catch(() => ({}));
      setRefundTarget(null);
      setRefundReason('');

      if (!res.ok || !data?.ok) {
        setErrorMsg(
          data?.detail
            ? `${data.error}（詳細: ${data.detail}）`
            : data?.error || '返金処理に失敗しました。'
        );
        await loadData();
        return;
      }

      setSuccessMsg(
        data.mode === 'post_transfer_refund'
          ? `送金取消（Reversal: ${data.reversalId}）および保護者への返金（${data.refundId}）が完了しました。`
          : `保護者への返金（${data.refundId}）が完了しました。`
      );
      await loadData();
    } catch {
      setErrorMsg('通信エラーが発生しました。');
    } finally {
      setActingBookingId(null);
    }
  };

  /** Reversal 要手動対応フラグの消込 */
  const handleResolveManualReversal = async (bookingId: string) => {
    if (actingBookingId) return;
    if (
      !window.confirm(
        'この予約の手動対応（Stripe ダッシュボードでの確認・精算調整）が完了したものとしてアラートを解除しますか？'
      )
    ) {
      return;
    }
    setActingBookingId(bookingId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(
        `/api/admin/kcn/bookings/${encodeURIComponent(bookingId)}/refund`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'resolve_manual_reversal' }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || 'アラート解除に失敗しました。');
        return;
      }
      setSuccessMsg('「要手動対応」アラートを完了として解除しました。');
      await loadData();
    } catch {
      setErrorMsg('通信エラーが発生しました。');
    } finally {
      setActingBookingId(null);
    }
  };

  const failedTransferBookings = useMemo(
    () =>
      bookings.filter(
        (b) =>
          b.is_transfer_failed ||
          Boolean(b.transfer_error && !b.stripe_transfer_id && b.status !== 'cancelled')
      ),
    [bookings]
  );

  const reversalManualBookings = useMemo(
    () => bookings.filter((b) => Boolean(b.reversal_manual_required)),
    [bookings]
  );

  const manualPayoutBookings = useMemo(
    () =>
      bookings.filter(
        (b) =>
          b.is_manual_payout_target ||
          ((b.status === 'completed' || b.status === 'completion_reported') &&
            !b.stripe_transfer_id &&
            !b.transfer_error &&
            (b.payout_method === 'manual_bank' || !b.coach_stripe_account_id))
      ),
    [bookings]
  );

  const q = searchQuery.trim().toLowerCase();
  const filteredParents = useMemo(() => {
    if (!q) return parents;
    return parents.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.email || '').toLowerCase().includes(q) ||
        (p.membership_number || '').toLowerCase().includes(q) ||
        (p.phone || '').includes(q)
    );
  }, [parents, q]);

  const filteredBookings = useMemo(() => {
    let base = bookings;
    if (bookingFilter === 'transfer_failed') {
      base = failedTransferBookings;
    } else if (bookingFilter === 'reversal_manual') {
      base = reversalManualBookings;
    } else if (bookingFilter === 'manual_payout') {
      base = manualPayoutBookings;
    }
    if (!q) return base;
    return base.filter(
      (b) =>
        b.id.toLowerCase().includes(q) ||
        b.parent_name.toLowerCase().includes(q) ||
        b.coach_name.toLowerCase().includes(q) ||
        b.service_title.toLowerCase().includes(q) ||
        b.student_name.toLowerCase().includes(q)
    );
  }, [
    bookings,
    bookingFilter,
    failedTransferBookings,
    reversalManualBookings,
    manualPayoutBookings,
    q,
  ]);

  const sortedApplications = useMemo(() => {
    return [...applications].sort((a, b) => {
      const orderA = APPLICATION_SORT_ORDER[a.status] ?? 99;
      const orderB = APPLICATION_SORT_ORDER[b.status] ?? 99;
      return orderA - orderB;
    });
  }, [applications]);

  const awaitingPhotosCount =
    summary.awaitingPhotosCount ??
    applications.filter((a) => a.status === 'awaiting_photos').length;

  const openSafetyReports = useMemo(
    () =>
      safetyReports.filter(
        (r) => r.status === 'open' || r.status === 'investigating'
      ),
    [safetyReports]
  );

  const filteredSafetyReports = useMemo(
    () => (safetyReportFilter === 'open' ? openSafetyReports : safetyReports),
    [safetyReportFilter, openSafetyReports, safetyReports]
  );

  /** 安全通報ステータス更新 ＆ 必要に応じたチャット停止解除 */
  const handleResolveSafetyReport = async (
    reportId: string,
    status: 'investigating' | 'resolved' | 'dismissed',
    unsuspendRoom: boolean
  ) => {
    if (actingReportId) return;
    setActingReportId(reportId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const target = safetyReports.find((r) => r.id === reportId);
      const adminNote = (
        reportAdminNotes[reportId] ??
        target?.admin_note ??
        ''
      ).trim();

      const res = await fetch('/api/admin/kcn', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'resolve_safety_report',
          reportId,
          status,
          adminNote,
          unsuspendRoom,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setErrorMsg(data?.error || '通報ステータスの更新に失敗しました。');
        return;
      }
      if (unsuspendRoom && data.roomUnsuspended) {
        setSuccessMsg('通報対応を更新し、チャットルームの一時停止を解除しました。');
      } else if (unsuspendRoom && data.remainingOpenReports > 0) {
        setSuccessMsg(
          `通報ステータスを更新しました（同一ルームに未処理通報が ${data.remainingOpenReports} 件残っているため、チャット停止は維持されています）。`
        );
      } else {
        setSuccessMsg('安全通報の対応ステータスを更新しました。');
      }
      await loadData();
    } catch {
      setErrorMsg('通信エラーが発生しました。');
    } finally {
      setActingReportId(null);
    }
  };

  return (
    <div className="space-y-6 pb-12 px-4 md:px-0">
      {/* ヘッダー */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold text-[#3E8E84] tracking-wider uppercase">
            KIDS COACH NAVI ADMIN
          </span>
          <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight mt-0.5">
            キッズコーチナビ 顧客・運営管理
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            保護者（顧客）データ・予約決済・Stripe Connect 自動送金・コーチ目視審査・需要リクエストを一元管理します。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/"
            target="_blank"
            className="h-9 px-3.5 rounded-full bg-white border border-slate-200 hover:border-slate-400 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>公開サイトを見る</span>
          </Link>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="h-9 px-4 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>最新化</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
          {successMsg}
        </div>
      )}

      {/* 要対応アラート（安全通報 / 送金失敗 / Transfer Reversal 要手動対応） */}
      {(openSafetyReports.length > 0 ||
        reversalManualBookings.length > 0 ||
        failedTransferBookings.length > 0) && (
        <div className="space-y-3">
          {openSafetyReports.length > 0 && (
            <div className="p-4 sm:p-5 rounded-2xl bg-rose-50 border-2 border-rose-400 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-rose-800 font-black text-xs sm:text-sm">
                  <ShieldAlert className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>
                    【緊急・安全通報】未対応の通報・チャット一時停止が {openSafetyReports.length} 件あります
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('safety_reports');
                    setSafetyReportFilter('open');
                  }}
                  className="text-xs font-bold text-rose-700 underline cursor-pointer"
                >
                  安全通報・停止管理を開く
                </button>
              </div>
              <p className="text-[11px] text-rose-800">
                当事者のチャットルームが一時停止されています。事実確認のうえ、停止解除または対応完了へ更新してください。
              </p>
            </div>
          )}
          {reversalManualBookings.length > 0 && (
            <div className="p-4 sm:p-5 rounded-2xl bg-rose-50 border-2 border-rose-300 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-rose-800 font-black text-xs sm:text-sm">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>
                    【要手動対応】送金後の返金に伴う Transfer Reversal 失敗（{reversalManualBookings.length}件）
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('bookings');
                    setBookingFilter('reversal_manual');
                  }}
                  className="text-xs font-bold text-rose-700 underline cursor-pointer"
                >
                  該当予約を一覧表示
                </button>
              </div>
              <div className="space-y-2">
                {reversalManualBookings.map((b) => (
                  <div
                    key={b.id}
                    className="p-3 rounded-xl bg-white border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-bold text-slate-900">
                        予約ID: <span className="font-mono">{b.id}</span> ／ 担当: {b.coach_name} ／ コーチ報酬: ¥{(b.coach_payout || 0).toLocaleString()}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Transfer ID: <span className="font-mono">{b.stripe_transfer_id || '-'}</span> ／ 状態:{' '}
                        {b.status === 'cancelled'
                          ? 'Stripe側で返金済（プラットフォーム一時負担中）'
                          : '返金停止中（未返金）'}
                      </div>
                      {b.reversal_error && (
                        <div className="text-[11px] text-rose-700 font-medium">
                          エラー詳細: {b.reversal_error}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {b.status !== 'cancelled' && !b.stripe_refund_id && (
                        <button
                          type="button"
                          disabled={actingBookingId === b.id}
                          onClick={() => {
                            setRefundTarget(b);
                            setRefundReason('');
                          }}
                          className="h-8 px-3 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Reversal＋返金を再試行</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={actingBookingId === b.id}
                        onClick={() => handleResolveManualReversal(b.id)}
                        className="h-8 px-3 rounded-full bg-white border border-slate-300 hover:border-slate-500 text-slate-700 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        手動対応済みにする
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {failedTransferBookings.length > 0 && (
            <div className="p-4 sm:p-5 rounded-2xl bg-amber-50 border-2 border-amber-300 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-amber-900 font-black text-xs sm:text-sm">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>
                    【送金失敗アラート】自動 Transfer 未完了の予約があります（{failedTransferBookings.length}件）
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('bookings');
                    setBookingFilter('transfer_failed');
                  }}
                  className="text-xs font-bold text-amber-800 underline cursor-pointer"
                >
                  送金失敗一覧を表示
                </button>
              </div>
              <div className="space-y-2">
                {failedTransferBookings.map((b) => (
                  <div
                    key={b.id}
                    className="p-3 rounded-xl bg-white border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-bold text-slate-900">
                        予約ID: <span className="font-mono">{b.id}</span> ／ 担当: {b.coach_name} ／ 送金額: ¥{(b.coach_payout || 0).toLocaleString()}
                      </div>
                      {b.transfer_error && (
                        <div className="text-[11px] text-amber-800 font-medium">
                          失敗理由: {b.transfer_error}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={actingBookingId === b.id}
                      onClick={() => handleRetryTransfer(b.id)}
                      className="h-8 px-3.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {actingBookingId === b.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3 h-3" />
                      )}
                      <span>送金を再実行</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* KPI カード */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>登録保護者（顧客）数</span>
            <Users className="w-4 h-4 text-[#3E8E84]" />
          </div>
          <p className="text-2xl font-black text-slate-900">{summary.parentCount} 名</p>
          <p className="text-[11px] text-slate-400">全予約件数：{summary.totalBookings} 件</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>総決済額（確定・完了）</span>
            <Wallet className="w-4 h-4 text-[#E3644F]" />
          </div>
          <p className="text-2xl font-black text-slate-900">
            ¥{summary.totalSales.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500 font-bold">
            運営手数料（25%）：¥{summary.totalPlatformFee.toLocaleString()}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>コーチ審査待ち</span>
            <ShieldCheck className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-2xl font-black text-slate-900">
            {summary.pendingReviewCount} 名
          </p>
          <p className="text-[11px] text-slate-400">
            写真待ち：{awaitingPhotosCount} 名 ／ 手動振込完了分：{manualPayoutBookings.length} 件
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>需要リクエスト</span>
            <Sparkles className="w-4 h-4 text-sky-500" />
          </div>
          <p className="text-2xl font-black text-slate-900">{summary.demandCount} 件</p>
          <p className="text-[11px] text-slate-400">種目・エリア希望データ</p>
        </div>
      </div>

      {/* タブ＆検索バー */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { key: 'parents' as TabKey, label: `顧客（保護者）(${parents.length})`, icon: Users },
            {
              key: 'bookings' as TabKey,
              label: `予約・決済・送金 (${bookings.length})`,
              icon: CalendarCheck2,
            },
            {
              key: 'coaches' as TabKey,
              label:
                awaitingPhotosCount > 0
                  ? `コーチ審査・Connect (${summary.pendingReviewCount}件待ち・写真待ち${awaitingPhotosCount}件)`
                  : `コーチ審査・Connect (${summary.pendingReviewCount}件待ち)`,
              icon: ShieldCheck,
            },
            {
              key: 'safety_reports' as TabKey,
              label: `安全通報・停止管理 (${openSafetyReports.length}件未対応)`,
              icon: ShieldAlert,
            },
            { key: 'demands' as TabKey, label: `需要リクエスト (${demands.length})`, icon: Sparkles },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {(activeTab === 'parents' || activeTab === 'bookings') && (
          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="氏名・メール・予約ID・コーチで検索"
              className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 bg-white text-xs font-medium focus:outline-none focus:border-slate-400"
            />
          </div>
        )}
      </div>

      {/* 予約タブ内フィルター */}
      {activeTab === 'bookings' && (
        <div className="flex flex-wrap items-center gap-2">
          {[
            { key: 'all' as BookingFilterKey, label: `すべて (${bookings.length})` },
            {
              key: 'transfer_failed' as BookingFilterKey,
              label: `送金失敗 (${failedTransferBookings.length})`,
            },
            {
              key: 'reversal_manual' as BookingFilterKey,
              label: `Reversal要手動対応 (${reversalManualBookings.length})`,
            },
            {
              key: 'manual_payout' as BookingFilterKey,
              label: `手動支払い対象 (${manualPayoutBookings.length})`,
            },
          ].map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setBookingFilter(f.key)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer border transition-colors ${
                bookingFilter === f.key
                  ? 'bg-[#3E8E84] text-white border-[#3E8E84]'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {/* メインコンテンツ */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 flex items-center justify-center gap-2 text-xs font-bold text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>読み込み中...</span>
        </div>
      ) : activeTab === 'parents' ? (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold">
              <tr>
                <th className="py-3 px-4">お名前</th>
                <th className="py-3 px-4">会員番号</th>
                <th className="py-3 px-4">メールアドレス</th>
                <th className="py-3 px-4">電話番号</th>
                <th className="py-3 px-4">予約数</th>
                <th className="py-3 px-4">累計決済額</th>
                <th className="py-3 px-4">登録日</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredParents.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    該当する顧客データはありません。
                  </td>
                </tr>
              ) : (
                filteredParents.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-bold text-slate-900">{p.name}</td>
                    <td className="py-3 px-4 font-mono text-slate-600">
                      {p.membership_number || '-'}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{p.email}</td>
                    <td className="py-3 px-4 text-slate-600">{p.phone || '-'}</td>
                    <td className="py-3 px-4 font-bold">{p.booking_count} 回</td>
                    <td className="py-3 px-4 font-bold text-[#3E8E84]">
                      ¥{p.paid_total.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-slate-400">
                      {new Date(p.created_at).toLocaleDateString('ja-JP')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : activeTab === 'bookings' ? (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold">
              <tr>
                <th className="py-3 px-4">状態</th>
                <th className="py-3 px-4">保護者 / お子様</th>
                <th className="py-3 px-4">担当コーチ / レッスン</th>
                <th className="py-3 px-4">決済額 / 配分</th>
                <th className="py-3 px-4">送金・返金状況</th>
                <th className="py-3 px-4">実施日時 / 申込日時</th>
                <th className="py-3 px-4">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredBookings.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    該当する予約データはありません。
                  </td>
                </tr>
              ) : (
                filteredBookings.map((b) => {
                  const badge = STATUS_BADGE[b.status] || {
                    label: b.status,
                    className: 'bg-slate-100 text-slate-700 border-slate-200',
                  };
                  const canRefund =
                    Boolean(b.stripe_payment_intent_id) &&
                    b.status !== 'cancelled' &&
                    b.status !== 'pending' &&
                    !b.stripe_refund_id;
                  const isBusy = actingBookingId === b.id;

                  return (
                    <tr key={b.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        <div className="text-[10px] font-mono text-slate-400 mt-1">
                          {b.id.slice(0, 8)}...
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">
                          {b.parent_name}
                          {b.membership_number ? ` (#${b.membership_number})` : ''}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          生徒：{b.student_name}（{b.student_age}）
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-800">{b.coach_name}</div>
                        <div className="text-[11px] text-slate-500 truncate max-w-xs">
                          {b.service_title}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-bold text-slate-900">
                          ¥{(b.total_amount || 0).toLocaleString()}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          手数料 ¥{(b.platform_fee || 0).toLocaleString()} / 報酬 ¥
                          {(b.coach_payout || 0).toLocaleString()}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="space-y-1">
                          {b.reversal_manual_required && (
                            <span className="inline-block px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-bold">
                              Reversal 要手動対応
                            </span>
                          )}
                          {b.stripe_refund_id ? (
                            <div className="text-[11px] text-rose-700 font-bold">
                              返金済 ({b.stripe_refund_id})
                              {b.stripe_transfer_reversal_id && (
                                <span className="block text-[10px] text-slate-500 font-normal">
                                  Reversal: {b.stripe_transfer_reversal_id}
                                </span>
                              )}
                            </div>
                          ) : b.stripe_transfer_id ? (
                            <div className="text-[11px] text-emerald-700 font-bold">
                              Stripe送金済
                              <span className="block font-mono text-[10px] text-slate-500 font-normal">
                                {b.stripe_transfer_id}
                              </span>
                            </div>
                          ) : b.is_transfer_failed || b.transfer_error ? (
                            <div className="text-[11px] text-amber-800 font-bold">
                              送金失敗
                              <span className="block text-[10px] text-amber-700 font-normal max-w-[200px] truncate">
                                {b.transfer_error}
                              </span>
                            </div>
                          ) : b.is_manual_payout_target ? (
                            <span className="inline-block px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                              手動支払い対象（月末締め・翌月10日払）
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">未送金（完了前）</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-bold text-slate-900 text-[11px]">
                          実施: {formatLessonSlotJst(b.slot_start_time, b.slot_end_time)}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          申込: {new Date(b.created_at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(b.is_transfer_failed || (b.transfer_error && !b.stripe_transfer_id)) &&
                            b.status !== 'cancelled' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRetryTransfer(b.id)}
                                className="h-7 px-2.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>再送金</span>
                              </button>
                            )}
                          {canRefund && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRefundTarget(b);
                                setRefundReason('');
                              }}
                              className="h-7 px-2.5 rounded-full bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>返金</span>
                            </button>
                          )}
                          {b.reversal_manual_required && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleResolveManualReversal(b.id)}
                              className="h-7 px-2.5 rounded-full bg-white border border-slate-300 hover:border-slate-500 text-slate-700 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              要対応解除
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : activeTab === 'coaches' ? (
        <div className="space-y-8">
          {/* 1. 審査申請キュー（kcn_coach_applications） */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-black text-slate-900">
                  コーチ登録・再申請 審査キュー（{sortedApplications.length}件）
                </h2>
                <p className="text-[11px] text-slate-500">
                  承認すると公開プロフィールへ反映されます。承認済みコーチの再申請を却下しても、公開中のプロフィール・枠には影響しません。
                </p>
              </div>
            </div>

            {sortedApplications.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-400">
                コーチ登録の申請データはまだありません。
              </div>
            ) : (
              sortedApplications.map((app) => {
                const badge = REVIEW_BADGE[app.status] || REVIEW_BADGE.pending_review;
                const isBusy = updatingApplicationId === app.id;
                const isReapplication = Boolean(
                  app.has_published_profile && app.status !== 'approved'
                );

                return (
                  <div
                    key={app.id}
                    className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="flex flex-col sm:flex-row items-start gap-4">
                      <div className="flex flex-wrap items-start gap-3 shrink-0">
                        {(() => {
                          const cached = photoCache[app.id];
                          const avatarSrc = cached?.avatar_url || app.avatar_url;
                          const selfieSrc =
                            cached?.compliance_selfie_path ||
                            app.compliance_selfie_path;
                          const avatarExists = hasAvatarPhoto(app);
                          const selfieExists = hasSelfiePhoto(app);

                          return (
                            <>
                              <button
                                type="button"
                                onClick={() => openPreviewModal(app)}
                                className="group relative text-left cursor-pointer"
                                title="クリックで拡大表示"
                              >
                                <span className="block text-[10px] font-bold text-slate-500 mb-1">
                                  公開顔写真
                                </span>
                                {avatarSrc ? (
                                  <div className="relative">
                                    <img
                                      src={avatarSrc}
                                      alt="公開顔写真"
                                      className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl object-cover border border-slate-200 group-hover:border-[#3E8E84] transition-colors"
                                    />
                                    <span className="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-full bg-slate-900/75 text-white flex items-center justify-center">
                                      <ZoomIn className="w-3.5 h-3.5" />
                                    </span>
                                  </div>
                                ) : avatarExists ? (
                                  <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl bg-emerald-50 border border-emerald-200 group-hover:border-[#3E8E84] flex flex-col items-center justify-center gap-1 text-[11px] font-bold text-emerald-800 px-2 text-center transition-colors">
                                    <ZoomIn className="w-5 h-5 text-[#3E8E84]" />
                                    <span>顔写真提出済</span>
                                    <span className="text-[10px] font-normal text-emerald-700">
                                      タップで表示
                                    </span>
                                  </div>
                                ) : (
                                  <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl bg-slate-100 flex items-center justify-center text-[11px] text-slate-400">
                                    顔写真なし
                                  </div>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => openPreviewModal(app)}
                                className="group relative text-left cursor-pointer"
                                title="クリックで拡大表示"
                              >
                                <span className="block text-[10px] font-bold text-amber-700 mb-1">
                                  カメラ撮影（本人確認）
                                </span>
                                {selfieSrc ? (
                                  <div className="relative">
                                    <img
                                      src={selfieSrc}
                                      alt="本人確認撮影"
                                      className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl object-cover border-2 border-amber-300 group-hover:border-[#E3644F] transition-colors"
                                    />
                                    <span className="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-full bg-slate-900/75 text-white flex items-center justify-center">
                                      <ZoomIn className="w-3.5 h-3.5" />
                                    </span>
                                  </div>
                                ) : selfieExists ? (
                                  <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl bg-amber-50 border-2 border-amber-300 group-hover:border-[#E3644F] flex flex-col items-center justify-center gap-1 text-[11px] font-bold text-amber-900 px-2 text-center transition-colors">
                                    <ZoomIn className="w-5 h-5 text-amber-700" />
                                    <span>カメラ撮影済</span>
                                    <span className="text-[10px] font-normal text-amber-800">
                                      タップで比較
                                    </span>
                                  </div>
                                ) : (
                                  <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl bg-slate-100 flex items-center justify-center text-[11px] text-slate-400">
                                    撮影なし
                                  </div>
                                )}
                              </button>
                            </>
                          );
                        })()}
                      </div>

                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          {isReapplication && (
                            <span className="px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold">
                              公開中コーチの再申請（却下時も公開維持）
                            </span>
                          )}
                          {app.application_number && (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-mono font-bold text-slate-700">
                              申請番号：{app.application_number}
                            </span>
                          )}
                          <span className="text-sm font-black text-slate-900">
                            {app.display_name}
                          </span>
                          <span className="text-xs text-slate-500">{app.title}</span>
                        </div>
                        <div className="text-[11px] text-slate-600">
                          種目：{(app.sport_categories || []).join('・') || '未設定'} ／ エリア：
                          {(app.target_areas || []).join('・') || '未設定'}
                        </div>
                        {(() => {
                          const quals = formatCoachQualifications(
                            app.qualifications,
                            app.qualification_other
                          );
                          if (!app.coaching_experience_years && quals.length === 0) return null;
                          return (
                            <div className="text-[11px] text-slate-600">
                              {app.coaching_experience_years && (
                                <span>指導経験：{app.coaching_experience_years}</span>
                              )}
                              {app.coaching_experience_years && quals.length > 0 && ' ／ '}
                              {quals.length > 0 && <span>保有資格：{quals.join('・')}</span>}
                            </div>
                          );
                        })()}
                        <div className="text-[11px] text-slate-500">
                          申請日時：{new Date(app.created_at).toLocaleString('ja-JP')}
                          {app.coach_email ? ` ／ ${app.coach_email}` : ''}
                        </div>
                        {app.status === 'rejected' && app.rejection_reason && (
                          <div className="text-[11px] text-rose-700 font-bold">
                            却下理由：{app.rejection_reason}
                          </div>
                        )}
                        {(app.status === 'awaiting_photos' || !hasBothApplicationPhotos(app)) && (
                          <div className="text-[11px] font-bold text-sky-700">
                            ※ 顔写真・カメラ撮影の2点が揃うまで承認できません（写真提出待ち）
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openPreviewModal(app)}
                        className="h-9 px-3.5 rounded-full bg-white border border-slate-200 hover:border-slate-400 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                        <span>写真を拡大比較</span>
                      </button>
                      {app.status === 'awaiting_photos' && (
                        <button
                          type="button"
                          disabled={reissuingPhotoAppId === app.id}
                          onClick={() => handleReissuePhotoToken(app)}
                          className="h-9 px-3.5 rounded-full bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {reissuingPhotoAppId === app.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3.5 h-3.5" />
                          )}
                          <span>写真リンク再発行・送信</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy || !canApproveApplication(app)}
                        title={
                          !hasBothApplicationPhotos(app) || app.status === 'awaiting_photos'
                            ? '顔写真とカメラ撮影が揃うまで承認できません'
                            : undefined
                        }
                        onClick={() => openConfirmModal(app, 'approve')}
                        className="h-9 px-4 rounded-full bg-[#3E8E84] hover:bg-[#32756d] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>承認（公開反映）</span>
                      </button>
                      <button
                        type="button"
                        disabled={
                          isBusy || app.status === 'rejected' || app.status === 'approved'
                        }
                        onClick={() => openConfirmModal(app, 'reject')}
                        className="h-9 px-4 rounded-full bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>却下</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </section>

          {/* 2. 公開中・承認済みコーチ一覧（kcn_coach_profiles） */}
          <section className="space-y-4 pt-4 border-t border-slate-200">
            <div>
              <h2 className="text-sm sm:text-base font-black text-slate-900">
                公開済みコーチ・Stripe Connect 稼働状況（{coaches.length}名）
              </h2>
              <p className="text-[11px] text-slate-500">
                承認フローを通じて公開されたコーチプロフィールと決済・振込連携状況です。
              </p>
            </div>

            {coaches.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-400">
                公開済みのコーチはまだありません。
              </div>
            ) : (
              coaches.map((c) => {
                const connectStatus = getCoachConnectStatus(c);
                const connectBadge = CONNECT_BADGE[connectStatus];
                const isManualCoach = !c.stripe_account_id;
                const isPublished = c.review_status === 'approved';
                const isToggling = togglingCoachId === c.id;

                return (
                  <div
                    key={c.id}
                    className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {isPublished ? (
                          <span className="px-2 py-0.5 rounded-full border text-[10px] font-bold bg-emerald-50 text-emerald-700 border-emerald-200">
                            公開中
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full border text-[10px] font-bold bg-rose-50 text-rose-700 border-rose-200">
                            公開一時停止中
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${connectBadge.className}`}
                        >
                          {connectBadge.label}
                        </span>
                        {isManualCoach && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                            手動支払い対象（口座未連携）
                          </span>
                        )}
                        {(c.failed_transfer_count || 0) > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                            送金失敗 {c.failed_transfer_count}件
                          </span>
                        )}
                        {(c.reversal_manual_required_count || 0) > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-bold">
                            Reversal要対応 {c.reversal_manual_required_count}件
                          </span>
                        )}
                        {c.application_number && (
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-mono font-bold text-slate-700">
                            申請番号：{c.application_number}
                          </span>
                        )}
                        <span className="text-sm font-black text-slate-900">
                          {c.display_name}
                        </span>
                        <span className="text-xs text-slate-500">{c.title}</span>
                      </div>
                      <div className="text-[11px] text-slate-600">
                        種目：{(c.sport_categories || []).join('・') || '未設定'} ／ エリア：
                        {(c.target_areas || []).join('・') || '未設定'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Stripe Connect：{c.stripe_account_id || '未連携（手動銀行振込対象）'} ／ 状態：
                        {connectBadge.label.replace('Connect: ', '')}
                        {(c.manual_payout_booking_count || 0) > 0
                          ? ` ／ 手動振込対象の完了予約：${c.manual_payout_booking_count}件`
                          : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isToggling}
                        onClick={() => handleToggleCoachPublish(c)}
                        className={`h-9 px-3.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                          isPublished
                            ? 'bg-white border border-rose-200 hover:bg-rose-50 text-rose-600'
                            : 'bg-[#3E8E84] hover:bg-[#32756d] text-white'
                        }`}
                      >
                        {isToggling ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isPublished ? (
                          <XCircle className="w-3.5 h-3.5" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>{isPublished ? '公開を一時停止' : '公開を再開する'}</span>
                      </button>
                      {isPublished && connectStatus === 'active' && (
                        <Link
                          href={`/coaches/${c.id}`}
                          target="_blank"
                          className="h-9 px-3.5 rounded-full bg-white border border-slate-200 hover:border-slate-400 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>公開プロフィールを見る</span>
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </section>
        </div>
      ) : activeTab === 'safety_reports' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { key: 'open' as const, label: `未対応・調査中 (${openSafetyReports.length})` },
                { key: 'all' as const, label: `すべての通報 (${safetyReports.length})` },
              ].map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setSafetyReportFilter(f.key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer border transition-colors ${
                    safetyReportFilter === f.key
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] font-bold text-slate-500">
              一時停止中ルーム数：{summary.suspendedRoomCount ?? 0} 件
            </span>
          </div>

          {filteredSafetyReports.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-400">
              該当する安全通報はありません。
            </div>
          ) : (
            <div className="space-y-3">
              {filteredSafetyReports.map((rep) => {
                const statusBadge =
                  SAFETY_REPORT_STATUS_BADGE[rep.status] ||
                  SAFETY_REPORT_STATUS_BADGE.open;
                const isBusy = actingReportId === rep.id;
                const noteValue =
                  reportAdminNotes[rep.id] ?? rep.admin_note ?? '';

                return (
                  <div
                    key={rep.id}
                    className={`bg-white rounded-2xl border p-5 shadow-xs space-y-3 ${
                      rep.status === 'open' || rep.status === 'investigating'
                        ? 'border-rose-300'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${statusBadge.className}`}
                          >
                            <Flag className="w-3 h-3" />
                            <span>{statusBadge.label}</span>
                          </span>
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">
                            {getSafetyReportCategoryLabel(rep.category)}
                          </span>
                          {rep.room_is_suspended ? (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-bold">
                              チャット一時停止中
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                              チャット稼働中（解除済）
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-bold text-slate-900">
                          通報者：{rep.reporter_name || rep.reporter_id}（
                          {rep.reporter_role === 'coach' ? 'コーチ' : '保護者'}） ／ 対象：
                          {rep.reported_user_name || rep.reported_user_id}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          通報ID: {rep.id} ／ ルームID: {rep.room_id}
                          {rep.booking_id ? ` ／ 予約ID: ${rep.booking_id}` : ''} ／ 受付:{' '}
                          {new Date(rep.created_at).toLocaleString('ja-JP')}
                        </div>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                      {rep.details}
                    </div>

                    <div className="space-y-2">
                      <label
                        htmlFor={`report-note-${rep.id}`}
                        className="block text-[11px] font-bold text-slate-600"
                      >
                        運営確認メモ（任意）
                      </label>
                      <input
                        id={`report-note-${rep.id}`}
                        type="text"
                        value={noteValue}
                        disabled={isBusy}
                        onChange={(e) =>
                          setReportAdminNotes((prev) => ({
                            ...prev,
                            [rep.id]: e.target.value,
                          }))
                        }
                        placeholder="確認経緯・指導内容・停止解除判断理由など"
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-slate-400"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {(rep.booking_id || rep.related_booking_id) && (
                        <Link
                          href={`/chat?room=${encodeURIComponent(
                            (rep.booking_id || rep.related_booking_id)!
                          )}`}
                          target="_blank"
                          className="h-8 px-3.5 rounded-full bg-white border border-slate-300 hover:border-[#3E8E84] text-slate-700 hover:text-[#3E8E84] text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>該当チャットを確認</span>
                        </Link>
                      )}
                      {rep.status === 'open' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleResolveSafetyReport(rep.id, 'investigating', false)
                          }
                          className="h-8 px-3.5 rounded-full bg-amber-50 border border-amber-300 hover:bg-amber-100 text-amber-800 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          調査中にする
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleResolveSafetyReport(rep.id, 'resolved', true)
                        }
                        className="h-8 px-3.5 rounded-full bg-[#3E8E84] hover:bg-[#32756d] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>対応完了＋チャット停止解除</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleResolveSafetyReport(rep.id, 'resolved', false)
                        }
                        className="h-8 px-3.5 rounded-full bg-white border border-slate-300 hover:border-slate-500 text-slate-700 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        対応完了（停止維持）
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleResolveSafetyReport(rep.id, 'dismissed', true)
                        }
                        className="h-8 px-3.5 rounded-full bg-white border border-slate-200 hover:border-slate-400 text-slate-600 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        却下＋停止解除
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold">
              <tr>
                <th className="py-3 px-4">希望種目</th>
                <th className="py-3 px-4">希望エリア</th>
                <th className="py-3 px-4">ご要望メモ</th>
                <th className="py-3 px-4">連絡先メール</th>
                <th className="py-3 px-4">受付日時</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {demands.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    需要リクエストはまだありません。
                  </td>
                </tr>
              ) : (
                demands.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-bold text-slate-900">{d.sport_name}</td>
                    <td className="py-3 px-4 text-slate-700">{d.area_name}</td>
                    <td className="py-3 px-4 text-slate-600 max-w-sm">{d.note || '-'}</td>
                    <td className="py-3 px-4 text-slate-600">{d.contact_email || '-'}</td>
                    <td className="py-3 px-4 text-slate-400">
                      {new Date(d.created_at).toLocaleString('ja-JP')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* 返金確認モーダル */}
      {refundTarget && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (actingBookingId !== refundTarget.id) {
              setRefundTarget(null);
              setRefundReason('');
            }
          }}
          className="fixed inset-0 z-[65] bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="px-5 py-4 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 shrink-0" />
                <h3 className="text-sm sm:text-base font-bold">
                  予約の返金を実行しますか？
                </h3>
              </div>
              <button
                type="button"
                disabled={actingBookingId === refundTarget.id}
                onClick={() => {
                  setRefundTarget(null);
                  setRefundReason('');
                }}
                aria-label="閉じる"
                className="p-1.5 rounded-full text-white/80 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-bold text-slate-900">
                  保護者：{refundTarget.parent_name} ／ 担当：{refundTarget.coach_name}
                </div>
                <div className="text-slate-600">
                  決済額：¥{(refundTarget.total_amount || 0).toLocaleString()}（コーチ報酬：¥
                  {(refundTarget.coach_payout || 0).toLocaleString()}）
                </div>
                <div className="font-mono text-[11px] text-slate-500">
                  予約ID: {refundTarget.id}
                </div>
              </div>

              {refundTarget.stripe_transfer_id ? (
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 space-y-1 leading-relaxed">
                  <p className="font-bold">【送金後返金（Transfer Reversal 連携）】</p>
                  <p>
                    この予約はコーチへ報酬送金済み（{refundTarget.stripe_transfer_id}）のため、先に
                    <strong> Transfer Reversal（¥{(refundTarget.coach_payout || 0).toLocaleString()}）</strong>
                    を実行してから保護者へ全額返金します。Reversal が失敗した場合は返金を停止し、「要手動対応」として記録します。
                  </p>
                </div>
              ) : (
                <p className="text-slate-600 leading-relaxed">
                  コーチへの送金前のため、Stripe PaymentIntent に対して全額返金（¥
                  {(refundTarget.total_amount || 0).toLocaleString()}）を実行し、予約枠を解放します。
                </p>
              )}

              <div>
                <label
                  htmlFor="kcn-refund-reason"
                  className="block text-xs font-bold text-slate-700 mb-1"
                >
                  返金メモ（任意・Stripe メタデータに記録）
                </label>
                <input
                  id="kcn-refund-reason"
                  type="text"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  disabled={actingBookingId === refundTarget.id}
                  placeholder="例: 前日正午までのキャンセル申出 / コーチ都合中止"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800 focus:outline-none focus:border-rose-400 focus:bg-white"
                />
              </div>
            </div>

            <div className="px-5 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={actingBookingId === refundTarget.id}
                onClick={() => {
                  setRefundTarget(null);
                  setRefundReason('');
                }}
                className="h-9 px-4 rounded-full bg-white border border-slate-200 hover:border-slate-400 text-xs font-bold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={actingBookingId === refundTarget.id}
                onClick={handleExecuteRefund}
                className="h-9 px-4 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {actingBookingId === refundTarget.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>返金を実行する</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* コーチ本人確認写真の拡大比較モーダル */}
      {previewApplication && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => {
            setPreviewApplication(null);
            setPreviewOnTop(false);
          }}
          className={`fixed inset-0 ${previewOnTop ? 'z-[70]' : 'z-50'} bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4`}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-4xl max-h-[calc(100dvh-2rem)] rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col"
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div>
                <p className="text-[10px] font-bold text-amber-300 uppercase tracking-wider">
                  IDENTITY REVIEW
                  {previewApplication.application_number
                    ? ` · ${previewApplication.application_number}`
                    : ''}
                </p>
                <h3 className="text-sm sm:text-base font-bold">
                  {previewApplication.display_name} コーチの本人確認写真比較
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPreviewApplication(null);
                  setPreviewOnTop(false);
                }}
                aria-label="閉じる"
                className="p-2 rounded-full text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
              {/* 審査詳細：申請プロフィール・指導経験・保有資格 */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <span className="block text-[10px] font-bold text-slate-500">肩書き・競技実績</span>
                    <span className="font-bold text-slate-900">{previewApplication.title || '未設定'}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold text-slate-500">指導経験年数</span>
                    <span className="font-bold text-slate-900">
                      {previewApplication.coaching_experience_years || '未設定'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold text-slate-500">指導種目 / 対応エリア</span>
                    <span className="text-slate-700">
                      {(previewApplication.sport_categories || []).join('・') || '未設定'} ／{' '}
                      {(previewApplication.target_areas || []).join('・') || '未設定'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-bold text-slate-500">公開プロフィール状態</span>
                    <span className="font-bold text-slate-900">
                      {previewApplication.has_published_profile
                        ? `公開中（Connect: ${CONNECT_BADGE[previewApplication.published_connect_status || 'not_started'].label.replace('Connect: ', '')}）`
                        : '未公開（承認後に公開作成）'}
                    </span>
                  </div>
                  <div className="sm:col-span-2">
                    <span className="block text-[10px] font-bold text-slate-500">保有資格</span>
                    {(() => {
                      const quals = formatCoachQualifications(
                        previewApplication.qualifications,
                        previewApplication.qualification_other
                      );
                      if (quals.length === 0) {
                        return <span className="text-slate-500">なし / 未設定</span>;
                      }
                      return (
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {quals.map((qual, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center px-2 py-0.5 rounded-full bg-white border border-slate-200 text-[11px] font-bold text-slate-800"
                            >
                              {qual}
                            </span>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                </div>
                {previewApplication.bio && (
                  <div className="pt-2 border-t border-slate-200/80">
                    <span className="block text-[10px] font-bold text-slate-500 mb-0.5">
                      自己紹介・指導方針
                    </span>
                    <p className="text-slate-700 whitespace-pre-line leading-relaxed">
                      {previewApplication.bio}
                    </p>
                  </div>
                )}
              </div>

              {(() => {
                const cachedPhotos = photoCache[previewApplication.id];
                const modalAvatarUrl =
                  cachedPhotos?.avatar_url || previewApplication.avatar_url;
                const modalSelfieUrl =
                  cachedPhotos?.compliance_selfie_path ||
                  previewApplication.compliance_selfie_path;
                const isLoadingPhotos = loadingPhotoId === previewApplication.id;

                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div className="space-y-2">
                      <div className="text-xs font-bold text-slate-700">
                        1. 公開プロフィール用 顔写真
                      </div>
                      {isLoadingPhotos ? (
                        <div className="h-64 rounded-2xl bg-slate-100 flex items-center justify-center gap-2 text-xs font-bold text-slate-500">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>写真を読み込み中...</span>
                        </div>
                      ) : modalAvatarUrl ? (
                        <img
                          src={modalAvatarUrl}
                          alt="公開プロフィール顔写真（拡大）"
                          className="w-full max-h-[50vh] object-contain rounded-2xl border border-slate-200 bg-slate-50"
                        />
                      ) : (
                        <div className="h-64 rounded-2xl bg-slate-100 flex items-center justify-center text-xs text-slate-400">
                          画像なし
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-bold text-amber-700">
                        2. 登録時リアルタイム撮影（本人確認用）
                      </div>
                      {isLoadingPhotos ? (
                        <div className="h-64 rounded-2xl bg-slate-100 flex items-center justify-center gap-2 text-xs font-bold text-slate-500">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>写真を読み込み中...</span>
                        </div>
                      ) : modalSelfieUrl ? (
                        <img
                          src={modalSelfieUrl}
                          alt="登録時カメラ撮影（拡大）"
                          className="w-full max-h-[50vh] object-contain rounded-2xl border-2 border-amber-300 bg-slate-50"
                        />
                      ) : (
                        <div className="h-64 rounded-2xl bg-slate-100 flex items-center justify-center text-xs text-slate-400">
                          撮影画像なし
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="px-5 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setPreviewApplication(null);
                  setPreviewOnTop(false);
                }}
                className="h-9 px-4 rounded-full bg-white border border-slate-200 hover:border-slate-400 text-xs font-bold text-slate-700 cursor-pointer"
              >
                閉じる
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {!hasBothApplicationPhotos(previewApplication) && (
                  <span className="text-[11px] font-bold text-sky-700 mr-1">
                    写真2点が揃うまで承認不可
                  </span>
                )}
                <button
                  type="button"
                  disabled={
                    updatingApplicationId === previewApplication.id ||
                    !canApproveApplication(previewApplication)
                  }
                  onClick={() => openConfirmModal(previewApplication, 'approve')}
                  className="h-9 px-4 rounded-full bg-[#3E8E84] hover:bg-[#32756d] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>承認（公開反映）</span>
                </button>
                <button
                  type="button"
                  disabled={
                    updatingApplicationId === previewApplication.id ||
                    previewApplication.status === 'rejected' ||
                    previewApplication.status === 'approved'
                  }
                  onClick={() => openConfirmModal(previewApplication, 'reject')}
                  className="h-9 px-4 rounded-full bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>却下</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 承認・却下の確認モーダル */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={closeConfirmModal}
          className="fixed inset-0 z-[60] bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-md rounded-3xl shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div
              className={`px-5 py-4 flex items-center justify-between ${
                confirmAction.action === 'approve'
                  ? 'bg-[#3E8E84] text-white'
                  : 'bg-rose-600 text-white'
              }`}
            >
              <div className="flex items-center gap-2">
                {confirmAction.action === 'approve' ? (
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                ) : (
                  <AlertTriangle className="w-5 h-5 shrink-0" />
                )}
                <h3 className="text-sm sm:text-base font-bold">
                  {confirmAction.action === 'approve'
                    ? 'コーチ審査を承認して公開しますか？'
                    : 'コーチ審査を却下しますか？'}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeConfirmModal}
                disabled={updatingApplicationId === confirmAction.application.id}
                aria-label="閉じる"
                className="p-1.5 rounded-full text-white/80 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="text-sm font-black text-slate-900">
                  {confirmAction.application.display_name} コーチ
                </div>
                <div className="text-xs text-slate-500">
                  {confirmAction.application.title}
                </div>
                {confirmAction.application.application_number && (
                  <div className="text-[11px] font-mono text-slate-500">
                    申請番号: {confirmAction.application.application_number}
                  </div>
                )}
              </div>

              {confirmAction.action === 'approve' ? (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    承認を確定すると、この申請内容が公開プロフィールへ反映され、申請者のメールアドレス宛に承認通知メールが送信されます（空き枠公開・予約確定は承認後の Stripe Connect 本人確認・口座登録完了が条件となります）。誤公開を防ぐため、公開顔写真と本人確認撮影写真の比較が完了していることを確認してください。
                  </p>
                  {!previewApplication && (
                    <button
                      type="button"
                      onClick={() => openPreviewModal(confirmAction.application, true)}
                      className="text-xs font-bold text-[#3E8E84] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                      <span>写真を拡大比較して確認する</span>
                    </button>
                  )}
                  <label className="flex items-start gap-2.5 p-3.5 rounded-2xl border border-emerald-200 bg-emerald-50/60 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={photoCompareChecked}
                      onChange={(e) => setPhotoCompareChecked(e.target.checked)}
                      className="mt-0.5 rounded border-emerald-400 text-[#3E8E84] focus:ring-[#3E8E84]"
                    />
                    <span className="text-xs font-bold text-slate-800 leading-relaxed">
                      写真比較を確認しました
                    </span>
                  </label>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {confirmAction.application.has_published_profile
                      ? 'この再申請を却下します。申請ステータスのみ「却下」となり、現在公開中のコーチプロフィールや予約枠には一切影響しません。'
                      : '却下を確定すると、この申請の審査ステータスは「却下」に更新され、申請者のメールアドレス宛に審査結果のお知らせメールが送信されます。'}
                  </p>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="kcn-reject-reason"
                      className="block text-xs font-bold text-slate-700"
                    >
                      理由（任意）
                    </label>
                    <textarea
                      id="kcn-reject-reason"
                      rows={3}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      disabled={updatingApplicationId === confirmAction.application.id}
                      placeholder="入力した場合、却下メール本文に「理由：...」として記載されます（未入力の場合は理由欄を表示しません）。"
                      className="w-full p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800 leading-relaxed focus:outline-none focus:border-rose-400 focus:bg-white disabled:opacity-60"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={closeConfirmModal}
                disabled={updatingApplicationId === confirmAction.application.id}
                className="h-9 px-4 rounded-full bg-white border border-slate-200 hover:border-slate-400 text-xs font-bold text-slate-700 cursor-pointer disabled:opacity-50"
              >
                キャンセル
              </button>
              {confirmAction.action === 'approve' ? (
                <button
                  type="button"
                  onClick={handleConfirmReviewAction}
                  disabled={
                    !photoCompareChecked ||
                    updatingApplicationId === confirmAction.application.id
                  }
                  className="h-9 px-4 rounded-full bg-[#3E8E84] hover:bg-[#32756d] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {updatingApplicationId === confirmAction.application.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>承認を確定する</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleConfirmReviewAction}
                  disabled={updatingApplicationId === confirmAction.application.id}
                  className="h-9 px-4 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {updatingApplicationId === confirmAction.application.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5" />
                  )}
                  <span>却下を確定する</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
