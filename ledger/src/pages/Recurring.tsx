import { GO, jump } from '../go';
import { notePay } from '../PayAsk';
import { logoDomain } from '../logos';
import { inPhoneApp, inMacApp } from '../PhoneApp';
import { useState } from 'react';
import { api, cents, dayShort, daysUntil, money, useData, pct } from '../lib';
import { BillChange, ChangedTag, type BillTarget } from './BillChange';
import { CategoryPicker, Logo, LogoPicker, More, Skeleton, offerUndo, Empty, Tuck } from '../ui';
import { ChangeAhead } from '../ChangeAhead';
import { BillCalendar } from './BillCalendar';
import { t, plural, lang, locale } from '../i18n';
import { tn } from '../tNodes';

// Month names in the chosen language; in English they are January to December as before.
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(locale(), { month: 'long' }));
// "the 15th" in English; other languages write the day's number as it is.
const nth = (n: number) => (lang() === 'en' ? `${n}${['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th'}` : String(n));

// Adds a bill, or with `bill` changes one you added by hand.
// `on` is a day chosen on the calendar (YYYY-MM-DD): the form starts on that day of the month, with that
// date as the next due date should a rhythm of its own be picked, and sits inside the calendar's card.
function AddBill({ cats, onDone, onClose, bill, on }: { cats: any[]; onDone: () => void; onClose: () => void; bill?: any; on?: string }) {
  const [f, setF] = useState(bill
    ? { name: String(bill.name), amount: Number(bill.amount).toFixed(2), day: String(bill.day), how: bill.every_unit ? `${bill.every_unit}:${bill.every_n || 1}` : bill.month ? `y:${bill.month}` : '', anchor: bill.every_unit ? String(bill.next || bill.anchor || '') : '', category_id: String(bill.category_id) }
    : { name: '', amount: '', day: on ? String(Number(on.slice(8))) : '', how: '', anchor: on || '', category_id: String(cats.find((c) => c.fixed)?.id ?? cats[0]?.id ?? '') });
  // Its own rhythm (every so many weeks or months) is counted from a date; monthly and yearly bills go by the day of the month.
  const rhythm = /^(week|month):/.test(f.how);
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: any) => { setF({ ...f, [k]: e.target.value }); setErr(''); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return setErr(t('Enter a name for the bill.'));
    if (!(Number(f.amount) > 0)) return setErr(t('Enter an amount above 0.'));
    if (rhythm && !f.anchor) return setErr(t('Choose the next date it is due.'));
    if (!rhythm && !(Number(f.day) >= 1 && Number(f.day) <= 31)) return setErr(t('Enter the day of the month it is due, from 1 to 31.'));
    try {
      const body = { name: f.name, amount: f.amount, category_id: f.category_id, day: f.day, month: f.how.startsWith('y:') ? f.how.slice(2) : '', every: rhythm ? f.how : '', anchor: f.anchor };
      await api(bill ? `/api/recurrings/${bill.id}` : '/api/recurrings', { method: bill ? 'PATCH' : 'POST', body });
      onDone();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <form className={on ? 'bill-cal-add add-form' : 'card'} onSubmit={submit} noValidate>
      <div className="card-head"><h2>{bill ? t('Change {name}', { name: bill.name }) : on ? t('Add a bill due on the {nth}', { nth: nth(Number(on.slice(8))) }) : t('Add a bill')}</h2></div>
      {on && <p className="sub first">{t('It starts as a bill that comes every month on that day. Change "How often" if it comes less or more often.')}</p>}
      <div className="add-grid">
        <label>{t('Name')}<input type="text" value={f.name} onChange={set('name')} placeholder={t('Water bill')} autoFocus /></label>
        <label>{t('Amount')}<input type="number" min="0" step="0.01" inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder="45.00" /></label>
        <label>{t('How often')}
          <select value={f.how} onChange={set('how')}>
            <option value="">{t('Every month')}</option>
            <optgroup label={t('More or less often')}>
              <option value="week:1">{t('Every week')}</option>
              <option value="week:2">{t('Every 2 weeks')}</option>
              <option value="week:4">{t('Every 4 weeks')}</option>
              <option value="week:8">{t('Every 8 weeks')}</option>
              <option value="month:2">{t('Every 2 months')}</option>
              <option value="month:3">{t('Every 3 months')}</option>
              <option value="month:6">{t('Every 6 months')}</option>
            </optgroup>
            <optgroup label={t('Once a year')}>
              {MONTHS.map((m, i) => <option key={m} value={`y:${i + 1}`}>{t('Once a year, in {month}', { month: m })}</option>)}
            </optgroup>
          </select>
        </label>
        {rhythm
          ? <label>{t('Next due date')}<input type="date" value={f.anchor} onChange={set('anchor')} /></label>
          : <label>{t('Day of the month')}<input type="number" min="1" max="31" step="1" inputMode="numeric" value={f.day} onChange={set('day')} placeholder="15" /></label>}
        <label>{t('Category')}
          <CategoryPicker cats={cats} value={f.category_id} onChange={(id) => setF({ ...f, category_id: id })} />
        </label>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="add-actions">
        <button type="submit" className="primary">{bill ? t('Save') : t('Add bill')}</button>
        <button type="button" onClick={onClose}>{t('Cancel')}</button>
      </div>
    </form>
  );
}

