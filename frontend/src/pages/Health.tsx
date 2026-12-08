import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, Footprints, RefreshCw, Settings as Cog, TriangleAlert, Upload } from 'lucide-react';
import { useHealth } from '../lib/healthData';
import {
  summary, lastDays, weekdayAverages, movingAverage, yearMonths, compareMonths, compareYears, monthGrid, yearHeatmap, goalOn, metGoal,
  records, yearReview, yearsWithData, daysSinceData, addMonths, ymOf, STALE_AFTER_DAYS, type Comparison, type StepDays, type Goal,
} from '../lib/health';
import { num, signed, signedPct, dayMonth, dayLong, dayFull, monthName, monthYear, monthTick, weekdayNarrow } from '../lib/healthFormat';
import { BarChart, LineChart, WeekdayBars, Heatmap } from '../components/health/HealthCharts';
import { Skeleton } from '../components/ui/Skeleton';
import { t } from '../lib/i18n';

type View = 'summary' | 'charts' | 'compare' | 'calendar' | 'year';
const VIEWS: { key: View; label: string }[] = [
  { key: 'summary', label: t('Summary') }, { key: 'charts', label: t('Charts') }, { key: 'compare', label: t('Compare') },
  { key: 'calendar', label: t('Calendar') }, { key: 'year', label: t('Year') },
];

export default function Health() {
  const navigate = useNavigate();
  const h = useHealth();
  const [view, setView] = useState<View>('summary');
  const since = useMemo(() => daysSinceData(h.days, h.today), [h.days, h.today]);
  const stale = h.loaded && h.hasActiveKey && since !== null && since >= STALE_AFTER_DAYS;
  const empty = h.loaded && !h.error && Object.keys(h.days).length === 0;

  return (
    <div className="page pt-4">
      <div className="page-header">
        <button onClick={() => navigate(-1)} className="btn-icon" aria-label={t('Back')}><ArrowLeft size={20} /></button>
        <h1 className="page-title flex-1">{t('Steps')}</h1>
        <Link to="/health/sync" className="btn-icon" aria-label={t('Sync and import')}><Cog size={18} /></Link>
      </div>

      {!h.loaded ? <HealthSkeleton /> : h.error ? (
        <div className="card p-5 text-center">
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-1">{t('Couldn\'t load your data.')}</p>
          <p className="text-xs text-gray-400 mb-4">{t('Could not load your steps')}</p>
          <button onClick={h.reload} className="btn-secondary"><RefreshCw size={16} /> {t('Try again')}</button>
        </div>
      ) : (
        <>
          {stale && (
            <Link to="/health/sync" className="card p-4 mb-4 flex items-start gap-3 border-saffron-400/60">
              <TriangleAlert size={18} className="text-saffron-600 flex-shrink-0 mt-0.5" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-gray-900 dark:text-white">{t('No steps for {n} days', { n: since ?? 0 })}</span>
                <span className="block text-xs text-gray-500 dark:text-gray-400">{t('Open the Shortcut on your iPhone once to catch up. Missed days are filled in.')}</span>
              </span>
            </Link>
          )}
          {empty ? <EmptyHealth /> : (
            <>
              <div className="flex gap-2 mb-5 overflow-x-auto scrollbar-none -mx-4 px-4" role="tablist">
                {VIEWS.map(v => (
                  <button key={v.key} role="tab" aria-selected={view === v.key} onClick={() => setView(v.key)}
                    className={`flex-shrink-0 px-4 py-2 rounded-xl text-sm font-medium transition-all ${
                      view === v.key ? 'bg-brand-600 text-white' : 'bg-gray-100 dark:bg-[#2C2C2E] text-gray-500 dark:text-gray-400'}`}>
                    {v.label}
                  </button>
                ))}
              </div>
              {view === 'summary'  && <SummaryView days={h.days} goals={h.goals} today={h.today} />}
              {view === 'charts'   && <ChartsView  days={h.days} goals={h.goals} today={h.today} />}
              {view === 'compare'  && <CompareView days={h.days} goals={h.goals} today={h.today} />}
              {view === 'calendar' && <CalendarView days={h.days} goals={h.goals} today={h.today} />}
              {view === 'year'     && <YearView days={h.days} goals={h.goals} today={h.today} />}
            </>
          )}
        </>
      )}
    </div>
  );
}

interface V { days: StepDays; goals: Goal[]; today: string }

