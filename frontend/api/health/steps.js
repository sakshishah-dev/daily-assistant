// POST /api/health/steps — the iPhone Shortcut posts recent days of step totals.
// Auth: "Authorization: Bearer <personal key>" (made in Settings > Health). The key can ONLY do this one thing.
// Body: {"days":[{"date":"2026-12-07","steps":8123}, ...]} (up to 400 days). Returns counts only.
import { json, onlyPost, limited } from '../_lib/http.js';
import { admin } from '../_lib/supabaseAdmin.js';
import { validateDays, findKey, saveDays, LIMITS, MAX_BODY_BYTES } from '../_lib/healthSteps.js';

export default async function handler(req, res) {
  if (!onlyPost(req, res)) return;
  try {
    if (limited(`steps-ip:${req.headers['x-forwarded-for'] || ''}`, 60)) return json(res, 429, { error: 'Too many requests' });
    const key = await findKey(req.headers.authorization);
    if (!key) return json(res, 401, { error: 'Invalid or revoked key' });
    if (limited(`steps:${key.id}`, 20)) return json(res, 429, { error: 'Too many requests: try again in a minute' });
    if (Number(req.headers['content-length'] || 0) > MAX_BODY_BYTES.steps) return json(res, 413, { error: 'Request too large' });
    const v = validateDays(req.body, LIMITS.steps);
    if (v.error) return json(res, 400, { error: v.error });
    const saved = await saveDays(key.user_id, v.rows, 'shortcut');
    await admin().from('health_keys').update({ last_used_at: new Date().toISOString() }).eq('id', key.id);
    return json(res, 200, { ok: true, saved });
  } catch (e) {
    console.error('[health/steps]', e.message);          // message only: never values
    return json(res, 500, { error: 'Request failed' });
  }
}
