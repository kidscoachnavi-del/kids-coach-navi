'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Coach, AvailableSlot } from '@/data/kids-coach-master';
import {
  Clock,
  ChevronRight,
  X,
  Lock,
  Loader2,
} from 'lucide-react';

interface BookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  coach: Coach;
  slot: AvailableSlot;
  durationMinutes?: number;
  priceAmount?: number;
}

export default function BookingModal({
  isOpen,
  onClose,
  coach,
  slot,
  durationMinutes,
  priceAmount,
}: BookingModalProps) {
  const effectiveDuration =
    slot.durationMinutes ?? durationMinutes ?? coach.durationMinutes ?? 60;
  const effectivePrice = slot.price ?? priceAmount ?? coach.hourlyRate;
  // フォーム状態
  const [parentName, setParentName] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [studentName, setStudentName] = useState('');
  const [childAge, setChildAge] = useState('');
  const [concern, setConcern] = useState('');
  const [location, setLocation] = useState('');
  const [phone, setPhone] = useState('');
  const [membershipNumber, setMembershipNumber] = useState('');

  // Stripe遷移状態・規約同意状態
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitRequiresLogin, setSubmitRequiresLogin] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmitToStripe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreedToTerms || isSubmitting) return;

    setIsSubmitting(true);
    setSubmitError(null);
    setSubmitRequiresLogin(false);

    try {
      const res = await fetch('/api/kcn/checkout/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slotId: slot.id,
          parentName: parentName.trim(),
          parentEmail: parentEmail.trim(),
          parentPhone: phone.trim(),
          membershipNumber: membershipNumber.trim(),
          studentName: studentName.trim(),
          studentAge: childAge.trim(),
          notes: `${concern.trim()}${location.trim() ? `（希望場所: ${location.trim()}）` : ''}`,
          saveForFuture: false,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data?.checkoutUrl) {
        setSubmitError(data?.error || '決済画面の起動に失敗しました。');
        setSubmitRequiresLogin(Boolean(data?.requiresLogin));
        setIsSubmitting(false);
        return;
      }

      window.location.href = data.checkoutUrl;
    } catch {
      setSubmitError('通信エラーが発生しました。時間をおいて再度お試しください。');
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="レッスン予約情報の入力"
        onClick={onClose}
        className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#2C2B29]/60 backdrop-blur-xs"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-[#FDFBF7] w-full max-w-lg max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] rounded-3xl shadow-2xl border border-[#EADBCC] overflow-hidden flex flex-col"
        >
          {/* モーダルヘッダー（常時上部固定） */}
          <div className="p-4 sm:p-5 bg-[#2C2B29] text-white flex items-center justify-between shrink-0">
            <div>
              <span className="font-en text-[10px] tracking-widest uppercase text-[#F7D668] block">
                LESSON REQUEST
              </span>
              <h3 className="font-heading font-bold text-sm sm:text-base tracking-tight">
                レッスン予約情報の入力（{coach.name} コーチ）
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="予約フォームを閉じる"
              className="text-white/85 hover:text-white hover:bg-white/10 p-2 -mr-1 rounded-full transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" strokeWidth={2} />
            </button>
          </div>

          {/* 選択日時＆料金確認バナー（常時固定） */}
          <div className="bg-[#FCE7A2]/60 p-3.5 sm:p-4 border-b border-[#EADBCC] flex flex-wrap items-center justify-between gap-2 sm:gap-3 shrink-0">
            <div className="space-y-0.5 min-w-0">
              <span className="text-[11px] font-bold text-[#5E5B54] uppercase tracking-wider block">
                選択した日時
              </span>
              {slot.serviceTitle && (
                <div className="text-xs font-bold text-[#2C2B29] truncate">
                  {slot.serviceTitle}
                </div>
              )}
              <div className="text-sm font-bold text-[#2C2B29] flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#E3644F] shrink-0" strokeWidth={1.75} />
                <span className="font-en">
                  {slot.date} ({slot.dayOfWeek}) {slot.startTime} - {slot.endTime}
                </span>
              </div>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-[#5E5B54] font-bold block">お支払い金額（{effectiveDuration}分・税込・交通費込）</span>
              <span className="font-en text-xl font-extrabold text-[#E3644F]">
                ¥{effectivePrice.toLocaleString()}
              </span>
            </div>
          </div>

          {/* 入力フォーム（ここだけ縦スクロール） */}
          <form onSubmit={handleSubmitToStripe} className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
            {/* 保護者氏名 */}
            <div>
              <label className="block text-xs font-bold text-[#2C2B29] mb-1">
                保護者様のお名前 <span className="text-[#E3644F]">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="例: 山田 花子"
                value={parentName}
                onChange={(e) => setParentName(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-white text-sm font-bold text-[#2C2B29] focus:outline-none focus:ring-2 focus:ring-[#E3644F]"
              />
            </div>

            {/* 保護者メールアドレス */}
            <div>
              <label className="block text-xs font-bold text-[#2C2B29] mb-1">
                メールアドレス <span className="text-[#E3644F]">*</span>
              </label>
              <input
                type="email"
                required
                placeholder="example@email.com"
                value={parentEmail}
                onChange={(e) => setParentEmail(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-white text-sm font-bold text-[#2C2B29] focus:outline-none focus:ring-2 focus:ring-[#E3644F]"
              />
            </div>

            {/* 会員番号（任意） */}
            <div>
              <label className="block text-xs font-bold text-[#2C2B29] mb-1">
                会員番号（既存会員の方・任意）
              </label>
              <input
                type="text"
                placeholder="任意（お持ちの方のみ）"
                value={membershipNumber}
                onChange={(e) => setMembershipNumber(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-white text-sm font-bold text-[#2C2B29] focus:outline-none focus:ring-2 focus:ring-[#E3644F]"
              />
            </div>

            {/* お子様のお名前 */}
            <div>
              <label className="block text-xs font-bold text-[#2C2B29] mb-1">
                お子様のお名前 <span className="text-[#E3644F]">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="例: 山田 太郎"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-white text-sm font-bold text-[#2C2B29] focus:outline-none focus:ring-2 focus:ring-[#E3644F]"
              />
            </div>

            {/* お子様の年齢・学年 */}
            <div>
              <label className="block text-xs font-bold text-[#2C2B29] mb-1">
                お子様の年齢・現在の学年 <span className="text-[#E3644F]">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="例: 小学2年生 (7歳)"
                value={childAge}
                onChange={(e) => setChildAge(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-white text-sm font-bold text-[#2C2B29] focus:outline-none focus:ring-2 focus:ring-[#E3644F]"
              />
            </div>

            {/* 現在のお悩み・レッスン目標 */}
            <div>
              <label className="block text-xs font-bold text-[#2C2B29] mb-1">
                現在のお悩み・克服したいこと <span className="text-[#E3644F]">*</span>
              </label>
              <textarea
                required
                rows={3}
                placeholder="例: 走るときに腕が横に振れてしまうので、運動会前にフォームを直したい。"
                value={concern}
                onChange={(e) => setConcern(e.target.value)}
                className="w-full p-3 rounded-xl border border-[#EADBCC] bg-white text-sm text-[#2C2B29] focus:outline-none focus:ring-2 focus:ring-[#E3644F] leading-relaxed"
              />
            </div>

            {/* 希望の指導場所 */}
            <div>
              <label className="block text-xs font-bold text-[#2C2B29] mb-1">
                希望の指導場所（公園・利用可能な施設等） <span className="text-[#E3644F]">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="例: 世田谷区 二子玉川駅周辺・ご自宅近くの広場など"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-white text-sm font-bold text-[#2C2B29] focus:outline-none focus:ring-2 focus:ring-[#E3644F]"
              />
              <span className="text-[11px] text-[#5E5B54] mt-1 block">
                ※実施場所や当日の待ち合わせ詳細は、専用チャットでコーチと調整できます。
              </span>
            </div>

            {/* 電話番号 */}
            <div>
              <label className="block text-xs font-bold text-[#2C2B29] mb-1">
                緊急連絡先（携帯電話） <span className="text-[#E3644F]">*</span>
              </label>
              <input
                type="tel"
                required
                placeholder="090-1234-5678"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-white text-sm font-bold text-[#2C2B29] focus:outline-none focus:ring-2 focus:ring-[#E3644F]"
              />
            </div>

            {/* 初回予約時の利用規約・プライバシーポリシー同意（必須） */}
            <div className="p-3 rounded-xl border border-[#EADBCC] bg-white">
              <label className="flex items-start gap-2 cursor-pointer select-none">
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

            {submitError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold space-y-1.5">
                <p>{submitError}</p>
                {submitRequiresLogin && (
                  <Link
                    href={`/login?redirectTo=${encodeURIComponent(`/checkout/${slot.id}`)}`}
                    className="inline-flex items-center gap-1 text-[#3E8E84] underline hover:text-[#2f7169]"
                  >
                    <span>ログイン画面へ進む（メールリンクでログイン可能）</span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                  </Link>
                )}
              </div>
            )}

            {/* 決済へ進むボタン */}
            <div className="pt-2 space-y-2.5">
              <button
                type="submit"
                disabled={!agreedToTerms || isSubmitting}
                className="w-full h-12 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
                    <span>Stripe 決済画面へ移動中...</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" strokeWidth={1.75} />
                    <span>お支払い情報の入力へ進む</span>
                    <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
                  </>
                )}
              </button>

              <div className="flex flex-col items-center gap-2 pt-1">
                <Link
                  href={`/checkout/${slot.id}`}
                  className="text-xs text-[#3E8E84] hover:underline font-bold"
                >
                  お支払い確認ページで詳しく確認して申し込む →
                </Link>
                <button
                  type="button"
                  onClick={onClose}
                  className="text-xs text-[#5E5B54] hover:text-[#2C2B29] font-bold py-1.5 px-4 rounded-full hover:bg-[#EADBCC]/40 transition-colors cursor-pointer"
                >
                  キャンセルして空き枠選択へ戻る
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