// ── shared bits ─────────────────────────────────────────────────────────────────
function Stepper({ label, onPrev, onNext, canPrev, canNext }: { label: string; onPrev: () => void; onNext: () => void; canPrev: boolean; canNext: boolean }) {
  return (
    <div className="flex items-center justify-between mb-3">
      <button onClick={onPrev} disabled={!canPrev} className="btn-icon disabled:opacity-30" aria-label={t('Previous')}><ChevronLeft size={18} /></button>
      <p className="text-sm font-semibold text-gray-900 dark:text-white text-center">{label}</p>
      <button onClick={onNext} disabled={!canNext} className="btn-icon disabled:opacity-30" aria-label={t('Next')}><ChevronRight size={18} /></button>
    </div>
  );
}
const Stat = ({ label, value, sub, wide = false }: { label: string; value: string; sub?: string; wide?: boolean }) => (
  <div className={`card p-4 min-w-0 ${wide ? 'col-span-2' : ''}`}>
    <p className="section-label mb-1 break-words">{label}</p>
    <p className="text-2xl font-bold text-brand-600 dark:text-brand-400 break-words">{value}</p>
    {sub && <p className="text-xs text-gray-400 mt-0.5 break-words">{sub}</p>}
  </div>
);
const Card = ({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) => (
  <div className="card p-4 mb-4">
    <p className="section-label mb-3">{title}</p>
    {children}
    {note && <p className="text-xs text-gray-400 mt-3">{note}</p>}
  </div>
);
const DayLine = ({ date, days, goals }: { date: string; days: StepDays; goals: Goal[] }) => (
  <p className="text-sm text-gray-700 dark:text-gray-200 mt-3 break-words" aria-live="polite">
    {date in days
      ? t('{date}: {steps} steps. Goal {goal}: {result}.', { date: dayLong(date), steps: num(days[date]), goal: num(goalOn(goals, date)), result: metGoal(days, goals, date) ? t('met') : t('not met') })
      : t('{date}: no data', { date: dayLong(date) })}
  </p>
);

function HealthSkeleton() {
  return (
    <div role="status" aria-label={t('Loading')}>
      <div className="flex gap-2 mb-5">{[0, 1, 2].map(i => <Skeleton key={i} className="h-9 w-24 rounded-xl" />)}</div>
      <div className="grid grid-cols-2 gap-3 mb-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
      <Skeleton className="h-40 rounded-2xl" />
    </div>
  );
}

function EmptyHealth() {
  return (
    <div className="card p-6 text-center">
      <Footprints size={36} strokeWidth={1.5} className="mx-auto mb-2 text-brand-500" aria-hidden="true" />
      <p className="text-base font-semibold text-gray-900 dark:text-white mb-1">{t('No steps yet')}</p>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">{t('Bring in your past steps from the Health app, then keep them up to date with a Shortcut on your iPhone.')}</p>
      <div className="flex flex-col gap-2">
        <Link to="/health/import" className="btn-primary"><Upload size={16} /> {t('Import my history')}</Link>
        <Link to="/health/sync" className="btn-secondary">{t('Set up daily sync')}</Link>
      </div>
    </div>
  );
}

// ── 1. summary ──────────────────────────────────────────────────────────────────
function SummaryView({ days, goals, today }: V) {
  const s = useMemo(() => summary(days, goals, today), [days, goals, today]);
  const pct = s.today === null ? 0 : Math.min(100, Math.round((s.today / s.goalToday) * 100));
  return (
    <>
      <div className="card p-4 mb-3">
        <p className="section-label mb-1">{t('Today')}</p>
        <p className="text-3xl font-bold text-brand-600 dark:text-brand-400">{s.today === null ? '-' : num(s.today)}</p>
        <div className="progress-track mt-2" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t('Today against your goal')}>
          <div className="progress-fill" style={{ width: `${pct}%` }} />
        </div>
        <p className="text-xs text-gray-400 mt-1.5">{s.today === null ? t('No data yet today') : t('Goal {goal}', { goal: num(s.goalToday) })}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 mb-4">
        <Stat label={t('7-day average')} value={num(s.avg7)} sub={t('steps a day')} />
        <Stat label={t('This month')} value={num(s.month.avg)} sub={t('average a day')} />
        <Stat label={t('Goal days this month')} value={t('{n} of {total}', { n: s.month.goalDays, total: s.month.counted })} sub={`${s.month.pct}%`} />
        <Stat label={t('Current streak')} value={t('{n} days', { n: s.streak })} sub={t('in a row')} />
        <Stat label={t('Longest streak')} value={t('{n} days', { n: s.longest })} sub={t('all time')} />
        <Stat label={t('Best day')} value={s.best ? num(s.best.steps) : '-'} sub={s.best ? dayFull(s.best.date) : undefined} />
        <Stat wide label={t('Steps this year')} value={num(s.year.total)} sub={t('{n} days with data', { n: s.year.daysWithData })} />
      </div>
      <Link to="/health/goal" className="card p-4 mb-3 flex items-center gap-3">
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold text-gray-900 dark:text-white">{t('Your goal: {goal} steps a day', { goal: num(s.goalToday) })}</span>
          <span className="block text-xs text-gray-400">{t('Change it from a date. Earlier months keep their goal.')}</span>
        </span>
        <span className="text-gray-300">›</span>
      </Link>
      <p className="text-xs text-gray-400">{t('Days with no data count as not met and are left out of averages. Today only counts once it has met the goal.')}</p>
    </>
  );
}

