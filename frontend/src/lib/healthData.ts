/**
 * Loads the user's steps, goals and Shortcut keys for the Health screens.
 *  - Real accounts: reads their own rows with the normal signed-in client (row-level security). Writes of steps happen only on
 *    our API (Shortcut key or history import); goals and keys are managed here.
 *  - Demo: generated sample data, nothing leaves the browser (isDemo()).
 * Values are kept in memory only (not in localStorage), and never logged or sent in error reports.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { isDemo, demoGet, demoSet, DemoOnly } from './demo';
import { useAuth } from '../context/AuthContext';
import { getTodayIST } from '../utils/dateHelpers';
import { addDays, weekdayOf, type Goal, type StepDays } from './health';
import { getHealthStore, setHealthStore, type HealthState } from './healthStore';

const EMPTY: HealthState = { loaded: false, error: null, days: {}, goals: [], keys: [], lastShortcutAt: null };

/** Sample steps for the demo: about two years, deterministic, with a weekend dip and a few quiet days. */
export function demoSteps(today: string): StepDays {
  const out: StepDays = {};
  const roll = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h % 1000) / 1000; };
  for (let i = 760; i >= 1; i--) {
    const d = addDays(today, -i);
    const r = roll(d);
    if (r < 0.04) continue;                                   // a few days with no data
    const wd = weekdayOf(d);
    const season = 1 + 0.12 * Math.sin((Number(d.slice(5, 7)) / 12) * Math.PI * 2);
    const base = (wd >= 5 ? 8200 : wd === 2 ? 12800 : 10400) * season * (i < 300 ? 1.08 : 1);
    out[d] = Math.round(base * (0.55 + roll(d + 'x') * 0.9));
  }
  out[today] = Math.round(4200 + roll(today) * 3500);
  return out;
}

async function loadAll(uid: string): Promise<HealthState> {
  if (isDemo()) {
    return { ...EMPTY, loaded: true, days: demoSteps(getTodayIST()), goals: demoGet<Goal[]>('health_goals', []) };
  }
  const days: StepDays = {};
  let lastShortcutAt: string | null = null;
  for (let from = 0; ; from += 1000) {                               // the server returns at most 1000 rows at a time
    const { data, error } = await supabase.from('health_daily').select('date, steps, source, updated_at')
      .eq('user_id', uid).order('date', { ascending: true }).range(from, from + 999);
    if (error) throw new Error('Could not load your steps');
    for (const r of data ?? []) {
      days[r.date as string] = r.steps as number;
      if (r.source === 'shortcut' && (!lastShortcutAt || (r.updated_at as string) > lastShortcutAt)) lastShortcutAt = r.updated_at as string;
    }
    if ((data?.length ?? 0) < 1000) break;
  }
  const [g, k] = await Promise.all([
    supabase.from('health_goals').select('from_date, steps_goal').eq('user_id', uid).order('from_date'),
    supabase.from('health_keys').select('id, label, created_at, last_used_at, revoked_at').eq('user_id', uid).order('created_at', { ascending: false }),
  ]);
  if (g.error || k.error) throw new Error('Could not load your step settings');
  return {
    loaded: true, error: null, days, lastShortcutAt,
    goals: (g.data ?? []).map(r => ({ from: r.from_date as string, steps: r.steps_goal as number })),
    keys: (k.data ?? []).map(r => ({ id: r.id as string, label: r.label as string, createdAt: r.created_at as string, lastUsedAt: r.last_used_at as string | null, revokedAt: r.revoked_at as string | null })),
  };
}

export function useHealth() {
  const { user } = useAuth();
  const uid = user?.id ?? '';
  const [state, setState] = useState<HealthState>(() => getHealthStore(uid) ?? EMPTY);
  const today = getTodayIST();

  const reload = useCallback(async () => {
    if (!uid) return;
    try {
      const s = await loadAll(uid);
      setHealthStore(uid, s); setState(s);
    } catch (e) {
      // Keep whatever we already show; only say so when there is nothing to show.
      setState(prev => (prev.loaded ? prev : { ...EMPTY, loaded: true, error: (e as Error).message }));
    }
  }, [uid]);

  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {                                                   // fresh numbers whenever the app is reopened
    const onVis = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [reload]);

  const setGoal = useCallback(async (from: string, steps: number) => {
    if (isDemo()) {
      const next = [...state.goals.filter(g => g.from !== from), { from, steps }].sort((a, b) => a.from.localeCompare(b.from));
      demoSet('health_goals', next); setState(s => ({ ...s, goals: next })); return;
    }
    const { error } = await supabase.from('health_goals').upsert({ user_id: uid, from_date: from, steps_goal: steps }, { onConflict: 'user_id,from_date' });
    if (error) throw new Error('Could not save the goal');
    await reload();
  }, [uid, reload, state.goals]);

  const removeGoal = useCallback(async (from: string) => {
    if (isDemo()) {
      const next = state.goals.filter(g => g.from !== from);
      demoSet('health_goals', next); setState(s => ({ ...s, goals: next })); return;
    }
    const { error } = await supabase.from('health_goals').delete().eq('user_id', uid).eq('from_date', from);
    if (error) throw new Error('Could not remove the goal');
    await reload();
  }, [uid, reload, state.goals]);

  const createKey = useCallback(async (label: string): Promise<string> => {
    if (isDemo()) throw new DemoOnly('Creating a key');
    const key = newKey();
    const { error } = await supabase.from('health_keys').insert({ user_id: uid, key_hash: await sha256Hex(key), label });
    if (error) throw new Error(/TOO_MANY_KEYS/.test(error.message) ? 'TOO_MANY_KEYS' : 'Could not create the key');
    await reload();
    return key;                                                       // shown once by the caller; only its hash is stored
  }, [uid, reload]);

  const revokeKey = useCallback(async (id: string) => {
    if (isDemo()) throw new DemoOnly('Revoking a key');
    const { error } = await supabase.from('health_keys').update({ revoked_at: new Date().toISOString() }).eq('user_id', uid).eq('id', id);
    if (error) throw new Error('Could not revoke the key');
    await reload();
  }, [uid, reload]);

  const deleteAllSteps = useCallback(async () => {
    if (isDemo()) throw new DemoOnly('Deleting step data');
    const { error } = await supabase.from('health_daily').delete().eq('user_id', uid);
    if (error) throw new Error('Could not delete');
    await reload();
  }, [uid, reload]);

  return { ...state, today, reload, setGoal, removeGoal, createKey, revokeKey, deleteAllSteps, hasActiveKey: state.keys.some(k => !k.revokedAt) };
}

// ── keys ────────────────────────────────────────────────────────────────────────
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** "dah_" + 43 random characters (256 bits). Made here on the phone; the server only ever sees its hash. */
export const newKey = () => `dah_${b64url(crypto.getRandomValues(new Uint8Array(32)))}`;
export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Everything the Health tab stores, for "Export my data" (key hashes are left out; they are useless without the key). */
export async function fetchHealthExport() {
  const steps: { date: string; steps: number; source: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase.from('health_daily').select('date, steps, source').order('date').range(from, from + 999);
    steps.push(...((data ?? []) as typeof steps));
    if ((data?.length ?? 0) < 1000) break;
  }
  const [g, k] = await Promise.all([
    supabase.from('health_goals').select('from_date, steps_goal').order('from_date'),
    supabase.from('health_keys').select('label, created_at, last_used_at, revoked_at'),
  ]);
  return { steps, goals: g.data ?? [], keys: k.data ?? [] };
}
