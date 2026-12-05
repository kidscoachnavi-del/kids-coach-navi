'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import LineLoginButton from '@/components/auth/LineLoginButton';
import KidsCoachNavbar from '@/components/kids-coach/Navbar';
import KidsCoachFooter from '@/components/kids-coach/Footer';
import { SPORT_CATEGORIES, AREA_LIST } from '@/data/kids-coach-master';
import {
  COACHING_EXPERIENCE_OPTIONS,
  COACH_QUALIFICATION_OPTIONS,
  QUALIFICATION_OTHER_OPTION,
  formatCoachQualifications,
} from '@/lib/kcn-coach-qualifications';
import {
  analyzeCapturedImageQuality,
  compressImageFileToDataUrl,
  formatJstTimestamp,
} from '@/lib/kcn-photo-utils';
import {
  extractUtmFromSearchParams,
  KcnUtmParams,
  persistUtmToSessionStorage,
  readUtmFromSessionStorage,
} from '@/lib/kcn-utm';
import type { OnboardingValidationFieldKey } from '@/lib/kcn-funnel';
import { trackFunnelEventClient } from '@/lib/kcn-funnel-client';
import {
  CheckCircle2,
  ArrowRight,
  Camera,
  Upload,
  ShieldCheck,
  AlertCircle,
  RefreshCw,
  Save,
  Trash2,
  QrCode,
  Smartphone,
  Copy,
  Check,
  Loader2,
  Clock,
} from 'lucide-react';

const MAX_SPORTS = 3;
const CORE_AREA_SLUGS = ['setagaya', 'meguro', 'minato', 'shibuya', 'shinagawa', 'shinjuku'];
const DRAFT_STORAGE_KEY = 'kcn_coach_onboarding_draft_v1';

interface CoachOnboardingDraft {
  displayName: string;
  coachEmail: string;
  title: string;
  coachingExperienceYears: string;
  selectedQualifications: string[];
  qualificationOther: string;
  selectedSports: string[];
  selectedAreas: string[];
  bio: string;
  savedAt: string;
}

interface PhotoHandoffSession {
  token: string;
  sessionSecret: string;
  photoUrl: string;
  expiresAt: string;
  qrDataUrl: string | null;
}

export interface CoachOnboardingDemoProps {
  lineLoginEnabled?: boolean;
}

/**
 * キッズコーチナビ用のコーチ新規登録・オンボーディング画面
 * - スマホで完結できる現行フロー（その場で顔写真＋顔撮影を揃えて送信）を維持
 * - 下書き保存（localStorage・テキスト/選択項目のみ）
 * - 分割提出（フォーム先行送信 → 写真待ち → メールリンク/QRで後から写真提出）
 * - PCフォーム上のQRコードスマホ連携（ワンタイムトークン＋ポーリング反映）
 */
