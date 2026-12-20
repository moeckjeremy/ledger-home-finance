import { useEffect, useState, useRef } from 'react';
import { setPage } from '../base';
import { celebrate, noteQuietly, once } from '../celebrate';
import { api, cents, duration, money, monthsFromNow, useData, useGig } from '../lib';
import { Fold, Logo, NumField, Skeleton, sure, More, offerUndo, Empty } from '../ui';
import { DebtGraph, DebtsTogether } from './DebtGraphs';
import { StatementReader } from './Statements';
import { t, plural, locale, deviceLocale } from '../i18n';
import { withEl, withEls } from './Dashboard';

/**
 * "Try a different plan" (2026-11-27): the same debts paid smallest balance first (the plan this page
 * follows) and highest rate first, side by side, with boxes to try another monthly extra or a one-time
 * amount. It reads only and changes nothing, and it never says which order is better: two sets of figures.
 */
function PlanTry({ plan }: { plan: any }) {
  const base = plan.compare;
  const [extra, setExtra] = useState('');
  const [lump, setLump] = useState('');
  const [tried, setTried] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (extra.trim() === '' && lump.trim() === '') { setTried(null); setErr(''); return; }
    const timer = setTimeout(async () => {
      try { const r = await api(`/api/debts/try?extra=${encodeURIComponent(extra.trim())}&lump=${encodeURIComponent(lump.trim())}`); setTried(r.tried); setErr(''); }
      catch (e: any) { setErr(e.message); }
    }, 350);
    return () => clearTimeout(timer);
  }, [extra, lump]);
  if (!base || base.count === 0) return <p className="sub first">{t('Once a debt other than a mortgage has a rate and a payment, this compares two orders of paying them off.')}</p>;
  const c = tried || base;
  const when = (m: number | null) => (m == null ? t('Not within 60 years') : m === 0 ? t('Now') : `${monthsFromNow(m)} (${duration(m)})`);
  const col = (title: string, sub: string, x: any, was: any) => (
    <div className="plan-col">
      <h3>{title}</h3><small>{sub}</small>
      <div className="row"><span className="grow">{t('Debt-free')}</span><b>{when(x.months)}</b></div>
      <div className="row"><span className="grow">{t('Interest from here')}</span><b>{money(x.interest)}</b></div>
      <div className="row"><span className="grow">{t('Paid first')}</span><b>{x.first}</b></div>
      {tried && was && x.months != null && was.months != null && (x.months !== was.months || Math.abs(x.interest - was.interest) >= 1) && (
        <small className="good">{t("Against today's plan: {when}, {interest}.", {
          when: was.months - x.months > 0 ? t('{time} sooner', { time: duration(was.months - x.months) }) : was.months - x.months < 0 ? t('{time} later', { time: duration(x.months - was.months) }) : t('the same month'),
          interest: was.interest - x.interest >= 0 ? t('{amount} less interest', { amount: money(was.interest - x.interest) }) : t('{amount} more interest', { amount: money(x.interest - was.interest) }),
        })}</small>
      )}
    </div>
  );
  const gap = c.smallest.interest - c.rate.interest;
  return (
    <div className="plan-try" data-go="plan-try">
      <p className="sub first">{c.lump > 0
        ? plural(base.count, 'Your debt other than a mortgage, with {extra} a month on top of the regular payments and {lump} put in once, now.', 'Your {n} debts other than a mortgage, with {extra} a month on top of the regular payments and {lump} put in once, now.', { extra: money(c.extra), lump: money(c.lump) })
        : plural(base.count, 'Your debt other than a mortgage, with {extra} a month on top of the regular payments.', 'Your {n} debts other than a mortgage, with {extra} a month on top of the regular payments.', { extra: money(c.extra) })} {t('Nothing here changes your plan.')}</p>
      <div className="add-grid">
        <label className="field"><span>{t('Try another extra each month')}</span><input inputMode="decimal" value={extra} placeholder={String(Math.round(base.extra))} onChange={(e) => setExtra(e.target.value)} /></label>
        <label className="field"><span>{t('Try a one-time amount, paid now')}</span><input inputMode="decimal" value={lump} placeholder="0" onChange={(e) => setLump(e.target.value)} /></label>
      </div>
      {err && <p className="error">{err}</p>}
      <div className="plan-cols">
        {col(t('Smallest balance first'), t('The order this page follows'), c.smallest, tried ? base.smallest : null)}
        {col(t('Highest rate first'), t('The same money, in a different order'), c.rate, tried ? base.rate : null)}
      </div>
      <p className="sub">{c.same ? t('For your debts the two orders are the same, so the figures match.')
        : c.smallest.months == null || c.rate.months == null ? t('At these payments at least one debt is never finished, so the two can’t be compared to the end.')
        : (() => {
          const amount = money(Math.abs(gap));
          const ends = c.rate.months === c.smallest.months ? t('and finishes the same month') : c.rate.months < c.smallest.months ? t('and finishes {time} sooner', { time: duration(c.smallest.months - c.rate.months) }) : t('and finishes {time} later', { time: duration(c.rate.months - c.smallest.months) });
          return (gap >= 0 ? t('Highest rate first costs {amount} less in interest {ends}.', { amount, ends }) : t('Highest rate first costs {amount} more in interest {ends}.', { amount, ends }))
            + ' ' + t('Smallest balance first clears the first debt sooner. Which suits you is your call.');
        })()}
        {' '}{t('A mortgage, a card paid in full each month and a loan kept at its regular payment are left out of both.')}</p>
      {(extra.trim() !== '' || lump.trim() !== '') && <button className="link" onClick={() => { setExtra(''); setLump(''); }}>{t("Back to today's figures")}</button>}
    </div>
  );
}

