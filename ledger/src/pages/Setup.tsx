// First-run setup: walks a new household through the few things Ledger needs to be useful.
// Shown in place of the app until it is finished or skipped (server/setup.js keeps the state),
// and can be opened again from Settings. Every step saves as you go and can be skipped; nothing
// here is the only place to set something, since each step reuses a section of Settings or Taxes.
import { CurrencyPick } from '../Currency';
import { cloneElement, createContext, useCallback, useContext, useEffect, useId, useState, type ReactNode } from 'react';
import { deviceWord, tellApp } from '../PhoneApp';
import { api, bankFailWords, cents, forgetLoaded, money, setTaxes, useData, useTaxes } from '../lib';
import { MoneyInput, NumField, sure, Tuck } from '../ui';
import { CatIcon } from '../icons';
import { BalanceLine, dollars } from './Dashboard';
import { dayShort } from '../lib';
import { LogoFetch, Paydays, SideGig } from './Connections';
import { UpdateCheckSwitch } from '../UpdateNotice';
import { PayStub, HouseholdNames, StatePick } from './Taxes';
import { TaxMore } from './TaxMore';
import { ZeroGuide } from './ZeroGuide';
import { GuideLink } from '../GuideLink';
import { t, plural, lang, setLang, LANGS, markLangTold } from '../i18n';
import { Hello } from '../Hello';
// Translates an element's own text while its source keeps the English as written (kept tests read these lines).
const said = (el: React.ReactElement<{ children: string }>) => cloneElement(el, {}, t(el.props.children));
import { rich } from '../guides/rich';

const STEPS = ['Welcome', 'Your household', 'Your accounts', 'Paydays', 'Side income', 'Taxes', 'Budgets', 'Your CFO', 'Backups', 'All set'] as const;
const KIND: Record<string, string> = { checking: 'Checking', savings: 'Savings', credit: 'Credit card' };
// Shown in the list of what has been added; a home or vehicle is added in its own part of the step.
const KIND_SHOWN: Record<string, string> = { ...KIND, property: 'Home or other property', investment: 'Investment or retirement', hsa: 'Health savings' };

// One main button on each screen: while a screen's own action is still to do (a key
// typed and not saved, work described and not saved, a token pasted and not connected, suggested budgets not yet used),
// that action is the main button and Continue is plain. Once it is done, or the box is left empty, Continue leads again.
// Outside the setup guide (BudgetSuggest on the Budgets page) there is no provider and this does nothing.
const Pending = createContext<(id: string, on: boolean) => void>(() => {});
function usePending(on: boolean) {
  const mark = useContext(Pending), id = useId();
  useEffect(() => { mark(id, on); return () => mark(id, false); }, [mark, id, on]);
}

/** Step 1: how the household files, children, and what each adult does for work. */
function Household({ part }: { part: 'home' | 'who' | 'work' }) {
  const taxesOn = useTaxes();
  const { data: s, reload } = useData('/api/settings');
  const { data: w, reload: reloadWork } = useData('/api/setup/work');
  const [you, setYou] = useState<string | null>(null);
  const [spouse, setSpouse] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<any>(null);
  const [err, setErr] = useState('');
  const unsaved = part === 'work' && !!w && ((you !== null && you.trim() !== (w.you || '').trim()) || (spouse !== null && spouse.trim() !== (w.spouse || '').trim()));
  usePending(unsaved);
  if (!s || !w) return null;
  const joint = s.filing_status === 'joint' || s.filing_status === 'separate';
  const save = (key: string) => async (v: string) => { await api('/api/settings', { method: 'PUT', body: { [key]: v } }); forgetLoaded(); reload(); dispatchEvent(new Event('ledger-gig')); };
  const sortOut = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      setFound(await api('/api/setup/work', { method: 'POST', body: { you: you ?? w.you, spouse: spouse ?? w.spouse } }));
      forgetLoaded(); reloadWork(); dispatchEvent(new Event('ledger-gig'));
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };
  const ideas: any[] = found?.ideas ?? w.ideas ?? [];
  return (
    <>
      {part === 'home' && <>
      <p className="sub first">{t('Your state sets the tax rules Ledger uses, and your currency sets how amounts are written.')}</p>
      {!taxesOn && <p className="sub">{t("The tax section is switched off (it only knows US federal and state income tax), so filing status and children aren't asked. Everything else works the same. Choosing a state here switches it back on.")}</p>}
      <div className="add-grid">
        <StatePick value={s.tax_state} onPick={(v) => save('tax_state')(v)} />
        <CurrencyPick label={t('Your currency')} />
      </div>
      </>}
      {part === 'who' && <>
      <p className="sub first">{t('These two answers shape the tax estimate. Both can be changed later on the Taxes page.')}</p>
      <div className="add-grid">
        {taxesOn && <><label className="field"><span>{t('How you file your taxes')}</span>
          <select value={s.filing_status} onChange={(e) => save('filing_status')(e.target.value)}>
            <option value="joint">{t('Married, filing jointly')}</option>
            <option value="single">{t('Single')}</option>
            <option value="hoh">{t('Head of household')}</option>
            <option value="separate">{t('Married, filing separately')}</option>
          </select>
        </label>
        <NumField label={t('Children under 17')} value={s.kids} onSave={save('kids')} /></>}
      </div>
      </>}
      {part === 'work' && <>
      <p className="sub first">{t("First names make Ledger's reminders read naturally. Describe your work in your own words, and Ledger switches on the parts that fit.")}</p>
      <div className="add-grid"><HouseholdNames joint={joint} /></div>
      <Tuck q={t("What to write, and what it's used for")}>{t('For example "nurse at a hospital", "3rd grade teacher", "self-employed electrician", "a few side jobs" or "retired". Ledger uses it to switch on classroom or side-income features and to list tax breaks worth asking a preparer about.')}</Tuck>
      <form onSubmit={sortOut} noValidate className="add-grid">
        <label className="field"><span>{t('Your work')}</span><input type="text" value={you ?? w.you} maxLength={120} placeholder={t('What you do, and where')} onChange={(e) => setYou(e.target.value)} /></label>
        {joint && <label className="field"><span>{t("Your spouse's work")}</span><input type="text" value={spouse ?? w.spouse} maxLength={120} placeholder={t('What they do, and where')} onChange={(e) => setSpouse(e.target.value)} /></label>}
        <div className="setup-save"><button type="submit" className={unsaved ? 'primary' : undefined} disabled={busy}>{busy ? t('Working it out…') : t('Save')}</button></div>
      </form>
      {err && <p className="error" role="alert">{err}</p>}
      {found && (
        <p className="sub" role="status">
          {t('Saved.')}{found.educators > 0 ? ' ' + (found.educators === 2
            ? t('Classroom expense claims are switched on for both of you: you can mark school purchases on the Transactions page and Ledger adds them up for tax time.')
            : t('Classroom expense claims are switched on for the teacher in the household: you can mark school purchases on the Transactions page and Ledger adds them up for tax time.')) : ''}
          {found.selfEmployed ? ' ' + t('It sounds like there is self-employment income: the Side income step, two screens on, is for that.') : ''}
          {found.retired ? ' ' + t("Noted that someone is retired. Budgets, accounts and the forecast all work for you; on the Paydays step you can add Social Security or a pension as 'a set weekday each month'. On the Taxes step you can add Social Security, pensions and retirement withdrawals under 'Retirement and other income' so the tax estimate counts them.") : ''}
        </p>
      )}
      {ideas.length > 0 && (
        <>
          <h3 className="setup-sub">{t('Worth asking about at tax time')}</h3>
          <ul className="setup-ideas">{ideas.map((i) => <li key={i.title}><b>{i.title}</b>{i.detail}</li>)}</ul>
          <p className="sub">{t("These are suggestions to raise with whoever prepares your taxes. Ledger isn't a tax preparer and can't tell you that you qualify.")}</p>
        </>
      )}
      </>}
    </>
  );
}

