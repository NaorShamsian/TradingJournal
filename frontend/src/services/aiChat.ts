/**
 * Client for POST /api/ai/chat, which streams Server-Sent Events.
 * EventSource only supports GET, so the stream is read from fetch() directly.
 */
const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  requests: number;
}

export interface AiDone {
  conversationId: string;
  answer: string;
  stopReason: string | null;
  toolCalls: { name: string; input: unknown; outputChars: number }[];
  usage: AiUsage;
  model: string;
}

export interface AiChatHandlers {
  onText: (delta: string) => void;
  onToolStart: (name: string, input: unknown) => void;
  onToolEnd: (name: string, outputChars: number) => void;
  onDone: (result: AiDone) => void;
  onError: (message: string) => void;
}

export const streamAiChat = async (
  body: { question: string; conversationId?: string },
  handlers: AiChatHandlers,
  signal?: AbortSignal
) => {
  const res = await fetch(`${API_BASE_URL}/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || `HTTP error ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatch = (raw: string) => {
    let event = 'message';
    let data = '';
    for (const line of raw.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    if (!data) return;
    const payload = JSON.parse(data);
    if (event === 'text') handlers.onText(payload.delta);
    else if (event === 'tool_start') handlers.onToolStart(payload.name, payload.input);
    else if (event === 'tool_end') handlers.onToolEnd(payload.name, payload.outputChars);
    else if (event === 'done') handlers.onDone(payload);
    else if (event === 'error') handlers.onError(payload.message);
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf('\n\n')) >= 0) {
      dispatch(buffer.slice(0, sep));
      buffer = buffer.slice(sep + 2);
    }
  }
  if (buffer.trim()) dispatch(buffer);
};
