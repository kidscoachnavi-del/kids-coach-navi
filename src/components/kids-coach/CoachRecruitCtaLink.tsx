'use client';

import React, { useEffect, useSyncExternalStore } from 'react';
import {
  appendUtmToUrl,
  extractUtmFromSearchParams,
  persistUtmToSessionStorage,
  readUtmFromSessionStorage,
} from '@/lib/kcn-utm';

interface CoachRecruitCtaLinkProps {
  baseUrl: string;
  className?: string;
  children: React.ReactNode;
}

const subscribeNoop = () => () => {};

/**
 * コーチ募集LPのクエリにある utm_* を sessionStorage へ保持しつつ登録画面へ引き継ぐ CTA リンク
 */
export default function CoachRecruitCtaLink({
  baseUrl,
  className,
  children,
}: CoachRecruitCtaLinkProps) {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const fromQuery = extractUtmFromSearchParams(window.location.search);
    persistUtmToSessionStorage(fromQuery);
  }, []);

  // SSR とハイドレーションの一致を保ちつつ、クライアント側では UTM 付き URL を同期算出する
  const href = useSyncExternalStore(
    subscribeNoop,
    () => {
      const fromQuery = extractUtmFromSearchParams(window.location.search);
      const stored = readUtmFromSessionStorage();
      const merged = {
        utm_source: fromQuery.utm_source ?? stored.utm_source,
        utm_medium: fromQuery.utm_medium ?? stored.utm_medium,
        utm_campaign: fromQuery.utm_campaign ?? stored.utm_campaign,
      };
      return appendUtmToUrl(baseUrl, merged);
    },
    () => baseUrl
  );

  return (
    <a href={href} className={className}>
      {children}
    </a>
  );
}
