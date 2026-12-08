import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useHealth } from '../lib/healthData';
import { goalOn } from '../lib/health';
import { num, dayFull } from '../lib/healthFormat';
import { confirmDialog } from '../components/ui/ConfirmDialog';
import { Skeleton } from '../components/ui/Skeleton';
import { t } from '../lib/i18n';

/** Step goal history: a new goal applies from a date onwards, so earlier months keep the goal they had. */
export default function HealthGoal() {
  const navigate = useNavigate();
  const h = useHealth();
  const [goal, setGoal] = useState('');
  const [from, setFrom] = useState(h.today);
  const [busy, setBusy] = useState(false);
  const current = goalOn(h.goals, h.today);
  const n = Number(goal);
  const valid = Number.isInteger(n) && n >= 1 && n <= 100000 && /^\d{4}-\d{2}-\d{2}$/.test(from) && from >= '2000-01-01';

  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try { await h.setGoal(from, n); toast.success(t('Goal saved'), { id: 'health-goal' }); setGoal(''); }
    catch { toast.error(t('Could not save the goal')); }
    finally { setBusy(false); }
  };
  const remove = async (date: string) => {
    if (!await confirmDialog({ title: t('Remove this goal?'), message: t('Days from {date} will use the goal before it.', { date: dayFull(date) }), confirmText: t('Remove'), tone: 'danger' })) return;
    try { await h.removeGoal(date); } catch { toast.error(t('Could not remove the goal')); }
  };

  return (
    <div className="page pt-4 pb-0">
      <div className="page-header">
        <button onClick={() => navigate(-1)} className="btn-icon" aria-label={t('Back')}><ArrowLeft size={20} /></button>
        <h1 className="page-title">{t('Step goal')}</h1>
      </div>
      {!h.loaded ? <div role="status" aria-label={t('Loading')} className="space-y-3"><Skeleton className="h-24 rounded-2xl" /><Skeleton className="h-32 rounded-2xl" /></div> : (
        <>
          <div className="card p-5 text-center mb-5">
            <p className="section-label mb-1">{t('Goal today')}</p>
            <p className="text-3xl font-bold text-brand-600 dark:text-brand-400">{num(current)}</p>
            <p className="text-xs text-gray-400 mt-1">{t('steps a day')}</p>
          </div>

          <div className="form-group">
            <label className="label" htmlFor="goal">{t('New goal (steps a day)')}</label>
            <input id="goal" className="input" type="number" inputMode="numeric" min={1} max={100000} step={100} placeholder={String(current)} value={goal} onChange={e => setGoal(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="label" htmlFor="from">{t('Applies from')}</label>
            <input id="from" className="input" type="date" min="2000-01-01" value={from} onChange={e => setFrom(e.target.value)} />
            <p className="text-xs text-gray-400 mt-1.5">{t('Days before this date keep their earlier goal.')}</p>
          </div>

          <div className="card p-4 mb-6">
            <p className="section-label mb-2">{t('Goal history')}</p>
            <div className="flex items-baseline justify-between py-2 border-b border-gray-100 dark:border-[#2C2C2E] last:border-0">
              <span className="text-sm text-gray-600 dark:text-gray-300">{t('From the start')}</span>
              <span className="text-sm font-semibold text-gray-900 dark:text-white">{num(10000)}</span>
            </div>
            {h.goals.map(g => (
              <div key={g.from} className="flex items-center justify-between gap-2 py-2 border-b border-gray-100 dark:border-[#2C2C2E] last:border-0">
                <span className="text-sm text-gray-600 dark:text-gray-300 min-w-0 break-words">{t('From {date}', { date: dayFull(g.from) })}</span>
                <span className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-gray-900 dark:text-white">{num(g.steps)}</span>
                  <button onClick={() => remove(g.from)} className="btn-icon w-8 h-8" aria-label={t('Remove')}><Trash2 size={15} /></button>
                </span>
              </div>
            ))}
          </div>

          <div className="save-bar">
            <button className="btn-primary w-full disabled:opacity-50" disabled={!valid || busy} onClick={save}>{t('Save goal')}</button>
          </div>
        </>
      )}
    </div>
  );
}
