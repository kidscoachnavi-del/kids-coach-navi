'use client';

import React, { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import KidsCoachNavbar from '@/components/kids-coach/Navbar';
import KidsCoachFooter from '@/components/kids-coach/Footer';
import {
  Lock,
  Shield,
  Calendar,
  Clock,
  MapPin,
  ArrowRight,
  Loader2,
  Star,
  CreditCard,
  AlertCircle,
} from 'lucide-react';

interface LiveSlotData {
  id: string;
  start_time: string;
  end_time: string;
  service: {
    id: string;
    title: string;
    price: number;
    duration_minutes: number;
    target_areas?: string[] | null;
  } | null;
  coach: {
    id: string;
    display_name: string;
    title: string;
    avatar_url?: string | null;
    avg_rating?: number | string | null;
    total_completed_lessons?: number | null;
  } | null;
}

const SLOT_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ISO日時文字列を日本時間（Asia/Tokyo）の YYYY-MM-DD / HH:mm へ変換する
 */
function formatSlotJstDateTime(startIso: string, endIso: string): {
  datePart: string;
  timePart: string;
} {
  const startDate = new Date(startIso);
  const endDate = new Date(endIso);

  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return {
      datePart: startIso.slice(0, 10),
      timePart: `${startIso.slice(11, 16)} - ${endIso.slice(11, 16)}`,
    };
  }

  const datePart = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(startDate);

  const timeFormatter = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  return {
    datePart,
    timePart: `${timeFormatter.format(startDate)} - ${timeFormatter.format(endDate)}`,
  };
}