/** Setup's bank step once a token is in: what came of it, and always a way back to the token box, so a mistaken
 *  token (or one whose first reading failed) never leaves the step saying the banks are connected with the only way
 *  out to finish setup and disconnect in Settings. */
function BankDone({ onChanged, onRemoved }: { onChanged: () => void; onRemoved: () => void }) {
  const { data: s, reload } = useData('/api/simplefin');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  // A failure from the network itself arrives as the engine's own words ("fetch failed"): said plainly instead.
  const raw: string = s?.lastError || '';
  const failed = bankFailWords(raw);
  const again: string[] = s?.attention?.again || [];
  const check = async () => {
    setBusy(t('Checking again…')); setErr('');
    try { await api('/api/simplefin/sync', { method: 'POST' }); } catch (e: any) { setErr(e.message); }
    setBusy(''); forgetLoaded(); reload(); onChanged();
  };
  const other = async () => {
    if (!(await sure(t("Remove this connection so you can paste a different token? Your SimpleFIN account isn't changed."), { yes: t('Remove it') }))) return;
    setErr('');
    try { await api('/api/simplefin/disconnect', { method: 'POST' }); forgetLoaded(); onRemoved(); } catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="setup-bank-done">
      {/* Amber, not red: the connection worked and only its reading waits. */}
      {failed ? <div role="status"><p className="sub over">{rich(t("<b>Connected,</b> but the first reading didn't work."))}</p><p className="fine">{failed}</p></div>
        : again.length ? <p className="sub over" role="status">{rich(plural(again.length, '<b>Connected.</b> Sign in to {banks} again at SimpleFIN so its figures can come through.', '<b>Connected.</b> Sign in to {banks} again at SimpleFIN so their figures can come through.', { banks: again.join(', ') }))}</p>
        : <p className="good" role="status">{t('Your banks are connected. Ledger reads them every few hours.')}</p>}
      {err && <p className="error" role="alert">{err}</p>}
      {busy && <p className="sub" role="status">{busy}</p>}
      {(failed || again.length > 0) && (
        <p className="add-actions">
          <a className="button-link" href="https://bridge.simplefin.org/" target="_blank" rel="noreferrer">{t('Open SimpleFIN ↗')}</a>
          <button type="button" disabled={!!busy} onClick={check}>{t('Check again')}</button>
        </p>
      )}
      <p className="sub"><button type="button" className="link" disabled={!!busy} onClick={other}>{t('Used the wrong token? Paste a different one')}</button></p>
    </div>
  );
}

