import { useEffect, useRef, useState } from 'react';
import { api } from './lib';
import { t, plural } from './i18n';
import { GripDots, Sheet } from './ui';

// Settings, AI: which of the two models does which job. Every job starts
// where it gets the most out of the household's credit. On a computer or iPad a job is dragged to the other
// model by its dots; on a phone a tap on its row opens the usual sheet. Each job shows what it has cost
// this month.
type Job = { id: string; name: string; what: string; on: string; usual: string; cost: number; requests: number; each: Record<string, number>; measured: Record<string, boolean> };
type Kind = { id: string; name: string; tag: string; line: string };

/** AI costs are Anthropic's, in US dollars, and often well under a cent. */
const price = (n: number) => (n <= 0 ? '$0.00' : n < 0.01 ? t('under 1¢') : n < 1 ? Math.round(n * 100) + '¢' : '$' + n.toFixed(2));
const cents = (n: number) => (n < 0.0005 ? t('under 0.1¢') : n < 1 ? (n < 0.095 ? (n * 100).toFixed(1).replace(/\.0$/, '') : String(Math.round(n * 100))) + '¢' : '$' + n.toFixed(2));
const phone = () => window.matchMedia('(max-width: 760px)').matches;

export function AiModels({ models, onChange }: { models: { fixed: string; kinds: Kind[]; jobs: Job[] }; onChange: () => void }) {
  const [held, setHeld] = useState<{ id: string; dx: number; dy: number; over: string } | null>(null);
  const [open, setOpen] = useState('');        // the job whose explanation is unfolded (computer)
  const [sheet, setSheet] = useState('');      // the job whose sheet is up (phone)
  const [rung, setRung] = useState('');
  const [err, setErr] = useState('');
  const start = useRef({ x: 0, y: 0 });
  // Whether this is the phone layout (a tap opens the sheet) or the wide one (drag by the dots); follows the window.
  const [narrow, setNarrow] = useState(phone());
  useEffect(() => { const q = window.matchMedia('(max-width: 760px)'); const on = () => setNarrow(q.matches); q.addEventListener('change', on); return () => q.removeEventListener('change', on); }, []);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!rung) return;
    const el = root.current?.querySelector(`[data-job="${rung}"]`) as HTMLElement | null;
    if (el) { el.scrollIntoView({ block: 'nearest' }); el.classList.add('spot'); }
    const t = setTimeout(() => { el?.classList.remove('spot'); setRung(''); }, 2600);
    return () => clearTimeout(t);
  }, [rung, models]);
  if (!models || models.fixed) return null;
  const { kinds, jobs } = models;
  const kind = (id: string) => kinds.find((k) => k.id === id)!;
  const other = (id: string) => kinds.find((k) => k.id !== id)!;
  const put = async (body: any, ring = '') => { setErr(''); try { await api('/api/ai/models', { method: 'PUT', body }); onChange(); if (ring) setRung(ring); } catch (e: any) { setErr(e.message); } };
  const move = (job: Job, to: string) => { if (to && to !== job.on) put({ job: job.id, model: to }, job.id); };
  const under = (x: number, y: number) => (document.elementsFromPoint(x, y).find((el) => (el as HTMLElement).dataset?.kind) as HTMLElement | undefined)?.dataset.kind || '';
  const changed = jobs.some((j) => j.on !== j.usual);
  const used = (j: Job) => (j.requests ? plural(j.requests, '{cost} · {n} request', '{cost} · {n} requests', { cost: price(j.cost) }) : t('Not used yet'));
  const each = (j: Job) => t('About {haiku} a request on Haiku · {sonnet} on Sonnet', { haiku: cents(j.each.haiku), sonnet: cents(j.each.sonnet) });
  const more = (j: Job) => (j.id === 'cfo' ? ' ' + t('A question that looks up a tax rule costs about a cent more.') : '');
  const up = sheet ? jobs.find((j) => j.id === sheet) : null;

  const row = (j: Job) => {
    const to = other(j.on);
    const mine = held?.id === j.id;
    return (
      <div key={j.id} data-job={j.id} className={'ai-job' + (mine ? ' held' : '')} style={mine ? { transform: `translate(${held!.dx}px, ${held!.dy}px)` } : undefined}
        onClick={() => { if (phone()) setSheet(j.id); }}>
        <button type="button" className="grip" aria-label={t('Move {job} to {model}. Drag it, or press the left or right arrow.', { job: j.name, model: to.name })}
          onPointerDown={(e) => { try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* no live pointer */ } start.current = { x: e.clientX, y: e.clientY }; setHeld({ id: j.id, dx: 0, dy: 0, over: j.on }); }}
          onPointerMove={(e) => { if (mine) setHeld({ id: j.id, dx: e.clientX - start.current.x, dy: e.clientY - start.current.y, over: under(e.clientX, e.clientY) || held!.over }); }}
          onPointerUp={(e) => { if (!mine) return; const to = under(e.clientX, e.clientY); setHeld(null); move(j, to); }}
          onPointerCancel={() => setHeld(null)}
          onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); move(j, kinds[e.key === 'ArrowRight' ? 1 : 0].id); } }}>
          <GripDots />
        </button>
        <div className="ai-job-main">
          <span className="ai-job-name">{j.name}{j.on !== j.usual && <i className="ai-job-moved">{t('Moved by you')}</i>}</span>
          <small>{used(j)}</small>
          {open === j.id && <p className="ai-job-about">{j.what} {each(j)}.{more(j)}</p>}
        </div>
        <button type="button" className={'ai-job-q' + (open === j.id ? ' on' : '')} aria-expanded={open === j.id} aria-label={t('What {job} does and costs', { job: j.name })} onClick={(e) => { e.stopPropagation(); setOpen(open === j.id ? '' : j.id); }}>?</button>
        <span className="ai-job-dots" aria-hidden="true">⋯</span>
      </div>
    );
  };

  return (
    <div className="ai-models" data-go="ai-models" ref={root}>
      {/* The two endings are chosen in script, not by a style rule: a missing rule once showed both at once (2026-12-03). */}
      <small className="ai-models-lead">{t("Ledger uses the following skills with AI and has recommended them in Anthropic's Haiku and Sonnet models.")} {narrow ? t('Move these skills to either list by pressing the ⋯ button and selecting the change.') : t('Move these skills to either list by dragging them across.')} {t("Costs are estimates from Anthropic's list prices.")}</small>
      <div className="ai-kinds">
        {kinds.map((k) => {
          const mine = jobs.filter((j) => j.on === k.id);
          const total = mine.reduce((a, j) => a + j.cost, 0);
          return (
            <div key={k.id} data-kind={k.id} className={'ai-kind' + (held && held.over === k.id && jobs.find((j) => j.id === held.id)?.on !== k.id ? ' drop' : '')}>
              <div className="ai-kind-head">
                <b>{k.name}</b>
                <span className="ai-kind-total">{t('{cost} this month', { cost: price(total) })}</span>
              </div>
              <small>{k.tag}</small>
              <div className="ai-kind-jobs">
                {mine.map(row)}
                {!mine.length && <p className="ai-kind-empty">{narrow ? t('No skills here') : t('Drag a skill here to use {model} for it', { model: k.name })}</p>}
              </div>
            </div>
          );
        })}
      </div>
      {changed && <div><button type="button" onClick={() => put({ reset: true })}>{t('Put them all back')}</button></div>}
      {err && <p className="error" role="alert">{err}</p>}
      {up && (
        <Sheet title={up.name} sub={<>{up.what}<br />{each(up)}.{more(up)}</>} onClose={() => setSheet('')}
          items={[
            { label: t('Move to {model}', { model: other(up.on).name }), hint: other(up.on).line, run: () => move(up, other(up.on).id) },
            up.on !== up.usual && { label: t('Put back where Ledger had it'), run: () => move(up, up.usual) },
          ]} />
      )}
    </div>
  );
}
