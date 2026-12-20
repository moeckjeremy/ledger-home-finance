import { CatIcon, EmojiPick } from '../icons';
import { useEffect, useRef, useState } from 'react';
import { api, budgetStartDay, currentPeriod, forgetLoaded, money, monthLong, periodLong, useData } from '../lib';
import { BudgetMonth, budgetDayWords } from '../BudgetMonth';
import { Fold, Meter, Modal, More, Skeleton, Tuck, sure, askText, offerUndo, DragList, GripDots } from '../ui';
import { BudgetSuggest } from './Setup';
import { ZeroGuide } from './ZeroGuide';
import { GuideLink } from '../GuideLink';
import { PaycheckPlan, type Plan } from '../PaycheckPlan';
import { t, plural } from '../i18n';
import { tn } from '../tNodes';

function BudgetInput({ cat, onSaved, month, plan }: { cat: any; onSaved: () => void; month?: string; plan?: boolean }) {
  const typed = cat.base ?? cat.budget;   // the monthly amount as typed; cat.budget also counts what was carried over
  const [value, setValue] = useState(String(typed));
  const [err, setErr] = useState('');
  const save = async () => {
    const n = Number(value);
    if (value.trim() === '' || !Number.isFinite(n) || n < 0) return setErr(t('Enter 0 or more'));
    setErr('');
    if (n === typed) return;
    try {
      // In the zero-based mode the box is what this category is given this month, not a standing amount.
      if (cat.zero && month) await api('/api/zero/assign', { method: 'PUT', body: { month, category_id: cat.id, amount: n } });
      // For a month that hasn't begun, the amount is kept for that month and this month is left alone.
      else if (plan && month) await api('/api/budget-plan', { method: 'PUT', body: { month, category_id: cat.id, amount: n } });
      else await api(`/api/categories/${cat.id}`, { method: 'PATCH', body: { budget: n } });
      onSaved();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <div>
      <input
        type="number" min="0" step="10" inputMode="decimal" value={value} aria-label={cat.zero ? t('Assigned to {name} this month', { name: cat.name }) : t('Monthly budget for {name}', { name: cat.name })}
        onChange={(e) => { setValue(e.target.value); setErr(''); }}
        onBlur={save}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {err && <small className="bad">{err}</small>}
    </div>
  );
}

function AddCategory({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ name: '', icon: '', budget: '' });
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: any) => { setF({ ...f, [k]: e.target.value }); setErr(''); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return setErr(t('Enter a name for the category.'));
    try {
      await api('/api/categories', { method: 'POST', body: f });
      setF({ name: '', icon: '', budget: '' });
      onDone();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <form className="card" onSubmit={submit} noValidate>
      <div className="card-head"><h2>{t('Add a category')}</h2></div>
      <div className="add-grid">
        <label>{t('Name')}<input type="text" value={f.name} onChange={set('name')} placeholder={t('Haircuts')} /></label>
        <EmojiPick value={f.icon} onChange={(v) => { setF({ ...f, icon: v }); setErr(''); }} />
        <label>{t('Monthly budget')}<input type="number" min="0" step="5" inputMode="decimal" value={f.budget} onChange={set('budget')} placeholder="40" /></label>
        <div style={{ alignSelf: 'end' }}><button type="submit" className="primary">{t('Add category')}</button></div>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
    </form>
  );
}

/**
 * "Give every dollar a job" (server/zero.js): the money that has come in and not yet been handed to a
 * category, with quick ways to fill the month. Shown at the top of Budgets while the mode is on.
 */
