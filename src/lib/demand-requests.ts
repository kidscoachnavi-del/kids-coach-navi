// 保護者の「希望種目・エリア」リクエスト（需要データ収集・分析）ストア

export interface DemandRequest {
  id: string;
  sportName: string;
  areaName: string;
  note?: string;
  contactEmail?: string;
  createdAt: string;
}

const DEMAND_STORAGE_KEY = 'kcn_demand_requests_v1';

/** 保存済みの需要リクエスト一覧を取得する（ブラウザ保存分のみ・サンプルフォールバックなし） */
export function loadDemandRequests(): DemandRequest[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(DEMAND_STORAGE_KEY);
    if (!raw) return [];
    const saved = JSON.parse(raw) as DemandRequest[];
    if (!Array.isArray(saved)) return [];
    return saved;
  } catch {
    return [];
  }
}

/** 新しい需要リクエストをブラウザに保存する */
export function saveDemandRequest(
  input: Omit<DemandRequest, 'id' | 'createdAt'>
): DemandRequest {
  const created: DemandRequest = {
    ...input,
    id: `dem-${Date.now()}`,
    createdAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(DEMAND_STORAGE_KEY);
      const current = raw ? (JSON.parse(raw) as DemandRequest[]) : [];
      const next = Array.isArray(current) ? [created, ...current] : [created];
      localStorage.setItem(DEMAND_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ストレージ無効環境は無視
    }
  }
  return created;
}

/** 需要リクエストを「種目 × エリア」単位で件数集計してランキング順に返す */
export function aggregateDemandTrends(requests: DemandRequest[]): Array<{
  key: string;
  sportName: string;
  areaName: string;
  count: number;
  latestNote?: string;
}> {
  const map = new Map<
    string,
    { sportName: string; areaName: string; count: number; latestNote?: string }
  >();

  requests.forEach((req) => {
    const sport = req.sportName.trim();
    const area = req.areaName.trim();
    if (!sport || !area) return;
    const key = `${area}__${sport}`;
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
      if (!existing.latestNote && req.note) {
        existing.latestNote = req.note;
      }
    } else {
      map.set(key, {
        sportName: sport,
        areaName: area,
        count: 1,
        latestNote: req.note,
      });
    }
  });

  return Array.from(map.entries())
    .map(([key, val]) => ({ key, ...val }))
    .sort((a, b) => b.count - a.count);
}
