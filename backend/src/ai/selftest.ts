/**
 * Runs every agent tool against the real database, without calling the model,
 * and checks the tool numbers against the dashboard's own totals.
 *   npm run ai:selftest
 */
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { buildTools, resetToolData } from './tools';
import { loadTradeUnits } from '../services/tradeUnits';

dotenv.config();

const main = async () => {
  await mongoose.connect(process.env.MONGO_URI as string);
  try {
    resetToolData();
    const calls: { name: string; output: string }[] = [];
    const tools = buildTools((name, _input, output) => calls.push({ name, output }));
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    const run = async (name: string, input: Record<string, unknown>) => JSON.parse(await (byName[name] as any).run(input));

    const overview = await run('get_journal_overview', {});
    console.log('overview:', overview);

    const all = await run('get_performance_summary', {});
    const units = await loadTradeUnits();
    const dashboardNet = Math.round(units.reduce((s, u) => s + u.netProfit, 0) * 100) / 100;
    console.log('summary (all):', all);
    console.log(`check: tool netPnL ${all.netPnL} vs dashboard ${dashboardNet} -> ${all.netPnL === dashboardNet ? 'OK' : 'MISMATCH'}`);
    console.log(`check: trades ${all.trades} vs units ${units.length} -> ${all.trades === units.length ? 'OK' : 'MISMATCH'}`);

    const weekday = await run('get_breakdown', { dimension: 'weekday' });
    const sumGroups = Math.round(weekday.groups.reduce((s: number, g: any) => s + g.netPnL, 0) * 100) / 100;
    console.log('breakdown weekday:', weekday.groups);
    console.log(`check: weekday groups sum ${sumGroups} vs total ${all.netPnL} -> ${Math.abs(sumGroups - all.netPnL) < 0.05 ? 'OK' : 'MISMATCH'}`);

    const worst = await run('list_trades', { sort_by: 'net_profit', order: 'asc', limit: 3 });
    console.log('3 worst trades:', worst.trades.map((t: any) => `${t.closeTime.slice(0, 10)} ${t.symbol} ${t.direction} ${t.netProfit}`));

    if (overview.lastClose) {
      const end = overview.lastClose.slice(0, 10);
      const start = new Date(Date.parse(end) - 6 * 86400000).toISOString().slice(0, 10);
      const prevEnd = new Date(Date.parse(start) - 86400000).toISOString().slice(0, 10);
      const prevStart = new Date(Date.parse(prevEnd) - 6 * 86400000).toISOString().slice(0, 10);
      const cmp = await run('compare_periods', { period_a: { from: start, to: end }, period_b: { from: prevStart, to: prevEnd } });
      console.log('compare last 7d vs previous 7d:', { a: [cmp.period_a.from, cmp.period_a.to, cmp.period_a.trades, cmp.period_a.netPnL], b: [cmp.period_b.from, cmp.period_b.to, cmp.period_b.trades, cmp.period_b.netPnL] });
    }
    console.log(`tool calls logged: ${calls.length}`);
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
