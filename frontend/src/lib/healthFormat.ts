// Number and date wording for the Health screens (Indian grouping, full month names in Hindi and Gujarati).
import { locale, shortMonth } from './i18n';

export const num = (n: number) => Math.round(n).toLocaleString(locale());
export const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '-' : '') + num(Math.abs(n));
export const signedPct = (p: number | null) => (p === null ? '' : (p > 0 ? '+' : p < 0 ? '-' : '') + Math.abs(p) + '%');
const at = (d: string) => new Date(d + 'T00:00:00Z');
/** "8 Dec" (English) / "8 दिसंबर" (Hindi, Gujarati: full month name). */
export const dayMonth = (d: string) => at(d).toLocaleDateString(locale(), { day: 'numeric', month: shortMonth(), timeZone: 'UTC' });
/** "Tue, 8 Dec" */
export const dayLong = (d: string) => at(d).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: shortMonth(), timeZone: 'UTC' });
export const dayFull = (d: string) => at(d).toLocaleDateString(locale(), { day: 'numeric', month: shortMonth(), year: 'numeric', timeZone: 'UTC' });
export const monthName = (y: number, m: number) => new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(locale(), { month: 'long', timeZone: 'UTC' });
export const monthYear = (y: number, m: number) => new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });
/** Tiny chart label for a month: 3 letters in English, the month number in Hindi/Gujarati (their names are long). */
export const monthTick = (m: number) => (shortMonth() === 'short' ? new Date(Date.UTC(2024, m - 1, 1)).toLocaleDateString(locale(), { month: 'short', timeZone: 'UTC' }) : String(m));
export const weekdayShort = (i: number) => new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale(), { weekday: 'short', timeZone: 'UTC' });   // 2024-01-01 is a Monday
export const weekdayNarrow = (i: number) => new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale(), { weekday: 'narrow', timeZone: 'UTC' });
