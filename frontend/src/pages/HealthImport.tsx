import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, FileUp, Loader2, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../lib/api';
import { isDemo } from '../lib/demo';
import { forgetHealthCache } from '../lib/healthStore';
import { fitMethods, previewOf, type ImportResult, type Method } from '../lib/healthImport';
import { num, dayFull } from '../lib/healthFormat';
import { getTodayIST } from '../utils/dateHelpers';
import { t } from '../lib/i18n';

const METHOD_LABEL: Record<Method, () => string> = {
  minute: () => t('Smart (recommended)'),
  hour:   () => t('Hour by hour'),
  max:    () => t('Busiest source'),
  raw:    () => t('Plain sum (counts twice)'),
};
const METHOD_HELP: Record<Method, () => string> = {
  minute: () => t('Uses your Watch where it recorded, and your iPhone for the rest of the time.'),
  hour:   () => t('Uses one source for each hour.'),
  max:    () => t('Takes the busiest single source for each hour.'),
  raw:    () => t('Adds every record. Too high if you have an iPhone and a Watch.'),
};
const ERRORS: Record<string, () => string> = {
  NOT_ZIP:          () => t('This does not look like the Health export. Choose the file called export.zip.'),
  NO_EXPORT_XML:    () => t('export.xml was not found in this file. Choose the export.zip you got from Apple Health.'),
  NO_DECOMPRESSION: () => t('This browser cannot open zip files here. In Files, tap export.zip to unzip it, then choose export.xml inside the new folder.'),
  UNSUPPORTED_ZIP:  () => t('This zip uses a format the app cannot read. In Files, tap export.zip to unzip it, then choose export.xml.'),
};
const CHECK_ROWS = 4;

type Phase = 'pick' | 'reading' | 'review' | 'saving' | 'done';

