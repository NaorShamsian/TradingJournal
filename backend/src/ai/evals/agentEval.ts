/**
 * Online eval for the chat agent. Each case asks a question whose correct
 * answer is computed in code from the same data, then checks that the answer
 * states that number and that the agent used a tool (never guessed).
 *   npm run ai:eval            -> all cases
 *   npm run ai:eval -- 2       -> only the first 2 cases
 * This calls the model once per case (roughly 5-10 cents each), so run it on purpose.
 */
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { askTradingAgent } from '../agent';
import { breakdown, filterUnits, summarize } from '../stats';
import { loadTradeUnits } from '../../services/tradeUnits';
import { TradeGroup } from '../../utils/tradeGrouping';

dotenv.config();

interface Case {
  id: string;
  question: string;
  /** Numbers the answer must contain (any one of the formats is accepted). */
  expect: (units: TradeGroup[]) => number[];
}

const CASES: Case[] = [
  { id: 'total-net', question: 'What is my total net P&L across the whole journal?', expect: (u) => [summarize(u).netPnL] },
  { id: 'total-trades', question: 'How many trades are in my journal in total?', expect: (u) => [summarize(u).trades] },
  { id: 'win-rate', question: 'What is my overall win rate?', expect: (u) => [summarize(u).winRatePct] },
  {
    id: 'best-weekday',
    question: 'On which weekday did I make the most money, and how much was it?',
    expect: (u) => [breakdown(u, 'weekday')[0]?.netPnL ?? 0],
  },
  {
    id: 'worst-trade',
    question: 'What was my single worst trade result (the biggest loss)?',
    expect: (u) => [summarize(u).worstTrade ?? 0],
  },
  {
    id: 'month-net',
    question: 'What was my net P&L in the most recent calendar month that has trades?',
    expect: (u) => {
      const last = summarize(u).lastClose;
      if (!last) return [0];
      const month = last.slice(0, 7);
      const end = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).toISOString().slice(0, 10);
      return [summarize(filterUnits(u, { from: `${month}-01`, to: end })).netPnL];
    },
  },
];

/** Formats a number may appear in: 1002.47, 1,002.47, 1002.5, -80 / 80 (sign in words). */
const variants = (n: number) => {
  const abs = Math.abs(n);
  const out = new Set<string>();
  for (const d of [2, 1, 0]) {
    const fixed = abs.toFixed(d);
    out.add(fixed);
    out.add(Number(fixed).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
  }
  if (Number.isInteger(abs)) out.add(String(abs));
  return [...out];
};
const mentions = (answer: string, n: number) => variants(n).some((v) => answer.replace(/[$₪]/g, '').includes(v));

const main = async () => {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is missing in backend/.env');
  const limit = Number(process.argv[2]) || CASES.length;
  await mongoose.connect(process.env.MONGO_URI as string);
  try {
    const units = await loadTradeUnits();
    let passed = 0;
    let inTok = 0;
    let outTok = 0;
    for (const c of CASES.slice(0, limit)) {
      const expected = c.expect(units);
      const r = await askTradingAgent(c.question);
      inTok += r.usage.inputTokens + r.usage.cacheReadTokens + r.usage.cacheWriteTokens;
      outTok += r.usage.outputTokens;
      const usedTool = r.toolCalls.length > 0;
      const numbersOk = expected.every((n) => mentions(r.answer, n));
      const ok = usedTool && numbersOk;
      if (ok) passed++;
      console.log(`${ok ? 'PASS' : 'FAIL'} ${c.id}: expected ${expected.join(', ')} | tools ${r.toolCalls.map((t) => t.name).join(', ') || 'none'}`);
      if (!ok) console.log(`     answer: ${r.answer.slice(0, 300).replace(/\n/g, ' ')}`);
    }
    console.log(`\n${passed}/${limit} passed | tokens in ${inTok}, out ${outTok}`);
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
