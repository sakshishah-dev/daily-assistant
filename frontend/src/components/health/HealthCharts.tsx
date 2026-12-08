// Simple SVG / CSS charts for the Health tab (no chart library). Colours follow the brand palette and work in dark mode.
import { t } from '../../lib/i18n';
import { num, dayMonth, weekdayShort } from '../../lib/healthFormat';
import { heatLevel, type CalCell } from '../../lib/health';

export interface Bar { key: string; value: number | null; label?: string; met?: boolean }
const W = 340;

/** Vertical bars with an optional dashed goal line. `selected` highlights one bar; onSelect makes bars tappable. */
export function BarChart({ bars, goal, height = 150, selected, onSelect, ariaLabel }: {
  bars: Bar[]; goal?: number; height?: number; selected?: string | null; onSelect?: (key: string) => void; ariaLabel: string;
}) {
  const top = 12, bottom = 20, h = height - top - bottom;
  const max = Math.max(1, goal ?? 0, ...bars.map(b => b.value ?? 0)) * 1.08;
  const gap = bars.length > 20 ? 2 : 6, bw = (W - gap * (bars.length - 1)) / bars.length;
  const y = (v: number) => top + h - (v / max) * h;
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="w-full h-auto" role="img" aria-label={ariaLabel}>
      {goal !== undefined && (
        <g>
          <line x1={0} x2={W} y1={y(goal)} y2={y(goal)} className="stroke-saffron-500" strokeWidth={1.2} strokeDasharray="4 3" />
          <text x={W} y={y(goal) - 3} textAnchor="end" className="fill-saffron-600 dark:fill-saffron-400" fontSize={9}>{t('Goal')} {num(goal)}</text>
        </g>
      )}
      {bars.map((b, i) => {
        const x = i * (bw + gap), v = b.value ?? 0, sel = selected === b.key;
        const cls = b.value === null ? 'fill-gray-200 dark:fill-[#2C2C2E]'
          : b.met ? 'fill-brand-600 dark:fill-brand-500' : 'fill-brand-300 dark:fill-brand-800';
        return (
          <g key={b.key} onClick={onSelect ? () => onSelect(b.key) : undefined} className={onSelect ? 'cursor-pointer' : ''}>
            <rect x={x - gap / 2} y={0} width={bw + gap} height={height} fill="transparent" />
            <rect x={x} y={b.value === null ? top + h - 2 : y(v)} width={bw} height={b.value === null ? 2 : Math.max(1.5, top + h - y(v))} rx={Math.min(3, bw / 2)} className={cls}
              stroke={sel ? 'currentColor' : 'none'} strokeWidth={sel ? 1.5 : 0} />
            {b.label !== undefined && (
              <text x={i === 0 ? x : i === bars.length - 1 ? x + bw : x + bw / 2} y={height - 6} textAnchor={i === 0 ? 'start' : i === bars.length - 1 ? 'end' : 'middle'} fontSize={9.5} className={sel ? 'fill-gray-900 dark:fill-white font-semibold' : 'fill-gray-400'}>{b.label}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** Smooth-enough line over days (gaps where there is no value) with the goal line. */
export function LineChart({ points, goal, height = 140, ariaLabel }: { points: { date: string; value: number | null }[]; goal: number; height?: number; ariaLabel: string }) {
  const top = 12, bottom = 20, h = height - top - bottom;
  const max = Math.max(1, goal, ...points.map(p => p.value ?? 0)) * 1.08;
  const x = (i: number) => (points.length > 1 ? (i / (points.length - 1)) * (W - 8) + 4 : W / 2);
  const y = (v: number) => top + h - (v / max) * h;
  let d = '', pen = false;
  points.forEach((p, i) => { if (p.value === null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)} `; pen = true; });
  const last = [...points].reverse().findIndex(p => p.value !== null);
  const li = last < 0 ? -1 : points.length - 1 - last;
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="w-full h-auto" role="img" aria-label={ariaLabel}>
      <line x1={0} x2={W} y1={y(goal)} y2={y(goal)} className="stroke-saffron-500" strokeWidth={1.2} strokeDasharray="4 3" />
      <text x={W} y={y(goal) - 3} textAnchor="end" className="fill-saffron-600 dark:fill-saffron-400" fontSize={9}>{t('Goal')} {num(goal)}</text>
      <path d={d} fill="none" className="stroke-brand-600 dark:stroke-brand-400" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {li >= 0 && <circle cx={x(li)} cy={y(points[li].value!)} r={3.5} className="fill-brand-600 dark:fill-brand-400" />}
      {[0, Math.floor((points.length - 1) / 2), points.length - 1].map((i, k) => (
        <text key={k} x={x(i)} y={height - 6} textAnchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'} fontSize={9.5} className="fill-gray-400">{dayMonth(points[i].date)}</text>
      ))}
    </svg>
  );
}

/** Average per weekday as horizontal bars; the busiest weekday is highlighted. */
export function WeekdayBars({ values }: { values: (number | null)[] }) {
  const max = Math.max(1, ...values.map(v => v ?? 0));
  const top = values.indexOf(Math.max(...values.map(v => v ?? -1)));
  return (
    <div className="space-y-2" role="list">
      {values.map((v, i) => (
        <div key={i} className="flex items-center gap-2" role="listitem">
          <span className="w-10 text-xs text-gray-500 dark:text-gray-400 flex-shrink-0">{weekdayShort(i)}</span>
          <div className="flex-1 h-4 rounded-full bg-gray-100 dark:bg-[#2C2C2E] overflow-hidden">
            <div className={`h-full rounded-full ${i === top && v ? 'bg-brand-600 dark:bg-brand-500' : 'bg-brand-300 dark:bg-brand-800'}`} style={{ width: `${v ? Math.max(3, (v / max) * 100) : 0}%` }} />
          </div>
          <span className="w-14 text-right text-xs font-medium text-gray-700 dark:text-gray-200 flex-shrink-0">{v === null ? '-' : num(v)}</span>
        </div>
      ))}
    </div>
  );
}

const HEAT = ['fill-gray-100 dark:fill-[#2C2C2E]', 'fill-brand-100 dark:fill-brand-900', 'fill-brand-300 dark:fill-brand-800', 'fill-brand-400 dark:fill-brand-600', 'fill-brand-600 dark:fill-brand-400'];
/** Year heatmap: a column per week, a row per weekday. Tap a day to see it. */
export function Heatmap({ weeks, goalOf, monthStartWeek, monthLabels, selected, onSelect, ariaLabel }: {
  weeks: (CalCell | null)[][]; goalOf: (date: string) => number; monthStartWeek: number[]; monthLabels: string[]; selected: string | null; onSelect: (d: string) => void; ariaLabel: string;
}) {
  const cell = W / weeks.length, size = cell - 1.2, top = 14;
  return (
    <svg viewBox={`0 0 ${W} ${top + cell * 7}`} className="w-full h-auto" role="img" aria-label={ariaLabel}>
      {monthStartWeek.map((w, i) => (i === 0 || w - monthStartWeek[i - 1] >= 3) && (
        <text key={i} x={w * cell} y={9} fontSize={8} className="fill-gray-400">{monthLabels[i]}</text>
      ))}
      {weeks.map((col, wi) => col.map((c, ri) => c && (
        <rect key={c.date} x={wi * cell} y={top + ri * cell} width={size} height={size} rx={1.5}
          className={`${c.future ? 'fill-gray-50 dark:fill-[#1C1C1E]' : HEAT[heatLevel(c, goalOf(c.date))]} cursor-pointer`}
          stroke={selected === c.date ? 'currentColor' : 'none'} strokeWidth={1} onClick={() => onSelect(c.date)} />
      )))}
    </svg>
  );
}
