'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import LineLoginButton from '@/components/auth/LineLoginButton';
import KidsCoachNavbar from '@/components/kids-coach/Navbar';
import KidsCoachFooter from '@/components/kids-coach/Footer';
import {
  aggregateDemandTrends,
  type DemandRequest,
} from '@/lib/demand-requests';
import { SPORT_CATEGORIES } from '@/data/kids-coach-master';
import {
  CoachProfile,
  CoachConnectStatus,
  Service,
  ServiceSlot,
  Booking,
  canReportLessonCompletion,
} from '@/types/kids-coach-db';
import type { CoachDashboardData } from '@/lib/kcn-coach-dashboard';
import {
  Plus,
  Trash2,
  Clock,
  Check,
  ExternalLink,
  Shield,
  Star,
  X,
  Wallet,
  CalendarCheck2,
  TrendingUp,
  Lock,
  Sparkles,
  ChevronDown,
  Pencil,
  AlertTriangle,
  Loader2,
  ArrowUpRight,
} from 'lucide-react';

function getTomorrowJstYmd(): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(tomorrow);
}

function formatSlotDateTimeJst(startIso: string, endIso: string): { date: string; timeRange: string } {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return { date: startIso.slice(0, 10), timeRange: `${startIso.slice(11, 16)} - ${endIso.slice(11, 16)}` };
  }
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(s);
  const timeFmt = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return { date, timeRange: `${timeFmt.format(s)} - ${timeFmt.format(e)}` };
}

