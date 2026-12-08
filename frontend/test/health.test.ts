// Steps maths (lib/health.ts) and the Apple Health import (lib/healthImport.ts). Run through `npm test`.
import assert from 'node:assert';
import { deflateRawSync } from 'node:zlib';
import {
  goalOn, rangeStats, monthStats, yearMonths, currentStreak, longestStreak, summary, lastDays, weekdayAverages, movingAverage,
  compareMonths, compareYears, monthGrid, yearHeatmap, heatLevel, records, yearReview, daysSinceData, addDays, weekdayOf, DEFAULT_GOAL,
  type StepDays, type Goal,
} from '../src/lib/health';
import { StepAccumulator, createScanner, openExport, importFile, fitMethods, previewOf } from '../src/lib/healthImport';

const T = '2026-12-08';                                          // a Tuesday
assert.strictEqual(weekdayOf(T), 1);
const mk = (from: string, steps: number[]): StepDays => Object.fromEntries(steps.map((s, i) => [addDays(from, i), s]));

// ── goals ───────────────────────────────────────────────────────────────────────
assert.strictEqual(goalOn([], '2026-01-01'), DEFAULT_GOAL);
const goals: Goal[] = [{ from: '2026-06-01', steps: 8000 }, { from: '2026-10-01', steps: 12000 }];
assert.strictEqual(goalOn(goals, '2026-05-31'), 10000, 'before the first goal: default');
assert.strictEqual(goalOn(goals, '2026-06-01'), 8000);
assert.strictEqual(goalOn(goals, '2026-09-30'), 8000);
assert.strictEqual(goalOn(goals, '2026-10-01'), 12000);
assert.strictEqual(goalOn([...goals].reverse(), '2026-11-01'), 12000, 'order does not matter');

// old months keep the goal they had: 9000 steps meets 8000 (Sept) but not 12000 (Oct)
const nine: StepDays = { '2026-09-10': 9000, '2026-10-10': 9000 };
assert.strictEqual(monthStats(nine, goals, 2026, 9, T).goalDays, 1);
assert.strictEqual(monthStats(nine, goals, 2026, 10, T).goalDays, 0);

// ── range stats ─────────────────────────────────────────────────────────────────
{
  // Nov 2026: 30 days. 1-3 met, 4 missing, 5 not met, rest absent.
  const d: StepDays = { '2026-11-01': 11000, '2026-11-02': 10000, '2026-11-03': 12000, '2026-11-05': 4000 };
  const s = monthStats(d, [], 2026, 11, T);
  assert.deepStrictEqual([s.total, s.daysWithData, s.avg, s.goalDays, s.counted, s.pct], [37000, 4, 9250, 3, 30, 10]);
  assert.deepStrictEqual(s.best, { date: '2026-11-03', steps: 12000 });
  const empty = monthStats({}, [], 2026, 11, T);
  assert.deepStrictEqual([empty.total, empty.avg, empty.counted, empty.pct, empty.best], [0, 0, 30, 0, null]);
}
// current month: today counts only once met
{
  const d = mk('2026-12-01', [10000, 5000, 10000, 10000, 10000, 10000, 10000, 3000]);   // 1..8 Dec, today = 3000 (not met)
  const s = monthStats(d, [], 2026, 12, T);
  assert.strictEqual(s.counted, 7, 'today excluded while unmet');
  assert.strictEqual(s.goalDays, 6);
  assert.strictEqual(monthStats({ ...d, [T]: 10500 }, [], 2026, 12, T).counted, 8, 'today included once met');
  assert.strictEqual(monthStats(d, [], 2026, 12, T).total, 10000 + 5000 + 10000 * 5 + 3000);
}
// future days are ignored
assert.strictEqual(rangeStats({ '2026-12-20': 99999 }, [], '2026-12-01', '2026-12-31', T).total, 0);
// 12 months
assert.strictEqual(yearMonths({ '2026-03-05': 10000 }, [], 2026, T).length, 12);
assert.strictEqual(yearMonths({ '2026-03-05': 10000 }, [], 2026, T)[2].goalDays, 1);
assert.strictEqual(yearMonths({}, [], 2026, T)[11].counted, 7, 'December so far, today unmet');

