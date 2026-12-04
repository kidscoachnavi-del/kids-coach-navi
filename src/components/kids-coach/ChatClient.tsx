'use client';

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import KidsCoachNavbar from '@/components/kids-coach/Navbar';
import type { ChatInitialData, KcnChatRoomRecord } from '@/lib/kcn-chat';
import {
  Booking,
  ChatMessage,
  validateChatMessage,
} from '@/types/kids-coach-db';
import {
  evaluateIntegratedRoomChatState,
  SAFETY_REPORT_CATEGORIES,
  type SafetyReportCategory,
} from '@/lib/kcn-chat-safety';
import {
  Search,
  Send,
  MessageSquareText,
  X,
  Trash2,
  Shield,
  ShieldAlert,
  Lock,
  ChevronLeft,
  Calendar,
  CheckCheck,
  CheckCircle2,
  CreditCard,
  Clock,
  ChevronRight,
  Layers,
  Flag,
  RefreshCw,
} from 'lucide-react';

/** メッセージ時刻をJST（Asia/Tokyo）の短い表記（例: 12/3 15:30）に整形する */
function formatShortTime(raw: string): string {
  if (!raw) return '';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    return raw;
  }
  const parts = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  const hour = parts.find((p) => p.type === 'hour')?.value;
  const minute = parts.find((p) => p.type === 'minute')?.value;
  if (month && day && hour && minute) {
    return `${Number(month)}/${Number(day)} ${hour}:${minute}`;
  }
  return raw;
}

/** ISO日時文字列からJST（Asia/Tokyo）の日時ラベル（例: 12/3 15:00〜16:00）を組み立てる */
function formatSlotLabel(startRaw?: string, endRaw?: string): string {
  if (!startRaw || !endRaw) return '日程調整中';
  const startDate = new Date(startRaw);
  const endDate = new Date(endRaw);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return '日程調整中';
  }
  const startParts = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(startDate);
  const endParts = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(endDate);

  const month = startParts.find((p) => p.type === 'month')?.value;
  const day = startParts.find((p) => p.type === 'day')?.value;
  const startHour = startParts.find((p) => p.type === 'hour')?.value;
  const startMin = startParts.find((p) => p.type === 'minute')?.value;
  const endHour = endParts.find((p) => p.type === 'hour')?.value;
  const endMin = endParts.find((p) => p.type === 'minute')?.value;

  if (!month || !day || !startHour || !startMin || !endHour || !endMin) {
    return '日程調整中';
  }
  return `${Number(month)}/${Number(day)} ${startHour}:${startMin}〜${endHour}:${endMin}`;
}

/** 予約の日程ステータスと決済ステータスをDB実ステータス基準で一元判定して返す */
function getBookingMeta(booking: Booking, isConfirmingPayment: boolean) {
  const isCancelled = booking.status === 'cancelled';
  const isPaid =
    !isCancelled &&
    (Boolean(booking.stripe_payment_intent_id) ||
      booking.status === 'confirmed' ||
      booking.status === 'completion_reported' ||
      booking.status === 'completed');

  const scheduleStatus = isCancelled
    ? { label: 'キャンセル済', className: 'bg-rose-50 text-rose-700' }
    : booking.status === 'completed'
      ? { label: '受講完了', className: 'bg-[#FCE7A2]/80 text-[#2C2B29]' }
      : booking.status === 'completion_reported'
        ? { label: '確認保留中', className: 'bg-[#E3644F]/15 text-[#E3644F]' }
        : isPaid
          ? { label: '日程確定', className: 'bg-[#D2E7DF]/75 text-[#3E8E84]' }
          : isConfirmingPayment
            ? { label: '決済確認中', className: 'bg-sky-50 text-sky-700' }
            : { label: '日程調整中', className: 'bg-[#F3EFE8] text-[#5E5B54]' };

  const paymentStatus = isCancelled
    ? { label: '返金・取消済', className: 'bg-rose-100 text-rose-700' }
    : isPaid
      ? { label: '支払い完了', className: 'bg-[#3E8E84] text-white' }
      : isConfirmingPayment
        ? { label: '決済確認中', className: 'bg-sky-100 text-sky-800' }
        : { label: '未決済', className: 'bg-[#FCE7A2] text-[#8A5A00]' };

  return { isPaid, isConfirmingPayment: !isPaid && !isCancelled && isConfirmingPayment, scheduleStatus, paymentStatus };
}

/** ルーム内の予約並び順（確認保留 → 確定予定 → 調整中・未決済 → 受講完了） */
function sortRoomBookings(list: Booking[]): Booking[] {
  const rank = (status: Booking['status']) => {
    if (status === 'completion_reported') return 0;
    if (status === 'confirmed') return 1;
    if (status === 'pending') return 2;
    if (status === 'completed') return 3;
    return 4;
  };
  return [...list].sort((a, b) => {
    const diff = rank(a.status) - rank(b.status);
    if (diff !== 0) return diff;
    return (a.slot?.start_time || '').localeCompare(b.slot?.start_time || '');
  });
}

export interface ChatClientProps {
  initialData?: ChatInitialData | null;
  initialAuthRequired?: boolean;
  initialError?: string | null;
  loginRedirectTo?: string;
}

