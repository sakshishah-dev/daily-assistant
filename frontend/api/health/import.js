// POST /api/health/import — history import from the Apple Health export (parsed on the phone; only daily totals arrive here).
// Auth: the signed-in user's normal session token. Body: {"days":[{"date","steps"}, ...]} (up to 5000 days).
import { json, onlyPost, requireUser, limited } from '../_lib/http.js';
import { validateDays, saveDays, LIMITS, MAX_BODY_BYTES } from '../_lib/healthSteps.js';

export default async function handler(req, res) {
  if (!onlyPost(req, res)) return;
  try {
    const user = await requireUser(req, res);
    if (!user) return;
    if (limited(`import:${user.id}`, 10)) return json(res, 429, { error: 'Too many requests: try again in a minute' });
    if (Number(req.headers['content-length'] || 0) > MAX_BODY_BYTES.import) return json(res, 413, { error: 'Request too large' });
    const v = validateDays(req.body, LIMITS.import);
    if (v.error) return json(res, 400, { error: v.error });
    const saved = await saveDays(user.id, v.rows, 'import');
    return json(res, 200, { ok: true, saved });
  } catch (e) {
    console.error('[health/import]', e.message);
    return json(res, 500, { error: 'Request failed' });
  }
}
