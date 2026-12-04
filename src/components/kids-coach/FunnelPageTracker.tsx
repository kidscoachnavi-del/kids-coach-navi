'use client';

import { useEffect, useRef } from 'react';
import {
  extractUtmFromSearchParams,
  persistUtmToSessionStorage,
  readUtmFromSessionStorage,
} from '@/lib/kcn-utm';

interface FunnelPageTrackerProps {
  eventType: 'recruit_view' | 'onboarding_view';
}

/**
 * 対象ページ表示時に1回だけ /api/kcn/track へ閲覧イベントを送信する非表示クライアントコンポーネント。
 * React Strict Mode での二重送信を useRef で抑止し、送信失敗時も画面表示に影響させない（fail-open）。
 */
export default function FunnelPageTracker({
  eventType,
}: FunnelPageTrackerProps) {
  const sentRef = useRef(false);

  useEffect(() => {
    if (sentRef.current || typeof window === 'undefined') {
      return;
    }
    sentRef.current = true;

    try {
      const fromQuery = extractUtmFromSearchParams(window.location.search);
      persistUtmToSessionStorage(fromQuery);
      const stored = readUtmFromSessionStorage();

      const utmSource = fromQuery.utm_source ?? stored.utm_source;
      const utmMedium = fromQuery.utm_medium ?? stored.utm_medium;
      const utmCampaign = fromQuery.utm_campaign ?? stored.utm_campaign;

      void fetch('/api/kcn/track', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          event_type: eventType,
          utm_source: utmSource,
          utm_medium: utmMedium,
          utm_campaign: utmCampaign,
          referrer: document.referrer || null,
        }),
        keepalive: true,
      }).catch(() => {
        // 計測エラーで画面表示・操作を妨げない（fail-open）
      });
    } catch {
      // 例外は無視して fail-open を維持
    }
  }, [eventType]);

  return null;
}