// ── streaks ─────────────────────────────────────────────────────────────────────
{
  const d = mk('2026-12-01', [10000, 10000, 10000, 9000, 10000, 10000, 10000, 2000]);   // today (8th) unmet
  assert.strictEqual(currentStreak(d, [], T), 3, 'unfinished today does not break it: 5,6,7');
  assert.strictEqual(currentStreak({ ...d, [T]: 10000 }, [], T), 4, 'today counts once met');
  assert.strictEqual(currentStreak({ ...d, '2026-12-06': 100 }, [], T), 1, 'only the 7th is left');
  assert.strictEqual(currentStreak({ ...d, '2026-12-07': 100 }, [], T), 0);
  assert.strictEqual(currentStreak({}, [], T), 0);
  // a missing day breaks the streak
  const gap: StepDays = { '2026-12-05': 10000, '2026-12-07': 10000, [T]: 10000 };
  assert.strictEqual(currentStreak(gap, [], T), 2);
  assert.deepStrictEqual(longestStreak(d, []), { length: 3, start: '2026-12-01', end: '2026-12-03' });
  assert.deepStrictEqual(longestStreak(gap, []), { length: 2, start: '2026-12-07', end: T });
  assert.deepStrictEqual(longestStreak({}, []), { length: 0, start: null, end: null });
  // goal history changes the answer: 9000 meets 8000 only
  const g8: Goal[] = [{ from: '2026-12-01', steps: 8000 }];
  assert.strictEqual(longestStreak(mk('2026-12-01', [9000, 9000, 9000]), g8).length, 3);
  assert.strictEqual(longestStreak(mk('2026-12-01', [9000, 9000, 9000]), []).length, 0);
}

// ── summary ─────────────────────────────────────────────────────────────────────
{
  const d = mk('2026-12-01', [10000, 12000, 8000, 11000, 9000, 15000, 7000, 6000]);
  const s = summary(d, [], T);
  assert.strictEqual(s.today, 6000);
  assert.strictEqual(s.avg7, Math.round((12000 + 8000 + 11000 + 9000 + 15000 + 7000 + 6000) / 7));
  assert.deepStrictEqual(s.best, { date: '2026-12-06', steps: 15000 });
  assert.strictEqual(s.month.goalDays, 4);
  assert.strictEqual(s.year.total, 78000);
  assert.strictEqual(summary({}, [], T).today, null);
}

// ── charts ──────────────────────────────────────────────────────────────────────
{
  const d = mk('2026-12-04', [1000, 2000, 3000, 4000, 5000]);
  const l = lastDays(d, [], T, 7);
  assert.strictEqual(l.length, 7);
  assert.deepStrictEqual([l[0].date, l[6].date, l[0].steps, l[6].steps, l[6].goal], ['2026-12-02', T, null, 5000, 10000]);
  const w = weekdayAverages({ '2026-12-07': 6000, '2026-11-30': 8000, '2026-12-08': 3000 }, T);   // Mondays 7th and 30th, Tuesday 8th
  assert.deepStrictEqual([w[0], w[1], w[2]], [7000, 3000, null]);
  const ma = movingAverage(mk('2026-12-02', [7000, 7000, 7000, 7000, 7000, 7000, 14000]), T, 3, 7);
  assert.deepStrictEqual(ma.map(x => x.avg), [7000, 7000, 8000]);
  assert.strictEqual(movingAverage({}, T, 2)[0].avg, null);
}