// ── 2. charts ───────────────────────────────────────────────────────────────────
function ChartsView({ days, goals, today }: V) {
  const [pick, setPick] = useState<string | null>(null);
  const [year, setYear] = useState(ymOf(today).y);
  const [mode, setMode] = useState<'avg' | 'total'>('avg');
  const [monthPick, setMonthPick] = useState<number | null>(null);
  const goal = goalOn(goals, today);
  const last30 = useMemo(() => lastDays(days, goals, today, 30), [days, goals, today]);
  const months = useMemo(() => yearMonths(days, goals, year, today), [days, goals, year, today]);
  const wd = useMemo(() => weekdayAverages(days, today), [days, today]);
  const ma = useMemo(() => movingAverage(days, today), [days, today]);
  const years = yearsWithData(days);
  const minYear = Math.min(...years, ymOf(today).y);
  return (
    <>
      <Card title={t('Last 30 days')}>
        <BarChart ariaLabel={t('Bar chart of steps for the last 30 days')} goal={goal} selected={pick} onSelect={setPick}
          bars={last30.map((p, i) => ({ key: p.date, value: p.steps, met: p.steps !== null && p.steps >= p.goal, label: i === 0 || i === 15 || i === 29 ? dayMonth(p.date) : undefined }))} />
        <DayLine date={pick ?? today} days={days} goals={goals} />
      </Card>

      <Card title={t('Month by month')}>
        <Stepper label={String(year)} canPrev={year > minYear} canNext={year < ymOf(today).y} onPrev={() => { setYear(year - 1); setMonthPick(null); }} onNext={() => { setYear(year + 1); setMonthPick(null); }} />
        <div className="flex p-1 mb-3 rounded-xl bg-gray-100 dark:bg-[#2C2C2E]">
          {([['avg', t('Daily average')], ['total', t('Total')]] as const).map(([k, label]) => (
            <button key={k} onClick={() => setMode(k)} aria-pressed={mode === k}
              className={`flex-1 py-1.5 rounded-lg text-xs font-medium ${mode === k ? 'bg-white dark:bg-[#1C1C1E] text-gray-900 dark:text-white shadow-sm' : 'text-gray-500 dark:text-gray-400'}`}>{label}</button>
          ))}
        </div>
        <BarChart ariaLabel={t('Bar chart of steps for each month of {year}', { year })} goal={mode === 'avg' ? goal : undefined} selected={monthPick === null ? null : String(monthPick)}
          onSelect={k => setMonthPick(Number(k))}
          bars={months.map((m, i) => ({ key: String(i + 1), value: m.daysWithData ? (mode === 'avg' ? m.avg : m.total) : null, met: mode === 'avg' && m.avg >= goal, label: monthTick(i + 1) }))} />
        <p className="text-sm text-gray-700 dark:text-gray-200 mt-3" aria-live="polite">
          {monthPick === null ? t('Tap a month to see its numbers.') : months[monthPick - 1].daysWithData === 0
            ? t('{month}: no data', { month: monthYear(year, monthPick) })
            : t('{month}: {avg} a day, {total} in total.', { month: monthYear(year, monthPick), avg: num(months[monthPick - 1].avg), total: num(months[monthPick - 1].total) })}
        </p>
      </Card>

      <Card title={t('Which weekday you walk most')} note={t('Average over the last 365 days, on days with data.')}>
        <WeekdayBars values={wd} />
      </Card>

      <Card title={t('7-day average trend')} note={t('Each point is the average of the 7 days up to it.')}>
        <LineChart ariaLabel={t('Line chart of the 7-day average for the last 30 days')} goal={goal} points={ma.map(p => ({ date: p.date, value: p.avg }))} />
      </Card>
    </>
  );
}