// `one` is a single debt's kind, said under its name.
const GROUPS = [
  { type: 'credit', title: t('Credit cards'), one: t('Credit card') },
  { type: 'auto', title: t('Car loans'), one: t('Car loan') },
  { type: 'loan', title: t('Other loans'), one: t('Other loan') },
  { type: 'mortgage', title: t('Mortgage'), one: t('Mortgage') },
];

function AddDebt({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [f, setF] = useState({ name: '', institution: '', type: 'mortgage', balance: '', apr: '', min_payment: '' });
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: any) => { setF({ ...f, [k]: e.target.value }); setErr(''); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return setErr(t('Enter a name for the debt.'));
    if (!(Number(f.balance) > 0)) return setErr(t('Enter the balance you owe.'));
    if (f.apr === '' || !(Number(f.apr) >= 0)) return setErr(t('Enter the interest rate.'));
    if (!(Number(f.min_payment) > 0)) return setErr(t('Enter the monthly payment.'));
    try {
      await api('/api/accounts', { method: 'POST', body: f });
      onDone();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <form className="card" onSubmit={submit} noValidate>
      <div className="card-head"><h2>{t('Add a debt by hand')}</h2></div>
      <div className="add-grid">
        <label>{t('Name')}<input type="text" value={f.name} onChange={set('name')} placeholder={t('Home mortgage')} autoFocus /></label>
        <label>{t('Lender')}<input type="text" value={f.institution} onChange={set('institution')} placeholder={t('First National Bank')} /></label>
        <label>{t('Type')}
          <select value={f.type} onChange={set('type')}>
            {GROUPS.map((g) => <option key={g.type} value={g.type}>{g.title}</option>)}
          </select>
        </label>
        <label>{t('Balance owed')}<input type="number" min="0" step="0.01" inputMode="decimal" value={f.balance} onChange={set('balance')} placeholder="184000" /></label>
        <label>{t('Interest rate (%)')}<input type="number" min="0" step="0.01" inputMode="decimal" value={f.apr} onChange={set('apr')} placeholder="6.25" /></label>
        <label>{t('Monthly payment')}<input type="number" min="0" step="0.01" inputMode="decimal" value={f.min_payment} onChange={set('min_payment')} placeholder="1250" /></label>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="add-actions">
        <button type="submit" className="primary">{t('Add debt')}</button>
        <button type="button" onClick={onClose}>{t('Cancel')}</button>
      </div>
    </form>
  );
}

/**
 * Loan forgiveness, on a federal student loan's row. A pointer to the program for people who work for a
 * school, government or nonprofit; a count they read off studentaid.gov and type here, shown as progress
 * toward 120; and a switch that keeps the payoff plan from sending spare money to a balance that may be
 * forgiven. Ledger never says who qualifies or works the count out: the rules change and depend on the
 * person's loan type, repayment plan and employer.
 */
function Forgiveness({ d, save }: { d: any; save: (id: number, key: string) => (v: string) => Promise<void> }) {
  const [open, setOpen] = useState(d.min_only || d.forgive_count != null);
  const n = d.forgive_count;
  // If every payment from the day the count was typed has counted, where they stand now and when they reach 120.
  const since = d.forgive_at ? Math.max(0, (new Date().getFullYear() - Number(d.forgive_at.slice(0, 4))) * 12 + new Date().getMonth() + 1 - Number(d.forgive_at.slice(5, 7))) : 0;
  const now = n == null ? null : Math.min(120, n + since), left = now == null ? null : 120 - now;
  if (!open) return <p className="forgive"><button type="button" className="link" onClick={() => setOpen(true)}>{t('Work for a school, government or nonprofit? This loan may be forgivable')}</button></p>;
  return (
    <div className="forgive">
      <p className="sub"><b>{t('Loan forgiveness.')}</b> {withEl(t("If you work full-time for a public school, a government or a nonprofit, federal Direct Loans can be forgiven after 120 qualifying monthly payments (ten years' worth). Whether a payment counts depends on your loan type, your repayment plan and your employer, and the rules change, so check your own count at {site}: it shows your qualifying payments and lets you look up your employer. A fixed payment stretched over more than ten years usually does not count; an income-driven plan does."), 'site', <a href="https://studentaid.gov/pslf/" target="_blank" rel="noreferrer">studentaid.gov</a>)}</p>
      <div className="debt-fields forgive-fields">
        <NumField label={t('Qualifying payments so far')} value={n ?? ''} allowBlank step={1} placeholder={t('From studentaid.gov')} onSave={save(d.id, 'forgive_count')} hint={t('Type the count studentaid.gov shows')} />
        <div className="payoff">
          <span>{t('Progress')}</span>
          {now == null ? <b className="sub">{t('Enter your count to track it')}</b> : (
            <>
              <b>{t('{n} of 120', { n: now })}</b>
              <div className="track" role="img" aria-label={t('{n} of 120 qualifying payments', { n: now })}><div className="fill" style={{ width: `${(now / 120) * 100}%` }} /></div>
              <small>{left === 0 ? t('That is all 120. Ask your servicer about applying for forgiveness.') : t('If every payment from here counts, you reach 120 around {when}.', { when: monthsFromNow(left!) })}{since > 0 ? ' ' + t('({n} when you typed it, plus {since} since.)', { n, since }) : ''}</small>
            </>
          )}
        </div>
      </div>
      <label className="hint-every"><input type="checkbox" checked={!!d.min_only} onChange={(e) => save(d.id, 'min_only')(e.target.checked as any)} /> {t("I'm working toward forgiveness: pay only the regular payment on this loan and leave it out of the payoff order")}</label>
      <small>{t('On: spare money goes to your other debts first. Leave it off if you plan to pay this loan off yourself.')}</small>
    </div>
  );
}

// What has gone toward a debt this month, in however many payments, against its usual payment.
// On a card, "Record a payment" opens the transfer form with the card chosen
// (some households pay a card in parts as money arrives).
function PaidSoFar({ d }: { d: any }) {
  const p = d.paid;
  const month = new Date().toLocaleDateString(deviceLocale(), { month: 'long' });
  const pay = () => { try { sessionStorage.setItem('ledger-pay-debt', String(d.id)); } catch { /* private window */ } setPage('#transactions/transfer'); };
  return (
    <div className="debt-paid">
      {p.count > 0 ? (
        <span className="grow">
          {withEl(p.count > 1 ? t('{total} paid so far in {month}, in {n} payments.', { month, n: p.count }) : t('{total} paid so far in {month}.', { month }), 'total', <b>{cents(p.total)}</b>)}{' '}
          {p.planned > 0 && (p.over > 0
            ? <span className="good">{t("{over} more than this month's {planned}. Every dollar past the payment comes straight off the balance.", { over: cents(p.over), planned: cents(p.planned) })}</span>
            : p.short > 0 ? <>{t("{short} of this month's {planned} still to go.", { short: cents(p.short), planned: cents(p.planned) })}</> : <>{t("That covers this month's {planned}.", { planned: cents(p.planned) })}</>)}
          {p.planned > 0 && <i className="debt-paid-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (p.total / p.planned) * 100)}%` }} /></i>}
        </span>
      ) : <span className="grow sub">{t('Nothing paid toward it yet in {month}.', { month })}</span>}
      {d.type === 'credit' && <button type="button" className="link" onClick={pay}>{t('Record a payment')}</button>}
    </div>
  );
}

/**
 * "Pay off": which order the plan follows. Smallest balance first, highest rate first, or the household's
 * own. Under it, one plain line of what the choice costs or saves: figures, never a verdict.
 */
function PayOff({ p, onPick, error }: { p: any; onPick: (mode: string) => void; error: string }) {
  const c = p.compare, mode: string = p.mode || 'smallest';
  // The how-to line is only for someone who hasn't moved a debt on this device yet.
  let moved = false;
  try { moved = localStorage.getItem('ledger-debt-moved') === '1'; } catch { moved = false; }
  const names: Record<string, string> = { smallest: t('Smallest balance'), rate: t('Highest rate'), own: t('My order') };
  const gap = (x: any, y: any) => {
    const dm = x.months != null && y.months != null ? x.months - y.months : null, di = Math.round((x.interest || 0) - (y.interest || 0));
    const when = dm == null || dm === 0 ? t('debt-free in the same month') : dm < 0 ? t('debt-free {time} sooner', { time: duration(Math.abs(dm)) }) : t('debt-free {time} later', { time: duration(Math.abs(dm)) });
    return di <= 0 ? t('{when}, with {amount} less interest', { when, amount: money(Math.abs(di)) }) : t('{when}, with {amount} more interest', { when, amount: money(Math.abs(di)) });
  };
  const same = (x: any, y: any) => x.months === y.months && Math.round(x.interest || 0) === Math.round(y.interest || 0);
  const line = mode === 'smallest'
    ? (c.same ? t('Your smallest debt also has the highest rate, so both orders come out the same.') : t('Highest rate first would be {gap}. Smallest first clears your first debt sooner.', { gap: gap(c.rate, c.smallest) }))
    : same(c.chosen, c.smallest) ? t('This order comes out the same as smallest balance first.')
    : t('Against smallest balance first: {gap}.', { gap: gap(c.chosen, c.smallest) });
  return (
    <div className="pay-off" data-go="pay-off">
      <div className="pay-off-row">
        <span className="pay-off-label" id="pay-off-label">{t('Pay off')}</span>
        <div className="seg" role="group" aria-labelledby="pay-off-label">
          {['smallest', 'rate', 'own'].map((m) => <button key={m} type="button" aria-pressed={mode === m} className={mode === m ? 'on' : ''} onClick={() => { if (mode !== m) onPick(m); }}>{names[m]}</button>)}
        </div>
      </div>
      <small>{line}{mode === 'own' && !moved && ' ' + t('Drag a debt by the dots at the start of its row to move it.')}</small>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

export default function Debt() {
  // Each debt is one row; its boxes and fine print open with Edit (the redesign).
  const [openDebt, setOpenDebt] = useState<Set<number>>(new Set());
  const flipDebt = (id: number) => setOpenDebt((was) => { const next = new Set(was); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const gig = useGig();
  const { data: p, error, reload } = useData('/api/debts');
  const [adding, setAdding] = useState(false);
  // "Pay off": the order the plan follows. The household's choice, kept on the server.
  const [orderErr, setOrderErr] = useState('');
  const payOff = async (mode: string) => { setOrderErr(''); try { await api('/api/debts/order', { method: 'PUT', body: { mode } }); reload(); } catch (x: any) { setOrderErr(x.message); } };
  // "My order" by dragging: the grip at the start of a row. While a row is held, `drag` says how far it
  // has moved and where it would land; letting go saves the whole order at once.
  const [drag, setDrag] = useState<null | { id: number; from: number; to: number; dy: number; h: number }>(null);
  const dragInfo = useRef<null | { startY: number; scroller: Element | null; startScroll: number; mids: number[]; center: number; ids: number[] }>(null);
  const startDrag = (e: React.PointerEvent, id: number, ids: number[]) => {
    if (e.button) return;
    const row = (e.currentTarget as HTMLElement).closest('.debt') as HTMLElement | null, list = row?.parentElement;
    if (!row || !list) return;
    const rows = ids.map((i) => list.querySelector(`[data-debt="${i}"]`) as HTMLElement | null);
    if (rows.some((r) => !r)) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    let sc: Element | null = row.parentElement;
    while (sc && !(/(auto|scroll)/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > sc.clientHeight + 4)) sc = sc.parentElement;
    sc = sc || document.scrollingElement;
    const rects = rows.map((r) => r!.getBoundingClientRect()), from = ids.indexOf(id);
    dragInfo.current = { startY: e.clientY, scroller: sc, startScroll: sc ? sc.scrollTop : 0, mids: rects.map((r) => r.top + r.height / 2), center: rects[from].top + rects[from].height / 2, ids };
    setDrag({ id, from, to: from, dy: 0, h: rects[from].height });
  };
  const moveDrag = (e: React.PointerEvent) => {
    const g = dragInfo.current;
    if (!g || !drag) return;
    // Near the top or foot of the screen the page moves along, so a long list can be crossed in one go.
    if (g.scroller) { if (e.clientY < 90) g.scroller.scrollTop -= 14; else if (e.clientY > innerHeight - 90) g.scroller.scrollTop += 14; }
    const dy = e.clientY - g.startY + ((g.scroller ? g.scroller.scrollTop : 0) - g.startScroll), at = g.center + dy;
    let to = 0;
    g.mids.forEach((m, i) => { if (i !== drag.from && (i < drag.from ? m < at - drag.h / 2 + 1 : m <= at + drag.h / 2 - 1)) to++; });
    setDrag({ ...drag, dy, to });
  };
  const endDrag = async (cancel?: boolean) => {
    const g = dragInfo.current, d = drag;
    dragInfo.current = null; setDrag(null);
    if (!g || !d || cancel || d.to === d.from) return;
    const ids = g.ids.slice(); ids.splice(d.to, 0, ids.splice(d.from, 1)[0]);
    setOrderErr('');
    try { await api('/api/debts/order', { method: 'PUT', body: { mode: 'own', ids } }); reload(); } catch (x: any) { setOrderErr(x.message); }
  };
  const dragStyle = (id: number, i: number): React.CSSProperties | undefined => {
    if (!drag) return undefined;
    if (id === drag.id) return { transform: `translateY(${drag.dy}px) scale(1.02)`, zIndex: 3, position: 'relative' };
    const shift = i > drag.from && i <= drag.to ? -drag.h : i < drag.from && i >= drag.to ? drag.h : 0;
    return { transform: `translateY(${shift}px)`, transition: 'transform 0.16s ease' };
  };
  const moveDebt = async (id: number, dir: 'up' | 'down') => { setOrderErr(''); try { localStorage.setItem('ledger-debt-moved', '1'); } catch { /* private window */ } try { await api(`/api/debts/${id}/move`, { method: 'POST', body: { dir } }); reload(); } catch (x: any) { setOrderErr(x.message); } };
  // The debt whose graph is open in a pop-up.
  const [graph, setGraph] = useState<number | null>(null);
  // Reading a batch of statements, in a pop-up.
  const [reading, setReading] = useState(false);
  const [readFor, setReadFor] = useState<number | null>(null); // the debt whose graph asked for statements
  // The dashboard's statement reminder lands here with the reader open.
  useEffect(() => {
    const open = () => { try { if (sessionStorage.getItem('ledger-upload-debt')) { sessionStorage.removeItem('ledger-upload-debt'); setReading(true); } } catch { /* private window */ } };
    open();
    addEventListener('ledger-upload-debt', open);
    return () => removeEventListener('ledger-upload-debt', open);
  }, []);
  // A debt reaching zero is worth a moment, once. Debts that were already at zero the first time this page is opened aren't news.
  const [cleared, setCleared] = useState<string[]>([]);
  const paid = (p?.debts ?? []).filter((d: any) => d.status === 'paid').map((d: any) => ({ id: `debt-${d.id}`, name: d.name }));
  const paidKey = paid.map((d: any) => d.id).join(',');
  useEffect(() => {
    if (!p || noteQuietly('debts', paid.map((d: any) => d.id))) return;
    const fresh: string[] = [];
    for (const d of paid) once(d.id, () => fresh.push(d.name));
    if (fresh.length) { setCleared(fresh); celebrate(); }
  }, [paidKey, !!p]);
  if (error) return <p className="error">{error}</p>;
  if (!p) return <Skeleton tiles={4} cards={2} rows={4} />;

  const { totals: tot, excess: x } = p;
  const saveSetting = (key: string) => async (v: string) => { await api('/api/settings', { method: 'PUT', body: { [key]: v } }); reload(); };
  const saveDebt = (id: number, key: string) => async (v: string) => { await api(`/api/accounts/${id}`, { method: 'PATCH', body: { [key]: v } }); reload(); };
  const remove = async (d: any) => {
    try { const r = await api(`/api/accounts/${d.id}`, { method: 'DELETE' }); reload(); offerUndo(t('{name} removed.', { name: d.name }), r.undo); }
    catch (e: any) { alert(e.message); }
  };

  const target = p.debts.filter((d: any) => d.status === 'ok' && d.order).sort((a: any, b: any) => a.order - b.order)[0];
  const next = p.debts.find((d: any) => d.order === 2);
  const mortgage = p.debts.find((d: any) => d.type === 'mortgage' && d.status === 'ok');

  return (
    <div className="stack">
      {cleared.length > 0 && <div className="cheer" role="status">🎉 {cleared.length === 1 ? t('{name} is paid off.', { name: cleared[0] }) : t('{names} and {last} are paid off.', { names: cleared.slice(0, -1).join(', '), last: cleared[cleared.length - 1] })}</div>}
      <section className="tiles">
        <div className="tile"><div className="label">{t('Total debt')}</div><div className="value">{money(tot.balance)}</div><div className="sub">{plural(p.debts.filter((d: any) => d.balance > 0).length, '{n} account', '{n} accounts')}</div></div>
        <div className="tile"><div className="label">{t('Monthly minimums')}</div><div className="value">{money(tot.minimums)}</div><div className="sub">{t('required payments')}</div></div>
        <div className="tile">
          <div className="label">{mortgage ? t('Debt-free except the house') : t('Debt-free')}</div>
          <div className="value">{tot.debtFreeMonths == null ? t('Not yet') : tot.debtFreeMonths === 0 ? t('Now') : monthsFromNow(tot.debtFreeMonths)}</div>
          <div className={tot.debtFreeMonths != null && tot.debtFreeNoExtraMonths != null && tot.debtFreeMonths < tot.debtFreeNoExtraMonths ? 'good' : 'sub'}>
            {tot.debtFreeMonths == null ? t('payments too low to finish') : tot.debtFreeNoExtraMonths != null && tot.debtFreeMonths < tot.debtFreeNoExtraMonths ? t('{time} sooner than minimums', { time: duration(tot.debtFreeNoExtraMonths - tot.debtFreeMonths) }) : t('on minimum payments')}
          </div>
        </div>
        <div className="tile"><div className="label">{t('Interest saved')}</div><div className="value">{money(tot.interestSaved)}</div><div className="sub">{tot.interestSavedAtLeast ? t('or more, versus minimums only') : t('versus minimums only')}</div></div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>{t('Your debts')}</h2>
          {/* With no debts yet the empty state below carries these two buttons, so they aren't said twice. */}
          {p.debts.length > 0 && <span className="add-actions" style={{ margin: 0 }}>
            <button data-news="upload-debt" onClick={() => setReading(true)}>{t('Upload debt')}</button>
            {!adding && <button onClick={() => setAdding(true)}>{t('Add a debt by hand')}</button>}
          </span>}
        </div>
        {p.compare?.count > 1 && <PayOff p={p} onPick={payOff} error={orderErr} />}
        {[
          { type: 'order', title: p.mode === 'rate' ? t('Payoff order: highest rate first') : p.mode === 'own' ? t('Payoff order: your own') : t('Payoff order: smallest balance first'), items: p.debts.filter((d: any) => d.order).sort((x: any, y: any) => x.order - y.order) },
          { type: 'missing', title: t('Need a rate and payment to join the plan'), items: p.debts.filter((d: any) => d.status === 'missing').sort((x: any, y: any) => x.balance - y.balance) },
          { type: 'minimum', title: t('Paying the regular payment only'), items: p.debts.filter((d: any) => d.status === 'ok' && !d.order && d.min_only) },
          { type: 'full', title: t('Paid in full every month'), items: p.debts.filter((d: any) => d.status === 'full') },
          { type: 'last', title: t('Paid off last'), items: p.debts.filter((d: any) => d.status === 'ok' && !d.order && !d.min_only) },
          { type: 'paid', title: t('Paid off'), items: p.debts.filter((d: any) => d.status === 'paid') },
        ].map((g) => {
          const items = g.items;
          if (!items.length) return null;
          return (
            <div key={g.type}>
              <div className="group-head"><span>{g.title}</span><span className="num">{cents(items.reduce((a: number, d: any) => a + d.balance, 0))}</span></div>
              {items.map((d: any, i: number) => (
                <div key={d.id} data-debt={d.id} style={g.type === 'order' ? dragStyle(d.id, i) : undefined} className={`debt ${openDebt.has(d.id) || d.status === 'missing' ? 'open' : ''} ${drag?.id === d.id ? 'held' : ''} ${g.type === 'order' && p.mode === 'own' && items.length > 1 ? 'grippy' : ''}`}>
                  <div className="debt-main" role="button" tabIndex={0} aria-expanded={openDebt.has(d.id) || d.status === 'missing'}
                    onClick={(e) => { if (!(e.target as HTMLElement).closest('button, input, select, a')) flipDebt(d.id); }}
                    onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) flipDebt(d.id); }}>
                    {g.type === 'order' && p.mode === 'own' && items.length > 1 && (
                      <button type="button" className="debt-grip" aria-label={t('Move {name}: drag, or use the up and down arrow keys', { name: d.name })} title={t('Drag to move')}
                        onPointerDown={(e) => startDrag(e, d.id, items.map((x: any) => x.id))} onPointerMove={moveDrag} onPointerUp={() => endDrag()} onPointerCancel={() => endDrag(true)}
                        onKeyDown={(e) => { if (e.key === 'ArrowUp' && d.order > 1) { e.preventDefault(); moveDebt(d.id, 'up'); } else if (e.key === 'ArrowDown' && d.order < items.length) { e.preventDefault(); moveDebt(d.id, 'down'); } }}>
                        <svg viewBox="0 0 12 18" width="12" height="18" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="3" r="1.5" /><circle cx="9" cy="3" r="1.5" /><circle cx="3" cy="9" r="1.5" /><circle cx="9" cy="9" r="1.5" /><circle cx="3" cy="15" r="1.5" /><circle cx="9" cy="15" r="1.5" /></g></svg>
                      </button>
                    )}
                    {d.order ? <span className="debt-n" aria-label={t('Number {n} in the payoff order', { n: d.order })}>{d.order}</span> : null}
                    <Logo edit as={`account ${d.id}`} also={[d.name, `${d.name} payment`]} name={`${d.institution} ${d.name}`} fallback={d.type === 'mortgage' ? '🏠' : d.type === 'credit' ? '💳' : '🏦'} />
                    <span className="grow">
                      {d.name}
                      <small>
                        {d.institution} · {GROUPS.find((g) => g.type === d.type)?.one ?? t('Loan')}
                        {d.order ? '' : d.min_only || d.status === 'full' ? ' · ' + t('left out of the payoff order') : d.type === 'mortgage' ? ' · ' + t('pay off last') : ''}
                      </small>
                    </span>
                    {/* The row says the three things worth a glance; the boxes and the fine print are behind Edit. */}
                    <span className="debt-sum">
                      <span>{d.apr ? `${d.apr}%` : t('No rate yet')}</span>
                      <small>{d.status === 'paid' ? t('Paid off') : d.status === 'full' ? t('Cleared monthly') : d.status === 'ok' && d.planMonths ? t('Paid off {when}', { when: monthsFromNow(d.planMonths) }) : d.status === 'ok' ? t('Payment too low') : t('Needs a payment')}</small>
                    </span>
                    <span className="num debt-bal">{cents(d.balance)}</span>
                    <More name={d.name} sub={cents(d.balance)} items={() => [
                      { label: openDebt.has(d.id) ? t('Close') : t('Edit'), hint: t('Rate, payment and the extra you add'), run: () => flipDebt(d.id) },
                      d.order > 1 && { label: t('Move up'), hint: t('Pay it off sooner. Switches to your own order.'), run: () => moveDebt(d.id, 'up') },
                      d.order && d.order < (p.compare?.count || 0) && { label: t('Move down'), hint: t('Pay it off later. Switches to your own order.'), run: () => moveDebt(d.id, 'down') },
                      d.balance > 0 && { label: t('Show its graph'), run: () => setGraph(d.id) },
                      { label: t('Upload a statement'), run: () => { setReadFor(d.id); setReading(true); } },
                      d.manual && { label: t('Remove'), danger: true, run: () => remove(d) },
                    ]} />
                  </div>
                  <div className="debt-fields">
                    {d.manual ? <NumField label={t('Balance')} value={d.balance} step={0.01} onSave={saveDebt(d.id, 'balance')} /> : null}
                    <NumField label={t('Rate (%)')} value={d.apr} step={0.01} placeholder={t('Add')} onSave={saveDebt(d.id, 'apr')} />
                    <NumField label={t('Monthly payment')} value={d.min_payment} step={1} placeholder={t('Add')} onSave={saveDebt(d.id, 'min_payment')} hint={d.type === 'mortgage' ? t('Principal and interest only, without escrow') : undefined} />
                    <NumField label={t('Extra you add every month')} value={d.extra_monthly || ''} allowBlank step={5} placeholder={t('None')} onSave={saveDebt(d.id, 'extra_monthly')} hint={d.type === 'mortgage' ? t('Extra principal on top of the payment') : t('On top of the payment, come what may')} />
                    <div className="payoff">
                      <span>{t('Estimated payoff')}</span>
                      {d.status === 'paid' && <b className="good">{t('Paid off')}</b>}
                      {d.status === 'missing' && <b className="sub">{t('Add the rate and payment')}</b>}
                      {d.status === 'full' && <><b className="good">{t('Cleared every month')}</b><small>{t("What it shows is this month's spending, so it has no payoff date and no place in the payoff order.")}</small></>}
                      {d.balance > 0 && <button type="button" className="link show-graph" onClick={() => setGraph(d.id)}>{t('Show graph')}</button>}
                      {d.status === 'ok' && (
                        <>
                          <b>{d.planMonths ? `${monthsFromNow(d.planMonths)} · ${duration(d.planMonths)}` : t('Payment too low to finish')}</b>
                          {d.planMonths && d.minMonths && d.planMonths < (d.standing?.months ?? d.minMonths) && (
                            <small>{t('With the payoff plan. If spare money goes elsewhere, see the dates below.')}</small>
                          )}
                          <small>{d.minMonths ? (d.type === 'mortgage' ? t('Regular payment only: {when}', { when: monthsFromNow(d.minMonths) }) : t('Minimums only: {when}', { when: monthsFromNow(d.minMonths) })) : t("Minimums only: never, the payment doesn't cover the interest")}</small>
                          {d.standing && d.standing.months != null && (
                            <small className="good">{t('Your extra {amount} a month by itself: paid off {when}', { amount: money(d.standing.extra), when: monthsFromNow(d.standing.months) })}{d.standing.sooner ? ', ' + t('{time} sooner', { time: duration(d.standing.sooner) }) : ''}{d.standing.interestSaved ? ', ' + t('saving about {amount} in interest', { amount: money(d.standing.interestSaved) }) : ''}.</small>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  {d.paid && d.balance > 0 && (d.paid.count > 0 || d.type === 'credit') && <PaidSoFar d={d} />}
                  {d.type === 'credit' && d.status !== 'paid' && (
                    <label className="hint-every paid-full"><input type="checkbox" checked={!!d.paid_full} onChange={(e) => saveDebt(d.id, 'paid_full')(e.target.checked as any)} /> {t('I pay this card in full every month')}</label>
                  )}
                  {d.student && <Forgiveness d={d} save={saveDebt} />}
                </div>
              ))}
            </div>
          );
        })}
        {p.debts.length === 0 && <Empty icon="💳" action={{ label: t('Add a debt by hand'), run: () => setAdding(true) }} quiet={{ label: t('Upload debt'), run: () => setReading(true) }}>{t('Cards and loans show up here with a payoff plan.')}</Empty>}
      </section>

      <div className="stack">
        <section className="card">
          <div className="card-head"><h2>{t('Where to put it')}</h2></div>
          <NumField
            label={t('Extra toward debt each month')} value={p.usingExcess ? '' : p.extra} allowBlank step={25}
            placeholder={t('{n} (your excess)', { n: Math.round(p.extra) })} onSave={saveSetting('extra_payment')}
            hint={p.usingExcess ? t('Using your full excess. Type a different amount to plan with less.') : t('Clear the box to use your full excess again.')}
          />
          {x.amount < 0 && p.usingExcess && <p className="sub">{t("Your budget and minimums are more than your typical income, so there's nothing extra to apply right now.")}</p>}
          {target ? (
            <div className="advice">
              <p>
                {p.extra + target.min_payment >= target.balance ? (
                  <><b>{t('Pay off {name} this month.', { name: target.name })}</b> {next
                    ? t('Its {balance} balance is your smallest, and your {extra} extra covers it, with the rest going to {next}.', { balance: cents(target.balance), extra: money(p.extra), next: next.name })
                    : t('Its {balance} balance is your smallest, and your {extra} extra covers it.', { balance: cents(target.balance), extra: money(p.extra) })}</>
                ) : (
                  <>{withEl(t("{put} on top of its {min} minimum. It's your smallest balance at {balance}, so it goes first.", { min: money(target.min_payment), balance: cents(target.balance) }), 'put', <b>{t('Put {amount} on {name}', { amount: money(p.extra), name: target.name })}</b>)}</>
                )}
              </p>
              <p>
                {withEl(target.minMonths
                  ? t('It would be paid off in {when} ({time}), not {min} on minimums alone.', { time: duration(target.planMonths), min: monthsFromNow(target.minMonths) })
                  : t('It would be paid off in {when} ({time}).', { time: duration(target.planMonths) }), 'when', <b>{monthsFromNow(target.planMonths)}</b>)}
              </p>
              {next && <p>{withEls(t('Then roll that whole payment into {name}, which would be gone by {when}.'), { name: <b>{next.name}</b>, when: <b>{monthsFromNow(next.planMonths)}</b> })}</p>}
              {mortgage && tot.debtFreeMonths != null && mortgage.planMonths && (
                <p>{withEl(mortgage.minMonths
                  ? t('After that, {amount} a month extra on the mortgage would finish it in {when}, {time} early.', { amount: money(mortgage.rollover), time: duration(mortgage.minMonths - mortgage.planMonths) })
                  : t('After that, {amount} a month extra on the mortgage would finish it in {when}.', { amount: money(mortgage.rollover) }), 'when', <b>{monthsFromNow(mortgage.planMonths)}</b>)}</p>
              )}
            </div>
          ) : (
            <p className="sub">{t('Add a rate and payment to your debts below to get a recommendation.')}</p>
          )}
          <small>{p.mode === 'rate' ? t('This follows highest rate first (the debt avalanche), with the mortgage last.') : p.mode === 'own' ? t('This follows the order you set, with the mortgage last.') : t('This follows the debt snowball: smallest balance first, regardless of interest rate, with the mortgage last.')} {t('Change it with "Pay off" above your debts.')}</small>
        </section>
      </div>

      <Fold id="debt-graph" title={t('Your debts over time')} note={t('A graph of everything you owe, heading to zero')}>
        <DebtsTogether />
      </Fold>
      <Fold id="debt-try" title={t('Try a different plan')} note={t('Two payoff orders side by side, and what an extra amount would do')}>
        <PlanTry plan={p} />
      </Fold>
      <Fold id="debt-excess" title={t('Excess money each month')} note={t('{amount}: how the extra you could put toward debt is worked out', { amount: `${x.amount < 0 ? '-' : ''}${money(Math.abs(x.amount))}` })}>
          <div className="row"><span className="grow">{t('Typical income')}<small>{t('Average of the last 3 full months')}</small></span><span className="num">{money(x.income)}</span></div>
          <div className="row"><span className="grow">{t('Monthly budget')}</span><span className="num">-{money(x.budget)}</span></div>
          {gig.on && <div className="row"><span className="grow">{t('Set aside for {gig} taxes', { gig: gig.name })}<small>{t('From the Taxes page')}</small></span><span className="num">-{money(x.taxSetAside)}</span></div>}
          <div className="row">
            <span className="grow">{t('Credit card minimums')}<small>{x.minsInBudget ? t('Already counted in your budget') : t('Loan and mortgage payments are already in your budget')}</small></span>
            <span className="num">{x.minsInBudget ? money(0) : `-${money(x.minimums)}`}</span>
          </div>
          <div className="row total"><span className="grow">{t('Excess')}</span><span className={`num ${x.amount >= 0 ? 'good' : 'bad'}`}>{x.amount < 0 ? '-' : ''}{money(Math.abs(x.amount))}</span></div>
          <label className="check">
            <input type="checkbox" checked={x.minsInBudget} onChange={(e) => saveSetting('mins_in_budget')(e.target.checked ? '1' : '0')} />
            {t('My budget already includes credit card payments')}
          </label>
      </Fold>
      {graph != null && <DebtGraph id={graph} onClose={() => setGraph(null)} onUpload={() => { setReadFor(graph); setGraph(null); setReading(true); }} />}
      {reading && <StatementReader forAccount={readFor ?? undefined} onClose={() => { setReading(false); if (readFor != null) { setGraph(readFor); setReadFor(null); } }} onSaved={reload} />}


      {adding && <AddDebt onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); }} />}
      <p className="fine">{t('Payoff dates are estimates. They assume fixed rates, no new charges, and the same payment every month.')}</p>
    </div>
  );
}
