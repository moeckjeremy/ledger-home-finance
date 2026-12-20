import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useState } from 'react';
import { api, cents, compact, dayShort, money, monthShort, useData, useOwners } from '../lib';
import { GoalsCard } from './Goals';
import { goTo } from '../go';
import { evenTicks, changeSign, changeTone } from '../chartTicks';
import { AllowanceCard } from './Allowance';
import { InvestmentsCard } from './Investments';
import { PropertyValue, KINDS as CAR_KINDS, HOLDS as CAR_HOLDS, ruleRate } from './PropertyValue';
import { StatementCheck } from './StatementCheck';
import { CardCredits, CardCreditsLine, type Card } from './CardCredits';
import { Logo, MoneyInput, More, Skeleton, reducedMotion, sure, offerUndo, DragList, GripDots, useDragOrder } from '../ui';
import { GuideLink } from '../GuideLink';
import { t, plural, lang } from '../i18n';
import { withEl } from './Dashboard';

const GROUPS = [
  { title: t('Cash'), types: ['checking', 'savings'] },
  { title: t('Investments'), types: ['investment'] },
  { title: t('Health savings'), types: ['hsa'] },
  { title: t('Home and property'), types: ['property'] },
  { title: t('Credit cards'), types: ['credit'] },
  { title: t('Loans'), types: ['auto', 'loan', 'mortgage'] },
  { title: t('Insurance'), types: ['insurance'], note: t('not counted in net worth') },
];

