'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
} from 'lucide-react';
import {
  analyzeCapturedImageQuality,
  compressImageFileToDataUrl,
  formatJstTimestamp,
} from '@/lib/kcn-photo-utils';

interface TokenInfo {
  status: 'pending' | 'submitted' | 'expired';
  purpose: 'qr_handoff' | 'application_followup';
  applicationNumber: string | null;
  alreadyHasAvatar: boolean;
  expiresAt: string;
}

interface CoachPhotoUploadClientProps {
  token: string;
}

/**
 * スマホ専用：顔写真アップロード＋リアルタイム顔撮影ページ
 * - 個人情報は一切表示せず、写真提出のみに責務を限定する
 */
export default function CoachPhotoUploadClient({ token }: CoachPhotoUploadClientProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tokenInfo, setTokenInfo] = useState<TokenInfo | null>(null);

  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [isCompressingAvatar, setIsCompressingAvatar] = useState(false);

  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [liveSelfieUrl, setLiveSelfieUrl] = useState<string | null>(null);
  const [selfieTimestamp, setSelfieTimestamp] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isCompleted, setIsCompleted] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setIsCameraActive(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loadToken = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await fetch(
          `/api/kcn/coach/photo-token/${encodeURIComponent(token)}`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (!active) return;

        if (!res.ok || !data?.ok) {
          setLoadError(
            data?.error || 'リンクが無効です。PC画面からQRコードを再発行してください。'
          );
          setLoading(false);
          return;
        }

        setTokenInfo({
          status: data.status,
          purpose: data.purpose,
          applicationNumber: data.applicationNumber || null,
          alreadyHasAvatar: Boolean(data.alreadyHasAvatar),
          expiresAt: data.expiresAt,
        });
        setLoading(false);
      } catch {
        if (!active) return;
        setLoadError('通信エラーが発生しました。電波状況をご確認のうえ再読み込みしてください。');
        setLoading(false);
      }
    };

    loadToken();
    return () => {
      active = false;
    };
  }, [token]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSubmitError(null);
    setIsCompressingAvatar(true);
    try {
      const compressed = await compressImageFileToDataUrl(file, 1024, 0.85);
      setAvatarPreview(compressed);
    } catch {
      setSubmitError('画像の読み込みに失敗しました。別の写真でお試しください。');
    } finally {
      setIsCompressingAvatar(false);
    }
  };

  const handleStartCamera = async () => {
    setCameraError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraError(
        'このブラウザではカメラを起動できません。Safari（iPhone）または Chrome（Android）でリンクを開いてお試しください。'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setIsCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 50);
    } catch {
      setCameraError(
        'カメラの使用許可が得られませんでした。端末およびブラウザのカメラ権限を許可のうえ、再度お試しください。'
      );
    }
  };

  const handleCapturePhoto = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 480;
    canvas.height = video.videoHeight || 360;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const quality = analyzeCapturedImageQuality(canvas);
    if (!quality.ok) {
      setCameraError(
        quality.reason || 'お顔が認識できませんでした。もう一度撮影してください。'
      );
      return;
    }
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    stopCamera();
    setCameraError(null);
    setLiveSelfieUrl(dataUrl);
    setSelfieTimestamp(formatJstTimestamp());
  };

  const hasAvatarReady = Boolean(avatarPreview) || Boolean(tokenInfo?.alreadyHasAvatar);
  const hasSelfieReady = Boolean(liveSelfieUrl);
  const canSubmit = hasAvatarReady && hasSelfieReady && !isSubmitting && !isCompressingAvatar;

  const handleSubmitPhotos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(
        `/api/kcn/coach/photo-token/${encodeURIComponent(token)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(avatarPreview ? { avatarUrl: avatarPreview } : {}),
            liveSelfieUrl,
            selfieTimestamp: new Date().toISOString(),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setSubmitError(data?.error || '写真の提出に失敗しました。');
        setIsSubmitting(false);
        return;
      }
      setIsSubmitting(false);
      setIsCompleted(true);
    } catch {
      setSubmitError('通信エラーが発生しました。時間をおいて再度お試しください。');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#2C2B29] flex flex-col font-sans">
      <header className="bg-white border-b border-[#EADBCC] px-4 py-3.5">
        <div className="max-w-lg mx-auto flex items-center justify-between gap-2">
          <div>
            <span className="font-en text-[10px] font-extrabold tracking-widest uppercase text-[#3E8E84] block">
              KIDS COACH NAVI
            </span>
            <h1 className="font-heading text-sm sm:text-base font-bold text-[#2C2B29]">
              本人確認・写真提出（スマホ専用）
            </h1>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#D2E7DF]/50 text-[#3E8E84] text-[10px] font-bold">
            <Smartphone className="w-3 h-3" />
            <span>写真提出専用</span>
          </span>
        </div>
      </header>

      <main className="flex-1 py-6 px-3.5">
        <div className="max-w-lg mx-auto space-y-4">
          {loading ? (
            <div className="bg-white rounded-3xl border border-[#EADBCC] p-8 flex items-center justify-center gap-2 text-xs font-bold text-[#5E5B54]">
              <Loader2 className="w-4 h-4 animate-spin text-[#3E8E84]" />
              <span>リンクを確認しています...</span>
            </div>
          ) : loadError ? (
            <div className="bg-white rounded-3xl border border-[#EADBCC] p-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-heading text-base font-bold text-[#2C2B29]">
                  リンクを利用できません
                </h2>
                <p className="text-xs text-[#5E5B54] leading-relaxed">{loadError}</p>
              </div>
              <Link
                href="/coach/onboarding"
                className="inline-flex h-10 px-5 rounded-full bg-[#2C2B29] text-white text-xs font-bold items-center justify-center"
              >
                コーチ申請ページへ
              </Link>
            </div>
          ) : isCompleted || tokenInfo?.status === 'submitted' ? (
            <div className="bg-white rounded-3xl border border-[#EADBCC] p-6 sm:p-8 text-center space-y-4 shadow-xs">
              <div className="w-14 h-14 rounded-full bg-[#D2E7DF] text-[#3E8E84] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" strokeWidth={2} />
              </div>
              <div className="space-y-2">
                <span className="inline-block text-[11px] font-bold px-3 py-1 rounded-full bg-[#D2E7DF]/60 text-[#3E8E84]">
                  写真提出完了
                </span>
                <h2 className="font-heading text-lg font-bold text-[#2C2B29]">
                  本人確認用写真の提出が完了しました
                </h2>
                {tokenInfo?.purpose === 'qr_handoff' ? (
                  <p className="text-xs text-[#5E5B54] leading-relaxed">
                    PCのコーチ申請画面へお戻りください。数秒以内に提出完了が自動で反映されますので、そのまま申請を送信してください。
                  </p>
                ) : (
                  <p className="text-xs text-[#5E5B54] leading-relaxed">
                    ご提出いただいた顔写真・カメラ撮影画像を受け付け、通常の「運営目視審査待ち」へ移行しました。審査完了後、ご登録メールアドレス宛てにご連絡いたします。
                  </p>
                )}
              </div>
              {tokenInfo?.applicationNumber && (
                <div className="p-3 rounded-2xl bg-[#FDFBF7] border border-[#EADBCC] text-xs">
                  申請番号：
                  <strong className="font-en text-[#E3644F] ml-1">
                    {tokenInfo.applicationNumber}
                  </strong>
                </div>
              )}
              <p className="text-[11px] text-[#8A857B]">
                このページは閉じて問題ありません。
              </p>
            </div>
          ) : tokenInfo?.status === 'expired' ? (
            <div className="bg-white rounded-3xl border border-[#EADBCC] p-6 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-heading text-base font-bold text-[#2C2B29]">
                  リンクの有効期限が切れています
                </h2>
                <p className="text-xs text-[#5E5B54] leading-relaxed">
                  セキュリティ保護のため、写真提出用リンクには有効期限が設定されています。
                  {tokenInfo.purpose === 'qr_handoff'
                    ? 'PCの申請画面からQRコードを再発行してください。'
                    : '写真提出リンクを再発行いたしますので、申請番号を添えてお問い合わせ窓口より運営事務局へご連絡ください。'}
                </p>
              </div>
              {tokenInfo.purpose === 'qr_handoff' ? (
                <Link
                  href="/coach/onboarding"
                  className="inline-flex h-10 px-5 rounded-full bg-[#2C2B29] text-white text-xs font-bold items-center justify-center"
                >
                  コーチ申請ページへ戻る
                </Link>
              ) : (
                <Link
                  href="/contact"
                  className="inline-flex h-10 px-5 rounded-full bg-[#3E8E84] hover:bg-[#32756d] text-white text-xs font-bold items-center justify-center transition-colors"
                >
                  お問い合わせ窓口でリンク再発行を依頼する
                </Link>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmitPhotos} className="space-y-4 text-xs">
              <div className="p-3.5 rounded-2xl bg-white border border-[#EADBCC] space-y-1">
                {tokenInfo?.applicationNumber && (
                  <div className="flex items-center justify-between text-[11px] pb-1.5 mb-1.5 border-b border-[#EADBCC]/70">
                    <span className="font-bold text-[#5E5B54]">申請番号</span>
                    <span className="font-en font-extrabold text-[#E3644F]">
                      {tokenInfo.applicationNumber}
                    </span>
                  </div>
                )}
                <p className="text-[11px] text-[#5E5B54] leading-relaxed">
                  このページは写真提出専用です（1回限り有効）。以下の2点を完了して提出ボタンを押してください。
                </p>
                {tokenInfo?.expiresAt && (
                  <p className="text-[10px] text-[#8A857B]">
                    有効期限：{new Date(tokenInfo.expiresAt).toLocaleString('ja-JP')}
                  </p>
                )}
              </div>

              {/* 1. 公開プロフィール用 顔写真 */}
              <div className="bg-white rounded-3xl border border-[#EADBCC] p-4 space-y-3 shadow-xs">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-[#2C2B29] text-white font-en text-[11px] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <h2 className="font-heading text-sm font-bold text-[#2C2B29]">
                    公開プロフィール用 顔写真
                  </h2>
                </div>

                {tokenInfo?.alreadyHasAvatar && !avatarPreview && (
                  <div className="p-3 rounded-xl bg-[#D2E7DF]/40 border border-[#3E8E84]/40 text-[11px] text-[#2C2B29] font-bold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#3E8E84] shrink-0" />
                    <span>
                      顔写真は登録済みです。このままステップ2へ進めます（差し替える場合は下から再選択できます）。
                    </span>
                  </div>
                )}

                <div className="p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#EADBCC] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {avatarPreview ? (
                      <img
                        src={avatarPreview}
                        alt="選択した顔写真"
                        className="w-16 h-16 rounded-2xl object-cover border border-[#3E8E84] shrink-0"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-2xl bg-white border border-dashed border-[#E3644F] flex flex-col items-center justify-center text-[10px] font-bold text-[#E3644F] shrink-0 text-center p-1">
                        <Upload className="w-4 h-4 mb-0.5" />
                        <span>{tokenInfo?.alreadyHasAvatar ? '登録済' : '顔写真'}</span>
                      </div>
                    )}
                    <p className="text-[11px] text-[#5E5B54] leading-relaxed">
                      マスク・サングラスなしの正面の顔写真を選択してください。
                    </p>
                  </div>

                  <label className="px-3.5 py-2.5 rounded-full bg-white border border-[#EADBCC] hover:border-[#2C2B29] text-[11px] font-bold text-[#2C2B29] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                    <span>{isCompressingAvatar ? '読込中...' : '写真を選択'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={isCompressingAvatar}
                      onChange={handleAvatarUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* 2. リアルタイム顔撮影 */}
              <div className="bg-white rounded-3xl border border-[#EADBCC] p-4 space-y-3 shadow-xs">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-[#E3644F] text-white font-en text-[11px] font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <h2 className="font-heading text-sm font-bold text-[#2C2B29]">
                    リアルタイム顔撮影（必須）
                  </h2>
                </div>

                <p className="text-[11px] text-[#5E5B54] leading-relaxed">
                  なりすまし防止のため、スマホのカメラでその場でお顔を撮影してください（暗すぎる・壁などの単色画像は自動で弾かれます）。
                </p>

                {cameraError && (
                  <div className="p-3 rounded-xl bg-[#FCE7A2]/45 border border-[#EADBCC] text-[11px] text-[#2C2B29] flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-[#E3644F] shrink-0 mt-0.5" />
                    <span>{cameraError}</span>
                  </div>
                )}

                {isCameraActive ? (
                  <div className="p-3 rounded-2xl bg-[#2C2B29] space-y-3 text-center">
                    <div className="relative max-w-xs mx-auto rounded-2xl overflow-hidden border-2 border-[#3E8E84]">
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full aspect-4/3 object-cover"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={handleCapturePhoto}
                        className="h-11 px-5 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Camera className="w-4 h-4 shrink-0" />
                        <span>この顔で撮影する</span>
                      </button>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="h-11 px-4 rounded-full bg-white/15 text-white font-bold text-xs cursor-pointer"
                      >
                        キャンセル
                      </button>
                    </div>
                  </div>
                ) : liveSelfieUrl ? (
                  <div className="p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#3E8E84]/40 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={liveSelfieUrl}
                        alt="撮影済みセルフィー"
                        className="w-14 h-14 rounded-2xl object-cover border border-[#3E8E84] shrink-0"
                      />
                      <div className="space-y-0.5 min-w-0">
                        <div className="inline-flex items-center gap-1 font-bold text-[#3E8E84]">
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span>撮影完了</span>
                        </div>
                        <div className="text-[10px] text-[#5E5B54] font-en truncate">
                          {selfieTimestamp}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleStartCamera}
                      className="px-3 py-2 rounded-full bg-white border border-[#EADBCC] text-[11px] font-bold text-[#5E5B54] inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>撮り直す</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleStartCamera}
                    className="w-full h-11 px-4 rounded-full bg-[#2C2B29] hover:bg-[#3E8E84] text-white font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    <span>カメラを起動して顔写真を撮る</span>
                  </button>
                )}
              </div>

              {submitError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                  {submitError}
                </div>
              )}

              <button
                type="submit"
                disabled={!canSubmit}
                className="w-full min-h-12 py-3 px-4 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>提出中...</span>
                  </>
                ) : canSubmit ? (
                  <span>写真を提出する</span>
                ) : (
                  <span>2項目の準備ができると提出できます</span>
                )}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