export default function ChatClient({
  initialData = null,
  initialAuthRequired = false,
  initialError = null,
  loginRedirectTo = '/chat',
}: ChatClientProps) {
  const [bookings, setBookings] = useState<Booking[]>(
    initialData?.bookings ?? []
  );
  const [roomsMeta, setRoomsMeta] = useState<KcnChatRoomRecord[]>(
    initialData?.roomsMeta ?? []
  );
  const currentUser = initialData?.currentUser ?? null;

  const hasParentRole = useMemo(() => {
    if (!currentUser) return false;
    return (
      currentUser.isAdmin ||
      currentUser.role === 'parent' ||
      bookings.some((b) => b.parent_id === currentUser.id)
    );
  }, [currentUser, bookings]);

  const hasCoachRole = useMemo(() => {
    if (!currentUser) return false;
    return (
      currentUser.isAdmin ||
      currentUser.isCoach ||
      bookings.some((b) => b.coach_id === currentUser.id)
    );
  }, [currentUser, bookings]);

  const canSwitchRole = hasParentRole && hasCoachRole;

  const defaultRole: 'parent' | 'coach' = useMemo(() => {
    if (!currentUser) return 'parent';
    if (currentUser.isCoach && !currentUser.isAdmin) {
      const hasOwnParentBooking = bookings.some(
        (b) => b.parent_id === currentUser.id
      );
      const hasOwnCoachBooking = bookings.some(
        (b) => b.coach_id === currentUser.id
      );
      if (hasOwnCoachBooking || !hasOwnParentBooking) return 'coach';
    }
    return 'parent';
  }, [currentUser, bookings]);

  // 表示視点（生徒・保護者 / コーチ）
  const [activeRole, setActiveRole] = useState<'parent' | 'coach'>(defaultRole);

  // 検索・フィルタ状態
  const [searchQuery, setSearchQuery] = useState('');
  const [roomFilter, setRoomFilter] = useState<'all' | 'unread' | 'deleted'>('all');
  const [sportFilter, setSportFilter] = useState<string>('all');

  // 全メッセージ・削除状態（roomKey単位）・決済直後確認状態
  const [messages, setMessages] = useState<ChatMessage[]>(
    initialData?.messages ?? []
  );
  const [deletedMap, setDeletedMap] = useState<
    Record<string, { role: 'parent' | 'coach'; deletedAt: string | null } | null>
  >(() => {
    const initial: Record<
      string,
      { role: 'parent' | 'coach'; deletedAt: string | null } | null
    > = {};
    for (const room of initialData?.roomsMeta ?? []) {
      if (room.deletedByRole) {
        initial[room.roomKey] = {
          role: room.deletedByRole,
          deletedAt: room.deletedAt || null,
        };
      }
    }
    return initial;
  });
  const [suspendedMap, setSuspendedMap] = useState<
    Record<
      string,
      {
        isSuspended: boolean;
        suspendedReason: string | null;
        hasOpenSafetyReport: boolean;
      }
    >
  >(() => {
    const initial: Record<
      string,
      {
        isSuspended: boolean;
        suspendedReason: string | null;
        hasOpenSafetyReport: boolean;
      }
    > = {};
    for (const room of initialData?.roomsMeta ?? []) {
      if (room.isSuspended || room.hasOpenSafetyReport) {
        initial[room.roomKey] = {
          isSuspended: Boolean(room.isSuspended),
          suspendedReason: room.suspendedReason || null,
          hasOpenSafetyReport: Boolean(room.hasOpenSafetyReport),
        };
      }
    }
    return initial;
  });
  const [paidReturnBookingId, setPaidReturnBookingId] = useState<string | null>(null);
  const [showPaidBanner, setShowPaidBanner] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const roomIdByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const room of roomsMeta) {
      map.set(room.roomKey, room.id);
    }
    return map;
  }, [roomsMeta]);

  const firstRoomKey = useMemo(() => {
    const first = bookings[0];
    return first ? `${first.parent_id}__${first.coach_id}` : '';
  }, [bookings]);

  // 選択中のトークルーム（parentId__coachId）と、各ルーム内で選択中の予約ID
  const [selectedRoomKey, setSelectedRoomKey] = useState<string>(firstRoomKey);
  const [selectedBookingByRoom, setSelectedBookingByRoom] = useState<
    Record<string, string>
  >({});

  // スマホ用：トーク画面を開いているかどうか
  const [mobileShowRoom, setMobileShowRoom] = useState(false);

  // 入力欄・定型文・削除確認・安全通報・規約警告状態
  const [inputText, setInputText] = useState('');
  const [showQuickTemplates, setShowQuickTemplates] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeletingRoom, setIsDeletingRoom] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportCategory, setReportCategory] =
    useState<SafetyReportCategory>('safety_rule_violation');
  const [reportDetails, setReportDetails] = useState('');
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportSuccess, setReportSuccess] = useState<string | null>(null);
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const [warningAlert, setWarningAlert] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isSendingRef = useRef(false);
  const initializedUrlRef = useRef(false);

  useEffect(() => {
    isSendingRef.current = isSending;
  }, [isSending]);

  /** サーバーから最新の予約・ルーム・メッセージ一覧を取得する */
  const refreshChatData = useCallback(async (showSpinner = false) => {
    if (initialAuthRequired || !currentUser || isSendingRef.current) return;
    if (showSpinner) setIsRefreshing(true);
    try {
      const res = await fetch('/api/kcn/chat/messages', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as ChatInitialData;
      if (!data || !Array.isArray(data.bookings)) return;

      setBookings(data.bookings);
      if (Array.isArray(data.roomsMeta)) {
        setRoomsMeta(data.roomsMeta);
        const nextDeleted: Record<
          string,
          { role: 'parent' | 'coach'; deletedAt: string | null } | null
        > = {};
        const nextSuspended: Record<
          string,
          {
            isSuspended: boolean;
            suspendedReason: string | null;
            hasOpenSafetyReport: boolean;
          }
        > = {};
        for (const r of data.roomsMeta) {
          if (r.deletedByRole) {
            nextDeleted[r.roomKey] = {
              role: r.deletedByRole,
              deletedAt: r.deletedAt || null,
            };
          }
          if (r.isSuspended || r.hasOpenSafetyReport) {
            nextSuspended[r.roomKey] = {
              isSuspended: Boolean(r.isSuspended),
              suspendedReason: r.suspendedReason || null,
              hasOpenSafetyReport: Boolean(r.hasOpenSafetyReport),
            };
          }
        }
        setDeletedMap(nextDeleted);
        setSuspendedMap(nextSuspended);
      }
      if (Array.isArray(data.messages)) {
        setMessages(data.messages);
      }
    } catch {
      // 次回ポーリングまたは手動更新で再試行
    } finally {
      if (showSpinner) setIsRefreshing(false);
    }
  }, [initialAuthRequired, currentUser]);

  /** 既読状態をサーバーへ永続化する（当事者のみ） */
  const persistRoomReadStatus = useCallback(
    async (roomId: string | null, parentId: string, coachId: string) => {
      if (!roomId || !currentUser) return;
      if (currentUser.id !== parentId && currentUser.id !== coachId) return;
      try {
        await fetch('/api/kcn/chat/messages', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomId }),
        });
      } catch {
        // ネットワークエラー時は次回選択時に再試行
      }
    },
    [currentUser]
  );

  // URLパラメータ（?room=...&paid=1&role=coach）からの初期反映（初回のみ）
  useEffect(() => {
    if (initialAuthRequired || !initialData || initializedUrlRef.current) return;
    initializedUrlRef.current = true;

    try {
      const search = new URLSearchParams(window.location.search);
      const roomParam = search.get('room');
      const roleParam = search.get('role');
      const paidParam = search.get('paid') === '1';

      if (roleParam === 'coach' && hasCoachRole) {
        setActiveRole('coach');
      } else if (roleParam === 'parent' && hasParentRole) {
        setActiveRole('parent');
      }

      if (roomParam) {
        const matchedBooking = bookings.find((b) => b.id === roomParam);
        if (matchedBooking) {
          const rKey = `${matchedBooking.parent_id}__${matchedBooking.coach_id}`;
          setSelectedRoomKey(rKey);
          setSelectedBookingByRoom((prev) => ({ ...prev, [rKey]: matchedBooking.id }));
          setMobileShowRoom(true);
        } else {
          const matchedRoomMeta = roomsMeta.find(
            (r) => r.id === roomParam || r.roomKey === roomParam
          );
          if (matchedRoomMeta) {
            setSelectedRoomKey(matchedRoomMeta.roomKey);
            setMobileShowRoom(true);
          }
        }
      }

      if (paidParam) {
        setShowPaidBanner(true);
        if (roomParam) {
          setPaidReturnBookingId(roomParam);
        } else if (bookings[0]?.id) {
          setPaidReturnBookingId(bookings[0].id);
        }
      }
    } catch {
      // ストレージ・URL処理不可環境は無視
    }
  }, [initialAuthRequired, initialData, bookings, roomsMeta, hasCoachRole, hasParentRole]);

  // タブ表示中の定期ポーリング（通常10秒間隔／決済確認待ち中は3秒間隔）
  const isWaitingPaymentWebhook = useMemo(() => {
    if (!showPaidBanner || !paidReturnBookingId) return false;
    const target = bookings.find((b) => b.id === paidReturnBookingId);
    if (!target) return true;
    return target.status === 'pending' && !target.stripe_payment_intent_id;
  }, [showPaidBanner, paidReturnBookingId, bookings]);

  useEffect(() => {
    if (initialAuthRequired || initialError || !currentUser) return;

    const intervalMs = isWaitingPaymentWebhook ? 3000 : 10000;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshChatData(false);
      }
    }, intervalMs);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refreshChatData(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [initialAuthRequired, initialError, currentUser, isWaitingPaymentWebhook, refreshChatData]);

  const quickTemplates = [
    'こちらの日程と場所でお願いしたいです。',
    '待ち合わせ場所に到着しました。',
    '交通状況により5分ほど遅れます。',
    '当日の持ち物の確認をさせていただけますか？',
    '本日はありがとうございました！次回のレッスンについても相談できますか？',
  ];

  // 生徒×コーチの相手ごとにトークルームを集約構築
  const rooms = useMemo(() => {
    const groupMap = new Map<string, Booking[]>();
    bookings.forEach((booking) => {
      const rKey = `${booking.parent_id}__${booking.coach_id}`;
      const list = groupMap.get(rKey) || [];
      list.push(booking);
      groupMap.set(rKey, list);
    });

    return Array.from(groupMap.entries()).map(([roomKey, rawBookings]) => {
      const sortedBookings = sortRoomBookings(rawBookings);
      const bookingIds = new Set(sortedBookings.map((b) => b.id));
      const roomMessages = messages
        .filter((m) => bookingIds.has(m.booking_id))
        .sort((a, b) => a.created_at.localeCompare(b.created_at));
      const lastMessage = roomMessages[roomMessages.length - 1];
      const unreadCount = roomMessages.filter(
        (m) => !m.is_read && m.sender_role !== activeRole
      ).length;
      const deletedInfo = deletedMap[roomKey] || null;
      const deletedBy = deletedInfo?.role || null;
      const deletedAt = deletedInfo?.deletedAt || null;
      const safetyState = suspendedMap[roomKey] || {
        isSuspended: false,
        suspendedReason: null,
        hasOpenSafetyReport: false,
      };
      const chatState = evaluateIntegratedRoomChatState({
        bookings: sortedBookings.map((b) => ({
          status: b.status,
          slotEndTime: b.slot?.end_time ?? null,
          createdAt: b.created_at ?? null,
        })),
        deletedByRole: deletedBy,
        deletedAt,
        isSuspended: safetyState.isSuspended,
        suspendedReason: safetyState.suspendedReason,
        hasOpenSafetyReport: safetyState.hasOpenSafetyReport,
      });
      const primaryBooking = sortedBookings[0];
      const bookingMetas = sortedBookings.map((b) => ({
        booking: b,
        meta: getBookingMeta(
          b,
          Boolean(showPaidBanner && paidReturnBookingId === b.id)
        ),
      }));
      const unpaidCount = bookingMetas.filter((item) => !item.meta.isPaid).length;
      const hasUpcoming = chatState.hasUpcomingBooking;

      return {
        roomKey,
        dbRoomId: roomIdByKey.get(roomKey) || null,
        parentId: primaryBooking.parent_id,
        coachId: primaryBooking.coach_id,
        bookings: sortedBookings,
        bookingIds,
        bookingMetas,
        primaryBooking,
        roomMessages,
        lastMessage,
        unreadCount,
        deletedBy: chatState.reason === 'deleted' ? deletedBy : null,
        safetyState,
        chatState,
        unpaidCount,
        hasUpcoming,
      };
    });
  }, [bookings, messages, deletedMap, suspendedMap, activeRole, showPaidBanner, paidReturnBookingId, roomIdByKey]);

  // トークルームに存在する種目一覧を抽出（重複除去）
  const availableSports = useMemo(() => {
    const set = new Set<string>();
    rooms.forEach(({ bookings: roomBookings }) => {
      roomBookings.forEach((b) => {
        if (b.service?.sport_category) {
          set.add(b.service.sport_category);
        }
      });
    });
    return Array.from(set);
  }, [rooms]);

  // 検索とタブ（状態・種目）による絞り込み
  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rooms.filter(
      ({ primaryBooking, bookings: roomBookings, lastMessage, unreadCount, deletedBy }) => {
        if (roomFilter === 'unread' && unreadCount === 0) return false;
        if (roomFilter === 'deleted' && !deletedBy) return false;
        if (
          sportFilter !== 'all' &&
          !roomBookings.some((b) => b.service?.sport_category === sportFilter)
        ) {
          return false;
        }
        if (!q) return true;

        const coachName = primaryBooking.coach?.display_name || '';
        const studentName = primaryBooking.student_name || '';
        const serviceTitles = roomBookings.map((b) => b.service?.title || '').join(' ');
        const sports = roomBookings.map((b) => b.service?.sport_category || '').join(' ');
        const lastText = lastMessage?.message || '';
        return (
          coachName.toLowerCase().includes(q) ||
          studentName.toLowerCase().includes(q) ||
          serviceTitles.toLowerCase().includes(q) ||
          sports.toLowerCase().includes(q) ||
          lastText.toLowerCase().includes(q)
        );
      }
    );
  }, [rooms, roomFilter, sportFilter, searchQuery]);

  // 現在選択中のルームと、ルーム内で選択中の予約
  const selectedRoom =
    rooms.find((r) => r.roomKey === selectedRoomKey) || rooms[0];
  const activeBookingId =
    (selectedRoom && selectedBookingByRoom[selectedRoom.roomKey]) ||
    selectedRoom?.primaryBooking.id;
  const selectedBookingItem =
    selectedRoom?.bookingMetas.find((item) => item.booking.id === activeBookingId) ||
    selectedRoom?.bookingMetas[0];
  const selectedBooking = selectedBookingItem?.booking;
  const selectedMeta = selectedBookingItem?.meta;
  const selectedMessages = selectedRoom?.roomMessages || [];
  const selectedDeletedBy = selectedRoom?.deletedBy || null;
  const isPartyMember = Boolean(
    currentUser &&
      selectedRoom &&
      (currentUser.id === selectedRoom.parentId ||
        currentUser.id === selectedRoom.coachId)
  );
  const chatState = selectedRoom?.chatState || {
    isWritable: false,
    reason: 'locked_24h' as const,
    lockMessage: null,
    canDelete: false,
    deleteBlockReason: null,
    hasUpcomingBooking: false,
    hasWithin24hBooking: false,
    latestWritableUntil: null,
  };

  // 総未読数
  const totalUnreadCount = rooms.reduce((acc, r) => acc + r.unreadCount, 0);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selectedRoomKey, selectedMessages.length]);

  /** トークルームを選択し、相手からの未読メッセージを既読に更新（DB永続化含む）する */
  const handleSelectRoom = (
    roomKey: string,
    bookingIds: Set<string>,
    dbRoomId: string | null,
    parentId: string,
    coachId: string
  ) => {
    setSelectedRoomKey(roomKey);
    setMobileShowRoom(true);
    setShowDeleteConfirm(false);
    setShowQuickTemplates(false);
    setShowReportModal(false);
    setReportError(null);
    setReportSuccess(null);
    setWarningAlert(null);

    const hasUnread = messages.some(
      (m) => bookingIds.has(m.booking_id) && m.sender_role !== activeRole && !m.is_read
    );
    if (hasUnread) {
      setMessages((prev) =>
        prev.map((m) =>
          bookingIds.has(m.booking_id) && m.sender_role !== activeRole && !m.is_read
            ? { ...m, is_read: true }
            : m
        )
      );
      persistRoomReadStatus(dbRoomId, parentId, coachId);
    }
  };

  /** 定型文を入力欄にセットする */
  const handleSelectTemplate = (template: string) => {
    setInputText(template);
    setShowQuickTemplates(false);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  /** メッセージを送信する（中抜き防止フィルター適用＋実DB保存） */
  const handleSendMessage = async () => {
    if (
      !selectedBooking ||
      !selectedRoom ||
      !chatState.isWritable ||
      !currentUser ||
      !isPartyMember ||
      isSending
    ) {
      return;
    }
    const rawText = inputText;
    const trimmed = rawText.trim();
    if (!trimmed) return;
    if (trimmed.length > 2000) {
      setWarningAlert('メッセージは2000文字以内で入力してください。');
      return;
    }

    const check = validateChatMessage(trimmed);
    const senderName =
      activeRole === 'parent'
        ? `${currentUser.name}（保護者）`
        : `${selectedBooking.coach?.display_name || currentUser.name}（コーチ）`;

    const optimisticId = `msg-${Date.now()}`;
    const newMsg: ChatMessage = {
      id: optimisticId,
      booking_id: selectedBooking.id,
      sender_id: currentUser.id,
      sender_name: senderName,
      sender_role: activeRole,
      message: check.hasViolation ? check.maskedMessage : trimmed,
      is_read: false,
      created_at: new Date().toISOString(),
    };

    setWarningAlert(
      check.hasViolation
        ? `【規約警告】${check.reason} （該当: ${check.detectedWord}）`
        : null
    );
    setMessages((prev) => [...prev, newMsg]);
    setInputText('');
    setIsSending(true);

    try {
      const res = await fetch('/api/kcn/chat/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: selectedRoom.dbRoomId || '',
          bookingId: selectedBooking.id,
          message: trimmed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        setInputText(rawText);
        setWarningAlert(
          data?.error || 'このチャットは現在メッセージを送信できません。'
        );
        return;
      }

      // Webhook遅延等でルームが新規作成された場合は roomsMeta へ即時反映する
      if (typeof data?.roomId === 'string' && data.roomId && !selectedRoom.dbRoomId) {
        setRoomsMeta((prev) => [
          ...prev,
          {
            id: data.roomId,
            roomKey: selectedRoom.roomKey,
            parentId: selectedRoom.parentId,
            coachId: selectedRoom.coachId,
            deletedByRole: null,
            deletedAt: null,
            isSuspended: false,
            suspendedReason: null,
            hasOpenSafetyReport: false,
          },
        ]);
      }

      if (data?.message?.id) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === optimisticId
              ? {
                  ...m,
                  id: data.message.id,
                  message: data.message.message,
                  is_read: Boolean(data.message.is_read),
                  created_at: data.message.created_at,
                }
              : m
          )
        );
      }
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      setInputText(rawText);
      setWarningAlert('通信エラーが発生したため送信できませんでした。');
    } finally {
      setIsSending(false);
    }
  };

  /** 選択中のトークルームを削除する（進行中予約・通報停止中はAPI側でも拒否） */
  const handleDeleteChat = async () => {
    if (
      !selectedRoom ||
      !selectedRoom.chatState.canDelete ||
      !isPartyMember ||
      isDeletingRoom
    ) {
      return;
    }
    if (!selectedRoom.dbRoomId) {
      setWarningAlert('チャットルーム情報がまだ同期されていません。更新後に再度お試しください。');
      setShowDeleteConfirm(false);
      return;
    }
    setIsDeletingRoom(true);
    try {
      const res = await fetch(
        `/api/kcn/chat/rooms/${encodeURIComponent(selectedRoom.dbRoomId)}/delete`,
        { method: 'POST' }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setWarningAlert(data?.error || 'チャットの削除に失敗しました。');
        setShowDeleteConfirm(false);
        return;
      }
      setDeletedMap((prev) => ({
        ...prev,
        [selectedRoom.roomKey]: {
          role: activeRole,
          deletedAt: data?.deletedAt || new Date().toISOString(),
        },
      }));
      setShowDeleteConfirm(false);
      setShowQuickTemplates(false);
    } catch {
      setWarningAlert('通信エラーが発生したため削除できませんでした。');
    } finally {
      setIsDeletingRoom(false);
    }
  };

  /** 当事者限定：問題のあるやり取りを運営へ通報し、このチャットルームのみ一時停止する */
  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoom?.dbRoomId || isSubmittingReport) return;

    const trimmedDetails = reportDetails.trim();
    if (trimmedDetails.length < 5) {
      setReportError('状況を把握できるよう、5文字以上で詳細をご入力ください。');
      return;
    }

    setIsSubmittingReport(true);
    setReportError(null);
    setReportSuccess(null);
    try {
      const res = await fetch('/api/kcn/chat/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: selectedRoom.dbRoomId,
          bookingId: selectedBooking?.id,
          category: reportCategory,
          details: trimmedDetails,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReportError(data?.error || '通報の送信に失敗しました。');
        return;
      }

      setSuspendedMap((prev) => ({
        ...prev,
        [selectedRoom.roomKey]: {
          isSuspended: true,
          suspendedReason: data?.suspendedReason || '安全通報に基づく一時停止',
          hasOpenSafetyReport: true,
        },
      }));
      setShowReportModal(false);
      setShowDeleteConfirm(false);
      setShowQuickTemplates(false);
      setReportDetails('');
      setReportSuccess(
        '安全通報を受け付け、このチャットルームを一時停止しました。運営事務局が内容を確認いたします。'
      );
    } catch {
      setReportError('通信エラーが発生しました。時間をおいて再度お試しください。');
    } finally {
      setIsSubmittingReport(false);
    }
  };

  const loginHref =
    loginRedirectTo === '/chat'
      ? '/login?redirectTo=/chat'
      : `/login?redirectTo=${encodeURIComponent(loginRedirectTo)}`;

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#2C2B29] flex flex-col font-sans">
      <KidsCoachNavbar />

      <main className="flex-1 py-3 sm:py-5 flex flex-col">
        <div className="max-w-6xl w-full mx-auto px-3 sm:px-6 flex-1 flex flex-col gap-3">
          {/* 上部タイトル ＆ ロール切替（権限があるアカウントのみ） */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <h1 className="font-heading text-base sm:text-lg font-bold text-[#2C2B29]">
                チャット一覧・予約管理
              </h1>
              {!initialAuthRequired && !initialError && totalUnreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#3E8E84] text-white text-[11px] font-bold font-en">
                  未読 {totalUnreadCount}
                </span>
              )}
              {!initialAuthRequired && !initialError && currentUser && (
                <button
                  type="button"
                  onClick={() => refreshChatData(true)}
                  disabled={isRefreshing}
                  title="最新のメッセージ・予約状況を読み込む"
                  className="h-7 px-2.5 rounded-full bg-white border border-[#EADBCC] hover:border-[#3E8E84] text-[11px] font-bold text-[#5E5B54] hover:text-[#3E8E84] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>更新</span>
                </button>
              )}
            </div>

            {!initialAuthRequired && !initialError && currentUser && (
              canSwitchRole ? (
                <div className="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-2xl sm:rounded-full border border-[#EADBCC] text-[11px] sm:text-xs shadow-2xs">
                  <span className="text-[10px] text-[#5E5B54] font-bold px-2 whitespace-nowrap">
                    表示視点:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveRole('parent');
                      setShowDeleteConfirm(false);
                    }}
                    className={`px-3 py-1 rounded-full font-bold transition-all cursor-pointer whitespace-nowrap ${
                      activeRole === 'parent'
                        ? 'bg-[#E3644F] text-white'
                        : 'text-[#5E5B54] hover:bg-[#FDFBF7]'
                    }`}
                  >
                    生徒・保護者
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveRole('coach');
                      setShowDeleteConfirm(false);
                    }}
                    className={`px-3 py-1 rounded-full font-bold transition-all cursor-pointer whitespace-nowrap ${
                      activeRole === 'coach'
                        ? 'bg-[#3E8E84] text-white'
                        : 'text-[#5E5B54] hover:bg-[#FDFBF7]'
                    }`}
                  >
                    コーチ側で一覧を見る
                  </button>
                </div>
              ) : (
                <div className="bg-white px-3 py-1.5 rounded-full border border-[#EADBCC] text-[11px] font-bold text-[#5E5B54]">
                  {activeRole === 'coach' ? 'コーチアカウント' : '生徒・保護者アカウント'}：{currentUser.name}
                </div>
              )
            )}
          </div>

          {initialAuthRequired ? (
            <div className="bg-white rounded-3xl border border-[#EADBCC] p-6 sm:p-8 text-center space-y-3 mt-2">
              <p className="font-heading text-base font-bold text-[#2C2B29]">
                チャットの利用にはログインが必要です
              </p>
              {loginRedirectTo.includes('paid=1') && (
                <p className="text-xs font-bold text-[#3E8E84] bg-[#D2E7DF]/40 border border-[#3E8E84]/30 rounded-xl px-3.5 py-2 inline-block">
                  お支払いは完了しています。ログインするとコーチとの専用チャットが開きます。
                </p>
              )}
              <p className="text-xs text-[#5E5B54] leading-relaxed">
                ご予約やチャット内容の閲覧・メッセージ送信には、ご登録アカウントでのログインが必要です。
                <br />
                初めてご利用の方（パスワード未設定の方）は、ログイン画面の「メールリンク」タブからご登録メールアドレス宛にログインリンクを送信してください。
              </p>
              <Link
                href={loginHref}
                className="inline-flex h-10 px-5 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white text-xs font-bold items-center gap-1.5 transition-colors"
              >
                <span>ログイン画面へ進む</span>
              </Link>
            </div>
          ) : initialError ? (
            <div className="bg-rose-50 rounded-3xl border border-rose-200 p-6 text-center text-xs font-bold text-rose-700 mt-2">
              {initialError}
            </div>
          ) : (
            <>
              {/* 決済直後の完了／確認中通知バナー */}
              {showPaidBanner && (
                isWaitingPaymentWebhook ? (
                  <div className="p-3.5 rounded-2xl bg-sky-50 border border-sky-200 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-xs">
                      <RefreshCw className="w-4 h-4 text-sky-600 animate-spin shrink-0 mt-0.5" strokeWidth={2} />
                      <div className="space-y-0.5">
                        <p className="font-bold text-sky-900">
                          決済を確認しています…
                        </p>
                        <p className="text-[11px] text-sky-800">
                          Stripe の決済完了通知を反映中です。数秒で自動的に「支払い完了・日程確定」へ切り替わります。
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => refreshChatData(true)}
                      className="px-2.5 py-1 rounded-full bg-white border border-sky-300 text-[11px] font-bold text-sky-800 hover:bg-sky-100 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      今すぐ更新
                    </button>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-[#D2E7DF]/50 border border-[#3E8E84]/40 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-xs">
                      <CheckCircle2 className="w-4 h-4 text-[#3E8E84] shrink-0 mt-0.5" strokeWidth={2} />
                      <div className="space-y-0.5">
                        <p className="font-bold text-[#2C2B29]">
                          お支払いが完了し、レッスン日程が確定しました！
                        </p>
                        <p className="text-[11px] text-[#5E5B54]">
                          選択中のトークで当日の待ち合わせ場所や持ち物の確認を引き続き行えます。
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPaidBanner(false)}
                      aria-label="通知を閉じる"
                      className="p-1 rounded-full text-[#5E5B54] hover:text-[#2C2B29] cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" strokeWidth={1.75} />
                    </button>
                  </div>
                )
              )}

              {/* LINE風 2ペインチャットコンテナ */}
              <div className="bg-white rounded-3xl border border-[#EADBCC] shadow-xs flex-1 flex overflow-hidden min-h-[460px] sm:min-h-[560px] h-[calc(100dvh-185px)] sm:h-[calc(100dvh-205px)] max-h-[820px]">
                {/* 左ペイン：相手ごとのトークルーム一覧（スマホではルーム未選択時のみ表示） */}
                <aside
                  className={`w-full md:w-[350px] lg:w-[385px] shrink-0 border-r border-[#EADBCC] flex flex-col bg-white ${
                    mobileShowRoom ? 'hidden md:flex' : 'flex'
                  }`}
                >
                  {/* 検索バー＆絞り込みタブ */}
                  <div className="p-3 border-b border-[#EADBCC] space-y-2.5 bg-[#FDFBF7]/70">
                    <div className="relative">
                      <Search
                        className="w-4 h-4 text-[#8A857B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        strokeWidth={1.75}
                      />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={
                          activeRole === 'parent'
                            ? 'コーチ名・種目・メッセージで検索'
                            : '生徒名・種目・メッセージで検索'
                        }
                        className="w-full h-9 pl-9 pr-3 rounded-full border border-[#EADBCC] bg-white text-xs font-bold text-[#2C2B29] placeholder:text-[#8A857B] focus:outline-none focus:border-[#3E8E84]"
                      />
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px] font-bold">
                      {[
                        { key: 'all' as const, label: `すべて (${rooms.length})` },
                        { key: 'unread' as const, label: `未読 (${totalUnreadCount})` },
                        {
                          key: 'deleted' as const,
                          label: `削除済み (${rooms.filter((r) => r.deletedBy).length})`,
                        },
                      ].map((tab) => (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => setRoomFilter(tab.key)}
                          className={`px-3 py-1 rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                            roomFilter === tab.key
                              ? 'bg-[#2C2B29] text-white'
                              : 'bg-white text-[#5E5B54] border border-[#EADBCC] hover:border-[#3E8E84]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    {/* 種目フィルタ（横スクロール1行で縦幅を取らない設計） */}
                    {availableSports.length > 0 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[10px] font-bold">
                        <span className="text-[#8A857B] whitespace-nowrap shrink-0">
                          種目:
                        </span>
                        <button
                          type="button"
                          onClick={() => setSportFilter('all')}
                          className={`px-2.5 py-1 rounded-full transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            sportFilter === 'all'
                              ? 'bg-[#3E8E84] text-white'
                              : 'bg-white text-[#5E5B54] border border-[#EADBCC] hover:border-[#3E8E84]'
                          }`}
                        >
                          全種目
                        </button>
                        {availableSports.map((sport) => (
                          <button
                            key={sport}
                            type="button"
                            onClick={() => setSportFilter(sport)}
                            className={`px-2.5 py-1 rounded-full transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              sportFilter === sport
                                ? 'bg-[#3E8E84] text-white'
                                : 'bg-white text-[#5E5B54] border border-[#EADBCC] hover:border-[#3E8E84]'
                            }`}
                          >
                            {sport}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* トークルームリスト */}
                  <div className="flex-1 overflow-y-auto divide-y divide-[#EADBCC]/60">
                    {filteredRooms.length === 0 ? (
                      <div className="p-8 text-center text-xs text-[#8A857B] font-bold">
                        該当するトークはありません
                      </div>
                    ) : (
                      filteredRooms.map(
                        ({
                          roomKey,
                          dbRoomId,
                          parentId,
                          coachId,
                          bookings: roomBookings,
                          bookingIds,
                          bookingMetas,
                          primaryBooking,
                          lastMessage,
                          unreadCount,
                          deletedBy,
                          chatState: roomChatState,
                          unpaidCount,
                        }) => {
                          const isSelected = roomKey === selectedRoom?.roomKey;
                          const primaryMeta = bookingMetas[0]?.meta;
                          const studentDisplayName =
                            primaryBooking.student_name ||
                            primaryBooking.parent?.name ||
                            '生徒';
                          const partnerName =
                            activeRole === 'parent'
                              ? `${primaryBooking.coach?.display_name || '担当'} コーチ`
                              : `${studentDisplayName} 様`;
                          const avatarInitial =
                            activeRole === 'parent'
                              ? primaryBooking.coach?.display_name?.charAt(0) || 'コ'
                              : studentDisplayName.charAt(0) || '生';

                          return (
                            <button
                              key={roomKey}
                              type="button"
                              onClick={() =>
                                handleSelectRoom(
                                  roomKey,
                                  bookingIds,
                                  dbRoomId,
                                  parentId,
                                  coachId
                                )
                              }
                              className={`w-full text-left p-3 sm:p-3.5 flex items-start gap-2.5 sm:gap-3 transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#FCE7A2]/35'
                                  : 'hover:bg-[#FDFBF7]'
                              }`}
                            >
                              {/* アイコン（正方形・角丸） */}
                              {activeRole === 'parent' && primaryBooking.coach?.avatar_url ? (
                                <img
                                  src={primaryBooking.coach.avatar_url}
                                  alt={partnerName}
                                  className="w-12 h-12 rounded-2xl object-cover border border-[#EADBCC] shrink-0"
                                />
                              ) : (
                                <div className="w-12 h-12 rounded-2xl bg-[#FCE7A2] border border-[#2C2B29]/15 flex items-center justify-center font-heading font-bold text-base text-[#2C2B29] shrink-0">
                                  {avatarInitial}
                                </div>
                              )}

                              {/* トーク情報 */}
                              <div className="flex-1 min-w-0 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-bold text-xs sm:text-sm text-[#2C2B29] truncate">
                                      {partnerName}
                                    </span>
                                    {primaryBooking.service?.sport_category && (
                                      <span className="text-[9px] font-bold text-[#3E8E84] bg-[#D2E7DF]/60 px-1.5 py-0.5 rounded-md whitespace-nowrap shrink-0">
                                        {primaryBooking.service.sport_category}
                                      </span>
                                    )}
                                    {roomBookings.length > 1 && (
                                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#2C2B29] text-white text-[9px] font-bold whitespace-nowrap shrink-0">
                                        <Layers className="w-2.5 h-2.5" strokeWidth={2} />
                                        予約 {roomBookings.length}件
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[10px] text-[#8A857B] font-en whitespace-nowrap shrink-0">
                                    {lastMessage
                                      ? formatShortTime(lastMessage.created_at)
                                      : ''}
                                  </span>
                                </div>

                                {/* 代表予約の日程 ＆ 決済ステータス */}
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#FDFBF7] border border-[#EADBCC] text-[10px] font-bold text-[#2C2B29] font-en whitespace-nowrap">
                                    <Calendar className="w-2.5 h-2.5 text-[#E3644F] shrink-0" strokeWidth={2} />
                                    {formatSlotLabel(
                                      primaryBooking.slot?.start_time,
                                      primaryBooking.slot?.end_time
                                    )}
                                  </span>
                                  {primaryMeta && (
                                    <span
                                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md whitespace-nowrap ${primaryMeta.scheduleStatus.className}`}
                                    >
                                      {primaryMeta.scheduleStatus.label}
                                    </span>
                                  )}
                                  {unpaidCount > 0 ? (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#FCE7A2] text-[#8A5A00] whitespace-nowrap">
                                      {roomBookings.length > 1
                                        ? `未決済 ${unpaidCount}件`
                                        : '未決済'}
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#3E8E84] text-white whitespace-nowrap">
                                      支払い完了
                                    </span>
                                  )}
                                  {deletedBy && (
                                    <span className="text-[10px] font-bold text-[#E3644F] whitespace-nowrap">
                                      ・削除済
                                    </span>
                                  )}
                                  {!deletedBy && roomChatState.reason === 'suspended' && (
                                    <span className="text-[10px] font-bold text-rose-700 whitespace-nowrap">
                                      ・一時停止中
                                    </span>
                                  )}
                                  {!deletedBy && roomChatState.reason === 'locked_24h' && (
                                    <span className="text-[10px] font-bold text-[#8A857B] whitespace-nowrap">
                                      ・送信ロック
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center justify-between gap-2">
                                  <p
                                    className={`text-xs truncate ${
                                      unreadCount > 0
                                        ? 'font-bold text-[#2C2B29]'
                                        : 'text-[#5E5B54]'
                                    }`}
                                  >
                                    {lastMessage?.message || 'メッセージはまだありません'}
                                  </p>
                                  {unreadCount > 0 && (
                                    <span className="min-w-5 h-5 px-1.5 rounded-full bg-[#3E8E84] text-white text-[10px] font-bold font-en flex items-center justify-center shrink-0">
                                      {unreadCount}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>
                          );
                        }
                      )
                    )}
                  </div>
                </aside>

                {/* 右ペイン：選択中のトーク画面（スマホではルーム選択時のみ表示） */}
                <section
                  className={`flex-1 flex flex-col min-w-0 bg-[#FDFBF7] ${
                    mobileShowRoom ? 'flex' : 'hidden md:flex'
                  }`}
                >
                  {selectedRoom && selectedBooking && selectedMeta ? (
                    <>
                      {/* トークルームヘッダー（スマホでも縦幅を取りすぎないコンパクト設計） */}
                      <div className="p-2.5 sm:p-4 bg-white border-b border-[#EADBCC] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => setMobileShowRoom(false)}
                              className="md:hidden p-1.5 -ml-1 rounded-full text-[#5E5B54] hover:bg-[#FDFBF7] cursor-pointer shrink-0"
                              aria-label="トーク一覧に戻る"
                            >
                              <ChevronLeft className="w-5 h-5" strokeWidth={2} />
                            </button>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <h2 className="font-heading text-sm sm:text-base font-bold text-[#2C2B29] truncate">
                                  {activeRole === 'parent'
                                    ? `${selectedBooking.coach?.display_name || '担当'} コーチ`
                                    : `${selectedBooking.student_name || selectedBooking.parent?.name || '生徒'} 様`}
                                </h2>
                                {selectedBooking.service?.sport_category && (
                                  <span className="text-[10px] font-bold text-[#3E8E84] bg-[#D2E7DF]/60 px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
                                    {selectedBooking.service.sport_category}
                                  </span>
                                )}
                                {selectedRoom.bookings.length > 1 && (
                                  <span className="hidden sm:inline-block text-[10px] font-bold text-[#2C2B29] bg-[#FCE7A2]/80 px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
                                    全{selectedRoom.bookings.length}件の予約を統合管理中
                                  </span>
                                )}
                              </div>
                              <p className="hidden sm:block text-[11px] text-[#5E5B54] font-bold truncate mt-0.5">
                                {selectedBooking.service?.title}
                              </p>
                              <p className="text-[10px] text-[#8A857B] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="font-mono text-[#5E5B54]">
                                  予約ID: {selectedBooking.id.slice(0, 8)}...
                                </span>
                                <span>キャンセル・日程変更は前日正午（12:00）まで無料（受信時刻基準）</span>
                                <Link
                                  href={`/contact?bookingId=${encodeURIComponent(selectedBooking.id)}`}
                                  className="font-bold text-[#3E8E84] underline hover:text-[#2f7169]"
                                >
                                  キャンセル・振替の連絡窓口（/contact）
                                </Link>
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isPartyMember && selectedRoom.dbRoomId && (
                              selectedRoom.safetyState.isSuspended ? (
                                <span className="h-7 sm:h-8 px-2.5 rounded-full border border-rose-200 bg-rose-50 text-[10px] sm:text-[11px] font-bold text-rose-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                                  <ShieldAlert className="w-3 h-3" strokeWidth={1.75} />
                                  <span>通報受付済・停止中</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReportError(null);
                                    setShowReportModal(true);
                                  }}
                                  title="安全上の懸念・規約違反を運営事務局へ通報する"
                                  className="h-7 sm:h-8 px-2.5 rounded-full border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-[10px] sm:text-[11px] font-bold text-rose-700 inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <Flag className="w-3 h-3" strokeWidth={1.75} />
                                  <span>通報する</span>
                                </button>
                              )
                            )}

                            {isPartyMember && !selectedDeletedBy && (
                              chatState.canDelete ? (
                                <button
                                  type="button"
                                  disabled={isDeletingRoom}
                                  onClick={() => setShowDeleteConfirm((prev) => !prev)}
                                  className="h-7 sm:h-8 px-2.5 rounded-full border border-[#EADBCC] bg-[#FDFBF7] hover:bg-[#E3644F]/10 hover:border-[#E3644F]/40 text-[10px] sm:text-[11px] font-bold text-[#5E5B54] hover:text-[#E3644F] inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                                >
                                  <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                                  <span>削除</span>
                                </button>
                              ) : (
                                <span
                                  title={
                                    chatState.deleteBlockReason ||
                                    '進行中の予約または通報対応中のため削除できません'
                                  }
                                  className="h-7 sm:h-8 px-2.5 rounded-full border border-[#EADBCC] bg-[#F3EFE8] text-[10px] sm:text-[11px] font-bold text-[#8A857B] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-not-allowed"
                                >
                                  <Lock className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                                  <span>
                                    {selectedRoom.safetyState.isSuspended ||
                                    selectedRoom.safetyState.hasOpenSafetyReport
                                      ? '通報対応中ロック'
                                      : '進行中ロック'}
                                  </span>
                                </span>
                              )
                            )}
                          </div>
                        </div>

                        {/* 複数予約がある場合の切り替えバー（横スクロール1行で縦幅を固定） */}
                        {selectedRoom.bookings.length > 1 && (
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10px] font-bold text-[#5E5B54]">
                              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                <Layers className="w-3 h-3 text-[#3E8E84]" strokeWidth={2} />
                                <span>予約一覧 ({selectedRoom.bookings.length}件)</span>
                              </span>
                              {selectedRoom.unpaidCount > 0 && (
                                <span className="text-[#8A5A00] whitespace-nowrap">
                                  未決済 {selectedRoom.unpaidCount}件
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                              {selectedRoom.bookingMetas.map(({ booking, meta }) => {
                                const isActiveTab = booking.id === selectedBooking.id;
                                return (
                                  <button
                                    key={booking.id}
                                    type="button"
                                    onClick={() =>
                                      setSelectedBookingByRoom((prev) => ({
                                        ...prev,
                                        [selectedRoom.roomKey]: booking.id,
                                      }))
                                    }
                                    className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                      isActiveTab
                                        ? 'bg-[#2C2B29] text-white border-[#2C2B29]'
                                        : 'bg-[#FDFBF7] text-[#2C2B29] border-[#EADBCC] hover:border-[#3E8E84]'
                                    }`}
                                  >
                                    <span className="font-en">
                                      {formatSlotLabel(
                                        booking.slot?.start_time,
                                        booking.slot?.end_time
                                      )}
                                    </span>
                                    <span
                                      className={`text-[9px] px-1.5 py-0.5 rounded-full ${
                                        meta.isPaid
                                          ? 'bg-[#3E8E84] text-white'
                                          : 'bg-[#FCE7A2] text-[#8A5A00]'
                                      }`}
                                    >
                                      {meta.isPaid ? '決済済' : '未決済'}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* 選択中予約の日程 ＆ 決済ステータス（スマホは1カードに凝縮、PCは2列） */}
                        <div className="p-2 sm:p-0 rounded-2xl sm:rounded-none bg-[#FDFBF7] sm:bg-transparent border border-[#EADBCC] sm:border-0 flex flex-col gap-1.5 sm:grid sm:grid-cols-2 sm:gap-2">
                          {/* 予約日程 */}
                          <div className="sm:p-2.5 sm:rounded-2xl sm:bg-[#FDFBF7] sm:border sm:border-[#EADBCC] flex items-center justify-between gap-2">
                            <div className="flex sm:block items-center gap-1.5 min-w-0">
                              <span className="hidden sm:block text-[10px] font-bold text-[#8A857B]">
                                予約日程
                              </span>
                              <span className="text-[11px] sm:text-xs font-bold text-[#2C2B29] font-en inline-flex items-center gap-1 sm:mt-0.5 whitespace-nowrap">
                                <Calendar className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#E3644F] shrink-0" strokeWidth={1.75} />
                                {formatSlotLabel(
                                  selectedBooking.slot?.start_time,
                                  selectedBooking.slot?.end_time
                                )}
                              </span>
                            </div>
                            <span
                              className={`text-[10px] font-bold px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full whitespace-nowrap shrink-0 ${selectedMeta.scheduleStatus.className}`}
                            >
                              {selectedMeta.scheduleStatus.label}
                            </span>
                          </div>

                          {/* 決済ステータス */}
                          <div className="pt-1.5 border-t border-[#EADBCC]/60 sm:border-t-0 sm:pt-0 sm:p-2.5 sm:rounded-2xl sm:bg-[#FDFBF7] sm:border sm:border-[#EADBCC] flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="hidden sm:block text-[10px] font-bold text-[#8A857B]">
                                決済ステータス
                              </span>
                              <div className="flex items-center gap-1.5 sm:mt-0.5">
                                <span className="text-[11px] sm:text-xs font-extrabold text-[#2C2B29] font-en whitespace-nowrap">
                                  ¥{selectedBooking.total_amount.toLocaleString()}
                                </span>
                                <span className="text-[10px] font-bold text-[#5E5B54] truncate">
                                  {selectedMeta.isPaid
                                    ? activeRole === 'parent'
                                      ? '当日現金不要'
                                      : '事前決済済'
                                    : activeRole === 'parent'
                                      ? 'お支払い前'
                                      : '入金待ち'}
                                </span>
                              </div>
                            </div>

                            {selectedMeta.isPaid ? (
                              <span className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-[#3E8E84] text-white text-[10px] font-bold whitespace-nowrap shrink-0">
                                <CheckCircle2 className="w-3 h-3 shrink-0" strokeWidth={2} />
                                <span>支払い完了</span>
                              </span>
                            ) : activeRole === 'parent' && selectedBooking.slot_id ? (
                              <Link
                                href={`/checkout/${selectedBooking.slot_id}`}
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 sm:py-1 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white text-[10px] font-bold whitespace-nowrap shrink-0 transition-colors"
                              >
                                <CreditCard className="w-3 h-3 shrink-0" strokeWidth={2} />
                                <span>事前決済へ</span>
                                <ChevronRight className="w-3 h-3 shrink-0" strokeWidth={2} />
                              </Link>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-[#FCE7A2] text-[#8A5A00] text-[10px] font-bold whitespace-nowrap shrink-0">
                                <Clock className="w-3 h-3 shrink-0" strokeWidth={2} />
                                <span>未決済</span>
                              </span>
                            )}
                          </div>
                        </div>

                        {/* 削除確認パネル */}
                        {showDeleteConfirm && chatState.canDelete && (
                          <div className="p-3 rounded-2xl bg-[#E3644F]/8 border border-[#E3644F]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                            <div className="text-[11px] text-[#2C2B29] space-y-0.5">
                              <p className="font-bold">
                                どちらかがチャットを削除すると、以降双方ともメッセージ送信できなくなります。削除しますか？
                              </p>
                              {(selectedRoom.hasUpcoming || selectedRoom.unpaidCount > 0) && (
                                <p className="text-[#E3644F] font-bold">
                                  ※このトークには実施予定または未決済の予約が含まれています。
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={isDeletingRoom}
                                onClick={() => setShowDeleteConfirm(false)}
                                className="px-3 py-1 rounded-full bg-white border border-[#EADBCC] text-[11px] font-bold text-[#5E5B54] cursor-pointer disabled:opacity-50"
                              >
                                キャンセル
                              </button>
                              <button
                                type="button"
                                disabled={isDeletingRoom}
                                onClick={handleDeleteChat}
                                className="px-3 py-1 rounded-full bg-[#E3644F] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                {isDeletingRoom ? '削除中...' : '削除する'}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* 安全通報完了バナー */}
                        {reportSuccess && (
                          <div className="p-3 rounded-2xl bg-[#D2E7DF]/60 border border-[#3E8E84]/40 text-[11px] text-[#2C2B29] flex items-start gap-2 font-bold">
                            <CheckCircle2 className="w-4 h-4 text-[#3E8E84] shrink-0 mt-0.5" strokeWidth={2} />
                            <span>{reportSuccess}</span>
                          </div>
                        )}

                        {/* 一時停止バナー */}
                        {chatState.reason === 'suspended' && (
                          <div className="p-3 rounded-2xl bg-rose-50 border border-rose-300 text-[11px] text-rose-900 flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2">
                              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" strokeWidth={1.75} />
                              <div className="space-y-0.5">
                                <p className="font-bold">
                                  安全通報を受け付けたため、このチャットルームは一時停止中です。
                                </p>
                                {selectedRoom.safetyState.suspendedReason && (
                                  <p className="text-[10px] text-rose-700 font-bold">
                                    区分：{selectedRoom.safetyState.suspendedReason}
                                  </p>
                                )}
                              </div>
                            </div>
                            <Link
                              href="/contact"
                              className="shrink-0 px-2.5 py-1 rounded-full bg-white border border-rose-300 text-[10px] font-bold text-rose-700 hover:bg-rose-100 whitespace-nowrap"
                            >
                              運営へ連絡
                            </Link>
                          </div>
                        )}

                        {/* 中抜き・安全規約警告アラート */}
                        {warningAlert && (
                          <div className="p-3 rounded-2xl bg-[#E3644F]/10 border border-[#E3644F]/30 text-[11px] text-[#2C2B29] flex items-start gap-2">
                            <ShieldAlert className="w-4 h-4 text-[#E3644F] shrink-0 mt-0.5" strokeWidth={1.75} />
                            <span>{warningAlert}</span>
                          </div>
                        )}
                      </div>

                      {/* メッセージログ */}
                      <div className="flex-1 p-4 sm:p-5 overflow-y-auto space-y-4">
                        <div className="text-center">
                          <span className="inline-block text-[10px] sm:text-[11px] font-bold text-[#5E5B54] bg-white px-3 py-1 rounded-full border border-[#EADBCC]">
                            レッスン終了から24時間後に安全保護のため自動ロックされます（次回予約で再開）
                          </span>
                        </div>

                        {selectedMeta.isPaid ? (
                          <div className="mx-auto max-w-md p-2.5 sm:p-3 rounded-2xl bg-white border border-[#3E8E84]/35 text-center space-y-0.5 shadow-2xs">
                            <div className="inline-flex items-center gap-1 text-[11px] font-bold text-[#3E8E84]">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                              <span>選択中の予約：日程確定・支払い完了</span>
                            </div>
                            <div className="text-[11px] text-[#5E5B54] font-bold">
                              予約日時：<span className="font-en text-[#2C2B29]">{formatSlotLabel(selectedBooking.slot?.start_time, selectedBooking.slot?.end_time)}</span> ／ <span className="font-en text-[#E3644F]">¥{selectedBooking.total_amount.toLocaleString()}</span>
                            </div>
                          </div>
                        ) : (
                          <div className="mx-auto max-w-md p-2.5 sm:p-3 rounded-2xl bg-[#FCE7A2]/35 border border-[#EADBCC] text-center space-y-0.5">
                            <div className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8A5A00]">
                              <Clock className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                              <span>選択中の予約：日程調整中・お支払い前</span>
                            </div>
                            <div className="text-[11px] text-[#5E5B54] font-bold">
                              希望日時：<span className="font-en text-[#2C2B29]">{formatSlotLabel(selectedBooking.slot?.start_time, selectedBooking.slot?.end_time)}</span> ／ <span className="font-en text-[#2C2B29]">¥{selectedBooking.total_amount.toLocaleString()}</span>
                            </div>
                          </div>
                        )}

                        {selectedMessages.map((msg) => {
                          const isMe = msg.sender_role === activeRole;
                          const formattedTime = formatShortTime(msg.created_at);

                          return (
                            <div
                              key={msg.id}
                              className={`flex flex-col ${
                                isMe ? 'items-end' : 'items-start'
                              }`}
                            >
                              <span className="text-[10px] font-bold text-[#5E5B54] mb-1 px-1">
                                {msg.sender_name}
                              </span>
                              <div className="flex items-end gap-2 max-w-[85%] sm:max-w-[78%]">
                                {isMe && (
                                  <div className="flex flex-col items-end shrink-0 text-[10px] text-[#8A857B] font-en leading-tight">
                                    {msg.is_read && (
                                      <span className="text-[9px] font-sans font-bold text-[#3E8E84] inline-flex items-center gap-0.5">
                                        <CheckCheck className="w-3 h-3" strokeWidth={2} />
                                        既読
                                      </span>
                                    )}
                                    <span className="whitespace-nowrap">{formattedTime}</span>
                                  </div>
                                )}
                                <div
                                  className={`p-3 rounded-2xl text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words ${
                                    isMe
                                      ? 'bg-[#3E8E84] text-white rounded-br-xs'
                                      : 'bg-white text-[#2C2B29] rounded-bl-xs border border-[#EADBCC]'
                                  }`}
                                >
                                  {msg.message}
                                </div>
                                {!isMe && (
                                  <span className="text-[10px] text-[#8A857B] font-en whitespace-nowrap shrink-0">
                                    {formattedTime}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                        <div ref={messagesEndRef} />
                      </div>

                      {/* 定型文選択パネル */}
                      {isPartyMember && chatState.isWritable && showQuickTemplates && (
                        <div className="p-3 bg-[#FDFBF7] border-t border-[#EADBCC] space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-[#2C2B29] flex items-center gap-1.5">
                              <MessageSquareText className="w-3.5 h-3.5 text-[#3E8E84]" strokeWidth={1.75} />
                              <span>定型文を選択（タップで入力欄に入ります）</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowQuickTemplates(false)}
                              aria-label="定型文パネルを閉じる"
                              className="p-1 rounded-full text-[#8A857B] hover:text-[#2C2B29] cursor-pointer"
                            >
                              <X className="w-4 h-4" strokeWidth={1.75} />
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {quickTemplates.map((tpl, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => handleSelectTemplate(tpl)}
                                className="px-3 py-1.5 rounded-xl bg-white hover:bg-[#FCE7A2]/55 text-[#2C2B29] border border-[#EADBCC] hover:border-[#E3644F] text-xs font-bold text-left transition-colors cursor-pointer"
                              >
                                {tpl}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* メッセージ入力エリア */}
                      <div className="p-3 bg-white border-t border-[#EADBCC]">
                        {!isPartyMember ? (
                          <div className="p-3 rounded-2xl text-xs font-bold flex items-center gap-2 border bg-slate-50 border-slate-200 text-slate-600">
                            <Shield className="w-4 h-4 text-[#3E8E84] shrink-0" strokeWidth={1.75} />
                            <span>
                              管理者閲覧モード（このルームの当事者ではないため、メッセージ送信・削除・通報は読み取り専用です）
                            </span>
                          </div>
                        ) : chatState.isWritable ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              handleSendMessage();
                            }}
                            className="flex items-center gap-2"
                          >
                            <button
                              type="button"
                              onClick={() => setShowQuickTemplates((prev) => !prev)}
                              aria-expanded={showQuickTemplates}
                              className={`h-10 px-3 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer whitespace-nowrap ${
                                showQuickTemplates
                                  ? 'bg-[#2C2B29] text-white border-[#2C2B29]'
                                  : 'bg-[#FDFBF7] text-[#2C2B29] border-[#EADBCC] hover:border-[#3E8E84] hover:text-[#3E8E84]'
                              }`}
                            >
                              <MessageSquareText className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                              <span>定型文</span>
                            </button>
                            <input
                              ref={inputRef}
                              type="text"
                              maxLength={2000}
                              placeholder="メッセージを入力（連絡先交換は不要です）"
                              value={inputText}
                              onChange={(e) => setInputText(e.target.value)}
                              className="flex-1 min-w-0 h-10 px-4 rounded-full border border-[#EADBCC] bg-[#FDFBF7] text-xs sm:text-sm font-bold text-[#2C2B29] focus:outline-none focus:border-[#E3644F] focus:bg-white"
                            />
                            <button
                              type="submit"
                              disabled={isSending}
                              aria-label="メッセージを送信"
                              className="w-10 h-10 rounded-full bg-[#E3644F] hover:bg-[#d05540] disabled:opacity-60 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                            >
                              <Send className="w-4 h-4" strokeWidth={1.75} />
                            </button>
                          </form>
                        ) : (
                          <div
                            className={`p-3 rounded-2xl text-xs font-bold flex flex-col sm:flex-row items-center justify-between gap-2 border ${
                              chatState.reason === 'suspended'
                                ? 'bg-rose-50 border-rose-300 text-rose-800'
                                : 'bg-[#FDFBF7] border-[#EADBCC] text-[#5E5B54]'
                            }`}
                          >
                            <div className="flex items-center gap-2 text-center sm:text-left">
                              <Lock
                                className={`w-4 h-4 shrink-0 ${
                                  chatState.reason === 'suspended'
                                    ? 'text-rose-600'
                                    : 'text-[#E3644F]'
                                }`}
                                strokeWidth={1.75}
                              />
                              <span>
                                {chatState.lockMessage ||
                                  'このチャットは現在メッセージ送信がロックされています。'}
                              </span>
                            </div>
                            {chatState.reason === 'suspended' && (
                              <Link
                                href="/contact"
                                className="shrink-0 px-3 py-1 rounded-full bg-white border border-rose-300 text-[11px] font-bold text-rose-700 hover:bg-rose-100 whitespace-nowrap"
                              >
                                お問い合わせ窓口へ
                              </Link>
                            )}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#5E5B54] font-bold mt-2 px-1">
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <Shield className="w-3.5 h-3.5 text-[#3E8E84] shrink-0" strokeWidth={1.75} />
                            <span>個人情報・安全保護フィルター稼働中（連絡先非公開）</span>
                          </span>
                          <span className="whitespace-nowrap">
                            レッスン終了24時間後または削除・通報停止時に送信ロック
                          </span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-[#FCE7A2]/60 border border-[#EADBCC] flex items-center justify-center">
                        <MessageSquareText className="w-6 h-6 text-[#3E8E84]" strokeWidth={1.75} />
                      </div>
                      <p className="font-heading text-sm font-bold text-[#2C2B29]">
                        進行中のチャットはまだありません
                      </p>
                      <p className="text-xs text-[#5E5B54] max-w-sm">
                        レッスンのご予約が完了すると、担当コーチ・保護者とのチャットルームが自動的に作成されます。
                      </p>
                    </div>
                  )}
                </section>
              </div>
            </>
          )}
        </div>
      </main>

      {/* 安全通報モーダル */}
      {showReportModal && selectedRoom?.dbRoomId && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!isSubmittingReport) setShowReportModal(false);
          }}
          className="fixed inset-0 z-50 bg-[#2C2B29]/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-lg rounded-3xl border border-[#EADBCC] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Flag className="w-4 h-4 shrink-0" strokeWidth={2} />
                <h3 className="font-heading text-sm sm:text-base font-bold">
                  安全上の懸念・規約違反を通報する
                </h3>
              </div>
              <button
                type="button"
                disabled={isSubmittingReport}
                onClick={() => setShowReportModal(false)}
                aria-label="閉じる"
                className="p-1.5 rounded-full text-white/80 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" strokeWidth={2} />
              </button>
            </div>

            <form onSubmit={handleSubmitReport} className="p-5 space-y-4">
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 leading-relaxed">
                通報を送信すると運営事務局へ直ちに通知され、証拠保全と安全確認のため
                <strong>このチャットルームのみ一時停止</strong>されます。
              </div>

              {reportError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-xs font-bold text-rose-700">
                  {reportError}
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#2C2B29]">
                  通報カテゴリ
                </label>
                <div className="space-y-1.5">
                  {SAFETY_REPORT_CATEGORIES.map((cat) => (
                    <label
                      key={cat.value}
                      className={`flex items-start gap-2.5 p-2.5 rounded-2xl border text-xs cursor-pointer transition-colors ${
                        reportCategory === cat.value
                          ? 'bg-rose-50/70 border-rose-400'
                          : 'bg-[#FDFBF7] border-[#EADBCC] hover:border-rose-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="safetyReportCategory"
                        value={cat.value}
                        checked={reportCategory === cat.value}
                        onChange={() => setReportCategory(cat.value)}
                        className="mt-0.5 accent-rose-600"
                      />
                      <div>
                        <div className="font-bold text-[#2C2B29]">{cat.label}</div>
                        <div className="text-[11px] text-[#5E5B54]">{cat.description}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="kcn-safety-report-details"
                  className="block text-xs font-bold text-[#2C2B29]"
                >
                  具体的な状況・メッセージ内容（必須・5文字以上）
                </label>
                <textarea
                  id="kcn-safety-report-details"
                  rows={4}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  disabled={isSubmittingReport}
                  placeholder="例：外部SNSでの連絡や、保護者不在でのレッスン実施を求められた 等"
                  className="w-full p-3 rounded-2xl border border-[#EADBCC] bg-[#FDFBF7] text-xs text-[#2C2B29] leading-relaxed focus:outline-none focus:border-rose-400 focus:bg-white disabled:opacity-60"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isSubmittingReport}
                  onClick={() => setShowReportModal(false)}
                  className="h-9 px-4 rounded-full bg-white border border-[#EADBCC] text-xs font-bold text-[#5E5B54] cursor-pointer disabled:opacity-50"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingReport}
                  className="h-9 px-4 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingReport ? '送信中...' : '通報してチャットを一時停止'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* チャット操作を邪魔しない最小限フッター */}
      <footer className="border-t border-[#EADBCC]/70 bg-[#FDFBF7] py-3 px-4 text-[11px] text-[#8A857B]">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>キッズコーチナビ</span>
          <span className="font-en">© 2026 SWIM PARTNERS</span>
        </div>
      </footer>
    </div>
  );
}