// ── 3. compare ──────────────────────────────────────────────────────────────────
function Metric({ label, a, b, aName, bName, value, unit }: { label: string; a: number; b: number; aName: string; bName: string; value: { value: number; pct: number | null }; unit?: string }) {
  const max = Math.max(1, a, b);
  const row = (name: string, v: number, strong: boolean) => (
    <div className="flex items-center gap-2 mb-1.5">
      <span className="w-20 text-xs text-gray-500 dark:text-gray-400 flex-shrink-0 break-words leading-tight">{name}</span>
      <div className="flex-1 h-3 rounded-full bg-gray-100 dark:bg-[#2C2C2E] overflow-hidden"><div className={`h-full rounded-full ${strong ? 'bg-brand-600 dark:bg-brand-500' : 'bg-brand-300 dark:bg-brand-800'}`} style={{ width: `${(v / max) * 100}%` }} /></div>
      <span className="w-16 text-right text-xs font-semibold text-gray-800 dark:text-gray-100 flex-shrink-0">{num(v)}</span>
    </div>
  );
  return (
    <div className="mb-4 last:mb-0">
      <p className="text-sm font-medium text-gray-900 dark:text-white mb-1.5">{label}</p>
      {row(aName, a, true)}{row(bName, b, false)}
      <p className="text-xs text-gray-500 dark:text-gray-400 text-right">
        {t('Difference')}: {signed(value.value)}{unit ? ` ${unit}` : ''}{value.pct === null ? '' : ` (${signedPct(value.pct)})`}
      </p>
    </div>
  );
}
function CompareBlock({ c, aName, bName, note }: { c: Comparison; aName: string; bName: string; note: string }) {
  return (
    <>
      <Metric label={t('Total steps')} a={c.a.total} b={c.b.total} aName={aName} bName={bName} value={c.total} />
      <Metric label={t('Average a day')} a={c.a.avg} b={c.b.avg} aName={aName} bName={bName} value={c.avg} />
      <Metric label={t('Goal days')} a={c.a.goalDays} b={c.b.goalDays} aName={aName} bName={bName} value={c.goalDays} />
      <p className="text-xs text-gray-400 mt-2">{note}</p>
    </>
  );
}
function CompareView({ days, goals, today }: V) {
  const cur = ymOf(today);
  const first = Object.keys(days).sort()[0] ?? today;
  const f = ymOf(first);
  const [mo, setMo] = useState(cur);
  const [yr, setYr] = useState(cur.y);
  const prev = addMonths(mo.y, mo.m, -1);
  const cm = useMemo(() => compareMonths(days, goals, mo.y, mo.m, today), [days, goals, mo, today]);
  const cy = useMemo(() => compareYears(days, goals, yr, today), [days, goals, yr, today]);
  const isCur = mo.y === cur.y && mo.m === cur.m;
  const minIdx = f.y * 12 + f.m + 1;
  return (
    <>
      <Card title={t('Month against month')}>
        <Stepper label={monthYear(mo.y, mo.m)} canPrev={mo.y * 12 + mo.m > minIdx} canNext={!isCur}
          onPrev={() => setMo(addMonths(mo.y, mo.m, -1))} onNext={() => setMo(addMonths(mo.y, mo.m, 1))} />
        <CompareBlock c={cm} aName={monthName(mo.y, mo.m)} bName={monthName(prev.y, prev.m)}
          note={isCur ? t('Days 1 to {n} of each month.', { n: Number(today.slice(8)) }) : t('Whole months.')} />
      </Card>
      <Card title={t('Year against year')}>
        <Stepper label={String(yr)} canPrev={yr > f.y} canNext={yr < cur.y} onPrev={() => setYr(yr - 1)} onNext={() => setYr(yr + 1)} />
        <CompareBlock c={cy} aName={String(yr)} bName={String(yr - 1)}
          note={t('Same dates: {from} to {to}.', { from: dayMonth(cy.a.from), to: dayMonth(cy.a.to > today ? today : cy.a.to) })} />
      </Card>
    </>
  );
}

