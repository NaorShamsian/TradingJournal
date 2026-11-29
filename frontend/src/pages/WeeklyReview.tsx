import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardCheck, ChevronLeft, ChevronRight, Loader2, ShieldCheck, ShieldAlert, ThumbsUp, ThumbsDown, AlertTriangle, Target, RefreshCw } from 'lucide-react';
import { useThemeLang } from '../context/ThemeLangContext';
import { fetchWeeklyReview, LocalizedText, ReviewMetric, ReviewPoint, WeeklyReviewResponse } from '../services/weeklyReview';

const DAY = 86400000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const mondayOf = (ms: number) => {
  const d = new Date(isoDay(ms) + 'T00:00:00Z');
  return isoDay(+d - ((d.getUTCDay() + 6) % 7) * DAY);
};

const GRADE_STYLE: Record<string, string> = {
  strong: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30',
  solid: 'bg-sky-500/10 text-sky-500 border-sky-500/30',
  mixed: 'bg-amber-500/10 text-amber-500 border-amber-500/30',
  weak: 'bg-rose-500/10 text-rose-500 border-rose-500/30',
  no_trades: 'bg-slate-500/10 text-slate-400 border-slate-500/30',
};
const GRADE_LABEL: Record<string, { en: string; he: string }> = {
  strong: { en: 'Strong week', he: 'שבוע חזק' },
  solid: { en: 'Solid week', he: 'שבוע טוב' },
  mixed: { en: 'Mixed week', he: 'שבוע מעורב' },
  weak: { en: 'Weak week', he: 'שבוע חלש' },
  no_trades: { en: 'No trades', he: 'אין עסקאות' },
};