export default function CoachOnboardingDemo({
  lineLoginEnabled = false,
}: CoachOnboardingDemoProps = {}) {
  const [displayName, setDisplayName] = useState('');
  const [coachEmail, setCoachEmail] = useState('');
  const [title, setTitle] = useState('');
  const [coachingExperienceYears, setCoachingExperienceYears] = useState('');
  const [selectedQualifications, setSelectedQualifications] = useState<string[]>([]);
  const [qualificationOther, setQualificationOther] = useState('');
  const [selectedSports, setSelectedSports] = useState<string[]>([]);
  const [selectedAreas, setSelectedAreas] = useState<string[]>([]);
  const [bio, setBio] = useState('');

  // 下書き保存状態（写真データ自体は含めない）
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [restoredFromDraftAt, setRestoredFromDraftAt] = useState<string | null>(null);
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState<string | null>(null);

  // ① プロフィール用顔写真
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [isCompressingAvatar, setIsCompressingAvatar] = useState(false);

  // ② 登録時のリアルタイム顔撮影（カメラ撮影）
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [liveSelfieUrl, setLiveSelfieUrl] = useState<string | null>(null);
  const [selfieTimestamp, setSelfieTimestamp] = useState<string | null>(null);

  // ③ PC→スマホ QRコード連携（フォーム送信前）
  const [handoffSession, setHandoffSession] = useState<PhotoHandoffSession | null>(null);
  const [handoffStatus, setHandoffStatus] = useState<
    'idle' | 'creating' | 'pending' | 'submitted' | 'expired'
  >('idle');
  const [handoffError, setHandoffError] = useState<string | null>(null);
  const [handoffCompletedViaPhone, setHandoffCompletedViaPhone] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // 登録申請・規約同意・完了状態
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittingMode, setSubmittingMode] = useState<'full' | 'split' | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [submittedReviewStatus, setSubmittedReviewStatus] = useState<
    'pending_review' | 'awaiting_photos'
  >('pending_review');
  const [applicationNumber, setApplicationNumber] = useState<string | null>(null);
  const [confirmationEmailSent, setConfirmationEmailSent] = useState<boolean>(false);

  // 分割提出後の写真提出用リンク・QRコード・ポーリング状態
  const [followupSession, setFollowupSession] = useState<PhotoHandoffSession | null>(null);
  const [copiedFollowupUrl, setCopiedFollowupUrl] = useState(false);

  // 流入計測用 UTM パラメータ（URLクエリ優先、なければ sessionStorage）
  const [utmParams, setUtmParams] = useState<KcnUtmParams>({
    utm_source: null,
    utm_medium: null,
    utm_campaign: null,
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const fromQuery = extractUtmFromSearchParams(window.location.search);
    persistUtmToSessionStorage(fromQuery);
    const stored = readUtmFromSessionStorage();
    setUtmParams({
      utm_source: fromQuery.utm_source ?? stored.utm_source,
      utm_medium: fromQuery.utm_medium ?? stored.utm_medium,
      utm_campaign: fromQuery.utm_campaign ?? stored.utm_campaign,
    });
  }, []);

  // オンボーディング ステップ計測用 ref（1セッション1回ガード）
  const inputStartedRef = useRef(false);
  const photoReachedRef = useRef(false);
  const photoSectionRef = useRef<HTMLDivElement>(null);
  const lastInvalidTrackedAtRef = useRef(0);

  const trackInputStartOnce = useCallback(() => {
    if (inputStartedRef.current) return;
    inputStartedRef.current = true;
    trackFunnelEventClient({
      eventType: 'onboarding_input_start',
      utm: utmParams,
      oncePerSession: true,
    });
  }, [utmParams]);

  const trackPhotoReachedOnce = useCallback(() => {
    if (photoReachedRef.current) return;
    photoReachedRef.current = true;
    trackFunnelEventClient({
      eventType: 'onboarding_photo_reached',
      utm: utmParams,
      oncePerSession: true,
    });
  }, [utmParams]);

  const trackValidationError = useCallback(
    (fieldKey: OnboardingValidationFieldKey) => {
      trackFunnelEventClient({
        eventType: 'onboarding_validation_error',
        utm: utmParams,
        fieldKey,
      });
    },
    [utmParams]
  );

  /** 写真セクション到達を IntersectionObserver で検知（1セッション1回） */
  useEffect(() => {
    if (isSubmitted || photoReachedRef.current || typeof window === 'undefined') {
      return;
    }
    const target = photoSectionRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          trackPhotoReachedOnce();
          observer.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [isSubmitted, trackPhotoReachedOnce]);

  const coreAreas = AREA_LIST.filter((a) => CORE_AREA_SLUGS.includes(a.slug));

  /** カメラストリームを安全に停止する */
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

  /** 下書きの復元（初回マウント時のみ） */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CoachOnboardingDraft>;
        const hasAnyContent = Boolean(
          parsed.displayName ||
            parsed.coachEmail ||
            parsed.title ||
            parsed.coachingExperienceYears ||
            parsed.qualificationOther ||
            parsed.bio ||
            (Array.isArray(parsed.selectedQualifications) &&
              parsed.selectedQualifications.length > 0) ||
            (Array.isArray(parsed.selectedSports) && parsed.selectedSports.length > 0) ||
            (Array.isArray(parsed.selectedAreas) && parsed.selectedAreas.length > 0)
        );
        if (hasAnyContent) {
          if (typeof parsed.displayName === 'string') setDisplayName(parsed.displayName);
          if (typeof parsed.coachEmail === 'string') setCoachEmail(parsed.coachEmail);
          if (typeof parsed.title === 'string') setTitle(parsed.title);
          if (typeof parsed.coachingExperienceYears === 'string') {
            setCoachingExperienceYears(parsed.coachingExperienceYears);
          }
          if (Array.isArray(parsed.selectedQualifications)) {
            setSelectedQualifications(
              parsed.selectedQualifications.filter((q): q is string => typeof q === 'string')
            );
          }
          if (typeof parsed.qualificationOther === 'string') {
            setQualificationOther(parsed.qualificationOther);
          }
          if (typeof parsed.bio === 'string') setBio(parsed.bio);
          if (Array.isArray(parsed.selectedSports)) {
            setSelectedSports(
              parsed.selectedSports
                .filter((s): s is string => typeof s === 'string')
                .slice(0, MAX_SPORTS)
            );
          }
          if (Array.isArray(parsed.selectedAreas)) {
            setSelectedAreas(
              parsed.selectedAreas.filter((a): a is string => typeof a === 'string')
            );
          }
          const savedLabel =
            typeof parsed.savedAt === 'string' ? parsed.savedAt : formatJstTimestamp();
          setRestoredFromDraftAt(savedLabel);
          setLastDraftSavedAt(savedLabel);
        }
      }
    } catch {
      // localStorage 利用不可環境では無視して通常動作を継続
    } finally {
      setDraftLoaded(true);
    }
  }, []);

  const persistDraft = useCallback(
    (explicit = false) => {
      const hasAnyContent = Boolean(
        displayName.trim() ||
          coachEmail.trim() ||
          title.trim() ||
          coachingExperienceYears ||
          selectedQualifications.length > 0 ||
          qualificationOther.trim() ||
          bio.trim() ||
          selectedSports.length > 0 ||
          selectedAreas.length > 0
      );
      if (!hasAnyContent) {
        if (explicit) {
          setLastDraftSavedAt(null);
        }
        return;
      }

      const savedAt = formatJstTimestamp();
      const draft: CoachOnboardingDraft = {
        displayName,
        coachEmail,
        title,
        coachingExperienceYears,
        selectedQualifications,
        qualificationOther,
        selectedSports,
        selectedAreas,
        bio,
        savedAt,
      };
      try {
        window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
        setLastDraftSavedAt(savedAt);
      } catch {
        // storage quota / private mode
      }
    },
    [
      displayName,
      coachEmail,
      title,
      coachingExperienceYears,
      selectedQualifications,
      qualificationOther,
      selectedSports,
      selectedAreas,
      bio,
    ]
  );

  /** テキスト・選択項目の変更をデバウンスして自動下書き保存 */
  useEffect(() => {
    if (!draftLoaded || isSubmitted) return;
    const timer = window.setTimeout(() => {
      persistDraft(false);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [draftLoaded, isSubmitted, persistDraft]);

  const clearSavedDraft = () => {
    try {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore
    }
    setRestoredFromDraftAt(null);
    setLastDraftSavedAt(null);
  };

  const handleResetDraftAndForm = () => {
    clearSavedDraft();
    setDisplayName('');
    setCoachEmail('');
    setTitle('');
    setCoachingExperienceYears('');
    setSelectedQualifications([]);
    setQualificationOther('');
    setSelectedSports([]);
    setSelectedAreas([]);
    setBio('');
  };

  /** PC→スマホ QRコード連携セッションの発行（フォーム入力中） */
  const handleIssueQrHandoff = async () => {
    trackInputStartOnce();
    trackPhotoReachedOnce();
    setHandoffError(null);
    setHandoffStatus('creating');
    setHandoffCompletedViaPhone(false);

    try {
      const res = await fetch('/api/kcn/coach/photo-token', {
        method: 'POST',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data?.ok || !data?.photoUrl) {
        setHandoffError(data?.error || 'QRコードの発行に失敗しました。');
        setHandoffStatus('idle');
        return;
      }

      const qrDataUrl = await QRCode.toDataURL(data.photoUrl, {
        width: 220,
        margin: 2,
      });

      setHandoffSession({
        token: data.token,
        sessionSecret: data.sessionSecret,
        photoUrl: data.photoUrl,
        expiresAt: data.expiresAt,
        qrDataUrl,
      });
      setHandoffStatus('pending');
    } catch {
      setHandoffError('通信エラーが発生しました。時間をおいて再度お試しください。');
      setHandoffStatus('idle');
    }
  };

  /** フォーム入力中：QR連携のスマホ提出完了をポーリング監視（3秒間隔） */
  useEffect(() => {
    if (handoffStatus !== 'pending' || !handoffSession || isSubmitted) return;

    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch('/api/kcn/coach/photo-token/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({
            token: handoffSession.token,
            sessionSecret: handoffSession.sessionSecret,
          }),
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled || !data?.ok) return;

        if (data.status === 'submitted') {
          if (typeof data.avatarPreview === 'string' && data.avatarPreview) {
            setAvatarPreview(data.avatarPreview);
          }
          if (typeof data.selfiePreview === 'string' && data.selfiePreview) {
            setLiveSelfieUrl(data.selfiePreview);
          }
          const capturedDate = data.selfieCapturedAt
            ? new Date(data.selfieCapturedAt)
            : new Date();
          setSelfieTimestamp(
            Number.isNaN(capturedDate.getTime())
              ? formatJstTimestamp()
              : formatJstTimestamp(capturedDate)
          );
          stopCamera();
          setHandoffStatus('submitted');
          setHandoffCompletedViaPhone(true);
        } else if (data.status === 'expired' || data.status === 'consumed') {
          setHandoffStatus('expired');
        }
      } catch {
        // 一時的な通信失敗時は次のポーリングで再試行
      }
    };

    const intervalId = window.setInterval(poll, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [handoffStatus, handoffSession, isSubmitted]);

  /** 分割提出後の完了画面：スマホからの写真提出完了をポーリング監視（3秒間隔） */
  useEffect(() => {
    if (
      !isSubmitted ||
      submittedReviewStatus !== 'awaiting_photos' ||
      !followupSession
    ) {
      return;
    }

    let cancelled = false;
    const pollFollowup = async () => {
      try {
        const res = await fetch('/api/kcn/coach/photo-token/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({
            token: followupSession.token,
            sessionSecret: followupSession.sessionSecret,
          }),
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled || !data?.ok) return;

        if (data.status === 'submitted') {
          const capturedDate = data.selfieCapturedAt
            ? new Date(data.selfieCapturedAt)
            : new Date();
          setSelfieTimestamp(
            Number.isNaN(capturedDate.getTime())
              ? formatJstTimestamp()
              : formatJstTimestamp(capturedDate)
          );
          setSubmittedReviewStatus('pending_review');
        }
      } catch {
        // 次回ポーリングで再試行
      }
    };

    const intervalId = window.setInterval(pollFollowup, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [isSubmitted, submittedReviewStatus, followupSession]);

  const toggleItem = (
    item: string,
    current: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    maxCount?: number
  ) => {
    trackInputStartOnce();
    if (current.includes(item)) {
      setter(current.filter((v) => v !== item));
      return;
    }
    if (maxCount && current.length >= maxCount) {
      return;
    }
    setter([...current, item]);
  };

  /** プロフィール顔写真のアップロード処理（リサイズ圧縮対応） */
  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    trackInputStartOnce();
    trackPhotoReachedOnce();
    setSubmitError(null);
    setIsCompressingAvatar(true);
    try {
      const compressed = await compressImageFileToDataUrl(file, 1024, 0.85);
      setAvatarPreview(compressed);
    } catch {
      setSubmitError('顔写真の読み込みに失敗しました。別の写真でお試しください。');
    } finally {
      setIsCompressingAvatar(false);
    }
  };

  /** Webカメラを起動してリアルタイム撮影準備を行う */
  const handleStartCamera = async () => {
    trackInputStartOnce();
    trackPhotoReachedOnce();
    setCameraError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraError(
        'お使いの環境ではカメラを起動できませんでした。下の「スマホで写真を提出する（QRコード連携）」または「写真なしで先にフォームを送信」をご利用ください。'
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
        'カメラの許可が得られませんでした。ブラウザのカメラ権限設定をご確認いただくか、スマホQR連携をご利用ください。'
      );
    }
  };

  /** リアルタイム撮影画像を保存する */
  const saveCapturedSelfie = (capturedDataUrl: string) => {
    setCameraError(null);
    setLiveSelfieUrl(capturedDataUrl);
    setSelfieTimestamp(formatJstTimestamp());
  };

  /** 起動中カメラのフレームを撮影し、明度・単色チェックを通してから保存する */
  const handleCapturePhoto = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 480;
    canvas.height = video.videoHeight || 360;
    const ctx = canvas.getContext('2d');
    if (ctx) {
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
      saveCapturedSelfie(dataUrl);
    }
  };

  // コンプライアンス必須2要件（顔写真登録＋リアルタイム顔撮影）
  const hasAvatar = Boolean(avatarPreview);
  const hasVerifiedLiveSelfie = Boolean(liveSelfieUrl);
  const isComplianceReady = hasAvatar && hasVerifiedLiveSelfie;
  const hasBasicRequiredFields = Boolean(
    displayName.trim() &&
      coachEmail.trim() &&
      title.trim() &&
      coachingExperienceYears &&
      selectedSports.length > 0 &&
      selectedAreas.length > 0
  );
  const canSubmitFull = isComplianceReady && agreedToTerms;
  const canSubmitSplit = hasBasicRequiredFields && agreedToTerms && !isComplianceReady;

  const hasOtherQualification = selectedQualifications.includes(QUALIFICATION_OTHER_OPTION);
  const formattedQualifications = formatCoachQualifications(
    selectedQualifications,
    hasOtherQualification ? qualificationOther : ''
  );

  const toggleQualification = (qualification: string) => {
    trackInputStartOnce();
    setSelectedQualifications((prev) => {
      if (prev.includes(qualification)) {
        if (qualification === QUALIFICATION_OTHER_OPTION) {
          setQualificationOther('');
        }
        return prev.filter((item) => item !== qualification);
      }
      return [...prev, qualification];
    });
  };

  /** ブラウザ標準の HTML5 検証エラー発生時に対象項目キーを記録する */
  const handleFormInvalid = (e: React.FormEvent<HTMLFormElement>) => {
    const now = Date.now();
    if (now - lastInvalidTrackedAtRef.current < 300) {
      return;
    }
    lastInvalidTrackedAtRef.current = now;

    const target = e.target as HTMLElement | null;
    const fieldIdMap: Record<string, OnboardingValidationFieldKey> = {
      'coach-name': 'display_name',
      'coach-email': 'email',
      'coach-title': 'title',
      'coach-experience': 'coaching_experience_years',
      'coach-terms': 'terms',
    };
    const fieldKey = target?.id ? fieldIdMap[target.id] : undefined;
    if (fieldKey) {
      trackFunnelEventClient({
        eventType: 'onboarding_submit_attempt',
        utm: utmParams,
      });
      trackValidationError(fieldKey);
    }
  };

  const submitApplication = async (mode: 'full' | 'split') => {
    if (isSubmitting) return;

    trackFunnelEventClient({
      eventType: 'onboarding_submit_attempt',
      utm: utmParams,
    });

    if (mode === 'full' && !canSubmitFull) {
      trackValidationError(!isComplianceReady ? 'photos' : 'terms');
      return;
    }
    if (mode === 'split' && !canSubmitSplit) {
      if (!displayName.trim()) {
        trackValidationError('display_name');
      } else if (!coachEmail.trim()) {
        trackValidationError('email');
      } else if (!title.trim()) {
        trackValidationError('title');
      } else if (!coachingExperienceYears) {
        trackValidationError('coaching_experience_years');
      } else if (selectedSports.length === 0) {
        trackValidationError('sports');
      } else if (selectedAreas.length === 0) {
        trackValidationError('areas');
      } else if (!agreedToTerms) {
        trackValidationError('terms');
      }
      return;
    }

    if (!displayName.trim()) {
      trackValidationError('display_name');
      setSubmitError('お名前・メールアドレス・肩書きをご入力ください。');
      return;
    }

    if (!coachEmail.trim()) {
      trackValidationError('email');
      setSubmitError('お名前・メールアドレス・肩書きをご入力ください。');
      return;
    }

    if (!title.trim()) {
      trackValidationError('title');
      setSubmitError('お名前・メールアドレス・肩書きをご入力ください。');
      return;
    }

    if (!coachingExperienceYears) {
      trackValidationError('coaching_experience_years');
      setSubmitError('指導経験年数を選択してください。');
      return;
    }

    if (selectedSports.length === 0) {
      trackValidationError('sports');
      setSubmitError('指導できるメイン種目を1つ以上選択してください。');
      return;
    }

    if (selectedAreas.length === 0) {
      trackValidationError('areas');
      setSubmitError('対応エリアを1つ以上選択してください。');
      return;
    }

    setIsSubmitting(true);
    setSubmittingMode(mode);
    setSubmitError(null);

    try {
      const useHandoffToken =
        mode === 'full' && handoffStatus === 'submitted' && handoffSession;

      const res = await fetch('/api/kcn/coach/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: displayName.trim(),
          email: coachEmail.trim(),
          title: title.trim(),
          coachingExperienceYears,
          qualifications: selectedQualifications,
          qualificationOther: hasOtherQualification ? qualificationOther.trim() : '',
          selectedSports,
          selectedAreas,
          bio,
          avatarUrl: avatarPreview || '',
          liveSelfieUrl: liveSelfieUrl || '',
          selfieTimestamp: selfieTimestamp || '',
          allowIncompletePhotos: mode === 'split',
          utmSource: utmParams.utm_source,
          utmMedium: utmParams.utm_medium,
          utmCampaign: utmParams.utm_campaign,
          ...(useHandoffToken
            ? {
                photoHandoffToken: handoffSession.token,
                photoHandoffSecret: handoffSession.sessionSecret,
              }
            : {}),
        }),
      });
      const data = await res.json();

      if (!res.ok || !data?.ok) {
        if (res.status === 400) {
          trackValidationError('server_validation');
        }
        setSubmitError(data?.error || '登録申請の送信に失敗しました。');
        setIsSubmitting(false);
        setSubmittingMode(null);
        return;
      }

      clearSavedDraft();
      setApplicationNumber(data.applicationNumber || null);
      setConfirmationEmailSent(Boolean(data.confirmationEmailSent));
      const nextReviewStatus: 'pending_review' | 'awaiting_photos' =
        data.reviewStatus === 'awaiting_photos' ? 'awaiting_photos' : 'pending_review';
      setSubmittedReviewStatus(nextReviewStatus);

      if (mode === 'split' || nextReviewStatus === 'awaiting_photos') {
        trackFunnelEventClient({
          eventType: 'onboarding_split_submit',
          utm: utmParams,
        });
      }

      if (
        nextReviewStatus === 'awaiting_photos' &&
        data.photoUploadUrl &&
        data.photoToken &&
        data.photoSessionSecret
      ) {
        let qrDataUrl: string | null = null;
        try {
          qrDataUrl = await QRCode.toDataURL(data.photoUploadUrl, {
            width: 220,
            margin: 2,
          });
        } catch {
          qrDataUrl = null;
        }
        setFollowupSession({
          token: data.photoToken,
          sessionSecret: data.photoSessionSecret,
          photoUrl: data.photoUploadUrl,
          expiresAt: data.photoTokenExpiresAt || '',
          qrDataUrl,
        });
      } else {
        setFollowupSession(null);
      }

      setIsSubmitting(false);
      setSubmittingMode(null);

      // 主KPI計測用 GA4 イベント発火
      if (typeof window !== 'undefined') {
        const w = window as Window & { gtag?: (...args: unknown[]) => void };
        w.gtag?.('event', 'coach_application_submit', {
          utm_source: utmParams.utm_source || '(direct)',
          utm_medium: utmParams.utm_medium || '(none)',
          utm_campaign: utmParams.utm_campaign || '(none)',
          review_status: nextReviewStatus,
        });
      }

      setIsSubmitted(true);
    } catch {
      setSubmitError('通信エラーが発生しました。時間をおいて再度お試しください。');
      setIsSubmitting(false);
      setSubmittingMode(null);
    }
  };

  const handleCompleteOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (canSubmitFull) {
      await submitApplication('full');
    } else if (canSubmitSplit) {
      await submitApplication('split');
    }
  };

  const handleCopyFollowupUrl = async () => {
    if (!followupSession?.photoUrl) return;
    try {
      await navigator.clipboard.writeText(followupSession.photoUrl);
      setCopiedFollowupUrl(true);
      window.setTimeout(() => setCopiedFollowupUrl(false), 2000);
    } catch {
      // clipboard unsupported
    }
  };

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#2C2B29] flex flex-col font-sans">
      <KidsCoachNavbar />

      <main className="flex-1 py-6 sm:py-10">
        <div className="max-w-3xl mx-auto px-3.5 sm:px-6 space-y-5">
          {/* タイトル */}
          <div className="space-y-2.5">
            <span className="font-en text-[10px] font-extrabold tracking-widest uppercase text-[#3E8E84] block">
              COACH ONBOARDING & REVIEW
            </span>
            <h1 className="font-heading text-xl sm:text-2xl font-bold text-[#2C2B29] tracking-tight">
              本人確認済みコーチ登録・審査フロー
            </h1>
            <p className="text-xs sm:text-sm text-[#5E5B54] leading-relaxed">
              お子様への指導安全性を守るため、<strong>情報登録 → 運営による目視審査 → 審査承認 → 登録完了</strong> の流れで公開されます。
            </p>

            {/* 登録フロー 4ステップ表示 */}
            <div className="grid grid-cols-4 gap-1.5 sm:gap-2 pt-1 text-[10px] sm:text-xs font-bold">
              {[
                { key: 'editing', label: '1. 情報登録', active: !isSubmitted, done: isSubmitted },
                {
                  key: 'pending_review',
                  label:
                    isSubmitted && submittedReviewStatus === 'awaiting_photos'
                      ? '2. 写真提出待ち'
                      : '2. 目視審査',
                  active: isSubmitted,
                  done: false,
                },
                { key: 'approve', label: '3. 審査承認', active: false, done: false },
                { key: 'complete', label: '4. 登録完了', active: false, done: false },
              ].map((st) => (
                <div
                  key={st.key}
                  className={`px-2 py-2 rounded-xl border text-center whitespace-nowrap truncate ${
                    st.active
                      ? 'bg-[#2C2B29] text-white border-[#2C2B29]'
                      : st.done
                        ? 'bg-[#D2E7DF]/60 text-[#3E8E84] border-[#3E8E84]/40'
                        : 'bg-white text-[#8A857B] border-[#EADBCC]'
                  }`}
                >
                  {st.label}
                </div>
              ))}
            </div>
          </div>

          {isSubmitted ? (
            submittedReviewStatus === 'awaiting_photos' ? (
              /* 分割提出完了・写真提出待ち画面 */
              <div className="bg-white rounded-3xl border border-[#EADBCC] p-6 sm:p-10 shadow-xs text-center space-y-5">
                <div className="w-14 h-14 rounded-full bg-sky-100 text-sky-700 flex items-center justify-center mx-auto">
                  <Clock className="w-7 h-7" strokeWidth={2} />
                </div>

                <div className="space-y-2">
                  <span className="inline-block text-xs font-bold text-sky-800 bg-sky-100 px-3.5 py-1 rounded-full">
                    フォーム受付完了・写真提出待ち
                  </span>
                  <h2 className="font-heading text-xl sm:text-2xl font-bold text-[#2C2B29]">
                    {displayName} コーチの申請を受け付けました
                  </h2>
                  <p className="text-xs sm:text-sm text-[#5E5B54] leading-relaxed">
                    {confirmationEmailSent
                      ? `ご登録メールアドレス（${coachEmail}）宛てに申請番号と「写真提出専用リンク」をお送りしました。`
                      : `申請番号を発行しました。審査へ進むため、顔写真とリアルタイム顔撮影の2点をご提出ください。`}
                    写真が揃い次第、通常の「運営目視審査待ち」へ移行します。
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-[#FDFBF7] border border-[#EADBCC] text-left text-xs space-y-1.5">
                  {applicationNumber && (
                    <div className="pb-1.5 mb-1.5 border-b border-[#EADBCC]/70 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#5E5B54] font-bold">申請番号（控え）：</span>
                      <span className="font-en font-extrabold text-sm text-[#E3644F] tracking-wide">
                        {applicationNumber}
                      </span>
                    </div>
                  )}
                  <div>
                    登録メール：<strong className="text-[#2C2B29] font-en">{coachEmail}</strong>
                  </div>
                  {coachingExperienceYears && (
                    <div>
                      指導経験：<strong className="text-[#2C2B29]">{coachingExperienceYears}</strong>
                    </div>
                  )}
                  {formattedQualifications.length > 0 && (
                    <div>
                      保有資格：<strong className="text-[#2C2B29]">{formattedQualifications.join('・')}</strong>
                    </div>
                  )}
                  <div>
                    種目：<strong className="text-[#2C2B29]">{selectedSports.join('・') || '未選択'}</strong>
                  </div>
                  <div>
                    対応エリア：<strong className="text-[#2C2B29]">{selectedAreas.join('・') || '未選択'}</strong>
                  </div>
                  <div>
                    提出状況：<strong className="text-sky-700">写真提出待ち（顔写真・カメラ撮影が未完了）</strong>
                  </div>
                </div>

                {followupSession && (
                  <div className="p-5 rounded-2xl bg-[#FDFBF7] border border-[#3E8E84]/35 space-y-4 text-left">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold text-xs sm:text-sm text-[#2C2B29]">
                        <Smartphone className="w-4 h-4 text-[#3E8E84]" />
                        <span>今すぐスマホで写真を提出する（QRコード / 専用リンク）</span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#3E8E84] bg-[#D2E7DF]/50 px-2.5 py-0.5 rounded-full">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>スマホ提出を自動検知中</span>
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row items-center gap-4">
                      {followupSession.qrDataUrl && (
                        <div className="bg-white p-2.5 rounded-2xl border border-[#EADBCC] shrink-0">
                          <img
                            src={followupSession.qrDataUrl}
                            alt="スマホ写真提出用QRコード"
                            className="w-40 h-40"
                          />
                        </div>
                      )}
                      <div className="space-y-2.5 text-xs text-[#5E5B54] flex-1 min-w-0">
                        <p className="leading-relaxed">
                          スマホのカメラで左のQRコードを読み取るか、メールに届いた専用リンクを開くと、顔写真のアップロードとカメラ撮影だけを行えます（1回限り・7日間有効）。
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={handleCopyFollowupUrl}
                            className="h-9 px-3.5 rounded-full bg-white border border-[#EADBCC] hover:border-[#2C2B29] text-[11px] font-bold text-[#2C2B29] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {copiedFollowupUrl ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#3E8E84]" />
                                <span>リンクをコピーしました</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>写真提出リンクをコピー</span>
                              </>
                            )}
                          </button>
                          <a
                            href={followupSession.photoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-9 px-3.5 rounded-full bg-[#3E8E84] hover:bg-[#32756d] text-white text-[11px] font-bold inline-flex items-center gap-1.5"
                          >
                            <span>この端末で開く</span>
                          </a>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {lineLoginEnabled && (
                  <div className="p-4 sm:p-5 rounded-2xl bg-[#06C755]/5 border border-[#06C755]/30 text-left space-y-2.5">
                    <div className="text-xs font-bold text-[#2C2B29]">
                      次回以降のログイン・新着チャット通知のLINE連携（コーチ推奨）
                    </div>
                    <p className="text-[11px] text-[#5E5B54] leading-relaxed">
                      LINEでログインしておくと、審査状況の確認や承認後のコーチダッシュボードへワンタップでアクセスでき、保護者様からの専用チャット新着通知もLINEで受け取れます。
                    </p>
                    <div className="max-w-xs">
                      <LineLoginButton
                        redirectTo="/coach/dashboard"
                        label="LINEでログインして連携する"
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
                  <Link
                    href="/login?redirectTo=/coach/dashboard"
                    className="w-full sm:w-auto inline-flex h-11 px-5 rounded-full bg-white border border-[#EADBCC] hover:border-[#2C2B29] text-xs font-bold text-[#2C2B29] items-center justify-center transition-colors whitespace-nowrap"
                  >
                    メールでダッシュボードへログイン
                  </Link>
                  <Link
                    href="/"
                    className="w-full sm:w-auto inline-flex h-11 px-6 rounded-full bg-[#2C2B29] hover:bg-[#3E8E84] text-white font-bold text-xs items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <span>トップページへ戻る</span>
                    <ArrowRight className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                  </Link>
                </div>
              </div>
            ) : (
              /* 申請完了・運営目視審査待ち画面 */
              <div className="bg-white rounded-3xl border border-[#EADBCC] p-6 sm:p-10 shadow-xs text-center space-y-5">
                <div className="w-14 h-14 rounded-full bg-[#FCE7A2]/70 text-[#8A5A00] flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-7 h-7" strokeWidth={2} />
                </div>

                <div className="space-y-2">
                  <span className="inline-block text-xs font-bold text-[#8A5A00] bg-[#FCE7A2] px-3.5 py-1 rounded-full">
                    申請受付完了・運営目視審査中
                  </span>
                  <h2 className="font-heading text-xl sm:text-2xl font-bold text-[#2C2B29]">
                    {displayName} コーチの登録申請を受け付けました
                  </h2>
                  <p className="text-xs sm:text-sm text-[#5E5B54] leading-relaxed">
                    {confirmationEmailSent
                      ? `ご登録メールアドレス（${coachEmail}）宛てに受付確認メールをお送りしました。`
                      : `ご提出いただいた顔写真・カメラ撮影画像を運営にて目視確認いたします。`}
                    審査承認後にメールでご案内いたしますので、承認後にコーチダッシュボードより振込先口座（Stripe Connect）連携およびレッスン枠の公開を行ってください。
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-[#FDFBF7] border border-[#EADBCC] text-left text-xs space-y-1.5">
                  {applicationNumber && (
                    <div className="pb-1.5 mb-1.5 border-b border-[#EADBCC]/70 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#5E5B54] font-bold">申請番号（控え）：</span>
                      <span className="font-en font-extrabold text-sm text-[#E3644F] tracking-wide">
                        {applicationNumber}
                      </span>
                    </div>
                  )}
                  <div>
                    登録メール：<strong className="text-[#2C2B29] font-en">{coachEmail}</strong>
                  </div>
                  {coachingExperienceYears && (
                    <div>
                      指導経験：<strong className="text-[#2C2B29]">{coachingExperienceYears}</strong>
                    </div>
                  )}
                  {formattedQualifications.length > 0 && (
                    <div>
                      保有資格：<strong className="text-[#2C2B29]">{formattedQualifications.join('・')}</strong>
                    </div>
                  )}
                  <div>
                    種目：<strong className="text-[#2C2B29]">{selectedSports.join('・') || '未選択'}</strong>
                  </div>
                  <div>
                    対応エリア：<strong className="text-[#2C2B29]">{selectedAreas.join('・') || '未選択'}</strong>
                  </div>
                  <div>
                    提出状況：
                    <strong className="text-[#3E8E84]">
                      顔写真登録済 / カメラ撮影済{selfieTimestamp ? `（${selfieTimestamp}）` : ''}
                    </strong>
                  </div>
                  <div className="pt-1 text-[11px] text-[#5E5B54]">
                    ※ 振込先口座連携（Stripe Connect）および報酬設定の反映は、審査承認後に有効となります。
                  </div>
                </div>

                {lineLoginEnabled && (
                  <div className="p-4 sm:p-5 rounded-2xl bg-[#06C755]/5 border border-[#06C755]/30 text-left space-y-2.5">
                    <div className="text-xs font-bold text-[#2C2B29]">
                      次回以降のログイン・新着チャット通知のLINE連携（コーチ推奨）
                    </div>
                    <p className="text-[11px] text-[#5E5B54] leading-relaxed">
                      LINEでログインしておくと、審査状況の確認や承認後のコーチダッシュボードへワンタップでアクセスでき、保護者様からの専用チャット新着通知もLINEで受け取れます。
                    </p>
                    <div className="max-w-xs">
                      <LineLoginButton
                        redirectTo="/coach/dashboard"
                        label="LINEでログインして連携する"
                      />
                    </div>
                  </div>
                )}

                <p className="text-[11px] text-[#5E5B54] leading-relaxed">
                  申請内容の修正が必要な場合は、申請番号を添えてお問い合わせ窓口よりご連絡ください。
                </p>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
                  <Link
                    href="/login?redirectTo=/coach/dashboard"
                    className="w-full sm:w-auto inline-flex h-11 px-5 rounded-full bg-white border border-[#EADBCC] hover:border-[#2C2B29] text-xs font-bold text-[#2C2B29] items-center justify-center transition-colors whitespace-nowrap"
                  >
                    メールでダッシュボードへログイン
                  </Link>
                  <Link
                    href="/contact"
                    className="w-full sm:w-auto inline-flex h-11 px-5 rounded-full bg-white border border-[#EADBCC] hover:border-[#2C2B29] text-xs font-bold text-[#5E5B54] items-center justify-center transition-colors whitespace-nowrap"
                  >
                    申請内容の修正を問い合わせる
                  </Link>
                  <Link
                    href="/"
                    className="w-full sm:w-auto inline-flex h-11 px-6 rounded-full bg-[#2C2B29] hover:bg-[#3E8E84] text-white font-bold text-xs items-center justify-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <span>トップページへ戻る</span>
                    <ArrowRight className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                  </Link>
                </div>
              </div>
            )
          ) : (
            <form
              onSubmit={handleCompleteOnboarding}
              onInput={trackInputStartOnce}
              onChange={trackInputStartOnce}
              onInvalid={handleFormInvalid}
              className="space-y-5 text-xs"
            >
              {/* 安心表示（所要時間・写真後日提出・下書き保存） */}
              <div className="p-3.5 rounded-2xl bg-[#D2E7DF]/35 border border-[#3E8E84]/35 flex items-center gap-2 text-[11px] sm:text-xs font-bold text-[#2C2B29]">
                <ShieldCheck className="w-4 h-4 text-[#3E8E84] shrink-0" strokeWidth={2} />
                <span>入力は約3分／顔写真は後日提出できます／下書き保存できます</span>
              </div>

              {/* 下書き復元・自動保存ステータスバー */}
              <div className="p-3.5 rounded-2xl bg-white border border-[#EADBCC] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="text-[11px] text-[#5E5B54] leading-relaxed">
                  {restoredFromDraftAt ? (
                    <span className="font-bold text-[#3E8E84]">
                      保存された下書きを復元しました（保存日時：{restoredFromDraftAt}）
                    </span>
                  ) : lastDraftSavedAt ? (
                    <span>
                      入力内容はこのブラウザに自動保存されています（最終保存：{lastDraftSavedAt}）
                    </span>
                  ) : (
                    <span>
                      入力内容（テキスト・選択項目）はこのブラウザに下書き保存でき、途中で離脱しても再開できます。
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => persistDraft(true)}
                    className="h-8 px-3 rounded-full bg-[#FDFBF7] border border-[#EADBCC] hover:border-[#2C2B29] text-[11px] font-bold text-[#2C2B29] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5 text-[#3E8E84]" />
                    <span>下書き保存</span>
                  </button>
                  {(restoredFromDraftAt || lastDraftSavedAt) && (
                    <button
                      type="button"
                      onClick={handleResetDraftAndForm}
                      className="h-8 px-3 rounded-full bg-white border border-[#EADBCC] hover:border-rose-300 text-[11px] font-bold text-[#5E5B54] hover:text-rose-600 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>下書きをクリア</span>
                    </button>
                  )}
                </div>
              </div>

              {/* STEP 1: プロフィール情報・顔写真・種目・エリア */}
              <div className="bg-white rounded-3xl border border-[#EADBCC] p-4 sm:p-6 shadow-xs space-y-4">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-[#2C2B29] text-white font-en text-[11px] font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <h2 className="font-heading text-sm sm:text-base font-bold text-[#2C2B29]">
                    基本プロフィール・顔写真
                  </h2>
                </div>

                {/* プロフィール顔写真アップロード */}
                <div className="p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#EADBCC] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {avatarPreview ? (
                      <img
                        src={avatarPreview}
                        alt="プロフィール顔写真"
                        className="w-16 h-16 rounded-2xl object-cover border border-[#3E8E84] shrink-0"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-2xl bg-white border border-dashed border-[#E3644F] flex flex-col items-center justify-center text-[10px] font-bold text-[#E3644F] shrink-0 text-center p-1">
                        <Upload className="w-4 h-4 mb-0.5" strokeWidth={1.75} />
                        <span>顔写真</span>
                      </div>
                    )}
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-bold text-[#2C2B29] flex flex-wrap items-center gap-1.5">
                        <span>公開プロフィール用 顔写真</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#E3644F]/10 text-[#E3644F]">
                          審査に必須（スマホ連携・後日提出可）
                        </span>
                      </div>
                      <p className="text-[11px] text-[#5E5B54] leading-relaxed">
                        マスク・サングラスなしの正面の顔写真を登録してください（PCに写真がない場合は下のスマホQR連携または後日提出をご利用いただけます）。
                        <span className="font-bold text-[#3E8E84]">まずはフォームだけ先に送信できます。</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <label className="px-3.5 py-2 rounded-full bg-white border border-[#EADBCC] hover:border-[#2C2B29] text-[11px] font-bold text-[#2C2B29] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                      <Upload className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="coach-name" className="block font-bold text-[#2C2B29] mb-1">
                      表示名（コーチ名） <span className="text-[#E3644F]">*</span>
                    </label>
                    <input
                      id="coach-name"
                      type="text"
                      required
                      placeholder="例: 山田 太郎"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-[#FDFBF7] text-xs font-bold text-[#2C2B29] focus:outline-none focus:border-[#E3644F] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="coach-email" className="block font-bold text-[#2C2B29] mb-1">
                      ご連絡用メールアドレス <span className="text-[#E3644F]">*</span>
                    </label>
                    <input
                      id="coach-email"
                      type="email"
                      required
                      placeholder="メールアドレスを入力してください"
                      value={coachEmail}
                      onChange={(e) => setCoachEmail(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-[#FDFBF7] text-xs font-bold text-[#2C2B29] focus:outline-none focus:border-[#E3644F] focus:bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="coach-title" className="block font-bold text-[#2C2B29] mb-1">
                      肩書き・競技実績 <span className="text-[#E3644F]">*</span>
                    </label>
                    <input
                      id="coach-title"
                      type="text"
                      required
                      placeholder="例: 元水泳選手・指導歴5年 / 小学校体育専門"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-[#FDFBF7] text-xs font-bold text-[#2C2B29] focus:outline-none focus:border-[#E3644F] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="coach-experience" className="block font-bold text-[#2C2B29] mb-1">
                      指導経験年数 <span className="text-[#E3644F]">*</span>
                    </label>
                    <select
                      id="coach-experience"
                      required
                      value={coachingExperienceYears}
                      onChange={(e) => setCoachingExperienceYears(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-[#FDFBF7] text-xs font-bold text-[#2C2B29] focus:outline-none focus:border-[#E3644F] focus:bg-white"
                    >
                      <option value="">選択してください</option>
                      {COACHING_EXPERIENCE_OPTIONS.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* 保有資格（任意・複数選択可） */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-bold text-[#2C2B29]">
                      保有資格（複数選択可・任意）
                    </span>
                    <span className="text-[10px] text-[#5E5B54]">
                      資格がない場合は未選択のままで問題ありません
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {COACH_QUALIFICATION_OPTIONS.map((qualification) => {
                      const checked = selectedQualifications.includes(qualification);
                      return (
                        <label
                          key={qualification}
                          className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer select-none ${
                            checked
                              ? 'bg-[#D2E7DF]/45 border-[#3E8E84] text-[#2C2B29]'
                              : 'bg-[#FDFBF7] border-[#EADBCC] text-[#5E5B54] hover:border-[#3E8E84]/70'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleQualification(qualification)}
                            className="rounded border-[#EADBCC] text-[#3E8E84] focus:ring-[#3E8E84]"
                          />
                          <span>{qualification}</span>
                        </label>
                      );
                    })}
                  </div>
                  {hasOtherQualification && (
                    <div className="pt-1">
                      <label
                        htmlFor="coach-qualification-other"
                        className="block text-[11px] font-bold text-[#5E5B54] mb-1"
                      >
                        その他の保有資格（自由記述）
                      </label>
                      <input
                        id="coach-qualification-other"
                        type="text"
                        maxLength={200}
                        placeholder="例: 日本赤十字社 水上安全法救助員、JATI-ATI など"
                        value={qualificationOther}
                        onChange={(e) => setQualificationOther(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-xl border border-[#EADBCC] bg-[#FDFBF7] text-xs font-bold text-[#2C2B29] focus:outline-none focus:border-[#E3644F] focus:bg-white"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1.5">
                    <span className="font-bold text-[#2C2B29]">
                      指導できるメイン種目（最大{MAX_SPORTS}つまで選択）
                    </span>
                    <span className="text-[10px] font-bold text-[#3E8E84]">
                      選択中: {selectedSports.length} / {MAX_SPORTS}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {SPORT_CATEGORIES.map((sport) => {
                      const active = selectedSports.includes(sport.name);
                      const disabled = !active && selectedSports.length >= MAX_SPORTS;
                      return (
                        <button
                          key={sport.slug}
                          type="button"
                          disabled={disabled}
                          onClick={() =>
                            toggleItem(
                              sport.name,
                              selectedSports,
                              setSelectedSports,
                              MAX_SPORTS
                            )
                          }
                          className={`px-3 py-1.5 rounded-full border text-xs font-bold transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[#3E8E84] text-white border-[#3E8E84] cursor-pointer'
                              : disabled
                                ? 'bg-[#F3EFE8] text-[#8A857B] border-[#EADBCC] cursor-not-allowed opacity-60'
                                : 'bg-[#FDFBF7] text-[#5E5B54] border-[#EADBCC] hover:border-[#3E8E84] cursor-pointer'
                          }`}
                        >
                          {sport.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 対応エリア（初期6区のみ表示） */}
                <div>
                  <span className="block font-bold text-[#2C2B29] mb-1.5">
                    対応エリア（複数選択可）
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {coreAreas.map((area) => {
                      const active = selectedAreas.includes(area.name);
                      return (
                        <button
                          key={area.slug}
                          type="button"
                          onClick={() =>
                            toggleItem(area.name, selectedAreas, setSelectedAreas)
                          }
                          className={`px-3 py-1.5 rounded-full border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-[#2C2B29] text-white border-[#2C2B29]'
                              : 'bg-[#FDFBF7] text-[#5E5B54] border-[#EADBCC] hover:border-[#2C2B29]'
                          }`}
                        >
                          {area.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label htmlFor="coach-bio" className="block font-bold text-[#2C2B29] mb-1">
                    自己紹介・指導方針
                  </label>
                  <textarea
                    id="coach-bio"
                    rows={3}
                    placeholder="指導方針やお子様・保護者様へのメッセージをご記入ください。"
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    className="w-full p-3 rounded-xl border border-[#EADBCC] bg-[#FDFBF7] text-xs text-[#2C2B29] leading-relaxed focus:outline-none focus:border-[#E3644F] focus:bg-white"
                  />
                </div>
              </div>

              {/* STEP 2: リアルタイム顔撮影 ＋ PC向けスマホQR連携 */}
              <div
                ref={photoSectionRef}
                className="bg-white rounded-3xl border border-[#EADBCC] p-4 sm:p-6 shadow-xs space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#E3644F] text-white font-en text-[11px] font-bold flex items-center justify-center shrink-0">
                      2
                    </span>
                    <h2 className="font-heading text-sm sm:text-base font-bold text-[#2C2B29]">
                      登録時リアルタイム顔撮影（審査に必須）
                    </h2>
                  </div>
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[#E3644F]/10 text-[#E3644F] whitespace-nowrap">
                    なりすまし防止コンプライアンス
                  </span>
                </div>

                <p className="text-[11px] text-[#5E5B54] leading-relaxed">
                  拾い画・なりすまし登録を防ぐため、その場でカメラによる顔撮影を行います（暗すぎる・壁などの単色画像は自動で弾かれます）。PCにカメラがない場合は、下のQRコードからスマホで2枚まとめて提出できます。
                  <span className="font-bold text-[#3E8E84]">まずはフォームだけ先に送信できます。</span>
                </p>

                {cameraError && (
                  <div className="p-3 rounded-xl bg-[#FCE7A2]/45 border border-[#EADBCC] text-[11px] text-[#2C2B29] flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-[#E3644F] shrink-0 mt-0.5" strokeWidth={1.75} />
                    <span>{cameraError}</span>
                  </div>
                )}

                {isCameraActive ? (
                  <div className="p-3.5 rounded-2xl bg-[#2C2B29] space-y-3 text-center">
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
                        className="h-10 px-5 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Camera className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                        <span>この顔で撮影する</span>
                      </button>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="h-10 px-4 rounded-full bg-white/15 text-white font-bold text-xs cursor-pointer"
                      >
                        キャンセル
                      </button>
                    </div>
                  </div>
                ) : liveSelfieUrl ? (
                  <div className="p-3.5 rounded-2xl bg-[#FDFBF7] border border-[#3E8E84]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={liveSelfieUrl}
                        alt="当日撮影セルフィー"
                        className="w-14 h-14 rounded-2xl object-cover border border-[#3E8E84] shrink-0"
                      />
                      <div className="space-y-0.5">
                        <div className="inline-flex items-center gap-1 font-bold text-[#3E8E84]">
                          <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={2} />
                          <span>
                            {handoffCompletedViaPhone
                              ? 'スマホ連携から撮影・提出完了（反映済）'
                              : '撮影完了（運営目視審査用に添付済）'}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#5E5B54] font-en">
                          撮影日時: {selfieTimestamp}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleStartCamera}
                      className="px-3 py-1.5 rounded-full bg-white border border-[#EADBCC] hover:border-[#2C2B29] text-[11px] font-bold text-[#5E5B54] inline-flex items-center gap-1 cursor-pointer self-start sm:self-auto whitespace-nowrap"
                    >
                      <RefreshCw className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                      <span>撮り直す</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <button
                      type="button"
                      onClick={handleStartCamera}
                      className="h-11 px-4 rounded-full bg-[#2C2B29] hover:bg-[#3E8E84] text-white font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Camera className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                      <span>この端末のカメラで顔写真を撮る</span>
                    </button>
                  </div>
                )}

                {/* PC向け：QRコードでのスマホ写真提出連携 */}
                <div className="pt-3 border-t border-[#EADBCC]/80 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold text-[#2C2B29]">
                      <QrCode className="w-4 h-4 text-[#3E8E84]" />
                      <span>スマホで顔写真アップロード・顔撮影を行う（QRコード連携）</span>
                    </div>
                    {handoffStatus === 'idle' && (
                      <button
                        type="button"
                        onClick={handleIssueQrHandoff}
                        className="h-9 px-3.5 rounded-full bg-[#FDFBF7] border border-[#3E8E84] hover:bg-[#3E8E84] text-[#3E8E84] hover:text-white text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        <span>スマホ連携用QRコードを表示</span>
                      </button>
                    )}
                  </div>

                  {handoffError && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold">
                      {handoffError}
                    </div>
                  )}

                  {handoffStatus === 'creating' && (
                    <div className="p-4 rounded-2xl bg-[#FDFBF7] border border-[#EADBCC] flex items-center gap-2 text-[11px] font-bold text-[#5E5B54]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#3E8E84]" />
                      <span>ワンタイムQRコードを発行しています...</span>
                    </div>
                  )}

                  {handoffStatus === 'pending' && handoffSession && (
                    <div className="p-4 rounded-2xl bg-[#FDFBF7] border border-[#3E8E84]/40 flex flex-col sm:flex-row items-center gap-4">
                      {handoffSession.qrDataUrl && (
                        <div className="bg-white p-2 rounded-2xl border border-[#EADBCC] shrink-0">
                          <img
                            src={handoffSession.qrDataUrl}
                            alt="スマホ写真提出連携QRコード"
                            className="w-36 h-36"
                          />
                        </div>
                      )}
                      <div className="space-y-2 text-[11px] text-[#5E5B54] flex-1">
                        <div className="inline-flex items-center gap-1.5 font-bold text-[#3E8E84]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>スマホからの写真提出を待機中...</span>
                        </div>
                        <p className="leading-relaxed">
                          スマホのカメラでQRコードを読み取ると、写真アップロードと顔撮影専用のページが開きます（個人情報は表示されません）。スマホで提出すると、このPC画面へ自動で反映されます。
                        </p>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          <span className="text-[10px] text-[#8A857B]">
                            有効期限：{new Date(handoffSession.expiresAt).toLocaleTimeString('ja-JP')}（30分間・1回限り）
                          </span>
                          <button
                            type="button"
                            onClick={handleIssueQrHandoff}
                            className="px-2.5 py-1 rounded-full bg-white border border-[#EADBCC] hover:border-[#2C2B29] text-[10px] font-bold text-[#5E5B54] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>QR再発行</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {handoffStatus === 'submitted' && (
                    <div className="p-3.5 rounded-2xl bg-[#D2E7DF]/45 border border-[#3E8E84]/40 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-[#2C2B29]">
                      <div className="flex items-center gap-1.5 text-[#3E8E84]">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>スマホからの顔写真・リアルタイム撮影が反映されました！下の送信ボタンから申請を完了してください。</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleIssueQrHandoff}
                        className="px-2.5 py-1 rounded-full bg-white border border-[#EADBCC] text-[10px] font-bold text-[#5E5B54] cursor-pointer"
                      >
                        スマホでやり直す
                      </button>
                    </div>
                  )}

                  {handoffStatus === 'expired' && (
                    <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-800">
                      <span className="font-bold">QRコードの有効期限が切れました。</span>
                      <button
                        type="button"
                        onClick={handleIssueQrHandoff}
                        className="px-3 py-1.5 rounded-full bg-white border border-amber-300 text-[11px] font-bold text-amber-900 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>QRコードを再発行</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* 審査申請前のチェックリスト ＆ 送信ボタン（一括提出 / 分割提出） */}
              <div className="bg-white rounded-3xl border border-[#EADBCC] p-4 sm:p-5 space-y-3">
                <div className="text-[11px] font-bold text-[#2C2B29]">
                  本人確認写真の提出状況（審査に必須・後日提出も可）
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-bold">
                  <div
                    className={`px-3 py-2 rounded-xl border flex items-center gap-1.5 ${
                      hasAvatar
                        ? 'bg-[#D2E7DF]/40 border-[#3E8E84]/40 text-[#3E8E84]'
                        : 'bg-[#FDFBF7] border-[#EADBCC] text-[#8A857B]'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                    <span>1. 顔写真登録{hasAvatar ? '（完了）' : '（未登録）'}</span>
                  </div>
                  <div
                    className={`px-3 py-2 rounded-xl border flex items-center gap-1.5 ${
                      hasVerifiedLiveSelfie
                        ? 'bg-[#D2E7DF]/40 border-[#3E8E84]/40 text-[#3E8E84]'
                        : 'bg-[#FDFBF7] border-[#EADBCC] text-[#8A857B]'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                    <span>2. 登録時顔撮影{hasVerifiedLiveSelfie ? '（完了）' : '（未撮影）'}</span>
                  </div>
                </div>
                <p className="text-[11px] text-[#5E5B54] leading-relaxed">
                  ※ 振込先口座および公的身分証の連携（Stripe Connect）は、運営による目視審査の承認後にコーチダッシュボードから行っていただけます。
                </p>

                {/* コーチ利用規約・プライバシーポリシー同意（必須） */}
                <div className="p-3.5 rounded-2xl border border-[#EADBCC] bg-[#FDFBF7]">
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      id="coach-terms"
                      type="checkbox"
                      required
                      checked={agreedToTerms}
                      onChange={(e) => setAgreedToTerms(e.target.checked)}
                      className="mt-0.5 rounded border-[#EADBCC] text-[#E3644F] focus:ring-[#E3644F]"
                    />
                    <span className="text-[11px] text-[#2C2B29] leading-relaxed">
                      <Link
                        href="/coach/terms"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold text-[#3E8E84] underline hover:text-[#2f7169]"
                      >
                        コーチ利用規約
                      </Link>
                      （自己都合キャンセル・業務委託条件・報酬規定を含む）および
                      <Link
                        href="/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold text-[#3E8E84] underline hover:text-[#2f7169]"
                      >
                        プライバシーポリシー
                      </Link>
                      に同意します <span className="text-[#E3644F] font-bold">*</span>
                    </span>
                  </label>
                </div>

                {submitError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                    {submitError}
                  </div>
                )}

                <div className="space-y-2.5">
                  <button
                    type="submit"
                    disabled={!canSubmitFull || isSubmitting}
                    className="w-full min-h-12 py-3 px-4 rounded-full bg-[#E3644F] hover:bg-[#d05540] text-white font-bold text-xs sm:text-sm flex items-center justify-center transition-colors shadow-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed text-center"
                  >
                    <span>
                      {isSubmitting && submittingMode === 'full'
                        ? '登録申請を送信中...'
                        : canSubmitFull
                          ? '登録情報を送信して審査へ進む'
                          : !isComplianceReady
                            ? '写真2項目を完了すると通常審査へ進めます'
                            : 'コーチ利用規約への同意が必要です'}
                    </span>
                  </button>

                  {!isComplianceReady && (
                    <div className="space-y-1.5 pt-1">
                      <button
                        type="button"
                        disabled={!canSubmitSplit || isSubmitting}
                        onClick={() => submitApplication('split')}
                        className="w-full min-h-11 py-2.5 px-4 rounded-full bg-white border-2 border-[#3E8E84] hover:bg-[#3E8E84]/5 text-[#3E8E84] font-bold text-xs sm:text-sm flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed text-center"
                      >
                        <span>
                          {isSubmitting && submittingMode === 'split'
                            ? 'フォーム先行申請を送信中...'
                            : '写真なしで先にフォームを送信する（写真は後から提出）'}
                        </span>
                      </button>
                      <p className="text-[11px] text-[#5E5B54] text-center leading-relaxed">
                        お名前・メール・肩書きの入力と規約同意のみで先に申請番号を発行できます。受付確認メールに届く専用リンクから、後からスマホで写真2点を提出できます。
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </form>
          )}
        </div>
      </main>

      <KidsCoachFooter />
    </div>
  );
}