// ── 4. calendar ─────────────────────────────────────────────────────────────────
function CalendarView({ days, goals, today }: V) {
  const cur = ymOf(today);
  const first = ymOf(Object.keys(days).sort()[0] ?? today);
  const [mode, setMode] = useState<'month' | 'year'>('month');
  const [mo, setMo] = useState(cur);
  const [year, setYear] = useState(cur.y);
  const [pick, setPick] = useState<string | null>(today);
  const grid = useMemo(() => monthGrid(days, goals, mo.y, mo.m, today), [days, goals, mo, today]);
  const heat = useMemo(() => yearHeatmap(days, goals, year, today), [days, goals, year, today]);
  const monthLabels = useMemo(() => Array.from({ length: 12 }, (_, i) => monthTick(i + 1)), []);
  const st = useMemo(() => yearMonths(days, goals, mo.y, today)[mo.m - 1], [days, goals, mo, today]);
  return (
    <>
      <div className="flex p-1 mb-4 rounded-xl bg-gray-100 dark:bg-[#2C2C2E]">
        {([['month', t('Month')], ['year', t('Year heatmap')]] as const).map(([k, label]) => (
          <button key={k} onClick={() => setMode(k)} aria-pressed={mode === k}
            className={`flex-1 py-2 rounded-lg text-sm font-medium ${mode === k ? 'bg-white dark:bg-[#1C1C1E] text-gray-900 dark:text-white shadow-sm' : 'text-gray-500 dark:text-gray-400'}`}>{label}</button>
        ))}
      </div>
      <div className="card p-4 mb-4">
        {mode === 'month' ? (
          <>
            <Stepper label={monthYear(mo.y, mo.m)} canPrev={mo.y * 12 + mo.m > first.y * 12 + first.m} canNext={mo.y * 12 + mo.m < cur.y * 12 + cur.m}
              onPrev={() => setMo(addMonths(mo.y, mo.m, -1))} onNext={() => setMo(addMonths(mo.y, mo.m, 1))} />
            <div className="grid grid-cols-7 gap-1.5 mb-1.5" aria-hidden="true">
              {Array.from({ length: 7 }, (_, i) => <span key={i} className="text-center text-[11px] text-gray-400">{weekdayNarrow(i)}</span>)}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {grid.map((c, i) => c === null ? <span key={i} /> : (
                <button key={c.date} onClick={() => setPick(c.date)} disabled={c.future}
                  aria-label={c.steps === null ? dayLong(c.date) : `${dayLong(c.date)}: ${num(c.steps)}`}
                  className={`aspect-square rounded-lg text-xs font-medium flex items-center justify-center ${
                    c.future ? 'text-gray-300 dark:text-gray-600'
                    : c.met ? 'bg-brand-600 text-white'
                    : c.steps !== null ? 'bg-brand-100 dark:bg-brand-900 text-brand-800 dark:text-brand-100'
                    : 'bg-gray-100 dark:bg-[#2C2C2E] text-gray-400'} ${pick === c.date ? 'ring-2 ring-offset-1 ring-saffron-500 dark:ring-offset-[#1C1C1E]' : ''} ${c.date === today ? 'underline' : ''}`}>
                  {Number(c.date.slice(8))}
                </button>
              ))}
            </div>
            <p className="text-xs text-gray-400 mt-3">{t('{n} of {total} goal days', { n: st.goalDays, total: st.counted })}</p>
          </>
        ) : (
          <>
            <Stepper label={String(year)} canPrev={year > first.y} canNext={year < cur.y} onPrev={() => setYear(year - 1)} onNext={() => setYear(year + 1)} />
            <Heatmap weeks={heat.weeks} monthStartWeek={heat.monthStartWeek} monthLabels={monthLabels} selected={pick} onSelect={setPick}
              goalOf={d => goalOn(goals, d)} ariaLabel={t('Heatmap of steps for {year}', { year })} />
          </>
        )}
        {pick && <DayLine date={pick} days={days} goals={goals} />}
        <div className="flex items-center gap-3 mt-3 text-[11px] text-gray-400 flex-wrap">
          <span className="flex items-center gap-1"><i className="w-3 h-3 rounded bg-brand-600 inline-block" />{t('Goal met')}</span>
          <span className="flex items-center gap-1"><i className="w-3 h-3 rounded bg-brand-100 dark:bg-brand-900 inline-block" />{t('Some steps')}</span>
          <span className="flex items-center gap-1"><i className="w-3 h-3 rounded bg-gray-200 dark:bg-[#2C2C2E] inline-block" />{t('No data')}</span>
        </div>
      </div>
    </>
  );
}

