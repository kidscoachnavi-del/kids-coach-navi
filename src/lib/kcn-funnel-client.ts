'use client';

import type {
  ClientTrackableEventType,
  OnboardingValidationFieldKey,
} from '@/lib/kcn-funnel';
import {
  extractUtmFromSearchParams,
  KcnUtmParams,
  persistUtmToSessionStorage,
  readUtmFromSessionStorage,
} from '@/lib/kcn-utm';

export const KCN_FUNNEL_SESSION_STORAGE_KEY = 'kcn_funnel_session_id_v1';
const KCN_FUNNEL_ONCE_PREFIX = 'kcn_funnel_once_v1:';
const ANONYMOUS_SESSION_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;

/**
 * ブラウザセッション単位の匿名 session_id を生成・取得する（個人情報を含めない）
 */
export function getOrCreateFunnelSessionId(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const existing = window.sessionStorage.getItem(KCN_FUNNEL_SESSION_STORAGE_KEY);
    if (existing && ANONYMOUS_SESSION_ID_PATTERN.test(existing)) {
      return existing;
    }

    const generated =
      typeof window.crypto?.randomUUID === 'function'
        ? window.crypto.randomUUID()
        : `kcn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;

    window.sessionStorage.setItem(KCN_FUNNEL_SESSION_STORAGE_KEY, generated);
    return generated;
  } catch {
    return null;
  }
}

/**
 * 同一セッション内で1回だけ送信すべきイベントの送信済み判定・マークを行う
 * - 未送信なら true を返して送信済みとしてマークする
 * - 既に送信済みなら false を返す
 */
export function claimFunnelSessionOnce(
  eventType: ClientTrackableEventType,
  sessionId: string | null
): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const key = `${KCN_FUNNEL_ONCE_PREFIX}${sessionId ?? 'anon'}:${eventType}`;
    if (window.sessionStorage.getItem(key) === '1') {
      return false;
    }
    window.sessionStorage.setItem(key, '1');
    return true;
  } catch {
    // sessionStorage が使えない環境でも呼び出し元の useRef ガードにフォールバック
    return true;
  }
}

/**
 * クライアントから POST /api/kcn/track へ非個人情報のファネルイベントを送信する（fail-open）
 */
export function trackFunnelEventClient(params: {
  eventType: ClientTrackableEventType;
  utm?: Partial<KcnUtmParams>;
  fieldKey?: OnboardingValidationFieldKey;
  oncePerSession?: boolean;
}): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  try {
    const sessionId = getOrCreateFunnelSessionId();
    if (params.oncePerSession && !claimFunnelSessionOnce(params.eventType, sessionId)) {
      return false;
    }

    const fromQuery = extractUtmFromSearchParams(window.location.search);
    persistUtmToSessionStorage(fromQuery);
    const stored = readUtmFromSessionStorage();

    const utmSource =
      params.utm?.utm_source ?? fromQuery.utm_source ?? stored.utm_source;
    const utmMedium =
      params.utm?.utm_medium ?? fromQuery.utm_medium ?? stored.utm_medium;
    const utmCampaign =
      params.utm?.utm_campaign ?? fromQuery.utm_campaign ?? stored.utm_campaign;

    const payload: Record<string, unknown> = {
      event_type: params.eventType,
      utm_source: utmSource,
      utm_medium: utmMedium,
      utm_campaign: utmCampaign,
      referrer: document.referrer || null,
      session_id: sessionId,
    };

    if (params.eventType === 'onboarding_validation_error' && params.fieldKey) {
      payload.field_key = params.fieldKey;
    }

    void fetch('/api/kcn/track', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {
      // 計測エラーで画面表示・操作を妨げない（fail-open）
    });

    return true;
  } catch {
    // 例外は無視して fail-open を維持
    return false;
  }
}
