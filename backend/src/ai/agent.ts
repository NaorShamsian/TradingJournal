/**
 * TradeMind: an AI analyst over the user's own MT5 trading journal.
 *
 * Claude answers questions by calling the read-only tools in ./tools.ts and
 * never guesses numbers. The SDK's tool runner drives the loop
 * (request -> tool calls -> results -> ... -> final answer) and streams every
 * turn, so callers can show text and tool calls as they happen.
 */
import Anthropic from '@anthropic-ai/sdk';
import { buildTools, resetToolData } from './tools';

export const MODEL = 'claude-opus-5-5';

// Kept byte-for-byte stable so it is served from the prompt cache.
// Volatile context (today's date) goes into the user turn instead.
const SYSTEM_PROMPT = `You are TradeMind, a trading performance analyst built into the user's personal MT5 trading journal.

How you work:
- Every number you state must come from a tool result in this conversation. Never estimate or invent statistics, dates, symbols or strategy names.
- Use get_journal_overview when you need valid filter values or the date range that has data.
- Prefer get_breakdown and get_performance_summary for aggregate questions; use list_trades to read the user's own notes on specific trades before explaining *why* something happened.
- Resolve relative dates ("this week", "last month") using today's date from the user message. Weeks start on Monday. All dates are UTC.
- A "trade" is one trade idea: MT5 positions that were scaled in or partially closed together are grouped, matching the dashboard.
- If the data cannot answer the question (no trades in range, fields not journaled), say so plainly instead of guessing.

How you answer:
- Reply in the user's language (Hebrew or English).
- Lead with the direct answer, then the 2-4 numbers that support it, then at most 3 concrete, actionable observations.
- State the period and filters your numbers cover. Money is in the account currency; round to 2 decimals.
- You analyse past performance only. Do not give financial advice or predictions about future market moves.`;

export interface AgentUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  requests: number;
}

export interface AgentResult {
  answer: string;
  stopReason: string | null;
  toolCalls: { name: string; input: unknown; outputChars: number }[];
  usage: AgentUsage;
  model: string;
  /** Full conversation including this turn, exactly as the API returned it (thinking blocks intact). */
  messages: Anthropic.Beta.BetaMessageParam[];
}

export type AgentEvent =
  | { type: 'text'; delta: string }
  | { type: 'tool_start'; name: string; input: unknown }
  | { type: 'tool_end'; name: string; outputChars: number };

class TruncatedToolInput extends Error {}

export const runTradingAgent = async (
  question: string,
  opts: {
    client?: Anthropic;
    /** Earlier turns of this conversation, as returned in AgentResult.messages. */
    history?: Anthropic.Beta.BetaMessageParam[];
    today?: Date;
    onEvent?: (e: AgentEvent) => void;
  } = {}
): Promise<AgentResult> => {
  const client = opts.client ?? new Anthropic();
  const emit = opts.onEvent ?? (() => {});
  const toolCalls: AgentResult['toolCalls'] = [];
  resetToolData();

  const tools = buildTools(
    (name, input, output) => {
      toolCalls.push({ name, input, outputChars: output.length });
      emit({ type: 'tool_end', name, outputChars: output.length });
    },
    (name, input) => emit({ type: 'tool_start', name, input })
  );

  const today = (opts.today ?? new Date()).toISOString().slice(0, 10);
  let runner = client.beta.messages.toolRunner({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: 'medium' },
    // On a safety decline, re-run the request on a fallback model chosen by the API.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    tools,
    messages: [
      ...(opts.history ?? []),
      { role: 'user', content: [{ type: 'text', text: `Today is ${today} (UTC).` }, { type: 'text', text: question }] },
    ],
    max_iterations: 12,
    stream: true,
  });

  const usage: AgentUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, requests: 0 };
  let last: Anthropic.Beta.BetaMessage | undefined;

  // Retry a dropped connection a couple of times. A consumed runner cannot be
  // iterated again, so the retry rebuilds it from runner.params, which already
  // holds every completed turn (finished tool calls are not re-run).
  for (let attempt = 0; ; attempt++) {
    try {
      for await (const messageStream of runner) {
        for await (const event of messageStream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') emit({ type: 'text', delta: event.delta.text });
        }
        const message = await messageStream.finalMessage();
        attempt = 0;
        last = message;
        usage.requests++;
        usage.inputTokens += message.usage.input_tokens;
        usage.outputTokens += message.usage.output_tokens;
        usage.cacheReadTokens += message.usage.cache_read_input_tokens ?? 0;
        usage.cacheWriteTokens += message.usage.cache_creation_input_tokens ?? 0;
        if (message.stop_reason === 'max_tokens' && message.content.some((b) => b.type === 'tool_use')) {
          throw new TruncatedToolInput('A tool call was cut off by max_tokens');
        }
        if (message.stop_reason === 'refusal') break;
      }
      break;
    } catch (err) {
      if (err instanceof Anthropic.APIError || err instanceof TruncatedToolInput || attempt >= 2) throw err;
      runner = client.beta.messages.toolRunner({ ...runner.params });
    }
  }
  if (!last) throw new Error('The agent returned no message');

  const answer =
    last.stop_reason === 'refusal'
      ? 'The model declined to answer this request.'
      : last.content
          .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
          .map((b) => b.text)
          .join('\n')
          .trim();

  // runner.params.messages already ends with the final assistant turn (thinking
  // blocks intact). Only append it if the run stopped before the runner stored it,
  // so a follow-up question replays the conversation exactly once and unchanged.
  const messages = [...runner.params.messages];
  if (messages[messages.length - 1]?.role !== 'assistant') messages.push({ role: 'assistant', content: last.content });

  return { answer, stopReason: last.stop_reason, toolCalls, usage, model: last.model, messages };
};

/** Non-streaming convenience wrapper (CLI, evals). */
export const askTradingAgent = (question: string, opts: { client?: Anthropic; history?: Anthropic.Beta.BetaMessageParam[]; today?: Date } = {}) =>
  runTradingAgent(question, opts);
