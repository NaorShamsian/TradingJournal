/**
 * Generate a weekly review from the terminal:
 *   npm run review -- 2026-11-23
 * The date can be any day of the week; the review covers its Monday-Sunday (UTC).
 * Prints the review and the grounding check (every cited number vs the fact sheet).
 */
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Anthropic from '@anthropic-ai/sdk';
import { generateWeeklyReview } from './weeklyReview';
import { loadTradeUnits } from '../services/tradeUnits';

dotenv.config();

const main = async () => {
  const [week = new Date().toISOString().slice(0, 10)] = process.argv.slice(2);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) {
    console.error('Usage: npm run review -- YYYY-MM-DD');
    process.exit(1);
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY is missing in backend/.env');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI as string);
  try {
    const started = Date.now();
    const result = await generateWeeklyReview(await loadTradeUnits(), { week });
    console.log(`Week ${result.weekStart} .. ${result.weekEnd}`);
    if (!result.review) console.log(`No review: ${result.error}`);
    else console.log(JSON.stringify(result.review, null, 2));
    if (result.check) {
      console.log(`--- grounding check: ${result.check.passed ? 'PASSED' : 'FAILED'} ---`);
      result.check.issues.forEach((i) => console.log(`  - ${i}`));
    }
    const u = result.usage;
    console.log(`--- ${result.model} | in ${u.inputTokens} (cache read ${u.cacheReadTokens}) | out ${u.outputTokens} | ${((Date.now() - started) / 1000).toFixed(1)}s ---`);
  } catch (err) {
    if (err instanceof Anthropic.APIError) console.error(`Anthropic API error ${err.status}: ${err.message}`);
    else throw err;
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

main();
