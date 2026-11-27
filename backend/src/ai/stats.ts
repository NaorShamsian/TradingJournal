/**
 * Pure trading-statistics helpers used by the AI agent's tools.
 *
 * Everything here works on trade "units" (smart-grouped trades, see
 * utils/tradeGrouping.ts) that are already in memory, so it can be unit-tested
 * and evaluated without a database or a model. All dates are handled in UTC.
 */
import { TradeGroup } from '../utils/tradeGrouping';

export interface TradeFilter {
  /** Inclusive start date, YYYY-MM-DD (UTC), compared with the close time. */
  from?: string;
  /** Inclusive end date, YYYY-MM-DD (UTC), compared with the close time. */
  to?: string;
  symbol?: string;
  strategy?: string;
  session?: string;
  direction?: 'BUY' | 'SELL';
  outcome?: 'win' | 'loss' | 'breakeven';
}

export const BREAKDOWN_DIMENSIONS = [
  'symbol',
  'session',
  'strategy',
  'direction',
  'weekday',
  'hour',
  'mistake_tag',
  'emotion',
  'followed_rules',
] as const;
export type BreakdownDimension = (typeof BREAKDOWN_DIMENSIONS)[number];

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const dayStart = (iso: string) => Date.parse(`${iso}T00:00:00.000Z`);
const dayEnd = (iso: string) => Date.parse(`${iso}T23:59:59.999Z`);

export const outcomeOf = (u: TradeGroup): 'win' | 'loss' | 'breakeven' =>
  u.netProfit > 0 ? 'win' : u.netProfit < 0 ? 'loss' : 'breakeven';

export const filterUnits = (units: TradeGroup[], f: TradeFilter = {}): TradeGroup[] =>
  units.filter((u) => {
    const closed = +new Date(u.closeTime);
    if (f.from && closed < dayStart(f.from)) return false;
    if (f.to && closed > dayEnd(f.to)) return false;
    if (f.symbol && u.symbol.toUpperCase() !== f.symbol.toUpperCase()) return false;
    if (f.strategy && (u.strategy || 'Unassigned').toLowerCase() !== f.strategy.toLowerCase()) return false;
    if (f.session && (u.session || 'Other').toLowerCase() !== f.session.toLowerCase()) return false;
    if (f.direction && u.type !== f.direction) return false;
    if (f.outcome && outcomeOf(u) !== f.outcome) return false;
    return true;
  });

export interface Summary {
  trades: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRatePct: number;
  netPnL: number;
  grossProfit: number;
  grossLoss: number;
  /** null when there are no losing trades (undefined ratio). */
  profitFactor: number | null;
  avgWin: number;
  avgLoss: number;
  /** Average net result per trade. */
  expectancy: number;
  avgRR: number | null;
  avgDurationMinutes: number | null;
  bestTrade: number | null;
  worstTrade: number | null;
  firstClose: string | null;
  lastClose: string | null;
}

export const summarize = (units: TradeGroup[]): Summary => {
  const wins = units.filter((u) => u.netProfit > 0);
  const losses = units.filter((u) => u.netProfit < 0);
  const grossProfit = wins.reduce((s, u) => s + u.netProfit, 0);
  const grossLoss = Math.abs(losses.reduce((s, u) => s + u.netProfit, 0));
  const netPnL = units.reduce((s, u) => s + u.netProfit, 0);
  const rrs = units.map((u) => u.rr).filter((r): r is number => typeof r === 'number' && r > 0);
  const durations = units.map((u) => u.durationMinutes).filter((d): d is number => typeof d === 'number');
  const closes = units.map((u) => +new Date(u.closeTime));

  return {
    trades: units.length,
    wins: wins.length,
    losses: losses.length,
    breakeven: units.length - wins.length - losses.length,
    winRatePct: units.length ? round((wins.length / units.length) * 100) : 0,
    netPnL: round(netPnL),
    grossProfit: round(grossProfit),
    grossLoss: round(grossLoss),
    profitFactor: grossLoss > 0 ? round(grossProfit / grossLoss) : null,
    avgWin: wins.length ? round(grossProfit / wins.length) : 0,
    avgLoss: losses.length ? round(grossLoss / losses.length) : 0,
    expectancy: units.length ? round(netPnL / units.length) : 0,
    avgRR: rrs.length ? round(rrs.reduce((s, r) => s + r, 0) / rrs.length) : null,
    avgDurationMinutes: durations.length ? Math.round(durations.reduce((s, d) => s + d, 0) / durations.length) : null,
    bestTrade: units.length ? round(Math.max(...units.map((u) => u.netProfit))) : null,
    worstTrade: units.length ? round(Math.min(...units.map((u) => u.netProfit))) : null,
    firstClose: closes.length ? new Date(Math.min(...closes)).toISOString() : null,
    lastClose: closes.length ? new Date(Math.max(...closes)).toISOString() : null,
  };
};