// ── compare ─────────────────────────────────────────────────────────────────────
{
  // November (complete) vs October (complete, 31 days)
  const nov = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`2026-11-${String(i + 1).padStart(2, '0')}`, 9000]));
  const oct = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`2026-10-${String(i + 1).padStart(2, '0')}`, 6000]));
  const c = compareMonths({ ...nov, ...oct }, [], 2026, 11, T);
  assert.strictEqual(c.a.total, 270000); assert.strictEqual(c.b.total, 186000);
  assert.deepStrictEqual(c.avg, { value: 3000, pct: 50 });
  assert.strictEqual(c.total.pct, 45);
  // current month: December 1..8 vs November 1..8 only
  const dec = mk('2026-12-01', [10000, 10000, 10000, 10000, 10000, 10000, 10000, 10000]);
  const cc = compareMonths({ ...nov, ...dec }, [], 2026, 12, T);
  assert.deepStrictEqual([cc.a.to, cc.b.to, cc.b.total, cc.sameLength], ['2026-12-08', '2026-11-08', 72000, true]);
  assert.strictEqual(cc.goalDays.value, 8 - 0);
  assert.strictEqual(compareMonths({}, [], 2026, 12, T).avg.pct, null, 'no percent when the earlier period is empty');
  // year so far vs the same dates last year
  const y = compareYears({ '2026-01-05': 8000, '2026-12-08': 10000, '2025-01-05': 4000, '2025-12-08': 2000, '2025-12-20': 99999 }, [], 2026, T);
  assert.deepStrictEqual([y.a.to, y.b.to, y.a.total, y.b.total], [T, '2025-12-08', 18000, 6000]);
  assert.strictEqual(y.total.pct, 200);
  assert.strictEqual(compareYears({}, [], 2024, '2026-12-08').b.to, '2023-12-31');
  assert.strictEqual(compareYears({}, [], 2028, '2028-02-29').b.to, '2027-02-28', 'leap day maps to 28 Feb');
}

// ── calendar and heatmap ────────────────────────────────────────────────────────
{
  const g = monthGrid({ '2026-12-01': 12000, '2026-12-02': 5000 }, [], 2026, 12, T);
  assert.strictEqual(g.length, 1 + 31, '1 Dec 2026 is a Tuesday: one blank first');
  assert.strictEqual(g[0], null);
  assert.deepStrictEqual([g[1]!.met, g[2]!.met, g[2]!.steps, g[3]!.steps, g[9]!.future, g[8]!.future], [true, false, 5000, null, true, false]);
  assert.strictEqual(monthGrid({}, [], 2026, 2, T).length, 6 + 28, '1 Feb 2026 is a Sunday: six blanks');
  const h = yearHeatmap({ '2026-01-01': 10000, '2026-12-31': 10000 }, [], 2026, T);
  assert.strictEqual(h.weeks[0][3]!.date, '2026-01-01', '1 Jan 2026 is a Thursday');
  assert.strictEqual(h.weeks[0][0], null);
  assert.deepStrictEqual(h.monthStartWeek[0], 0);
  assert.ok(h.weeks.flat().filter(Boolean).length === 365);
  assert.strictEqual(heatLevel(null, 10000), 0);
  assert.strictEqual(heatLevel({ date: 'x', steps: null, met: false, future: false }, 10000), 0);
  assert.strictEqual(heatLevel({ date: 'x', steps: 2000, met: false, future: false }, 10000), 1);
  assert.strictEqual(heatLevel({ date: 'x', steps: 4000, met: false, future: false }, 10000), 2);
  assert.strictEqual(heatLevel({ date: 'x', steps: 7000, met: false, future: false }, 10000), 3);
  assert.strictEqual(heatLevel({ date: 'x', steps: 10000, met: true, future: false }, 10000), 4);
}

// ── records, year in review, sync age ───────────────────────────────────────────
{
  const d: StepDays = { ...mk('2026-11-01', Array(30).fill(8000)), ...mk('2026-12-01', [10000, 10000, 14000, 10000, 10000, 10000, 10000]) };
  const r = records(d, [], T);
  assert.deepStrictEqual(r.bestDay, { date: '2026-12-03', steps: 14000 });
  assert.strictEqual(r.bestWeek!.total, 10000 * 4 + 14000 + 10000 * 2, 'best 7 days in a row, all with data');
  assert.strictEqual(r.longestStreak.length, 7);
  assert.strictEqual(r.totalSteps, 8000 * 30 + 74000);
  assert.strictEqual(r.firstDate, '2026-11-01');
  assert.deepStrictEqual(r.bestMonth, { y: 2026, m: 11, avg: 8000 }, 'December has under 20 days of data, so it is not eligible');
  assert.deepStrictEqual(r.mostGoalDays, { y: 2026, m: 12, n: 7 });
  const yr = yearReview(d, [], 2026, T);
  assert.deepStrictEqual([yr.total, yr.goalDays, yr.longest, yr.daysTracked], [314000, 7, 7, 37]);
  assert.deepStrictEqual(yr.bestMonth, { m: 12, avg: 10571 });
  assert.strictEqual(daysSinceData(d, T), 1);
  assert.strictEqual(daysSinceData({}, T), null);
  assert.strictEqual(daysSinceData({ [T]: 1 }, T), 0);
  assert.strictEqual(records({}, [], T).bestDay, null);
}