function formatDateTimeJst(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

function getEffectiveConnectStatus(profile: CoachProfile): CoachConnectStatus {
  const hasAccount = Boolean(profile.stripe_account_id && profile.stripe_account_id.trim());
  if (!hasAccount) return 'not_started';
  if (
    profile.connect_status === 'onboarding' ||
    profile.connect_status === 'active' ||
    profile.connect_status === 'restricted'
  ) {
    return profile.connect_status;
  }
  return profile.stripe_payouts_enabled ? 'active' : 'onboarding';
}

const CONNECT_STATUS_META: Record<
  CoachConnectStatus,
  {
    label: '未登録' | '手続き中' | '有効' | '要対応';
    badgeClass: string;
    description: string;
    buttonLabel: string;
  }
> = {
  not_started: {
    label: '未登録',
    badgeClass: 'bg-white/20 text-white border-white/35',
    description:
      '初回レッスンの空き枠公開・予約確定までに、Stripe のホスト型画面で公的身分証による本人確認と振込口座の登録を行ってください。',
    buttonLabel: 'Stripe Connect を開始する（本人確認・口座登録）',
  },
  onboarding: {
    label: '手続き中',
    badgeClass: 'bg-[#FCE7A2] text-[#2C2B29] border-[#FCE7A2]',
    description:
      'Stripe Connect の本人確認・口座登録が途中または確認中です。未入力の項目がある場合は「手続きを再開する」から完了してください（リンクは開くたびに再発行されます）。',
    buttonLabel: '本人確認・口座登録を再開する',
  },
  active: {
    label: '有効',
    badgeClass: 'bg-[#D2E7DF] text-[#1F5C54] border-[#D2E7DF]',
    description:
      '本人確認と口座連携が完了しています。レッスン完了報告と同時に報酬（75%）が Stripe 残高へ自動送金され、毎月10日に登録銀行口座へ入金されます。',
    buttonLabel: '登録情報・口座設定を確認／更新する',
  },
  restricted: {
    label: '要対応',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    description:
      '追加の本人確認書類または口座情報の確認が必要です。「手続きを再開する」から Stripe 画面を開き、案内されている項目をご対応ください。',
    buttonLabel: '追加手続きを再開する（要対応）',
  },
};

const EMPTY_COACH_PROFILE: CoachProfile = {
  id: '',
  display_name: '本人確認済みコーチ',
  title: 'キッズコーチナビ 本人確認済みコーチ',
  avatar_url: '',
  bio: '',
  stripe_account_id: null,
  stripe_payouts_enabled: false,
  connect_status: 'not_started',
  review_status: 'pending_review',
  avg_rating: 0,
  total_completed_lessons: 0,
  created_at: '',
};

interface CoachDashboardClientProps {
  initialData?: CoachDashboardData | null;
  initialAuthRequired?: boolean;
  initialError?: string | null;
  lineLoginEnabled?: boolean;
}

export default function CoachDashboardClient({
  initialData = null,
  initialAuthRequired = false,
  initialError = null,
  lineLoginEnabled = false,
}: CoachDashboardClientProps) {
  const hasInitial = Boolean(initialData) || initialAuthRequired || Boolean(initialError);
  const [profile, setProfile] = useState<CoachProfile>(
    initialData?.profile || EMPTY_COACH_PROFILE
  );
  const [lineLinked, setLineLinked] = useState<boolean>(
    Boolean(initialData?.lineLinked)
  );
  const [isLoadingDashboard, setIsLoadingDashboard] = useState(!hasInitial);
  const [authRequired, setAuthRequired] = useState(initialAuthRequired);
  const [loadError, setLoadError] = useState<string | null>(initialError);

  const [services, setServices] = useState<Service[]>(initialData?.services || []);
  const [slots, setSlots] = useState<ServiceSlot[]>(initialData?.slots || []);
  const [bookings, setBookings] = useState<Booking[]>(initialData?.bookings || []);
  const [demandRequests, setDemandRequests] = useState<DemandRequest[]>(
    initialData?.demandRequests || []
  );

  // Stripe Connect連携状態・完了報告送信中ID
  const [isConnectingStripe, setIsConnectingStripe] = useState(false);
  const [connectRefreshNotice, setConnectRefreshNotice] = useState(false);
  const [completingBookingId, setCompletingBookingId] = useState<string | null>(null);

  // レッスン出品/編集モーダル開閉
  const [showServiceModal, setShowServiceModal] = useState(false);
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('かけっこ・陸上');
  const [newAreas, setNewAreas] = useState<string>('世田谷区、目黒区');
  const [newPrice, setNewPrice] = useState(6500);
  const [newDesc, setNewDesc] = useState('');
  const [newReq, setNewReq] = useState('');

  // 空き枠追加用状態
  const [newSlotDate, setNewSlotDate] = useState(getTomorrowJstYmd);
  const [newSlotTime, setNewSlotTime] = useState('10:00');
  const [selectedServiceForSlot, setSelectedServiceForSlot] = useState(
    initialData?.services?.[0]?.id || ''
  );

  // トースト/通知メッセージ
  const [notification, setNotification] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 5000);
  }, []);

  const refreshDashboardSilently = useCallback(async () => {
    try {
      const res = await fetch('/api/kcn/coach/dashboard', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data.profile) setProfile(data.profile);
      if (typeof data.lineLinked === 'boolean') setLineLinked(data.lineLinked);
      if (Array.isArray(data.services)) setServices(data.services);
      if (Array.isArray(data.slots)) setSlots(data.slots);
      if (Array.isArray(data.bookings)) setBookings(data.bookings);
      if (Array.isArray(data.demandRequests)) setDemandRequests(data.demandRequests);
    } catch {
      // ignore background refresh error
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const connectParam = params.get('connect');
      const lineLinkedParam = params.get('line_linked');
      const lineErrorParam = params.get('line_error');

      if (connectParam === 'return') {
        showToast('Stripe Connect 手続き画面から戻りました。連携ステータスを更新しています。');
        refreshDashboardSilently();
        params.delete('connect');
        const nextQuery = params.toString();
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`
        );
      } else if (connectParam === 'refresh') {
        setConnectRefreshNotice(true);
        showToast('オンボーディングURLの有効期限が切れたため、ボタンから再発行してください。');
        params.delete('connect');
        const nextQuery = params.toString();
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`
        );
      } else if (lineLinkedParam === '1') {
        setLineLinked(true);
        showToast('LINEアカウントを連携しました。次回からLINEでワンタップログインでき、新着チャット通知も届きます。');
        params.delete('line_linked');
        const nextQuery = params.toString();
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`
        );
      } else if (lineErrorParam) {
        showToast(
          lineErrorParam === 'line_already_linked'
            ? 'このLINEアカウントは既に別のユーザーに連携されています。'
            : 'LINE連携に失敗しました。時間をおいて再度お試しください。'
        );
        params.delete('line_error');
        const nextQuery = params.toString();
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`
        );
      }
    }

    if (hasInitial) return;

    const fetchDashboard = async () => {
      setIsLoadingDashboard(true);
      setLoadError(null);
      try {
        const res = await fetch('/api/kcn/coach/dashboard', { cache: 'no-store' });
        const data = await res.json();
        if (res.status === 401) {
          setAuthRequired(true);
          setIsLoadingDashboard(false);
          return;
        }
        if (!res.ok) {
          setLoadError(data?.error || 'ダッシュボードの読み込みに失敗しました。');
          setIsLoadingDashboard(false);
          return;
        }
        if (data.profile) setProfile(data.profile);
        if (typeof data.lineLinked === 'boolean') setLineLinked(data.lineLinked);
        if (Array.isArray(data.services)) {
          setServices(data.services);
          if (data.services[0]?.id) {
            setSelectedServiceForSlot(data.services[0].id);
          }
        }
        if (Array.isArray(data.slots)) setSlots(data.slots);
        if (Array.isArray(data.bookings)) setBookings(data.bookings);
        if (Array.isArray(data.demandRequests)) setDemandRequests(data.demandRequests);
      } catch {
        setLoadError('通信エラーが発生しました。再読み込みしてください。');
      } finally {
        setIsLoadingDashboard(false);
      }
    };

    fetchDashboard();
  }, [hasInitial, refreshDashboardSilently, showToast]);

  // 保護者リクエスト需要ランキング状態（DB実データのみ）
  const demandTrends = aggregateDemandTrends(demandRequests);

  /** 需要ランキングから新規出品モーダルをプリセットして開く */
  const handleCreateFromDemand = (sportName: string, areaName: string) => {
    if (!isCoachApproved) {
      showToast('運営による審査承認後にレッスン商品を出品できます。');
      return;
    }
    setEditingServiceId(null);
    setNewTitle(`【${areaName}】${sportName} マンツーマン指導 60分`);
    setNewCategory(sportName);
    setNewAreas(areaName);
    setShowServiceModal(true);
  };

  // 1. Stripe Connect Hosted Onboarding 実行（開くたびに Account Link を新規再発行）
  const handleStripeConnect = async () => {
    if (!profile.id || isConnectingStripe) return;
    setIsConnectingStripe(true);
    setConnectRefreshNotice(false);
    try {
      const res = await fetch('/api/kcn/coach/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          coachId: profile.id,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.onboardingUrl) {
        showToast(
          data?.error ||
            'Stripe Connect 連携URLの発行に失敗しました（Stripe ダッシュボードの Connect 設定をご確認ください）。'
        );
        setIsConnectingStripe(false);
        return;
      }
      if (data.accountId || data.connectStatus) {
        setProfile((prev) => ({
          ...prev,
          stripe_account_id: data.accountId || prev.stripe_account_id,
          connect_status: data.connectStatus || prev.connect_status,
        }));
      }
      window.location.href = data.onboardingUrl;
    } catch {
      showToast('通信エラーが発生しました。時間をおいて再度お試しください。');
      setIsConnectingStripe(false);
    }
  };

  // 2. レッスン商品新規出品・編集（Supabase保存）
  const handleOpenCreateModal = () => {
    if (!isCoachApproved) {
      showToast('運営による審査承認後にレッスン商品を出品できます。');
      return;
    }
    setEditingServiceId(null);
    setNewTitle('');
    setNewCategory(SPORT_CATEGORIES[0]?.name || 'かけっこ・陸上');
    setNewAreas('世田谷区、目黒区');
    setNewPrice(6500);
    setNewDesc('');
    setNewReq('');
    setShowServiceModal(true);
  };

  const handleOpenEditModal = (srv: Service) => {
    setEditingServiceId(srv.id);
    setNewTitle(srv.title);
    setNewCategory(srv.sport_category);
    setNewAreas((srv.target_areas || []).join('、'));
    setNewPrice(srv.price);
    setNewDesc(srv.description || '');
    setNewReq(srv.requirements || '');
    setShowServiceModal(true);
  };

  const handleCreateService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isInteger(newPrice) || newPrice < 5000 || newPrice > 100000) {
      showToast('料金は5,000円〜100,000円の整数（税込）で設定してください。');
      return;
    }

    try {
      const isEdit = Boolean(editingServiceId);
      const res = await fetch('/api/kcn/coach/dashboard', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(isEdit ? { serviceId: editingServiceId } : { action: 'create_service' }),
          coachId: profile.id,
          title: newTitle,
          sportCategory: newCategory,
          targetAreas: newAreas.split(/[,、]/).map((s) => s.trim()).filter(Boolean),
          price: newPrice,
          durationMinutes: 60,
          description: newDesc,
          requirements: newReq,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.service) {
        showToast(data?.error || 'レッスンの保存に失敗しました。');
        return;
      }

      if (isEdit) {
        setServices((prev) =>
          prev.map((s) => (s.id === data.service.id ? data.service : s))
        );
        showToast('レッスン商品を更新しました。');
      } else {
        setServices([data.service, ...services]);
        setSelectedServiceForSlot(data.service.id);
        showToast('レッスン商品を保存し、公開しました。');
      }

      setShowServiceModal(false);
      setEditingServiceId(null);
      setNewTitle('');
      setNewDesc('');
      setNewReq('');
    } catch {
      showToast('通信エラーが発生しました。');
    }
  };

  const handleDeleteService = async (serviceId: string) => {
    if (!window.confirm('このレッスン商品を削除しますか？（紐づく未予約の空き枠も削除されます）')) {
      return;
    }
    try {
      const res = await fetch(
        `/api/kcn/coach/dashboard?serviceId=${encodeURIComponent(serviceId)}&coachId=${encodeURIComponent(profile.id)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'レッスン商品の削除に失敗しました。');
        return;
      }
      setServices((prev) => prev.filter((s) => s.id !== serviceId));
      setSlots((prev) => prev.filter((s) => s.service_id !== serviceId));
      showToast('レッスン商品を削除しました。');
    } catch {
      showToast('通信エラーが発生しました。');
    }
  };

  // 3. 空きコマ追加（connect_status = 'active' 必須）
  const handleAddSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/kcn/coach/dashboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_slot',
          coachId: profile.id,
          serviceId: selectedServiceForSlot || services[0]?.id || '',
          date: newSlotDate,
          time: newSlotTime,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.slot) {
        showToast(data?.error || '空き枠の追加に失敗しました。');
        return;
      }

      setSlots([...slots, data.slot]);
      if (data.slot.service && !services.some((s) => s.id === data.slot.service.id)) {
        setServices((prev) => [data.slot.service, ...prev]);
        setSelectedServiceForSlot(data.slot.service.id);
      }
      showToast(`${newSlotDate} ${newSlotTime}〜 の空き枠を公開しました。`);
    } catch {
      showToast('通信エラーが発生しました。');
    }
  };

  // 4. 空きコマ削除（Supabase削除）
  const handleDeleteSlot = async (slotId: string) => {
    try {
      const res = await fetch(
        `/api/kcn/coach/dashboard?slotId=${encodeURIComponent(slotId)}&coachId=${encodeURIComponent(profile.id)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        showToast(data?.error || '空き枠の削除に失敗しました。');
        return;
      }
      setSlots(slots.filter((s) => s.id !== slotId));
      showToast('空きコマを削除しました。');
    } catch {
      showToast('通信エラーが発生しました。');
    }
  };

  // 5. 指導完了報告ボタン（実API連携: status='completed' 確定 ＋ 即時 Stripe Transfer）
  const handleCompleteLesson = async (bookingId: string) => {
    if (completingBookingId) return;
    const target = bookings.find((b) => b.id === bookingId);
    if (!target || !canReportLessonCompletion(target.slot?.end_time)) {
      showToast('レッスン終了時刻を過ぎるまで完了報告はできません（虚偽報告防止）。');
      return;
    }

    setCompletingBookingId(bookingId);
    try {
      const res = await fetch(`/api/kcn/bookings/${encodeURIComponent(bookingId)}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ coachId: profile.id }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        showToast(data?.error || '完了報告の送信に失敗しました。');
        return;
      }

      setBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId
            ? {
                ...b,
                status: data.status || 'completed',
                stripe_transfer_id: data.stripeTransferId ?? b.stripe_transfer_id ?? null,
                transfer_created_at:
                  data.transferCreatedAt ?? b.transfer_created_at ?? null,
                payout_method: data.payoutMethod ?? b.payout_method ?? null,
                transfer_error: data.transferError ?? null,
              }
            : b
        )
      );

      if (!data.alreadyCompleted) {
        setProfile((prev) => ({
          ...prev,
          total_completed_lessons: (prev.total_completed_lessons || 0) + 1,
        }));
      }

      if (data.transferOutcome === 'transferred' || data.transferOutcome === 'already_transferred') {
        showToast(
          `完了報告を登録し、報酬 ¥${target.coach_payout.toLocaleString()} を Stripe 残高へ送金しました（毎月10日に登録口座へ入金されます）。`
        );
      } else if (data.transferOutcome === 'skipped_no_account') {
        showToast(
          `完了報告を登録しました（報酬 ¥${target.coach_payout.toLocaleString()} は月末締め・翌月10日の運営振込対象として記録されました）。`
        );
      } else {
        showToast(
          `完了報告を登録しました。自動送金に一時的なエラーが発生したため、運営にて確認・再送金を行います。`
        );
      }
    } catch {
      showToast('通信エラーが発生しました。もう一度お試しください。');
    } finally {
      setCompletingBookingId(null);
    }
  };

  const effectiveConnectStatus = getEffectiveConnectStatus(profile);
  const connectMeta = CONNECT_STATUS_META[effectiveConnectStatus];
  const isCoachApproved = profile.review_status === 'approved';
  const canPublishSlots = isCoachApproved && effectiveConnectStatus === 'active';

  const coachBookings = bookings.filter((b) => b.coach_id === profile.id);
  const completedBookings = coachBookings.filter(
    (b) => b.status === 'completed' || b.status === 'completion_reported'
  );
  const confirmedBookings = coachBookings.filter((b) => b.status === 'confirmed');
  const pendingBookings = coachBookings.filter((b) => b.status === 'pending');

  const transferredPayout = completedBookings
    .filter((b) => Boolean(b.stripe_transfer_id) && !b.stripe_transfer_reversal_id)
    .reduce((sum, b) => sum + b.coach_payout, 0);
  const completedPayout = completedBookings.reduce((sum, b) => sum + b.coach_payout, 0);
  const confirmedPayout = confirmedBookings.reduce((sum, b) => sum + b.coach_payout, 0);
  const pendingPayout = pendingBookings.reduce((sum, b) => sum + b.coach_payout, 0);
  const totalExpectedPayout = completedPayout + confirmedPayout;
  const totalGrossAmount = [...completedBookings, ...confirmedBookings].reduce(
    (sum, b) => sum + b.total_amount,
    0
  );

  // 送金履歴対象（完了済み予約 または 送金/取消履歴がある予約）
  const transferHistoryBookings = coachBookings.filter(
    (b) =>
      b.status === 'completed' ||
      b.status === 'completion_reported' ||
      Boolean(b.stripe_transfer_id)
  );

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#2C2B29] flex flex-col font-sans">
      <KidsCoachNavbar />

      {/* トースト通知 */}
      {notification && (
        <div className="fixed top-20 right-4 z-50 bg-[#2C2B29] text-white px-5 py-3.5 rounded-2xl shadow-xl flex items-center gap-2 border border-[#F7D668] max-w-md">
          <Check className="w-4 h-4 text-[#F7D668] shrink-0" strokeWidth={2} />
          <span className="text-xs sm:text-sm font-bold">{notification}</span>
        </div>
      )}

      <main className="flex-1 py-5 sm:py-8 md:py-10">
        <div className="max-w-6xl mx-auto px-3.5 sm:px-6 space-y-5 sm:space-y-6">
          {/* ページ最上部タイトル */}
          <div className="px-1 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-en text-[10px] font-extrabold tracking-widest uppercase text-[#3E8E84] block mb-0.5">
                COACH DASHBOARD
              </span>
              <h1 className="font-heading text-xl sm:text-2xl font-bold text-[#2C2B29] tracking-tight">
                コーチダッシュボード
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {profile.id && canPublishSlots ? (
                <Link
                  href={`/coaches/${profile.id}`}
                  target="_blank"
                  className="h-9 px-3.5 rounded-full bg-[#3E8E84] hover:bg-[#32756d] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  <span>公開プロフィール・空き枠を見る</span>
                </Link>
              ) : profile.id && isCoachApproved ? (
                <span className="h-9 px-3.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  <span>Stripe連携完了後に公開されます</span>
                </span>
              ) : null}
              <Link
                href="/coach/terms"
                className="h-9 px-3.5 rounded-full bg-white border border-[#EADBCC] hover:border-[#3E8E84] text-xs font-bold text-[#5E5B54] hover:text-[#3E8E84] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Shield className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                <span>コーチ利用規約</span>
              </Link>
              <Link
                href="/coach/onboarding"
                className="h-9 px-3.5 rounded-full bg-white border border-[#EADBCC] hover:border-[#3E8E84] text-xs font-bold text-[#2C2B29] hover:text-[#3E8E84] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                <span>新規コーチ登録・審査画面を見る</span>
              </Link>
            </div>
          </div>

          {isLoadingDashboard ? (
            <div className="bg-white rounded-3xl border border-[#EADBCC] p-8 text-center text-xs font-bold text-[#5E5B54]">
              ダッシュボード情報を読み込み中です...
            </div>
          ) : authRequired ? (
            <div className="bg-white rounded-3xl border border-[#EADBCC] p-8 text-center space-y-4 max-w-lg mx-auto">
              <p className="font-heading text-base font-bold text-[#2C2B29]">
                コーチダッシュボードの利用にはログインが必要です
              </p>
              <p className="text-xs text-[#5E5B54] leading-relaxed">
                コーチ申請済み・承認済みのアカウント（または管理者アカウント）でログインしてください。
              </p>
              {lineLoginEnabled && (
                <div className="max-w-xs mx-auto space-y-2">
                  <LineLoginButton
                    redirectTo="/coach/dashboard"
                    label="LINEでログイン（コーチ用）"
                  />
                  <p className="text-[11px] text-[#5E5B54]">
                    連携すると保護者様からの新着チャット通知もLINEで届きます
                  </p>
                </div>
              )}
              <div>
                <Link
                  href="/login?redirectTo=/coach/dashboard"
                  className="inline-flex h-10 px-5 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white text-xs font-bold items-center gap-1.5"
                >
                  <span>
                    {lineLoginEnabled
                      ? 'メールアドレスでログイン画面へ進む'
                      : 'ログイン画面へ進む'}
                  </span>
                </Link>
              </div>
            </div>
          ) : loadError ? (
            <div className="bg-rose-50 rounded-3xl border border-rose-200 p-6 text-center space-y-3 text-xs font-bold text-rose-700">
              <p>{loadError}</p>
              {loadError.includes('コーチ新規登録') && (
                <div>
                  <Link
                    href="/coach/onboarding"
                    className="inline-flex h-10 px-5 rounded-full bg-[#3E8E84] hover:bg-[#32756d] text-white text-xs font-bold items-center gap-1.5"
                  >
                    <span>コーチ新規登録・審査申請へ進む →</span>
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* コーチプロフィール見出しボックス */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-4 sm:p-6 rounded-3xl border border-[#EADBCC] shadow-xs">
                <div className="flex items-start sm:items-center gap-3 sm:gap-4 min-w-0">
                  {profile.avatar_url ? (
                    <img
                      src={profile.avatar_url}
                      alt={profile.display_name}
                      className="w-12 h-12 sm:w-16 sm:h-16 rounded-2xl object-cover border border-[#2C2B29]/25 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-2xl bg-[#FCE7A2] border border-[#2C2B29]/25 flex items-center justify-center font-heading font-bold text-lg sm:text-2xl text-[#2C2B29] shrink-0">
                      {profile.display_name.charAt(0)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-1">
                      <span className="text-[10px] sm:text-[11px] font-bold text-[#3E8E84] bg-[#3E8E84]/10 px-2.5 py-0.5 rounded-full whitespace-nowrap">
                        {canPublishSlots
                          ? '審査承認済（プロフィール公開中）'
                          : isCoachApproved
                            ? '審査承認済（Stripe連携完了後に公開）'
                            : profile.review_status === 'awaiting_photos'
                              ? '写真提出待ち'
                              : profile.review_status === 'rejected'
                                ? '審査見送り（再申請可能）'
                                : '運営審査中'}
                      </span>
                      <span
                        className={`text-[10px] sm:text-[11px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap ${
                          effectiveConnectStatus === 'active'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : effectiveConnectStatus === 'restricted'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : effectiveConnectStatus === 'onboarding'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-stone-100 text-stone-600 border border-stone-200'
                        }`}
                      >
                        Stripe Connect: {connectMeta.label}
                      </span>
                      {lineLinked ? (
                        <span className="text-[10px] sm:text-[11px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap bg-[#06C755]/15 text-[#047a34] border border-[#06C755]/30">
                          LINE連携済（新着チャット通知ON）
                        </span>
                      ) : (
                        lineLoginEnabled && (
                          <a
                            href="/api/auth/line?intent=link&redirectTo=%2Fcoach%2Fdashboard"
                            className="text-[10px] sm:text-[11px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap bg-[#06C755] hover:bg-[#05b34c] text-white transition-colors"
                          >
                            ＋ LINE連携（ワンタップログイン・新着通知）
                          </a>
                        )
                      )}
                      {profile.total_completed_lessons > 0 && profile.avg_rating > 0 && (
                        <span className="inline-flex items-center gap-1 font-en text-[11px] sm:text-xs font-extrabold text-[#2C2B29] bg-[#FCE7A2] px-2.5 py-0.5 rounded-full whitespace-nowrap">
                          <Star className="w-3 h-3 fill-[#E3644F] text-[#E3644F] shrink-0" strokeWidth={1.75} />
                          <span>{profile.avg_rating}</span>
                        </span>
                      )}
                    </div>
                    <h2 className="font-heading text-base sm:text-xl font-bold text-[#2C2B29] leading-snug">
                      {profile.display_name} コーチ
                    </h2>
                    <p className="text-xs text-[#5E5B54] font-bold mt-0.5">{profile.title}</p>
                  </div>
                </div>

                {/* 手数料率バッジ */}
                <div className="bg-[#FDFBF7] px-3.5 py-2.5 sm:p-3.5 rounded-2xl border border-[#EADBCC] w-full lg:w-auto flex flex-col sm:flex-row sm:items-center justify-between gap-1 lg:block lg:text-right text-xs shrink-0">
                  <span className="text-[10px] text-[#5E5B54] font-bold block whitespace-nowrap">手数料配分ルール</span>
                  <div className="font-bold text-[#2C2B29] sm:whitespace-nowrap">
                    コーチ受取 <span className="font-en text-[#E3644F] font-extrabold text-sm sm:text-base">75%</span> / プラットフォーム 25%
                  </div>
                </div>
              </div>

              {/* 未承認（写真提出待ち・審査中・却下）コーチ向け案内バナー */}
              {!isCoachApproved && (
                <div
                  className={`p-4 sm:p-5 rounded-3xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                    profile.review_status === 'rejected'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : profile.review_status === 'awaiting_photos'
                        ? 'bg-sky-50 border-sky-200 text-sky-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        profile.review_status === 'rejected'
                          ? 'text-rose-600'
                          : profile.review_status === 'awaiting_photos'
                            ? 'text-sky-600'
                            : 'text-amber-600'
                      }`}
                    />
                    <div className="space-y-1">
                      <p className="font-bold">
                        {profile.review_status === 'rejected'
                          ? '今回の申請は承認見送りとなりました（内容を修正して再申請できます）'
                          : profile.review_status === 'awaiting_photos'
                            ? '本人確認用写真（顔写真・リアルタイム撮影）の提出待ちです'
                            : '現在、運営事務局にて登録内容・本人確認写真の目視審査を行っています'}
                      </p>
                      {profile.application_number && (
                        <p className="text-[11px] font-mono">
                          申請番号：{profile.application_number}
                        </p>
                      )}
                      {profile.review_status === 'rejected' && profile.rejection_reason && (
                        <p className="text-[11px] font-bold text-rose-800 bg-white/80 px-3 py-2 rounded-xl border border-rose-200">
                          見送り理由：{profile.rejection_reason}
                        </p>
                      )}
                      <p className="text-[11px] leading-relaxed opacity-90">
                        {profile.review_status === 'rejected'
                          ? 'ご指摘内容を修正のうえ、コーチ登録申請ページより再度ご申請ください。'
                          : profile.review_status === 'awaiting_photos'
                            ? '受付確認メールに記載された専用リンクから写真2点をご提出ください。リンクの有効期限（7日間）が切れた場合は、お問い合わせ窓口より再発行をご依頼ください。'
                            : '審査完了後（通常1〜2営業日以内）にメールでご連絡いたします。承認後に Stripe Connect 連携およびレッスン出品・空き枠公開が可能になります。'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {profile.review_status === 'rejected' && (
                      <Link
                        href="/coach/onboarding"
                        className="h-9 px-4 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center justify-center whitespace-nowrap transition-colors"
                      >
                        内容を修正して再申請する
                      </Link>
                    )}
                    {profile.review_status === 'awaiting_photos' && (
                      <Link
                        href="/contact"
                        className="h-9 px-4 rounded-full bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold inline-flex items-center justify-center whitespace-nowrap transition-colors"
                      >
                        リンク再発行を問い合わせる
                      </Link>
                    )}
                  </div>
                </div>
              )}

              {/* 合計報酬サマリーカード */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                {/* 合計報酬見込み */}
                <div className="bg-[#2C2B29] text-white p-5 rounded-3xl border border-[#2C2B29] shadow-xs flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#FCE7A2] inline-flex items-center gap-1.5">
                      <Wallet className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                      <span>合計報酬（完了＋実施予定）</span>
                    </span>
                    <span className="text-[10px] font-bold bg-white/10 text-white/90 px-2 py-0.5 rounded-full whitespace-nowrap">
                      {completedBookings.length + confirmedBookings.length}件分
                    </span>
                  </div>
                  <div>
                    <div className="font-en text-2xl sm:text-3xl font-extrabold text-[#FCE7A2] tracking-tight">
                      ¥{totalExpectedPayout.toLocaleString()}
                    </div>
                    <p className="text-[11px] text-white/75 mt-1">
                      総受講料 ¥{totalGrossAmount.toLocaleString()} の75%（毎月10日口座入金）
                    </p>
                  </div>
                </div>

                {/* 完了報告済・送金済報酬 */}
                <div className="bg-white p-5 rounded-3xl border border-[#EADBCC] shadow-xs flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#3E8E84] inline-flex items-center gap-1.5">
                      <TrendingUp className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                      <span>完了済報酬（Stripe送金済 ¥{transferredPayout.toLocaleString()}）</span>
                    </span>
                    <span className="text-[10px] font-bold bg-[#D2E7DF]/70 text-[#3E8E84] px-2 py-0.5 rounded-full whitespace-nowrap">
                      完了 {completedBookings.length}件
                    </span>
                  </div>
                  <div>
                    <div className="font-en text-2xl sm:text-3xl font-extrabold text-[#3E8E84] tracking-tight">
                      ¥{completedPayout.toLocaleString()}
                    </div>
                    <p className="text-[11px] text-[#5E5B54] mt-1">
                      完了報告と同時に Stripe 残高へ送金・毎月10日に銀行口座へ入金
                    </p>
                  </div>
                </div>

                {/* 実施待ち（事前決済済） */}
                <div className="bg-white p-5 rounded-3xl border border-[#EADBCC] shadow-xs flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#E3644F] inline-flex items-center gap-1.5">
                      <CalendarCheck2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                      <span>予約確定・実施待ち</span>
                    </span>
                    <span className="text-[10px] font-bold bg-[#FCE7A2] text-[#2C2B29] px-2 py-0.5 rounded-full whitespace-nowrap">
                      予定 {confirmedBookings.length}件
                    </span>
                  </div>
                  <div>
                    <div className="font-en text-2xl sm:text-3xl font-extrabold text-[#2C2B29] tracking-tight">
                      ¥{confirmedPayout.toLocaleString()}
                    </div>
                    <p className="text-[11px] text-[#5E5B54] mt-1">
                      {pendingBookings.length > 0
                        ? `※未決済・相談中 ${pendingBookings.length}件（¥${pendingPayout.toLocaleString()}）は別途`
                        : 'レッスン終了後の完了報告と同時に報酬送金が実行されます'}
                    </p>
                  </div>
                </div>
              </div>

              {/* 01. Stripe Connect（Hosted Onboarding）連携カード */}
              <div
                className={`p-5 sm:p-7 rounded-3xl shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4 sm:gap-6 ${
                  effectiveConnectStatus === 'restricted'
                    ? 'bg-rose-700 text-white'
                    : 'bg-[#3E8E84] text-white'
                }`}
              >
                <div className="space-y-2 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-en text-[10px] font-extrabold tracking-widest uppercase text-[#FCE7A2]">
                      01 / STRIPE CONNECT PAYOUTS
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${connectMeta.badgeClass}`}
                    >
                      <span>連携状態：{connectMeta.label}</span>
                    </span>
                  </div>
                  <h2 className="font-heading text-base sm:text-lg font-bold text-white">
                    公的身分証による本人確認・報酬受取口座の連携（Stripe Connect）
                  </h2>
                  <p className="text-xs text-white/90 leading-relaxed">
                    {isCoachApproved
                      ? connectMeta.description
                      : '運営による登録審査が承認されると、こちらから Stripe Connect の本人確認および報酬受取用の銀行口座登録を開始できます。'}
                  </p>
                  {connectRefreshNotice && isCoachApproved && (
                    <p className="text-xs font-bold text-[#FCE7A2]">
                      ※ 前回のオンボーディングURLが期限切れとなりました。右のボタンから新しいリンクを発行して再開してください。
                    </p>
                  )}
                </div>

                <div className="w-full md:w-auto shrink-0">
                  {!isCoachApproved ? (
                    <div className="inline-flex items-center gap-1.5 bg-white/15 text-white px-4 py-2.5 rounded-full border border-white/30 font-bold text-xs">
                      <Clock className="w-4 h-4 text-[#FCE7A2] shrink-0" strokeWidth={1.75} />
                      <span>運営の審査承認後に開始できます</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleStripeConnect}
                      disabled={isConnectingStripe}
                      className={`w-full md:w-auto h-11 px-5 rounded-full font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                        effectiveConnectStatus === 'active'
                          ? 'bg-white/15 hover:bg-white/25 text-white border border-white/35'
                          : 'bg-white text-[#2C2B29] hover:bg-[#FCE7A2]'
                      }`}
                    >
                      {isConnectingStripe ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                          <span>リンクを発行中...</span>
                        </>
                      ) : (
                        <>
                          <ExternalLink className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                          <span>{connectMeta.buttonLabel}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* 02. 受注レッスン一覧＆「指導完了を報告」ボタン */}
              <div className="bg-white p-4 sm:p-6 md:p-8 rounded-3xl border border-[#EADBCC] shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div>
                    <span className="font-en text-[10px] font-extrabold tracking-widest uppercase text-[#E3644F] block mb-0.5">
                      02 / ACTIVE BOOKINGS
                    </span>
                    <h2 className="font-heading text-base sm:text-lg font-bold text-[#2C2B29]">
                      受注レッスン・予約一覧
                    </h2>
                    <p className="text-xs text-[#5E5B54] mt-0.5">
                      レッスン終了時刻経過後に「指導完了を報告」を押すと、予約が完了となり同時に報酬（75%）が Stripe 残高へ自動送金されます（毎月10日に登録口座へ入金）。
                    </p>
                  </div>

                  <div className="bg-[#FDFBF7] px-3.5 py-2 rounded-2xl border border-[#EADBCC] text-xs font-bold flex items-center gap-2 self-start sm:self-auto whitespace-nowrap">
                    <span className="text-[#5E5B54]">受取合計見込み:</span>
                    <span className="font-en text-base font-extrabold text-[#3E8E84]">
                      ¥{totalExpectedPayout.toLocaleString()}
                    </span>
                  </div>
                </div>

                {coachBookings.length > 0 ? (
                  <div className="space-y-3">
                    {coachBookings.map((booking) => {
                      const isAfterLessonEnd = canReportLessonCompletion(
                        booking.slot?.end_time
                      );
                      const isSubmittingCompletion = completingBookingId === booking.id;
                      const slotFormatted =
                        booking.slot?.start_time && booking.slot?.end_time
                          ? formatSlotDateTimeJst(
                              booking.slot.start_time,
                              booking.slot.end_time
                            )
                          : null;

                      return (
                        <div
                          key={booking.id}
                          className="p-4 sm:p-5 rounded-2xl border border-[#EADBCC] bg-[#FDFBF7] flex flex-col lg:flex-row lg:items-center justify-between gap-4 overflow-hidden"
                        >
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                                  booking.status === 'completed' ||
                                  booking.status === 'completion_reported'
                                    ? 'bg-[#3E8E84]/15 text-[#3E8E84]'
                                    : booking.status === 'confirmed'
                                      ? 'bg-[#FCE7A2] text-[#2C2B29]'
                                      : booking.status === 'cancelled'
                                        ? 'bg-rose-100 text-rose-700'
                                        : 'bg-[#EADBCC]/60 text-[#5E5B54]'
                                }`}
                              >
                                {booking.status === 'completed' ||
                                booking.status === 'completion_reported'
                                  ? booking.stripe_transfer_id
                                    ? '完了・Stripe送金済'
                                    : booking.payout_method === 'manual_bank'
                                      ? '完了・運営振込対象'
                                      : booking.transfer_error
                                        ? '完了・送金手続き中'
                                        : '完了報告済'
                                  : booking.status === 'confirmed'
                                    ? '予約確定・実施待ち'
                                    : booking.status === 'cancelled'
                                      ? 'キャンセル・返金済'
                                      : '日程調整中・未決済'}
                              </span>
                              <span className="text-xs text-[#5E5B54] font-en font-bold">
                                ID: {booking.id}
                              </span>
                            </div>
                            <h3 className="font-heading text-sm sm:text-base font-bold text-[#2C2B29] leading-snug">
                              {booking.service?.title || 'マンツーマンレッスン'}
                            </h3>
                            <div className="text-xs text-[#5E5B54] space-y-0.5">
                              <div>
                                受講生徒: <strong className="text-[#2C2B29]">{booking.student_name}</strong> 様
                                {booking.student_age ? `（${booking.student_age}）` : ''}
                              </div>
                              <div>
                                日時:{' '}
                                <strong className="text-[#2C2B29] font-en">
                                  {slotFormatted
                                    ? `${slotFormatted.date} ${slotFormatted.timeRange}`
                                    : '日時確認中'}
                                </strong>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-col sm:flex-row sm:items-center justify-between lg:justify-end gap-3 w-full lg:w-auto shrink-0 pt-3 lg:pt-0 border-t lg:border-t-0 border-[#EADBCC]/70">
                            <div className="text-left sm:text-left lg:text-right flex sm:block items-baseline justify-between gap-2">
                              <span className="text-[10px] text-[#5E5B54] block font-bold">
                                受講料 / コーチ受取
                              </span>
                              <div className="flex sm:block items-baseline gap-1.5">
                                <span className="font-en text-xs text-[#5E5B54]">
                                  ¥{booking.total_amount.toLocaleString()}
                                </span>
                                <span className="font-en text-sm font-extrabold text-[#3E8E84] sm:block">
                                  → ¥{booking.coach_payout.toLocaleString()}
                                </span>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:flex sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                              <Link
                                href={`/chat?room=${booking.id}&role=coach`}
                                className="w-full sm:w-auto h-10 px-4 rounded-full bg-white border border-[#EADBCC] hover:border-[#2C2B29] font-bold text-xs text-[#2C2B29] flex items-center justify-center transition-colors whitespace-nowrap"
                              >
                                <span>チャットを開く</span>
                              </Link>

                              {booking.status === 'confirmed' && (
                                isAfterLessonEnd ? (
                                  <button
                                    type="button"
                                    disabled={isSubmittingCompletion}
                                    onClick={() => handleCompleteLesson(booking.id)}
                                    className="w-full sm:w-auto h-10 px-4 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                                  >
                                    {isSubmittingCompletion ? (
                                      <>
                                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                                        <span>完了報告・送金処理中...</span>
                                      </>
                                    ) : (
                                      <>
                                        <Check className="w-4 h-4 shrink-0" strokeWidth={2} />
                                        <span>指導完了を報告</span>
                                      </>
                                    )}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled
                                    title="不正防止のため、レッスン終了時刻を過ぎるまで完了報告できません"
                                    className="w-full sm:w-auto h-10 px-4 rounded-full bg-[#EADBCC]/60 text-[#5E5B54] font-bold text-xs flex items-center justify-center gap-1.5 cursor-not-allowed whitespace-nowrap"
                                  >
                                    <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                                    <span>終了時刻後に報告可</span>
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-8 text-center text-[#5E5B54] bg-[#FDFBF7] rounded-2xl text-xs border border-[#EADBCC]">
                    現在、確定した予約はありません。
                  </div>
                )}
              </div>

              {/* 03. 送金履歴（Stripe Transfer / 銀行振込履歴） */}
              <div className="bg-white p-4 sm:p-6 md:p-8 rounded-3xl border border-[#EADBCC] shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="font-en text-[10px] font-extrabold tracking-widest uppercase text-[#3E8E84] block mb-0.5">
                      03 / TRANSFER &amp; PAYOUT HISTORY
                    </span>
                    <h2 className="font-heading text-base sm:text-lg font-bold text-[#2C2B29]">
                      報酬送金履歴
                    </h2>
                    <p className="text-xs text-[#5E5B54] mt-0.5">
                      完了報告済みレッスンの Stripe 残高送金状況（毎月10日に登録銀行口座へ自動入金）を確認できます。
                    </p>
                  </div>
                </div>

                {transferHistoryBookings.length === 0 ? (
                  <div className="p-6 text-center text-[#5E5B54] bg-[#FDFBF7] rounded-2xl text-xs border border-[#EADBCC]">
                    完了・送金済みの報酬履歴はまだありません。
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-[#EADBCC]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#FDFBF7] border-b border-[#EADBCC] text-[#5E5B54] font-bold">
                        <tr>
                          <th className="py-3 px-4">完了・送金日時</th>
                          <th className="py-3 px-4">レッスン / 受講生徒</th>
                          <th className="py-3 px-4">報酬額</th>
                          <th className="py-3 px-4">送金状態</th>
                          <th className="py-3 px-4">Transfer ID / 入金予定</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EADBCC]/70 bg-white">
                        {transferHistoryBookings.map((b) => {
                          const hasTransfer = Boolean(b.stripe_transfer_id);
                          const isReversed = Boolean(b.stripe_transfer_reversal_id);
                          const isManual =
                            !hasTransfer &&
                            !b.transfer_error &&
                            (b.payout_method === 'manual_bank' || !profile.stripe_account_id);

                          return (
                            <tr key={b.id} className="hover:bg-[#FDFBF7]/70">
                              <td className="py-3 px-4 font-en text-[#5E5B54] whitespace-nowrap">
                                {formatDateTimeJst(
                                  b.transfer_created_at || b.completed_at || b.completion_reported_at || b.created_at
                                )}
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-bold text-[#2C2B29]">
                                  {b.service?.title || 'マンツーマンレッスン'}
                                </div>
                                <div className="text-[11px] text-[#5E5B54]">
                                  生徒: {b.student_name} 様
                                </div>
                              </td>
                              <td className="py-3 px-4 font-en font-extrabold text-[#3E8E84] whitespace-nowrap">
                                ¥{b.coach_payout.toLocaleString()}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                {isReversed ? (
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                                    返金に伴い送金取消済
                                  </span>
                                ) : hasTransfer ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                                    <ArrowUpRight className="w-3 h-3" />
                                    <span>Stripe残高へ送金済</span>
                                  </span>
                                ) : isManual ? (
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                    手動振込対象（月末締め・翌月10日払）
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-bold">
                                    送金手続き中（運営確認中）
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-[11px] text-[#5E5B54]">
                                {hasTransfer ? (
                                  <div>
                                    <span className="font-mono text-[#2C2B29] block">
                                      {b.stripe_transfer_id}
                                    </span>
                                    <span>毎月10日 登録銀行口座へ自動入金</span>
                                  </div>
                                ) : isManual ? (
                                  <span>月末締め・翌月10日 運営より銀行振込</span>
                                ) : (
                                  <span>自動再送金待ち</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* 04. 出品中レッスン商品一覧 ＆ 新規出品 */}
              <div className="bg-white p-4 sm:p-6 md:p-8 rounded-3xl border border-[#EADBCC] shadow-xs space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="font-en text-[10px] font-extrabold tracking-widest uppercase text-[#3E8E84] block mb-0.5">
                      04 / SERVICES
                    </span>
                    <h2 className="font-heading text-lg sm:text-xl font-bold text-[#2C2B29]">
                      出品レッスン商品（自由価格設定）
                    </h2>
                    <p className="text-xs text-[#5E5B54] mt-0.5">
                      最低料金5,000円（税込）以上・交通費込みで自由に出品できます。
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={!isCoachApproved}
                    title={
                      !isCoachApproved
                        ? '運営による審査承認後にレッスン商品を出品できます'
                        : undefined
                    }
                    onClick={handleOpenCreateModal}
                    className="w-full sm:w-auto h-11 px-5 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Plus className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                    <span>
                      {isCoachApproved ? '新しいレッスンを出品' : '審査承認後に出品可能'}
                    </span>
                  </button>
                </div>

                {/* 保護者がいま求めている種目・エリア（需要データ連携：実データのみ表示） */}
                <div className="p-4 rounded-2xl bg-[#FDFBF7] border border-[#EADBCC] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2C2B29]">
                      <Sparkles className="w-4 h-4 text-[#E3644F] shrink-0" strokeWidth={1.75} />
                      <span>保護者がいま探している種目・エリア（リクエスト需要）</span>
                    </span>
                    {demandTrends.length > 0 && (
                      <span className="text-[10px] font-bold text-[#5E5B54]">
                        タップで需要に合わせたレッスンを出品できます
                      </span>
                    )}
                  </div>
                  {demandTrends.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {demandTrends.slice(0, 4).map((trend) => (
                        <button
                          key={trend.key}
                          type="button"
                          onClick={() =>
                            handleCreateFromDemand(trend.sportName, trend.areaName)
                          }
                          className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#FCE7A2]/45 border border-[#EADBCC] hover:border-[#E3644F] text-left transition-colors cursor-pointer inline-flex items-center gap-2"
                        >
                          <span className="text-[11px] font-bold text-[#2C2B29]">
                            {trend.areaName} × {trend.sportName}
                          </span>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#E3644F]/12 text-[#E3644F] font-en">
                            {trend.count}件
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#5E5B54]">
                      現在、保護者からの種目・エリアリクエストはありません。
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {services.map((srv) => (
                    <div
                      key={srv.id}
                      className="p-5 rounded-2xl border border-[#EADBCC] bg-[#FDFBF7] hover:bg-white hover:border-[#E3644F] transition-all flex flex-col justify-between"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-[#3E8E84] bg-[#3E8E84]/10 px-2.5 py-0.5 rounded-full">
                            #{srv.sport_category}
                          </span>
                          <span className="font-en text-xl font-extrabold text-[#2C2B29]">
                            ¥{srv.price.toLocaleString()}
                            <span className="text-xs font-sans text-[#5E5B54] font-normal"> / 60分</span>
                          </span>
                        </div>

                        <h3 className="font-heading font-bold text-[#2C2B29] text-base leading-snug">
                          {srv.title}
                        </h3>
                        <p className="text-xs text-[#5E5B54] line-clamp-2 leading-relaxed">
                          {srv.description}
                        </p>

                        <div className="text-[11px] text-[#5E5B54]">
                          対応エリア: <strong className="text-[#2C2B29]">{srv.target_areas.join('、')}</strong>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-[#EADBCC] mt-4 space-y-2.5 text-xs">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                          <span className="text-[#3E8E84] font-bold text-[11px] inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#3E8E84] shrink-0" />
                            <span>公開中（ポータル掲載）</span>
                          </span>
                          <span className="text-[#5E5B54] font-bold">
                            対象: {srv.target_ages}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {profile.id && canPublishSlots ? (
                            <Link
                              href={`/coaches/${profile.id}`}
                              target="_blank"
                              className="h-8 px-3 rounded-full bg-white border border-[#EADBCC] hover:border-[#3E8E84] text-[#3E8E84] text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                            >
                              <ExternalLink className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                              <span>ページ確認</span>
                            </Link>
                          ) : profile.id && isCoachApproved ? (
                            <span className="h-8 px-3 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold inline-flex items-center gap-1">
                              <Lock className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                              <span>Stripe連携完了後に公開</span>
                            </span>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(srv)}
                            className="h-8 px-3 rounded-full bg-white border border-[#EADBCC] hover:border-[#2C2B29] text-[#2C2B29] text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                            <span>編集</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteService(srv.id)}
                            className="h-8 px-3 rounded-full bg-white border border-rose-200 hover:bg-rose-50 text-rose-600 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                            <span>削除</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 05. 空きコマ登録カレンダー（connect_status = 'active' 条件） */}
              <div className="bg-white p-4 sm:p-6 md:p-8 rounded-3xl border border-[#EADBCC] shadow-xs space-y-6">
                <div>
                  <span className="font-en text-[10px] font-extrabold tracking-widest uppercase text-[#E3644F] block mb-0.5">
                    05 / AVAILABILITY SLOTS
                  </span>
                  <h2 className="font-heading text-lg sm:text-xl font-bold text-[#2C2B29]">
                    空きコマ登録カレンダー
                  </h2>
                  <p className="text-xs text-[#5E5B54] mt-0.5">
                    指導可能な日時を登録すると、保護者がカレンダーから即時予約・決済できるようになります。
                  </p>
                </div>

                {!canPublishSlots && (
                  <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-xs text-amber-900">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-bold">
                          空き枠の公開・予約受付には Stripe Connect の有効化が必要です（現在：{connectMeta.label}）
                        </p>
                        <p className="text-[11px] text-amber-800">
                          公開プロフィール掲載および初回レッスンの空き枠公開・予約確定は、審査承認と Stripe Connect での本人確認・振込口座登録の完了（有効化）が条件となります。
                        </p>
                      </div>
                    </div>
                    {isCoachApproved && (
                      <button
                        type="button"
                        onClick={handleStripeConnect}
                        disabled={isConnectingStripe}
                        className="h-9 px-4 rounded-full bg-[#2C2B29] hover:bg-[#3E8E84] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-50"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Stripe Connect 手続きへ</span>
                      </button>
                    )}
                  </div>
                )}

                {/* コマ追加フォーム */}
                <form
                  onSubmit={handleAddSlot}
                  className={`p-4 sm:p-5 rounded-2xl bg-[#FDFBF7] border border-[#EADBCC] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end ${
                    !canPublishSlots ? 'opacity-60' : ''
                  }`}
                >
                  <div className="lg:col-span-3">
                    <label htmlFor="slot-date" className="block text-[11px] font-bold text-[#2C2B29] mb-1">
                      指導可能日
                    </label>
                    <input
                      id="slot-date"
                      type="date"
                      required
                      disabled={!canPublishSlots}
                      value={newSlotDate}
                      onChange={(e) => setNewSlotDate(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-[#EADBCC] text-xs font-bold text-[#2C2B29] bg-white disabled:cursor-not-allowed"
                    />
                  </div>

                  <div className="lg:col-span-2">
                    <label htmlFor="slot-time" className="block text-[11px] font-bold text-[#2C2B29] mb-1">
                      開始時刻（60分枠）
                    </label>
                    <input
                      id="slot-time"
                      type="time"
                      required
                      disabled={!canPublishSlots}
                      value={newSlotTime}
                      onChange={(e) => setNewSlotTime(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl border border-[#EADBCC] text-xs font-bold text-[#2C2B29] bg-white disabled:cursor-not-allowed"
                    />
                  </div>

                  <div className="lg:col-span-5">
                    <label htmlFor="slot-service" className="block text-[11px] font-bold text-[#2C2B29] mb-1">
                      適用するレッスン商品
                    </label>
                    <div className="relative">
                      <select
                        id="slot-service"
                        disabled={!canPublishSlots}
                        value={selectedServiceForSlot}
                        onChange={(e) => setSelectedServiceForSlot(e.target.value)}
                        style={{
                          WebkitAppearance: 'none',
                          MozAppearance: 'none',
                          appearance: 'none',
                          backgroundImage: 'none',
                        }}
                        className="w-full h-10 pl-3 pr-9 py-2 rounded-xl border border-[#EADBCC] text-xs font-bold text-[#2C2B29] bg-white leading-normal appearance-none cursor-pointer focus:outline-none focus:border-[#E3644F] disabled:cursor-not-allowed"
                      >
                        {services.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.sport_category}: {s.title}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="w-4 h-4 text-[#5E5B54] pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
                        strokeWidth={1.75}
                      />
                    </div>
                  </div>

                  <div className="lg:col-span-2">
                    <button
                      type="submit"
                      disabled={!canPublishSlots}
                      className="w-full h-10 px-4 rounded-full bg-[#2C2B29] hover:bg-[#E3644F] text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Plus className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                      <span>空き枠を追加</span>
                    </button>
                  </div>
                </form>

                {/* 登録済みスロット一覧 */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                  {slots.map((slot) => {
                    const { date: datePart, timeRange: timePart } = formatSlotDateTimeJst(
                      slot.start_time,
                      slot.end_time
                    );

                    return (
                      <div
                        key={slot.id}
                        className={`p-3.5 rounded-2xl border flex items-center justify-between gap-2 ${
                          slot.is_booked
                            ? 'bg-gray-100 border-[#EADBCC] opacity-60'
                            : 'bg-[#FDFBF7] border-[#EADBCC] hover:border-[#E3644F]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <Clock className="w-4 h-4 text-[#E3644F] shrink-0" strokeWidth={1.75} />
                          <div className="min-w-0 flex-1">
                            <div className="font-en text-xs font-extrabold text-[#2C2B29] whitespace-nowrap">
                              {datePart} {timePart}
                            </div>
                            <span className="text-[10px] text-[#5E5B54] font-bold truncate block">
                              {slot.service?.title}
                            </span>
                          </div>
                        </div>

                        {!slot.is_booked && (
                          <button
                            type="button"
                            onClick={() => handleDeleteSlot(slot.id)}
                            className="text-[#5E5B54] hover:text-[#E3644F] p-1.5 rounded-full hover:bg-[#E3644F]/10 transition-colors cursor-pointer shrink-0"
                            title="枠を削除"
                          >
                            <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
      </main>

      {/* 新規出品・編集モーダル */}
      {showServiceModal && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => {
            setShowServiceModal(false);
            setEditingServiceId(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#2C2B29]/60 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#FDFBF7] w-full max-w-lg max-h-[calc(100dvh-2rem)] rounded-3xl shadow-2xl border border-[#EADBCC] overflow-hidden flex flex-col"
          >
            <div className="p-5 bg-[#2C2B29] text-white flex items-center justify-between shrink-0">
              <h3 className="font-heading font-bold text-base">
                {editingServiceId ? 'レッスン商品の編集' : 'レッスン商品の新規出品'}
              </h3>
              <button
                onClick={() => {
                  setShowServiceModal(false);
                  setEditingServiceId(null);
                }}
                className="text-white/80 hover:text-white p-1 cursor-pointer"
              >
                <X className="w-5 h-5" strokeWidth={1.75} />
              </button>
            </div>

            <form onSubmit={handleCreateService} className="p-6 space-y-4 text-xs overflow-y-auto flex-1">
              <div>
                <label htmlFor="service-title" className="block font-bold text-[#2C2B29] mb-1">
                  レッスンタイトル <span className="text-[#E3644F]">*</span>
                </label>
                <input
                  id="service-title"
                  type="text"
                  required
                  placeholder="例: 【世田谷】運動会で1等賞！足が速くなる走り方特訓 60分"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-white text-xs font-bold text-[#2C2B29] focus:outline-none focus:border-[#E3644F]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="service-cat" className="block font-bold text-[#2C2B29] mb-1">
                    種目カテゴリー
                  </label>
                  <div className="relative">
                    <select
                      id="service-cat"
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      style={{
                        WebkitAppearance: 'none',
                        MozAppearance: 'none',
                        appearance: 'none',
                        backgroundImage: 'none',
                      }}
                      className="w-full h-11 pl-3 pr-9 py-2.5 rounded-xl border border-[#EADBCC] text-xs font-bold text-[#2C2B29] bg-white leading-normal appearance-none cursor-pointer focus:outline-none focus:border-[#E3644F]"
                    >
                      {SPORT_CATEGORIES.map((sport) => (
                        <option key={sport.slug} value={sport.name}>
                          {sport.name}
                        </option>
                      ))}
                      {!SPORT_CATEGORIES.some((s) => s.name === newCategory) && (
                        <option value={newCategory}>{newCategory}</option>
                      )}
                    </select>
                    <ChevronDown
                      className="w-4 h-4 text-[#5E5B54] pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
                      strokeWidth={1.75}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="service-price" className="block font-bold text-[#2C2B29] mb-1">
                    指導料金（5,000円〜100,000円） <span className="text-[#E3644F]">*</span>
                  </label>
                  <input
                    id="service-price"
                    type="number"
                    min={5000}
                    max={100000}
                    step={500}
                    required
                    value={newPrice}
                    onChange={(e) => setNewPrice(Number(e.target.value))}
                    className="w-full h-11 px-3 rounded-xl border border-[#EADBCC] bg-white text-xs font-en font-bold text-[#2C2B29]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="service-areas" className="block font-bold text-[#2C2B29] mb-1">
                  対応エリア・公園名タグ（カンマ区切り）
                </label>
                <input
                  id="service-areas"
                  type="text"
                  required
                  value={newAreas}
                  onChange={(e) => setNewAreas(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-white text-xs font-bold text-[#2C2B29]"
                />
              </div>

              <div>
                <label htmlFor="service-desc" className="block font-bold text-[#2C2B29] mb-1">
                  レッスンの流れ・指導内容
                </label>
                <textarea
                  id="service-desc"
                  rows={3}
                  required
                  placeholder="1. 準備体操とフォーム診断 2. 基礎ドリル 3. 実践測定..."
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full p-3 rounded-xl border border-[#EADBCC] bg-white text-xs text-[#2C2B29] leading-relaxed"
                />
              </div>

              <div>
                <label htmlFor="service-req" className="block font-bold text-[#2C2B29] mb-1">
                  持ち物・集合にあたってのお願い
                </label>
                <input
                  id="service-req"
                  type="text"
                  placeholder="動きやすい服装、水筒、タオルをご持参ください。"
                  value={newReq}
                  onChange={(e) => setNewReq(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-white text-xs text-[#2C2B29]"
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  className="w-full h-12 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white font-bold text-sm transition-colors shadow-sm cursor-pointer"
                >
                  {editingServiceId ? 'この内容で更新する' : 'この内容で出品する'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <KidsCoachFooter />
    </div>
  );
}
