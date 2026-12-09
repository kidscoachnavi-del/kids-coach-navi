'use client';

import React, { useEffect, useSyncExternalStore } from 'react';
import {
  appendUtmToUrl,
  readUtmFromSessionStorage,
  resolveAndPersistClientUtm,
  resolveClientUtm,
} from '@/lib/kcn-utm';

interface CoachRecruitCtaLinkProps {
  baseUrl: string;
  className?: string;
  children: React.ReactNode;
}

const subscribeNoop = () => () => {};

/**
 * コーチ募集LPのクエリにある utm_* またはリファラ推論値を sessionStorage へ保持しつつ登録画面へ引き継ぐ CTA リンク
 */
export default function CoachRecruitCtaLink({
  baseUrl,
  className,
  children,
}: CoachRecruitCtaLinkProps) {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    resolveAndPersistClientUtm();
  }, []);

  // SSR とハイドレーションの一致を保ちつつ、クライアント側では UTM 付き URL を同期算出する
  const href = useSyncExternalStore(
    subscribeNoop,
    () => {
      const resolved = resolveClientUtm({
        search: window.location.search,
        stored: readUtmFromSessionStorage(),
        referrer: document.referrer,
        currentHost: window.location.hostname,
      });
      return appendUtmToUrl(baseUrl, resolved);
    },
    () => baseUrl
  );

  return (
    <a href={href} className={className}>
      {children}
    </a>
  );
}
