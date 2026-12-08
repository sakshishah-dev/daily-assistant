// Validation and saving for daily step totals. Shared by POST /api/health/steps (Shortcut key) and /api/health/import (signed in).
// Never log step values and never put them in error text: health data stays private.
import { createHash, timingSafeEqual } from 'node:crypto';
import { admin } from './supabaseAdmin.js';

export const MAX_STEPS = 200000;
export const LIMITS = { steps: 400, import: 5000 };
export const MAX_BODY_BYTES = { steps: 64 * 1024, import: 512 * 1024 };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = s => {
  if (typeof s !== 'string' || !DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && s >= '2000-01-01';
};

/** Latest date a client may send: tomorrow in UTC covers every timezone ahead of UTC (India is +5:30). */
export const latestAllowedDate = (now = new Date()) => new Date(now.getTime() + 24 * 3600 * 1000).toISOString().slice(0, 10);

/**
 * Checks {days:[{date, steps}]} and returns clean rows, one per date (the LAST entry for a date wins).
 * Returns {error} with a plain message (never echoing values) or {rows}.
 */
export function validateDays(body, max, now = new Date()) {
  const days = body && typeof body === 'object' ? body.days : undefined;
  if (!Array.isArray(days)) return { error: 'Send {"days":[{"date":"YYYY-MM-DD","steps":1234}]}' };
  if (days.length === 0) return { error: 'No days sent' };
  if (days.length > max) return { error: `Too many days: at most ${max} per request` };
  const latest = latestAllowedDate(now);
  const byDate = new Map();
  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    if (!d || typeof d !== 'object') return { error: `Entry ${i + 1} is not an object` };
    if (!validDate(d.date)) return { error: `Entry ${i + 1}: date must be a real date like 2026-12-08` };
    if (d.date > latest) return { error: `Entry ${i + 1}: date is in the future` };
    // Shortcuts sometimes send numbers as text ("8123"): accept digits only, never other text.
    const raw = typeof d.steps === 'string' && /^\d{1,7}(\.\d+)?$/.test(d.steps.trim()) ? Number(d.steps) : d.steps;
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return { error: `Entry ${i + 1}: steps must be a number` };
    const steps = Math.round(raw);
    if (steps < 0 || steps > MAX_STEPS) return { error: `Entry ${i + 1}: steps must be between 0 and ${MAX_STEPS}` };
    byDate.set(d.date, steps);
  }
  return { rows: [...byDate].map(([date, steps]) => ({ date, steps })) };
}

export const hashKey = key => createHash('sha256').update(key).digest('hex');
export const KEY_PATTERN = /^dah_[A-Za-z0-9_-]{43}$/;

/** Finds the active key row for "Bearer <key>". Constant-time compare of the hashes. Returns the row or null. */
export async function findKey(authHeader, db = admin()) {
  const key = (authHeader || '').startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!KEY_PATTERN.test(key)) return null;
  const hash = hashKey(key);
  const { data, error } = await db.from('health_keys').select('id, user_id, key_hash, revoked_at').eq('key_hash', hash).maybeSingle();
  if (error) throw new Error('key lookup failed');
  if (!data || data.revoked_at) return null;
  const a = Buffer.from(hash), b = Buffer.from(String(data.key_hash));
  return a.length === b.length && timingSafeEqual(a, b) ? data : null;
}

/** Upserts rows for one user (the newest value for a date replaces the old one). Returns how many dates were saved. */
export async function saveDays(userId, rows, source, db = admin()) {
  const stamp = new Date().toISOString();
  const payload = rows.map(r => ({ user_id: userId, date: r.date, steps: r.steps, source, updated_at: stamp }));
  for (let i = 0; i < payload.length; i += 1000) {
    const { error } = await db.from('health_daily').upsert(payload.slice(i, i + 1000), { onConflict: 'user_id,date' });
    if (error) throw new Error('save failed');
  }
  return payload.length;
}