// ── 5. year ─────────────────────────────────────────────────────────────────────
function YearView({ days, goals, today }: V) {
  const cur = ymOf(today).y;
  const years = yearsWithData(days);
  const [year, setYear] = useState(cur);
  const minYear = Math.min(...years, cur);
  const months = useMemo(() => yearMonths(days, goals, year, today), [days, goals, year, today]);
  const review = useMemo(() => yearReview(days, goals, year, today), [days, goals, year, today]);
  const rec = useMemo(() => records(days, goals, today), [days, goals, today]);
  const row = (label: string, value: string, sub?: string) => (
    <div className="flex items-baseline justify-between gap-3 py-2 border-b border-gray-100 dark:border-[#2C2C2E] last:border-0">
      <span className="text-sm text-gray-600 dark:text-gray-300 min-w-0 break-words">{label}</span>
      <span className="text-sm font-semibold text-gray-900 dark:text-white text-right min-w-0 break-words">{value}{sub && <span className="block text-xs font-normal text-gray-400">{sub}</span>}</span>
    </div>
  );
  return (
    <>
      <Stepper label={String(year)} canPrev={year > minYear} canNext={year < cur} onPrev={() => setYear(year - 1)} onNext={() => setYear(year + 1)} />
      <div className="card p-4 mb-4">
        <p className="section-label mb-2">{t('{year} in review', { year })}</p>
        {review.daysTracked === 0 ? <p className="text-sm text-gray-500 dark:text-gray-400">{t('No steps in {year}.', { year })}</p> : (
          <>
            {row(t('Total steps'), num(review.total))}
            {row(t('Average a day'), num(review.avg))}
            {row(t('Goal days'), t('{n} of {total}', { n: review.goalDays, total: review.counted }), `${review.pct}%`)}
            {review.bestMonth && row(t('Highest monthly average'), monthName(year, review.bestMonth.m), t('{n} a day', { n: num(review.bestMonth.avg) }))}
            {review.best && row(t('Best day'), num(review.best.steps), dayFull(review.best.date))}
            {row(t('Longest streak'), t('{n} days', { n: review.longest }))}
          </>
        )}
      </div>

      <div className="card p-4 mb-4">
        <p className="section-label mb-2">{t('Month by month')}</p>
        <div className="grid grid-cols-[1.3fr_1fr_1fr_0.8fr] gap-x-2 text-[11px] text-gray-400 pb-1.5 border-b border-gray-100 dark:border-[#2C2C2E]">
          <span>{t('Month')}</span><span className="text-right">{t('Total')}</span><span className="text-right">{t('Average')}</span><span className="text-right">{t('Goal days')}</span>
        </div>
        {months.map((m, i) => (
          <div key={i} className="grid grid-cols-[1.3fr_1fr_1fr_0.8fr] gap-x-2 text-xs py-2 border-b border-gray-50 dark:border-[#232325] last:border-0">
            <span className="text-gray-700 dark:text-gray-200 break-words">{monthName(year, i + 1)}</span>
            <span className="text-right text-gray-900 dark:text-white">{m.daysWithData ? num(m.total) : '-'}</span>
            <span className="text-right text-gray-900 dark:text-white">{m.daysWithData ? num(m.avg) : '-'}</span>
            <span className="text-right text-gray-900 dark:text-white">{m.counted && m.daysWithData ? `${m.goalDays}/${m.counted}` : '-'}</span>
          </div>
        ))}
      </div>

      <div className="card p-4">
        <p className="section-label mb-2">{t('Personal records')}</p>
        {rec.bestDay && row(t('Most steps in a day'), num(rec.bestDay.steps), dayFull(rec.bestDay.date))}
        {rec.bestWeek && row(t('Best 7 days in a row'), num(rec.bestWeek.total), t('From {date}', { date: dayFull(rec.bestWeek.start) }))}
        {rec.bestMonth && row(t('Highest monthly average'), t('{n} a day', { n: num(rec.bestMonth.avg) }), monthYear(rec.bestMonth.y, rec.bestMonth.m))}
        {rec.mostGoalDays && row(t('Most goal days in a month'), String(rec.mostGoalDays.n), monthYear(rec.mostGoalDays.y, rec.mostGoalDays.m))}
        {row(t('Longest streak'), t('{n} days', { n: rec.longestStreak.length }), rec.longestStreak.start && rec.longestStreak.end ? `${dayFull(rec.longestStreak.start)} - ${dayFull(rec.longestStreak.end)}` : undefined)}
        {row(t('Steps since you started'), num(rec.totalSteps), rec.firstDate ? t('From {date}', { date: dayFull(rec.firstDate) }) : undefined)}
        {row(t('Days with data'), num(rec.daysTracked))}
      </div>
    </>
  );
}
