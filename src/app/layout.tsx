import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const SITE_URL =
  process.env.NEXT_PUBLIC_APP_URL || "https://kids-coach-navi.com";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "キッズコーチナビ ｜ Kids Coach Navi by SWIM PARTNERS",
  description: "子ども向け出張マンツーマンスポーツ指導プラットフォーム「キッズコーチナビ」",
  manifest: "/manifest.json",
  openGraph: {
    type: "website",
    locale: "ja_JP",
    siteName: "キッズコーチナビ by SWIM PARTNERS",
    images: [
      {
        url: "/og-default.png",
        width: 1200,
        height: 630,
        alt: "キッズコーチナビ by SWIM PARTNERS",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    images: ["/og-default.png"],
  },
};

// 全ページ共通のビューポート設定（スケーリング・ズーム制御）
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover", // safe-area-inset 対応（ノッチ付き端末）
  interactiveWidget: "resizes-content", // ソフトキーボード展開時のレイアウトシフト防止
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const gaMeasurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim();

  return (
    <html lang="ja" suppressHydrationWarning>
      <body
        className="antialiased font-sans relative min-h-screen bg-background text-foreground selection:bg-sky-100"
        suppressHydrationWarning
      >
        {gaMeasurementId && (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaMeasurementId)}`}
              strategy="afterInteractive"
            />
            <Script id="ga4-gtag-init" strategy="afterInteractive">
              {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', ${JSON.stringify(gaMeasurementId)});`}
            </Script>
          </>
        )}
        {children}
        <Toaster />
      </body>
    </html>
  );
}