function ZeroBar({ z, month, onChanged }: { z: any; month: string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [guide, setGuide] = useState(() => { try { return !z.before && !localStorage.getItem('ledger-zero-guide'); } catch { return false; } });
  const closeGuide = () => { try { localStorage.setItem('ledger-zero-guide', '1'); } catch { /* private window */ } setGuide(false); };
  if (z.before) return <section className="card"><p className="sub" style={{ margin: 0 }}>{t('This month is from before you began giving every dollar a job ({from}), so it shows the budgets you had then.', { from: z.from })}</p></section>;
  const fill = async (how: string) => { setBusy(true); try { const r = await api('/api/zero/fill', { method: 'POST', body: { month, how } }); setNote(r.filled ? plural(r.filled, '{n} category filled in. Change any amount on the right.', '{n} categories filled in. Change any amount on the right.') : t('Every category already has an amount this month.')); onChanged(); } catch (e: any) { setNote(e.message); } setBusy(false); };
  const left = z.toAssign;
  return (
    <section className={`card zero-bar ${left < -0.005 ? 'over' : left > 0.005 ? 'some' : 'done'}`}>
      <div className="zero-top">
        <div><div className="label">{left < -0.005 ? t('Assigned more than you have') : t('To be assigned')}</div><div className="value">{money(Math.abs(left))}</div></div>
        <p className="sub">{left > 0.005 ? t('Money that has come in and has no job yet. Hand it out below until this reads zero.') : left < -0.005 ? t('The categories below have been given more than has come in. Lower some until this reads zero.') : t('Every dollar has a job.')} {t('Income this month so far: {income}; given out this month: {given}.', { income: money(z.income), given: money(z.assignedMonth) })}</p>
      </div>
      <div className="add-actions">
        <button className="primary" disabled={busy} onClick={() => fill('usual')}>{t('Fill empty ones with my usual amounts')}</button>
        <button className="link" onClick={() => setGuide(true)}>{t('How this works')}</button>
        {z.hasLast && <button disabled={busy} onClick={() => fill('last')}>{t('Fill empty ones like last month')}</button>}
      </div>
      {note && <p className="sub" role="status">{note}</p>}
      {guide && <ZeroGuide onClose={closeGuide} />}
    </section>
  );
}

/** The switch between the two ways of budgeting, at the foot of the page. Each household chooses; nothing is lost either way. */
function ZeroSwitch({ z, onChanged }: { z: any; onChanged: () => void }) {
  const [start, setStart] = useState(z.start ? String(z.start) : '');
  const [err, setErr] = useState('');
  const [guide, setGuide] = useState(false);
  const put = async (body: object) => { try { await api('/api/zero', { method: 'PUT', body }); setErr(''); forgetLoaded(); onChanged(); dispatchEvent(new CustomEvent('ledger-refresh')); } catch (e: any) { setErr(e.message); } };
  const reset = async () => { if (!(await sure(t('Start over from this month? The amounts you have assigned so far are forgotten. Your ordinary budgets are not touched.')))) return; try { await api('/api/zero/reset', { method: 'POST' }); forgetLoaded(); onChanged(); dispatchEvent(new CustomEvent('ledger-refresh')); } catch (e: any) { setErr(e.message); } };
  return (
    <Fold id="budget-zero" title={t('Choose your budgeting method')} note={z.on ? t('Every dollar gets a job') : t('A set amount for each category')}>
      <p className="sub first">{tn(t('Ledger can budget in two ways. {set} is the usual one: each category has a monthly figure and Ledger shows how you are doing against it. {job} starts from the money instead: as pay arrives it waits to be assigned, and you hand it out to categories until none is left. A category can only spend what it has been given, and what it doesn\'t spend stays in it for later.'), { set: <b>{t('A set amount for each category')}</b>, job: <b>{t('Give every dollar a job')}</b> })} <button className="link" onClick={() => setGuide(true)}>{t('See how it works')}</button></p>
      {guide && <ZeroGuide onClose={() => setGuide(false)} />}
      <label className="row check" data-go="zero-switch"><span className="grow">{t('Give every dollar a job')}</span><input type="checkbox" checked={z.on} onChange={(e) => put({ on: e.target.checked })} /></label>
      {z.on ? <>
        <div className="add-grid">
          <label className="field"><span>{t('Money you already had when you began')}</span>
            <input type="number" min="0" step="50" inputMode="decimal" value={start} placeholder="0" onChange={(e) => setStart(e.target.value)} onBlur={() => put({ start: Number(start || 0) })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
            <small>{t('Optional. For example what was in checking that day. It is added to what you can assign. Began {from}.', { from: z.from })}</small></label>
        </div>
        <p className="sub">{t('Switching this off puts your set amounts back exactly as they were. What you assigned is kept in case you switch it on again.')} <button className="link" onClick={reset}>{t('Start over from this month')}</button></p>
      </> : <p className="sub">{t('Switching it on changes this page only for this month onward; earlier months keep the budgets they had. Your set amounts are kept and come back if you switch it off.')}</p>}
      {err && <p className="error" role="alert">{err}</p>}
    </Fold>
  );
}

/**
 * Set aside vs. in the bank (server/setaside.js): what is in checking, how much of it the carry-over budgets and the
 * goals linked to checking hold, and what is left free to use. One line under the tiles; it or its "?" opens the
 * list. Nothing shows before there is a checking account or while there is no fund. Short (more set aside than
 * checking shows) is amber, never red: a transfer on its way can do it for a day or two.
 */
function SetAsideLine({ s }: { s: any }) {
  const { data: a, reload } = useData<any>('/api/set-aside');
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  // Asked again whenever the page's own figures are (a budget changed, Carry over switched), not on first draw.
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } reload(); }, [s, reload]);
  if (!a?.funds?.length) return null;
  const short = a.short > 0.005;
  const shown = all ? a.funds : a.funds.slice(0, 4);
  return (
    <div className={`set-aside ${short ? 'short' : ''}`} data-go="set-aside">
      <button type="button" className="set-aside-line" aria-expanded={open} aria-controls="set-aside-list" onClick={() => setOpen(!open)}>
        <span className="set-aside-clip"><span className="set-aside-parts">
          <span><b>{t('Checking {amount}', { amount: money(a.checking) })}</b></span>
          <span><span className="nw">{tn(t('set aside {amount}'), { amount: <b>{money(a.setAside)}</b> })}</span><span className="sep" aria-hidden="true">·</span>{short ? <span className="nw">{tn(t('short by {amount}'), { amount: <b className="warn">{money(a.short)}</b> })}</span> : <span className="nw">{tn(t('free to use {amount}'), { amount: <b>{money(a.free)}</b> })}</span>}</span>
        </span></span>
        <i aria-hidden="true">?</i>
      </button>
      {short && <p className="set-aside-short" role="status">{t("What you've set aside comes to {amount} more than checking shows today. A transfer still on its way can do this.", { amount: money(a.short) })}</p>}
      {open && (
        <div className="set-aside-list" id="set-aside-list">
          <h3>{t('Set aside')}</h3>
          {shown.map((f: any) => (
            <div key={`${f.kind}${f.id}`} className="row">
              <CatIcon icon={f.icon} />
              <span className="grow">{f.name}<small>{f.kind === 'goal' ? t('Goal, in {account}', { account: f.account }) : t('Carries over')}</small></span>
              <span className="num">{money(f.amount)}</span>
            </div>
          ))}
          {a.funds.length > 4 && !all && <button type="button" className="link" onClick={() => setAll(true)}>{t('and {n} more', { n: a.funds.length - 4 })}</button>}
          <p className="fine">{t("What's left this month in budgets that carry over, plus what goals linked to checking hold.")}{a.accounts > 1 ? ` ${t('Checking is your {n} checking accounts added together.', { n: a.accounts })}` : ''}</p>
        </div>
      )}
    </div>
  );
}