export default function Recurring() {
  // (A hook, so it sits above the early returns below.)
  const [target, setTarget] = useState<BillTarget | null>(null);
  const { data: s, error, reload } = useData('/api/summary');
  const { data: cats } = useData<any[]>('/api/categories');
  const { data: ignored, reload: reloadIgnored } = useData<any[]>('/api/recurrings/ignored');
  const [adding, setAdding] = useState(false);
  // The hand-added bill being changed, if any.
  const [editing, setEditing] = useState<any>(null);
  const [renaming, setRenaming] = useState<string | number | null>(null);
  const [newName, setNewName] = useState('');
  // The bills as a list, or laid out on a month's calendar. Remembered on this device.
  const [view, setView] = useState<'list' | 'calendar'>(() => { try { return localStorage.getItem('ledger-bills-view') === 'calendar' ? 'calendar' : 'list'; } catch { return 'list'; } });
  const choose = (v: 'list' | 'calendar') => { setView(v); try { localStorage.setItem('ledger-bills-view', v); } catch { /* private window */ } };
  // The bill whose pay link is being typed (the address of the company's own payment page).
  const [linking, setLinking] = useState<string | number | null>(null);
  const [linkUrl, setLinkUrl] = useState('');
  // The bill whose "amount is changing" form is open (src/ChangeAhead.tsx).
  const [changing, setChanging] = useState<string | number | null>(null);
  const [linkErr, setLinkErr] = useState('');
  const [renameErr, setRenameErr] = useState('');
  if (error) return <p className="error">{error}</p>;
  if (!s) return <Skeleton tiles={0} cards={2} rows={6} />;

  const refresh = () => { reload(); reloadIgnored(); };
  // A yearly bill counts as a twelfth of its price each month.
  const monthly = s.upcoming.reduce((a: number, r: any) => a + (r.monthly ?? (r.month ? r.amount / 12 : r.amount)), 0);
  const yearlyOnes = s.upcoming.filter((r: any) => r.month);
  const yearlyTotal = yearlyOnes.reduce((a: number, r: any) => a + r.amount, 0);
  const yearlyNext = yearlyOnes[0];
  // Bills that cost more than last time (a subscription's price rise is the usual reason).
  const risen = s.upcoming.filter((r: any) => r.previous && r.amount > r.previous);
  const fullMonths = s.cashflow.slice(0, -1);
  const typicalIncome = fullMonths.reduce((a: number, m: any) => a + m.income, 0) / (fullMonths.length || 1);
  const week = s.upcoming.filter((r: any) => daysUntil(r.next) <= 7);
  // A new name is used everywhere this bill's payments appear; the bank's wording stays as the note.
  const rename = async (r: any) => {
    try {
      await api('/api/bills/rename', { method: 'POST', body: { current: r.name, name: newName, amount: r.amount, id: r.source === 'manual' ? r.id : undefined } });
      setRenaming(null); refresh();
    } catch (e: any) { setRenameErr(e.message); }
  };
  const saveLink = async (r: any, url: string) => {
    try { await api('/api/bills/link', { method: 'PUT', body: { name: r.name, url } }); setLinking(null); refresh(); }
    catch (e: any) { setLinkErr(e.message); }
  };
  const openLink = (r: any) => { setLinking(r.id); setLinkUrl(payUrl(r)); setLinkErr(''); };
  // Where a bill is paid: the link the household saved, or else the company's own website when Ledger already
  // knows it for this bill's logo. A guess is worked out here from the name, is never saved, and sends nothing.
  const guessUrl = (r: any) => { const d = r.pay_url ? null : logoDomain(r.name); return d && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) && !d.endsWith('.upload') ? `https://${d}` : ''; };
  const payUrl = (r: any) => r.pay_url || guessUrl(r);
  const site = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return t('its website'); } };
  // One pop-up changes a bill's amount or day, from the list's menu and from the calendar (BillChange.tsx).
  const targetOf = (r: any): BillTarget => ({ kind: 'bill', name: r.name, key: r.usual || r.next, date: r.next, amount: r.once?.amount ?? r.amount, usual: r.amount,
    moved: !!r.once?.to, set: r.once?.amount != null, estimate: !!r.variable || (!!r.seasonal && !r.known), source: r.source, id: r.id, seasonal: !!r.seasonal, rhythm: !!r.every_unit, day: Number(r.day) || 0 });
  // A charge Ledger took as this bill's payment (server/recurring.js, latestPayments), and the way to say it wasn't.
  const notIt = async (r: any) => { await api('/api/bills/not-paid', { method: 'POST', body: { name: r.name, tx_id: r.paid_by.id } }); refresh(); };
  const hide = async (r: any) => { await api('/api/recurrings/ignore', { method: 'POST', body: { merchant: r.merchant, amount: r.amount } }); refresh(); };
  const remove = async (r: any) => { const x = await api(`/api/recurrings/${r.id}`, { method: 'DELETE' }); refresh(); offerUndo(t('{name} removed.', { name: r.name }), x.undo); };
  const restore = async (id: number) => { await api(`/api/recurrings/ignore/${id}`, { method: 'DELETE' }); refresh(); };

  return (
    <div className="stack">
      {target && <BillChange target={target} onClose={() => setTarget(null)} onDone={refresh} />}
      <section className="tiles">
        <div className="tile"><div className="label">{t('Monthly total')}</div><div className="value">{money(monthly)}</div><div className="sub">{yearlyOnes.length ? t('{n} recurring charges, {yearly} yearly spread across the year', { n: s.upcoming.length, yearly: yearlyOnes.length }) : t('{n} recurring charges', { n: s.upcoming.length })}</div></div>
        <div className="tile"><div className="label">{t('Yearly total')}</div><div className="value">{money(monthly * 12)}</div><div className="sub">{t('at current prices')}</div></div>
        <div className="tile"><div className="label">{t('Due in 7 days')}</div><div className="value">{money(week.reduce((a: number, r: any) => a + r.amount, 0))}</div><div className="sub">{plural(week.length, '{n} charge', '{n} charges')}</div></div>
        <div className="tile"><div className="label">{t('Share of income')}</div><div className="value">{pct(typicalIncome ? Math.round((monthly / typicalIncome) * 100) / 100 : 0)}</div><div className="sub">{t('of typical monthly pay')}</div></div>
      </section>

      {/* Two things worth a glance: bills whose price went up, and what the once-a-year bills come to each month. */}
      {(risen.length > 0 || yearlyOnes.length > 0) && (
        <section className="card">
          <div className="card-head"><h2>{t('Worth knowing')}</h2></div>
          {risen.length > 0 && (
            <>
              <div className="group-head"><span>{t('Prices that went up')}</span><span className="num">{t('{amount} more a month', { amount: money(risen.reduce((a: number, r: any) => a + (r.amount - r.previous), 0)) })}</span></div>
              {risen.map((r: any) => <div key={`up-${r.id}`} className="row"><Logo edit name={r.name} fallback={r.icon} /><span className="grow wrap">{r.name}<small>{t('was {before}, now {after}', { before: cents(r.previous), after: cents(r.amount) })}</small></span><span className="num bad">+{cents(r.amount - r.previous)}</span></div>)}
            </>
          )}
          {yearlyOnes.length > 0 && (
            <>
              <div className="group-head"><span>{t('Once-a-year bills')}</span><span className="num">{t('{amount} a year', { amount: money(yearlyTotal) })}</span></div>
              <p className="sub">{tn(t('Putting {monthly} aside covers all {n} of them without a scramble when each comes round. The next is {name}, {amount}, due {day}. A savings goal on the {accounts} page is a good place to keep it.'), { monthly: <b>{t('{amount} a month', { amount: money(yearlyTotal / 12) })}</b>, n: yearlyOnes.length, name: yearlyNext.name, amount: cents(yearlyNext.amount), day: dayShort(yearlyNext.next), accounts: <a href="#accounts" onClick={jump(GO.goals)}>{t('Accounts')}</a> })}</p>
            </>
          )}
        </section>
      )}

      <div className="seg demo-pick bills-view" role="group" aria-label={t('How to show your bills')} data-go="bills-view">
        <button type="button" className={view === 'list' ? 'on' : ''} onClick={() => choose('list')}>{t('List')}</button>
        <button type="button" className={view === 'calendar' ? 'on' : ''} onClick={() => choose('calendar')}>{t('Calendar')}</button>
      </div>
      {view === 'calendar' && (
        <section className="card">
          <BillCalendar addForm={cats ? (date, close, done) => <AddBill key={date} on={date} cats={cats.filter((c) => c.kind === 'expense')} onClose={close} onDone={() => { done(); refresh(); }} /> : undefined} />
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h2>{t('Next charges')}</h2>
          {!adding && <button data-tour="add-bill" onClick={() => setAdding(true)}>{t('Add a bill')}</button>}
        </div>
        {s.upcoming.length === 0 && (
          <>
            <Empty icon="🔁" action={{ label: t('Add a bill'), run: () => (document.querySelector('[data-tour="add-bill"]') as HTMLElement | null)?.click() }}>{t("Bills and subscriptions show up here once they've come out twice.")}</Empty>
            <Tuck q={t('How Ledger finds them')}>{t("Ledger looks for charges from the same company about a month apart, so it needs at least two months of history. A bill it hasn't found yet can be added by hand.")}</Tuck>
          </>
        )}
        {s.upcoming.map((r: any) => {
          const n = daysUntil(r.next);
          return (
            <div key={r.id} className="row">
              <Logo edit name={r.name} fallback={r.icon} />
              <span className="grow wrap">
                {renaming === r.id ? (
                  <form className="bill-rename" onSubmit={(e) => { e.preventDefault(); rename(r); }}>
                    <input value={newName} autoFocus maxLength={60} aria-label={t('New name for {name}', { name: r.name })} placeholder={t("Leave blank for the bank's name")}
                      onChange={(e) => setNewName(e.target.value)} onFocus={(e) => e.target.select()} onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)} />
                    <button type="submit" className="primary">{t('Save')}</button>
                    <button type="button" onClick={() => setRenaming(null)}>{t('Cancel')}</button>
                  </form>
                ) : r.name}
                {renaming === r.id && renameErr && <small className="bad" role="alert">{renameErr}</small>}
                <small>
                  {renaming !== r.id && <span className="wide-only"><button className="link" onClick={() => { setRenaming(r.id); setNewName(r.name); setRenameErr(''); }} aria-label={t('Rename {name}', { name: r.name })}>{t('Rename')}</button> · <LogoPicker name={r.name} /> · </span>}
                  {r.category}{r.rhythm ? ` · ${r.rhythm}` : r.month ? ` · ${t('once a year, {month} {day}', { month: MONTHS[r.month - 1], day: r.day })}` : ''}
                  {r.seasonal
                    ? <> · {r.known ? t('exact amount, from the bill dated {day}', { day: dayShort(r.billed) }) : t('estimated from past bills for this time of year')}<span className="wide-only"> · <button className="link" onClick={() => hide(r)}>{t('Not a bill')}</button></span></>
                    : r.source === 'found'
                    ? <> · {r.variable ? t('found in your transactions ({n} payments, amount varies)', { n: r.count }) : t('found in your transactions ({n} payments)', { n: r.count })}<span className="wide-only"> · <button className="link" onClick={() => hide(r)}>{t('Not a bill')}</button></span></>
                    : <><span className="wide-only"> · <button className="link" onClick={() => { setAdding(false); setEditing(r); scrollTo({ top: 0, behavior: 'smooth' }); }}>{t('Edit')}</button> · <button className="link" onClick={() => remove(r)}>{t('Remove')}</button></span></>}
                </small>
                {r.paid_by && (
                  // The amount only when it differs from the bill's, which is when it's worth checking.
                  <small className="bill-paid"><span className="paid-mark" aria-hidden="true">✓ </span>{t('Paid {day}', { day: dayShort(r.paid_by.date) })} · {r.paid_by.merchant}{Math.abs(r.paid_by.amount - r.amount) >= 0.005 ? `, ${cents(r.paid_by.amount)}` : ''}
                    <span className="bill-paid-sep" aria-hidden="true"> · </span><button className="link" onClick={() => notIt(r)} aria-label={t("That wasn't it, {name}", { name: r.name })}>{t("That wasn't it")}</button></small>
                )}
                {r.forecast?.length > 0 && (
                  <small>{t('Then {list}', { list: r.forecast.map((f: any, i: number) => `${i ? ', ' : ''}${f.known ? t('{amount} on {day}', { amount: money(f.amount), day: dayShort(f.date) }) : t('about {amount} on {day}', { amount: money(f.amount), day: dayShort(f.date) })}`).join('') })}</small>
                )}
                {linking === r.id ? (
                  <form className="bill-rename bill-link" onSubmit={(e) => { e.preventDefault(); saveLink(r, linkUrl); }}>
                    <input type="url" inputMode="url" autoFocus value={linkUrl} placeholder={t('https://… the page where you pay it')} aria-label={t('Where {name} is paid', { name: r.name })}
                      onChange={(e) => setLinkUrl(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setLinking(null)} />
                    <button type="submit" className="primary">{t('Save')}</button>
                    {r.pay_url && <button type="button" onClick={() => saveLink(r, '')}>{t('Remove')}</button>}
                    <button type="button" onClick={() => setLinking(null)}>{t('Cancel')}</button>
                  </form>
                ) : (
                  <small className="wide-only bill-pay" data-go="bill-pay">
                    {payUrl(r) ? <><a className="link" href={payUrl(r)} target="_blank" rel="noopener noreferrer" title={r.pay_url ? undefined : t("Ledger's guess from the bill's name. Change the link if it is the wrong site.")} onClick={() => notePay(r.name, r.amount, r.pay_from)}>{t('Pay it at {site}', { site: site(payUrl(r)) })} ↗</a> · <button className="link" onClick={() => openLink(r)}>{t('Change the link')}</button></>
                      : <button className="link" onClick={() => openLink(r)}>{t('Add a pay link')}</button>}
                  </small>
                )}
                {linking === r.id && linkErr && <small className="bad" role="alert">{linkErr}</small>}
                {linking === r.id && <small>{t("Ledger doesn't pay anything. This only opens the company's own page.")}</small>}
                {changing !== r.id && !r.seasonal && <small className="wide-only"><button className="link" data-go="bill-change" onClick={() => setChanging(r.id)}>{t('Its amount is changing')}</button></small>}
                <ChangeAhead kind="bill" name={r.name} changes={r.changes} open={changing === r.id} onClose={() => setChanging(null)} onChanged={refresh} />
                {r.once && <ChangedTag moved={!!r.once.to} set={r.once.amount != null} amount={r.once.amount ?? r.amount} from={r.usual} />}
                {r.previous && <small className={r.amount > r.previous ? 'bad' : 'good'}>{r.amount > r.previous ? t('Up from {amount} last time', { amount: cents(r.previous) }) : t('Down from {amount} last time', { amount: cents(r.previous) })}</small>}
              </span>
              <span style={{ textAlign: 'right' }}>
                <span className="num">{r.once?.amount == null && r.variable ? '~' : ''}{cents(r.once?.amount ?? r.amount)}</span>
                <small>{n === 0 ? t('Today') : n === 1 ? t('Tomorrow') : dayShort(r.next)}</small>
              </span>
              {/* On a phone the row's links are behind this one button. */}
              <More name={r.name} sub={`${cents(r.amount)} · ${r.category}`} items={() => [
                payUrl(r) && { label: t('Pay it'), hint: (inPhoneApp() && !inMacApp() ? t('Opens {site} here, inside Ledger', { site: site(payUrl(r)) }) : t('Opens {site}', { site: site(payUrl(r)) })) + (r.pay_url ? '' : t(". Ledger's guess: change the link if it is the wrong site")), run: () => { notePay(r.name, r.amount, r.pay_from); window.open(payUrl(r), '_blank', 'noopener,noreferrer'); } },
                { label: t('Change amount or date'), hint: t('Just this time, or from now on'), run: () => setTarget(targetOf(r)) },
                r.source === 'manual' && !r.seasonal && { label: t('Edit'), hint: t('Name, category or how often'), run: () => { setAdding(false); setEditing(r); scrollTo({ top: 0 }); } },
                { label: t('Rename'), hint: t("Used everywhere this bill's payments appear"), run: () => { setRenaming(r.id); setNewName(r.name); setRenameErr(''); } },
                { label: t('Change the icon'), run: () => dispatchEvent(new CustomEvent('ledger-logo-edit', { detail: { key: r.name, label: String(r.name).trim() } })) },
                { label: payUrl(r) ? t('Change the pay link') : t('Add a pay link'), hint: t('The page where you pay this bill'), run: () => openLink(r) },
                !r.seasonal && { label: t('Its amount is changing'), hint: t('A new amount that starts on a day ahead'), run: () => setChanging(r.id) },
                r.source === 'manual' && !r.seasonal ? { label: t('Remove'), danger: true, run: () => remove(r) } : { label: t('Not a bill'), hint: t('Hides it from this list'), run: () => hide(r) },
              ]} />
            </div>
          );
        })}
      </section>

      {adding && cats && <AddBill cats={cats.filter((c) => c.kind === 'expense')} onClose={() => setAdding(false)} onDone={() => { setAdding(false); refresh(); }} />}
      {editing && cats && <AddBill key={editing.id} bill={editing} cats={cats.filter((c) => c.kind === 'expense')} onClose={() => setEditing(null)} onDone={() => { setEditing(null); refresh(); }} />}

      {ignored && ignored.length > 0 && (
        <section className="card">
          <div className="card-head"><h2>{t('Hidden')}</h2></div>
          <p className="sub first">{t('Charges you marked as not a bill.')}</p>
          {ignored.map((i) => (
            <div key={i.id} className="row">
              <span className="grow">{i.merchant}</span>
              <span className="num sub">{cents(i.amount)}</span>
              <button className="link" onClick={() => restore(i.id)}>{t('Show again')}</button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
