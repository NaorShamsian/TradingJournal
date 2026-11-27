import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Sparkles, Send, RotateCcw, Loader2, CheckCircle2, Wrench, AlertTriangle } from 'lucide-react';
import { useThemeLang } from '../context/ThemeLangContext';
import { streamAiChat, AiDone } from '../services/aiChat';

interface ToolStep {
  name: string;
  input: unknown;
  done: boolean;
}

interface ChatTurn {
  id: number;
  question: string;
  answer: string;
  tools: ToolStep[];
  status: 'streaming' | 'done' | 'error';
  error?: string;
  meta?: Pick<AiDone, 'usage' | 'model'> & { seconds: number };
}

const TOOL_LABELS: Record<string, { en: string; he: string }> = {
  get_journal_overview: { en: 'Reading journal overview', he: 'קורא סקירה של היומן' },
  get_performance_summary: { en: 'Calculating performance', he: 'מחשב ביצועים' },
  get_breakdown: { en: 'Breaking down results', he: 'מפלח תוצאות' },
  list_trades: { en: 'Reading individual trades', he: 'קורא עסקאות' },
  compare_periods: { en: 'Comparing periods', he: 'משווה תקופות' },
};

const SUGGESTIONS = {
  en: [
    'On which weekdays do I make and lose money?',
    'Compare this month with last month',
    'Show my 5 biggest losses and what they have in common',
    'Which symbol is my most profitable?',
  ],
  he: [
    'באילו ימים בשבוע אני מרוויח ובאילו מפסיד?',
    'תשווה את החודש הזה לחודש שעבר',
    'הראה לי את 5 ההפסדים הגדולים ומה המשותף להם',
    'באיזה סימבול אני הכי רווחי?',
  ],
};

const describeInput = (input: unknown) => {
  if (!input || typeof input !== 'object') return '';
  return Object.entries(input as Record<string, unknown>)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => (typeof v === 'object' ? `${k}: ${Object.values(v as object).join('→')}` : `${k}: ${v}`))
    .join(' · ');
};