/** One-time history import from the Apple Health export. The file is read on this phone (in a worker); only daily totals are uploaded. */
export default function HealthImport() {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>('pick');
  const [progress, setProgress] = useState(0);
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checks, setChecks] = useState<string[][]>([]);          // rows of [date, number from the Health app]
  const [chosen, setChosen] = useState<Method | null>(null);
  const [saved, setSaved] = useState(0);
  const worker = useRef<Worker | null>(null);
  const demo = isDemo();
  const today = getTodayIST();

  useEffect(() => () => worker.current?.terminate(), []);

  const start = (file: File) => {
    setError(null); setFileName(file.name); setProgress(0); setPhase('reading');
    worker.current?.terminate();
    let w: Worker;
    try { w = new Worker(new URL('../workers/healthImport.worker.ts', import.meta.url), { type: 'module' }); }
    catch { setError(t('This browser cannot read the file here.')); setPhase('pick'); return; }
    worker.current = w;
    w.onmessage = e => {
      const m = e.data as { type: string; fraction?: number; result?: ImportResult; code?: string };
      if (m.type === 'progress') setProgress(m.fraction ?? 0);
      else if (m.type === 'done' && m.result) {
        const r = m.result;
        setResult(r);
        const days = r.methods.minute;                         // sample days (spread out) to check against the Health app
        const idx = days.length ? [...new Set([0.2, 0.4, 0.6, 0.85].slice(0, CHECK_ROWS).map(f => Math.floor(days.length * f)))] : [];
        setChecks(idx.map(i => [days[i][0], '']));
        setChosen(null); setPhase('review'); w.terminate();
      } else if (m.type === 'error') {
        setError(m.code === 'CANCELLED' ? null : (ERRORS[m.code ?? ''] ?? (() => t('Could not read this file.')))()); setPhase('pick'); w.terminate();
      }
    };
    w.onerror = () => { setError(t('Could not read this file.')); setPhase('pick'); w.terminate(); };
    w.postMessage({ type: 'start', file });
  };
  const cancel = () => { worker.current?.postMessage({ type: 'cancel' }); setTimeout(() => worker.current?.terminate(), 300); setPhase('pick'); setProgress(0); };

  const rows = useMemo(() => checks.map(([date, v]) => ({ date, health: /^\d{1,6}$/.test(v.replace(/[,\s]/g, '')) ? Number(v.replace(/[,\s]/g, '')) : 0 })), [checks]);
  const fit = useMemo(() => (result ? fitMethods(result, rows) : []), [result, rows]);
  const filled = rows.some(r => r.health > 0);
  const method: Method = chosen ?? (filled ? fit[0].method : 'minute');
  const days = useMemo(() => (result ? result.methods[method].filter(([d, s]) => d <= today && s <= 200000) : []), [result, method, today]);
  const dropped = result ? result.methods[method].length - days.length : 0;
  const pv = useMemo(() => previewOf(days), [days]);
  const ours = (date: string) => new Map(result?.methods[method] ?? []).get(date) ?? 0;

  const save = async () => {
    setPhase('saving');
    try {
      let total = 0;
      for (let i = 0; i < days.length; i += 5000) {
        const r = await api.importSteps(days.slice(i, i + 5000).map(([date, steps]) => ({ date, steps })));
        total += r.saved;
      }
      forgetHealthCache(); setSaved(total); setPhase('done');
    } catch (e) { toast.error((e as Error).message || t('Could not save')); setPhase('review'); }
  };

  return (
    <div className="page pt-4 pb-0">
      <div className="page-header">
        <button onClick={() => navigate(-1)} className="btn-icon" aria-label={t('Back')}><ArrowLeft size={20} /></button>
        <h1 className="page-title">{t('Import my history')}</h1>
      </div>

      <div className="card p-4 mb-4 flex items-start gap-3">
        <ShieldCheck size={18} className="text-brand-600 dark:text-brand-400 flex-shrink-0 mt-0.5" />
        <p className="text-xs text-gray-600 dark:text-gray-300">{t('The file is read on your phone and never uploaded. Only the total steps for each day are saved to your account.')}</p>
      </div>

      {demo && <p className="card p-4 mb-4 text-sm text-gray-700 dark:text-gray-200">{t('Importing steps isn\'t available in the demo. It needs a real (invited) account.')}</p>}

      {phase === 'pick' && (
        <>
          <div className="card p-4 mb-4">
            <p className="section-label mb-2">{t('Get the file from Apple Health')}</p>
            <ol className="list-decimal pl-5 space-y-1.5 text-sm text-gray-700 dark:text-gray-200">
              <li>{t('Open the Health app and tap your picture at the top right.')}</li>
              <li>{t('Tap Export All Health Data, then Export. This can take a few minutes.')}</li>
              <li>{t('Choose Save to Files. You get a file called export.zip.')}</li>
              <li>{t('Come back here and choose that file below.')}</li>
            </ol>
          </div>
          {error && <p className="text-sm text-red-600 mb-3" role="alert">{error}</p>}
          <label className={`btn-primary w-full cursor-pointer ${demo ? 'opacity-50 pointer-events-none' : ''}`}>
            <FileUp size={18} /> {t('Choose export.zip')}
            <input type="file" accept=".zip,.xml,application/zip,text/xml" className="sr-only" disabled={demo}
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) start(f); }} />
          </label>
          <p className="text-xs text-gray-400 mt-3">{t('Large files are fine. Keep this screen open while it reads.')}</p>
        </>
      )}

      {phase === 'reading' && (
        <div className="card p-5">
          <p className="text-sm font-semibold text-gray-900 dark:text-white mb-1 break-words">{t('Reading {name}', { name: fileName })}</p>
          <p className="text-xs text-gray-400 mb-3">{t('Keep this screen open. Large files can take a few minutes.')}</p>
          <div className="progress-track" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={t('Reading progress')}>
            <div className="progress-fill" style={{ width: `${Math.max(2, progress * 100)}%` }} />
          </div>
          <p className="text-xs text-gray-500 mt-2">{Math.round(progress * 100)}%</p>
          <button onClick={cancel} className="btn-secondary w-full mt-4">{t('Cancel')}</button>
        </div>
      )}

      {(phase === 'review' || phase === 'saving') && result && (
        result.records === 0 || result.methods.minute.length === 0 ? (
          <div className="card p-5 text-center">
            <p className="text-sm text-gray-700 dark:text-gray-200 mb-4">{t('No step records were found in this file.')}</p>
            <button onClick={() => setPhase('pick')} className="btn-secondary">{t('Choose another file')}</button>
          </div>
        ) : (
          <>
            <div className="card p-4 mb-4">
              <p className="section-label mb-2">{t('Check against your Health app')}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">{t('iPhone and Apple Watch can record the same steps. To make sure the totals match Apple\'s, type the steps your Health app shows for these days (Health, Browse, Activity, Steps, Days).')}</p>
              {rows.map((r, i) => (
                <div key={r.date} className="grid grid-cols-[1fr_6.5rem_5rem] items-center gap-2 mb-2">
                  <span className="text-sm text-gray-700 dark:text-gray-200">{dayFull(r.date)}</span>
                  <input className="input !py-2 !px-3 text-right" inputMode="numeric" aria-label={t('Steps in the Health app on {date}', { date: dayFull(r.date) })} placeholder={t('Health app')} value={checks[i][1]}
                    onChange={e => setChecks(c => c.map((x, j) => (j === i ? [x[0], e.target.value] : x)))} />
                  <span className="text-xs text-right text-gray-500 dark:text-gray-400">{r.health > 0 ? t('Ours {n}', { n: num(ours(r.date)) }) : ''}</span>
                </div>
              ))}
              <div className="mt-3" role="radiogroup" aria-label={t('Method')}>
                {(['minute', 'hour', 'max', 'raw'] as Method[]).map(m => {
                  const f = fit.find(x => x.method === m);
                  return (
                    <label key={m} className={`flex items-start gap-3 p-3 rounded-xl mb-2 cursor-pointer border ${method === m ? 'border-brand-500 bg-brand-50 dark:bg-white/[0.06]' : 'border-gray-100 dark:border-[#2C2C2E]'}`}>
                      <input type="radio" name="method" className="mt-1" checked={method === m} onChange={() => setChosen(m)} />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-gray-900 dark:text-white">{METHOD_LABEL[m]()}</span>
                        <span className="block text-xs text-gray-500 dark:text-gray-400">{METHOD_HELP[m]()}</span>
                        {filled && f && <span className="block text-xs text-brand-700 dark:text-brand-300 mt-0.5">{t('Average difference from your numbers: {pct}%', { pct: f.meanPctError.toFixed(1) })}</span>}
                      </span>
                    </label>
                  );
                })}
              </div>
              {!filled && <p className="text-xs text-gray-400">{t('You can skip this check, but it is the best way to be sure the numbers are right.')}</p>}
            </div>

            <div className="card p-4 mb-4">
              <p className="section-label mb-2">{t('What will be saved')}</p>
              <div className="grid grid-cols-2 gap-3 mb-3">
                <div><p className="text-xs text-gray-400">{t('Days')}</p><p className="text-lg font-bold text-brand-600 dark:text-brand-400">{num(pv.count)}</p></div>
                <div><p className="text-xs text-gray-400">{t('Average a day')}</p><p className="text-lg font-bold text-brand-600 dark:text-brand-400">{num(pv.average)}</p></div>
                <div className="min-w-0"><p className="text-xs text-gray-400">{t('First day')}</p><p className="text-sm font-semibold text-gray-900 dark:text-white break-words">{pv.first ? dayFull(pv.first) : '-'}</p></div>
                <div className="min-w-0"><p className="text-xs text-gray-400">{t('Last day')}</p><p className="text-sm font-semibold text-gray-900 dark:text-white break-words">{pv.last ? dayFull(pv.last) : '-'}</p></div>
              </div>
              <p className="text-xs text-gray-400 mb-1">{t('A few sample days')}</p>
              {pv.samples.map(([d, s]) => (
                <div key={d} className="flex justify-between text-sm py-1"><span className="text-gray-600 dark:text-gray-300">{dayFull(d)}</span><span className="font-semibold text-gray-900 dark:text-white">{num(s)}</span></div>
              ))}
              {dropped > 0 && <p className="text-xs text-gray-400 mt-2">{t('{n} days were left out because the number looked wrong.', { n: dropped })}</p>}
              <p className="text-xs text-gray-400 mt-2">{t('If a day is already saved, the imported number replaces it.')}</p>
            </div>

            <div className="save-bar flex gap-3">
              <button onClick={() => { setPhase('pick'); setResult(null); }} disabled={phase === 'saving'} className="btn-secondary flex-1">{t('Cancel')}</button>
              <button onClick={save} disabled={phase === 'saving' || pv.count === 0 || demo} className="btn-primary flex-[2] disabled:opacity-50">
                {phase === 'saving' ? <><Loader2 size={16} className="animate-spin" /> {t('Saving')}</> : t('Save {n} days', { n: num(pv.count) })}
              </button>
            </div>
          </>
        )
      )}

      {phase === 'done' && (
        <div className="card p-6 text-center">
          <CheckCircle2 size={38} strokeWidth={1.5} className="mx-auto mb-2 text-brand-500" aria-hidden="true" />
          <p className="text-base font-semibold text-gray-900 dark:text-white mb-1">{t('Imported {n} days', { n: num(saved) })}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">{t('Your charts now start from your past history.')}</p>
          <Link to="/health" replace className="btn-primary">{t('See my steps')}</Link>
        </div>
      )}
    </div>
  );
}
