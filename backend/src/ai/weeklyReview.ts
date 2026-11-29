/**
 * Weekly review: a structured coaching report for one trading week.
 *
 * This is a workflow, not an agent. The code computes every statistic for the
 * week up front, flattens them into a fact sheet ("week.netPnL": 412.5, ...),
 * and makes one Claude call whose output must match a JSON schema. Each number
 * in the report has to cite the fact key it came from, so verifyReview() can
 * check the whole report against the fact sheet without another model call.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod/v4';
import { TradeGroup } from '../utils/tradeGrouping';
import { breakdown, BreakdownDimension, compactTrade, filterUnits, summarize, Summary } from './stats';
import { MODEL } from './agent';

const DAY = 86400000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Monday (UTC) of the week that contains `date` (YYYY-MM-DD). */
export const weekStartOf = (date: string) => {
  const ms = Date.parse(`${date}T00:00:00.000Z`);
  const dow = new Date(ms).getUTCDay(); // 0 = Sunday
  return isoDay(ms - ((dow + 6) % 7) * DAY);
};

const SUMMARY_FACTS: (keyof Summary)[] = [
  'trades',
  'wins',
  'losses',
  'winRatePct',
  'netPnL',
  'grossProfit',
  'grossLoss',
  'profitFactor',
  'avgWin',
  'avgLoss',
  'expectancy',
  'avgRR',
  'bestTrade',
  'worstTrade',
];
const BREAKDOWNS: BreakdownDimension[] = ['symbol', 'session', 'weekday', 'strategy', 'mistake_tag', 'emotion', 'followed_rules'];

export interface WeekFacts {
  weekStart: string;
  weekEnd: string;
  /** Flat fact sheet: every number the report may state, keyed by a stable path. */
  facts: Record<string, number>;
  /** The week's trades with the user's own journal notes. */
  trades: ReturnType<typeof compactTrade>[];
  tradeIds: Set<string>;
}

export const computeWeekFacts = (units: TradeGroup[], anyDayInWeek: string): WeekFacts => {
  const weekStart = weekStartOf(anyDayInWeek);
  const weekEnd = isoDay(Date.parse(weekStart) + 6 * DAY);
  const prevStart = isoDay(Date.parse(weekStart) - 7 * DAY);
  const prevEnd = isoDay(Date.parse(weekStart) - DAY);

  const week = filterUnits(units, { from: weekStart, to: weekEnd });
  const prev = filterUnits(units, { from: prevStart, to: prevEnd });
  const facts: Record<string, number> = {};

  const addSummary = (prefix: string, s: Summary) =>
    SUMMARY_FACTS.forEach((k) => {
      const v = s[k];
      if (typeof v === 'number') facts[`${prefix}.${k}`] = v;
    });
  addSummary('week', summarize(week));
  addSummary('previousWeek', summarize(prev));

  BREAKDOWNS.forEach((dim) =>
    breakdown(week, dim).forEach((row) => {
      const base = `week.by_${dim}.${row.group}`;
      facts[`${base}.trades`] = row.trades;
      facts[`${base}.netPnL`] = row.netPnL;
      facts[`${base}.winRatePct`] = row.winRatePct;
    })
  );

  const trades = [...week].sort((a, b) => +new Date(a.closeTime) - +new Date(b.closeTime)).map(compactTrade);
  trades.forEach((t) => (facts[`trade.${t.id}.netProfit`] = t.netProfit));
  return { weekStart, weekEnd, facts, trades, tradeIds: new Set(trades.map((t) => t.id)) };
};

/** Every user-facing string is written in both languages so the UI can switch instantly. */
const Text = z.object({ en: z.string().describe('English'), he: z.string().describe('Hebrew') });

const Metric = z.object({
  label: Text.describe('Short label shown to the user'),
  factKey: z.string().describe('The exact key from the fact sheet this number comes from'),
  value: z.number().describe('The value of that fact, copied exactly'),
  unit: z.enum(['currency', 'percent', 'count', 'ratio']),
});

const Point = z.object({
  point: Text.describe('One sentence'),
  factKeys: z.array(z.string()).describe('Fact sheet keys that support this point (may be empty when it rests only on journal notes)'),
  tradeIds: z.array(z.string()).describe('IDs of trades this point is about (may be empty)'),
});

export const WeeklyReviewSchema = z.object({
  grade: z.enum(['strong', 'solid', 'mixed', 'weak', 'no_trades']),
  headline: Text.describe('One line verdict on the week'),
  summary: Text.describe('2-3 sentences'),
  keyMetrics: z.array(Metric).describe('3 to 6 numbers that matter most this week'),
  whatWorked: z.array(Point).describe('0 to 3 items'),
  whatHurt: z.array(Point).describe('0 to 3 items'),
  ruleBreaks: z.array(z.object({ tradeId: z.string(), issue: Text })).describe('Trades where the journal shows a broken rule or a mistake tag; empty if none'),
  focusNextWeek: z.array(Text).describe('1 to 3 concrete, process-focused actions'),
});
export type WeeklyReview = z.infer<typeof WeeklyReviewSchema>;

