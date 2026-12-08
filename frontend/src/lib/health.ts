/**
 * Step maths for the Health tab. Pure functions only (no React, no network), so every number is unit-tested.
 * Dates are 'YYYY-MM-DD' strings in the user's own calendar. The app only shows numbers: it never gives advice or targets.
 *
 * Rules (also shown to the user in plain words):
 *  - Goal days use the goal that was in force on each date (goal history; default 10,000 for all history).
 *  - A day with no data counts as NOT met and is left out of averages.
 *  - Streak: consecutive days that met the goal. A missing day breaks it. Today only counts once it has met the goal;
 *    an unfinished today never breaks the streak.
 *  - "Days counted" for a period = its past days, plus today only if it has already met the goal.
 */
export type StepDays = Record<string, number>;
export interface Goal { from: string; steps: number }
export const DEFAULT_GOAL = 10000;

// ── dates ───────────────────────────────────────────────────────────────────────
const DAY = 86400000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) => new Date(ms(d) + n * DAY).toISOString().slice(0, 10);
export const diffDays = (a: string, b: string) => Math.round((ms(a) - ms(b)) / DAY);
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();        // m is 1..12
export const pad = (n: number) => String(n).padStart(2, '0');
export const monthStart = (y: number, m: number) => `${y}-${pad(m)}-01`;
export const monthEnd = (y: number, m: number) => `${y}-${pad(m)}-${pad(daysInMonth(y, m))}`;
export const weekdayOf = (d: string) => (new Date(ms(d)).getUTCDay() + 6) % 7;                         // 0 = Monday
export const ymOf = (d: string) => ({ y: Number(d.slice(0, 4)), m: Number(d.slice(5, 7)) });
export const addMonths = (y: number, m: number, n: number) => { const i = y * 12 + (m - 1) + n; return { y: Math.floor(i / 12), m: (i % 12) + 1 }; };
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

// ── goals ───────────────────────────────────────────────────────────────────────
/** The goal in force on a date: the latest goal that starts on or before it, else the default. */
export function goalOn(goals: Goal[], date: string): number {
  let best: Goal | undefined;
  for (const g of goals) if (g.from <= date && (!best || g.from > best.from)) best = g;
  return best ? best.steps : DEFAULT_GOAL;
}
export const metGoal = (days: StepDays, goals: Goal[], date: string) => date in days && days[date] >= goalOn(goals, date);

// ── ranges ──────────────────────────────────────────────────────────────────────
export interface RangeStats {
  from: string; to: string;
  total: number;            // steps across the range
  daysWithData: number;
  avg: number;              // average per day, over days with data (0 when none)
  goalDays: number;
  counted: number;          // days the goal could be judged on (see rules above)
  pct: number;              // goalDays / counted, whole percent
  best: { date: string; steps: number } | null;
}

/** Stats for from..to inclusive (dates after `today` are ignored). */
export function rangeStats(days: StepDays, goals: Goal[], from: string, to: string, today: string): RangeStats {
  const end = to > today ? today : to;
  let total = 0, withData = 0, goalDays = 0, counted = 0;
  let best: RangeStats['best'] = null;
  if (from <= end) {
    for (let d = from; d <= end; d = addDays(d, 1)) {
      const has = d in days;
      const met = has && days[d] >= goalOn(goals, d);
      if (has) {
        total += days[d]; withData++;
        if (!best || days[d] > best.steps) best = { date: d, steps: days[d] };
      }
      if (met) goalDays++;
      if (d < today || met) counted++;
    }
  }
  return { from, to, total, daysWithData: withData, avg: withData ? Math.round(total / withData) : 0, goalDays, counted, pct: counted ? Math.round((goalDays / counted) * 100) : 0, best };
}

export const monthStats = (days: StepDays, goals: Goal[], y: number, m: number, today: string) =>
  rangeStats(days, goals, monthStart(y, m), monthEnd(y, m), today);
