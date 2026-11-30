import type { Metadata } from 'next';
import CoachPhotoUploadClient from '@/components/kids-coach/CoachPhotoUploadClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '本人確認・写真提出（スマホ専用） | キッズコーチナビ',
  description: 'キッズコーチナビ 本人確認済みコーチ申請の本人確認写真提出ページです。',
  robots: {
    index: false,
    follow: false,
  },
};

interface CoachPhotoPageProps {
  params: Promise<{ token: string }>;
}

export default async function CoachPhotoUploadPage({ params }: CoachPhotoPageProps) {
  const { token } = await params;
  return <CoachPhotoUploadClient token={token} />;
}
