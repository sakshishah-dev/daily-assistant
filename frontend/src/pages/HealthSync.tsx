import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Copy, KeyRound, Trash2, TriangleAlert, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { useHealth } from '../lib/healthData';
import { daysSinceData, STALE_AFTER_DAYS } from '../lib/health';
import { dayFull } from '../lib/healthFormat';
import { isDemo, DemoOnly } from '../lib/demo';
import { confirmDialog } from '../components/ui/ConfirmDialog';
import { Skeleton } from '../components/ui/Skeleton';
import { t, timeOf } from '../lib/i18n';

const copy = async (text: string) => {
  try { await navigator.clipboard.writeText(text); toast.success(t('Copied'), { id: 'copied' }); }
  catch { toast.error(t('Could not copy. Press and hold the text to copy it.')); }
};

/** Settings > Health: personal keys for the iPhone Shortcut, last sync, history import and deleting step data. */
export default function HealthSync() {
  const navigate = useNavigate();
  const h = useHealth();
  const [fresh, setFresh] = useState<string | null>(null);     // a new key, shown once and only on this screen
  const [busy, setBusy] = useState(false);
  const since = daysSinceData(h.days, h.today);
  const stale = h.hasActiveKey && since !== null && since >= STALE_AFTER_DAYS;
  const active = h.keys.filter(k => !k.revokedAt);
  const url = `${window.location.origin}/api/health/steps`;
  const istDate = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const when = (iso: string) => `${dayFull(istDate(iso))}, ${timeOf(new Date(iso), 'Asia/Kolkata')}`;

  const create = async () => {
    if (isDemo()) { toast.error(new DemoOnly('Creating a key').message); return; }
    setBusy(true);
    try { setFresh(await h.createKey('iPhone Shortcut')); }
    catch (e) { toast.error((e as Error).message === 'TOO_MANY_KEYS' ? t('You already have 5 active keys. Revoke one first.') : t('Could not create the key')); }
    finally { setBusy(false); }
  };
  const revoke = async (id: string) => {
    if (isDemo()) { toast.error(new DemoOnly('Revoking a key').message); return; }
    if (!await confirmDialog({ title: t('Revoke this key?'), message: t('The Shortcut that uses it will stop working. Your saved steps stay.'), confirmText: t('Revoke'), tone: 'danger' })) return;
    try { await h.revokeKey(id); setFresh(null); toast.success(t('Key revoked')); } catch { toast.error(t('Could not revoke the key')); }
  };
  const wipe = async () => {
    if (isDemo()) { toast.error(new DemoOnly('Deleting step data').message); return; }
    if (!await confirmDialog({ title: t('Delete all step data?'), message: t('This removes every saved day of steps from your account. Goals and keys stay. You can import again later.'), confirmText: t('Delete steps'), tone: 'danger', requireText: 'DELETE' })) return;
    try { await h.deleteAllSteps(); toast.success(t('Step data deleted')); } catch { toast.error(t('Could not delete')); }
  };

  return (
    <div className="page pt-4">
      <div className="page-header">
        <button onClick={() => navigate(-1)} className="btn-icon" aria-label={t('Back')}><ArrowLeft size={20} /></button>
        <h1 className="page-title">{t('Steps sync and import')}</h1>
      </div>
      {!h.loaded ? <div role="status" aria-label={t('Loading')} className="space-y-3"><Skeleton className="h-24 rounded-2xl" /><Skeleton className="h-40 rounded-2xl" /></div> : (
        <>
          {stale && (
            <div className="card p-4 mb-4 flex items-start gap-3 border-saffron-400/60">
              <TriangleAlert size={18} className="text-saffron-600 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-gray-700 dark:text-gray-200">{t('No steps have arrived for {n} days. Open the Shortcut on your iPhone once. It sends the last 7 days, so missed days are filled in.', { n: since ?? 0 })}</p>
            </div>
          )}

          <div className="card p-4 mb-4">
            <p className="section-label mb-2">{t('Last synced')}</p>
            <p className="text-sm text-gray-800 dark:text-gray-100">{h.lastShortcutAt ? when(h.lastShortcutAt) : t('Never')}</p>
            <p className="text-xs text-gray-400 mt-1">{since === null ? t('No steps saved yet.') : t('Newest day with steps: {date}', { date: dayFull(Object.keys(h.days).sort().pop()!) })}</p>
          </div>

          <div className="card p-4 mb-4">
            <p className="section-label mb-2">{t('Shortcut key')}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">{t('A key lets your iPhone Shortcut send step totals here. It can do nothing else. Only a scrambled copy is kept, so the key is shown once.')}</p>
            {fresh && (
              <div className="rounded-xl bg-brand-50 dark:bg-white/[0.06] p-3 mb-3">
                <p className="text-xs font-semibold text-brand-700 dark:text-brand-300 mb-1">{t('Copy this key now. It will not be shown again.')}</p>
                <p className="font-mono text-xs break-all text-gray-900 dark:text-white select-all mb-2">{fresh}</p>
                <button onClick={() => copy(fresh)} className="btn-primary w-full"><Copy size={16} /> {t('Copy key')}</button>
              </div>
            )}
            {active.map(k => (
              <div key={k.id} className="flex items-center gap-3 py-2 border-t border-gray-100 dark:border-[#2C2C2E]">
                <KeyRound size={16} className="text-gray-400 flex-shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm text-gray-800 dark:text-gray-100 break-words">{k.label}</span>
                  <span className="block text-xs text-gray-400 break-words">{t('Made {date}', { date: dayFull(istDate(k.createdAt)) })}{k.lastUsedAt ? `. ${t('Last used {date}', { date: when(k.lastUsedAt) })}` : `. ${t('Not used yet')}`}</span>
                </span>
                <button onClick={() => revoke(k.id)} className="btn-icon w-8 h-8" aria-label={t('Revoke')}><Trash2 size={15} /></button>
              </div>
            ))}
            <button onClick={create} disabled={busy} className="btn-secondary w-full mt-3 disabled:opacity-50"><KeyRound size={16} /> {t('Create a key')}</button>
          </div>

          <div className="card p-4 mb-4">
            <p className="section-label mb-2">{t('Shortcut address')}</p>
            <p className="font-mono text-xs break-all text-gray-800 dark:text-gray-100 mb-2">{url}</p>
            <button onClick={() => copy(url)} className="btn-secondary w-full"><Copy size={16} /> {t('Copy address')}</button>
            <ol className="list-decimal pl-5 mt-4 space-y-1.5 text-xs text-gray-600 dark:text-gray-300">
              <li>{t('In Shortcuts, find your Steps for the last 7 days, group them by day and add them up.')}</li>
              <li>{t('Send them with "Get Contents of URL": method POST, header Authorization with the word Bearer, a space and your key, and a JSON body with days.')}</li>
              <li>{t('Run it when your phone is unlocked, for example when an alarm is stopped. The Health app cannot be read while the phone is locked.')}</li>
              <li>{t('Compare one day with the Health app. If the Shortcut shows more steps, limit it to one source (your Watch, or your iPhone if you have no Watch).')}</li>
            </ol>
            <p className="text-xs text-gray-400 mt-3">{t('Full step-by-step guide: docs/HEALTH-SHORTCUT.md in the project on GitHub.')}</p>
          </div>

          <Link to="/health/import" className="card p-4 mb-4 flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-brand-50 dark:bg-white/[0.06] flex items-center justify-center flex-shrink-0"><Upload size={18} className="text-brand-600 dark:text-brand-400" /></span>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold text-gray-900 dark:text-white">{t('Import my history')}</span>
              <span className="block text-xs text-gray-400">{t('From the Apple Health export file. It is read on your phone.')}</span>
            </span>
            <span className="text-gray-300">›</span>
          </Link>

          <button onClick={wipe} className="w-full flex items-center gap-3 p-3 rounded-xl bg-red-50 dark:bg-red-900/10 active:opacity-70 text-left">
            <Trash2 size={18} className="text-red-500 flex-shrink-0" />
            <span>
              <span className="block text-sm font-medium text-red-600">{t('Delete all step data')}</span>
              <span className="block text-xs text-gray-400">{t('Removes the saved days of steps from your account')}</span>
            </span>
          </button>
        </>
      )}
    </div>
  );
}
