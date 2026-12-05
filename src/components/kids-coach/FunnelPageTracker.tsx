'use client';

import { useEffect, useRef } from 'react';
import { trackFunnelEventClient } from '@/lib/kcn-funnel-client';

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

    trackFunnelEventClient({ eventType });
  }, [eventType]);

  return null;
}