/** Keys a unit belongs to for a dimension (a trade can carry several mistake tags). */
const keysFor = (u: TradeGroup, dim: BreakdownDimension): string[] => {
  switch (dim) {
    case 'symbol':
      return [u.symbol];
    case 'session':
      return [u.session || 'Other'];
    case 'strategy':
      return [u.strategy || 'Unassigned'];
    case 'direction':
      return [u.type];
    case 'weekday':
      return [WEEKDAYS[new Date(u.closeTime).getUTCDay()]];
    case 'hour':
      return [`${String(new Date(u.closeTime).getUTCHours()).padStart(2, '0')}:00 UTC`];
    case 'mistake_tag': {
      const tags: string[] = Array.isArray(u.mistakeTags) ? u.mistakeTags.filter(Boolean) : [];
      return tags.length ? tags : ['(no mistake tag)'];
    }
    case 'emotion':
      return [u.emotion ? String(u.emotion) : '(not recorded)'];
    case 'followed_rules':
      return [u.followedRules === true ? 'followed rules' : u.followedRules === false ? 'broke rules' : '(not recorded)'];
  }
};

export interface BreakdownRow {
  group: string;
  trades: number;
  winRatePct: number;
  netPnL: number;
  expectancy: number;
  profitFactor: number | null;
}

export const breakdown = (units: TradeGroup[], dim: BreakdownDimension): BreakdownRow[] => {
  const groups = new Map<string, TradeGroup[]>();
  units.forEach((u) => keysFor(u, dim).forEach((k) => groups.set(k, [...(groups.get(k) || []), u])));
  return Array.from(groups.entries())
    .map(([group, list]) => {
      const s = summarize(list);
      return { group, trades: s.trades, winRatePct: s.winRatePct, netPnL: s.netPnL, expectancy: s.expectancy, profitFactor: s.profitFactor };
    })
    .sort((a, b) => b.netPnL - a.netPnL);
};

/** A small, model-friendly view of one trade (no screenshots, no raw MT5 ids). */
export const compactTrade = (u: TradeGroup) => ({
  id: String(u._id),
  symbol: u.symbol,
  direction: u.type,
  openTime: new Date(u.openTime).toISOString(),
  closeTime: new Date(u.closeTime).toISOString(),
  durationMinutes: u.durationMinutes ?? null,
  volume: u.volume,
  entryPrice: u.entryPrice,
  exitPrice: u.exitPrice,
  netProfit: u.netProfit,
  rr: u.rr ?? null,
  positions: u.positionsCount,
  strategy: u.strategy || 'Unassigned',
  session: u.session || 'Other',
  emotion: u.emotion || null,
  mistakeTags: u.mistakeTags || [],
  followedRules: u.followedRules ?? null,
  selfRating: u.selfRating ?? null,
  entryReason: u.entryReason || null,
  exitReason: u.exitReason || null,
  notes: u.notes || null,
});

/** What the journal contains, so the model can pick sensible filters and dates. */
export const describeJournal = (units: TradeGroup[]) => {
  const s = summarize(units);
  const distinct = (vals: (string | undefined)[]) => Array.from(new Set(vals.filter(Boolean) as string[])).sort();
  const journaled = units.filter((u) => u.notes || u.entryReason || u.exitReason || u.emotion || (u.mistakeTags || []).length);
  return {
    totalTrades: units.length,
    firstClose: s.firstClose,
    lastClose: s.lastClose,
    symbols: distinct(units.map((u) => u.symbol)),
    strategies: distinct(units.map((u) => u.strategy || 'Unassigned')),
    sessions: distinct(units.map((u) => u.session || 'Other')),
    mistakeTags: distinct(units.flatMap((u) => u.mistakeTags || [])),
    tradesWithJournalNotes: journaled.length,
  };
};