export const AiAnalyst: React.FC = () => {
  const { lang } = useThemeLang();
  const he = lang === 'he';
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const update = (id: number, fn: (t: ChatTurn) => ChatTurn) => setTurns((prev) => prev.map((t) => (t.id === id ? fn(t) : t)));

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    const id = Date.now();
    const started = performance.now();
    setTurns((prev) => [...prev, { id, question: q, answer: '', tools: [], status: 'streaming' }]);
    setInput('');
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamAiChat(
        { question: q, conversationId },
        {
          onText: (delta) => update(id, (t) => ({ ...t, answer: t.answer + delta })),
          onToolStart: (name, toolInput) => update(id, (t) => ({ ...t, tools: [...t.tools, { name, input: toolInput, done: false }] })),
          onToolEnd: (name) =>
            update(id, (t) => {
              const idx = t.tools.findIndex((s) => s.name === name && !s.done);
              return idx < 0 ? t : { ...t, tools: t.tools.map((s, i) => (i === idx ? { ...s, done: true } : s)) };
            }),
          onDone: (d) => {
            setConversationId(d.conversationId);
            // The final answer replaces streamed text, which may include short notes written between tool calls.
            update(id, (t) => ({ ...t, answer: d.answer, status: 'done', meta: { usage: d.usage, model: d.model, seconds: (performance.now() - started) / 1000 } }));
          },
          onError: (message) => update(id, (t) => ({ ...t, status: 'error', error: message })),
        },
        controller.signal
      );
    } catch (err: any) {
      if (err?.name !== 'AbortError') update(id, (t) => ({ ...t, status: 'error', error: err?.message || String(err) }));
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    abortRef.current?.abort();
    setTurns([]);
    setConversationId(undefined);
    setBusy(false);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-10rem)] md:h-[calc(100vh-8rem)] max-w-4xl mx-auto" dir={he ? 'rtl' : 'ltr'}>
      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-violet-500/10 text-violet-500 rounded-xl border border-violet-500/20">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 dark:text-white">{he ? 'אנליסט AI' : 'AI Analyst'}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {he ? 'שאל שאלות על המסחר שלך. כל מספר מחושב מהעסקאות האמיתיות ביומן.' : 'Ask about your trading. Every number is computed from the real trades in your journal.'}
            </p>
          </div>
        </div>
        {turns.length > 0 && (
          <button
            onClick={reset}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-border hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {he ? 'שיחה חדשה' : 'New chat'}
          </button>
        )}
      </div>

      {/* Conversation */}
      <div className="flex-1 overflow-y-auto space-y-5 pb-4 pe-1">
        {turns.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center gap-5 py-10">
            <Sparkles className="h-10 w-10 text-violet-500/70" />
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md">
              {he ? 'נסה אחת מהשאלות האלה, או כתוב שאלה משלך:' : 'Try one of these, or write your own question:'}
            </p>
            <div className="grid sm:grid-cols-2 gap-2.5 w-full max-w-2xl">
              {SUGGESTIONS[he ? 'he' : 'en'].map((s) => (
                <button
                  key={s}
                  onClick={() => ask(s)}
                  className="text-start px-4 py-3 text-sm font-semibold rounded-xl bg-white dark:bg-card border border-slate-200 dark:border-border hover:border-violet-500/50 hover:bg-violet-500/5 text-slate-700 dark:text-slate-200 transition"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((t) => (
          <div key={t.id} className="space-y-3">
            {/* Question */}
            <div className="flex justify-end">
              <div dir="auto" className="max-w-[85%] px-4 py-2.5 rounded-2xl bg-primary text-white text-sm font-semibold whitespace-pre-wrap">
                {t.question}
              </div>
            </div>

            {/* Answer */}
            <div className="rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border p-4 md:p-5 space-y-3">
              {t.tools.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {t.tools.map((s, i) => (
                    <span
                      key={i}
                      title={describeInput(s.input)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-border text-slate-600 dark:text-slate-300"
                    >
                      {s.done ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> : <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-500" />}
                      {TOOL_LABELS[s.name]?.[he ? 'he' : 'en'] ?? s.name}
                      {describeInput(s.input) && <span className="font-mono font-medium text-slate-400 hidden sm:inline">({describeInput(s.input)})</span>}
                    </span>
                  ))}
                </div>
              )}

              {t.answer ? (
                <div dir="auto" className="ai-markdown text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{t.answer}</ReactMarkdown>
                </div>
              ) : (
                t.status === 'streaming' && (
                  <div className="flex items-center gap-2 text-sm text-slate-400">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t.tools.length ? (he ? 'מנתח את הנתונים...' : 'Analysing your data...') : he ? 'חושב...' : 'Thinking...'}
                  </div>
                )
              )}

              {t.status === 'error' && (
                <div className="flex items-start gap-2 text-sm text-rose-500 font-semibold">
                  <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                  <span dir="auto">{t.error}</span>
                </div>
              )}

              {t.meta && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 border-t border-slate-100 dark:border-border/40 text-[10px] font-mono text-slate-400" dir="ltr">
                  <span className="flex items-center gap-1">
                    <Wrench className="h-3 w-3" />
                    {t.tools.length} tools
                  </span>
                  <span>{t.meta.model}</span>
                  <span>
                    in {t.meta.usage.inputTokens + t.meta.usage.cacheReadTokens} (cached {t.meta.usage.cacheReadTokens}) · out {t.meta.usage.outputTokens}
                  </span>
                  <span>{t.meta.seconds.toFixed(1)}s</span>
                </div>
              )}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        className="flex items-end gap-2 pt-3 border-t border-slate-200 dark:border-border"
      >
        <textarea
          dir="auto"
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              ask(input);
            }
          }}
          placeholder={he ? 'שאל על המסחר שלך...' : 'Ask about your trading...'}
          className="flex-1 resize-none max-h-40 px-4 py-3 bg-white dark:bg-card border border-slate-200 dark:border-border rounded-xl text-sm text-slate-800 dark:text-white focus:outline-none focus:border-violet-500/60"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="h-[46px] px-4 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white font-bold flex items-center gap-2 transition"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className={`h-4 w-4 ${he ? 'rotate-180' : ''}`} />}
        </button>
      </form>
    </div>
  );
};

export default AiAnalyst;