export const yearStats = (days: StepDays, goals: Goal[], y: number, today: string) =>
  rangeStats(days, goals, `${y}-01-01`, `${y}-12-31`, today);
export const yearMonths = (days: StepDays, goals: Goal[], y: number, today: string) =>
  Array.from({ length: 12 }, (_, i) => monthStats(days, goals, y, i + 1, today));

// ── streaks ─────────────────────────────────────────────────────────────────────
export function currentStreak(days: StepDays, goals: Goal[], today: string): number {
  let d = metGoal(days, goals, today) ? today : addDays(today, -1);
  let n = 0;
  while (metGoal(days, goals, d)) { n++; d = addDays(d, -1); }
  return n;
}
export function longestStreak(days: StepDays, goals: Goal[], from = '0000-00-00', to = '9999-99-99'): { length: number; start: string | null; end: string | null } {
  const met = Object.keys(days).filter(d => d >= from && d <= to && metGoal(days, goals, d)).sort();
  let best = { length: 0, start: null as string | null, end: null as string | null };
  let runStart = '', prev = '', len = 0;
  for (const d of met) {
    if (prev && diffDays(d, prev) === 1) len++; else { len = 1; runStart = d; }
    if (len > best.length) best = { length: len, start: runStart, end: d };
    prev = d;
  }
  return best;
}

// ── summary cards ───────────────────────────────────────────────────────────────
export interface Summary {
  today: number | null; goalToday: number;
  avg7: number; month: RangeStats; year: RangeStats;
  streak: number; longest: number; best: { date: string; steps: number } | null;
}
export function summary(days: StepDays, goals: Goal[], today: string): Summary {
  const { y, m } = ymOf(today);
  const last7 = rangeStats(days, goals, addDays(today, -6), today, today);
  const all = Object.keys(days).sort();
  let best: Summary['best'] = null;
  for (const d of all) if (!best || days[d] > best.steps) best = { date: d, steps: days[d] };
  return {
    today: today in days ? days[today] : null, goalToday: goalOn(goals, today),
    avg7: last7.avg, month: monthStats(days, goals, y, m, today), year: yearStats(days, goals, y, today),
    streak: currentStreak(days, goals, today), longest: longestStreak(days, goals).length, best,
  };
}

// ── charts ──────────────────────────────────────────────────────────────────────
export interface DayPoint { date: string; steps: number | null; goal: number }
/** The last n days ending today, with the goal in force on each (steps null = no data). */
export function lastDays(days: StepDays, goals: Goal[], today: string, n: number): DayPoint[] {
  return eachDay(addDays(today, -(n - 1)), today).map(date => ({ date, steps: date in days ? days[date] : null, goal: goalOn(goals, date) }));
}

/** Average steps per weekday (Mon..Sun) over the last `n` days, over days with data. null = no data for that weekday. */
export function weekdayAverages(days: StepDays, today: string, n = 365): (number | null)[] {
  const sum = Array(7).fill(0), cnt = Array(7).fill(0);
  for (const d of eachDay(addDays(today, -(n - 1)), today)) if (d in days) { const w = weekdayOf(d); sum[w] += days[d]; cnt[w]++; }
  return sum.map((s, i) => (cnt[i] ? Math.round(s / cnt[i]) : null));
}

/** Moving average for each of the last `n` days: the mean of the days with data in the `window` days up to it (null if none). */
export function movingAverage(days: StepDays, today: string, n = 30, window = 7): { date: string; avg: number | null }[] {
  return eachDay(addDays(today, -(n - 1)), today).map(date => {
    let s = 0, c = 0;
    for (let i = 0; i < window; i++) { const d = addDays(date, -i); if (d in days) { s += days[d]; c++; } }
    return { date, avg: c ? Math.round(s / c) : null };
  });
}

