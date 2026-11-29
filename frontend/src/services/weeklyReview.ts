/** Client for GET /api/ai/weekly-review (one structured, fact-checked review per week). */
const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

/** Every user-facing string comes in both languages, so switching language needs no new request. */
export interface LocalizedText {
  en: string;
  he: string;
}

export interface ReviewMetric {
  label: LocalizedText;
  factKey: string;
  value: number;
  unit: 'currency' | 'percent' | 'count' | 'ratio';
}

export interface ReviewPoint {
  point: LocalizedText;
  factKeys: string[];
  tradeIds: string[];
}

export interface WeeklyReview {
  grade: 'strong' | 'solid' | 'mixed' | 'weak' | 'no_trades';
  headline: LocalizedText;
  summary: LocalizedText;
  keyMetrics: ReviewMetric[];
  whatWorked: ReviewPoint[];
  whatHurt: ReviewPoint[];
  ruleBreaks: { tradeId: string; issue: LocalizedText }[];
  focusNextWeek: LocalizedText[];
}

export interface WeeklyReviewResponse {
  cached: boolean;
  weekStart: string;
  weekEnd: string;
  review: WeeklyReview | null;
  error?: string;
  check: { passed: boolean; issues: string[] } | null;
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number };
  model: string;
}

export const fetchWeeklyReview = async (week: string, refresh = false): Promise<WeeklyReviewResponse> => {
  const qs = new URLSearchParams({ week, ...(refresh ? { refresh: '1' } : {}) });
  const res = await fetch(`${API_BASE_URL}/ai/weekly-review?${qs}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || `HTTP error ${res.status}`);
  return body as WeeklyReviewResponse;
};