const PROTECTED = ['Other', 'Income', 'Transfer'];

/**
 * "Organize" for one category: which list it sits in (flexible, fixed, or a group of the household's own),
 * merging it into another, or hiding it. One window, so a row keeps a short line of links.
 */
function Organize({ cat, own, cats, onClose, onDone, onRemove }: { cat: any; own: any[]; cats: any[]; onClose: () => void; onDone: (note: string) => void; onRemove: () => void }) {
  const inOwn = cat.group_id && own.some((g) => g.id === cat.group_id);
  const [list, setList] = useState(inOwn ? String(cat.group_id) : cat.fixed ? 'fixed' : 'flex');
  const [fixed, setFixed] = useState(!!cat.fixed);
  const [name, setName] = useState('');
  const others = cats.filter((c) => c.id !== cat.id && !c.hidden);
  const [into, setInto] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const keep = !PROTECTED.includes(cat.name);
  const run = async (what: () => Promise<string>) => {
    setBusy(true); setErr('');
    try { onDone(await what()); } catch (e: any) { setErr(e.message); setBusy(false); }
  };
  const place = () => run(async () => {
    let to = list;
    if (list === 'new') {
      if (!name.trim()) throw new Error(t('Give the new group a name.'));
      to = String((await api('/api/category-groups', { method: 'POST', body: { name } })).id);
    }
    await api(`/api/categories/${cat.id}/place`, { method: 'POST', body: { list: to, fixed } });
    return t('{name} moved.', { name: cat.name });
  });
  const merge = () => run(async () => {
    if (!into) throw new Error(t('Choose the category to merge it into.'));
    const target = others.find((c) => String(c.id) === into);
    if (!(await sure(t('Merge "{name}" into "{into}"? Everything filed in {name} moves there and {name} is removed. This can\'t be undone.', { name: cat.name, into: target?.name ?? '' })))) throw new Error('');
    const r = await api(`/api/categories/${cat.id}/merge`, { method: 'POST', body: { into: Number(into) } });
    return plural(r.moved, '{name} merged into {to}: {n} transaction moved.', '{name} merged into {to}: {n} transactions moved.', { name: cat.name, to: r.to });
  });
  const aside = () => run(async () => {
    await api(`/api/categories/${cat.id}/aside`, { method: 'POST', body: { on: true } });
    return t('{name} no longer counts in your budget. It is listed under "Not counted in the budget" on this page.', { name: cat.name });
  });
  const hide = () => run(async () => {
    await api(`/api/categories/${cat.id}/hide`, { method: 'POST', body: { on: true } });
    return t('{name} is hidden. It is listed at the foot of this page if you want it back.', { name: cat.name });
  });
  const grouped = list !== 'flex' && list !== 'fixed';
  return (
    <Modal title={t('Organize {name}', { name: cat.name })} onClose={onClose}>
      <div className="organize">
        {keep && <>
          <h3>{t('Its name and icon')}</h3>
          <div className="add-actions"><button onClick={() => { onClose(); dispatchEvent(new CustomEvent('ledger-icon-edit', { detail: { id: cat.id, name: cat.name, icon: cat.icon } })); }}>{t('Rename or change the icon')}</button></div>
        </>}
        <h3>{t('Where it sits')}</h3>
        <div className="add-grid">
          <label>{t('List')}
            <select value={list} data-go="cat-list" onChange={(e) => { setList(e.target.value); setErr(''); }}>
              <option value="flex">{t('Flexible spending')}</option>
              <option value="fixed">{t('Fixed bills')}</option>
              {own.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              <option value="new">＋ {t('A new group of your own…')}</option>
            </select>
          </label>
          {list === 'new' && <label>{t('Name of the group')}<input type="text" value={name} maxLength={40} placeholder={t('Giving')} autoFocus onChange={(e) => { setName(e.target.value); setErr(''); }} /></label>}
        </div>
        {grouped && <label className="row check"><span className="grow">{t('It is a fixed bill')}<small>{t('About the same every month, such as rent or insurance. Ledger leaves fixed bills out when it judges your day-to-day pace.')}</small></span><input type="checkbox" checked={fixed} onChange={(e) => setFixed(e.target.checked)} /></label>}
        <div className="add-actions"><button className="primary" disabled={busy} onClick={place}>{t('Save')}</button></div>
        {keep && <>
          <h3>{t('Merge it into another category')}</h3>
          <p className="sub">{t('Everything filed in {name}, its bills and the shops Ledger has learned to file there all move to the category you choose, and {name} is removed. The other category keeps its own budget.', { name: cat.name })}</p>
          <div className="add-actions">
            <select value={into} aria-label={t('Category to merge {name} into', { name: cat.name })} onChange={(e) => { setInto(e.target.value); setErr(''); }}>
              <option value="">{t('Choose a category')}</option>
              {others.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <button disabled={busy || !into} onClick={merge}>{t('Merge')}</button>
          </div>
          <h3>{t('Leave it out of the budget')}</h3>
          <p className="sub">{t("For spending that isn't really yours, such as work expenses you are paid back for. What you file in {name} then counts in no budget, total or report, and its budget goes to 0. File the money that comes back there too and this page shows both sides. You can still choose it in every category menu.", { name: cat.name })}</p>
          <div className="add-actions"><button disabled={busy} data-go="cat-aside" onClick={aside}>{t("Don't count {name}", { name: cat.name })}</button></div>
          <h3>{t('Hide it')}</h3>
          <p className="sub">{t('For a category you no longer use. It leaves this page and every category menu, and its budget goes to 0. Nothing filed in it changes, and its past stays in your totals and reports.')}</p>
          <div className="add-actions"><button disabled={busy} onClick={hide}>{t('Hide {name}', { name: cat.name })}</button></div>
          <h3>{t('Remove it')}</h3>
          <p className="sub">{t("Removing throws its history away: everything filed in {name} is moved to Other and can't be told apart afterward.", { name: cat.name })} <b>{t('To keep the history, use Merge or Hide above.')}</b> {t('Undo is offered for ten minutes after removing. Remove suits a category made by mistake or never used.')}</p>
          <div className="add-actions"><button className="danger" disabled={busy} onClick={() => { onClose(); onRemove(); }}>{t('Remove {name}', { name: cat.name })}</button></div>
        </>}
        {err && <p className="error">{err}</p>}
      </div>
    </Modal>
  );
}

const thisMonth = () => currentPeriod();   // the budget month running today (the calendar month unless the start day was moved)
const monthAfter = (m: string) => { const [y, mo] = m.split('-').map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; };
const nameOf = (m: string) => monthLong(m).split(' ')[0];

export default function Budgets({ month: chosen }: { month: string }) {
  // "Plan next month" looks one month ahead on this page only; the rest of the app stays on the month chosen.
  const [ahead, setAhead] = useState(false);
  const now = thisMonth(), coming = monthAfter(now);
  useEffect(() => { if (chosen !== now) setAhead(false); }, [chosen, now]);
  const planning = ahead && chosen === now;
  const month = planning ? coming : chosen;
  const { data: s, error, reload: reloadSummary } = useData(`/api/summary?month=${month}`);
  const { data: z, reload: reloadZero } = useData<any>(`/api/zero?month=${month}`);
  const { data: own, reload: reloadGroups } = useData<any[]>('/api/category-groups');
  const reload = () => { reloadSummary(); reloadZero(); reloadGroups(); };
  const [organizing, setOrganizing] = useState<any>(null);
  // (Before the early returns below: hooks must run in the same order on every draw.)
  const [note, setNote] = useState('');
  // "By month" or "By paycheck" (src/PaycheckPlan.tsx), remembered on this device. Offered only once a payday is set up.
  const { data: plan0 } = useData<Plan>('/api/paychecks');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [by, setBy] = useState<'month' | 'paycheck'>(() => { try { return localStorage.getItem('ledger-budget-view') === 'paycheck' ? 'paycheck' : 'month'; } catch { return 'month'; } });
  const pick = (v: 'month' | 'paycheck') => { setBy(v); try { localStorage.setItem('ledger-budget-view', v); } catch { /* private window */ } };
  const paychecks = plan ?? plan0;
  const byWhat = paychecks?.has ? (
    <div className="seg demo-pick budget-view" role="group" aria-label={t('How to read your budget')} data-go="by-paycheck">
      <button type="button" className={by === 'month' ? 'on' : ''} onClick={() => pick('month')}>{t('By month')}</button>
      <button type="button" className={by === 'paycheck' ? 'on' : ''} onClick={() => pick('paycheck')}>{t('By paycheck')}</button>
    </div>
  ) : null;
  if (by === 'paycheck' && paychecks?.has) return <div className="stack">{byWhat}<PaycheckPlan plan={paychecks} onChange={setPlan} /></div>;
  if (error) return <p className="error">{error}</p>;
  if (!s) return <Skeleton tiles={0} cards={2} rows={6} />;
  const suggest = <section className="card"><div className="card-head"><h2>{t('Suggested budgets')}</h2></div><Tuck q={t('Where the suggestions come from')}>{t("Ledger can suggest an amount for each category from what you've really spent over the last few months, or from your take-home pay if it hasn't seen a full month yet. You check them before anything changes.")}</Tuck><BudgetSuggest onApplied={reload} /></section>;
  // Removing a category moves whatever was filed in it to Other, so nothing is lost.
  const removeCategory = async (c: any) => {
    try {
      const r = await api(`/api/categories/${c.id}`, { method: 'DELETE' });
      forgetLoaded(); reload();
      offerUndo(`${t('{name} removed.', { name: c.name })}${r.moved ? ` ${plural(r.moved, '{n} transaction moved to {to}.', '{n} transactions moved to {to}.', { to: r.to })}` : ''}`, r.undo);
    } catch (e: any) { setNote(e.message); }
  };
  // What's left at the end of a month moves into the next one (and overspending comes off it).
  const carry = async (c: any) => {
    try {
      await api(`/api/categories/${c.id}`, { method: 'PATCH', body: { rollover: !c.rollover } });
      setNote(c.rollover ? t('{name} no longer carries over. Its budget is the same every month again.', { name: c.name }) : t("{name} now carries over: whatever is left at the end of this month is added to next month's, and anything overspent comes off it.", { name: c.name }));
      forgetLoaded(); reload();
    } catch (e: any) { setNote(e.message); }
  };
  // One place up or down within its own list. The order is the household's, and every menu follows it.
  const move = async (c: any, dir: 'up' | 'down') => {
    try { await api(`/api/categories/${c.id}/move`, { method: 'POST', body: { dir } }); setNote(''); forgetLoaded(); reload(); dispatchEvent(new Event('ledger-refresh')); }
    catch (e: any) { setNote(e.message); }
  };
  // Dragged by its dots: the same one-place moves, as many as it was carried past.
  const dragMove = async (id: string | number, by: number) => {
    try { for (let k = 0; k < Math.abs(by); k++) await api(`/api/categories/${id}/move`, { method: 'POST', body: { dir: by < 0 ? 'up' : 'down' } }); setNote(''); }
    catch (e: any) { setNote(e.message); }
    forgetLoaded(); reload(); dispatchEvent(new Event('ledger-refresh'));
  };
  // A hidden category is left off the page unless something was spent in it this month.
  const myGroups = own ?? [];
  const inOwn = (c: any) => c.group_id && myGroups.some((g) => g.id === c.group_id);
  const visible = s.categories.filter((c: any) => !c.hidden || c.spent > 0.005);
  const tucked = s.categories.filter((c: any) => c.hidden);
  const groups = ([
    ...myGroups.map((g) => ({ id: g.id, title: g.name, items: visible.filter((c: any) => c.group_id === g.id) })),
    { title: t('Flexible spending'), items: visible.filter((c: any) => !inOwn(c) && !c.fixed) },
    { title: t('Fixed bills'), items: visible.filter((c: any) => !inOwn(c) && c.fixed) },
  ] as { id?: number; title: string; items: any[] }[]).filter((g) => g.id || g.items.length);
  const changed = () => { forgetLoaded(); reload(); dispatchEvent(new Event('ledger-refresh')); };
  const countAgain = async (c: any) => { try { await api(`/api/categories/${c.id}/aside`, { method: 'POST', body: { on: false } }); setNote(t('{name} counts in your budget again. Give it a budget if it needs one.', { name: c.name })); changed(); } catch (e: any) { setNote(e.message); } };
  const unhide = async (c: any) => { try { await api(`/api/categories/${c.id}/hide`, { method: 'POST', body: { on: false } }); setNote(t('{name} is back.', { name: c.name })); changed(); } catch (e: any) { setNote(e.message); } };
  const newGroup = async () => {
    const name = await askText(t('Name of the new group'), '', t('For example Giving, Food or Kids'));
    if (!name?.trim()) return;
    try { await api('/api/category-groups', { method: 'POST', body: { name } }); setNote(t('{name} added. Use Organize beside a category to put it there.', { name: name.trim() })); changed(); } catch (e: any) { setNote(e.message); }
  };
  const renameGroup = async (g: any) => {
    const name = await askText(t('Name of the group'), g.title);
    if (!name?.trim() || name.trim() === g.title) return;
    try { await api(`/api/category-groups/${g.id}`, { method: 'PATCH', body: { name } }); changed(); } catch (e: any) { setNote(e.message); }
  };
  const moveGroup = async (g: any, dir: 'up' | 'down') => { try { await api(`/api/category-groups/${g.id}/move`, { method: 'POST', body: { dir } }); changed(); } catch (e: any) { setNote(e.message); } };
  const removeGroup = async (g: any) => {
    if (!(await sure(t('Remove the group "{name}"? Only the heading goes: its categories move back under Flexible spending or Fixed bills.', { name: g.title })))) return;
    try { await api(`/api/category-groups/${g.id}`, { method: 'DELETE' }); changed(); } catch (e: any) { setNote(e.message); }
  };
  const left = s.budget - s.spent;
  const zeroNow = !!z?.on && !z.before;
  // Covering an overspent category by moving what the page suggests (zero-based mode only).
  const cover = async (c: any) => {
    try {
      for (const f of c.from) {
        const giver = s.categories.find((x: any) => x.name === f.name);
        if (giver) await api('/api/zero/move', { method: 'POST', body: { month, from: giver.id, to: c.id, amount: Math.round(f.amount * 100) / 100 } });
      }
      setNote(t('{name} covered.', { name: c.name })); forgetLoaded(); reload();
    } catch (e: any) { setNote(e.message); }
  };

  // For each category that's over, suggest covering it from flexible
  // categories expected to finish the month with the most left over.
  const elapsed = s.isCurrent ? s.lastDay / s.days : 1;
  const pool = s.categories
    .filter((c: any) => !c.fixed && c.budget > c.spent)
    .map((c: any) => ({ name: c.name, icon: c.icon, left: c.budget - c.spent, spare: Math.max(0, c.budget - c.spent / elapsed) }))
    .sort((a: any, b: any) => b.spare - a.spare);
  const suggestions = s.categories
    .filter((c: any) => c.spent > c.budget + 0.5)
    .sort((a: any, b: any) => b.spent - b.budget - (a.spent - a.budget))
    .map((c: any) => {
      let need = c.spent - c.budget;
      const from: { name: string; amount: number; left: number }[] = [];
      for (const p of pool) {
        if (need < 0.5) break;
        const take = Math.min(need, p.left);
        if (take < 0.5) continue;
        from.push({ name: p.name, amount: take, left: p.left });
        p.left -= take;
        p.spare = Math.max(0, p.spare - take);
        need -= take;
      }
      return { ...c, over: c.spent - c.budget, from, uncovered: need };
    });

  return (
    <div className="stack">
      {byWhat}
      {note && <p className="sub" role="status">{note}</p>}
      {planning ? (
        <section className="card plan-ahead" data-go="plan-ahead-on">
          <div className="card-head"><h2>{t('Planning {month}', { month: periodLong(coming) })}</h2><button className="link" onClick={() => setAhead(false)}>{t('Back to {month}', { month: nameOf(now) })}</button></div>
          {zeroNow
            ? <p className="sub first">{t('You are handing out money for {next}. "To be assigned" is what you have left today, so anything beyond it is waiting on {next}\'s income. {now}\'s amounts are not changed.', { next: nameOf(coming), now: nameOf(now) })}</p>
            : <p className="sub first">{t('Amounts you type here start on {next} {day} and stay until you change them. {now}\'s budget is not touched. A category you leave alone keeps the amount it has now.', { next: nameOf(coming), day: budgetStartDay(), now: nameOf(now) })}</p>}
          {!zeroNow && s.categories.some((c: any) => c.planned) && <p style={{ margin: 0 }}><button className="link" onClick={async () => { try { await api(`/api/budget-plan?month=${coming}`, { method: 'DELETE' }); forgetLoaded(); reload(); } catch (e: any) { setNote(e.message); } }}>{t("Start {next} over from {now}'s amounts", { next: nameOf(coming), now: nameOf(now) })}</button></p>}
        </section>
      ) : chosen === now ? (
        <p className="plan-ahead-offer"><button data-go="plan-ahead" onClick={() => setAhead(true)}>{t("Plan {month}'s budget", { month: nameOf(coming) })}</button><GuideLink id="plan" /><small>{t('Work on next month before it starts, without changing this one.')}</small></p>
      ) : null}
      {z?.on && <ZeroBar z={z} month={month} onChanged={reload} />}
      <section className="tiles">
        <div className="tile"><div className="label">{t('Budget')}</div><div className="value">{money(s.budget)}</div><div className="sub">{zeroNow ? t('in your categories this month') : s.categories.some((c: any) => c.rollover && Math.abs(c.carry) >= 0.005) ? t('this month, with what was carried over') : t('per month')}</div></div>
        <div className="tile"><div className="label">{t('Spent')}</div><div className="value">{money(s.spent)}</div><div className="sub">{s.budget > 0 ? t('{pct}% used', { pct: Math.round((s.spent / s.budget) * 100) }) : t('nothing budgeted yet')}</div></div>
        <div className="tile"><div className="label">{left >= 0 ? t('Left') : t('Over')}</div><div className="value">{money(Math.abs(left))}</div><div className={left >= 0 ? 'good' : 'over'}>{left >= 0 ? t('still available') : t('past your budget')}</div></div>
        <div className="tile"><div className="label">{t('Income')}</div><div className="value">{money(s.income)}</div><div className="sub">{zeroNow ? t('{amount} still to assign', { amount: money(z.toAssign) }) : s.income - s.budget < -0.005 ? <span className="warn">{t('{amount} over income', { amount: money(s.budget - s.income) })}</span> : t('{amount} unbudgeted', { amount: money(s.income - s.budget) })}</div></div>
      </section>
      {chosen === now && !planning && <SetAsideLine s={s} />}
      {suggestions.length > 0 && (
        <section className="card">
          <div className="card-head"><h2>{t('Over budget')}</h2></div>
          {suggestions.map((c: any) => (
            <div key={c.id} className="row">
              <CatIcon icon={c.icon} edit={{ id: c.id, name: c.name }} />
              <span className="grow wrap">
                {tn(t('{name} is {over}.'), { name: c.name, over: <b className="over">▲ {t('{amount} over', { amount: money(c.over) })}</b> })}
                <small className="over-how">
                {c.from.length > 0 && (
                  <>{tn(t('Cover it by moving {list}.'), { list: c.from.map((f: any, i: number) => (
                    <span key={f.name}>{i > 0 ? (i === c.from.length - 1 ? t(' and ') : ', ') : ''}<b>{t('{amount} from {name}', { amount: money(f.amount), name: f.name })}</b> {t('({amount} unspent)', { amount: money(f.left) })}</span>
                  )) })}</>
                )}
                {c.uncovered >= 0.5 && <> {c.from.length ? t('The remaining {amount} comes out of your excess money this month.', { amount: money(c.uncovered) }) : t('Nothing else has room, so the {amount} comes out of your excess money this month.', { amount: money(c.uncovered) })}</>}
                </small>
              </span>
              {zeroNow && c.from.length > 0 && <button onClick={() => cover(c)}>{t('Move it')}</button>}
            </div>
          ))}
          <small>{t('Suggestions favor categories on track to finish the month with the most left.')}</small>
        </section>
      )}
      <section className="card">
        <Tuck q={t('How this page works')}>
          {zeroNow ? <p className="sub" style={{ margin: 0 }}>{tn(t("The box on the right is what each category is given {bold}. It saves when you leave the field. Each bar shows what the category has to spend: this month's amount plus whatever it had left from before."), { bold: <b>{t('this month')}</b> })}</p> : <p className="sub" style={{ margin: 0 }}>{tn(t('Change a monthly amount on the right. It saves when you leave the field. {bold} moves whatever is left at the end of a month into the next one, which suits things you save up for, such as clothing, gifts or car repairs.'), { bold: <b>{t('Carry over')}</b> })}</p>}
        <p className="sub" style={{ margin: '6px 0 0' }}>{tn(t('Drag a category by the dots at the start of its row to move it within its list ("Move up" and "Move down" are in its "⋯" too). {bold} does the rest: rename, regroup, merge, hide, leave out of the budget, or remove.'), { bold: <b>{t('Organize')}</b> })} <button className="link" data-go="cat-group" onClick={newGroup}>{t('Make a group of your own')}</button></p>
        </Tuck>
        {groups.map((g, gi) => (
          <div key={g.id ? `g${g.id}` : g.title}>
            <div className="group-head">
              <span>{g.title}{g.id ? <span className="group-acts">
                <span className="wide-only"><button className="link" disabled={gi === 0} aria-label={t('Move the group {name} up', { name: g.title })} onClick={() => moveGroup(g, 'up')}>↑</button><button className="link" disabled={gi >= myGroups.length - 1} aria-label={t('Move the group {name} down', { name: g.title })} onClick={() => moveGroup(g, 'down')}>↓</button><button className="link" onClick={() => renameGroup(g)}>{t('Rename')}</button><button className="link" onClick={() => removeGroup(g)}>{t('Remove')}</button></span>
                <More name={g.title} sub={t('A group of your own')} items={() => [
                  gi > 0 && { label: t('Move up'), run: () => moveGroup(g, 'up') },
                  gi < myGroups.length - 1 && { label: t('Move down'), run: () => moveGroup(g, 'down') },
                  { label: t('Rename'), run: () => renameGroup(g) },
                  { label: t('Remove the group'), danger: true, hint: t('Its categories go back under Flexible or Fixed'), run: () => removeGroup(g) },
                ]} />
              </span> : null}</span>
              <span className="num">{money(g.items.reduce((a: number, c: any) => a + c.spent, 0))} / {money(g.items.reduce((a: number, c: any) => a + c.budget, 0))}</span>
            </div>
            {g.id && !g.items.length ? <p className="sub group-empty">{t('Nothing here yet. Use Organize beside a category to put it in this group.')}</p> : null}
            <DragList ids={g.items.map((c: any) => c.id)} onDrop={(_n, id, by) => dragMove(id, by)}>{(drag) => g.items.map((c: any, i: number) => (
              <div key={c.id} data-drag={c.id} style={drag.style(c.id)} className={`budget-row ${g.items.length > 1 ? 'grippy' : ''} ${drag.held === c.id ? 'held' : ''}`}>
                {g.items.length > 1 && <button {...drag.grip(c.id, c.name)}><GripDots /></button>}
                <div>
                  <Meter id={c.id} icon={c.icon} name={c.name} spent={c.spent} budget={c.budget} />
                  {c.hidden ? <small className="carry-note">{t('Hidden, but something was spent in it this month.')} <button className="link" onClick={() => unhide(c)}>{t('Show it again')}</button></small> : null}
                  {c.zero && Math.abs(c.carry) >= 0.005 && <small className="carry-note">{c.carry > 0 ? tn(t('{base} this month, plus {carry} left from before'), { base: money(c.base), carry: <b className="good">{money(c.carry)}</b> }) : tn(t('{base} this month, less {carry} overspent before'), { base: money(c.base), carry: <b className="bad">{money(-c.carry)}</b> })}</small>}
                  {c.rollover && <small className="carry-note">{Math.abs(c.carry) < 0.005 ? t("Carries over: what's left this month moves to next month.") : c.carry > 0 ? tn(t('{base} a month, plus {carry} carried over'), { base: money(c.base), carry: <b className="good">{money(c.carry)}</b> }) : tn(t('{base} a month, less {carry} overspent before'), { base: money(c.base), carry: <b className="bad">{money(-c.carry)}</b> })}</small>}
                </div>
                <BudgetInput key={`${c.id}-${month}-${c.base ?? c.budget}`} cat={c} month={month} plan={planning} onSaved={() => { forgetLoaded(); reload(); }} />
                <More name={c.name} sub={t('{spent} spent of {budget}', { spent: money(c.spent), budget: money(c.budget) })} items={() => [
                  !c.zero && { label: c.rollover ? t('Stop carrying over') : t('Carry over'), hint: c.rollover ? t('The same budget every month again') : t("What's left moves into next month"), run: () => carry(c) },
                  i > 0 && { label: t('Move up'), hint: t('One place higher in this list and in every category menu'), run: () => move(c, 'up') },
                  i < g.items.length - 1 && { label: t('Move down'), hint: t('One place lower'), run: () => move(c, 'down') },
                  { label: t('Organize'), hint: t('Rename it, change its group, merge, hide or remove it'), run: () => setOrganizing(c) },
                ]} />
                <div className="budget-acts wide-only">
                {!c.zero && <button className="link budget-remove" aria-pressed={!!c.rollover} aria-label={c.rollover ? t('Stop carrying over what is left of {name}', { name: c.name }) : t('Carry over what is left of {name}', { name: c.name })} onClick={() => carry(c)}>{c.rollover ? t('Stop carrying over') : t('Carry over')}</button>}
                <button className="link budget-remove" data-go="cat-organize" aria-label={t('Organize the category {name}', { name: c.name })} title={t('Rename it, change its list or group, merge, hide or remove it')} onClick={() => setOrganizing(c)}>{t('Organize')}</button>
                </div>
              </div>
            ))}</DragList>
          </div>
        ))}
      </section>
      {!zeroNow && !planning && suggest}
      <AddCategory onDone={reload} />
      {s.aside?.length > 0 && (
        <section className="card" data-go="cat-aside-list">
          <div className="card-head"><h2>{t('Not counted in the budget')}</h2></div>
          <p className="sub first">{t('Categories you have left out, such as expenses you are paid back for. Nothing filed here is in your budget, totals or reports.')}</p>
          {s.aside.map((c: any) => (
            <div key={c.id} className="row copy-row">
              <CatIcon icon={c.icon} />
              <span className="grow wrap" style={{ flexBasis: 170 }}>{c.name}<small>{c.out > 0 || c.back > 0 ? <>{t('{amount} out this month', { amount: money(c.out) })}{c.back > 0 ? <>, {t('{amount} back', { amount: money(c.back) })}{c.out - c.back > 0.005 ? <>, {t('{amount} still to come', { amount: money(c.out - c.back) })}</> : null}</> : null}</> : t('Nothing this month')}</small></span>
              <button className="link" onClick={() => dispatchEvent(new CustomEvent('ledger-icon-edit', { detail: { id: c.id, name: c.name, icon: c.icon } }))}>{t('Rename')}</button>
              <button className="link" onClick={() => countAgain(c)}>{t('Count it again')}</button>
            </div>
          ))}
        </section>
      )}
      {tucked.length > 0 && (
        <Fold id="budget-hidden" title={t('Hidden categories')} note={`${tucked.length}`}>
          <p className="sub first">{t('Categories you have hidden. Their past spending is still in your totals and reports.')}</p>
          {tucked.map((c: any) => (
            <div key={c.id} className="row"><CatIcon icon={c.icon} /><span className="grow">{c.name}</span><button className="link" onClick={() => unhide(c)}>{t('Show again')}</button></div>
          ))}
        </Fold>
      )}
      {organizing && <Organize cat={organizing} own={myGroups} cats={s.categories} onClose={() => setOrganizing(null)} onDone={(n) => { setOrganizing(null); if (n) setNote(n); changed(); }} onRemove={() => removeCategory(organizing)} />}
      {z && !planning && <ZeroSwitch z={z} onChanged={reload} />}
      {!planning && <Fold id="budget-startday" title={t('When your budget month starts')} note={budgetDayWords(budgetStartDay())}><BudgetMonth /></Fold>}
    </div>
  );
}