// ═══ Apple Health import ═══════════════════════════════════════════════════════
const rec = (src: string, a: string, b: string, v: number) =>
  `<Record type="HKQuantityTypeIdentifierStepCount" sourceName="${src}" sourceVersion="17.1" device="&lt;&lt;HKDevice: 0x1&gt;, name:Watch&gt;" unit="count" creationDate="${b}" startDate="${a}" endDate="${b}" value="${v}"/>`;
const Z = '+0530';
const WATCH = 'Sakshi&apos;s Apple Watch', PHONE = 'Sakshi&apos;s iPhone';
const total = (a: StepAccumulator, m: Parameters<StepAccumulator['totals']>[0], date: string) => new Map(a.totals(m)).get(date) ?? 0;

// scanner: whole text, split anywhere, entities, other record types ignored
{
  const xml = `<?xml version="1.0"?><HealthData>
    <Record type="HKQuantityTypeIdentifierHeartRate" sourceName="x" unit="count/min" startDate="2026-01-01 08:00:00 ${Z}" endDate="2026-01-01 08:00:00 ${Z}" value="70"/>
    ${rec(WATCH, `2026-01-01 08:00:00 ${Z}`, `2026-01-01 08:05:00 ${Z}`, 300)}
    ${rec(PHONE, `2026-01-01 08:02:00 ${Z}`, `2026-01-01 08:04:00 ${Z}`, 100)}
    <Record type="HKQuantityTypeIdentifierStepCount" sourceName="a" startDate="bad" endDate="bad" value="x"/>
    </HealthData>`;
  for (const size of [xml.length, 1000, 97, 13, 1]) {
    const got: [string, string, number][] = []; let bad = 0;
    const sc = createScanner((s, a, _b, v) => got.push([s, a, v]), () => { bad++; });
    for (let i = 0; i < xml.length; i += size) sc.push(xml.slice(i, i + size));
    assert.deepStrictEqual(got, [["Sakshi's Apple Watch", `2026-01-01 08:00:00 ${Z}`, 300], ["Sakshi's iPhone", `2026-01-01 08:02:00 ${Z}`, 100]], `chunk size ${size}`);
    assert.strictEqual(bad, 1);
  }
}

// de-duplication: Watch + iPhone record the same walk
{
  const a = new StepAccumulator();
  a.add(WATCH, `2026-01-01 08:00:00 ${Z}`, `2026-01-01 08:10:00 ${Z}`, 1000);         // watch walk
  a.add(PHONE, `2026-01-01 08:00:00 ${Z}`, `2026-01-01 08:10:00 ${Z}`, 940);          // same walk, phone counted slightly less
  a.add(PHONE, `2026-01-01 12:00:00 ${Z}`, `2026-01-01 12:10:00 ${Z}`, 500);          // watch was on the charger
  assert.strictEqual(total(a, 'raw', '2026-01-01'), 2440, 'raw overcounts');
  assert.strictEqual(total(a, 'minute', '2026-01-01'), 1500, 'watch wins where both recorded, phone fills the gap');
  assert.strictEqual(total(a, 'hour', '2026-01-01'), 1500);
  assert.strictEqual(total(a, 'max', '2026-01-01'), 1500);
  // watch only briefly overlapping a long phone record: minute-level keeps the phone steps outside the watch minutes
  const b = new StepAccumulator();
  b.add(PHONE, `2026-01-02 09:00:00 ${Z}`, `2026-01-02 09:10:00 ${Z}`, 1000);          // 100 per minute
  b.add(WATCH, `2026-01-02 09:00:00 ${Z}`, `2026-01-02 09:05:00 ${Z}`, 400);           // 80 per minute for the first 5
  assert.strictEqual(total(b, 'minute', '2026-01-02'), 400 + 500);
  assert.strictEqual(total(b, 'hour', '2026-01-02'), 400, 'hourly: the watch outranks the phone for that whole hour');
  assert.strictEqual(total(b, 'max', '2026-01-02'), 1000);
  // a single source is never changed by any method
  const c = new StepAccumulator();
  c.add(PHONE, `2026-01-03 07:00:00 ${Z}`, `2026-01-03 07:30:00 ${Z}`, 3001);
  c.add(PHONE, `2026-01-03 18:00:00 ${Z}`, `2026-01-03 18:20:00 ${Z}`, 2000);
  for (const m of ['minute', 'hour', 'max', 'raw'] as const) assert.strictEqual(total(c, m, '2026-01-03'), 5001, m);
  // two sources of the same rank take the larger value, not the sum
  const e = new StepAccumulator();
  e.add('Old iPhone', `2026-01-04 10:00:00 ${Z}`, `2026-01-04 10:10:00 ${Z}`, 600);
  e.add('New iPhone', `2026-01-04 10:00:00 ${Z}`, `2026-01-04 10:10:00 ${Z}`, 700);
  assert.strictEqual(total(e, 'minute', '2026-01-04'), 700);
}