// One account in the list. "Rename" swaps the name for a text box; Enter saves, Escape cancels.
function AccountRow({ a, sync, onChanged, first, last, drag, cc, ccReload }: { a: any; sync?: string; onChanged: () => void; first?: boolean; last?: boolean; drag?: ReturnType<typeof useDragOrder>; cc?: Card; ccReload?: () => void }) {
  const move = async (dir: 'up' | 'down') => { try { await api(`/api/accounts/${a.id}/move`, { method: 'POST', body: { dir } }); onChanged(); } catch { /* the row stays where it was */ } };
  const owners = useOwners();
  const setOwner = async (owner: string) => { try { await api(`/api/accounts/${a.id}/owner`, { method: 'PATCH', body: { owner } }); onChanged(); owners.reload(); dispatchEvent(new CustomEvent('ledger-refresh')); } catch { /* the row stays as it was */ } };
  // "Leave out of the budget" (server/offbudget.js): its spending stops counting; the balance still shows.
  const canLeaveOut = ['checking', 'savings', 'credit'].includes(a.type);
  const setOut = async (out: boolean) => { try { await api(`/api/accounts/${a.id}/budget`, { method: 'PATCH', body: { out } }); onChanged(); dispatchEvent(new CustomEvent('ledger-refresh')); } catch { /* the row stays as it was */ } };
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(a.name);
  const [err, setErr] = useState('');
  // An account kept by hand: its balance can be typed in to correct it, and it can be removed while empty.
  const byHand = !!a.manual && a.type !== 'cash' && a.type !== 'insurance';
  const owed = ['credit', 'auto', 'loan', 'mortgage'].includes(a.type);
  const [setting, setSetting] = useState(false);
  const [checking, setChecking] = useState(false);
  const checkable = ['checking', 'savings', 'credit', 'hsa'].includes(a.type);
  const [bal, setBal] = useState('');
  // A home, vehicle or other property: a value typed by hand, and a saved link to wherever it is checked.
  const property = a.type === 'property';
  // Just added with "Look it up each month" chosen: its panel opens by itself, at the lookup's steps.
  const [fresh] = useState<'' | 'auto' | 'dep'>(() => { try { const v = sessionStorage.getItem('ledger-value-how') || ''; const [id, way] = v.split(':'); if (id === String(a.id)) { sessionStorage.removeItem('ledger-value-how'); return way === 'dep' ? 'dep' : 'auto'; } } catch { /* private window */ } return ''; });
  const [how, setHow] = useState(!!fresh);
  // Card credits (server/cardcredits.js): a credit card's own panel. The dashboard's line opens it by leaving the
  // card's id here before it moves to this page.
  const isCard = a.type === 'credit';
  const [credits, setCredits] = useState(() => { try { if (isCard && sessionStorage.getItem('ledger-card-credits') === String(a.id)) { sessionStorage.removeItem('ledger-card-credits'); return true; } } catch { /* private window */ } return false; });
  const linkSite = (() => { try { return new URL(a.value_link).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  const saveBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api(`/api/accounts/${a.id}/balance`, { method: 'PUT', body: { balance: bal === '' ? '' : Number(bal) } }); setSetting(false); setErr(''); onChanged(); }
    catch (e: any) { setErr(e.message || t('Could not save the balance.')); }
  };
  const remove = async () => {
    try { const r = await api(`/api/accounts/${a.id}`, { method: 'DELETE' }); onChanged(); offerUndo(t('{name} removed.', { name: a.name }), r.undo); } catch (e: any) { alert(e.message); }
  };
  const save = async (value: string) => {
    try { await api(`/api/accounts/${a.id}/name`, { method: 'PATCH', body: { name: value } }); setEditing(false); setErr(''); onChanged(); }
    catch (e: any) { setErr(e.message || t('Could not save the name.')); }
  };
  return (
    <div className={`acct-item ${drag?.held === a.id ? 'held' : ''}`} data-drag={a.id} style={drag?.style(a.id)}>
    <div className="row" data-acct={a.id} data-go={[canLeaveOut ? 'account-row' : '', byHand ? 'by-hand' : '', isCard ? 'card' : ''].filter(Boolean).join(' ') || undefined}>
      {drag && (!(first && last) ? <button {...drag.grip(a.id, a.name)}><GripDots /></button> : <span className="grip-slot" aria-hidden="true" />)}
      <Logo edit as={`account ${a.id}`} also={[a.name, `${a.name} payment`]} name={`${a.institution} ${a.bank_name || a.name}`} fallback={a.institution[0]} />
      {editing ? (
        <form className="grow rename" onSubmit={(e) => { e.preventDefault(); save(name); }}>
          <input type="text" value={name} maxLength={80} autoFocus onFocus={(e) => e.target.select()} aria-label={t('Name for {name}', { name: a.bank_name || a.name })}
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setName(a.name); setEditing(false); } }} />
          <button type="submit" className="primary">{t('Save')}</button>
          <button type="button" onClick={() => { setName(a.name); setEditing(false); }}>{t('Cancel')}</button>
          {a.bank_name && <button type="button" className="link" onClick={() => save('')}>{t("Use bank's name")}</button>}
          {err && <small className="error">{err}</small>}
        </form>
      ) : (
        <span className="grow">{sync ? <>{a.name.split(' ').slice(0, -1).join(' ')} <span className="acct-last">{a.name.split(' ').slice(-1)[0]}<button type="button" className="acct-light" title={t('{problem}. See it in Settings.', { problem: sync })} aria-label={t('{problem}. See it in Settings.', { problem: sync })} onClick={() => goTo({ page: 'connections', fold: 'accounts', at: `.sync-bank:has([data-sync-acct="${a.id}"])` })}><i className="sync-light off" aria-hidden="true" /></button></span></> : a.name}
          <small>{a.institution}{a.bank_name ? ` · ${a.bank_name}` : ''}<span className="wide-only"> · <button className="link" onClick={() => { setName(a.name); setEditing(true); }}>{t('Rename')}</button>
            {owners.list.length > 1 && <> · <select className="owner-pick" aria-label={t('Whose account {name} is', { name: a.name })} value={a.owner || 'joint'} onChange={(e) => setOwner(e.target.value)}>{owners.list.map((w) => <option key={w} value={w}>{owners.possessive(w)}</option>)}</select></>}
            {byHand && <> · <button className="link" data-go="set-balance" onClick={() => { setBal(Math.abs(a.balance).toFixed(2)); setErr(''); setSetting(!setting); }}>{property ? t('Set value') : t('Set balance')}</button> · <button className="link" onClick={remove}>{t('Remove')}</button></>}
            {property && <> · {a.value_link && <><a className="link" href={a.value_link} target="_blank" rel="noopener noreferrer">{t('Check its value at {site} ↗', { site: linkSite })}</a> · </>}<button className="link" data-go="value-link" onClick={() => { setErr(''); setHow(!how); }}>{t('How its value is kept')}</button></>}
            {checkable && <> · <button className="link" onClick={() => setChecking(!checking)}>{t('Check a statement')}</button></>}
            {isCard && <> · <button className="link" data-go="card-credits-link" onClick={() => setCredits(!credits)}>{t('Card credits')}</button></>}
            {canLeaveOut && <> · <button className="link" data-go="off-budget" title={a.off_budget ? t('Count its spending in your budgets and totals again') : t("Keep showing its balance, but don't count its spending in your budgets and totals")} onClick={() => setOut(!a.off_budget)}>{a.off_budget ? t('Count in the budget') : t('Leave out of the budget')}</button></>}
          </span></small>
          {isCard && !credits && <CardCreditsLine card={cc} onOpen={() => setCredits(true)} />}
          {a.off_budget ? <small className="sub off-budget-note">{t("Left out of the budget: its spending isn't counted, its balance still is.")}</small> : null}
          {checkable && a.checked && !checking && <small className={a.checked.gap === 0 ? 'good' : 'sub'}>{a.checked.gap === 0 ? t('✓ Matches the statement to {day}', { day: dayShort(a.checked.end) }) : t('The statement to {day} was {amount} out when last checked', { day: dayShort(a.checked.end), amount: cents(Math.abs(a.checked.gap)) })}</small>}
          {byHand && setting && (
            <form className="rename set-balance" onSubmit={saveBalance}>
              <label>{owed ? t('Owed on it today') : property ? t("What it's worth today") : t("What's in it today")}<MoneyInput value={bal} placeholder="0.00" onChange={setBal} /></label>
              <button type="submit" className="primary">{t('Save')}</button>
              <button type="button" onClick={() => setSetting(false)}>{t('Cancel')}</button>
              {err && <small className="error">{err}</small>}
              <small>{property ? (a.value_auto ? t('Typing a value switches the monthly lookup off for this one, so your figure stays.') : t('It stays at this value until you change it. Net worth follows from the day you change it.')) : a.base_date ? t('From here the balance follows what you enter on this account.') : t('This balance stays as typed until you change it again.')}</small>
            </form>
          )}
          {property && a.value_auto ? <small className="sub">{a.value_at ? t('Looked up each month at RentCast, last on {day}.', { day: dayShort(a.value_at) }) : t('Looked up each month at RentCast.')}</small> : null}
          {property && a.dep_rate > 0 ? <small className="sub">{t('Lowered a little each month by a rule of thumb: {rate}', { rate: a.dep_use === 'auto' ? t('{n}% a year for now', { n: a.dep_rate }) : t('{n}% a year', { n: a.dep_rate }) })}{a.dep_date ? t(', from {amount} on {day}', { amount: money(a.dep_base), day: dayShort(a.dep_date) }) : ''}. {t('An estimate, not a Kelley Blue Book value.')}</small> : null}
          {property && a.value_note === 'typed' ? <small className="sub">{t('The monthly lookup switched off when you typed a value. It can be switched back on under "How its value is kept".')}</small> : null}
        </span>
      )}
      <span className="num">{cents(a.balance)}</span>
      {/* On a phone the row's links are behind this one button. */}
      {!editing && <More name={a.name} sub={`${a.institution} · ${cents(a.balance)}`} items={() => [
        { label: t('Rename'), run: () => { setName(a.name); setEditing(true); } },
        !first && { label: t('Move up'), hint: t('One place higher in this list'), run: () => move('up') },
        !last && { label: t('Move down'), run: () => move('down') },
        ...owners.list.filter((w) => w !== (a.owner || 'joint')).map((w) => ({ label: w !== 'you' && w !== 'spouse' ? t('Mark as shared') : t('Mark as {who}', { who: owners.possessive(w) }), hint: t('Whose account this is'), run: () => setOwner(w) })),
        { label: t('Change the icon'), run: () => dispatchEvent(new CustomEvent('ledger-logo-edit', { detail: { key: `account ${a.id}`, label: a.name } })) },
        canLeaveOut && (a.off_budget
          ? { label: t('Count in the budget'), hint: t('Its spending counts in your budgets and totals again'), run: () => setOut(false) }
          : { label: t('Leave out of the budget'), hint: t("Its balance still shows; its spending isn't counted"), run: () => setOut(true) }),
        checkable && { label: t('Check a statement'), hint: t('Compare a stretch with what the bank printed'), run: () => setChecking(true) },
        isCard && { label: t('Card credits'), hint: t("What's left of the card's credits"), run: () => setCredits(true) },
        property && a.value_link && { label: t('Check its value'), hint: t('Opens {site}', { site: linkSite }), run: () => { window.open(a.value_link, '_blank', 'noopener,noreferrer'); } },
        byHand && { label: property ? t('Set value') : t('Set balance'), hint: property ? t('What it is worth today') : t('Correct what is in it today'), run: () => { setBal(Math.abs(a.balance).toFixed(2)); setErr(''); setSetting(true); } },
        property && { label: t('How its value is kept'), hint: a.value_auto ? t('Looked up each month') : t('Typed by hand, or looked up each month'), run: () => { setErr(''); setHow(true); } },
        byHand && { label: t('Remove'), danger: true, run: remove },
      ]} />}
    </div>
    {/* Under the row at the card's full width: inside the row it is squeezed into the name's column. */}
    {property && how && <PropertyValue a={a} start={fresh || undefined} onChanged={onChanged} onClose={() => setHow(false)} />}
    {checking && <StatementCheck a={a} onClose={() => { setChecking(false); onChanged(); }} />}
    {isCard && credits && <CardCredits accountId={a.id} card={cc} onChanged={() => ccReload?.()} onClose={() => setCredits(false)} />}
    </div>
  );
}

