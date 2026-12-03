// キッズコーチナビ マスタデータ・共通型定義（運営主体: SWIM PARTNERS）

export interface PublishedCoachService {
  id: string;
  title: string;
  sportCategory: string;
  sportSlug: string | null;
  description: string;
  targetAreas: string[];
  price: number;
  durationMinutes: number;
  targetAges: string;
}

export interface Coach {
  id: string;
  name: string;
  kana: string;
  initial: string;
  title: string;
  avatar: string;
  rating: number;
  reviewCount: number;
  hourlyRate: number; // 単位: 円
  durationMinutes: number;
  sports: string[]; // 例: ["水泳", "かけっこ"]
  sportsSlugs: string[]; // 例: ["swimming", "running"]
  specialties: string[]; // 得意分野タグ
  areas: string[]; // 対応エリア 例: ["世田谷区", "目黒区", "渋谷区"]
  areaSlugs: string[]; // 例: ["setagaya", "meguro"]
  bio: string;
  achievements: string[]; // 競技実績
  coachingHistory: string[]; // 指導歴
  targetAges: string; // 対象年齢
  message: string;
  isVerified: boolean; // 身元確認済みフラグ
  coachingExperienceYears?: string | null;
  qualifications?: string[] | null;
  qualificationOther?: string | null;
  publishedServices?: PublishedCoachService[];
}

export interface AvailableSlot {
  id: string;
  coachId: string;
  serviceId?: string;
  serviceTitle?: string;
  serviceCategory?: string;
  price?: number;
  durationMinutes?: number;
  date: string; // "2026-11-14"
  dayOfWeek: string; // "土"
  startTime: string; // "10:00"
  endTime: string; // "11:00"
  status: 'available' | 'booked';
}

// 種目カテゴリーマスタ（SEO / AIO対応）
export interface SportCategory {
  slug: string;
  name: string;
  badge: string;
  code: string;
  shortDesc: string;
  longDesc: string;
  subCategories: string[];
  recommendedAges: string;
  priceFrom: number;
}

export const SPORT_CATEGORIES: SportCategory[] = [
  {
    slug: 'running',
    name: 'かけっこ・陸上',
    badge: '運動会・徒競走対策',
    code: '01 / RUNNING',
    shortDesc: '走り方フォーム改善、運動会・徒競走対策、スタートダッシュ練習',
    longDesc: '「走るのが遅い」「腕振りがぎこちない」を丁寧に分析。足の接地、腕振り、姿勢を楽しく改善し、お子様のペースに合わせてフォーム向上・タイム短縮を目指します。',
    subCategories: ['走り方フォーム改善', '運動会・徒競走対策', 'スタートダッシュ練習', '姿勢・体幹づくり'],
    recommendedAges: '3歳〜高校生（中心は小学生）',
    priceFrom: 5000,
  },
  {
    slug: 'school-pe',
    name: '学校体育克服',
    badge: '苦手克服サポート',
    code: '02 / GYMNASTICS',
    shortDesc: '逆上がり・鉄棒、跳び箱、縄跳び・二重跳び、マット運動',
    longDesc: '体育の授業でつまずきがちな鉄棒や跳び箱を完全マンツーマンで指導。スモールステップで恐怖心を取り除き、「できた！」の達成感を育みます。',
    subCategories: ['逆上がり・鉄棒', '跳び箱（開脚跳び）', '縄跳び・二重跳び', 'マット運動・体育基礎'],
    recommendedAges: '3歳〜高校生（中心は小学生）',
    priceFrom: 5000,
  },
  {
    slug: 'swimming',
    name: '水泳',
    badge: '人気急上昇',
    code: '03 / SWIMMING',
    shortDesc: '水慣れ・顔つけ、バタ足・息継ぎ、クロール25m完泳、4泳法',
    longDesc: '東京都内のご希望エリアに合わせて、個人指導が可能な環境で完全マンツーマン指導。集団スイミングスクールで順番待ちばかりだったお子様も、60分フルで練習できて無理なく進級・完泳を目指せます。',
    subCategories: ['水慣れ・顔つけ', 'バタ足・息継ぎ克服', 'クロール25m完泳', '平泳ぎ・背泳ぎ・バタフライ'],
    recommendedAges: '3歳〜高校生（中心は小学生）',
    priceFrom: 5000,
  },
];

// 対応エリアマスタ（SSoT：初期エリアは東京都内6区のみ・会場は施設名ではなく区・駅エリアで表記）
export interface AreaInfo {
  slug: string;
  name: string;
  prefecture: string;
  stationAreas: string[];
}

export const CORE_AREA_SLUGS = [
  'setagaya',
  'meguro',
  'minato',
  'shibuya',
  'shinagawa',
  'shinjuku',
] as const;

export const AREA_LIST: AreaInfo[] = [
  {
    slug: 'setagaya',
    name: '世田谷区',
    prefecture: '東京都',
    stationAreas: [
      '二子玉川駅エリア',
      '三軒茶屋駅エリア',
      '用賀・桜新町駅エリア',
      '下北沢・成城学園前駅エリア',
    ],
  },
  {
    slug: 'meguro',
    name: '目黒区',
    prefecture: '東京都',
    stationAreas: [
      '中目黒駅エリア',
      '自由が丘駅エリア',
      '学芸大学・都立大学駅エリア',
      '目黒駅エリア',
    ],
  },
  {
    slug: 'minato',
    name: '港区',
    prefecture: '東京都',
    stationAreas: [
      '麻布十番・六本木駅エリア',
      '品川・田町駅エリア',
      '表参道・青山一丁目駅エリア',
      '白金高輪駅エリア',
    ],
  },
  {
    slug: 'shibuya',
    name: '渋谷区',
    prefecture: '東京都',
    stationAreas: [
      '渋谷・原宿駅エリア',
      '恵比寿・代官山駅エリア',
      '代々木上原・幡ヶ谷駅エリア',
      '笹塚駅エリア',
    ],
  },
  {
    slug: 'shinagawa',
    name: '品川区',
    prefecture: '東京都',
    stationAreas: [
      '大井町駅エリア',
      '五反田・大崎駅エリア',
      '武蔵小山・戸越銀座駅エリア',
      '天王洲アイル駅エリア',
    ],
  },
  {
    slug: 'shinjuku',
    name: '新宿区',
    prefecture: '東京都',
    stationAreas: [
      '新宿・西新宿駅エリア',
      '高田馬場・早稲田駅エリア',
      '四ツ谷・市ヶ谷駅エリア',
      '神楽坂・飯田橋駅エリア',
    ],
  },
];

/** 日本時間（Asia/Tokyo）での今日の YYYY-MM-DD 文字列を返す */
export function getTodayJstYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export interface SportVisualAsset {
  src: string;
  alt: string;
  shapeClass: string;
}

// 種目別Heroで利用するリソグラフイラストと背景モチーフ定義
export const SPORT_VISUALS: Record<string, SportVisualAsset> = {
  running: {
    src: '/images/kids-coach/feature-01.png',
    alt: 'かけっこフォーム指導のイラスト',
    shapeClass: 'rounded-full bg-[#FCE7A2]/75',
  },
  'school-pe': {
    src: '/images/kids-coach/feature-02-park.png',
    alt: '公園での鉄棒・逆上がり指導のイラスト',
    shapeClass: 'rounded-[32px] -rotate-6 bg-[#D2E7DF]/75',
  },
  swimming: {
    src: '/images/kids-coach/sport-swimming.png',
    alt: '水泳・クロール指導のイラスト',
    shapeClass: 'rounded-full bg-[#88C8D8]/30',
  },
};