// midnight, time zones, zero-length and junk records
{
  const a = new StepAccumulator();
  a.add(PHONE, `2026-03-01 23:50:00 ${Z}`, `2026-03-02 00:10:00 ${Z}`, 2000);           // 100 a minute across midnight
  assert.strictEqual(total(a, 'minute', '2026-03-01'), 1000);
  assert.strictEqual(total(a, 'minute', '2026-03-02'), 1000);
  const b = new StepAccumulator();
  b.add(PHONE, '2026-03-05 23:30:00 -0500', '2026-03-05 23:40:00 -0500', 500);         // a New York evening: its own local date
  assert.strictEqual(total(b, 'minute', '2026-03-05'), 500);
  assert.strictEqual(total(b, 'minute', '2026-03-06'), 0);
  const c = new StepAccumulator();
  c.add(PHONE, `2026-03-07 08:00:00 ${Z}`, `2026-03-07 08:00:00 ${Z}`, 12);             // start == end
  c.add(PHONE, `2026-03-07 09:00:00 ${Z}`, `2026-03-07 09:00:30 ${Z}`, 8);              // under a minute
  c.add(PHONE, `2026-03-07 10:00:00 ${Z}`, `2026-03-07 10:05:00 ${Z}`, 0);               // zero
  c.add(PHONE, `2026-03-07 10:00:00 ${Z}`, `2026-03-07 10:05:00 ${Z}`, -4);              // negative
  c.add(PHONE, 'garbage', 'garbage', 5);
  assert.strictEqual(total(c, 'minute', '2026-03-07'), 20);
  assert.strictEqual(c.skipped, 3);
  assert.deepStrictEqual(new Map(c.totals('raw')).size, 1);
  // counts stay exact when a record's steps do not divide evenly across its minutes
  const d = new StepAccumulator();
  d.add(PHONE, `2026-03-08 08:00:00 ${Z}`, `2026-03-08 08:07:00 ${Z}`, 100);
  assert.strictEqual(total(d, 'raw', '2026-03-08'), 100);
}