/** Step 2: where the money is. A bank connection, accounts kept by hand, or both. */
function Accounts({ part }: { part: 'money' | 'own' }) {
  const { data: st, reload } = useData('/api/setup');
  const [token, setToken] = useState('');
  const [f, setF] = useState({ name: '', type: 'checking', balance: '' });
  // A home, vehicle or other property, added at a typed value so net worth counts it.
  const [own, setOwn] = useState({ name: '', balance: '', car: false, year: '', kind: 'car' });
  const [ownErr, setOwnErr] = useState('');
  const addOwn = async (e: React.FormEvent) => {
    e.preventDefault();
    const worth = own.balance === '' ? 0 : Number(own.balance);
    if (own.car && !(worth > 0)) return setOwnErr(t('Type what the vehicle is worth today, so Ledger has a figure to lower.'));
    if (own.car && !/^(19[89]|20)\d\d$/.test(own.year)) return setOwnErr(t('Enter the vehicle’s model year, such as 2021.'));
    try {
      const made = await api('/api/setup/account', { method: 'POST', body: { name: own.name, type: 'property', balance: worth } });
      // A vehicle starts on the average rate; "How its value is kept" on the Accounts page changes or stops it.
      if (own.car && made?.id) await api(`/api/accounts/${made.id}/depreciate`, { method: 'PUT', body: { on: true, use: 'auto', year: Number(own.year), kind: own.kind } });
      setOwn({ name: '', balance: '', car: false, year: '', kind: 'car' }); setOwnErr(''); forgetLoaded(); reload();
    } catch (e: any) { setOwnErr(e.message); }
  };
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  // The first screen is one choice: let the banks report, or keep accounts yourself. Both can be used later.
  const [way, setWay] = useState<'bank' | 'hand'>('bank');
  // After "Paste a different one" the token box comes back with the cursor in it.
  const [again, setAgain] = useState(false);
  const toConnect = part === 'money' && way === 'bank' && !!st && !st.bankConnected && token.trim() !== '';
  usePending(toConnect);
  if (!st) return null;
  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return setErr(t('Paste the setup token from SimpleFIN.'));
    setBusy(t('Connecting and reading your accounts. This can take a minute…')); setErr('');
    // A token SimpleFIN took is kept even when the first reading then fails, so the step is read again either way:
    // it then shows what went wrong, with "Check again" and a way to paste a different token.
    try { await api('/api/simplefin/connect', { method: 'POST', body: { token } }); setToken(''); } catch (e: any) { setErr(e.message); }
    forgetLoaded(); reload();
    setBusy('');
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    try { await api('/api/setup/account', { method: 'POST', body: { ...f, balance: f.balance === '' ? 0 : Number(f.balance) } }); setF({ name: '', type: f.type, balance: '' }); forgetLoaded(); reload(); } catch (e: any) { setErr(e.message); }
  };
  return (
    <>
      {part === 'money' && <>
      <p className="sub first">{t('Pick one to start; you can use both later.')}</p>
      <div className="setup-ways" role="radiogroup" aria-label={t('How to get your money in')}>
        <button type="button" role="radio" aria-checked={way === 'bank'} className={`setup-way ${way === 'bank' ? 'on' : ''}`} onClick={() => setWay('bank')}>
          <CatIcon icon="🏦" /><span><b>{t('Connect my banks')}</b><small>{t('Balances and purchases arrive by themselves, up to a day behind. Through SimpleFIN, $1.50 a month, paid to them.')}</small></span>
        </button>
        <button type="button" role="radio" aria-checked={way === 'hand'} className={`setup-way ${way === 'hand' ? 'on' : ''}`} onClick={() => setWay('hand')}>
          <CatIcon icon="✏️" /><span><b>{t('Add accounts myself')}</b><small>{t('Type a name and a balance, and add purchases as you go. Free, and nothing leaves this Ledger.')}</small></span>
        </button>
      </div>
      </>}
      {/* What has been added so far: accounts on the first screen, homes and vehicles on the second. */}
      {part === 'money' && st.accounts.filter((a: any) => a.type !== 'property').length > 0 && (
        <div>
          {st.accounts.filter((a: any) => a.type !== 'property').map((a: any) => <div key={a.id} className="row"><span className="grow">{a.name}<small>{((kind: string) => a.type === 'property' ? (a.dep_rate > 0 ? t('{kind}, lowered a little each month from the value you typed', { kind }) : t('{kind}, at a value you typed', { kind })) : a.manual ? t('{kind}, kept by hand', { kind }) : t('{kind}, from your bank', { kind }))(KIND_SHOWN[a.type] ? t(KIND_SHOWN[a.type]) : a.type)}</small></span><span className="num">{cents(a.balance)}</span></div>)}
        </div>
      )}
      {part === 'money' && way === 'bank' && <>
      {st.bankConnected ? <BankDone onChanged={() => { setErr(''); forgetLoaded(); reload(); }} onRemoved={() => { setErr(''); setAgain(true); forgetLoaded(); reload(); }} /> : (
        <>
          <p className="sub">{rich(t('<b>Before you pay, search for your bank</b> to make sure SimpleFIN supports it. Then make an account there, connect your banks, and paste the setup token it gives you below. The token is a one-time code that links SimpleFIN to this Ledger.'))}</p>
          <Tuck q={t('What SimpleFIN is, and what it sees')}>{t('SimpleFIN Bridge is a separate service ($1.50 a month or $15 a year, paid to them) that reads banks, credit cards, mortgages and more in the U.S. and Canada. Your bank passwords go to SimpleFIN, never to Ledger. Allow up to 24 hours for your accounts to catch up. It can also be set up later in Settings.')}</Tuck>
          <p className="add-actions">
            <GuideLink id="bank" />
            <a className="button-link" href="https://beta-bridge.simplefin.org/search-institutions" target="_blank" rel="noreferrer">{t('See if your bank is supported ↗')}</a>
            <a className="button-link" href="https://bridge.simplefin.org/" target="_blank" rel="noreferrer">{t('Open SimpleFIN ↗')}</a>
          </p>
          <form onSubmit={connect} noValidate className="token-form">
            <label className="field grow"><span>{t('SimpleFIN setup token')}</span><input type="text" value={token} autoFocus={again} autoComplete="off" placeholder={t('Paste the long token from SimpleFIN here')} onChange={(e) => { setToken(e.target.value); setErr(''); }} /></label>
            {said(<button type="submit" className={toConnect ? 'primary' : undefined} disabled={!!busy}>Connect</button>)}
          </form>
        </>
      )}
      {busy && <p className="sub" role="status">{busy}</p>}
      </>}
      {part === 'money' && way === 'hand' && <>
      <p className="sub">{t("Add your checking account at least, with what's in it today.")}</p>
      <form onSubmit={add} noValidate className="add-grid">
        <label>{t('Name')}<input type="text" value={f.name} placeholder={t('Checking')} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label>{t('Kind')}<select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}</select></label>
        <label>{f.type === 'credit' ? t('Owed on it today') : t("What's in it today")}<MoneyInput value={f.balance} placeholder="0.00" onChange={(v) => setF({ ...f, balance: v })} /></label>
        <div style={{ alignSelf: 'end' }}><button type="submit">{t('Add account')}</button></div>
      </form>
      </>}
      {part === 'money' && err && <p className="error" role="alert">{err}</p>}
      {part === 'own' && <>
      <p className="sub first">{t("Add it with what it's worth, and your net worth counts it beside the loan that paid for it. A rough figure is fine.")}</p>
      <form onSubmit={addOwn} noValidate className="add-grid">
        <label>{t('Name')}<input type="text" value={own.name} placeholder={own.car ? t('Family car') : t('Our house')} onChange={(e) => { setOwn({ ...own, name: e.target.value }); setOwnErr(''); }} /></label>
        <label>{t("What it's worth today")}<MoneyInput value={own.balance} placeholder="0" onChange={(v) => setOwn({ ...own, balance: v })} /></label>
        <div style={{ alignSelf: 'end' }}><button type="submit">{t('Add it')}</button></div>
        <label className="setup-tick" style={{ gridColumn: '1 / -1' }}><input type="checkbox" checked={own.car} onChange={(e) => { setOwn({ ...own, car: e.target.checked }); setOwnErr(''); }} /><span>{t("It's a vehicle: lower its value a little each month")}<small>{t('An estimate worked out from its age and kind, not a Kelley Blue Book value. Nothing is sent anywhere.')}</small></span></label>
        {own.car && <label>{t('Model year')}<input type="text" inputMode="numeric" maxLength={4} value={own.year} placeholder="2021" onChange={(e) => { setOwn({ ...own, year: e.target.value.replace(/\D/g, '') }); setOwnErr(''); }} /></label>}
        {own.car && <label>{t('What kind of vehicle')}<select value={own.kind} onChange={(e) => setOwn({ ...own, kind: e.target.value })}><option value="car">{t('Car')}</option><option value="suv">{t('SUV or crossover')}</option><option value="truck">{t('Pickup truck')}</option><option value="hybrid">{t('Hybrid')}</option><option value="ev">{t('Electric')}</option></select></label>}
      </form>
      {ownErr && <p className="error" role="alert">{ownErr}</p>}
      {st.accounts.filter((a: any) => a.type === 'property').map((a: any) => <div key={a.id} className="row"><span className="grow">{a.name}<small>{a.dep_rate > 0 ? t('Lowered a little each month from the value you typed') : t('At a value you typed')}</small></span><span className="num">{cents(a.balance)}</span></div>)}
      <Tuck q={t('How its value is kept up to date')}>{t("Ledger looks nothing up and doesn't ask for your address. Later, on the Accounts page, \"How its value is kept\" can open Zillow or Kelley Blue Book for you, look a home's value up once a month if you choose that, or change how fast a vehicle's value is lowered. If a vehicle is added, your CFO also asks for the odometer reading when you read a fuel receipt.")}</Tuck>
      </>}
    </>
  );
}