// ── compare ─────────────────────────────────────────────────────────────────────
export interface Diff { value: number; pct: number | null }
const diff = (a: number, b: number): Diff => ({ value: a - b, pct: b > 0 ? Math.round(((a - b) / b) * 100) : null });
export interface Comparison { a: RangeStats; b: RangeStats; total: Diff; avg: Diff; goalDays: Diff; sameLength: boolean }
export function compareRanges(a: RangeStats, b: RangeStats): Comparison {
  return { a, b, total: diff(a.total, b.total), avg: diff(a.avg, b.avg), goalDays: diff(a.goalDays, b.goalDays), sameLength: diffDays(a.to, a.from) === diffDays(b.to, b.from) };
}
/**
 * Month A against the month before it. For the current month only the days so far are compared (same days of the earlier month),
 * so a half-finished month is never set against a whole one.
 */
export function compareMonths(days: StepDays, goals: Goal[], y: number, m: number, today: string): Comparison {
  const prev = addMonths(y, m, -1);
  const current = monthEnd(y, m) > today && monthStart(y, m) <= today;
  const lastDay = current ? Number(today.slice(8)) : daysInMonth(y, m);
  const prevLast = current ? Math.min(lastDay, daysInMonth(prev.y, prev.m)) : daysInMonth(prev.y, prev.m);
  const a = rangeStats(days, goals, monthStart(y, m), `${y}-${pad(m)}-${pad(lastDay)}`, today);
  const b = rangeStats(days, goals, monthStart(prev.y, prev.m), `${prev.y}-${pad(prev.m)}-${pad(prevLast)}`, today);
  return compareRanges(a, b);
}
/** Year against the year before, over the same dates (year so far for the current year). */
export function compareYears(days: StepDays, goals: Goal[], y: number, today: string): Comparison {
  const to = `${y}-12-31` > today ? today : `${y}-12-31`;
  const mmdd = to.slice(5);
  const prevTo = mmdd === '02-29' ? `${y - 1}-02-28` : `${y - 1}-${mmdd}`;
  return compareRanges(rangeStats(days, goals, `${y}-01-01`, to, today), rangeStats(days, goals, `${y - 1}-01-01`, prevTo, today));
}

// ── calendar ────────────────────────────────────────────────────────────────────
export interface CalCell { date: string; steps: number | null; met: boolean; future: boolean }
/** Month grid, Monday first: leading nulls so day 1 lands on its weekday. */
export function monthGrid(days: StepDays, goals: Goal[], y: number, m: number, today: string): (CalCell | null)[] {
  const cells: (CalCell | null)[] = Array(weekdayOf(monthStart(y, m))).fill(null);
  for (let d = 1; d <= daysInMonth(y, m); d++) {
    const date = `${y}-${pad(m)}-${pad(d)}`;
    cells.push({ date, steps: date in days ? days[date] : null, met: metGoal(days, goals, date), future: date > today });
  }
  return cells;
}
/** Year heatmap: one column per week (Monday first), 7 rows. Cells outside the year are null. */
export function yearHeatmap(days: StepDays, goals: Goal[], y: number, today: string): { weeks: (CalCell | null)[][]; monthStartWeek: number[] } {
  const first = `${y}-01-01`;
  const lead = weekdayOf(first);
  const total = lead + diffDays(`${y}-12-31`, first) + 1;
  const weeks: (CalCell | null)[][] = [];
  for (let w = 0; w < Math.ceil(total / 7); w++) {
    weeks.push(Array.from({ length: 7 }, (_, r) => {
      const i = w * 7 + r - lead;
      if (i < 0) return null;
      const date = addDays(first, i);
      if (date.slice(0, 4) !== String(y)) return null;
      return { date, steps: date in days ? days[date] : null, met: metGoal(days, goals, date), future: date > today };
    }));
  }
  const monthStartWeek = Array.from({ length: 12 }, (_, i) => Math.floor((lead + diffDays(monthStart(y, i + 1), first)) / 7));
  return { weeks, monthStartWeek };
}
/** Heat level 0..4 for a cell: 0 = no data, 1..3 = share of the goal, 4 = goal met. */
export function heatLevel(cell: CalCell | null, goal: number): 0 | 1 | 2 | 3 | 4 {
  if (!cell || cell.steps === null) return 0;
  if (cell.met) return 4;
  const r = cell.steps / goal;
  return r >= 0.66 ? 3 : r >= 0.33 ? 2 : 1;
}

