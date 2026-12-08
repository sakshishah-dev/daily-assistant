/**
 * Apple Health history import: reads daily step totals out of the "Export All Health Data" file ON THE PHONE.
 * The raw file never leaves the device; only the daily totals are uploaded (see pages/HealthImport.tsx).
 *
 * Pure module (no React, no DOM beyond web-standard streams) so it runs in a Web Worker and in Node tests.
 *
 * Why not just add up the records? iPhone, Apple Watch (and sometimes other apps) record the SAME walking, so a plain sum
 * overcounts. Apple's own daily total picks one source per stretch of time (Watch first, then iPhone). We do the same:
 *
 *   minute  (default)  Every record is spread over the minutes it covers. For each minute we use the highest-priority source
 *                      that has steps in that minute (Watch, then iPhone, then others; the same rank takes the larger value).
 *                      So a Watch worn for part of the day and an iPhone carried the rest are combined without double counting.
 *   hour               Same idea, one hour at a time: for each hour, the highest-priority source that has steps in it.
 *   max                For each hour, the busiest single source.
 *   raw                Plain sum of everything (only for comparison: this overcounts).
 *
 * All four are computed from one pass over the file. The import screen asks for the numbers from the Health app on a few days
 * and picks the method that matches best, so nothing has to be guessed.
 *
 * Time zones: every record carries its own offset ("2024-03-01 08:15:23 +0530"). Minutes are placed by that local wall clock, so a
 * walk at 7 pm in London counts for that London date. A record that crosses midnight is split between the two dates by minute.
 */
export type Method = 'minute' | 'hour' | 'max' | 'raw';
export const METHODS: Method[] = ['minute', 'hour', 'max', 'raw'];
export type DayTotals = [string, number][];                       // [ 'YYYY-MM-DD', steps ]
export interface ImportResult {
  methods: Record<Method, DayTotals>;
  sources: { name: string; records: number; steps: number }[];   // per source, before de-duplication
  records: number;                                                // step records read
  skipped: number;                                                // records that could not be understood
}

const MAX_SPAN_MIN = 3 * 1440;       // a single record longer than 3 days is junk: counted at its start only
const MIN_DATE = '2000-01-01';

// ── date helpers (no Date objects in the hot loop) ──────────────────────────────
const dayNumber = (y: number, m: number, d: number) => {            // days since 1970-01-01 (civil-from-days inverse)
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400), yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
};
const dateOfDay = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10);

/** "2024-03-01 08:15:23 +0530" -> wall-clock minute index (days*1440 + minute of day) and the UTC offset in minutes. */
function parseStamp(s: string): { wall: number; sec: number; offset: number } | null {
  if (s.length < 19) return null;
  const y = +s.slice(0, 4), mo = +s.slice(5, 7), d = +s.slice(8, 10), h = +s.slice(11, 13), mi = +s.slice(14, 16), se = +s.slice(17, 19);
  if (!(y >= 1990 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h <= 24 && mi <= 59)) return null;
  let offset = 0;
  const z = s.slice(19).trim();
  if (z.length >= 5 && (z[0] === '+' || z[0] === '-')) offset = (z[0] === '-' ? -1 : 1) * (+z.slice(1, 3) * 60 + +z.slice(3, 5));
  const wall = dayNumber(y, mo, d) * 1440 + h * 60 + mi;
  return { wall, sec: se, offset };
}

const rankOf = (name: string) => (/watch/i.test(name) ? 0 : /iphone|ipad|phone/i.test(name) ? 1 : 2);

// ── accumulator ─────────────────────────────────────────────────────────────────
export class StepAccumulator {
  /** dayIndex -> source -> steps per minute of that local day */
  private days = new Map<number, Map<string, Uint16Array>>();
  private stats = new Map<string, { records: number; steps: number }>();
  records = 0;
  skipped = 0;

  /** Add one record: timestamps in Health's export format, value = step count. */
  add(source: string, startDate: string, endDate: string, value: number) {
    const a = parseStamp(startDate), b = parseStamp(endDate);
    const count = Math.round(value);
    if (!a || !(count > 0) || !Number.isFinite(count)) { this.skipped++; return; }
    // Duration from absolute time, so a record that crosses a time-zone change is not stretched.
    const durSec = b ? (b.wall - b.offset) * 60 + b.sec - ((a.wall - a.offset) * 60 + a.sec) : 0;
    let n = durSec > 0 ? Math.ceil(durSec / 60) : 1;
    if (n > MAX_SPAN_MIN) n = 1;
    this.records++;
    const st = this.stats.get(source) ?? { records: 0, steps: 0 };
    st.records++; st.steps += count; this.stats.set(source, st);

    const base = Math.floor(count / n), rem = count % n;
    for (let i = 0; i < n; i++) {
      const v = base + (i < rem ? 1 : 0);
      if (v === 0) continue;
      const wall = a.wall + i, day = Math.floor(wall / 1440);
      let bySource = this.days.get(day);
      if (!bySource) { bySource = new Map(); this.days.set(day, bySource); }
      let arr = bySource.get(source);
      if (!arr) { arr = new Uint16Array(1440); bySource.set(source, arr); }
      const idx = wall - day * 1440;
      arr[idx] = Math.min(65535, arr[idx] + v);
    }
  }