/** Step 5: yearly pay, typed or read from a pay stub. Optional. */
function TaxStep() {
  const { data: s, reload } = useData('/api/settings');
  const taxesOn = useTaxes();
  if (!s) return null;
  if (!taxesOn) return (
    <>
      <p className="sub first">{t("Nothing to do here: the tax section is switched off. Ledger's estimate covers US federal and state income tax only.")}</p>
      <p className="sub">{rich(t('Want it after all? {link}. It is also in Settings, "Tax section".'), { link: <button type="button" className="link" onClick={() => setTaxes(true)}>{t('Switch the tax section back on')}</button> })}</p>
    </>
  );
  const joint = s.filing_status === 'joint' || s.filing_status === 'separate';
  const save = (key: string) => async (v: string) => { await api('/api/settings', { method: 'PUT', body: { [key]: v } }); forgetLoaded(); reload(); };
  return (
    <>
      <p className="sub first">{t("With your yearly pay, Ledger estimates what you'll owe and whether your paychecks withhold enough. Type it, or upload a pay stub.")}</p>
      <div className="add-grid">
        <NumField label={t('Your pay for the year')} value={s.your_salary} step={500} onSave={save('your_salary')} hint={t('Before tax')} />
        {joint && <NumField label={t("Your spouse's pay for the year")} value={s.spouse_salary} step={500} onSave={save('spouse_salary')} hint={t('Before tax')} />}
      </div>
      <PayStub joint={joint} onSaved={reload} />
      <TaxExtras />
      <p className="sub">{rich(t("Don't want a tax estimate at all? {link}. The Taxes page leaves the menu, nothing you entered is deleted, and it can be switched back on in Settings."), { link: <button type="button" className="link" onClick={() => setTaxes(false)}>{t('Switch the tax section off')}</button> })}</p>
    </>
  );
}

/** The optional extras from the Taxes page (children's ages, other jobs, retirement income, costs), folded, inside the guide. */
function TaxExtras() {
  const { data: t, reload } = useData('/api/tax');
  if (!t) return null;
  return <TaxMore t={t} reload={() => { forgetLoaded(); reload(); }} />;
}

