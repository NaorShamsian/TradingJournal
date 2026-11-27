/**
 * Tools the trading agent can call. Each tool reads the active account's
 * trades through the same layer the dashboard uses (loadTradeUnits), so the
 * agent's numbers match what the user sees. The model never gets raw database
 * access: it can only call these read-only functions with validated inputs.
 */
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
// The SDK's tool helper uses the Zod 4 API; zod 3.25 ships it under 'zod/v4'
// (the rest of the backend keeps using the classic 'zod' import).
import { z } from 'zod/v4';
import { loadTradeUnits } from '../services/tradeUnits';
import { TradeGroup } from '../utils/tradeGrouping';
import { BREAKDOWN_DIMENSIONS, breakdown, compactTrade, describeJournal, filterUnits, summarize, TradeFilter } from './stats';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .describe('Date in YYYY-MM-DD (UTC), inclusive');

const filterShape = {
  from: isoDate.optional().describe('Only trades closed on or after this date (YYYY-MM-DD, UTC)'),
  to: isoDate.optional().describe('Only trades closed on or before this date (YYYY-MM-DD, UTC)'),
  symbol: z.string().optional().describe('Exact symbol, e.g. XAUUSD or NAS100'),
  strategy: z.string().optional().describe('Exact strategy name as listed by get_journal_overview'),
  session: z.enum(['Asia', 'London', 'New York', 'Other']).optional(),
  direction: z.enum(['BUY', 'SELL']).optional(),
};

/** Optional hooks so callers (CLI, API, evals) can see which tools run. */
export type ToolCallLogger = (name: string, input: unknown, output: string) => void;
export type ToolStartLogger = (name: string, input: unknown) => void;

let currentUnits: Promise<TradeGroup[]> | null = null;
/** Units are cached for the length of one agent run so every tool sees the same data. */
const units = () => (currentUnits ??= loadTradeUnits());
export const resetToolData = () => {
  currentUnits = null;
};

const json = (v: unknown) => JSON.stringify(v);

export const buildTools = (log: ToolCallLogger = () => {}, onStart: ToolStartLogger = () => {}) => {
  const wrap = <I>(name: string, fn: (input: I) => Promise<unknown>) => async (input: I) => {
    onStart(name, input);
    const out = json(await fn(input));
    log(name, input, out);
    return out;
  };

  const overview = betaZodTool({
    name: 'get_journal_overview',
    description:
      'Describe what the trading journal contains: total trades, the date range covered, and the exact symbols, strategies, sessions and mistake tags used. Call this first when you need valid filter values or need to know which dates have data.',
    inputSchema: z.object({}),
    run: wrap('get_journal_overview', async () => describeJournal(await units())),
  });

  const summary = betaZodTool({
    name: 'get_performance_summary',
    description:
      'Compute performance statistics (trades, win rate, net P&L, profit factor, average win/loss, expectancy, average R:R, best/worst trade) for the trades matching the filters. All filters are optional; with none it covers the whole journal.',
    inputSchema: z.object(filterShape),
    run: wrap('get_performance_summary', async (f: TradeFilter) => ({ filters: f, ...summarize(filterUnits(await units(), f)) })),
  });

  const byDimension = betaZodTool({
    name: 'get_breakdown',
    description:
      'Split the matching trades by one dimension and return trades, win rate, net P&L, expectancy and profit factor per group, sorted by net P&L. Use it to find where the user makes or loses money (e.g. by weekday, hour, session, symbol, strategy, mistake tag, emotion, or whether rules were followed). Weekday and hour use the close time in UTC.',
    inputSchema: z.object({ dimension: z.enum(BREAKDOWN_DIMENSIONS), ...filterShape }),
    run: wrap('get_breakdown', async ({ dimension, ...f }: TradeFilter & { dimension: (typeof BREAKDOWN_DIMENSIONS)[number] }) => ({
      dimension,
      filters: f,
      groups: breakdown(filterUnits(await units(), f), dimension),
    })),
  });

  const list = betaZodTool({
    name: 'list_trades',
    description:
      "List individual trades with the user's own journal fields (notes, entry/exit reason, emotion, mistake tags, followed rules, self rating). Use it to read what actually happened in specific trades, e.g. the biggest losses of a period. Returns at most `limit` trades.",
    inputSchema: z.object({
      ...filterShape,
      outcome: z.enum(['win', 'loss', 'breakeven']).optional(),
      sort_by: z.enum(['close_time', 'net_profit']).default('close_time'),
      order: z.enum(['asc', 'desc']).default('desc'),
      limit: z.number().int().min(1).max(50).default(10),
    }),
    run: wrap('list_trades', async ({ sort_by, order, limit, ...f }: TradeFilter & { sort_by: string; order: string; limit: number }) => {
      const matched = filterUnits(await units(), f);
      const key = (u: TradeGroup) => (sort_by === 'net_profit' ? u.netProfit : +new Date(u.closeTime));
      const sorted = [...matched].sort((a, b) => (order === 'asc' ? key(a) - key(b) : key(b) - key(a)));
      return { filters: f, totalMatching: matched.length, returned: Math.min(limit, matched.length), trades: sorted.slice(0, limit).map(compactTrade) };
    }),
  });

  const period = z.object({ from: isoDate, to: isoDate });
  const compare = betaZodTool({
    name: 'compare_periods',
    description:
      'Compare performance between two date ranges (for example this week vs last week, or this month vs last month). Optional symbol/strategy/session/direction filters apply to both periods.',
    inputSchema: z.object({
      period_a: period.describe('First range'),
      period_b: period.describe('Second range'),
      symbol: filterShape.symbol,
      strategy: filterShape.strategy,
      session: filterShape.session,
      direction: filterShape.direction,
    }),
    run: wrap('compare_periods', async ({ period_a, period_b, ...f }: { period_a: { from: string; to: string }; period_b: { from: string; to: string } } & TradeFilter) => {
      const all = await units();
      return {
        period_a: { ...period_a, ...summarize(filterUnits(all, { ...f, ...period_a })) },
        period_b: { ...period_b, ...summarize(filterUnits(all, { ...f, ...period_b })) },
      };
    }),
  });

  return [overview, summary, byDimension, list, compare];
};
