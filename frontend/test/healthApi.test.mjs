// Step-sync API: validation, key check and upsert (with a fake database; no network).
import assert from 'node:assert';
import { validateDays, hashKey, findKey, saveDays, latestAllowedDate, LIMITS } from '../api/_lib/healthSteps.js';

const now = new Date('2026-12-08T10:00:00Z');
const ok = (days, max = 400) => validateDays({ days }, max, now);

// validation
assert.deepStrictEqual(ok([{ date: '2026-12-07', steps: 8123 }]).rows, [{ date: '2026-12-07', steps: 8123 }]);
assert.strictEqual(latestAllowedDate(now), '2026-12-09');
assert.ok(ok([{ date: '2026-12-09', steps: 1 }]).rows, 'tomorrow UTC is allowed (timezones ahead of UTC)');
assert.match(ok([{ date: '2026-12-10', steps: 1 }]).error, /future/);
assert.match(ok([{ date: '2026-02-30', steps: 1 }]).error, /real date/);
assert.match(ok([{ date: '07-12-2026', steps: 1 }]).error, /real date/);
assert.match(ok([{ date: '1999-12-31', steps: 1 }]).error, /real date/);
assert.match(ok([{ date: '2026-12-07', steps: -1 }]).error, /between/);
assert.match(ok([{ date: '2026-12-07', steps: 200001 }]).error, /between/);
assert.ok(ok([{ date: '2026-12-07', steps: 0 }]).rows && ok([{ date: '2026-12-07', steps: 200000 }]).rows);
assert.match(ok([{ date: '2026-12-07', steps: 'lots' }]).error, /number/);
assert.match(ok([{ date: '2026-12-07', steps: null }]).error, /number/);
assert.match(ok([{ date: '2026-12-07', steps: NaN }]).error, /number/);
assert.deepStrictEqual(ok([{ date: '2026-12-07', steps: '8123.6' }]).rows, [{ date: '2026-12-07', steps: 8124 }], 'text numbers from Shortcuts, rounded');
assert.deepStrictEqual(ok([{ date: '2026-12-07', steps: 8123.4 }]).rows[0].steps, 8123);
assert.match(ok([]).error, /No days/);
assert.match(validateDays({}, 400, now).error, /days/);
assert.match(validateDays(null, 400, now).error, /days/);
assert.match(ok([null]).error, /object/);
assert.match(ok(Array.from({ length: 401 }, (_, i) => ({ date: '2026-12-01', steps: i })), LIMITS.steps).error, /Too many/);
assert.ok(ok(Array.from({ length: 400 }, () => ({ date: '2026-12-01', steps: 5 })), LIMITS.steps).rows);
assert.strictEqual(LIMITS.import, 5000);
// the newest (last) value for a date wins, within one request
assert.deepStrictEqual(ok([{ date: '2026-12-07', steps: 100 }, { date: '2026-12-06', steps: 5 }, { date: '2026-12-07', steps: 900 }]).rows,
  [{ date: '2026-12-07', steps: 900 }, { date: '2026-12-06', steps: 5 }]);
// error text never contains the values
assert.ok(!JSON.stringify(ok([{ date: '2026-12-07', steps: 987654 }])).includes('987654'));

// fake database
function fakeDb(keys = []) {
  const upserts = [];
  return {
    upserts,
    from: table => ({
      select: () => ({ eq: (_c, hash) => ({ maybeSingle: async () => ({ data: keys.find(k => k.key_hash === hash) ?? null, error: null }) }) }),
      upsert: async (rows, opts) => { upserts.push({ table, rows, opts }); return { error: null }; },
    }),
  };
}
const KEY = 'dah_' + 'A'.repeat(43);
const row = { id: 'k1', user_id: 'u1', key_hash: hashKey(KEY), revoked_at: null };

// key check
assert.strictEqual(hashKey(KEY).length, 64);
assert.strictEqual((await findKey(`Bearer ${KEY}`, fakeDb([row])))?.user_id, 'u1');
assert.strictEqual(await findKey(undefined, fakeDb([row])), null);
assert.strictEqual(await findKey('Bearer nope', fakeDb([row])), null);
assert.strictEqual(await findKey(`Bearer ${KEY}x`, fakeDb([row])), null);
assert.strictEqual(await findKey(`Bearer dah_${'B'.repeat(43)}`, fakeDb([row])), null, 'unknown key');
assert.strictEqual(await findKey(`Bearer ${KEY}`, fakeDb([{ ...row, revoked_at: '2026-12-01T00:00:00Z' }])), null, 'revoked key');

// upsert: own user, conflict on (user, date), source and a timestamp
const db = fakeDb();
assert.strictEqual(await saveDays('u1', [{ date: '2026-12-07', steps: 8000 }], 'shortcut', db), 1);
assert.deepStrictEqual(db.upserts[0].opts, { onConflict: 'user_id,date' });
assert.strictEqual(db.upserts[0].table, 'health_daily');
assert.deepStrictEqual({ ...db.upserts[0].rows[0], updated_at: 'x' }, { user_id: 'u1', date: '2026-12-07', steps: 8000, source: 'shortcut', updated_at: 'x' });
// big imports are saved in batches of 1000
const big = Array.from({ length: 2500 }, (_, i) => ({ date: '2020-01-01', steps: i }));
const db2 = fakeDb();
assert.strictEqual(await saveDays('u1', big, 'import', db2), 2500);
assert.deepStrictEqual(db2.upserts.map(u => u.rows.length), [1000, 1000, 500]);
// a database error becomes a generic error (no values)
await assert.rejects(saveDays('u1', [{ date: '2026-12-07', steps: 5 }], 'import', { from: () => ({ upsert: async () => ({ error: { message: 'boom 5' } }) }) }), /save failed/);

console.log('health api tests passed');