/** Suggested budgets, from real spending where Ledger has seen a month of it, otherwise from take-home pay. */
// `quiet` in the setup guide, where Continue is the screen's one main button.
export function BudgetSuggest({ onApplied, quiet = false }: { onApplied: () => void; quiet?: boolean }) {
  const [r, setR] = useState<any>(null);
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  usePending(quiet && !!r);   // suggested amounts not yet used: "Use these amounts" leads in the setup guide
  const ask = async () => {
    setBusy(true); setErr(''); setNote('');
    try {
      const got = await api('/api/setup/budgets/suggest', { method: 'POST' });
      setR(got); setAmounts(Object.fromEntries(got.budgets.map((b: any) => [b.id, String(b.suggested)])));
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };
  const use = async () => {
    try {
      await api('/api/setup/budgets/apply', { method: 'POST', body: { budgets: r.budgets.map((b: any) => ({ id: b.id, amount: Number(amounts[b.id]) || 0 })) } });
      setR(null); setNote(t('Saved. Those are your budgets now.')); forgetLoaded(); onApplied();
    } catch (e: any) { setErr(e.message); }
  };
  const total = r ? r.budgets.reduce((a: number, b: any) => a + (Number(amounts[b.id]) || 0), 0) : 0;
  return (
    <div className="budget-suggest">
      {!r && <div className="add-actions"><button className={quiet ? undefined : 'primary'} disabled={busy} onClick={ask}>{busy ? t('Working it out…') : t('Suggest budgets for me')}</button></div>}
      {note && <p className="good" role="status">{note}</p>}
      {err && <p className="error" role="alert">{err}</p>}
      {r && (
        <>
          <p className="sub">{r.note}</p>
          <table className="table suggest-table">
            <thead><tr><th>{t('Category')}</th><th className="r">{t('Now')}</th>{r.basis === 'spending' && <th className="r">{t('You spend')}</th>}<th className="r">{t('Suggested')}</th></tr></thead>
            <tbody>
              {r.budgets.map((b: any) => (
                <tr key={b.id}>
                  <td>{b.icon} {b.name}<small>{b.why}</small></td>
                  <td className="r num sub">{money(b.current)}</td>
                  {r.basis === 'spending' && <td className="r num sub">{b.spent != null ? money(b.spent) : ''}</td>}
                  <td className="r"><input type="number" min="0" step="5" inputMode="decimal" aria-label={t('Suggested budget for {name}', { name: b.name })} value={amounts[b.id] ?? ''} onChange={(e) => setAmounts({ ...amounts, [b.id]: e.target.value })} style={{ width: 120, textAlign: 'right' }} /></td>
                </tr>
              ))}
              <tr className="total-row"><td>{t('Together')}{r.takeHome ? <small>{t('Take-home pay is about {amount} a month', { amount: money(r.takeHome) })}</small> : null}</td><td></td>{r.basis === 'spending' && <td></td>}<td className={`r num ${r.takeHome && total > r.takeHome ? 'bad' : ''}`}>{money(total)}</td></tr>
            </tbody>
          </table>
          <div className="add-actions"><button className="primary" onClick={use}>{t('Use these amounts')}</button><button onClick={() => setR(null)}>{t('Cancel')}</button></div>
        </>
      )}
    </div>
  );
}

/** Step 6: a monthly amount for each kind of spending. Starter figures are filled in. */
function Budgets({ part }: { part: 'way' | 'amounts' }) {
  const { data: st, reload } = useData('/api/setup');
  const { data: z, reload: reloadZero } = useData<any>('/api/zero');
  const [guide, setGuide] = useState(false);
  const [start, setStart] = useState('');
  if (!st) return null;
  const zero = !!z?.on;
  const choose = async (on: boolean) => { await api('/api/zero', { method: 'PUT', body: { on } }); forgetLoaded(); reloadZero(); };
  const total = st.budgets.reduce((a: number, c: any) => a + c.budget, 0);
  const save = (id: number) => async (v: string) => { await api(`/api/categories/${id}`, { method: 'PATCH', body: { budget: Number(v) } }); forgetLoaded(); reload(); };
  return (
    <>
      {part === 'way' && <>
      <p className="sub first">{t('Choose the one that suits you. You can change your mind any time, and nothing is lost either way.')}</p>
      <div className="budget-ways" role="radiogroup" aria-label={t('How you want to budget')}>
        <button type="button" role="radio" aria-checked={!zero} className={`budget-way ${!zero ? 'on' : ''}`} onClick={() => choose(false)}>
          <b>{t('A set amount for each category')}</b>
          <span>{t('Decide once what each kind of spending gets per month. Ledger shows how you are doing against it.')}</span>
          <small>{t('Least upkeep. Suits you if you mostly want to see where the money went.')}</small>
        </button>
        <button type="button" role="radio" aria-checked={zero} className={`budget-way ${zero ? 'on' : ''}`} onClick={() => choose(true)}>
          <b>{t('Give every dollar a job')}</b>
          <span>{t('As pay arrives it waits to be assigned, and you hand it out to categories until none is left.')}</span>
          <small>{t('A few minutes each payday. Suits you if money is tight, pay comes in pieces, or you want to stop a balance creeping up.')}</small>
        </button>
      </div>
      <p className="sub"><button type="button" className="link" onClick={() => setGuide(true)}>{t('See how "give every dollar a job" works')}</button></p>
      {guide && <ZeroGuide onClose={() => setGuide(false)} />}
      {zero && <>
        <div className="add-grid">
          <label className="field"><span>{t('Money you already have to hand out')}</span>
            <MoneyInput value={start || (z?.start ? String(z.start) : '')} onChange={setStart} placeholder="0" label={t('Money you already have to hand out')} />
            <small>{t('Optional: for example what is in checking today.')} <button type="button" className="link" onClick={async () => { await api('/api/zero', { method: 'PUT', body: { start: Number(String(start).replace(/,/g, '')) || 0 } }); reloadZero(); }}>{t('Save')}</button>{z?.start ? ' ' + t('Saved: {amount}.', { amount: money(z.start) }) : ''}</small></label>
        </div>
      </>}
      </>}
      {part === 'amounts' && <>
      <p className="sub first">{zero ? t('These are your usual amounts, which you hand out each month. Let Ledger suggest them, or type your own.') : t('Give each kind of spending a monthly amount. Let Ledger suggest them, or type your own.')}</p>
      <Tuck q={t('Where the suggestions come from')}>{t('From your real spending once Ledger has seen a full month, or from the paydays you entered until then. No AI is needed; with AI switched on, your CFO fine-tunes the amounts. You can ask again any time on the Budgets page.')}{zero ? ' ' + t('On the Budgets page, "Fill empty ones with my usual amounts" hands these out for a month in one press.') : ''}</Tuck>
      <BudgetSuggest onApplied={reload} quiet />
      <h3 className="setup-sub">{zero ? t('Your usual amounts') : t('Your budgets now')}</h3>
      <div className="add-grid setup-budgets">
        {st.budgets.map((c: any) => <NumField key={c.id} label={`${c.icon} ${c.name}`} value={c.budget} step={25} onSave={save(c.id)} />)}
      </div>
      <p className="sub">{rich(t('Together: <b>{amount}</b> a month.', { amount: money(total) }))}</p>
      </>}
    </>
  );
}

/**
 * "Your CFO": the optional AI step (2026-11-29; the guide sent people to SimpleFIN but never to
 * Anthropic). Everything in Ledger works without it; this says what it adds, what it costs and
 * what is sent, and takes the key here. A copy whose AI is already on (a host's key, or Home
 * Assistant's AI) just says so.
 */
function AiStep() {
  const { data: cfo, reload } = useData<any>('/api/cfo');
  const { data: auth } = useData<any>('/api/auth/status');
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  usePending(!!key.trim());
  if (!cfo) return null;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!key.trim()) return setErr(t('Paste your Anthropic API key, or skip this step.'));
    setBusy(true);
    try { await api('/api/recap/settings', { method: 'POST', body: { key, check: true } }); setKey(''); forgetLoaded(); reload(); } catch (x: any) { setErr(x.message); }
    setBusy(false);
  };
  return (
    <>
      <p className="sub first">{t('With AI switched on you get a CFO: ask about your money in plain words, and have receipts and statements read for you. Everything else in Ledger works without it.')}</p>
      {cfo.ready ? <p className="good" role="status">{t('AI is on for this Ledger. "Ask your CFO" is under the menu.')}</p> : (
        <>
          {/* What is sent stays in the open; the cost waits behind "?". */}
          {said(<p className="sub">When you ask, your question and the figures it needs go to Anthropic. Ledger replaces the names it recognizes (your household, employers, accounts and banks) with labels, and a receipt photo goes as it is. Settings lists everything sent.</p>)}
          <Tuck q={t('What it costs')}>{t("It runs on Claude, made by Anthropic, with a key of your own. You pay Anthropic directly for what you use, usually well under a dollar a month for a household. Ledger sends only what each job needs, such as the month's totals or the picture you chose.")}</Tuck>
          <div className="key-guide">
            <ol>
              {/* Billing, API keys, Create key and Individual name what Anthropic's own site shows, so they stay as that site writes them. */}
              <li>{rich(t("<b>Make an account.</b> {site} When it asks how you'll use it, choose <b>Individual</b>. This is separate from a Claude subscription."), { site: <a className="button" href="https://console.anthropic.com/" target="_blank" rel="noreferrer">{t("Open Anthropic's site ↗")}</a> })}</li>
              <li>{rich(t('<b>Add credit.</b> Under {billing}, add a card and add credit. $5 is the least and lasts a long time.'), { billing: <a href="https://console.anthropic.com/settings/billing" target="_blank" rel="noreferrer">Billing</a> })}</li>
              <li>{rich(t('<b>Make a key.</b> A key is like a password that lets Ledger use your Claude account. Under {keys}, choose "Create key", name it Ledger, and copy it.'), { keys: <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">API keys</a> })}</li>
              <li>{rich(t('<b>Paste it here.</b> Ledger checks it with Anthropic before saving.'))}</li>
            </ol>
            <p className="guide-line"><GuideLink id="ai" /></p>
          </div>
          <form onSubmit={save} noValidate className="token-form">
            <label className="field grow"><span>{t('Anthropic API key')}</span><input type="password" value={key} autoComplete="off" placeholder="sk-ant-..." onChange={(e) => { setKey(e.target.value); setErr(''); }} /></label>
            {said(<button type="submit" className={key.trim() ? 'primary' : undefined} disabled={busy}>{busy ? 'Checking…' : 'Save key'}</button>)}
          </form>
          {err && <p className="error" role="alert">{err}</p>}
          <p className="sub">{auth?.ingress ? t('Inside Home Assistant you can use the AI set up there instead: Settings, "AI and logos".') + ' ' : ''}{t('Not now? Skip this step. It is in Settings, "AI and logos", whenever you want it.')}</p>
        </>
      )}
    </>
  );
}

/**
 * The screens, in order (2026-11-30 rework: one question a screen). Several screens can belong to one counted
 * step: the count at the top says "Step 2 of 7 · Your accounts" for both account screens, and the thin bar
 * moves across every screen. `skip` puts "Skip for now" beside Continue.
 */
const SCREENS: { step: (typeof STEPS)[number]; title: string; skip?: boolean }[] = [
  { step: 'Welcome', title: 'Welcome to Ledger' },
  { step: 'Your household', title: 'Where do you live?' },
  { step: 'Your household', title: 'Who is in your household?' },
  // Names come first on this screen, so its title covers both, not only the job question below them.
  { step: 'Your household', title: 'About you', skip: true },
  { step: 'Your accounts', title: 'How do you want to get your money in?', skip: true },
  { step: 'Your accounts', title: 'Do you own a home or a car?', skip: true },
  { step: 'Paydays', title: "See what's left before payday", skip: true },
  { step: 'Side income', title: 'Any income with no tax taken out?', skip: true },
  { step: 'Taxes', title: "Estimate this year's taxes", skip: true },
  { step: 'Budgets', title: 'How do you want to budget?' },
  { step: 'Budgets', title: 'What does each kind of spending get?', skip: true },
  { step: 'Your CFO', title: 'Ask about your money in plain words', skip: true },
  { step: 'Backups', title: 'Choose your cloud…', skip: true },
  { step: 'All set', title: "You're set" },
];

/** Only inside the apps, for a Ledger kept on the device itself: where to keep a safety copy. Each choice opens the
 *  app's own Backups window at that part, where it is switched on; nothing is switched on from this screen. */
function BackupStep() {
  const app = () => (window as any).ledgerApp || {};
  const [on, setOn] = useState<{ icloud?: boolean; folder?: boolean }>(() => app().backup || {});
  useEffect(() => { const again = () => setOn({ ...(app().backup || {}) }); addEventListener('ledger-app-changed', again); return () => removeEventListener('ledger-app-changed', again); }, []);
  const device = deviceWord();
  const open = (part: 'icloud' | 'folder') => tellApp({ type: 'icloud', part });
  const mark = (path: ReactNode) => <svg className="backup-mark" viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>;
  return (
    <>
      <p className="sub first">{t("Your Ledger is kept on this {device} and nowhere else. A backup means a lost or broken {device} doesn't take your figures with it.", { device })}</p>
      <div className="setup-ways">
        <button type="button" className={`setup-way ${on.icloud ? 'on' : ''}`} onClick={() => open('icloud')}>
          {mark(<path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.2 4.5 4.5 0 0 0 7 18z" />)}
          <span><b>{t('In my iCloud')}{on.icloud && <i className="way-on">{t('✓ On')}</i>}</b><small>{t('Use your Ledger on all your Apple devices, with a locked copy kept in your own iCloud.')}</small></span>
        </button>
        <button type="button" className={`setup-way ${on.folder ? 'on' : ''}`} onClick={() => open('folder')}>
          {mark(<><rect x="3" y="13" width="18" height="7" rx="2" /><path d="M5.5 13 7.6 5.6A2 2 0 0 1 9.5 4h5a2 2 0 0 1 1.9 1.6L18.5 13" /><path d="M7 16.5h.01M10.5 16.5h6" /></>)}
          <span><b>{t('In a folder I choose')}{on.folder && <i className="way-on">{t('✓ On')}</i>}</b><small>{t("An extra safety copy on a home server or a drive of your own. A backup only: it doesn't share your Ledger with your other devices.")}</small></span>
        </button>
      </div>
      <p className="sub">{t("Choose one or both: iCloud to use it everywhere, a folder for a copy you hold yourself. You can change this later in Settings, where a shared folder on a home server can also take iCloud's place for sharing between devices.")}</p>
      <Tuck q={t('Where each copy goes')}>{t("Each choice opens Backups, where you switch it on; nothing is backed up until you do. iCloud is Apple's computers, not yours: the copy is locked on this {device} before it leaves, with a key only your own devices hold. A folder backup goes only to the folder you pick. Neither one is sent to us or to anyone else.", { device })}</Tuck>
    </>
  );
}

/** The last screen's one result: what is left before payday, from what was just entered, when there is anything to go on. */
function FirstAnswer() {
  const { data: o } = useData<any>('/api/cashflow');
  if (!o) return null;
  const pay = o.nextPayday;
  const something = (o.events?.length || 0) > 0 || Number(o.balance) !== 0;
  if (!something) return <p className="sub first">{t('Ledger fills in as your accounts and purchases come in. The quickest next step is to connect your bank or add your checking account, from Settings or the round "+" button.')}</p>;
  const said = pay ? o.beforePayday : o.lowest.balance;
  return (
    <>
      <p className="sub first">{t('Here is your first answer, from what you just entered.')}</p>
      <div className="setup-result">
        <small>{pay ? t('Left before payday · {day}', { day: dayShort(pay.date) }) : t('Lowest projected balance through {day}', { day: dayShort(o.horizon) })}</small>
        <b>{dollars(said)}</b>
        <small>{pay ? t('after the bills due before then') : t('on {day}', { day: dayShort(o.lowest.date) })}</small>
        <BalanceLine o={o} said={said} />
      </div>
    </>
  );
}

export default function Setup({ first, onDone }: { first: boolean; onDone: () => void }) {
  const [at, setAt] = useState(first ? 0 : 1);
  // A copy someone was invited to (it came with a setup code) lives on that person's server; any other is the reader's own.
  const { data: auth } = useData<any>('/api/auth/status');
  const invited = !!auth?.invited;
  const { data: update } = useData<{ offered?: boolean }>('/api/update');   // the ready-made Docker image checks for updates from the start
  const last = SCREENS.length - 1;
  // With the tax section off (someone not in the United States) the Taxes step is passed over, both ways,
  // and the count is one shorter.
  const taxesOn = useTaxes();
  // The household screen that asks filing status and children is passed over too: both are only for the tax estimate.
  // The backup screen is only for a Ledger kept inside one of the apps, with no server: a Ledger on a server
  // (a home server, Docker, Home Assistant, a copy someone hosts) is backed up there, not from this screen.
  const onDevice = !!(window as any).ledgerApp?.icloud;
  const [backedUp, setBackedUp] = useState(false);
  // Someone who chose "In my iCloud" on the app's first screen has already answered this step: it is passed over.
  const [inCloud, setInCloud] = useState(false);
  useEffect(() => { const read = () => { const b = (window as any).ledgerApp?.backup; setBackedUp(!!(b?.icloud || b?.folder)); setInCloud(!!b?.sharing); }; read(); addEventListener('ledger-app-changed', read); return () => removeEventListener('ledger-app-changed', read); }, []);
  const skipped = (n: number) => (!taxesOn && (SCREENS[n]?.step === 'Taxes' || SCREENS[n]?.title === 'Who is in your household?')) || ((!onDevice || inCloud) && SCREENS[n]?.step === 'Backups');
  const go = (by: 1 | -1) => { let n = at + by; while (n > 0 && n < last && skipped(n)) n += by; setAt(Math.max(0, Math.min(last, n))); window.scrollTo(0, 0); };
  const screen = SCREENS[at];
  const counted = [...new Set(SCREENS.filter((x, i) => i > 0 && i < last && !skipped(i)).map((x) => x.step))];
  const finish = async () => { await api('/api/setup/done', { method: 'POST' }); forgetLoaded(); onDone(); };
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const mark = useCallback((id: string, on: boolean) => setPending((p) => {
    if (p.has(id) === on) return p;
    const next = new Set(p); if (on) next.add(id); else next.delete(id); return next;
  }), []);
  const lead = pending.size === 0;   // Continue is the main button unless this screen's own action is still to do
  return (
    <Pending.Provider value={mark}>
    <div className={`setup${screen.step === 'Backups' ? ' sky' : ''}`}>
      {/* The backup screen's own backdrop: the page fades up into a sky with a few plain clouds
          drifting by. Three small drawings moved by transform alone, still under reduce-motion; plain looks only. */}
      {screen.step === 'Backups' && (
        <div className="setup-sky" aria-hidden="true">
          {[[1, 6, 95, -20, 10], [1.5, 16, 130, -75, 56], [0.75, 1, 110, -48, 80], [1.15, 40, 150, -110, 30], [1.3, 62, 170, -60, 68]].map(([size, top, secs, delay, x]) => (
            <svg key={top} viewBox="2 3 20 16" style={{ top: `${top}%`, animationDuration: `${secs}s`, animationDelay: `${delay}s`, ['--size' as any]: size, ['--x' as any]: `${x}vw` }}><path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.2 4.5 4.5 0 0 0 7 18z" /></svg>
          ))}
        </div>
      )}
      <div className="setup-inner">
        <div className="setup-top">
          <span className="setup-count">{at === 0 || at === last ? 'Ledger' : t('Step {n} of {total} · {step}', { n: counted.indexOf(screen.step) + 1, total: counted.length, step: t(screen.step) })}</span>
          <span className="grow" />
          {/* Leaves the whole guide; it can be run again from Settings. "Skip for now", at the foot, passes over one screen. */}
          {at < last && <button className="link" onClick={finish}>{first ? t('Finish later') : t('Close')}</button>}
        </div>
        <div className="setup-bar" role="progressbar" aria-valuemin={0} aria-valuemax={last} aria-valuenow={at} aria-label={t('How far through setup')}><i style={{ width: `${(at / last) * 100}%` }} /></div>
        <section className="card setup-card">
          {/* The first thing on the first screen: the language, before anything else is read. */}
          {at === 0 && <LanguageRow />}
          <h1 className="setup-title">{t(screen.title)}</h1>
          {at === 0 && (
            <>
              <p className="sub first">{t("Ledger keeps your household's money in one place: what you have, what's coming out before payday, and where it goes each month.")}</p>
              <p className="sub">{t('The next few screens set it up in about five minutes. Every one can be skipped, and everything can be changed later in Settings.')}</p>
              <Tuck q={invited ? t('Where this copy is kept') : t('What is kept, and what is sent')}>{invited
                ? t('This copy is your household\'s alone. It is kept apart from every other household\'s and opens only for you. It lives on the home server of the person who invited you, who looks after it and its backups.')
                : t('This Ledger is yours alone. What you enter is kept where you chose to keep it: there is no account with us and no copy on anyone else\'s computers. Nothing you enter is sent anywhere unless you switch on something that needs it, such as connecting a bank or the AI features, and each of those says what it sends before you do.') + ' ' + (update?.offered ? t('Two things are on to begin with: Ledger fetches shops\' logos, and once a day it asks GitHub whether a newer version is out. You can switch either off at the end of this guide.') : t('One thing is on to begin with: Ledger fetches shops\' logos from the internet, which you can switch off at the end of this guide.'))}</Tuck>
            </>
          )}
          {at === 1 && <Household part="home" />}
          {at === 2 && <Household part="who" />}
          {at === 3 && <Household part="work" />}
          {at === 4 && <Accounts part="money" />}
          {at === 5 && <Accounts part="own" />}
          {at === 6 && <><p className="sub first">{t("Tell Ledger when money comes in, and it shows what's left after the bills due before your next paycheck.")}</p><Paydays /></>}
          {at === 7 && <><p className="sub first">{rich(t('Tutoring, deliveries, freelance work? Name it and press <b>Switch on</b>, and Ledger tracks that pay and the extra tax on it.'))}</p><Tuck q={t('What switching it on adds')}>{t("It is off until you switch it on, because most households don't need it. Switched on, it adds a category for that pay, the extra tax on the Taxes page, and business expenses you can claim.")}</Tuck><SideGig /></>}
          {at === 8 && <TaxStep />}
          {at === 9 && <Budgets part="way" />}
          {at === 10 && <Budgets part="amounts" />}
          {at === 11 && <AiStep />}
          {at === 12 && <BackupStep />}
          {at === last && (
            <>
              <FirstAnswer />
              <div className="label setup-on-label">{t('On to begin with')}</div>
              <LogoFetch short />
              <UpdateCheckSwitch />
              <Tuck q={t('Three things worth knowing')}>{t('The round "+" button adds a purchase from any page; Settings holds everything you just entered; and "Ask your CFO" under the menu answers questions about your money in plain words.')}</Tuck>
            </>
          )}
        </section>
        <div className="setup-nav">
          {at > 0 && <button onClick={() => go(-1)}>{t('Back')}</button>}
          <span className="grow" />
          {/* "Skip for now" passes over this one screen; it moves on exactly as Continue does. */}
          {screen.skip && !(screen.step === 'Backups' && backedUp) && <button className="link setup-skip" onClick={() => go(1)}>{t('Skip for now')}</button>}
          {at < last ? <button className={lead ? 'primary' : undefined} onClick={() => go(1)}>{at === 0 ? t("Let's start") : t('Continue')}</button> : <button className="primary" onClick={finish}>{t('Open Ledger')}</button>}
        </div>
      </div>
    </div>
    </Pending.Provider>
  );
}


/** The setup guide's first choice: the language, each named in itself so anyone can find their own. It starts on the
 *  device's language; choosing another redraws the guide in it, and it is kept on this device (Settings > Language). */
function LanguageRow() {
  const now = lang();
  useEffect(markLangTold, []);
  return (
    <div className="setup-lang" data-go="setup-language">
      <Hello lang={now} />
      <div className="setup-lang-row">
        <div className="seg" role="group" aria-label={t('Language')}>
          {LANGS.map((l) => <button key={l.id} type="button" lang={l.locale} className={now === l.id ? 'on' : ''} aria-pressed={now === l.id} onClick={() => { if (l.id !== now) setLang(l.id); }}>{l.name}</button>)}
        </div>
      </div>
      {/* Only in Spanish or French: what is missing there, and where to change it. Nothing under the row in English. */}
      {now !== 'en' && <small>{t('This language is in beta: some screens are still in English. You can change it in Settings.')}</small>}
    </div>
  );
}
