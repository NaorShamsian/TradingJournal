/**
 * Offline checks for the AI layer. No database and no model calls, so they are free:
 *   npm run ai:test
 * Covers the statistics the tools return and the weekly review's grounding check.
 */
import assert from 'node:assert/strict';
import { TradeGroup } from '../../utils/tradeGrouping';
import { breakdown, filterUnits, summarize } from '../stats';
import { computeWeekFacts, verifyReview, WeeklyReview, weekStartOf } from '../weeklyReview';

let n = 0;
const fake = (id: string, closeTime: string, netProfit: number, extra: Partial<TradeGroup> = {}): TradeGroup =>
  ({
    _id: id,
    symbol: 'XAUUSD',
    type: 'BUY',
    openTime: new Date(Date.parse(closeTime) - 30 * 60000),
    closeTime: new Date(closeTime),
    volume: 0.1,
    entryPrice: 2000,
    exitPrice: 2001,
    netProfit,
    session: 'London',
    strategy: 'Breakout',
    positionsCount: 1,
    exitsCount: 1,
    isGrouped: false,
    memberIds: [id],
    rawExits: [],
    ...extra,
  }) as unknown as TradeGroup;

const units = [
  fake('a', '2026-11-16T10:00:00Z', 50), // previous week
  fake('b', '2026-11-23T09:00:00Z', 120), // Monday
  fake('c', '2026-11-24T14:00:00Z', -80, { symbol: 'NAS100', session: 'New York', followedRules: false, mistakeTags: ['FOMO'] }),
  fake('d', '2026-11-26T10:30:00Z', 40.555),
  fake('e', '2026-11-29T23:59:00Z', 0), // Sunday, breakeven
  fake('f', '2026-11-30T00:00:00Z', 999), // next Monday, must be excluded
];

const test = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`ok - ${name}`);
};

test('weekStartOf returns the Monday of the week (UTC)', () => {
  assert.equal(weekStartOf('2026-11-29'), '2026-11-23'); // Sunday
  assert.equal(weekStartOf('2026-11-23'), '2026-11-23'); // Monday
  assert.equal(weekStartOf('2026-11-25'), '2026-11-23');
});

test('filterUnits uses inclusive UTC days', () => {
  const week = filterUnits(units, { from: '2026-11-23', to: '2026-11-29' });
  assert.deepEqual(week.map((u) => String(u._id)), ['b', 'c', 'd', 'e']);
});

test('summarize counts wins, losses, breakeven and rounds money', () => {
  const s = summarize(filterUnits(units, { from: '2026-11-23', to: '2026-11-29' }));
  assert.equal(s.trades, 4);
  assert.equal(s.wins, 2);
  assert.equal(s.losses, 1);
  assert.equal(s.breakeven, 1);
  assert.equal(s.netPnL, 80.56);
  assert.equal(s.winRatePct, 50);
  assert.equal(s.profitFactor, 2.01);
});

test('summarize of no trades has no profit factor', () => {
  const s = summarize([]);
  assert.equal(s.trades, 0);
  assert.equal(s.profitFactor, null);
});

test('breakdown groups add up to the total', () => {
  const week = filterUnits(units, { from: '2026-11-23', to: '2026-11-29' });
  const rows = breakdown(week, 'symbol');
  assert.equal(Math.round(rows.reduce((s, r) => s + r.netPnL, 0) * 100) / 100, summarize(week).netPnL);
  assert.equal(rows[0].group, 'XAUUSD'); // sorted by net P&L
});

const wf = computeWeekFacts(units, '2026-11-26');

test('computeWeekFacts builds the fact sheet for the right week', () => {
  assert.equal(wf.weekStart, '2026-11-23');
  assert.equal(wf.weekEnd, '2026-11-29');
  assert.equal(wf.facts['week.trades'], 4);
  assert.equal(wf.facts['previousWeek.netPnL'], 50);
  assert.equal(wf.facts['week.by_symbol.NAS100.netPnL'], -80);
  assert.equal(wf.facts['week.by_followed_rules.broke rules.trades'], 1);
  assert.equal(wf.facts['trade.c.netProfit'], -80);
  assert.ok(!wf.tradeIds.has('f'));
});

const goodReview: WeeklyReview = {
  grade: 'mixed',
  headline: { en: 'Small green week, one rule break cost most of it', he: 'Small green week, one rule break cost most of it' },
  summary: { en: 'Two wins on gold, one FOMO loss on NAS100.', he: 'Two wins on gold, one FOMO loss on NAS100.' },
  keyMetrics: [
    { label: { en: 'Net P&L', he: 'Net P&L' }, factKey: 'week.netPnL', value: 80.56, unit: 'currency' },
    { label: { en: 'Win rate', he: 'Win rate' }, factKey: 'week.winRatePct', value: 50, unit: 'percent' },
  ],
  whatWorked: [{ point: { en: 'Gold breakouts paid.', he: 'Gold breakouts paid.' }, factKeys: ['week.by_symbol.XAUUSD.netPnL'], tradeIds: ['b', 'd'] }],
  whatHurt: [{ point: { en: 'The FOMO trade on NAS100.', he: 'The FOMO trade on NAS100.' }, factKeys: ['trade.c.netProfit'], tradeIds: ['c'] }],
  ruleBreaks: [{ tradeId: 'c', issue: { en: 'Entered on FOMO against the plan', he: 'Entered on FOMO against the plan' } }],
  focusNextWeek: [{ en: 'Only trade the London session setups from the plan', he: 'Only trade the London session setups from the plan' }],
};

test('verifyReview passes a grounded review', () => {
  const check = verifyReview(goodReview, wf);
  assert.deepEqual(check.issues, []);
  assert.equal(check.passed, true);
});

test('verifyReview catches a wrong number, an unknown key and an unknown trade', () => {
  const bad: WeeklyReview = {
    ...goodReview,
    keyMetrics: [
      { label: { en: 'Net P&L', he: 'Net P&L' }, factKey: 'week.netPnL', value: 95, unit: 'currency' },
      { label: { en: 'Sharpe', he: 'Sharpe' }, factKey: 'week.sharpe', value: 1.2, unit: 'ratio' },
    ],
    ruleBreaks: [{ tradeId: 'zzz', issue: { en: 'made up', he: 'made up' } }],
  };
  const check = verifyReview(bad, wf);
  assert.equal(check.passed, false);
  assert.equal(check.issues.length, 3);
});

test('verifyReview flags a no_trades grade on a week with trades', () => {
  const check = verifyReview({ ...goodReview, grade: 'no_trades' }, wf);
  assert.equal(check.passed, false);
});

console.log(`\n${n} checks passed`);