  /** Daily totals for one method (days with 0 steps are left out). */
  totals(method: Method): DayTotals {
    const out: DayTotals = [];
    for (const day of [...this.days.keys()].sort((x, y) => x - y)) {
      const date = dateOfDay(day);
      if (date < MIN_DATE) continue;
      const total = this.dayTotal(this.days.get(day)!, method);
      if (total > 0) out.push([date, total]);
    }
    return out;
  }

  private dayTotal(bySource: Map<string, Uint16Array>, method: Method): number {
    const list = [...bySource].map(([name, arr]) => ({ rank: rankOf(name), arr }));
    let total = 0;
    if (method === 'raw') { for (const { arr } of list) for (let i = 0; i < 1440; i++) total += arr[i]; return total; }
    const ranks = [...new Set(list.map(l => l.rank))].sort((x, y) => x - y);
    if (method === 'minute') {
      for (let i = 0; i < 1440; i++) {
        for (const r of ranks) {
          let v = 0;
          for (const l of list) if (l.rank === r && l.arr[i] > v) v = l.arr[i];
          if (v > 0) { total += v; break; }
        }
      }
      return total;
    }
    for (let h = 0; h < 24; h++) {                                  // hourly methods
      const per = list.map(l => { let s = 0; for (let i = h * 60; i < h * 60 + 60; i++) s += l.arr[i]; return { rank: l.rank, s }; });
      if (method === 'max') { let best = 0; for (const p of per) if (p.s > best) best = p.s; total += best; continue; }
      for (const r of ranks) {
        let v = 0;
        for (const p of per) if (p.rank === r && p.s > v) v = p.s;
        if (v > 0) { total += v; break; }
      }
    }
    return total;
  }

  result(): ImportResult {
    const methods = {} as Record<Method, DayTotals>;
    for (const m of METHODS) methods[m] = this.totals(m);
    const sources = [...this.stats].map(([name, s]) => ({ name, ...s })).sort((x, y) => y.steps - x.steps);
    return { methods, sources, records: this.records, skipped: this.skipped };
  }
}

// ── XML scanning ────────────────────────────────────────────────────────────────
const MARK = '<Record type="HKQuantityTypeIdentifierStepCount"';
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) => (s.indexOf('&') < 0 ? s : s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (m, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e] ?? m)));
const attr = (tag: string, name: string): string | null => {
  const k = ` ${name}="`; const i = tag.indexOf(k);
  if (i < 0) return null;
  const s = i + k.length, e = tag.indexOf('"', s);
  return e < 0 ? null : tag.slice(s, e);
};

/** Feed text chunks in any size; calls onRecord for every step record. Keeps only a small tail between chunks. */
export function createScanner(onRecord: (source: string, start: string, end: string, value: number) => void, onBad: () => void = () => {}) {
  let buf = '';
  return {
    push(chunk: string) {
      buf += chunk;
      let pos = 0;
      for (;;) {
        const i = buf.indexOf(MARK, pos);
        if (i < 0) { pos = Math.max(pos, buf.length - MARK.length); break; }
        const end = buf.indexOf('>', i);
        if (end < 0) { pos = i; break; }                            // tag not complete yet: wait for more text
        const tag = buf.slice(i, end + 1);
        const start = attr(tag, 'startDate'), stop = attr(tag, 'endDate'), val = attr(tag, 'value');
        if (start && stop && val !== null && Number.isFinite(Number(val))) onRecord(decode(attr(tag, 'sourceName') ?? 'Unknown'), start, stop, Number(val));
        else onBad();
        pos = end + 1;
      }
      buf = buf.slice(pos);
    },
  };
}

// ── zip reading (central directory, so it works whatever the zip tool wrote) ─────
export interface ExportSource { stream: ReadableStream<Uint8Array>; size: number }

const u16 = (v: DataView, o: number) => v.getUint16(o, true);
const u32 = (v: DataView, o: number) => v.getUint32(o, true);
const u64 = (v: DataView, o: number) => Number(v.getBigUint64(o, true));
const bytes = async (b: Blob) => new DataView(await b.arrayBuffer());