// Kept byte-for-byte stable so it can be served from the prompt cache.
const SYSTEM_PROMPT = `You are TradeMind, a trading performance coach inside the user's personal MT5 trading journal. You write a weekly review of one trading week.

You receive a fact sheet (a JSON object of key -> number) and the week's trades with the user's own notes.
- Every number you write must come from the fact sheet. In keyMetrics, set factKey to the exact key and value to its exact value. In whatWorked and whatHurt, list the keys and trade IDs each point relies on.
- Do not compute new numbers (no sums, differences or percentages of your own). If a comparison matters, cite both keys, e.g. week.netPnL and previousWeek.netPnL.
- Use only trade IDs that appear in the trades list.
- Judge the process, not just the result: rule breaks, mistake tags, emotions and the user's notes matter as much as P&L.
- focusNextWeek items are actions the user controls (e.g. "no trades in the first 15 minutes of New York"), not profit targets or market predictions.
- If the week has no trades, set grade to no_trades, keep every list empty except focusNextWeek, and say so plainly.
- Every text field has an English (en) and a Hebrew (he) version with the same meaning. Write natural Hebrew, not a word-for-word translation; keep symbols, session names and trading terms such as P&L, R:R and win rate in English. You analyse past performance only; do not give financial advice.`;

export interface ReviewCheck {
  passed: boolean;
  issues: string[];
}

/** Deterministic grounding check: every cited number and trade must exist and match. */
export const verifyReview = (review: WeeklyReview, wf: WeekFacts): ReviewCheck => {
  const issues: string[] = [];
  const checkKey = (key: string, where: string) => {
    if (!(key in wf.facts)) issues.push(`${where}: unknown fact key "${key}"`);
  };
  const checkTrade = (id: string, where: string) => {
    if (!wf.tradeIds.has(id)) issues.push(`${where}: unknown trade id "${id}"`);
  };

  review.keyMetrics.forEach((m, i) => {
    const where = `keyMetrics[${i}] "${m.label.en}"`;
    if (!(m.factKey in wf.facts)) return issues.push(`${where}: unknown fact key "${m.factKey}"`);
    const truth = wf.facts[m.factKey];
    if (Math.abs(truth - m.value) > 0.011) issues.push(`${where}: value ${m.value} but ${m.factKey} = ${truth}`);
  });
  [...review.whatWorked.map((p, i) => [p, `whatWorked[${i}]`] as const), ...review.whatHurt.map((p, i) => [p, `whatHurt[${i}]`] as const)].forEach(
    ([p, where]) => {
      p.factKeys.forEach((k) => checkKey(k, where));
      p.tradeIds.forEach((id) => checkTrade(id, where));
    }
  );
  review.ruleBreaks.forEach((r, i) => checkTrade(r.tradeId, `ruleBreaks[${i}]`));

  const tradeCount = wf.facts['week.trades'] ?? 0;
  if (tradeCount === 0 && review.grade !== 'no_trades') issues.push('grade: week has no trades but grade is not no_trades');
  if (tradeCount > 0 && review.grade === 'no_trades') issues.push(`grade: no_trades but the week has ${tradeCount} trades`);
  if (review.focusNextWeek.length < 1 || review.focusNextWeek.length > 3) issues.push(`focusNextWeek: ${review.focusNextWeek.length} items (expected 1-3)`);
  if (review.keyMetrics.length > 6) issues.push(`keyMetrics: ${review.keyMetrics.length} items (expected at most 6)`);
  return { passed: issues.length === 0, issues };
};

export interface WeeklyReviewResult {
  weekStart: string;
  weekEnd: string;
  review: WeeklyReview | null;
  /** Set when the model declined or the output could not be parsed. */
  error?: string;
  check: ReviewCheck | null;
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number };
  model: string;
}

export const generateWeeklyReview = async (
  units: TradeGroup[],
  opts: { week: string; client?: Anthropic }
): Promise<WeeklyReviewResult> => {
  const client = opts.client ?? new Anthropic();
  const wf = computeWeekFacts(units, opts.week);

  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: 'medium', format: betaZodOutputFormat(WeeklyReviewSchema) },
    // On a safety decline, re-run the request on a fallback model chosen by the API.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: `Write the weekly review for ${wf.weekStart} to ${wf.weekEnd} (Monday to Sunday, UTC).` },
          { type: 'text', text: `<fact_sheet>\n${JSON.stringify(wf.facts)}\n</fact_sheet>` },
          { type: 'text', text: `<trades>\n${JSON.stringify(wf.trades)}\n</trades>` },
        ],
      },
    ],
  });

  const usage = {
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
    cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
  };
  const base = { weekStart: wf.weekStart, weekEnd: wf.weekEnd, usage, model: response.model };
  if (response.stop_reason === 'refusal') return { ...base, review: null, check: null, error: 'The model declined to write this review.' };
  if (response.stop_reason === 'max_tokens') return { ...base, review: null, check: null, error: 'The review was cut off by max_tokens.' };
  const review = response.parsed_output;
  if (!review) return { ...base, review: null, check: null, error: 'The model output did not match the review schema.' };
  return { ...base, review, check: verifyReview(review, wf) };
};