export default function CheckoutPage() {
  const params = useParams();
  const slotId = params?.slotId as string;
  const isValidSlotId = Boolean(slotId && SLOT_UUID_REGEX.test(slotId));

  const [slotFetchState, setSlotFetchState] = useState<{
    slotId: string;
    slot: LiveSlotData | null;
    unavailableMessage: string | null;
  } | null>(null);

  const isLoading = isValidSlotId && slotFetchState?.slotId !== slotId;
  const liveSlotData =
    isValidSlotId && slotFetchState?.slotId === slotId
      ? slotFetchState.slot
      : null;
  const unavailableMessage =
    isValidSlotId && slotFetchState?.slotId === slotId
      ? slotFetchState.unavailableMessage
      : null;
  const isNotFound = !isLoading && (!liveSlotData || !liveSlotData.service || !liveSlotData.coach);

  // フォーム状態
  const [parentName, setParentName] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [membershipNumber, setMembershipNumber] = useState('');
  const [studentName, setStudentName] = useState('');
  const [studentAge, setStudentAge] = useState('');
  const [concern, setConcern] = useState('');
  const [agreedToTerms, setAgreedToTerms] = useState(false);

  // 決済処理・エラー状態
  const [isProcessing, setIsProcessing] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentRequiresLogin, setPaymentRequiresLogin] = useState(false);

  // 初回マウント時に実DBスロットを読み込む（同期 setState を避け Lint 準拠）
  useEffect(() => {
    if (!isValidSlotId) {
      return;
    }

    let cancelled = false;

    fetch(`/api/kcn/slots/${slotId}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return {
            slot: null,
            unavailableMessage:
              typeof data?.error === 'string' ? data.error : null,
          };
        }
        const fetched = data?.slot as LiveSlotData | null | undefined;
        if (!fetched || !fetched.service || !fetched.coach) {
          return { slot: null, unavailableMessage: null };
        }
        return { slot: fetched, unavailableMessage: null };
      })
      .then((result) => {
        if (cancelled) return;
        setSlotFetchState({
          slotId,
          slot: result.slot,
          unavailableMessage: result.unavailableMessage,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setSlotFetchState({
          slotId,
          slot: null,
          unavailableMessage: null,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [slotId, isValidSlotId]);

  /** Stripe Checkout 実API決済遷移 */
  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !agreedToTerms ||
      isProcessing ||
      !liveSlotData ||
      !liveSlotData.service ||
      !liveSlotData.coach
    ) {
      return;
    }

    setIsProcessing(true);
    setPaymentError(null);
    setPaymentRequiresLogin(false);

    try {
      const res = await fetch('/api/kcn/checkout/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slotId: liveSlotData.id,
          parentName: parentName.trim(),
          parentEmail: parentEmail.trim(),
          parentPhone: parentPhone.trim(),
          membershipNumber: membershipNumber.trim(),
          studentName: studentName.trim(),
          studentAge: studentAge.trim(),
          notes: concern.trim(),
          saveForFuture: false,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data?.checkoutUrl) {
        setPaymentError(data?.error || 'Stripe決済画面の作成に失敗しました。');
        setPaymentRequiresLogin(Boolean(data?.requiresLogin));
        setIsProcessing(false);
        return;
      }

      window.location.href = data.checkoutUrl;
    } catch {
      setPaymentError('通信エラーが発生しました。時間をおいて再度お試しください。');
      setIsProcessing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#FDFBF7] text-[#2C2B29] flex flex-col font-sans">
        <KidsCoachNavbar />
        <main className="flex-1 py-12 flex items-center justify-center px-4">
          <div className="bg-white rounded-3xl border border-[#EADBCC] p-8 sm:p-10 shadow-xs text-center max-w-md w-full space-y-3">
            <Loader2 className="w-7 h-7 animate-spin text-[#E3644F] mx-auto" strokeWidth={2} />
            <p className="text-sm font-bold text-[#2C2B29]">予約枠情報を読み込んでいます...</p>
            <p className="text-xs text-[#5E5B54]">少々お待ちください。</p>
          </div>
        </main>
        <KidsCoachFooter />
      </div>
    );
  }

  if (isNotFound || !liveSlotData || !liveSlotData.service || !liveSlotData.coach) {
    return (
      <div className="min-h-screen bg-[#FDFBF7] text-[#2C2B29] flex flex-col font-sans">
        <KidsCoachNavbar />
        <main className="flex-1 py-12 flex items-center justify-center px-4">
          <div className="bg-white rounded-3xl border border-[#EADBCC] p-6 sm:p-10 shadow-xs text-center max-w-lg w-full space-y-5">
            <div className="w-14 h-14 rounded-full bg-rose-50 text-[#E3644F] flex items-center justify-center mx-auto">
              <AlertCircle className="w-7 h-7" strokeWidth={2} />
            </div>
            <div className="space-y-2">
              <span className="inline-block text-[11px] font-bold text-[#E3644F] bg-[#E3644F]/10 px-3 py-1 rounded-full font-en">
                404 NOT FOUND
              </span>
              <h1 className="font-heading text-xl sm:text-2xl font-bold text-[#2C2B29] tracking-tight">
                ご指定の予約枠が見つかりませんでした
              </h1>
              <p className="text-xs sm:text-sm text-[#5E5B54] leading-relaxed">
                {unavailableMessage ||
                  'URLが正しくないか、この予約枠はすでに受付終了または削除された可能性があります。'}
                <br className="hidden sm:inline" />
                コーチ一覧から最新の空き枠をお選びください。
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <Link
                href="/#coaches"
                className="w-full sm:w-auto h-11 px-6 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors shadow-xs whitespace-nowrap"
              >
                <span>コーチ一覧から探す</span>
                <ArrowRight className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              </Link>
              <Link
                href="/"
                className="w-full sm:w-auto h-11 px-6 rounded-full bg-white border border-[#EADBCC] hover:bg-[#FDFBF7] text-[#2C2B29] font-bold text-xs sm:text-sm flex items-center justify-center transition-colors whitespace-nowrap"
              >
                トップページへ戻る
              </Link>
            </div>
          </div>
        </main>
        <KidsCoachFooter />
      </div>
    );
  }

  const slot = liveSlotData;
  const service = liveSlotData.service;
  const coach = liveSlotData.coach;
  const totalAmount = service.price;

  const { datePart, timePart } = formatSlotJstDateTime(slot.start_time, slot.end_time);

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#2C2B29] flex flex-col font-sans">
      <KidsCoachNavbar />

      <main className="flex-1 py-5 sm:py-8 md:py-12">
        <div className="max-w-4xl lg:max-w-5xl mx-auto px-3.5 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 md:gap-8 items-start">
            {/* 左側（スマホでは下部）：入力フォーム */}
            <div className="md:col-span-7 order-2 md:order-1 bg-white rounded-3xl border border-[#EADBCC] p-4 sm:p-6 md:p-8 shadow-xs space-y-5">
              <div>
                <span className="inline-block bg-[#FCE7A2] text-[#2C2B29] text-[11px] font-bold px-3 py-1 rounded-full mb-2">
                  入会金・月会費 ¥0（都度払い）
                </span>
                <h1 className="font-heading text-lg sm:text-2xl font-bold text-[#2C2B29] tracking-tight leading-snug">
                  お支払い・予約確定（カード決済）
                </h1>
                <p className="text-xs text-[#5E5B54] mt-1.5 leading-relaxed">
                  必要情報を入力して決済へお進みください。指導完了まで代金は安全に保護されます。
                </p>
              </div>

              <form onSubmit={handlePay} className="space-y-4 text-xs">
                {/* 保護者情報 */}
                <div className="space-y-3 pt-1">
                  <h2 className="font-heading text-xs font-bold text-[#2C2B29] uppercase tracking-wider">
                    01. 保護者様情報
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="parent-name" className="block font-bold text-[#2C2B29] mb-1">
                        保護者様のお名前 <span className="text-[#E3644F]">*</span>
                      </label>
                      <input
                        id="parent-name"
                        type="text"
                        required
                        autoComplete="name"
                        placeholder="例: 山田 花子"
                        value={parentName}
                        onChange={(e) => setParentName(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-[#FDFBF7] text-xs font-bold text-[#2C2B29] focus:outline-none focus:border-[#E3644F] focus:bg-white"
                      />
                    </div>

                    <div>
                      <label htmlFor="member-num" className="block font-bold text-[#2C2B29] mb-1">
                        会員番号（任意）
                      </label>
                      <input
                        id="member-num"
                        type="text"
                        placeholder="任意（お持ちの方のみ）"
                        value={membershipNumber}
                        onChange={(e) => setMembershipNumber(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-[#FDFBF7] text-xs font-bold text-[#2C2B29] focus:outline-none focus:border-[#E3644F] focus:bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="parent-email" className="block font-bold text-[#2C2B29] mb-1">
                        メールアドレス <span className="text-[#E3644F]">*</span>
                      </label>
                      <input
                        id="parent-email"
                        type="email"
                        required
                        autoComplete="email"
                        placeholder="example@email.com"
                        value={parentEmail}
                        onChange={(e) => setParentEmail(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-[#FDFBF7] text-xs font-bold text-[#2C2B29] focus:outline-none focus:border-[#E3644F] focus:bg-white"
                      />
                    </div>

                    <div>
                      <label htmlFor="parent-phone" className="block font-bold text-[#2C2B29] mb-1">
                        緊急連絡先（電話番号） <span className="text-[#E3644F]">*</span>
                      </label>
                      <input
                        id="parent-phone"
                        type="tel"
                        required
                        autoComplete="tel"
                        placeholder="090-1234-5678"
                        value={parentPhone}
                        onChange={(e) => setParentPhone(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-[#FDFBF7] text-xs font-bold text-[#2C2B29] focus:outline-none focus:border-[#E3644F] focus:bg-white"
                      />
                    </div>
                  </div>
                </div>

                {/* 生徒情報 */}
                <div className="space-y-3 pt-3 border-t border-[#EADBCC]">
                  <h2 className="font-heading text-xs font-bold text-[#2C2B29] uppercase tracking-wider">
                    02. お子様・受講情報
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="student-name" className="block font-bold text-[#2C2B29] mb-1">
                        お子様のお名前 <span className="text-[#E3644F]">*</span>
                      </label>
                      <input
                        id="student-name"
                        type="text"
                        required
                        placeholder="例: 山田 太郎"
                        value={studentName}
                        onChange={(e) => setStudentName(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-[#FDFBF7] text-xs font-bold text-[#2C2B29] focus:outline-none focus:border-[#E3644F] focus:bg-white"
                      />
                    </div>

                    <div>
                      <label htmlFor="student-age" className="block font-bold text-[#2C2B29] mb-1">
                        学年・年齢 <span className="text-[#E3644F]">*</span>
                      </label>
                      <input
                        id="student-age"
                        type="text"
                        required
                        placeholder="例: 小学2年生 (7歳)"
                        value={studentAge}
                        onChange={(e) => setStudentAge(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-[#FDFBF7] text-xs font-bold text-[#2C2B29] focus:outline-none focus:border-[#E3644F] focus:bg-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="concern-text" className="block font-bold text-[#2C2B29] mb-1">
                      現在のお悩み・レッスンで克服したいこと <span className="text-[#E3644F]">*</span>
                    </label>
                    <textarea
                      id="concern-text"
                      rows={2}
                      required
                      placeholder="例: 走るときに足が流れてしまう。運動会に向けてフォームを直したい。"
                      value={concern}
                      onChange={(e) => setConcern(e.target.value)}
                      className="w-full p-3 rounded-xl border border-[#EADBCC] bg-[#FDFBF7] text-xs text-[#2C2B29] leading-relaxed focus:outline-none focus:border-[#E3644F] focus:bg-white"
                    />
                  </div>
                </div>

                {/* お支払い方法（Stripe完全管理・当サイト非保持） */}
                <div className="space-y-3 pt-3 border-t border-[#EADBCC]">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <h2 className="font-heading text-xs font-bold text-[#2C2B29] uppercase tracking-wider whitespace-nowrap">
                      03. お支払い方法（Stripe 安全決済）
                    </h2>
                    <div className="flex items-center gap-1 text-[10px] font-bold text-[#3E8E84] whitespace-nowrap">
                      <Lock className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                      <span>Stripe 管理 / 当サイト非保持</span>
                    </div>
                  </div>

                  <div className="p-4 bg-[#FDFBF7] rounded-2xl border border-[#EADBCC]">
                    <div className="flex items-start gap-2.5">
                      <CreditCard className="w-4 h-4 text-[#3E8E84] shrink-0 mt-0.5" strokeWidth={1.75} />
                      <div className="space-y-1 text-[11px] text-[#5E5B54] leading-relaxed">
                        <p className="font-bold text-[#2C2B29]">
                          クレジットカード情報の入力・管理はすべて Stripe（ストライプ）で行います
                        </p>
                        <p>
                          この後の決済画面で Stripe がカード情報を安全に処理・管理するため、当サイト側でカード番号を入力・保持することは一切ありません。
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 初回予約時の利用規約・プライバシーポリシー同意（必須） */}
                <div className="p-3.5 rounded-2xl border border-[#EADBCC] bg-[#FDFBF7]">
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      required
                      checked={agreedToTerms}
                      onChange={(e) => setAgreedToTerms(e.target.checked)}
                      className="mt-0.5 rounded border-[#EADBCC] text-[#E3644F] focus:ring-[#E3644F]"
                    />
                    <span className="text-[11px] text-[#2C2B29] leading-relaxed">
                      <Link
                        href="/terms"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold text-[#3E8E84] underline hover:text-[#2f7169]"
                      >
                        利用規約（保護者・受講者様向け）
                      </Link>
                      、
                      <Link
                        href="/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold text-[#3E8E84] underline hover:text-[#2f7169]"
                      >
                        プライバシーポリシー
                      </Link>
                      および
                      <Link
                        href="/tokushoho"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold text-[#3E8E84] underline hover:text-[#2f7169]"
                      >
                        キャンセルポリシー（特商法表記）
                      </Link>
                      に同意します <span className="text-[#E3644F] font-bold">*</span>
                    </span>
                  </label>
                </div>

                {/* 決済エラー表示 */}
                {paymentError && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold space-y-2">
                    <p>{paymentError}</p>
                    {paymentRequiresLogin && (
                      <Link
                        href={`/login?redirectTo=${encodeURIComponent(`/checkout/${slotId}`)}`}
                        className="inline-flex items-center gap-1 text-[#3E8E84] underline hover:text-[#2f7169]"
                      >
                        <span>ログイン画面へ進む（メールリンクでログイン可能）</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </Link>
                    )}
                  </div>
                )}

                {/* 決済確定ボタン */}
                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={isProcessing || !agreedToTerms}
                    className="w-full h-12 px-4 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-sm whitespace-nowrap"
                  >
                    {isProcessing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" strokeWidth={1.75} />
                        <span>Stripe 決済処理中...</span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                        <span>Stripe で ¥{totalAmount.toLocaleString()} を決済する</span>
                      </>
                    )}
                  </button>
                  <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#5E5B54] mt-2.5 font-bold whitespace-nowrap">
                    <Shield className="w-3.5 h-3.5 text-[#3E8E84] shrink-0" strokeWidth={1.75} />
                    <span>前日正午までキャンセル無料</span>
                  </div>
                </div>
              </form>
            </div>

            {/* 右側（スマホでは上部に表示）：注文サマリーカード */}
            <div className="md:col-span-5 order-1 md:order-2 bg-white rounded-3xl border border-[#EADBCC] p-4 sm:p-6 shadow-xs space-y-4 md:sticky md:top-24">
              <h3 className="font-heading text-sm font-bold text-[#2C2B29] pb-2.5 border-b border-[#EADBCC]">
                ご予約レッスン内容
              </h3>

              {/* コーチ情報 */}
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#FCE7A2] border border-[#2C2B29]/25 flex items-center justify-center font-heading font-bold text-lg text-[#2C2B29] shrink-0">
                  {coach.display_name.charAt(0)}
                </div>
                <div className="min-w-0">
                  <span className="inline-block text-[10px] font-bold text-[#3E8E84] bg-[#3E8E84]/10 px-2 py-0.5 rounded-full">
                    担当コーチ
                  </span>
                  <div className="font-heading font-bold text-sm text-[#2C2B29] mt-0.5">{coach.display_name} コーチ</div>
                  {Number(coach.total_completed_lessons || 0) > 0 ? (
                    <span className="inline-flex items-center gap-1 text-[10px] text-[#5E5B54] font-bold font-en whitespace-nowrap">
                      <Star className="w-3 h-3 fill-[#E3644F] text-[#E3644F] shrink-0" strokeWidth={1.75} />
                      <span>{coach.avg_rating} (指導実績{coach.total_completed_lessons}件)</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[10px] text-[#5E5B54] font-bold whitespace-nowrap">
                      <span>新規登録コーチ</span>
                    </span>
                  )}
                </div>
              </div>

              {/* レッスン商品概要 */}
              <div className="p-3.5 sm:p-4 rounded-2xl bg-[#FDFBF7] space-y-2 text-xs border border-[#EADBCC]">
                <div className="font-bold text-[#2C2B29] leading-relaxed">{service.title}</div>
                <div className="flex items-center gap-1.5 text-[#5E5B54]">
                  <Calendar className="w-3.5 h-3.5 text-[#E3644F] shrink-0" strokeWidth={1.75} />
                  <span className="font-en whitespace-nowrap">{datePart}</span>
                </div>
                <div className="flex items-center gap-1.5 text-[#5E5B54]">
                  <Clock className="w-3.5 h-3.5 text-[#E3644F] shrink-0" strokeWidth={1.75} />
                  <span className="font-en whitespace-nowrap">{timePart} ({service.duration_minutes}分個別指導)</span>
                </div>
                <div className="flex items-start gap-1.5 text-[#5E5B54]">
                  <MapPin className="w-3.5 h-3.5 text-[#E3644F] shrink-0 mt-0.5" strokeWidth={1.75} />
                  <span className="leading-relaxed">
                    {(service.target_areas || []).join('・') || '対応エリアはチャットで調整'}
                  </span>
                </div>
              </div>

              {/* 最終お支払い金額（内訳なしの明朗単一料金） */}
              <div className="pt-3 border-t border-[#EADBCC] flex flex-wrap justify-between items-end gap-2">
                <div>
                  <span className="font-bold text-xs text-[#2C2B29] block">お支払い金額</span>
                  <span className="text-[10px] text-[#5E5B54] whitespace-nowrap">税込・交通費込（追加費用なし）</span>
                </div>
                <span className="font-en text-2xl font-extrabold text-[#E3644F] whitespace-nowrap shrink-0">
                  ¥{totalAmount.toLocaleString()}
                </span>
              </div>
            </div>
          </div>
        </div>
      </main>

      <KidsCoachFooter />
    </div>
  );
}