// full path: build a real zip (deflate), read it with the streaming reader, compare with a stored zip and a bare xml
const zipTests = (async () => {
  const lines: string[] = [];
  for (let day = 1; day <= 3; day++) {
    const dd = `2026-02-0${day}`;
    lines.push(rec(WATCH, `${dd} 08:00:00 ${Z}`, `${dd} 08:30:00 ${Z}`, 3000 + day));
    lines.push(rec(PHONE, `${dd} 08:00:00 ${Z}`, `${dd} 08:30:00 ${Z}`, 2900));
    lines.push(rec(PHONE, `${dd} 19:00:00 ${Z}`, `${dd} 19:30:00 ${Z}`, 4000));
  }
  const xml = `<?xml version="1.0"?>\n<HealthData locale="en_IN">\n${lines.join('\n')}\n</HealthData>\n`;
  const raw = Buffer.from(xml);
  const zip = (method: 0 | 8, name: string) => {
    const data = method === 8 ? deflateRawSync(raw) : raw;
    const nm = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x08, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(0, 18); lh.writeUInt32LE(0, 22); lh.writeUInt16LE(nm.length, 26);       // sizes in a data descriptor, like streaming zip tools
    const dd = Buffer.alloc(16); dd.writeUInt32LE(0x08074b50, 0); dd.writeUInt32LE(data.length, 8); dd.writeUInt32LE(raw.length, 12);
    const other = Buffer.from('apple_health_export/electrocardiograms/x.csv');
    const cdEntry = (n: Buffer, off: number, comp: number, size: number, m: number) => {
      const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(m, 10); c.writeUInt32LE(comp, 20); c.writeUInt32LE(size, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
      return Buffer.concat([c, n]);
    };
    const body = Buffer.concat([lh, nm, data, dd]);
    const cd = Buffer.concat([cdEntry(other, 0, 0, 0, 0), cdEntry(nm, 0, data.length, raw.length, method)]);
    const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(2, 8); eocd.writeUInt16LE(2, 10); eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(body.length, 16);
    return new Blob([body, cd, eocd]);
  };
  const expectMinute = { '2026-02-01': 3001 + 4000, '2026-02-02': 3002 + 4000, '2026-02-03': 3003 + 4000 };
  for (const [label, file] of [
    ['deflate zip', Object.assign(zip(8, 'apple_health_export/export.xml'), { name: 'export.zip' })],
    ['stored zip', Object.assign(zip(0, 'apple_health_export/export.xml'), { name: 'export.zip' })],
    ['bare xml', Object.assign(new Blob([raw]), { name: 'export.xml' })],
  ] as const) {
    const progress: number[] = [];
    const res = await importFile(file, p => progress.push(p));
    assert.deepStrictEqual(Object.fromEntries(res.methods.minute), expectMinute, label);
    assert.strictEqual(res.records, 9, label);
    assert.strictEqual(progress[progress.length - 1], 1);
    assert.deepStrictEqual(res.sources.map(s => s.name), ["Sakshi's iPhone", "Sakshi's Apple Watch"]);
    assert.strictEqual(res.methods.raw.find(d => d[0] === '2026-02-01')![1], 3001 + 2900 + 4000);
  }
  await assert.rejects(openExport(Object.assign(new Blob(['not a zip at all, just some text that is long enough']), { name: 'x.zip' })), /NOT_ZIP/);
  await assert.rejects(openExport(Object.assign(zip(8, 'apple_health_export/other.xml'), { name: 'export.zip' })), /NO_EXPORT_XML/);
  await assert.rejects(importFile(Object.assign(zip(8, 'export.xml'), { name: 'export.zip' }), () => {}, () => true), /CANCELLED/);
})();

// checking against the Health app, and the preview
{
  const a = new StepAccumulator();
  for (let d = 1; d <= 5; d++) {
    const dd = `2026-04-0${d}`;
    a.add(WATCH, `${dd} 08:00:00 ${Z}`, `${dd} 08:10:00 ${Z}`, 5000);
    a.add(PHONE, `${dd} 08:00:00 ${Z}`, `${dd} 08:10:00 ${Z}`, 4800);
  }
  const res = a.result();
  const fit = fitMethods(res, ['01', '02', '03'].map(d => ({ date: `2026-04-${d}`, health: 5000 })));
  assert.strictEqual(fit[0].meanPctError, 0);
  assert.ok(['minute', 'hour', 'max'].includes(fit[0].method));
  assert.strictEqual(fit.find(f => f.method === 'raw')!.meanPctError, 96, 'raw doubles it');
  assert.strictEqual(fit[0].matched, 3);
  const p = previewOf(res.methods.minute);
  assert.deepStrictEqual([p.count, p.first, p.last, p.average], [5, '2026-04-01', '2026-04-05', 5000]);
  assert.strictEqual(previewOf([]).count, 0);
}
zipTests.then(() => console.log('health tests passed'), e => { console.error(e); process.exit(1); });