/** Finds export.xml inside the zip and returns a stream of its text bytes (decompressed). Throws a plain-language Error. */
export async function openExport(file: Blob & { name?: string }): Promise<ExportSource> {
  if (/\.xml$/i.test(file.name ?? '')) return { stream: file.stream() as ReadableStream<Uint8Array>, size: file.size };

  const tailLen = Math.min(file.size, 65557);
  const tail = await bytes(file.slice(file.size - tailLen));
  let e = -1;
  for (let i = tailLen - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('NOT_ZIP');
  let entries = u16(tail, e + 10), cdSize = u32(tail, e + 12), cdOffset = u32(tail, e + 16);
  if (cdOffset === 0xffffffff || entries === 0xffff || cdSize === 0xffffffff) {                     // zip64
    if (e < 20 || u32(tail, e - 20) !== 0x07064b50) throw new Error('NOT_ZIP');
    const z64 = await bytes(file.slice(u64(tail, e - 20 + 8), u64(tail, e - 20 + 8) + 56));
    if (u32(z64, 0) !== 0x06064b50) throw new Error('NOT_ZIP');
    entries = u64(z64, 32); cdSize = u64(z64, 40); cdOffset = u64(z64, 48);
  }
  const cdBlob = file.slice(cdOffset, cdOffset + cdSize);
  const cd = new DataView(await cdBlob.arrayBuffer());
  const names = new TextDecoder();
  let found: { method: number; comp: number; size: number; offset: number } | null = null;
  let p = 0;
  for (let n = 0; n < entries && p + 46 <= cd.byteLength; n++) {
    if (u32(cd, p) !== 0x02014b50) break;
    const method = u16(cd, p + 10), nameLen = u16(cd, p + 28), extraLen = u16(cd, p + 30), commentLen = u16(cd, p + 32);
    let comp = u32(cd, p + 20), size = u32(cd, p + 24), offset = u32(cd, p + 42);
    const name = names.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    if (/(^|\/)export\.xml$/.test(name)) {
      if (size === 0xffffffff || comp === 0xffffffff || offset === 0xffffffff) {                    // zip64 extra field
        let x = p + 46 + nameLen; const xEnd = x + extraLen;
        while (x + 4 <= xEnd) {
          const id = u16(cd, x), len = u16(cd, x + 2); let q = x + 4;
          if (id === 0x0001) {
            if (size === 0xffffffff) { size = u64(cd, q); q += 8; }
            if (comp === 0xffffffff) { comp = u64(cd, q); q += 8; }
            if (offset === 0xffffffff) { offset = u64(cd, q); }
          }
          x += 4 + len;
        }
      }
      found = { method, comp, size, offset };
      break;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  if (!found) throw new Error('NO_EXPORT_XML');
  const local = await bytes(file.slice(found.offset, found.offset + 30));
  if (u32(local, 0) !== 0x04034b50) throw new Error('NOT_ZIP');
  const start = found.offset + 30 + u16(local, 26) + u16(local, 28);
  const data = file.slice(start, start + found.comp).stream() as ReadableStream<Uint8Array>;
  if (found.method === 0) return { stream: data, size: found.size };
  if (found.method !== 8) throw new Error('UNSUPPORTED_ZIP');
  if (typeof DecompressionStream === 'undefined') throw new Error('NO_DECOMPRESSION');
  return { stream: data.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>), size: found.size };
}

/** Reads the whole export through the scanner, reporting progress 0..1. */
export async function importFile(file: Blob & { name?: string }, onProgress: (fraction: number) => void, shouldStop: () => boolean = () => false): Promise<ImportResult> {
  const src = await openExport(file);
  const acc = new StepAccumulator();
  let bad = 0;
  const scan = createScanner((s, a, b, v) => acc.add(s, a, b, v), () => { bad++; });
  const reader = src.stream.getReader();
  const dec = new TextDecoder('utf-8');
  let read = 0, lastReport = 0;
  for (;;) {
    if (shouldStop()) { await reader.cancel(); throw new Error('CANCELLED'); }
    const { done, value } = await reader.read();
    if (done) break;
    read += value.byteLength;
    scan.push(dec.decode(value, { stream: true }));
    if (read - lastReport > 4_000_000) { lastReport = read; onProgress(Math.min(0.99, read / Math.max(1, src.size))); }
  }
  scan.push(dec.decode());
  onProgress(1);
  const r = acc.result();
  r.skipped += bad;
  return r;
}

// ── checking against the Health app ─────────────────────────────────────────────
export interface CheckRow { date: string; health: number }
export interface MethodFit { method: Method; meanPctError: number; worstPctError: number; matched: number }
/** How closely each method matches numbers the user read from the Health app (days we have no total for count as 0). */
export function fitMethods(result: ImportResult, checks: CheckRow[]): MethodFit[] {
  const usable = checks.filter(c => c.health > 0);
  return METHODS.map(method => {
    const map = new Map(result.methods[method]);
    const errs = usable.map(c => Math.abs((map.get(c.date) ?? 0) - c.health) / c.health * 100);
    return {
      method, matched: errs.filter(e => e <= 5).length,
      meanPctError: errs.length ? errs.reduce((s, e) => s + e, 0) / errs.length : 0,
      worstPctError: errs.length ? Math.max(...errs) : 0,
    };
  }).sort((a, b) => a.meanPctError - b.meanPctError);
}

/** Preview numbers for the screen: how many days, first/last date, average and a few sample days. */
export function previewOf(days: DayTotals) {
  if (!days.length) return { count: 0, first: null as string | null, last: null as string | null, average: 0, samples: [] as DayTotals };
  const total = days.reduce((s, d) => s + d[1], 0);
  const pick = [0, Math.floor(days.length / 3), Math.floor((2 * days.length) / 3), days.length - 1];
  return { count: days.length, first: days[0][0], last: days[days.length - 1][0], average: Math.round(total / days.length), samples: [...new Set(pick)].map(i => days[i]) };
}