const formatMetric = (m: ReviewMetric) => {
  if (m.unit === 'percent') return `${m.value}%`;
  if (m.unit === 'currency') return `${m.value < 0 ? '-' : ''}$${Math.abs(m.value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return String(m.value);
};

const PointList: React.FC<{ title: string; icon: React.ReactNode; points: ReviewPoint[]; tone: string; tx: (t: LocalizedText) => string }> = ({
  title,
  icon,
  points,
  tone,
  tx,
}) => (
  <div className="rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border p-4 md:p-5">
    <h3 className={`flex items-center gap-2 text-sm font-black mb-3 ${tone}`}>
      {icon}
      {title}
    </h3>
    {points.length === 0 ? (
      <p className="text-sm text-slate-400">—</p>
    ) : (
      <ul className="space-y-2.5">
        {points.map((p, i) => (
          <li key={i} dir="auto" className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
            {tx(p.point)}
            {p.tradeIds.length > 0 && (
              <span className="ms-2 inline-flex flex-wrap gap-1 align-middle">
                {p.tradeIds.map((id) => (
                  <Link key={id} to={`/trades/${id}`} className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-900/70 text-primary hover:underline">
                    #{id.slice(-5)}
                  </Link>
                ))}
              </span>
            )}
          </li>
        ))}
      </ul>
    )}
  </div>
);

export const WeeklyReviewPage: React.FC = () => {
  const { lang } = useThemeLang();
  const he = lang === 'he';
  const [week, setWeek] = useState(() => mondayOf(Date.now()));
  const [data, setData] = useState<WeeklyReviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tx = (t: LocalizedText) => (he ? t.he : t.en) || t.en || t.he;

  const weekEnd = isoDay(Date.parse(week) + 6 * DAY);
  const shift = (days: number) => {
    setWeek(isoDay(Date.parse(week) + days * DAY));
    setData(null);
    setError(null);
  };

  const load = async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchWeeklyReview(week, refresh));
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  };

  const r = data?.review;

  return (
    <div className="max-w-4xl mx-auto space-y-5" dir={he ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-violet-500/10 text-violet-500 rounded-xl border border-violet-500/20">
            <ClipboardCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 dark:text-white">{he ? 'סיכום שבועי' : 'Weekly Review'}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {he ? 'סיכום של השבוע מ-AI. כל מספר נבדק מול הנתונים ביומן.' : 'An AI review of your week. Every number is checked against your journal data.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2" dir="ltr">
          <button onClick={() => shift(-7)} className="p-2 rounded-xl bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-border hover:bg-slate-200 dark:hover:bg-slate-800">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-xs font-mono font-bold text-slate-600 dark:text-slate-300 px-2">
            {week} → {weekEnd}
          </span>
          <button
            onClick={() => shift(7)}
            disabled={Date.parse(week) + 7 * DAY > Date.now()}
            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-border hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!data && (
        <div className="rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border p-8 flex flex-col items-center gap-4 text-center">
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md">
            {he ? 'יצירת סיכום לוקחת כחצי דקה ועולה כמה סנטים. סיכום שכבר נוצר נשמר בשרת.' : 'A review takes about half a minute and costs a few cents. Reviews you already made are kept on the server.'}
          </p>
          <button
            onClick={() => load()}
            disabled={loading}
            className="px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white font-bold flex items-center gap-2"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardCheck className="h-4 w-4" />}
            {loading ? (he ? 'כותב את הסיכום...' : 'Writing the review...') : he ? 'צור סיכום לשבוע הזה' : 'Review this week'}
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 text-sm text-rose-500 font-semibold">
          <AlertTriangle className="h-4 w-4 mt-0.5" />
          <span dir="auto">{error}</span>
        </div>
      )}

      {data && !r && <p className="text-sm text-rose-500 font-semibold">{data.error}</p>}

      {r && data && (
        <>
          <div className="rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border p-5 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`px-2.5 py-1 rounded-lg text-xs font-black border ${GRADE_STYLE[r.grade]}`}>{GRADE_LABEL[r.grade][he ? 'he' : 'en']}</span>
              {data.check && (
                <span
                  title={data.check.issues.join('\n')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border ${
                    data.check.passed ? 'text-emerald-500 border-emerald-500/30 bg-emerald-500/10' : 'text-amber-500 border-amber-500/30 bg-amber-500/10'
                  }`}
                >
                  {data.check.passed ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldAlert className="h-3.5 w-3.5" />}
                  {data.check.passed ? (he ? 'כל המספרים אומתו' : 'All numbers verified') : he ? `${data.check.issues.length} בעיות באימות` : `${data.check.issues.length} verification issues`}
                </span>
              )}
            </div>
            <h2 dir="auto" className="text-lg font-black text-slate-900 dark:text-white">
              {tx(r.headline)}
            </h2>
            <p dir="auto" className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {tx(r.summary)}
            </p>
          </div>

          {r.keyMetrics.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {r.keyMetrics.map((m) => (
                <div key={m.factKey} title={m.factKey} className="rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border p-4">
                  <div dir="auto" className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    {tx(m.label)}
                  </div>
                  <div dir="ltr" className={`text-xl font-black ${m.unit === 'currency' && m.value < 0 ? 'text-rose-500' : 'text-slate-900 dark:text-white'}`}>
                    {formatMetric(m)}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid md:grid-cols-2 gap-3">
            <PointList title={he ? 'מה עבד' : 'What worked'} icon={<ThumbsUp className="h-4 w-4" />} points={r.whatWorked} tone="text-emerald-500" tx={tx} />
            <PointList title={he ? 'מה הזיק' : 'What hurt'} icon={<ThumbsDown className="h-4 w-4" />} points={r.whatHurt} tone="text-rose-500" tx={tx} />
          </div>

          {r.ruleBreaks.length > 0 && (
            <PointList
              title={he ? 'הפרות כללים' : 'Rule breaks'}
              icon={<AlertTriangle className="h-4 w-4" />}
              points={r.ruleBreaks.map((b) => ({ point: b.issue, factKeys: [], tradeIds: [b.tradeId] }))}
              tone="text-amber-500"
              tx={tx}
            />
          )}

          <div className="rounded-2xl bg-violet-500/5 border border-violet-500/20 p-4 md:p-5">
            <h3 className="flex items-center gap-2 text-sm font-black mb-3 text-violet-500">
              <Target className="h-4 w-4" />
              {he ? 'פוקוס לשבוע הבא' : 'Focus for next week'}
            </h3>
            <ol className="list-decimal ps-5 space-y-2">
              {r.focusNextWeek.map((f, i) => (
                <li key={i} dir="auto" className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                  {tx(f)}
                </li>
              ))}
            </ol>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-400" dir="ltr">
            <span>
              {data.model} · in {data.usage.inputTokens} · out {data.usage.outputTokens}
              {data.cached ? ' · cached' : ''}
            </span>
            <button onClick={() => load(true)} disabled={loading} className="inline-flex items-center gap-1 hover:text-slate-600 dark:hover:text-slate-200">
              {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
              {he ? 'צור מחדש' : 'Regenerate'}
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default WeeklyReviewPage;
