/**
 * POST /api/ai/chat  { question, conversationId? }
 * Streams the TradeMind agent's answer as Server-Sent Events:
 *   event: text        { delta }
 *   event: tool_start  { name, input }
 *   event: tool_end    { name, outputChars }
 *   event: done        { conversationId, answer, toolCalls, usage, model, stopReason }
 *   event: error       { message }
 *
 * Conversations are kept in memory (this is a single-user local app), so a
 * follow-up question replays the earlier turns exactly as the API returned them.
 */
import { Router, Request, Response } from 'express';
import { randomUUID } from 'crypto';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { runTradingAgent, AgentEvent } from '../ai/agent';

const router = Router();

const MAX_CONVERSATIONS = 50;
const conversations = new Map<string, Anthropic.Beta.BetaMessageParam[]>();

const ChatBody = z.object({
  question: z.string().trim().min(1).max(2000),
  conversationId: z.string().uuid().optional(),
});

router.post('/chat', async (req: Request, res: Response) => {
  const parsed = ChatBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'question is required (max 2000 characters)' });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ message: 'ANTHROPIC_API_KEY is not configured on the server' });

  const { question } = parsed.data;
  const conversationId = parsed.data.conversationId && conversations.has(parsed.data.conversationId) ? parsed.data.conversationId : randomUUID();

  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  // Listen on the response: the request emits 'close' as soon as its body has been read.
  let closed = false;
  res.on('close', () => {
    closed = true;
  });
  const send = (event: string, data: unknown) => {
    if (!closed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const result = await runTradingAgent(question, {
      history: conversations.get(conversationId),
      onEvent: (e: AgentEvent) => send(e.type, e),
    });

    conversations.delete(conversationId); // re-insert to keep LRU order
    conversations.set(conversationId, result.messages);
    while (conversations.size > MAX_CONVERSATIONS) conversations.delete(conversations.keys().next().value as string);

    const { messages: _omit, ...publicResult } = result;
    send('done', { conversationId, ...publicResult });
  } catch (err) {
    const message =
      err instanceof Anthropic.AuthenticationError
        ? 'The Anthropic API key was rejected.'
        : err instanceof Anthropic.RateLimitError
          ? 'Rate limited by the Anthropic API. Try again in a moment.'
          : err instanceof Anthropic.APIError
            ? `Anthropic API error ${err.status}: ${err.message}`
            : err instanceof Error
              ? err.message
              : 'Unknown error';
    send('error', { message });
  } finally {
    res.end();
  }
});

export default router;