const KINDS = [['checking', t('Checking')], ['savings', t('Savings')], ['credit', t('Credit card')], ['investment', t('Investment or retirement')], ['hsa', t('Health savings')], ['property', t('A home, vehicle or other property')]];

/** Adds an account you keep yourself, for one the bank connection can't reach or a household without one. */
function AddAccount({ onChanged }: { onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', type: 'checking', balance: '' });
  const [err, setErr] = useState('');
  // A property: its value typed here, or left to the monthly lookup, which is set up straight after adding.
  const [how, setHow] = useState<'hand' | 'auto' | 'dep'>('hand');
  const auto = f.type === 'property' && how === 'auto';
  const dep = f.type === 'property' && how === 'dep';
  // A vehicle lowered each month is set up here in one go (the same vehicle details were once asked for
  // twice, when the form was followed by a second panel asking how its value is kept all over again).
  const [car, setCar] = useState({ year: '', kind: 'car', hold: 'average', miles: '' });
  const [yearTyped, setYearTyped] = useState(false);
  const thisYear = new Date().getFullYear();
  const yearOk = /^\d{4}$/.test(car.year) && Number(car.year) >= 1980 && Number(car.year) <= thisYear + 1;
  const worth = Number(f.balance) || 0;
  const rate = dep && yearOk ? ruleRate(Number(car.year), car.kind, null, thisYear, car.hold) : 0;
  // A year in the name ("2019 Escape") fills the model year, unless they typed one themselves.
  const setName = (name: string) => {
    const y = name.match(/\b(19[89]\d|20\d\d)\b/)?.[1];
    setF({ ...f, name }); setErr('');
    if (y && !yearTyped && Number(y) <= thisYear + 1) setCar((c) => ({ ...c, year: y }));
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dep && !(worth > 0)) return setErr(t("Type what it's worth today, so there is a value to lower."));
    if (dep && !yearOk) return setErr(t('Enter the model year, such as 2021.'));
    try {
      const made = await api('/api/setup/account', { method: 'POST', body: { ...f, balance: auto || f.balance === '' ? 0 : Number(f.balance) } });
      if (dep) {
        // Everything was asked for above, so nothing more opens: the lowering and the first odometer reading are saved now.
        try {
          await api(`/api/accounts/${made.id}/depreciate`, { method: 'PUT', body: { on: true, use: 'auto', year: Number(car.year), kind: car.kind, hold: car.hold } });
          if (car.miles) await api(`/api/vehicles/${made.id}/odometer`, { method: 'POST', body: { miles: car.miles } });
        } catch { try { sessionStorage.setItem('ledger-value-how', `${made.id}:dep`); } catch { /* they open it from the row */ } }
      }
      // A home for the monthly lookup still opens "How its value is kept" at its steps (the row reads this as it appears).
      if (auto) { try { sessionStorage.setItem('ledger-value-how', `${made.id}:auto`); } catch { /* private window: they open it from the row */ } }
      setF({ name: '', type: f.type, balance: '' }); setCar({ year: '', kind: 'car', hold: 'average', miles: '' }); setYearTyped(false); setHow('hand'); setOpen(false); setErr(''); onChanged();
    }
    catch (e: any) { setErr(e.message); }
  };
  if (!open) return <div className="add-account"><button onClick={() => setOpen(true)} data-go="add-by-hand">{t('Add an account by hand')}</button><small>{t("For an account the bank connection can't reach, or if you don't use one, and for a home, vehicle or other property you own. Loans and other debts are added on the Debt page.")}</small><GuideLink id="account" /></div>;
  return (
    <form className="add-account open" onSubmit={add} noValidate>
      <b>{t('Add an account by hand')}</b>
      <div className="edit-fields">
        <label>{t('Name')}<input type="text" value={f.name} maxLength={80} placeholder={f.type === 'property' ? (how === 'dep' ? t('Family car') : t('Our house')) : t('Checking')} autoFocus onChange={(e) => setName(e.target.value)} /></label>
        <label>{t('Kind')}<select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        {!auto && <label>{f.type === 'credit' ? t('Owed on it today') : f.type === 'property' ? t("What it's worth today") : t("What's in it today")}<MoneyInput value={f.balance} placeholder="0.00" onChange={(v) => setF({ ...f, balance: v })} /></label>}
      </div>
      {f.type === 'property' && (
        <div className="value-choice" role="radiogroup" aria-label={t('How its value is kept')} data-go="value-choice">
          <label className={how === 'hand' ? 'on' : ''}><input type="radio" name="value-how" checked={how === 'hand'} onChange={() => setHow('hand')} /><span><b>{t("I'll type its value")}</b><small>{t('For a home, a vehicle or anything else. Buttons open Zillow or Kelley Blue Book in your own browser when you want to check it.')}</small></span></label>
          <label className={how === 'auto' ? 'on' : ''}><input type="radio" name="value-how" checked={how === 'auto'} onChange={() => setHow('auto')} /><span><b>{t('Look it up each month')}</b><small>{t("For a home in the United States. Ledger asks RentCast, a property data service, once a month. It needs a free key you make there and the home's address, which is sent to RentCast. The steps come next.")}</small></span></label>
          <label className={how === 'dep' ? 'on' : ''}><input type="radio" name="value-how" checked={how === 'dep'} onChange={() => setHow('dep')} /><span><b>{t('Lower it a little each month')}</b><small>{t('For a car or truck. Its value drops a little each month, as cars lose value, from the few details asked just below. An estimate, not a Kelley Blue Book value. Nothing is sent anywhere.')}</small></span></label>
        </div>
      )}
      {dep && (
        <div className="car-facts" data-go="car-facts">
          <div className="add-grid">
            <label className="field"><span>{t('Model year')}</span><input type="text" inputMode="numeric" maxLength={4} value={car.year} placeholder={String(thisYear - 5)} onChange={(e) => { setYearTyped(true); setCar({ ...car, year: e.target.value.replace(/\D/g, '') }); setErr(''); }} /></label>
            <label className="field"><span>{t('What kind of vehicle')}</span><select value={car.kind} onChange={(e) => setCar({ ...car, kind: e.target.value })}>{CAR_KINDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
            <label className="field"><span>{t('Odometer today, in miles (optional)')}</span><input type="text" inputMode="numeric" value={car.miles} onChange={(e) => setCar({ ...car, miles: e.target.value.replace(/[^0-9,]/g, '') })} /></label>
            <label className="field" style={{ gridColumn: '1 / -1' }}><span>{t('How well does this model hold its value?')}</span><select value={car.hold} onChange={(e) => setCar({ ...car, hold: e.target.value })}>{CAR_HOLDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          </div>
          {rate > 0 && <small>{withEl(worth > 0 ? t('{rate} for now: {now} today would be about {later} in a year.', { now: money(worth), later: money(Math.round(worth * (1 - rate / 100))) }) : t('{rate} for now.'), 'rate', <b>{t('{n}% a year', { n: rate })}</b>)} {t('That is all Ledger needs: nothing more is asked after you add it. The rate, a VIN lookup and where the figure comes from are under "How its value is kept" on its row.')}</small>}
        </div>
      )}
      {f.type === 'property'
        ? <small>{auto ? t('Give it a name such as "Our house". The address is asked for in the next step, in its own box, so it needn\'t go in the name.') : t('Your net worth then counts it beside the mortgage or loan that paid for it. Update it whenever you like with "Set value".')} {t('You can switch between the two later with "How its value is kept" on its row.')}</small>
        : <small>{t('Its balance then follows the purchases, deposits and transfers you enter on it. You can correct it at any time with "Set balance".')}</small>}
      {err && <p className="error" role="alert">{err}</p>}
      <div className="add-actions"><button type="submit" className="primary">{auto ? t('Add it and set up the lookup') : dep ? t('Add it') : t('Add account')}</button><button type="button" onClick={() => setOpen(false)}>{t('Cancel')}</button></div>
    </form>
  );
}

/** What each adult has, owes and has spent this month, once any account has been marked as someone's own. */
/**
 * How long the household's savings would last at its usual spending (server/cushion.js). One figure and
 * how it was worked out. No target and no advice: the page never says how many months is enough.
 */
function CushionCard() {
  const { data: c } = useData<any>('/api/cushion');
  if (!c?.ready) return null;
  const n = (v: number) => (v >= 10 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, ''));
  const word = (v: number) => (Number(n(v)) === 1 ? t('month') : t('months'));
  // "{n} months", with the figure as shown (one decimal below ten); 1 month is the only singular.
  const span = (v: number) => (Number(n(v)) === 1 ? t('{n} month', { n: n(v) }) : t('{n} months', { n: n(v) }));
  return (
    <section className="card cushion" data-go="cushion">
      <div className="card-head"><h2>{t('Months of expenses covered')}</h2></div>
      <div className="cushion-row">
        <div className="cushion-figure"><b>{n(c.months)}</b><span>{word(c.months)}</span></div>
        <p className="sub">{c.basedOn === 1
          ? t('Your savings of {savings} would cover about {span} of your usual spending, which is {monthly} a month (last month).', { savings: money(c.savings), span: span(c.months), monthly: money(c.monthly) })
          : t('Your savings of {savings} would cover about {span} of your usual spending, which is {monthly} a month (the average of the last {n} finished months).', { savings: money(c.savings), span: span(c.months), monthly: money(c.monthly), n: c.basedOn })}
          {c.checking > 0 ? ' ' + t('Counting what is in checking too, about {span}.', { span: span(c.withChecking) }) : ''}
          {c.taxLeftOut ? ' ' + t('"{name}" is left out, since it is set aside for taxes.', { name: c.taxLeftOut }) : ''}</p>
      </div>
    </section>
  );
}

/** The household's people and whose each account is, near the top of the page so it can't be missed. With one person
 *  it offers to add another; with two and nothing marked it lists every account with its three choices right here (on a
 *  phone the account rows keep them inside ⋯); once marked it shows what each has, owes and spent. */
// "Shared" for one account. The books' "Shared" names the group of accounts (plural in Spanish and French), and a key
// is the English it shows, so the singular is written here.
const sharedOne = () => ({ es: 'Compartida', fr: 'Partagé' } as Record<string, string>)[lang()] || t('Shared');

function OwnersCard({ accounts, onChanged }: { accounts: any[]; onChanged: () => void }) {
  const o = useOwners();
  // Which groups have their accounts listed (a clear way to see the accounts behind each figure).
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState(false);
  const [marking, setMarking] = useState(false);
  const [you, setYou] = useState<string | null>(null);
  const [them, setThem] = useState<string | null>(null);
  const [err, setErr] = useState('');
  if (!o.data) return null;
  const names = o.data.names || {};
  const two = !!names.two;
  const own = accounts.filter((a) => a.type !== 'insurance');
  if (!own.length) return null;
  const saveNames = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const body: Record<string, string> = {};
    if (you !== null) body.you = you.trim();
    // Which person this edit was begun against, so the server refuses it if another device changed that meanwhile.
    if (them !== null) Object.assign(body, { other: them.trim(), role: names.joint ? 'spouse' : 'other', was: names.spouse ?? '' });
    if (!names.joint && !(them ?? names.spouse ?? '').trim()) { if (two) return takeOff(); setErr(t('Type their first name.')); return; }
    setErr('');
    try { if (Object.keys(body).length) await api('/api/owners/names', { method: 'PUT', body }); } catch (e: any) { namesRefused(e); return; }
    setYou(null); setThem(null); setAdding(false); setMarking(true);
    o.reload(); dispatchEvent(new CustomEvent('ledger-refresh'));
  };
  // The server's own sentence for a name it refused or a person changed on another device (the names are then shown
  // again as they are now); anything else is a plain "didn't save".
  const namesRefused = (e: any) => {
    if (e?.changed) { setThem(null); setYou(null); o.reload(); }
    setErr(e?.status === 400 || e?.status === 409 ? e.message : t("That didn't save. Try again."));
  };
  // Taking the person off puts their accounts back to shared, so a person added later never inherits them.
  const takeOff = async () => {
    if (!(await sure(t("Take {name} off? Accounts marked as {name}'s become shared.", { name: names.spouse })))) return;
    try { await api('/api/owners/names', { method: 'PUT', body: { other: '', remove: true, role: 'other', was: names.spouse ?? '' } }); } catch (e: any) { namesRefused(e); return; }
    setThem(null); setYou(null); setErr(''); setMarking(false);
    onChanged(); o.reload(); dispatchEvent(new CustomEvent('ledger-refresh'));
  };
  const setOwner = async (id: number, owner: string) => {
    try { await api(`/api/accounts/${id}/owner`, { method: 'PATCH', body: { owner } }); } catch { return; }
    onChanged(); o.reload(); dispatchEvent(new CustomEvent('ledger-refresh'));
  };
  // The name that's needed comes first, and has the focus when the boxes open.
  const nameFields = (
    <div className="add-grid">
      <label className="field"><span>{names.joint ? t("Your spouse's first name") : t('Their first name')}</span>
        <input type="text" maxLength={30} autoComplete="off" autoFocus={adding} placeholder={names.joint ? t('Optional') : undefined} value={them ?? names.spouse ?? ''} onChange={(e) => setThem(e.target.value)} /></label>
      <label className="field"><span>{t('Your first name')}</span>
        <input type="text" maxLength={30} autoComplete="off" placeholder={t('Optional')} value={you ?? names.you ?? ''} onChange={(e) => setYou(e.target.value)} /></label>
    </div>
  );
  // One person: one sentence and one main button.
  if (!two) {
    return (
      <section className="card owners-card" data-go="owners">
        <div className="card-head"><h2>{t('Whose is what')}</h2></div>
        {!adding ? <>
          <p className="sub first">{t('Sharing money with someone? Add them, then mark each account as yours, theirs or shared.')}</p>
          <div className="add-actions"><button type="button" className="primary" data-go="owners-add" onClick={() => setAdding(true)}>{t('Add a person')}</button></div>
        </> : (
          <form onSubmit={saveNames} noValidate>
            <p className="sub first">{t('First names are enough. Both of you still see everything.')}</p>
            {nameFields}
            {err && <p className="error" role="alert">{err}</p>}
            <div className="add-actions"><button type="submit" className="primary">{t('Add')}</button><button type="button" onClick={() => { setAdding(false); setThem(null); setYou(null); setErr(''); }}>{t('Cancel')}</button></div>
          </form>
        )}
      </section>
    );
  }
  const list = (
    <div className="owner-mark">
      {own.map((a) => {
        const now = a.owner || 'joint';
        return (
          <div key={a.id} className="owner-mark-row">
            <span className="grow">{a.name}{a.institution ? <small> · {a.institution}</small> : null}</span>
            <div className="seg" role="group" aria-label={t('Whose account {name} is', { name: a.name })}>
              {o.list.map((w) => <button type="button" key={w} className={now === w ? 'on' : undefined} aria-pressed={now === w} onClick={() => now !== w && setOwner(a.id, w)}>{w === 'joint' ? sharedOne() : o.label(w)}</button>)}
            </div>
          </div>
        );
      })}
    </div>
  );
  // Two people, nothing marked yet: every account with its choices, right here.
  if (!o.marked || marking) {
    return (
      <section className="card owners-card" data-go="owners">
        <div className="card-head"><h2>{t('Whose is what')}</h2></div>
        <p className="sub first">{t('Mark whose each account is. An account left as shared counts for both of you.')}</p>
        {list}
        <details className="owner-names"><summary>{t('Names')}</summary>
          <form onSubmit={saveNames} noValidate>{nameFields}{err && <p className="error" role="alert">{err}</p>}
            <div className="add-actions"><button type="submit">{t('Save')}</button></div>
            {!names.joint && <button type="button" className="link" onClick={takeOff}>{t('Take {name} off', { name: names.spouse })}</button>}
          </form>
        </details>
        {o.marked && <div className="add-actions"><button type="button" className="primary" onClick={() => setMarking(false)}>{t('Done')}</button></div>}
      </section>
    );
  }
  return (
    <section className="card owners-card" data-go="owners">
      <div className="card-head"><h2>{t('Whose is what')}</h2><button type="button" className="link" data-go="owners-change" onClick={() => setMarking(true)}>{t('Change')}</button></div>
      <p className="sub first">{t("From the accounts marked as each person's. Everything else in Ledger still covers the whole household.")}</p>
      <div className="owner-cols">
        {o.list.map((w) => {
          const g = o.data.groups[w];
          return (
            <div key={w} className="owner-col">
              <b>{o.possessive(w)}</b>
              {g.accounts > 0
                ? <button type="button" className="link owner-show" aria-expanded={!!open[w]} onClick={() => setOpen((was) => ({ ...was, [w]: !was[w] }))}>{open[w] ? plural(g.accounts, 'Hide the account', 'Hide the {n} accounts') : plural(g.accounts, 'Show the account', 'Show the {n} accounts')} {open[w] ? '▴' : '▾'}</button>
                : <small>{t('None yet. Choose Change above to mark one.')}</small>}
              {open[w] && (
                <div className="owner-accts">
                  {(g.list || []).map((a: any) => (
                    <button type="button" key={a.id} className="owner-acct" title={t('Go to this account in the list below')} onClick={() => goTo({ page: 'accounts', at: `[data-acct="${a.id}"]` })}>
                      <span className="grow">{a.name}</span><span className={`num ${a.balance < 0 ? 'owed' : ''}`}>{a.balance < 0 ? t('owes {amount}', { amount: money(-a.balance) }) : money(a.balance)}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="row"><span className="grow">{t('Has')}</span><span className="num">{money(g.has)}</span></div>
              <div className="row"><span className="grow">{t('Owes')}</span><span className="num">{money(g.owes)}</span></div>
              <div className="row"><span className="grow">{t('Spent this month')}</span><span className="num">{money(g.spent)}</span></div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function Accounts() {
  const { data, error, reload } = useData('/api/accounts');
  // Which connected accounts sit under a bank whose connection needs something (Settings, "Synced accounts"
  // has the whole picture). Only the ones in trouble get a light here: this page is about money.
  const { data: bank } = useData<any>('/api/simplefin');
  const { data: ccData, reload: ccReload } = useData<{ cards: Card[] }>('/api/card-credits');
  const ccOf = (id: number) => ccData?.cards.find((c) => c.account_id === id);
  const syncOf: Record<number, string> = {};
  // One update that did not go through is not marked here (it usually cures itself by the next try, and would light every account at once).
  for (const x of bank?.accounts || []) if (x.state === 'again' || x.state === 'quiet') syncOf[x.id] = x.state === 'again' ? t('Its bank needs you to sign in again') : t('No new figures from its bank in days');
  if (error) return <p className="error">{error}</p>;
  if (!data) return <Skeleton cards={2} rows={5} />;
  const { accounts, history } = data;
  const last = history.at(-1);
  const first = history[0];
  const change = last.net - first.net;
  const lo = Math.min(...history.map((h: any) => h.net));
  const hi = Math.max(...history.map((h: any) => h.net));
  const pad = (hi - lo) * 0.15 || 1000;
  const ticks = evenTicks(lo - pad, hi + pad);

  return (
    <div className="stack">
      <section className="card">
        <div className="pace-head">
          <div>
            <div className="label">{t('Net worth')}</div>
            <div className="hero">{money(last.net)}</div>
            <div className="sub">{withEl(t('{change} over the past 12 months'), 'change', <span className={changeTone(change)}>{changeSign(change)}{money(Math.abs(change))}</span>)}</div>
          </div>
          <div className="legend">
            <span>{t('Assets')} <b className="num">{money(last.assets)}</b></span>
            <span>{t('Debts')} <b className="num">{money(last.debts)}</b></span>
          </div>
        </div>
        <div className="chart" style={{ height: 240 }}>
          <ResponsiveContainer>
            <AreaChart data={history} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--grid)" />
              <XAxis dataKey="date" padding={{ left: 16, right: 8 }} tickLine={false} axisLine={{ stroke: 'var(--axis)' }} tick={{ fill: 'var(--ink3)', fontSize: 12 }} tickFormatter={monthShort} interval={1} />
              <YAxis width={48} domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} tickLine={false} axisLine={false} tick={{ fill: 'var(--ink3)', fontSize: 12 }} tickFormatter={compact} tickCount={4} />
              <Tooltip
                cursor={{ stroke: 'var(--axis)' }}
                content={({ active, payload }: any) =>
                  active && payload?.length ? (
                    <div className="tip">
                      <div className="tip-title">{dayShort(payload[0].payload.date)}</div>
                      <div className="tip-row"><span>{t('Net worth')}</span><b>{money(payload[0].payload.net)}</b></div>
                      <div className="tip-row"><span>{t('Assets')}</span><b>{money(payload[0].payload.assets)}</b></div>
                      <div className="tip-row"><span>{t('Debts')}</span><b>{money(payload[0].payload.debts)}</b></div>
                    </div>
                  ) : null
                }
              />
              <Area dataKey="net" stroke="var(--accent)" strokeWidth={2.5} fill="var(--accent)" fillOpacity={0.1} dot={false} activeDot={{ r: 4, stroke: 'var(--panel)', strokeWidth: 2 }} isAnimationActive={!reducedMotion()} animationDuration={900} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      <OwnersCard accounts={accounts} onChanged={reload} />

      <CushionCard />

      <GoalsCard />

      <AllowanceCard />

      <InvestmentsCard />

      <section className="card">
        {/* At the top of the list (2026-11-27): at the foot it sat under every account and was missed. */}
        <AddAccount onChanged={reload} />
        {GROUPS.map((g) => {
          const items = accounts.filter((a: any) => g.types.includes(a.type));
          if (!items.length) return null;
          return (
            <div key={g.title}>
              <div className="group-head"><span>{g.title}{'note' in g && g.note ? <small> · {g.note}</small> : null}</span><span className="num">{cents(items.reduce((a: number, x: any) => a + x.balance, 0))}</span></div>
              <DragList ids={items.map((a: any) => a.id)} onDrop={async (_n, id, by) => { try { for (let k = 0; k < Math.abs(by); k++) await api(`/api/accounts/${id}/move`, { method: 'POST', body: { dir: by < 0 ? 'up' : 'down' } }); } catch { /* the row stays where it was */ } reload(); }}>{(drag) => items.map((a: any, i: number) => <AccountRow key={a.id} a={a} sync={syncOf[a.id]} onChanged={reload} first={i === 0} last={i === items.length - 1} drag={drag} cc={ccOf(a.id)} ccReload={ccReload} />)}</DragList>
            </div>
          );
        })}
      </section>
    </div>
  );
}