// ── records and year in review ──────────────────────────────────────────────────
export interface Records {
  bestDay: { date: string; steps: number } | null;
  bestWeek: { start: string; total: number } | null;     // best 7 days in a row (all 7 days with data)
  bestMonth: { y: number; m: number; avg: number } | null;   // highest daily average (months with 20+ days of data)
  mostGoalDays: { y: number; m: number; n: number } | null;
  longestStreak: { length: number; start: string | null; end: string | null };
  totalSteps: number; daysTracked: number; firstDate: string | null;
}
export function records(days: StepDays, goals: Goal[], today: string): Records {
  const dates = Object.keys(days).sort();
  let bestDay: Records['bestDay'] = null, total = 0;
  for (const d of dates) { total += days[d]; if (!bestDay || days[d] > bestDay.steps) bestDay = { date: d, steps: days[d] }; }
  let bestWeek: Records['bestWeek'] = null;
  for (const d of dates) {
    let s = 0, ok = true;
    for (let i = 0; i < 7; i++) { const x = addDays(d, i); if (!(x in days)) { ok = false; break; } s += days[x]; }
    if (ok && (!bestWeek || s > bestWeek.total)) bestWeek = { start: d, total: s };
  }
  const months = new Set(dates.map(d => d.slice(0, 7)));
  let bestMonth: Records['bestMonth'] = null, mostGoalDays: Records['mostGoalDays'] = null;
  for (const k of months) {
    const [y, m] = [Number(k.slice(0, 4)), Number(k.slice(5, 7))];
    const s = monthStats(days, goals, y, m, today);
    if (s.daysWithData >= 20 && (!bestMonth || s.avg > bestMonth.avg)) bestMonth = { y, m, avg: s.avg };
    if (s.goalDays > 0 && (!mostGoalDays || s.goalDays > mostGoalDays.n)) mostGoalDays = { y, m, n: s.goalDays };
  }
  return { bestDay, bestWeek, bestMonth, mostGoalDays, longestStreak: longestStreak(days, goals), totalSteps: total, daysTracked: dates.length, firstDate: dates[0] ?? null };
}

export interface YearReview {
  y: number; total: number; avg: number; goalDays: number; counted: number; pct: number;
  best: { date: string; steps: number } | null; bestMonth: { m: number; avg: number } | null;
  longest: number; daysTracked: number;
}
export function yearReview(days: StepDays, goals: Goal[], y: number, today: string): YearReview {
  const s = yearStats(days, goals, y, today);
  const months = yearMonths(days, goals, y, today);
  let bestMonth: YearReview['bestMonth'] = null;
  months.forEach((mo, i) => { if (mo.daysWithData > 0 && (!bestMonth || mo.avg > bestMonth.avg)) bestMonth = { m: i + 1, avg: mo.avg }; });
  return { y, total: s.total, avg: s.avg, goalDays: s.goalDays, counted: s.counted, pct: s.pct, best: s.best, bestMonth, longest: longestStreak(days, goals, `${y}-01-01`, `${y}-12-31`).length, daysTracked: s.daysWithData };
}
/** Years that have any data, newest first. */
export const yearsWithData = (days: StepDays) => [...new Set(Object.keys(days).map(d => Number(d.slice(0, 4))))].sort((a, b) => b - a);

// ── sync health ─────────────────────────────────────────────────────────────────
/** Whole days since the newest day with data (null when there is none). */
export function daysSinceData(days: StepDays, today: string): number | null {
  const last = Object.keys(days).sort().pop();
  return last ? Math.max(0, diffDays(today, last)) : null;
}
export const STALE_AFTER_DAYS = 3;
