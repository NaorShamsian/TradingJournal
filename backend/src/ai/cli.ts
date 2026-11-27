/**
 * Ask the trading agent from the terminal:
 *   npm run ask -- "Why did I lose money on Tuesdays?"
 * Needs MONGO_URI and ANTHROPIC_API_KEY in backend/.env.
 */
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Anthropic from '@anthropic-ai/sdk';
import { askTradingAgent } from './agent';

dotenv.config();

const main = async () => {
  const question = process.argv.slice(2).join(' ').trim();
  if (!question) {
    console.error('Usage: npm run ask -- "your question"');
    process.exit(1);
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY is missing. Add it to backend/.env (create a key at https://console.anthropic.com).');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGO_URI as string);
  try {
    const started = Date.now();
    const result = await askTradingAgent(question);
    console.log(`\n${result.answer}\n`);
    console.log('--- tools used ---');
    result.toolCalls.forEach((c, i) => console.log(`${i + 1}. ${c.name} ${JSON.stringify(c.input)} -> ${c.outputChars} chars`));
    const u = result.usage;
    console.log(
      `--- ${result.model} | ${u.requests} requests | in ${u.inputTokens} (cache read ${u.cacheReadTokens}, write ${u.cacheWriteTokens}) | out ${u.outputTokens} | ${((Date.now() - started) / 1000).toFixed(1)}s ---`
    );
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) console.error('The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.');
    else if (err instanceof Anthropic.RateLimitError) console.error('Rate limited by the Anthropic API. Try again shortly.');
    else if (err instanceof Anthropic.APIError) console.error(`Anthropic API error ${err.status}: ${err.message}`);
    else throw err;
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

main();
