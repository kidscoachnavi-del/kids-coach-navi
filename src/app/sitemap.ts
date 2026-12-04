import { MetadataRoute } from 'next';
import { SPORT_CATEGORIES, AREA_LIST } from '@/data/kids-coach-master';
import { fetchApprovedCoachesWithSlots } from '@/lib/kcn-coaches';

const CORE_AREA_SLUGS = ['setagaya', 'meguro', 'minato', 'shibuya', 'shinagawa', 'shinjuku'];

// 新規承認コーチの公開ページを即時反映させるため動的生成を指定
export const dynamic = 'force-dynamic';

/**
 * Googleクローラー・AI検索エンジン向け動的サイトマップ (/sitemap.xml)
 * キッズコーチナビの公開ページ群（トップ・種目・種目×初期6区・コーチ詳細）を自動通知
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL || 'https://kids-coach-navi.com';

  // 1. 静的・主要ページ
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 1.0,
    },
    {
      url: `${baseUrl}/sports`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/coaches`,
      lastModified: new Date(),
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/coach-recruit`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/for-gyms`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/faq`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    {
      url: `${baseUrl}/contact`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${baseUrl}/terms`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.4,
    },
    {
      url: `${baseUrl}/privacy`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.4,
    },
    {
      url: `${baseUrl}/tokushoho`,
      lastModified: new Date(),
      changeFrequency: 'monthly',
      priority: 0.4,
    },
  ];

  // 2. キッズコーチナビ 種目ページ (/sports/[sport_slug])
  const activeSports = SPORT_CATEGORIES;
  const sportRoutes: MetadataRoute.Sitemap = activeSports.map((sport) => ({
    url: `${baseUrl}/sports/${sport.slug}`,
    lastModified: new Date(),
    changeFrequency: 'weekly',
    priority: 0.9,
  }));

  // 3. キッズコーチナビ 種目×初期6区エリアページ (/sports/[sport_slug]/[area_slug])
  const coreAreas = AREA_LIST.filter((a) => CORE_AREA_SLUGS.includes(a.slug));
  const sportAreaRoutes: MetadataRoute.Sitemap = activeSports.flatMap((sport) =>
    coreAreas.map((area) => ({
      url: `${baseUrl}/sports/${sport.slug}/${area.slug}`,
      lastModified: new Date(),
      changeFrequency: 'weekly',
      priority: 0.85,
    }))
  );

  // 4. キッズコーチナビ コーチ詳細ページ (/coaches/[id])（DBの承認済み実コーチのみ）
  const { coaches: approvedCoaches } = await fetchApprovedCoachesWithSlots();
  const coachRoutes: MetadataRoute.Sitemap = approvedCoaches.map((coach) => ({
    url: `${baseUrl}/coaches/${coach.id}`,
    lastModified: new Date(),
    changeFrequency: 'weekly',
    priority: 0.8,
  }));

  return [
    ...staticRoutes,
    ...sportRoutes,
    ...sportAreaRoutes,
    ...coachRoutes,
  ];
}
