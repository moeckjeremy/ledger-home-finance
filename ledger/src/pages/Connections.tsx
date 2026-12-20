import { rich } from '../guides/rich';
import { t, plural, lang, setLang, LANGS, locale, deviceLocale } from '../i18n';
import { WholeLedger, BringInLedger } from '../WholeLedger';
import { Problems, problemsWhere } from '../Problems';
import { AiModels } from '../AiModels';
import { OtherAi } from '../OtherAi';
import { WeekTipSettings } from '../WeekTip';
import { PhoneApp, MoveHere, canMoveHere, DeviceNotify, inPhoneApp, inMacApp, tellApp, appTaps, SharingRows, deviceWord, appSignIn, justTyped, SiriList, siriHere } from '../PhoneApp';
import { tapState, tapIntroDue, tapIntroSeen } from '../tapState';
import { GO, jump } from '../go';
import { SettingsSearch } from '../SettingsSearch';
import { NeedsBox } from '../NeedsBox';
import { CurrencySettings } from '../Currency';
import { BudgetMonth, budgetDayWords } from '../BudgetMonth';
import { ChangeAhead } from '../ChangeAhead';
import { TeamLook } from '../TeamLook';
import { readTeam } from '../team';
import { currencyCode, budgetStartDay, pct } from '../lib';
import { GigPay } from './GigPay';
import { UpdateSettings } from '../UpdateNotice';
import { useTaxes, setTaxes } from '../lib';
import { AllowanceSwitch } from './Allowance';
import { at } from '../base';
import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Fold, Logo, MoneyInput, NumField, Tuck, sure, Empty, AiBox, Reveal, Few, Modal, Swap } from '../ui';
import { StatementReader } from './Statements';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { api, bankFailWords, cents, forgetLoaded, money, useData, useGig } from '../lib';
import { choosePhoto, photoUrl, readPhotoMeta, removePhoto, savePhotoMeta, type PhotoMeta, framing, photoTone } from '../photo';
import { ACCENTS, COLORWAYS, STANDARD_LOOK, FONTS, INKS, readLook, saveLook, type Look, SIZES, readSize, saveSize, HOLIDAY_NAMES, holidays, setHolidays, applyLook } from '../appearance';
import { GuideLink, showGuide } from '../GuideLink';

const TYPES = [
  ['checking', t('Checking')], ['savings', t('Savings')], ['credit', t('Credit card')], ['investment', t('Investment or retirement')], ['hsa', t('Health savings account')], ['property', t('Home, vehicle or other property')],
  ['auto', t('Car loan')], ['mortgage', t('Mortgage')], ['loan', t('Other loan')], ['insurance', t('Insurance policy')],
];

const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return t('just now');
  if (m < 60) return plural(m, '{n} minute ago', '{n} minutes ago');
  const h = Math.round(m / 60);
  return h < 24 ? plural(h, '{n} hour ago', '{n} hours ago') : plural(Math.round(h / 24), '{n} day ago', '{n} days ago');
};

export function PasswordForm({ mode, onDone, withCode = false }: { mode: 'setup' | 'login'; onDone: () => void; withCode?: boolean }) {
  // withCode: a new household's copy asks for its one-time setup code along with the first password.
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState('');
  // Inside the apps, with the password kept on this device: Face ID signs in. The app hands the password to this
  // page only after the person has passed Face ID, Touch ID or the passcode.
  const kept = mode === 'login' && !!appSignIn()?.kept;
  const [waiting, setWaiting] = useState(false);
  const asked = useRef(false);
  const rekeep = useRef(false);   // the kept password was refused: the next one typed takes its place without asking
  const useKept = () => { setErr(''); setWaiting(true); tellApp({ type: 'use-password' }); };
  useEffect(() => {
    if (!kept) return;
    const got = async (e: Event) => {
      const pw = (e as CustomEvent).detail?.password;
      setWaiting(false);
      if (!pw) { (document.querySelector('.pw-form input[name="password"]') as HTMLInputElement | null)?.focus(); return; }   // cancelled or failed: straight to the password box, no error
      try { await api('/api/auth/login', { method: 'POST', body: { password: pw } }); onDone(); }
      catch (x: any) {
        // Refused: the password was changed since it was kept. Forget it, and ask for it once more.
        if (x.status === 401) { tellApp({ type: 'forget-password' }); rekeep.current = true; setErr(t('Your password changed. Type the new one, and {method} will use it next time.', { method: appSignIn()?.method || 'Face ID' })); }
        else setErr(x.message);
      }
    };
    addEventListener('ledger-kept-password', got);
    if (!asked.current) { asked.current = true; setTimeout(useKept, 400); }   // asked once, as the screen appears
    return () => removeEventListener('ledger-kept-password', got);
  }, [kept]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'setup' && password.length < 8) return setErr(t('Use at least 8 characters.'));
    if (mode === 'setup' && password !== again) return setErr(t("The two passwords don't match."));
    if (withCode && !code.trim()) return setErr(t('Enter the setup code you were given.'));
    if (!password) return setErr(t('Enter your password.'));
    try {
      await api(`/api/auth/${mode}`, { method: 'POST', body: withCode ? { password, code } : { password } });
      // Signed in by typing the password: the app may offer this device a quicker way next time (SignInTip).
      if (mode === 'login') { try { if (!localStorage.getItem('ledger-signin-tip')) localStorage.setItem('ledger-signin-tip', 'due'); } catch { /* private window */ } }
      // Inside the apps: the dashboard may offer to keep this password behind Face ID (SignInTip). Held in memory only.
      if (mode === 'login' && rekeep.current) { rekeep.current = false; tellApp({ type: 'keep-password', password }); }
      else if (mode === 'login' && appSignIn()?.can && !appSignIn()?.kept) justTyped(password);
      setPassword('');
      setAgain('');
      onDone();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <form onSubmit={submit} noValidate className="pw-form">
      {kept && <button type="button" className="primary" disabled={waiting} onClick={useKept} data-go="kept-sign-in">{waiting ? t('Waiting…') : t('Sign in with {method}', { method: appSignIn()!.method })}</button>}
      {kept && <small className="pw-or">{t('or type your password')}</small>}
      {withCode && (
        <label className="field"><span>{t('Setup code')}</span>
          <input type="text" value={code} autoFocus autoComplete="off" spellCheck={false} onChange={(e) => { setCode(e.target.value); setErr(''); }} />
        </label>
      )}
      {/* Ledger has no user name, and password managers file a password badly without one. This field gives
          them a fixed name to keep it under; it isn't shown and isn't sent. */}
      <input type="text" name="username" autoComplete="username" value="Ledger" readOnly tabIndex={-1} aria-hidden="true" className="pw-user" />
      <label className="field"><span>{mode === 'setup' ? t('New password') : t('Password')}</span>
        <input type="password" name="password" value={password} autoFocus placeholder={mode === 'setup' ? t('At least 8 characters') : ''} autoComplete={mode === 'setup' ? 'new-password' : 'current-password'} onChange={(e) => { setPassword(e.target.value); setErr(''); }} />
      </label>
      {mode === 'setup' && (
        <label className="field"><span>{t('Type it again')}</span>
          <input type="password" value={again} autoComplete="new-password" onChange={(e) => { setAgain(e.target.value); setErr(''); }} />
        </label>
      )}
      <button type="submit" className={kept ? '' : 'primary'}>{mode === 'setup' ? t('Set password') : t('Sign in')}</button>
      {err && <p className="error" role="alert">{err}</p>}
    </form>
  );
}

/** "Forgot your password?" on a family copy's sign-in screen: a reset code from whoever runs the copy, and a new password. */
export function ForgotPassword({ onDone, canEmail, first }: { onDone: () => void; canEmail?: boolean; first?: boolean }) {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState('');
  if (!open) return <p className="sub forgot"><button className="link" onClick={() => setOpen(true)}>{first ? t("Can't get in? Set a password with a reset code") : t('Forgot your password?')}</button></p>;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return setErr(t('Enter the reset code.'));
    if (password.length < 8) return setErr(t('Use at least 8 characters.'));
    if (password !== again) return setErr(t("The two passwords don't match."));
    try { await api('/api/auth/reset', { method: 'POST', body: { code, password } }); onDone(); } catch (x: any) { setErr(x.message); }
  };
  const emailMe = async () => {
    setErr('');
    try { await api('/api/auth/forgot', { method: 'POST' }); setAsked(true); } catch (x: any) { setErr(x.message); }
  };
  return (
    <form onSubmit={submit} noValidate className="pw-form forgot">
      {canEmail ? (
        asked
          ? <p className="sub" role="status">{t('A reset code is on its way to the email address your Ledger was set up with. It usually arrives within a couple of minutes; check your junk folder too. Enter it below with a new password.')}</p>
          : <>
              <p className="sub">{t('Ledger will email a one-time reset code to the address your Ledger was set up with. Then enter it here with a new password.')}</p>
              <button type="button" className="primary" onClick={emailMe}>{t('Email me a reset code')}</button>
            </>
      ) : <p className="sub">{t('Ask the person who set up your Ledger for a reset code. They can send one from their own Ledger, and it arrives by email. It works once, for a day.')}</p>}
      <label className="field"><span>{t('Reset code')}</span><input type="text" value={code} autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX" onChange={(e) => { setCode(e.target.value); setErr(''); }} /></label>
      <label className="field"><span>{t('New password')}</span><input type="password" value={password} autoComplete="new-password" placeholder={t('At least 8 characters')} onChange={(e) => { setPassword(e.target.value); setErr(''); }} /></label>
      <label className="field"><span>{t('Type it again')}</span><input type="password" value={again} autoComplete="new-password" onChange={(e) => { setAgain(e.target.value); setErr(''); }} /></label>
      <button type="submit" className="primary">{t('Set the new password')}</button>
      <button type="button" onClick={() => setOpen(false)}>{t('Back to sign in')}</button>
      {err && <p className="error" role="alert">{err}</p>}
    </form>
  );
}

/** Change the password, and sign other devices out, from Settings. */
function PasswordTools() {
  const { data: d, reload } = useData('/api/auth/devices');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ current: '', password: '', again: '' });
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const change = async (e: React.FormEvent) => {
    e.preventDefault(); setNote('');
    if (f.password.length < 8) return setErr(t('Use at least 8 characters for the new one.'));
    if (f.password !== f.again) return setErr(t("The two new passwords don't match."));
    try {
      const r = await api('/api/auth/password', { method: 'POST', body: { current: f.current, password: f.password } });
      setOpen(false); setF({ current: '', password: '', again: '' }); setErr('');
      setNote(r.signedOut ? plural(r.signedOut, 'Password changed. {n} other device was signed out.', 'Password changed. {n} other devices were signed out.') : t('Password changed.')); reload();
    } catch (x: any) { setErr(x.message); }
  };
  return (
    <>
      {!open ? <button onClick={() => { setOpen(true); setNote(''); }}>{t('Change password')}</button> : (
        <form onSubmit={change} noValidate className="pw-form">
          <input type="text" name="username" autoComplete="username" value="Ledger" readOnly tabIndex={-1} aria-hidden="true" className="pw-user" />
          <label className="field"><span>{t('Current password')}</span><input type="password" value={f.current} autoFocus autoComplete="current-password" onChange={(e) => { setF({ ...f, current: e.target.value }); setErr(''); }} /></label>
          <label className="field"><span>{t('New password')}</span><input type="password" value={f.password} autoComplete="new-password" placeholder={t('At least 8 characters')} onChange={(e) => { setF({ ...f, password: e.target.value }); setErr(''); }} /></label>
          <label className="field"><span>{t('Type it again')}</span><input type="password" value={f.again} autoComplete="new-password" onChange={(e) => { setF({ ...f, again: e.target.value }); setErr(''); }} /></label>
          <button type="submit" className="primary">{t('Change it')}</button>
          <button type="button" onClick={() => { setOpen(false); setErr(''); }}>{t('Cancel')}</button>
          {err && <p className="error" role="alert">{err}</p>}
          <small className="sub">{t('Changing it signs out your other devices.')}</small>
        </form>
      )}
      {!open && d && d.others > 0 && <button onClick={async () => { const r = await api('/api/auth/signout-others', { method: 'POST' }); setNote(plural(r.signedOut, '{n} other device signed out.', '{n} other devices signed out.')); reload(); }}>{plural(d.others, 'Sign out {n} other device', 'Sign out {n} other devices')}</button>}
      {note && <p className="good" role="status">{note}</p>}
    </>
  );
}

/**
 * Settings, Password, "People who can sign in": a password of their own for each adult in the household.
 * Everyone sees the same Ledger. The first sign-in adds and removes the others; each person changes their
 * own password with "Change password" above.
 */
function People() {
  const { data: d, reload } = useData('/api/auth/people');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', password: '' });
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  if (!d || !d.passwordSet) return null;
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setNote('');
    if (!f.name.trim()) return setErr(t('Enter their name.'));
    if (f.password.length < 8) return setErr(t('Use at least 8 characters for their password.'));
    try {
      await api('/api/auth/people', { method: 'POST', body: f });
      setNote(t('{name} can now sign in with that password, and can change it to one only they know from Settings, Change password.', { name: f.name.trim() }));
      setF({ name: '', password: '' }); setOpen(false); setErr(''); reload();
    } catch (x: any) { setErr(x.message); }
  };
  const remove = async (p: any) => {
    if (!(await sure(t("Remove {name}'s sign-in? Their devices are signed out straight away. Nothing in Ledger is deleted.", { name: p.name })))) return;
    try { await api(`/api/auth/people/${p.id}`, { method: 'DELETE' }); setNote(t('{name} can no longer sign in.', { name: p.name })); reload(); } catch (x: any) { setNote(x.message); }
  };
  const devices = (n: number) => (n ? plural(n, '{n} device signed in', '{n} devices signed in') : t('not signed in anywhere'));
  return (
    <div className="people">
      <div className="group-head"><span>{t('People who can sign in')}</span><span className="num">{d.people.length + 1}</span></div>
      <div className="row"><span className="grow wrap">{d.you === 0 ? t('The first sign-in (you)') : t('The first sign-in')}<small>{devices(d.firstDevices)} · {t('adds and removes the others')}</small></span></div>
      {d.people.map((p: any) => (
        <div key={p.id} className="row">
          <span className="grow wrap">{d.you === p.id ? t('{name} (you)', { name: p.name }) : p.name}<small>{devices(p.devices)}</small></span>
          {d.canManage && <button className="link" onClick={() => remove(p)}>{t('Remove')}</button>}
        </div>
      ))}
      {d.canManage && (!open ? <button onClick={() => { setOpen(true); setNote(''); }} style={{ marginTop: 10 }}>{t('Add a person')}</button> : (
        <form onSubmit={add} noValidate className="pw-form">
          <p className="sub">{t('Give another adult in your household a password of their own. They see the same Ledger as you.')}</p>
          <Tuck q={t('What this changes')}>{t('Either of you can then change your own password without the other needing to know it, and you can take their sign-in away without changing yours.')}</Tuck>
          <label className="field"><span>{t('Their name')}</span><input type="text" value={f.name} autoFocus autoComplete="off" maxLength={40} onChange={(e) => { setF({ ...f, name: e.target.value }); setErr(''); }} /></label>
          <label className="field"><span>{t('A password to start them off')}</span><input type="password" value={f.password} autoComplete="new-password" placeholder={t('At least 8 characters, different from yours')} onChange={(e) => { setF({ ...f, password: e.target.value }); setErr(''); }} /></label>
          <button type="submit" className="primary">{t('Add them')}</button>
          <button type="button" onClick={() => { setOpen(false); setErr(''); }}>{t('Cancel')}</button>
          {err && <p className="error" role="alert">{err}</p>}
        </form>
      ))}
      {note && <p className="good" role="status">{note}</p>}
    </div>
  );
}

/** Settings, "What Ledger has learned": the filing and tax-claim rules made as the app is used, each with Remove. */
/** Settings, "Delete everything" on a family copy: wipes the household's own copy after the words are typed out. */
function EraseEverything({ hasPassword }: { hasPassword: boolean }) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [gone, setGone] = useState(false);
  const ready = words.trim().toLowerCase() === 'delete everything' && (!hasPassword || password !== '');
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true); setErr('');
    try {
      await api('/api/auth/erase', { method: 'POST', body: { confirm: words, password } });
      (window as any).ledgerBusyUntil = Date.now() + 3600000;      // no auto-reload while this message is up
      setGone(true);
    } catch (x: any) { setErr(x.message || t('Could not do that.')); setBusy(false); }
  };
  if (gone) return (
    <section className="card">
      <div className="card-head"><h2>{t('Everything has been deleted')}</h2></div>
      <p className="sub first">{t('Your copy of Ledger is empty. You can close this page. If you ever want to start again, open the same address and it will begin from the first step.')}</p>
    </section>
  );
  return (
    <section className="card">
      <div className="card-head"><h2>{t('Delete everything')}</h2></div>
      <p className="sub first">{t("Removes everything in your copy of Ledger for good: accounts, transactions, budgets, bills, goals, receipts, tax figures, the bank connection, and every password and sign-in. It can't be undone, and nobody can get it back for you. The person who runs the server is told only that your copy is now empty. Its nightly backups, which you can't reach from here, drop the last trace within about a month.")}</p>
      <p className="sub">{t('Want a copy first?')} <a href={at('/api/export/transactions.csv')} download>{t('Download your transactions')}</a>.</p>
      {!open ? <button onClick={() => setOpen(true)}>{t('Delete everything…')}</button> : (
        <form onSubmit={go} noValidate className="erase-form">
          <label><span>{sides(t('Type {words} to go ahead'))[0]}<b>delete everything</b>{sides(t('Type {words} to go ahead'))[1]}</span><input type="text" value={words} autoFocus autoComplete="off" autoCapitalize="none" onChange={(e) => { setWords(e.target.value); setErr(''); }} /></label>
          {hasPassword && <label>{t('Your Ledger password')}<input type="password" value={password} autoComplete="current-password" onChange={(e) => { setPassword(e.target.value); setErr(''); }} /></label>}
          <div className="add-actions">
            <button type="submit" className="danger" disabled={!ready || busy}>{busy ? t('Deleting…') : t('Delete everything for good')}</button>
            <button type="button" onClick={() => { setOpen(false); setWords(''); setPassword(''); setErr(''); }}>{t('Cancel')}</button>
          </div>
          {err && <p className="error" role="alert">{err}</p>}
        </form>
      )}
    </section>
  );
}

function Rules() {
  const { data: r, reload } = useData('/api/rules');
  if (!r) return null;
  const forget = async (kind: 'filing' | 'claims', merchant: string) => { await api('/api/rules/forget', { method: 'POST', body: { kind, merchant } }); reload(); };
  const tidy = (m: string) => m.replace(/%/g, '').trim();
  const range = (x: any) => (x.min != null ? ` (${t('{amount} or more', { amount: money(x.min) })})` : x.max != null ? ` (${t('under {amount}', { amount: money(x.max) })})` : '');
  return (
    <section className="card">
      <div className="card-head"><h2>{t('What Ledger has learned')}</h2></div>
      <p className="sub first">{t('These rules were made as you used the app. Taking one off changes nothing already filed; it only stops applying to what comes next.')}</p>
      <div className="group-head"><span>{t('Always filed in a category')}</span><span className="num">{r.filing.length}</span></div>
      {r.filing.length === 0 && <p className="sub">{t('None yet. They are made when you change a purchase\'s category and choose "every purchase from this shop".')}</p>}
      {r.filing.map((x: any) => <div key={x.merchant} className="row"><span className="grow wrap">{x.merchant}<small>{t('goes in {category}', { category: `${x.icon} ${x.category}` })}</small></span><button className="link" onClick={() => forget('filing', x.merchant)}>{t('Remove')}</button></div>)}
      <div className="group-head"><span>{t('Always claimed for tax')}</span><span className="num">{r.claims.length}</span></div>
      {r.claims.length === 0 && <p className="sub">{t('None yet. They are made when you claim a purchase and choose to do the same for that shop every time.')}</p>}
      {r.claims.map((x: any) => <div key={x.merchant} className="row"><span className="grow wrap">{tidy(x.merchant)}<small>{x.kind === 'teaching' ? t('{pct}% claimed as a classroom expense', { pct: Math.round(x.pct) }) : t('{pct}% claimed as a business expense', { pct: Math.round(x.pct) })}</small></span><button className="link" onClick={() => forget('claims', x.merchant)}>{t('Remove')}</button></div>)}
      {r.names.length > 0 && <>
        <div className="group-head"><span>{t('Bills you renamed')}</span><span className="num">{r.names.length}</span></div>
        {r.names.map((x: any) => <div key={x.id} className="row"><span className="grow wrap">{x.name}<small>{t('the bank calls it {name}', { name: x.bank })}{range(x)}</small></span></div>)}
        <small className="sub">{t('Change these with Rename on the Recurring page.')}</small>
      </>}
    </section>
  );
}

/** "Updated 7:22 AM", "Updated yesterday", "Updated 3 days ago": when the bank last sent a figure for an account. */
function updatedAgo(at?: number | null) {
  if (!at) return '';
  const then = new Date(at), now = new Date();
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(then.getFullYear(), then.getMonth(), then.getDate()).getTime()) / 86400000);
  if (days <= 0) return t('Updated {time}', { time: then.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) });
  return days === 1 ? t('Updated yesterday') : t('Updated {n} days ago', { n: days });
}

/**
 * Settings, "Synced accounts": the accounts under their banks,
 * each bank saying whether its connection is well. The status is the bank's, because the bank is what gets
 * reconnected: a healthy bank has a green light and "Up to date"; one that needs something gets an amber
 * edge, says what in plain words, and offers the way to fix it. Each account carries a light to match and
 * when it was last updated. An account that is merely quiet under a healthy bank gets a hollow light and
 * "No recent changes", so it reads as normal. Amber, never red: a dropped bank is a nuisance, not a danger.
 */
// "A", "A and B", "A, B and C", "A, B and 3 more".
const namesList = (names: string[]) => (names.length <= 3
  ? (names.length > 1 ? t('{list} and {last}', { list: names.slice(0, -1).join(', '), last: names[names.length - 1] }) : names[0] ?? '')
  : t('{list} and {n} more', { list: names.slice(0, 2).join(', '), n: names.length - 2 }));
// A sentence with one element inside it (a link, a bold word): the words either side of its one blank.
const sides = (s: string) => { const [a, b = ''] = s.split(/\{\w+\}/); return [a, b] as const; };
// A sentence with several elements inside it: each {blank} is drawn as the element given for it.
const withParts = (s: string, parts: Record<string, React.ReactNode>) => s.split(/(\{\w+\})/).map((p, i) => <Fragment key={i}>{/^\{\w+\}$/.test(p) && p.slice(1, -1) in parts ? parts[p.slice(1, -1)] : p}</Fragment>);
function SyncedAccounts({ accounts, banks, left = [], onChanged }: { accounts: any[]; banks: { institution: string; state: 'ok' | 'again' | 'failed' | 'quiet'; days: number }[]; left?: { name: string; institution: string; at: number; how: 'removed' | 'hand' | 'combined' }[]; onChanged: () => void }) {
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState('');
  const says = (b: { state: string; days: number }) => (b.state === 'again' ? t('Needs you to sign in again') : b.state === 'failed' ? t("Last update didn't go through") : b.state === 'quiet' ? t('No new figures in {n} days', { n: b.days }) : t('Up to date'));
  const again = async () => {
    setChecking(true);
    try { await api('/api/simplefin/sync', { method: 'POST' }); } catch { /* the heading will still say what is wrong */ }
    setChecking(false); onChanged(); dispatchEvent(new CustomEvent('ledger-refresh'));
  };
  const setType = async (a: any, type: string) => {
    try { await api(`/api/accounts/${a.id}/type`, { method: 'PATCH', body: { type } }); setErr(''); onChanged(); } catch (e: any) { setErr(e.message || t('Could not save that.')); }
  };
  // A copy whose server has not sent bank states yet shows one plain group per bank.
  const combined = left.filter((n) => n.how === 'combined');
  const gone = left.filter((n) => n.how !== 'combined');
  const groups = (banks.length ? banks : [...new Set(accounts.map((a) => a.institution))].map((institution) => ({ institution, state: 'ok' as const, days: 0 })));
  return (
    <section className="card synced" data-go="synced">
      <p className="sub first">{t("How each bank's connection is doing, and each account's type. The type decides where an account appears and whether it counts as debt.")}</p>
      {err && <p className="error">{err}</p>}
      {combined.length > 0 && (
        <div className="sync-left" data-go="sync-combined">
          <b>{plural(combined.length, 'Combined {n} account that showed up twice', 'Combined {n} accounts that showed up twice')}</b>
          <span>{plural(combined.length, 'After your bank was reconnected, this appeared twice: {names}. Each kept its history, goals and notes.', 'After your bank was reconnected, these appeared twice: {names}. Each kept its history, goals and notes.', { names: namesList(combined.map((n) => n.name)) })}</span>
        </div>
      )}
      {gone.length > 0 && (
        <div className="sync-left" data-go="sync-left">
          <b>{t('No longer listed by your bank connection')}</b>
          <ul>
            {gone.map((n, i) => (
              <li key={i}>{n.name}{n.institution ? ` (${n.institution})` : ''}: {n.how === 'removed'
                ? t('removed, since it held nothing.')
                : t('still in Ledger with everything it held, now kept by hand at its last balance. Change its balance on the Accounts page; if you connect it again at SimpleFIN, it carries on by itself.')}
                {' '}<small>{new Date(n.at).toLocaleDateString(locale(), { month: 'short', day: 'numeric' })}</small></li>
            ))}
          </ul>
        </div>
      )}
      {groups.map((b) => {
        const mine = accounts.filter((a) => a.institution === b.institution);
        const off = b.state !== 'ok';
        return (
          <div key={b.institution} className={`sync-bank ${off ? 'off' : ''}`} data-go={off ? 'sync-bank-off' : undefined}>
            <div className="sync-head">
              <Logo name={b.institution} fallback={b.institution[0]} />
              <b className="grow">{b.institution}</b>
              <span className={`sync-state ${off ? 'off' : ''}`}><i className={`sync-light ${off ? 'off' : 'ok'}`} aria-hidden="true" />{says(b)}</span>
            </div>
            {off && (
              <div className="sync-fix">
                <span className="grow">{t('Figures for these accounts may be out of date.')}<span className="sync-narrow"> {t('Reconnect the bank at SimpleFIN.')}</span></span>
                <a className="sync-btn" href="https://bridge.simplefin.org/" target="_blank" rel="noreferrer">{t('Reconnect')}<span className="sync-wide">{'\u00a0'}{t('at SimpleFIN')}</span>{'\u00a0'}↗</a>
                {b.state !== 'again' && <button type="button" className="sync-btn" disabled={checking} onClick={again}>{checking ? t('Checking…') : t('Check again')}</button>}
              </div>
            )}
            {mine.map((a) => (
              <div key={a.id} className="row synced-row" data-sync-acct={a.id}>
                <span className="grow sync-name">
                  <i className={`sync-light ${off ? 'off' : a.alone ? 'still' : 'ok'}`} role="img" aria-label={off ? says(b) : a.alone ? t('No recent changes') : t('Up to date')} />
                  <span>{a.name}<small>{a.alone && !off ? t('No recent changes') : updatedAgo(a.balance_at)}</small></span>
                </span>
                <select value={a.type} aria-label={t('Type of {name}', { name: a.name })} onChange={(e) => setType(a, e.target.value)}>
                  {TYPES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </select>
                <span className="num acct-bal">{cents(a.balance)}</span>
              </div>
            ))}
          </div>
        );
      })}
    </section>
  );
}

/** Settings, "Alerts": short emails between summaries when checking runs low, a bill is due tomorrow, or a budget tips over. */
function Alerts() {
  const { data: a, reload } = useData('/api/alerts');
  const { data: stubs, reload: reloadStubs } = useData<{ remindOn?: boolean }>('/api/paystub');
  const [err, setErr] = useState('');
  if (!a) return null;
  const remind = async (on: boolean) => { try { await api('/api/paystub/remind', { method: 'PUT', body: { on } }); setErr(''); reloadStubs(); window.dispatchEvent(new Event('ledger-refresh')); } catch (e: any) { setErr(e.message); } };
  const put = async (body: object) => { try { await api('/api/alerts', { method: 'PUT', body }); setErr(''); reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <section className="card">
      <div className="card-head"><h2>{t('Email alerts')}</h2>{a.on && <span className="good">{t('On')}</span>}</div>
      <p className="sub first">{t('A short email when something needs you: checking running low, a bill due tomorrow, a category over budget, or a bank that needs signing in to again.')}</p>
      <Tuck q={t('When they are sent, and to whom')}>{t('Once each, between 7 in the morning and 9 at night, to the same addresses as the summary email. Several things found at the same check arrive as one email.')}</Tuck>
      {!a.canSend && <p className="sub">{t('Set up the summary email first: alerts are sent through it.')}</p>}
      <label className="row check"><span className="grow">{t('Send alerts')}</span><input type="checkbox" checked={a.on} disabled={!a.canSend} onChange={(e) => put({ on: e.target.checked })} /></label>
      <div className="add-grid"><NumField label={t('Tell me when checking will drop below')} value={a.low} step={50} hint={t('Dollars, before the next payday')} onSave={(v) => put({ low: Number(v) })} /></div>
      {stubs && <>
        <label className="row check"><span className="grow">{t('Remind us to add pay stubs')}</span><input type="checkbox" checked={stubs.remindOn !== false} onChange={(e) => remind(e.target.checked)} /></label>
        <Tuck q={t('When this reminds you')}>{t('A notice on the dashboard, and a line in the summary email about once a month, when someone with wages has no recent pay stub in for the tax estimate. Off here is off for everyone in the household, on every device.')}</Tuck>
      </>}
      {a.now.length > 0 && <><div className="group-head"><span>{t('True right now')}</span><span className="num">{a.now.length}</span></div>{a.now.map((t: string) => <p key={t} className="sub">{t}</p>)}</>}
      {(err || a.error) && <p className="error" role="alert">{err || a.error}</p>}
    </section>
  );
}

/** True when this browser, on this address, can use passkeys at all. */
export const passkeysPossible = () => typeof window !== 'undefined' && window.isSecureContext && typeof PublicKeyCredential !== 'undefined';

/** A name for this device's passkey when the person hasn't typed one. */
export const deviceName = () => { const u = navigator.userAgent; return /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android phone' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows computer' : 'This device'; };
/** Adds a passkey for this device to the signed-in household. Throws with a plain message if it can't. */
export async function addPasskey(name: string) {
  const { options, ticket } = await api('/api/passkeys/options', { method: 'POST', body: { origin: location.origin } });
  let response;
  try {
    response = await startRegistration({ optionsJSON: options });
  } catch (e: any) {
    if (e?.name === 'InvalidStateError') { try { localStorage.setItem('ledger-passkey-here', '1'); } catch { /* private window */ } }
    throw new Error(e?.name === 'InvalidStateError' ? t('This device already has a passkey for Ledger.') : e?.name === 'NotAllowedError' ? t('Adding the passkey was canceled.') : t("This device couldn't create a passkey."));
  }
  await api('/api/passkeys', { method: 'POST', body: { ticket, response, name } });
  try { localStorage.setItem('ledger-passkey-here', '1'); } catch { /* private window */ }
}

/** Signs in with a passkey: the device asks for your face, finger or PIN. */
export async function passkeySignIn() {
  const { options, ticket } = await api('/api/auth/passkey/options', { method: 'POST', body: { origin: location.origin } });
  let response;
  try {
    response = await startAuthentication({ optionsJSON: options });
  } catch (e: any) {
    throw new Error(e?.name === 'NotAllowedError' ? t('Sign-in was canceled.') : t("The passkey couldn't be used on this device."));
  }
  await api('/api/auth/passkey/verify', { method: 'POST', body: { ticket, response } });
  try { localStorage.setItem('ledger-passkey-here', '1'); } catch { /* private window */ }
}

function Passkeys() {
  const { data, reload } = useData<any>('/api/passkeys');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const possible = passkeysPossible();
  const add = async () => {
    setBusy(true); setErr(''); setMsg('');
    try {
      await addPasskey(name);
      setName('');
      setMsg(t('Passkey added. Next time, choose "Sign in with a passkey" on the sign-in screen.'));
      reload();
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };
  const remove = async (k: any) => {
    if (!(await sure(t('Remove the passkey "{name}"? That device will need the password to sign in.', { name: k.name })))) return;
    await api(`/api/passkeys/${encodeURIComponent(k.id)}`, { method: 'DELETE' });
    reload();
  };
  const day = (ms: number) => new Date(ms).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' });
  return (
    <section className="card">
      <div className="card-head"><h2>{t('Passkeys')}</h2>{data?.passkeys.length > 0 && <span className="good">{t('{n} added', { n: data.passkeys.length })}</span>}</div>
      <p className="sub first">{t("Sign in with Face ID, Touch ID or your device's PIN instead of typing the password. Your password keeps working as a backup.")}</p>
      {/* Passkeys added before each person's were kept apart were removed where other people can sign in (server/migrations.js, change 7). */}
      {data?.reset && data.passkeys.length === 0 && <p className="sub">{t("Your passkeys were removed when Ledger began keeping each person's separate. Add yours again below.")}</p>}
      {data?.passkeys.map((k: any) => (
        <div key={k.id} className="row">
          <span className="grow">{k.name}<small>{k.mine ? '' : t("{name}'s · ", { name: k.owner || data.firstName || t('The first sign-in') })}{t('Added {day}', { day: day(k.created_at) })}{k.last_used ? ` · ${t('last used {day}', { day: day(k.last_used) })}` : ` · ${t('not used yet')}`}</small></span>
          <button onClick={() => remove(k)}>{t('Remove')}</button>
        </div>
      ))}
      {possible ? (
        <div className="pw-form">
          <label className="field"><span>{t('Name for this passkey')}</span>
            <input type="text" value={name} maxLength={60} placeholder={t("Sam's iPhone")} onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="primary" disabled={busy} onClick={add}>{busy ? t('Waiting for your device…') : t('Add a passkey')}</button>
          {err && <p className="error" role="alert">{err}</p>}
        </div>
      ) : (
        <p className="sub">
          {t("Passkeys can't be added from this address. Browsers only allow them on a secure address that starts with https and uses a name, and this one is {origin}.", { origin: location.origin })}
          {data?.origins.length > 0 && <> {sides(t('Open Ledger at {address} instead.'))[0]}<a href={data.origins[0]}>{data.origins[0]}</a>{sides(t('Open Ledger at {address} instead.'))[1]}</>}
        </p>
      )}
      {msg && <p className="good">{msg}</p>}
      <small>{t('If you use iCloud Keychain, a passkey added on your iPhone also works with Touch ID on your Mac, so you only need to add one.')}</small>
    </section>
  );
}

function ImportFile({ sampleData, onDone }: { sampleData: boolean; onDone: () => void }) {
  const [reading, setReading] = useState(false);
  const { data: accounts, reload } = useData<any[]>('/api/import/accounts');
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [pv, setPv] = useState<any>(null);
  const [flip, setFlip] = useState(false);
  const [target, setTarget] = useState('new');
  const [name, setName] = useState('Apple Card');
  const [type, setType] = useState('credit');
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');

  const loadPreview = async (text: string, flipValue?: boolean) => {
    setErr('');
    try {
      const p = await api('/api/import/preview', { method: 'POST', body: { csv: text, flip: flipValue } });
      setPv(p);
      setFlip(p.flipped);
    } catch (e: any) {
      setPv(null);
      setErr(e.message);
    }
  };
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setDone('');
    if (!file) return;
    const text = await file.text();
    setCsv(text);
    setFileName(file.name);
    loadPreview(text);
  };
  const run = async () => {
    if (target === 'new' && !name.trim()) return setErr(t('Enter a name for the new account.'));
    try {
      const body = target === 'new' ? { csv, flip, new_account: { name, type } } : { csv, flip, account_id: Number(target) };
      const r = await api('/api/import', { method: 'POST', body });
      const pend = (r.pendingAdded || 0) + (r.pendingKnown || 0);
      setDone((r.skipped
        ? plural(r.added, '{n} transaction imported, {skipped} already there and skipped.', '{n} transactions imported, {skipped} already there and skipped.', { skipped: r.skipped })
        : plural(r.added, '{n} transaction imported.', '{n} transactions imported.'))
        + (pend ? ' ' + plural(pend, '{n} pending charge in the file: {added} added as waiting for the bank, {known} you had already entered.', '{n} pending charges in the file: {added} added as waiting for the bank, {known} you had already entered.', { added: r.pendingAdded, known: r.pendingKnown }) : ''));
      setCsv('');
      setPv(null);
      setFileName('');
      reload();
      onDone();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <section className="card">
      <div className="card-head"><h2>{t('Import a file')}</h2><GuideLink id="head-start" /></div>
      <p className="sub first">{t("Bring in transactions from a file your bank lets you download (a CSV). The same file twice won't create duplicates.")}{sampleData ? ' ' + t('Your first import replaces the sample data.') : ''}</p>
      <Tuck q={t('When to use this')}>{t("For accounts the bank connection can't reach, such as Apple Card; for your checking account's pending charges, which the connection doesn't list; and for bringing in past years so the bill forecast has more to go on.")}</Tuck>
      <label className="field file"><span>{t('CSV file')}</span><input type="file" accept=".csv,text/csv" onChange={pick} /></label>
      <p className="sub">{sides(t('No CSV to be had? {link} and Ledger lists its transactions for you to check.'))[0]}<button type="button" className="link" onClick={() => setReading(true)}>{t('Read a PDF or photo of a statement')}</button>{sides(t('No CSV to be had? {link} and Ledger lists its transactions for you to check.'))[1]}</p>
      {reading && <StatementReader forImport onClose={() => setReading(false)} onSaved={() => { reload(); onDone(); }} />}
      {pv && (
        <>
          <p className="sub"><b>{fileName}</b>: {t('{n} transactions from {from} to {to}, {amount} of spending.', { n: pv.count, from: pv.from, to: pv.to, amount: cents(pv.spending) })}{pv.pending ? ' ' + plural(pv.pending, 'Plus {n} pending charge, which will be kept as waiting for the bank.', 'Plus {n} pending charges, which will be kept as waiting for the bank.') : ''}</p>
          <table className="table">
            <thead><tr><th>{t('Date')}</th><th>{t('Description')}</th><th className="r">{t('Amount')}</th></tr></thead>
            <tbody>
              {pv.sample.map((t: any, i: number) => (
                <tr key={i}><td>{t.date}</td><td>{t.merchant}</td><td className={`r num ${t.amount > 0 ? 'good' : ''}`}>{t.amount > 0 ? '+' : ''}{cents(Math.abs(t.amount))}</td></tr>
              ))}
            </tbody>
          </table>
          <label className="check">
            <input type="checkbox" checked={flip} onChange={(e) => loadPreview(csv, e.target.checked)} />
            {t('Purchases are positive numbers in this file (green amounts above should be payments and refunds, not purchases)')}
          </label>
          <div className="add-grid" style={{ marginTop: 12 }}>
            <label>{t('Import into')}
              <select value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="new">{t('A new account')}</option>
                {accounts?.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.institution})</option>)}
              </select>
            </label>
            {target === 'new' && (
              <>
                <label>{t('Account name')}<input type="text" value={name} onChange={(e) => { setName(e.target.value); setErr(''); }} /></label>
                <label>{t('Type')}
                  <select value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select>
                </label>
              </>
            )}
          </div>
          <div className="add-actions"><button className="primary" onClick={run}>{t('Import {n} transactions', { n: pv.count })}</button></div>
        </>
      )}
      {done && <p className="good" role="status">{done}</p>}
      {err && <p className="error" role="alert">{err}</p>}
    </section>
  );
}

/**
 * Ledger's own small marks for the two sections about Apple devices. They are drawn here, never Apple's
 * logo or the Apple Pay mark: Apple allows only its own artwork for those, and the Apple Pay mark only
 * where Apple Pay is taken as payment.
 */
const mark = (children: React.ReactNode) => (
  <svg className="own-mark" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
/** A phone held to a reader: purchases reported as you pay. */
function TapMark() {
  return mark(<><rect x="4" y="3" width="9" height="18" rx="2.2" /><path d="M7.5 17.5h2" /><path d="M16 9.5a4 4 0 0 1 0 5" /><path d="M18.6 7.3a7.4 7.4 0 0 1 0 9.4" /></>);
}
/** A phone beside a laptop: the apps' own preferences. */
function DevicesMark() {
  return mark(<><rect x="8.5" y="5" width="12" height="9" rx="1.4" /><path d="M6.5 17.5h16" /><rect x="2" y="9" width="6" height="11" rx="1.4" fill="var(--panel)" /></>);
}

// GitHub's mark, drawn in the page's own ink so it reads in the light and dark looks alike (the shape is
// GitHub's own "mark-github" icon from its open-source Octicons set).
function GitHubMark() {
  return (
    <svg className="gh-mark" viewBox="0 0 16 16" width="24" height="24" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

// The public demo on Fly.io: how much it is used and roughly what the month will cost. Shown only on a copy
// that names a demo app (the publisher's). The cost is worked out from list prices, not read from a bill.
function DemoStats() {
  const { data: d, reload } = useData<any>('/api/fly');
  // Which count the bars show.
  const [show, setShow] = useState<'visits' | 'requests'>('visits');
  const [tok, setTok] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!d?.offered) return null;
  const send = async (path: string, method: string, body?: object) => {
    setBusy(true); setErr('');
    try { await api(path, { method, body }); setTok(''); forgetLoaded(); reload(); } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };
  const usd = (n: number) => `$${n.toFixed(2)}`;
  const m = d.month;
  const peak = Math.max(1, ...d.days.map((x: any) => x[show] || 0));
  const share = Math.min(100, Math.round((m.projected / d.allowance) * 100));
  return (
    <div className="demo-stats" data-go="demo-stats">
      <p className="sub first">{sides(t('The demo anyone can open, with made-up figures: {address}. It sleeps when nobody is visiting and you pay only for the time it is awake.'))[0]}<a href={d.address} target="_blank" rel="noreferrer">{d.address.replace('https://', '')}</a>{sides(t('The demo anyone can open, with made-up figures: {address}. It sleeps when nobody is visiting and you pay only for the time it is awake.'))[1]}</p>
      {!d.connected ? (
        <>
          <p className="sub">{t('To see its traffic and likely cost here, paste a read-only Fly.io token. It can read figures and change nothing. It is kept on this copy, never shown again, and used only to ask Fly about this one app.')}</p>
          <div className="token-form">
            <label className="field"><span>{t('Read-only Fly.io token')}</span><input type="password" autoComplete="off" value={tok} onChange={(e) => setTok(e.target.value)} placeholder="FlyV1 …" /></label>
            <button className="primary" disabled={busy || tok.trim().length < 40} onClick={() => send('/api/fly/token', 'PUT', { token: tok })}><Swap widest={[t('Checking…'), t('Save')]}>{busy ? t('Checking…') : t('Save')}</Swap></button>
          </div>
        </>
      ) : (
        <>
          <div className="row"><span className="grow wrap">{t('Likely cost this month')}<small>{m.daysKnown < m.dayOfMonth
            ? plural(m.daysKnown, 'From {hours} hours awake and {mb} MB sent so far, over the {n} day Ledger has figures for.', 'From {hours} hours awake and {mb} MB sent so far, over the {n} days Ledger has figures for.', { hours: m.awakeHours, mb: m.mbOut })
            : t('From {hours} hours awake and {mb} MB sent so far.', { hours: m.awakeHours, mb: m.mbOut })} {t("Worked out from Fly's list prices, not read from your bill.")}</small></span><b>{usd(m.projected)}</b></div>
          <div className="demo-meter"><i style={{ width: `${share}%` }} /></div>
          <p className="sub">{m.projected < d.allowance ? t('That is {pct}% of the {amount} a month the Free plan covers once a card is on the account, so nothing would be charged.', { pct: share, amount: usd(d.allowance) }) : t('That is over the {amount} a month the Free plan covers. Going over moves the account to pay-as-you-go, which bills the whole month.', { amount: usd(d.allowance) })} {t('Even awake every minute of the month, one machine this size comes to about {amount}.', { amount: usd(d.alwaysOn) })}</p>
          <div className="row"><span className="grow">{t('So far this month')}</span><b>{usd(m.soFar)}</b></div>
          <div className="row"><span className="grow wrap">{t('Requests this month')}<small>{t("Every page, picture and figure a visitor's browser asks for counts as one, so one visit is a few dozen.")}</small></span><b>{m.requests.toLocaleString(deviceLocale())}</b></div>
          <h3 className="setup-sub">{t('The last 14 days')}</h3>
          <div className="repo-tiles">
            <div><b>{d.fortnight.visits.toLocaleString(deviceLocale())}</b><small>{t('visits')}</small></div>
            <div><b>{d.fortnight.requests.toLocaleString(deviceLocale())}</b><small>{t('requests')}</small></div>
            <div><b>{d.fortnight.awakeHours}</b><small>{t('hours awake')}</small></div>
            <div><b>{usd(m.projected)}</b><small>{t('likely this month')}</small></div>
          </div>
          <div className="seg demo-pick" role="group" aria-label={t('What the bars show')}>
            <button type="button" className={show === 'visits' ? 'on' : ''} onClick={() => setShow('visits')}>{t('Visits')}</button>
            <button type="button" className={show === 'requests' ? 'on' : ''} onClick={() => setShow('requests')}>{t('Requests')}</button>
          </div>
          <div className="repo-bars" role="img" aria-label={show === 'visits' ? t('Visits by day') : t('Requests by day')}>
            {d.days.map((x: any) => <span key={x.date} title={t('{date}: {visits} visits, {requests} requests, {minutes} minutes awake', { date: x.date, visits: x.visits, requests: x.requests, minutes: Math.round(x.awakeMin) })}><em>{x[show] ? x[show].toLocaleString(deviceLocale()) : ''}</em><i style={{ height: `${Math.round((x[show] / peak) * 100)}%`, opacity: x[show] ? 1 : 0.25 }} /><small>{Number(x.date.slice(8))}</small></span>)}
          </div>
          <p className="sub">{show === 'visits'
            ? t('A visit is the demo being opened from an address that has not opened it in the last half hour. The demo keeps the count itself, as a bare number with nothing about who. Counting began on November 27, 2026.')
            : t("A request is every page, picture and figure a visitor's browser asks for, so one visit is a few dozen. Fly counts these, and the figure runs a little low.")} {t('Each bar is that day against the busiest of the fourteen.')}</p>
          {d.since?.first ? <p className="sub">{t('Since Ledger began keeping count on {day}: {visits} visits and {requests} requests.', { day: d.since.first, visits: (d.since.visits || 0).toLocaleString(deviceLocale()), requests: (d.since.requests || 0).toLocaleString(deviceLocale()) })}</p> : null}
          <p className="sub">{t("Fly's own Billing page is the real figure:")} <a href="https://fly.io/dashboard/personal/billing" target="_blank" rel="noreferrer">{t('open it')}</a>. {d.checkedAt ? t('Last looked {when}.', { when: new Date(d.checkedAt).toLocaleString(deviceLocale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) }) : ''}</p>
          {d.error && <p className="error">{d.error}</p>}
          <div className="add-actions"><button disabled={busy} onClick={() => send('/api/fly/refresh', 'POST')}>{busy ? t('Looking…') : t('Look now')}</button><button className="link" disabled={busy} onClick={() => send('/api/fly/token', 'DELETE')}>{t('Remove the token')}</button></div>
        </>
      )}
      {err && <p className="error">{err}</p>}
    </div>
  );
}

// How the published project is doing on GitHub. Shown only on a copy that names a repository (the publisher's).
function RepoStats() {
  const { data: r, reload } = useData<any>('/api/repo');
  const [tok, setTok] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // When this device last looked, read once; the newest activity is then written down for next time.
  const [seenAt] = useState(() => { try { return localStorage.getItem('ledger-repo-seen') || ''; } catch { return ''; } });
  const newest = (r?.issues || []).reduce((a: string, i: any) => (i.updated > a ? i.updated : a), '');
  useEffect(() => { if (newest) { try { localStorage.setItem('ledger-repo-seen', newest); } catch { /* private window */ } } }, [newest]);
  if (!r?.offered) return null;
  const send = async (path: string, method: string, body?: object) => {
    setBusy(true); setErr('');
    try { await api(path, { method, body }); setTok(''); forgetLoaded(); reload(); } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };
  const days: any[] = (r.days || []).slice(-14);
  const top = Math.max(1, ...days.map((d) => d.clones));
  const issues: any[] = r.issues || [];
  // "New" is anything that has moved since this device last had the section open.
  const fresh = (i: any) => !!seenAt && i.updated > seenAt;
  const when = r.at ? new Date(r.at).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  return (
    <section className="card repo-stats">
      <div className="card-head"><h2>{t('On GitHub')}</h2><span className="sub">{r.repo}</span></div>
      {r.error ? <p className="error" role="alert">{r.error}</p> : null}
      {r.facts ? (
        <div className="repo-tiles">
          <div><b>{r.facts.stars}</b><small>{t('stars')}</small></div>
          <div><b>{r.facts.forks}</b><small>{t('forks')}</small></div>
          <div><b>{r.facts.watchers}</b><small>{t('watching')}</small></div>
          <div><b>{r.facts.issues}</b><small>{t('open issues')}</small></div>
        </div>
      ) : null}
      <h3 className="setup-sub">{t('What people have written')}</h3>
      {issues.length === 0 ? <p className="sub">{t('Nothing yet. Bug reports, questions and suggestions that people post on GitHub will show here, newest first.')}</p> : (
        <div className="repo-issues">
          {issues.map((i) => (
            <a key={i.number} className="row" href={i.url || undefined} target="_blank" rel="noreferrer">
              <span className="grow wrap">{fresh(i) ? <em className="tag">{t('new')}</em> : null}{i.title}
                <small>{i.pull ? t('Offered change') : t('Report or question')} #{i.number} · {i.open ? t('open') : t('closed')} · {t('from {name} on {day}', { name: i.by || t('someone'), day: i.opened })}{i.comments ? ` · ${plural(i.comments, '{n} reply', '{n} replies')}` : ''}{i.labels.length ? ` · ${i.labels.join(', ')}` : ''}</small></span>
              {i.url ? <span className="sub">{t('Open')} ›</span> : null}
            </a>
          ))}
          <p className="sub">{t('Tapping one opens it on GitHub, where you reply. GitHub also emails you about these at your GitHub address.')}</p>
        </div>
      )}
      {r.traffic ? (
        <>
          <h3 className="setup-sub">{t('The last 14 days')}</h3>
          <div className="repo-tiles">
            <div><b>{r.traffic.clones}</b><small>{t('downloads of the code')}</small></div>
            <div><b>{r.traffic.cloners}</b><small>{t('different sources')}</small></div>
            <div><b>{r.traffic.views}</b><small>{t('page views')}</small></div>
            <div><b>{r.traffic.viewers}</b><small>{t('visitors')}</small></div>
          </div>
          {days.length > 0 && (
            <div className="repo-bars" role="img" aria-label={t('Downloads of the code by day')}>
              {days.map((d) => <span key={d.day} title={t('{day}: {clones} downloads from {cloners}, {views} views', { day: d.day, clones: d.clones, cloners: d.cloners, views: d.views })}><i style={{ height: `${Math.round((d.clones / top) * 100)}%` }} /><small>{Number(d.day.slice(8))}</small></span>)}
            </div>
          )}
          {r.since?.first ? <p className="sub">{t('Since Ledger began keeping count on {day}: {clones} downloads and {views} page views.', { day: r.since.first, clones: r.since.clones, views: r.since.views })}</p> : null}
        </>
      ) : null}
      {r.trafficError ? <p className="error" role="alert">{r.trafficError}</p> : null}
      <Tuck q={t('How to read these figures')}>{t('Stars, forks and issues are public. A download is counted each time a machine fetches the code, which installing or updating the Home Assistant app does, so your own installs are in the count. "Different sources" is the nearer guess at how many people. GitHub runs about a day behind and never says who.')}</Tuck>
      {!r.hasToken ? (
        <div className="key-guide">
          <small>{t("Downloads and page views are only shown to the repository's owner, so GitHub wants a token for them. One that can only read is enough:")}</small>
          <ol>
            <li><b>{t("Open GitHub's token page.")}</b> <a className="button" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">{t('Make a fine-grained token')}</a></li>
            <li><b>{t('Repository access:')}</b> {t('"Only select repositories", and choose this one.')}</li>
            <li><b>{t('Repository permissions:')}</b> {t('set "Administration" to "Read-only". Leave everything else alone.')}</li>
            <li><b>{t('Generate it, copy it, and paste it below.')}</b> {t('It is kept on this copy and never shown again.')}</li>
          </ol>
          <form className="token-form" noValidate onSubmit={(e) => { e.preventDefault(); if (tok.trim()) send('/api/repo', 'PUT', { token: tok.trim() }); }}>
            <label className="field"><span>{t('GitHub token')}</span><input type="password" value={tok} autoComplete="off" spellCheck={false} placeholder={t('Paste the token here')} disabled={busy} onChange={(e) => { setTok(e.target.value); setErr(''); }} /></label>
            <button type="submit" className="primary" disabled={busy || !tok.trim()}><Swap widest={[t('Checking…'), t('Save')]}>{busy ? t('Checking…') : t('Save')}</Swap></button>
          </form>
        </div>
      ) : null}
      {err && <p className="error" role="alert">{err}</p>}
      <div className="add-actions">
        <button disabled={busy} onClick={() => send('/api/repo/refresh', 'POST')}>{busy ? t('Checking…') : t('Check now')}</button>
        {r.hasToken ? <button className="link" disabled={busy} onClick={() => send('/api/repo', 'PUT', { token: '' })}>{t('Forget the token')}</button> : null}
        {when ? <span className="sub">{t('Last checked {when}', { when })}</span> : null}
      </div>
    </section>
  );
}

// ---- Family requests (the host's copy only) ---------------------------------------------------
const when = (ms: number) => new Date(ms).toLocaleDateString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** After approving someone: what was done for them, and what to pass on if anything couldn't be sent. */
function HandOver({ h, onClose }: { h: any; onClose?: () => void }) {
  const sent = h.emailed;
  return (
    <div className="hand-over" role="status">
      <b>{t("{name}'s copy is ready.", { name: h.name })}</b>
      {sent
        ? <span>{t("They've been emailed their link and setup code at {email}, and that address can now pass the email check. Nothing more to do. For your reference:", { email: h.email })}</span>
        : h.allowed
          ? <span>{h.problem ? t("{email} can now pass the email check, but the email to them couldn't be sent ({problem}). Send them these yourself, the address and the code separately if you can:", { email: h.email, problem: h.problem }) : t("{email} can now pass the email check, but the email to them couldn't be sent. Send them these yourself, the address and the code separately if you can:", { email: h.email })}</span>
          : h.allowed === false && h.problem
            ? <span>{t("Their copy is set aside, but Cloudflare couldn't be updated ({problem}), so they can't get in yet. Try \"Add an email\" on their copy below.", { problem: h.problem })}</span>
            : <span>{t('Send them these yourself, the address and the code separately if you can:')}</span>}
      {h.ownAi && <span>{t('Your AI is off for their copy. The email explains how to add their own Anthropic key.')}</span>}
      {h.addresses.map((a: string) => <code key={a}>{a}</code>)}
      <span>{t('Setup code:')} <code>{h.code}</code></span>
      {onClose && <div><button onClick={onClose}>{t('Done')}</button></div>}
    </div>
  );
}

/** One copy that has been given out: whose it is, its address, and the emails allowed to reach it. */
function FamilyCopy({ c, web, busy, act }: { c: any; web: boolean; busy: boolean; act: (fn: () => Promise<any>) => void }) {
  const [adding, setAdding] = useState(false);
  const [showing, setShowing] = useState(false);
  const [email, setEmail] = useState('');
  const change = (body: object) => act(() => api(`/api/family/copies/${c.name}/emails`, { method: 'POST', body }));
  const usd = (n: number) => '$' + Number(n || 0).toFixed(2);
  return (
    <div className="payday">
      <div className="row copy-row">
        <span className="grow wrap"><button className="link copy-name" title={t('How much this copy is used')} onClick={() => setShowing(true)}>{c.to.name} <span aria-hidden="true">📈</span></button><small>{c.address} · {t('approved {day}', { day: when(c.to.at) })}</small></span>
        {showing && <CopyActivity name={c.name} label={c.to.name} onClose={() => setShowing(false)} />}
        <button className="link" onClick={() => act(async () => ({ handOver: await api(`/api/family/copies/${c.name}`) }))}>{t('Show the setup code')}</button>
        <button className="link" disabled={busy} onClick={async () => { if ((await sure(t('Send {name} a code to set a new password? Only do this if they asked you themselves.', { name: c.to.name })))) act(async () => { const r = await api(`/api/family/copies/${c.name}/reset`, { method: 'POST' }); alert(r.reset.emailed ? t('A reset code was emailed to {email}. It works once, for {hours} hours.', { email: r.reset.email, hours: r.reset.hours }) : t("The email couldn't be sent ({problem}). Give {name} this reset code yourself: {code}", { problem: r.reset.problem, name: r.reset.name, code: r.reset.code })); return r; }); }}>{t('Reset their password')}</button>
      </div>
      <div className="pay-calendar">
        {!c.ai ? <small>{t("AI: couldn't reach this copy to check.")}</small> : (
          <small>
            {c.ai.ownKey ? t('AI: on their own Anthropic key, billed to them.') : c.ai.included ? t('AI: on your account. {used} of {limit} used this month.', { used: usd(c.ai.used), limit: usd(c.ai.limit) }) : t('AI: off. They can add their own key in their Settings.')}{' '}
            {c.ai.included
              ? <button className="link" disabled={busy} onClick={async () => { if ((await sure(t("Switch your AI off for {name}'s copy? Their AI features stop until they add an Anthropic key of their own. Tell them first.", { name: c.to.name })))) act(() => api(`/api/family/copies/${c.name}/ai`, { method: 'POST', body: { included: false } })); }}>{t('Switch my AI off for them')}</button>
              : <button className="link" disabled={busy} onClick={() => act(() => api(`/api/family/copies/${c.name}/ai`, { method: 'POST', body: { included: true } }))}>{c.ai.ownKey ? t('Offer my AI as a fallback') : t('Switch my AI on for them')}</button>}
          </small>
        )}
      </div>
      {web && (
        <div className="pay-calendar">
          <small>{t('Emails that can reach it:')} {c.emails.length === 0 ? t('none yet') : c.emails.map((e: string) => (
            <span key={e}>{e} <button className="link" disabled={busy} onClick={async () => { if ((await sure(t("Stop {email} reaching {name}'s copy? They should also change its password.", { email: e, name: c.to.name })))) change({ email: e, remove: true }); }}>{t('Remove')}</button> </span>
          ))}</small>
          {!adding ? <button className="link" onClick={() => setAdding(true)}>{t('Add an email (a spouse, say)')}</button> : (
            <form className="token-form" onSubmit={(e) => { e.preventDefault(); change({ email }); setEmail(''); setAdding(false); }}>
              <label className="field grow"><span>{t('Email to allow')}</span><input type="email" value={email} autoFocus onChange={(e) => setEmail(e.target.value)} /></label>
              <button type="submit" className="primary" disabled={busy || !email.includes('@')}>{t('Allow')}</button>
              <button type="button" onClick={() => setAdding(false)}>{t('Cancel')}</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * How much a family copy is used, in a small window opened from the household's name. It shows when
 * the copy is used and what it costs, never what is in it (see server/activity.js for the line).
 */
function CopyActivity({ name, label, onClose }: { name: string; label: string; onClose: () => void }) {
  const [a, setA] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    api(`/api/family/copies/${name}/activity`).then((d) => live && setA(d)).catch((e) => live && setErr(e.message));
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', key);
    return () => { live = false; removeEventListener('keydown', key); };
  }, [name]);
  const usd = (n: number) => '$' + Number(n || 0).toFixed(2);
  const date = (ms: number) => new Date(ms).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' });
  const ago = (ms: number) => {
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86400000);
    const at = new Date(ms).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
    return days <= 0 ? t('today at {time}', { time: at }) : days === 1 ? t('yesterday at {time}', { time: at }) : days < 14 ? t('{n} days ago', { n: days }) : date(ms);
  };
  const size = (b: number) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
  // The last thirty days, oldest first, each marked used or not.
  const strip = a ? Array.from({ length: 30 }, (_, i) => {
    const d = new Date(a.today + 'T12:00:00'); d.setDate(d.getDate() - (29 - i));
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { day, on: a.days.includes(day), label: d.toLocaleDateString(locale(), { month: 'short', day: 'numeric' }) };
  }) : [];
  const state = !a ? '' : !a.passwordSet ? t('Not opened yet') : !a.lastUsed ? t('Set up, not used since') : a.days.length >= 12 ? t('Used most days') : a.days.length >= 4 ? t('Used now and then') : a.days.length >= 1 ? t('Used a little') : t('Not used in the last 30 days');
  return createPortal(
    <div className="logo-dialog-overlay" onClick={onClose}>
      <div className="logo-dialog card zoomed copy-activity" role="dialog" aria-modal="true" aria-label={t("How much {name}'s copy is used", { name: label })} onClick={(e) => e.stopPropagation()}>
        <h2>{label}</h2>
        {err && <p className="error">{err}</p>}
        {!a && !err && <p className="sub">{t('Asking their copy…')}</p>}
        {a && <>
          <p className="sub">{a.address} · {t('approved {day}', { day: date(a.approvedAt) })}</p>
          <div className="activity-lead"><b>{state}</b><span>{a.lastUsed ? t('Last opened {when}', { when: ago(a.lastUsed) }) : a.passwordSet ? t('No use recorded yet') : t("They haven't used their setup code")}</span></div>
          <div className="activity-strip" role="img" aria-label={t('Opened on {n} of the last 30 days', { n: a.days.length })}>
            {strip.map((d) => <i key={d.day} className={d.on ? 'on' : ''} title={`${d.label}: ${d.on ? t('opened') : t('not opened')}`} />)}
          </div>
          <small className="activity-caption">{sides(t('Opened on {n} of the last 30 days'))[0]}<b>{a.days.length}</b>{sides(t('Opened on {n} of the last 30 days'))[1]}{a.daysEver > a.days.length ? `, ${t('{n} days in all', { n: a.daysEver })}` : ''}{a.firstUsed ? ` · ${t('first used {day}', { day: date(a.firstUsed) })}` : ''}</small>
          <dl className="activity-list">
            <div><dt>{t('Setup guide')}</dt><dd>{!a.passwordSet ? t('Not started') : a.setupDone ? t('Finished') : t('Not finished')}</dd></div>
            <div><dt>{t('Bank connection')}</dt><dd>{a.bank ? t('Connected') : t('None (figures entered by hand)')}</dd></div>
            <div><dt>{t('Devices signed in')}</dt><dd>{a.devices}</dd></div>
            <div><dt>{t('People who can reach it')}</dt><dd>{a.emails.length || t('none')}</dd></div>
            <div><dt>{t('AI')}</dt><dd>{a.ai.ownKey ? t('Their own key, billed to them') : a.ai.included ? t('Your account: {used} of {limit} this month', { used: usd(a.ai.used), limit: usd(a.ai.limit) }) : t('Off')}</dd></div>
            <div><dt>{t('Tax rules looked up')}</dt><dd>{a.ai.lookups ? t('{n} this month, about {amount}', { n: a.ai.lookups, amount: usd(a.ai.lookupCost) }) : t('none this month')}</dd></div>
            <div><dt>{t('Space used')}</dt><dd>{size(a.bytes)}</dd></div>
            <div><dt>{t('Version')}</dt><dd>{a.current ? t('Up to date') : t('Restarting on the newest')}</dd></div>
          </dl>
          {a.ai.included && !a.ai.ownKey && <div className="ai-meter" role="img" aria-label={t('{used} of {limit} used', { used: usd(a.ai.used), limit: usd(a.ai.limit) })}><i style={{ width: Math.min(100, (a.ai.used / a.ai.limit) * 100) + '%' }} /></div>}
          <p className="sub">{t("This is when their copy is used and what it costs you. What's in it (balances, purchases, questions to the CFO) is never shown to you; About tells them so.")}</p>
        </>}
        <div className="dialog-actions"><button className="primary" onClick={onClose}>{t('Done')}</button></div>
      </div>
    </div>,
    document.body,
  );
}

/** On a family copy with a password: whether the sign-in at the web address is enough by itself. */
function AccessChoice({ auth, onChanged }: { auth: any; onChanged: () => void }) {
  const [err, setErr] = useState('');
  const set = async (on: boolean) => {
    setErr('');
    try { await api('/api/auth/access', { method: 'PUT', body: { on } }); forgetLoaded(); onChanged(); } catch (e: any) { setErr(e.message); }
  };
  return (
    <label className="row check" style={{ marginTop: 12 }}>
      <span className="grow">{t('Skip the password after signing in at the web address')}
        <small>{auth.access.login ? t('On: signing in with Google or the emailed code opens Ledger straight away.') : t('Off: after that sign-in, Ledger also asks for your password.')}{err ? ` ${err}` : ''}</small></span>
      <input type="checkbox" checked={!!auth.access.login} onChange={(e) => set(e.target.checked)} />
    </label>
  );
}

// One request waiting for an answer. Before approving, the host chooses whose AI the new copy runs on.
function WaitingRequest({ r, busy, none, act }: { r: any; busy: boolean; none: boolean; act: (fn: () => Promise<any>) => void }) {
  const [ai, setAi] = useState('mine');
  const approve = async () => {
    const about = ai === 'own' ? t('Your AI will be off for their copy; the email tells them how to add their own.') : t('Their AI features will run on your account, up to the monthly limit.');
    if ((await sure(`${t('Approve {name}? Their link and sign-in codes will go to {email}, so only approve an address you recognize.', { name: r.name, email: r.email })} ${about}`))) act(() => api(`/api/family/requests/${r.id}/approve`, { method: 'POST', body: { ai } }));
  };
  return (
    <div className="row copy-row">
      <span className="grow wrap">{r.name}<small>{r.email}{r.relation ? ` · ${r.relation}` : ''}{r.note ? ` · "${r.note}"` : ''} · {t('asked {day}', { day: when(r.at) })}</small></span>
      <select value={ai} disabled={busy} aria-label={t('AI for {name}', { name: r.name })} onChange={(e) => setAi(e.target.value)}>
        <option value="mine">{t('AI on my account')}</option>
        <option value="own">{t('They bring their own AI')}</option>
      </select>
      <button className="primary" disabled={busy || none} onClick={approve}>{t('Approve')}</button>
      <button disabled={busy} onClick={() => act(() => api(`/api/family/requests/${r.id}/decline`, { method: 'POST' }))}>{t('Decline')}</button>
    </div>
  );
}

// Requests from family for their own copy, the switch that opens the request page, and the copies kept waiting.
function FamilyRequests() {
  const { data: f, reload } = useData('/api/family');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [hand, setHand] = useState<any>(null);
  const [said, setSaid] = useState('');
  if (!f || !f.configured) return null;
  // The app is usually opened on a plain http address, where the browser's own clipboard isn't offered, so there is an older way too.
  const copy = async (text: string) => {
    try { if (navigator.clipboard && isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch { /* fall through */ }
    const t = document.createElement('textarea');
    t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.append(t); t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    t.remove();
    return ok;
  };
  // One press to invite: open the request page if it's closed, and put its link on the clipboard.
  // The copy comes first, while the browser still counts it as part of the click.
  const invite = async () => {
    const copied = await copy(f.requestPage);
    if (!f.open) await act(() => api('/api/family/open', { method: 'PUT', body: { open: true } }));
    setSaid(copied ? t('The request page is open and its link is copied. Paste it into a text or email to the person.') : t('The request page is open. Copy the link below and send it to the person.'));
  };
  const act = async (fn: () => Promise<any>) => {
    setBusy(true); setErr('');
    try { const r = await fn(); if (r?.handOver) setHand(r.handOver); forgetLoaded(); reload(); } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };
  const waiting = f.requests.filter((r: any) => r.status === 'pending');
  const answered = f.requests.filter((r: any) => r.status !== 'pending').slice(0, 8);
  return (
    <section className="card">
      <div className="card-head"><h2>{t('Family requests')}</h2>{f.open ? <span className="good">{t('Open')}</span> : <span className="sub">{t('Closed')}</span>}</div>
      <p className="sub first">{t('Family ask for their own copy of Ledger on the request page. You approve or decline here.')} {f.web ? t('Approving gives the person one of the copies kept waiting, lets their email through the check on its web address, and emails them their link and setup code.') : t('An approved person is given one of the copies kept waiting.')} {t("Their copy is theirs alone: you can't see into it from here.")}</p>
      {f.error && <p className="error" role="alert">{f.error}</p>}
      <div className="invite">
        <div className="invite-buttons">
          <button className="primary" disabled={busy} onClick={invite}>{f.open ? t('Copy the invite link') : t('Invite someone')}</button>
          {f.open && <button disabled={busy} onClick={async () => { await act(() => api('/api/family/open', { method: 'PUT', body: { open: false } })); setSaid(t('The request page is closed.')); }}>{t('Close the request page')}</button>}
        </div>
        <input type="text" readOnly value={f.requestPage} aria-label={t("The request page's link")} onFocus={(e) => e.target.select()} />
        <small>{said || (f.open ? t('The page is open: anyone with the link can send a request. Close it once the people you invited have asked.') : t('"Invite someone" opens the request page and copies its link for you to send. The page is closed now and accepts nothing.'))}</small>
      </div>
      <label className="row check">
        <span className="grow wrap">{t('Request page open')}<small>{f.open ? t('People can send requests now. Close it once the people you invited have asked.') : t('Closed: the page says requests are closed and accepts nothing. Open it when you have invited someone.')} {t('The page is {address}', { address: f.requestPage })}</small></span>
        <input type="checkbox" checked={!!f.open} disabled={busy} onChange={(e) => act(() => api('/api/family/open', { method: 'PUT', body: { open: e.target.checked } }))} />
      </label>
      {hand && <HandOver h={hand} onClose={() => setHand(null)} />}
      <div className="group-head"><span>{t('Waiting for your answer')}</span><span className="num">{waiting.length}</span></div>
      {waiting.length === 0 && <p className="sub">{t('Nobody is waiting.')}</p>}
      {waiting.map((r: any) => <WaitingRequest key={r.id} r={r} busy={busy} none={f.free === 0} act={act} />)}
      <div className="group-head"><span>{t('Copies')}</span><span className="num">{t('{n} waiting', { n: f.free })}</span></div>
      {f.copies.length === 0 && <p className="sub">{t('No copies have been made yet.')}</p>}
      {f.free === 0 && f.copies.length > 0 && <p className="sub">{t('Every copy has been given out. More need to be made on the NAS before another request can be approved.')}</p>}
      {f.copies.filter((c: any) => c.to).map((c: any) => <FamilyCopy key={c.name} c={c} web={f.web} busy={busy} act={act} />)}
      <div className="group-head"><span>{t('Ideas and problems reported')}</span><span className="num">{t('{n} new', { n: f.reports.filter((r: any) => r.status === 'new').length })}</span></div>
      {f.reports.length === 0 && <p className="sub">{t('Nothing has been sent from an About page yet.')}</p>}
      {f.reports.slice(0, 30).map((r: any) => (
        <div key={r.id} className="row" style={r.status === 'done' ? { opacity: 0.55 } : undefined}>
          <span className="grow wrap">{r.text}<small>{r.from} · {r.kind === 'problem' ? t('a problem') : r.kind === 'question' ? t('a question') : t('an idea')} · {when(r.at)}</small></span>
          <button className="link" disabled={busy} onClick={() => act(() => api(`/api/family/reports/${r.id}`, { method: 'POST', body: { done: r.status !== 'done' } }))}>{r.status === 'done' ? t('Reopen') : t('Done')}</button>
        </div>
      ))}
      {answered.length > 0 && <p className="sub">{t('Recently answered: {list}.', { list: answered.map((r: any) => `${r.name} (${r.status})`).join(', ') })}</p>}
      {!f.canEmail && <p className="sub">{t('To be emailed when someone asks, set up the summary email below with your Gmail address; requests use the same sender.')}</p>}
      {err && <p className="error" role="alert">{err}</p>}
    </section>
  );
}

// ---- Paydays ------------------------------------------------------------------------------------
const DAYS_OF_MONTH = [...Array.from({ length: 31 }, (_, i) => String(i + 1)), 'last'];
const dayName = (d: string) => (d === 'last' ? t('Last day') : d);
const WEEKDAY_NAMES = [t('Sunday'), t('Monday'), t('Tuesday'), t('Wednesday'), t('Thursday'), t('Friday'), t('Saturday')];
const niceDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' });
type PayKind = 'job' | 'benefits' | 'pension' | 'other';
type PayForm = { kind: PayKind; name: string; match: string; how: 'twice' | 'once' | 'two-weeks' | 'weekly' | 'nth'; nth: string; day1: string; day2: string; weekday: string; anchor: string; amount_mode: string; amount: string };
const BLANK_PAY: PayForm = { kind: 'job', name: '', match: '', how: 'twice', nth: '2', day1: '15', day2: 'last', weekday: '5', anchor: '', amount_mode: 'last', amount: '' };
// The form's choices as the rule the server keeps, and back again.
const ruleOf = (f: PayForm) => (f.how === 'twice' ? `monthdays:${f.day1},${f.day2}` : f.how === 'once' ? `monthdays:${f.day1}` : f.how === 'weekly' ? `weekly:${f.weekday}` : f.how === 'nth' ? `nthweekday:${f.nth}:${f.weekday}` : `every:14:${f.anchor}`);
function formOf(p: any): PayForm {
  const [type, spec, anchor] = String(p.rule).split(':');
  const f: PayForm = { ...BLANK_PAY, kind: p.kind || 'job', name: p.name, match: p.match, amount_mode: p.amount_mode, amount: p.amount != null ? String(p.amount) : '' };
  if (type === 'weekly') return { ...f, how: 'weekly', weekday: spec };
  if (type === 'nthweekday') return { ...f, how: 'nth', nth: spec, weekday: anchor };
  if (type === 'every') return { ...f, how: 'two-weeks', anchor: anchor || '' };
  const days = spec.split(',');
  return days.length > 1 ? { ...f, how: 'twice', day1: days[0], day2: days[1] } : { ...f, how: 'once', day1: days[0] };
}

/** A file as a data URL, for sending a pay calendar to be read. */
const asDataUrl = (file: Blob) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(new Error(t("That file couldn't be opened."))); r.readAsDataURL(file); });

// One paycheck's published pay calendar: upload a photo or PDF for Claude to read, or type the dates.
function PayCalendar({ p, onSaved }: { p: any; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const fileBox = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErr(''); setNote(''); setBusy(t('Reading the calendar…'));
    try {
      const r = await api('/api/paydays/read-calendar', { method: 'POST', body: { file: await asDataUrl(file) } });
      setText(r.dates.join('\n'));
      setNote(t('{n} pay dates read. Check them against the calendar, fix any that are wrong, then save.', { n: r.dates.length }) + (r.unsure ? ' ' + t("Claude's note: {note}", { note: r.unsure }) : ''));
    } catch (e: any) { setErr(e.message); }
    setBusy('');
  };
  const save = async (dates: string[], year?: string) => {
    setErr('');
    try {
      await api(`/api/paydays/${p.id}/calendar`, { method: 'PUT', body: { dates, year } });
      setText(''); setNote(''); setOpen(false); onSaved();
    } catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="pay-calendar">
      {p.calendars.map((c: any) => (
        <small key={c.year}>{t('Pay calendar for {year} loaded ({n} dates).', { year: c.year, n: c.dates })} <button className="link" onClick={() => save([], c.year)}>{t('Remove')}</button> </small>
      ))}
      {!open ? <button className="link" onClick={() => setOpen(true)}>{p.calendars.length ? t('Add another year') : p.kind && p.kind !== 'job' ? t('Add a calendar of its payment dates') : t("Add your employer's pay calendar")}</button> : (
        <div className="stack" style={{ gap: 8, marginTop: 8 }}>
          <small>{t('A published calendar knows about bank holidays, so it is used in place of the pattern for the years it covers. Upload a PDF, photo or screenshot of it, or type the dates.')}</small>
          <div className="add-actions">
            <button type="button" className="primary" disabled={!!busy} onClick={() => fileBox.current?.click()}>{t('Upload the calendar')}</button>
            <input ref={fileBox} type="file" accept="application/pdf,image/*" onChange={pick} hidden />
            <button onClick={() => { setOpen(false); setText(''); setNote(''); setErr(''); }}>{t('Cancel')}</button>
          </div>
          {busy && <small role="status">{busy}</small>}
          {note && <small role="status">{note}</small>}
          <label>{t('Pay dates, one on each line')}<textarea rows={6} value={text} placeholder={'2027-01-15\n2027-01-29'} onChange={(e) => setText(e.target.value)} /></label>
          <div><button className="primary" disabled={!text.trim()} onClick={() => save(text.split(/[\s,]+/).filter(Boolean))}>{t('Save these dates')}</button></div>
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}

// When each paycheck arrives and how much it is. The checking forecast on the dashboard is built from these.
const PAY_KIND_NAMES: Record<PayKind, string> = { job: t('A paycheck'), benefits: t('Benefits'), pension: t('A pension'), other: t('Other income') };

export function Paydays() {
  // The payday whose "amount is changing" form is open (src/ChangeAhead.tsx).
  const [changingPay, setChangingPay] = useState<number | null>(null);
  const { data: list, reload } = useData<any[]>('/api/paydays');
  const taxesOn = useTaxes();
  // Inside the setup guide the side gig has its own step, and Settings is not on screen to jump to.
  const inGuide = typeof document !== 'undefined' && !!document.querySelector('.setup');
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [f, setF] = useState<PayForm>(BLANK_PAY);
  const [err, setErr] = useState('');
  if (!list) return null;
  const set = (k: keyof PayForm) => (e: any) => { setF({ ...f, [k]: e.target.value }); setErr(''); };
  const changed = () => { forgetLoaded(); reload(); };
  const start = (p?: any) => { setF(p ? formOf(p) : BLANK_PAY); setEditing(p ? p.id : 'new'); setErr(''); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.how === 'two-weeks' && !f.anchor) return setErr(t('Choose the date of a recent or coming payday, so the app can count two weeks from it.'));
    try {
      await api(editing === 'new' ? '/api/paydays' : `/api/paydays/${editing}`, { method: editing === 'new' ? 'POST' : 'PUT', body: { kind: f.kind, name: f.name, match: f.match, rule: ruleOf(f), amount_mode: f.amount_mode, amount: f.amount } });
      setEditing(null); changed();
    } catch (e: any) { setErr(e.message); }
  };
  const remove = async (p: any) => { if (!(await sure(t('Remove {name} from your paydays?', { name: p.name })))) return; await api(`/api/paydays/${p.id}`, { method: 'DELETE' }); changed(); };
  return (
    <section className="card">
      <div className="card-head"><h2>{t('Paydays')}</h2><GuideLink id="paydays" /></div>
      <p className="sub first">{t("When each paycheck, benefits check or pension arrives and how much it is. The dashboard's forecast of what's left before payday is built from these.")}</p>
      {list.length === 0 && editing == null && <Empty>{t("Tell Ledger when money comes in and it can say what's left before payday.")}</Empty>}
      {list.map((p) => (
        <div key={p.id} className="payday">
          <div className="row">
            <span className="grow wrap">{p.name}
              <small>
                {t('Paid {pattern}.', { pattern: p.pattern })} {p.amount_mode === 'fixed' ? t('{amount} each time.', { amount: cents(p.amount) }) : p.lastDeposit ? (p.amount_mode === 'average' ? t('About the average of recent deposits ({amount} on {day}).', { amount: cents(p.lastDeposit.amount), day: niceDate(p.lastDeposit.date) }) : t('Same as the last deposit ({amount} on {day}).', { amount: cents(p.lastDeposit.amount), day: niceDate(p.lastDeposit.date) })) : t("No deposit containing \"{word}\" has been seen yet, so it isn't in the forecast.", { word: p.match })}
                {p.next.length ? ' ' + t('Next: {days}.', { days: p.next.map(niceDate).join(', ') }) : ''}{p.gig ? ' ' + t('This is your side gig.') : ''}{p.kind && p.kind !== 'job' ? ' ' + t('{kind}: no pay stub is needed for it.', { kind: PAY_KIND_NAMES[p.kind as PayKind] }) : ''}
              </small>
            </span>
            <button className="link" onClick={() => start(p)}>{t('Change')}</button>
            <button className="link" onClick={() => remove(p)}>{t('Remove')}</button>
          </div>
          <div className="payday-ahead">
            {changingPay !== p.id && !p.gig && <small><button className="link" data-go="pay-change" onClick={() => setChangingPay(p.id)}>{t('Its amount is changing (a raise, say)')}</button></small>}
            <ChangeAhead kind="pay" id={p.id} changes={p.changes} open={changingPay === p.id} onClose={() => setChangingPay(null)} onChanged={changed} />
          </div>
          <PayCalendar p={p} onSaved={changed} />
        </div>
      ))}
      {editing == null ? <div className="add-actions" style={{ marginTop: 12 }}><button className="primary" onClick={() => start()}>{t('Add a payday')}</button></div> : (
        <form onSubmit={save} noValidate className="add-grid" style={{ marginTop: 14 }}>
          <label>{t('What kind of income is it?')}
            <select value={f.kind} data-go="pay-kind" onChange={(e) => { const kind = e.target.value as PayKind; setF({ ...f, kind, how: kind === 'job' ? f.how : f.how === 'twice' ? 'once' : f.how }); setErr(''); }}>
              <option value="job">{t('A paycheck from a job')}</option>
              <option value="benefits">{t('Social Security or other benefits')}</option>
              <option value="pension">{t('A pension')}</option>
              <option value="other">{t('Other regular income')}</option>
            </select>
          </label>
          <label>{f.kind === 'job' ? t('Whose paycheck') : t('What to call it')}<input type="text" value={f.name} maxLength={60} placeholder={f.kind === 'job' ? t('Your paycheck (Acme)') : f.kind === 'pension' ? t('Pension') : f.kind === 'benefits' ? t('Social Security') : t('Rent from the upstairs flat')} onChange={set('name')} /></label>
          <label>{t('A word from its deposit at the bank')}<input type="text" value={f.match} placeholder="acme" onChange={set('match')} /><small>{t('Lets the app recognize the deposit when it lands. Leave blank if you have no bank connection.')}</small></label>
          <label>{t('How often')}
            <select value={f.how} onChange={set('how')}>
              <option value="twice">{t('Twice a month')}</option><option value="once">{t('Once a month')}</option>
              <option value="two-weeks">{t('Every two weeks')}</option><option value="weekly">{t('Every week')}</option>
              <option value="nth">{t('A set weekday each month (Social Security, pensions)')}</option>
            </select>
          </label>
          {(f.how === 'twice' || f.how === 'once') && <label>{f.how === 'twice' ? t('First payday of the month') : t('Day of the month')}<select value={f.day1} onChange={set('day1')}>{DAYS_OF_MONTH.map((d) => <option key={d} value={d}>{dayName(d)}</option>)}</select></label>}
          {f.how === 'twice' && <label>{t('Second payday')}<select value={f.day2} onChange={set('day2')}>{DAYS_OF_MONTH.map((d) => <option key={d} value={d}>{dayName(d)}</option>)}</select></label>}
          {f.how === 'nth' && <label>{t('Which one')}<select value={f.nth} onChange={set('nth')}><option value="1">{t('First')}</option><option value="2">{t('Second')}</option><option value="3">{t('Third')}</option><option value="4">{t('Fourth')}</option><option value="last">{t('Last')}</option></select></label>}
          {(f.how === 'weekly' || f.how === 'nth') && <label>{t('Day of the week')}<select value={f.weekday} onChange={set('weekday')}>{WEEKDAY_NAMES.map((d, i) => <option key={i} value={i}>{d}</option>)}</select></label>}
          {f.how === 'two-weeks' && <label>{t('A recent or coming payday')}<input type="date" value={f.anchor} onChange={set('anchor')} /><small>{t('The app counts every two weeks from this date.')}</small></label>}
          <label>{t('Amount')}
            <select value={f.amount_mode} onChange={set('amount_mode')}>
              <option value="last">{t('Same as the last deposit')}</option>
              <option value="average">{t('Average of recent deposits (pay that varies)')}</option>
              <option value="fixed">{t("A set amount I'll type")}</option>
            </select>
          </label>
          {f.amount_mode === 'fixed' && <label>{f.kind === 'job' ? t('Take-home pay each time') : t('What arrives each time')}<MoneyInput value={f.amount} placeholder="1,500.00" onChange={(v) => { setF({ ...f, amount: v }); setErr(''); }} /></label>}
          <div style={{ alignSelf: 'end' }} className="add-actions">
            <button type="submit" className="primary">{editing === 'new' ? (f.kind === 'job' ? t('Add paycheck') : t('Add it')) : t('Save')}</button>
            <button type="button" onClick={() => setEditing(null)}>{t('Cancel')}</button>
          </div>
        </form>
      )}
      {editing != null && f.kind !== 'job' && (
        <p className="sub pay-kind-note">{t('Ledger counts this as income and shows it in your forecast. No pay stub is needed for it.')}{taxesOn && <> {rich(t("It is <b>not</b> counted in the tax estimate unless you enter the year's amount yourself, under {link}."), { link: <a href="#taxes" onClick={jump(GO.otherIncome)}>{t('Taxes, "Retirement and other income"')}</a> })} {t('Whether it is taxable is a question for whoever prepares your taxes.')}</>}</p>
      )}
      {(f.how === 'twice' || f.how === 'once') && editing != null && <p className="sub">{t('A payday that falls on a weekend is counted on the Friday before.')}</p>}
      {editing == null && <p className="sub">{t('Paid for side jobs with no tax taken out?')} {inGuide ? t('That has its own step, next.') : <>{sides(t('Set that up under {link}, so Ledger keeps it apart and shows what to set aside for tax.'))[0]}<a href="#connections" onClick={jump(GO.sideGig)}>{t('Side gig')}</a>{sides(t('Set that up under {link}, so Ledger keeps it apart and shows what to set aside for tax.'))[1]}</>}</p>}
      {err && <p className="error" role="alert">{err}</p>}
    </section>
  );
}

// A side gig: self-employment income with no tax taken out. Off unless the household has one.
/**
 * Under the first side gig: whose it is and any income that never reaches the bank, then the
 * household's other side gigs, each with its own name, deposit words, owner, cash income and costs.
 */
function MoreGigs({ gig }: { gig: ReturnType<typeof useGig> }) {
  const blank = { name: '', match: '', who: 'you', cash: '', costs: '' };
  const [f, setF] = useState<any>(blank);
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [err, setErr] = useState('');
  const done = () => { forgetLoaded(); dispatchEvent(new Event('ledger-gig')); };
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); setErr(''); setEditing(null); setF(blank); done(); } catch (e: any) { setErr(e.message); } };
  const body = () => ({ name: f.name, match: f.match, who: f.who, cash: Number(f.cash) || 0, costs: Number(f.costs) || 0 });
  const form = (
    <form className="add-grid" noValidate onSubmit={(e) => { e.preventDefault(); run(() => api(editing === 'new' ? '/api/gigs' : `/api/gigs/${editing}`, { method: editing === 'new' ? 'POST' : 'PATCH', body: body() })); }}>
      <label>{t('What you call it')}<input type="text" value={f.name} maxLength={40} placeholder={t('Lawn care')} autoFocus onChange={(e) => { setF({ ...f, name: e.target.value }); setErr(''); }} /></label>
      <label>{t('Words in its deposits')}<input type="text" value={f.match} placeholder="venmo, square" onChange={(e) => setF({ ...f, match: e.target.value })} /></label>
      {gig.two && <label>{t('Whose it is')}<select value={f.who} onChange={(e) => setF({ ...f, who: e.target.value })}><option value="you">{t('Yours')}</option><option value="spouse">{t("Your spouse's")}</option></select></label>}
      <label>{t('Income that never reaches the bank')}<MoneyInput value={String(f.cash)} onChange={(v) => setF({ ...f, cash: v })} placeholder="0" label={t('Cash income for the year')} /><small>{t('Cash and tips for the year, if any')}</small></label>
      <label>{t('Its costs for the year')}<MoneyInput value={String(f.costs)} onChange={(v) => setF({ ...f, costs: v })} placeholder="0" label={t('Costs for the year')} /><small>{t('Supplies, mileage, fees')}</small></label>
      <div style={{ alignSelf: 'end' }} className="add-actions"><button type="submit" className="primary">{editing === 'new' ? t('Add') : t('Save')}</button><button type="button" onClick={() => { setEditing(null); setF(blank); setErr(''); }}>{t('Cancel')}</button></div>
    </form>
  );
  return (
    <div>
      <div className="add-grid" style={{ marginTop: 10 }}>
        {gig.two && <label>{t('Whose {name} is', { name: gig.name })}<select value={gig.who} onChange={(e) => run(() => api('/api/gig/more', { method: 'PUT', body: { who: e.target.value } }))}><option value="you">{t('Yours')}</option><option value="spouse">{t("Your spouse's")}</option></select><small>{t("Each person's side income is taxed on its own")}</small></label>}
        <NumField label={t('{name} income that never reaches the bank', { name: gig.name })} value={gig.cash ? String(gig.cash) : ''} allowBlank step={100} hint={t('Cash and tips for the year, if any')} onSave={(v) => api('/api/gig/more', { method: 'PUT', body: { cash: v === '' ? 0 : Number(v) } }).then(done)} />
      </div>
      <div className="group-head"><span>{t('Other side gigs')}</span><span className="num">{gig.extras.length}</span></div>
      {gig.extras.length === 0 && editing !== 'new' && <p className="sub">{t('Only one so far. Add another if someone in the household has a second kind of side income to keep apart.')}</p>}
      {gig.extras.map((x) => (editing === x.id ? <div key={x.id}>{form}</div> : (
        <div key={x.id} className="row">
          <span className="grow wrap">{x.name}<small>{gig.two ? (x.who === 'spouse' ? t("Your spouse's") : t('Yours')) + ' · ' : ''}{x.match ? t('deposits with: {words}', { words: x.match }) : t('no deposit words yet')}{x.cash ? ` · ${t('{amount} in cash', { amount: money(x.cash) })}` : ''}{x.costs ? ` · ${t('{amount} of costs', { amount: money(x.costs) })}` : ''}</small></span>
          <button className="link" onClick={() => { setEditing(x.id); setF({ name: x.name, match: x.match, who: x.who, cash: x.cash ? String(x.cash) : '', costs: x.costs ? String(x.costs) : '' }); }}>{t('Change')}</button>
          <button className="link" onClick={async () => { if ((await sure(t('Remove {name}? Its past deposits stay, filed as plain Income.', { name: x.name })))) run(() => api(`/api/gigs/${x.id}`, { method: 'DELETE' })); }}>{t('Remove')}</button>
        </div>
      )))}
      {editing === 'new' ? form : editing == null && <button onClick={() => setEditing('new')}>{t('Add another side gig')}</button>}
      {err && <p className="error" role="alert">{err}</p>}
      {gig.extras.length > 0 && <small className="sub">{t('Purchases you claim as business expenses on the Transactions page come off {name}. Give the other gigs their costs as a yearly figure here.', { name: gig.name })}</small>}
    </div>
  );
}

export function SideGig() {
  const gig = useGig();
  const [name, setName] = useState<string | null>(null);
  const [match, setMatch] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  if (!gig.loaded) return null;
  const put = async (body: object, done: (r: any) => string) => {
    setErr(''); setNote('');
    try {
      const r = await api('/api/gig', { method: 'PUT', body });
      setNote(done(r)); setName(null); setMatch(null);
      forgetLoaded(); dispatchEvent(new Event('ledger-gig'));
    } catch (e: any) { setErr(e.message); }
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const n = (name ?? (gig.on ? gig.name : '')).trim();
    if (!n) return setErr(t('Give it a name, such as Tutoring or DoorDash.'));
    put({ on: true, name: n, match: match ?? gig.match }, (r) => (r.moved ? plural(r.moved, 'Saved. {n} earlier deposit moved to {name}.', 'Saved. {n} earlier deposits moved to {name}.', { name: n }) : t('Saved.')));
  };
  return (
    <section className="card">
      <div className="card-head"><h2>{t('Side gig')}</h2>{gig.on && <span className="good">{t('On')}</span>}</div>
      <p className="sub first">{t('For income with no tax taken out: tutoring, deliveries, freelance work, selling things you make.')}</p>
      <Tuck q={t('What switching it on does')}>{t('Its pay gets its own category, the Taxes page works out the extra tax and how much of each payment to set aside, and you can claim purchases as its business expenses.')}</Tuck>
      <form onSubmit={save} noValidate className="add-grid" style={{ marginTop: 12 }}>
        <label>{t('What you call it')}<input type="text" value={name ?? (gig.on ? gig.name : '')} maxLength={40} placeholder={t('Tutoring')} onChange={(e) => { setName(e.target.value); setErr(''); }} /></label>
        <label>{t('Words in its deposits')}<input type="text" value={match ?? gig.match} placeholder="doordash, dd payment" onChange={(e) => { setMatch(e.target.value); setErr(''); }} />
          <small>{t("How the payer shows up at your bank, separated by commas. Ledger files any deposit with one of these words as this gig's pay.")}</small></label>
        <div style={{ alignSelf: 'end' }} className="add-actions">
          <button type="submit" className="primary">{gig.on ? t('Save') : t('Switch on')}</button>
          {gig.on && <button type="button" onClick={() => put({ on: false }, () => t('Switched off. Its past payments stay in their category.'))}>{t('Switch off')}</button>}
        </div>
      </form>
      {gig.on && (gig.classes || /vip\s?kid/i.test(gig.name)) && (
        <label className="row check">
          <span className="grow">{t('Paid by booked classes (VIPKid)')}<small>{t("Reads a class calendar to work out each week's pay and a monthly class goal")}</small></span>
          <input type="checkbox" checked={gig.classes} onChange={(e) => put({ on: true, classes: e.target.checked }, () => t('Saved.'))} />
        </label>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      {note && <p className="good" role="status">{note}</p>}
      {gig.on && <MoreGigs gig={gig} />}
      {gig.on && <GigPay />}
    </section>
  );
}

function VipkidCalendar() {
  const { data: v, reload } = useData('/api/vipkid');
  const [f, setF] = useState({ server: '', user: '', password: '' });
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  if (!v) return null;
  const set = (k: keyof typeof f) => (e: any) => { setF({ ...f, [k]: e.target.value }); setErr(''); };
  const run = async (label: string, url: string, body?: object) => {
    setBusy(label); setErr(''); setNote('');
    try {
      const r = await api(url, { method: 'POST', body });
      if (r.classes != null) setNote(t('{n} classes read from your calendar.', { n: r.classes }));
      setF({ server: '', user: '', password: '' });
    } catch (e: any) { setErr(e.message); }
    setBusy('');
    reload();
  };
  const connect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.user.trim() || !f.password) return setErr(t('Enter the account and password from the VIPKid sync guide.'));
    run(t('Reading your classes…'), '/api/vipkid/connect', { server: f.server.trim() || v.server, user: f.user, password: f.password });
  };
  const m = v.month;
  return (
    <section className="card">
      <div className="card-head"><h2>{t('VIPKid class calendar')}</h2>{v.connected && <span className="good">{t('Connected')}</span>}</div>
      <p className="sub first">
        {t("Reads your booked classes from VIPKid, so each Friday's expected payment comes from the classes on your calendar and not an average.")}
        {' '}{t('The details are in VIPKid under Booking Calendar Sync Setup Guide.')}
      </p>
      {v.connected ? (
        <>
          <p className="sub">
            {t('{booked} class units this month so far ({taught} taught; a 50-minute class counts as two): {base} base plus {incentive} incentive, {total} in all.', { booked: m.booked, taught: m.taught, base: cents(m.base), incentive: cents(m.incentive), total: cents(m.total) })}
            {m.nextTierAt ? ' ' + t('The incentive rate steps up at class {n}.', { n: m.nextTierAt }) : ''} {t('Reaching $2,000 in a month takes about {n} units.', { n: v.classesFor2000 })}
          </p>
          <div className="add-actions">
            <button className="primary" disabled={!!busy} onClick={() => run(t('Reading your classes…'), '/api/vipkid/sync')}>{t('Sync classes now')}</button>
            <button disabled={!!busy} onClick={() => run('', '/api/vipkid/disconnect')}>{t('Disconnect')}</button>
          </div>
        </>
      ) : (
        <form onSubmit={connect} noValidate className="add-grid" style={{ marginTop: 12 }}>
          <label>{t('Server address')}<input type="text" value={f.server} onChange={set('server')} placeholder={v.server} autoComplete="off" /></label>
          <label>{t('Account')}<input type="text" value={f.user} onChange={set('user')} autoComplete="off" /></label>
          <label>{t('Password')}<input type="password" value={f.password} onChange={set('password')} autoComplete="off" /></label>
          <div style={{ alignSelf: 'end' }}><button type="submit" className="primary" disabled={!!busy}>{t('Connect')}</button></div>
        </form>
      )}
      {busy && <p className="sub" role="status">{busy}</p>}
      {note && <p className="good" role="status">{note}</p>}
      {err && <p className="error" role="alert">{err}</p>}
      {!err && v.error && <p className="error">{t('The last automatic sync failed: {error}', { error: v.error })}</p>}
    </section>
  );
}

/**
 * The choice between Home Assistant's own AI and an Anthropic key, shown only where Ledger runs inside
 * Home Assistant. The first is the basics with whatever model the house already has; the second is everything.
 */
function AiRoute({ onChange }: { onChange: () => void }) {
  const { data: ha, reload } = useData<any>('/api/ai/ha');
  const [entity, setEntity] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!ha?.offered) return null;
  const chosen = entity ?? ha.entity ?? '';
  const put = async (body: object) => {
    setBusy(true); setErr('');
    try { await api('/api/ai/ha', { method: 'PUT', body }); forgetLoaded(); reload(); onChange(); dispatchEvent(new Event('ledger-refresh')); } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <div className="ai-route" data-go="ai-route">
      <h3>{t('Which AI Ledger uses')}</h3>
      <div className="budget-ways" role="radiogroup" aria-label={t('Which AI Ledger uses')}>
        <div className={`budget-way ${ha.on ? 'on' : ''}`}>
          <b>{t('The AI in your Home Assistant')}</b>
          <span>{t('Whatever model you have already set up there: Claude, ChatGPT, Gemini, or one running on your own machine. No second key, and with a local model nothing leaves your house.')}</span>
          <small>{t("The basics: the dashboard recap, category suggestions, and a CFO that answers from your month's figures.")}</small>
          {ha.entities.length === 0 ? <small className="bad">{t('Your Home Assistant has no AI Task yet. Add an AI under its Settings, Devices & services, then come back.')}</small> : (
            <span className="ai-route-pick">
              <select aria-label={t('Which AI Task')} value={chosen} disabled={busy} onChange={(e) => setEntity(e.target.value)}>
                <option value="">{t("Home Assistant's preferred AI")}</option>
                {ha.entities.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              {ha.on && chosen === (ha.entity ?? '') ? <button type="button" disabled={busy} onClick={() => put({ on: false })}>{t('Stop using it')}</button>
                : <button type="button" className="primary" disabled={busy} onClick={() => put({ on: true, entity: chosen })}>{busy ? t('Checking it answers…') : t('Use this')}</button>}
            </span>
          )}
        </div>
        <div className={`budget-way ${ha.on ? '' : 'on'}`}>
          <b>{t('An Anthropic key of your own')}</b>
          <span>{t('Ledger talks to Claude directly. This is what the app was built around, and it works best this way.')}</span>
          <small>{t('Everything: all of the above, plus reading receipts, statements and pay stubs, finding and drawing logos, and the full CFO, which looks things up in your data and on official tax sites and can suggest changes.')}</small>
          <small>{ha.on ? t('A key saved below is still used for those extras.') : t('Set it up below.')}</small>
        </div>
      </div>
      {ha.on && !ha.claude && <p className="sub">{t("This AI isn't Claude as far as Ledger can tell, so the app calls it \"your AI\" and the CFO is your Chief Financial Officer. How well another model does here hasn't been tested: if the recap or the CFO reads oddly, that is the place to look.")}</p>}
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}

function AiRecap() {
  const { data: s, reload } = useData('/api/recap/settings');
  const { data: ai, reload: reloadAi } = useData<any>('/api/ai');
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [checking, setChecking] = useState(false);
  const { data: logoSrc } = useData<any>('/api/logos/source');
  const { data: finder } = useData<any>('/api/logos/finder');
  const { data: stt } = useData<any>('/api/settings');
  const logosNote = `${stt?.logos_off === '1' ? t('Not fetched') : t('From the internet')} · ${logoSrc?.hasKey || logoSrc?.fromHost ? t('sharper logos on') : t('sharper logos off')}`;
  if (!s) return null;
  const save = async (body: object, done: string) => {
    setErr('');
    setNote('');
    setChecking(true);
    try { await api('/api/recap/settings', { method: 'POST', body }); setKey(''); setNote(done); reload(); reloadAi(); } catch (e: any) { setErr(e.message); }
    setChecking(false);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!key.trim()) return setErr(t('Paste your Anthropic API key.'));
    save({ key, check: true }, t('Key checked and saved. The AI features are on.'));
  };
  const own = !!ai?.ownKey;
  const inc = ai?.included;
  const usd = (n: number) => '$' + n.toFixed(2);
  const monthLabel = (ym: string) => new Date(ym + '-15T12:00:00').toLocaleDateString(locale(), { month: 'long' });
  const setIncluded = async (on: boolean) => { setErr(''); try { await api('/api/ai/included', { method: 'PUT', body: { on } }); setNote(on ? t('Included AI is on.') : t('Included AI is off.')); reload(); reloadAi(); } catch (e: any) { setErr(e.message); } };
  // The section is a short lead and plain folds, each with its state as the note, like Look (it read
  // as busy on a phone).
  const aiOn = !!s.hasKey || !!s.viaHa;
  const jobs: any[] = ai?.models?.jobs || [];
  const canChoose = (own || !inc) && !!s.hasKey && !!ai?.models && !ai.models.fixed;
  return (
    <section className="card ai-card">
      <p className="sub first">{ai?.ownKey ? t('AI writes your recap, reads receipts and answers your CFO questions.') + (finder?.on ? ' ' + t('It also looks up shop logos on its own; that has its own switch below.') : '') : t('AI writes your recap, reads receipts and answers your CFO questions. Nothing is sent until you add a key.')}</p>
      {ai?.paused && (
        <div className="ai-choice ai-box ai-paused" data-go="ai-paused">
          <div className="row">
            <span className="grow"><b>{t('AI is paused')}</b><small>{t('The Ledger you brought in used another AI. Set it up again below. Until you choose, nothing is sent to any AI.')}</small></span>
          </div>
          {/* The button names the Claude it starts using, so ending the pause is never a silent move to Claude. */}
          {ai.resumes && <div className="actions">
            <button className="primary" onClick={async () => { setErr(''); try { await api('/api/ai/resume', { method: 'POST' }); setNote(t('AI is back on.')); reload(); reloadAi(); } catch (e: any) { setErr(e.message); } }}>{ai.resumes === 'own' ? t('Use Claude with my key') : t('Use the included Claude')}</button>
          </div>}
        </div>
      )}
      {!ai?.paused && ai?.ownWaits && (
        <div className="ai-choice ai-box ai-paused" data-go="ai-paused">
          <div className="row">
            <span className="grow"><b>{t('Your own key is off')}</b><small>{t('Ledger is using the included AI. Your saved Anthropic key stays off until you choose it.')}</small></span>
          </div>
          <div className="actions">
            {/* Plain, not the main button: the household has just chosen the included AI; this is an option, not a task. */}
            <button onClick={async () => { setErr(''); try { await api('/api/ai/resume', { method: 'POST' }); setNote(t('Using your own key.')); reload(); reloadAi(); } catch (e: any) { setErr(e.message); } }}>{t('Use Claude with my key')}</button>
          </div>
        </div>
      )}
      <div className="look-folds">
        <Fold plain id="ai-key" go="ai-key-fold" startOpen={!aiOn} title={s.via === 'ha' ? t('Which AI Ledger uses') : t('Your Anthropic key')}
          note={s.via === 'ha' ? t("Home Assistant's AI") : own ? t('Saved') : inc?.on ? t('Included with this copy') : t('Not set up yet')}>
      <AiRoute onChange={() => { reload(); reloadAi(); }} />
      {inc && (
        <div className="ai-choice ai-box">
          <div className="row">
            <span className="grow">{t('Included AI')}<small>
              {t('Provided with this copy of Ledger, up to {amount} a month.', { amount: usd(inc.limit) })} {own ? t('Not in use while your own key is saved.') : inc.usedUp ? t("This month's amount is used up; it starts again on the 1st.") : inc.on ? t('{amount} used so far this month.', { amount: usd(inc.used) }) : t('Switched off.')}
            </small></span>
            <button onClick={() => setIncluded(!inc.on)}>{inc.on ? t('Turn off') : t('Turn on')}</button>
          </div>
          {inc.on && !own && <div className="ai-meter" role="img" aria-label={t('{used} of {limit} used', { used: usd(inc.used), limit: usd(inc.limit) })}><i style={{ width: Math.min(100, (inc.used / inc.limit) * 100) + '%' }} /></div>}
        </div>
      )}

      <div className="ai-choice ai-box" data-go="ai-key">
        {inc && <span className="label">{t('Or use your own Anthropic key')}</span>}
        <p className="guide-line"><GuideLink id="ai" /></p>
        {ai?.bringOwn ? (
          <div className="key-guide">
            <small>{t('The AI features on this copy run on a key of your own. You pay Anthropic directly, for what you use; for a household that is usually well under a dollar a month. It takes about five minutes, once.')}</small>
            <ol>
              <li><b>{t('Make an account.')}</b> {sides(t('{link} and sign up with your email.'))[0]}<a className="button" href="https://console.anthropic.com/" target="_blank" rel="noreferrer">{t("Open Anthropic's site")} ↗</a>{sides(t('{link} and sign up with your email.'))[1]} {sides(t("When it asks how you'll use it, choose {choice}."))[0]}<b>Individual</b>{sides(t("When it asks how you'll use it, choose {choice}."))[1]} {t('This is separate from a Claude subscription, if you have one.')}</li>
              <li><b>{t('Add credit.')}</b> {sides(t("There, open {link}, add a card and add credit. $5 is the least you can buy and lasts a long time. Leave auto-reload off if you'd like it to simply stop when the credit runs out."))[0]}<a href="https://console.anthropic.com/settings/billing" target="_blank" rel="noreferrer">Billing</a>{sides(t("There, open {link}, add a card and add credit. $5 is the least you can buy and lasts a long time. Leave auto-reload off if you'd like it to simply stop when the credit runs out."))[1]}</li>
              <li><b>{t('Make a key.')}</b> {sides(t('Open {link}, choose "Create key", name it Ledger, and copy it. If it first asks how you want to connect, choose the API key. It starts with sk-ant- and is shown only once.'))[0]}<a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">API keys</a>{sides(t('Open {link}, choose "Create key", name it Ledger, and copy it. If it first asks how you want to connect, choose the API key. It starts with sk-ant- and is shown only once.'))[1]}</li>
              <li><b>{t('Paste it below.')}</b> {t('Ledger checks it with Anthropic before saving, and tells you if anything is missing.')}</li>
            </ol>
          </div>
        ) : (
          !own && <small>{inc && !s.modelFixed ? t('No monthly limit, and you choose which model does what.') + ' ' : inc ? t('No monthly limit.') + ' ' : ''}{t('Anthropic bills API use to you, separately from a Claude subscription.')} {sides(t('{link}, then paste it here.'))[0]}<a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">{t('Get a key from Anthropic')}</a>{sides(t('{link}, then paste it here.'))[1]}</small>
        )}
        {own ? (
          <div className="add-actions">
            <span className="good">{t('Key saved')}</span>
            <button onClick={async () => { await api('/api/recap/key', { method: 'DELETE' }); setNote(inc?.on ? t('Key removed. The included AI takes over.') : t('Key removed. The recap is back to the automatic summary.')); reload(); reloadAi(); }}>{t('Remove key')}</button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="token-form">
            <label className="field"><span>{t('Anthropic API key')}</span>
              <input type="password" value={key} autoComplete="off" placeholder="sk-ant-…" onChange={(e) => { setKey(e.target.value); setErr(''); }} />
            </label>
            <button type="submit" className="primary" disabled={checking}>{checking ? t('Checking with Anthropic…') : t('Check and save')}</button>
          </form>
        )}
      </div>

          {note && <p className="good" role="status">{note}</p>}
          {err && <p className="error" role="alert">{err}</p>}
        </Fold>
        <OtherAi onChange={() => { reload(); reloadAi(); }} />
        {ai?.models && !ai.models.fixed && (own || !inc) && (
          <Fold plain id="ai-models" go="ai-models-fold" title={t('Which model does what')}
            note={(() => {
              // While another AI runs the basics, those three jobs are counted under it, not under Claude's models.
              const basic = s.via ? ['recap', 'categories', 'cfo'] : [];
              const claude = jobs.filter((j) => !basic.includes(j.id));
              const other = s.via === 'ha' ? t("Home Assistant's AI") : s.aiName === 'your AI' ? t('your own choice') : s.aiName;
              return `${t('{n} on {model}', { n: claude.filter((j) => j.on === 'haiku').length, model: 'Haiku' })} · ${t('{n} on {model}', { n: claude.filter((j) => j.on === 'sonnet').length, model: 'Sonnet' })}${basic.length ? ` · ${t('{n} on {model}', { n: basic.length, model: other })}` : ''}`;
            })()}>
            {!canChoose && <p className="sub first">{t('Add a key first.')}</p>}
            <div className={canChoose ? '' : 'needs-key'} {...(canChoose ? {} : { inert: '' as any })}>
              <AiModels models={ai.models} onChange={reloadAi} />
            </div>
            {ai.usage.requests > 0 && <small className="ai-month">{ai.usage.last ? t('About {amount} this month; {month} came to {last}.', { amount: usd(ai.usage.cost), month: monthLabel(ai.usage.last.month), last: usd(ai.usage.last.cost) }) : t('About {amount} this month.', { amount: usd(ai.usage.cost) })} {t("Worked out from Anthropic's list prices, so their bill may differ slightly.")}</small>}
          </Fold>
        )}
        {ai && (!ai.models || ai.models.fixed || !(own || !inc)) && (ai.usage.requests > 0 || ai.usage.last) && (
          <div className="ai-usage">
            <span className="label">{t('AI use in {month}: about {amount}', { month: monthLabel(ai.usage.month), amount: usd(ai.usage.cost) })}{ai.usage.last ? ' · ' + t('{month} came to {amount}', { month: monthLabel(ai.usage.last.month), amount: usd(ai.usage.last.cost) }) : ''}</span>
            <small>{ai.usage.by.length ? ai.usage.by.map((b: any) => b.feature + ' ' + usd(b.cost) + ' (' + b.requests + ')').join(' · ') + '. ' : ''}{t("Worked out from Anthropic's list prices, so their bill may differ slightly.")}</small>
          </div>
        )}
        {ai && <AiSent disabled={!aiOn} />}
        <Fold plain id="ai-logos" go="ai-logos-fold" title={t('Logos')} note={logosNote}>
          <div className="ai-sent">
            <AiBox title={t("Shops' logos")} state={stt?.logos_off === '1' ? t('Off') : t('On')} go="logo-fetch">
              <LogoFetch short />
            </AiBox>
            <SharperLogos />
            {s.hasKey && <LogoFinder />}
          </div>
        </Fold>
      </div>
    </section>
  );
}

/** What each request to Claude carried, in plain words, and categories the household keeps away from it (server/ai.js). */
function AiSent({ disabled = false }: { disabled?: boolean }) {
  const { data, reload } = useData<any>('/api/ai/sent');
  const { data: names, reload: reloadNames } = useData<any>('/api/ai/names');
  if (!data) return null;
  const hidden: number[] = data.private;
  const toggle = async (id: number) => {
    await api('/api/ai/private', { method: 'PUT', body: { ids: hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id] } });
    forgetLoaded(); reload();
  };
  const when = (at: number) => new Date(at).toLocaleString(deviceLocale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return (
    <Fold plain id="ai-privacy" go="ai-privacy-fold" title={t('Privacy')} note={`${t('Names hidden')}${hidden.length ? ` · ${plural(hidden.length, '{n} category kept away', '{n} categories kept away')}` : ''}`}>
      {disabled && <p className="sub first">{t('Add a key first.')}</p>}
      <div className={'ai-sent' + (disabled ? ' needs-key' : '')} {...(disabled ? { inert: '' as any } : {})}>
        <AiBox title={t('Names are hidden')} state={t('Always')} go="ai-names-part">
          <p className="sub first" data-go="ai-names">{t("The AI is sent plain labels in place of your household's names, and your own names are put back before you read the answer.")}</p>
          <Tuck q={t("What is swapped, and what isn't")}>
            <p className="sub first">{t("Swapped: the adults, employers, side gigs, accounts and banks, in the recap and Ask your CFO. Amounts and dates still go, since the AI can't answer without them.")}</p>
            {(names?.swaps?.length ?? 0) > 0 && <Few items={names!.swaps as any[]} word={t('names')}>{(x: any) => <div key={x.label} className="row"><span className="grow wrap">{x.names.join(', ')}</span><small>{x.label}</small></div>}</Few>}
            <p className="sub">{t('Not covered: the names of shops and bills, categories and savings goals; a photo of a receipt, a statement or a pay stub, which is sent whole; and a name spelled differently from how it is saved in Ledger. It is a word swap, not a guarantee.')}</p>
          </Tuck>
        </AiBox>
        <AiBox title={t('Categories kept away')} state={hidden.length ? t('{n} kept away', { n: hidden.length }) : t('None')} go="ai-private">
          <p className="sub first">{t('Check a category to leave its purchases, bills and the shops filed there out of what the AI is shown.')}</p>
          {hidden.length > 0 && <small className="ai-box-note">{t('Kept away: {list}.', { list: data.categories.filter((c: any) => hidden.includes(c.id)).map((c: any) => c.name).join(', ') })}</small>}
          <Reveal label={t('Choose from your {n} categories', { n: data.categories.length })}>
            <div className="ai-private">
              {data.categories.map((c: any) => (
                <label key={c.id} className="hint-every"><input type="checkbox" checked={hidden.includes(c.id)} onChange={() => toggle(c.id)} /> {c.icon} {c.name}</label>
              ))}
            </div>
          </Reveal>
          <Tuck q={t('What this covers')}>{t("This applies to every AI feature: the recap, Ask your CFO, category and budget suggestions, logo and icon requests, and the categories sent with a receipt. A shop is kept back too when you've filed it in one of these categories, or half or more of its purchases are there. Month totals still include them, so the sums stay right. A receipt or statement you upload is sent whole, whatever it shows.")}</Tuck>
        </AiBox>
        <AiBox title={t('What has been sent')} state={data.log.length ? t('The last {n}', { n: data.log.length }) : t('Nothing yet')} go="ai-sent">
          <p className="sub first">{t("A plain description of each request. The content itself isn't kept, and only this Ledger can see the list.")}</p>
          <Few items={data.log as any[]} word={t('requests')}>{(r: any, i: number) => <div key={i} className="row"><span className="grow wrap">{r.feature}{r.to && r.to !== 'Claude' ? ` · ${t('to {name}', { name: r.to })}` : ''}<small>{r.sent || t('Sent before Ledger began noting what a request carried.')}</small></span><small>{when(r.at)}</small></div>}</Few>
        </AiBox>
      </div>
    </Fold>
  );
}

/** Claude looks up logos for merchants the built-in list doesn't know. */
/** Whether Ledger may ask the icon services for shops' logos at all. On unless switched off. */
// Sensors Ledger can write to Home Assistant for automations. Each is off until switched on here.
function HaSensors() {
  const { data: v, reload } = useData<any>('/api/ha/sensors');
  const [err, setErr] = useState('');
  const [low, setLow] = useState<string | null>(null);
  if (!v?.offered) return null;
  const put = async (body: object) => { setErr(''); try { await api('/api/ha/sensors', { method: 'PUT', body }); forgetLoaded(); reload(); } catch (e: any) { setErr(e.message); } };
  const says = (s: any) => (s.state === null ? t('Not written yet') : s.state === 'on' ? t('Yes') : s.state === 'off' ? t('No') : s.state === 'unknown' ? (s.needs ? t('Nothing yet: it needs {what}', { what: s.needs }) : t('Nothing to go on yet')) : String(s.state));
  const row = (s: any) => (
    <label className="row check" key={s.id}><span className="grow wrap">{s.name}{s.figure ? <em className="tag">{t('shows a figure to every Home Assistant user')}</em> : null}
      <small>{s.hint} <code>{s.entity}</code>{s.on ? <> · {t('now:')} <b>{says(s)}</b></> : null}{s.error ? <span className="bad"> · {s.error}</span> : null}</small></span>
      <input type="checkbox" checked={s.on} onChange={(e) => put({ id: s.id, on: e.target.checked })} /></label>
  );
  const anyOn = v.sensors.some((s: any) => s.on);
  return (
    <section className="card ha-sensors">
      <div className="card-head"><h2>{t('Home Assistant sensors')}</h2>{anyOn && <span className="good">{t('On')}</span>}</div>
      <p className="sub first">{t("Let Home Assistant's automations and dashboards react to your Ledger.")} {withParts(t('Everything here is {bold}, one sensor at a time.'), { bold: <b>{t('off until you switch it on')}</b> })}</p>
      <p className="sub">{withParts(t('Whatever you switch on can be seen by {bold}, can be put on its dashboards, and is kept in its history.'), { bold: <b>{t('every Home Assistant login, not only administrators')}</b> })}</p>
      <Tuck q={t('Examples, and what each kind shows')}>{t('A phone notification the day before a bill, a light that turns amber when checking runs low, a line on a wall display. The first three sensors only say yes or no; the ones marked "shows a figure" put a number from your finances there. Ordinary users, guest logins and wall displays can all read them, even though only administrators can open Ledger itself. Ledger writes nothing else to Home Assistant.')}</Tuck>
      <h3 className="setup-sub">{t('Yes or no')}</h3>
      {v.sensors.filter((s: any) => !s.figure && s.entity.startsWith('binary_')).map(row)}
      <label className="field ha-low"><span>{t('"Running low" means checking forecast below')}</span>
        <input type="text" inputMode="decimal" value={low ?? String(v.low)} onChange={(e) => setLow(e.target.value)} onBlur={() => { if (low !== null && low !== String(v.low)) put({ low }); setLow(null); }} />
        <small>{t('Shared with the email alerts.')}</small></label>
      <h3 className="setup-sub">{t('Numbers')}</h3>
      {v.sensors.filter((s: any) => !s.entity.startsWith('binary_')).map(row)}
      {err && <p className="error" role="alert">{err}</p>}
      <Tuck q={t('Using them in Home Assistant')}>{t('Ledger refreshes them every five minutes. In Home Assistant they appear under Developer tools, States, and can be used in any automation as a trigger or condition. Switch one off and it reads "unavailable" until Home Assistant next restarts, then it is gone.')}</Tuck>
    </section>
  );
}

export function LogoFetch({ short = false }: { short?: boolean } = {}) {
  const { data: s, reload } = useData<any>('/api/settings');
  if (!s) return null;
  const on = s.logos_off !== '1';
  return (
    <div className="logo-fetch">
      <label className="row check">{short ? <span className="grow wrap">{t("Show shops' logos")}<small>{t("Ledger asks an icon service for each shop's logo, by its website name. Nothing about your household is sent.")}</small></span> : <span className="grow wrap">{t("Fetch shops' logos from the internet")}<small>{t("To show a logo, Ledger asks an icon service (Google's, then DuckDuckGo's) for the icon of that shop's website, once per shop. That tells the service which shops' sites were looked up, and nothing else. Off, shops show as a letter; logos already fetched stay.")}</small></span>}
        <input type="checkbox" checked={on} onChange={async (e) => { await api('/api/settings', { method: 'PUT', body: { logos_off: e.target.checked ? '0' : '1' } }); forgetLoaded(); reload(); }} /></label>
    </div>
  );
}

/**
 * "Sharper logos": a household's own free Logo.dev key (server/logos.js). With one, shops' logos come from
 * Logo.dev's database of proper company logos first. The key is theirs, is checked before it is kept, and is
 * never shown again. Without one nothing changes.
 */
function SharperLogos() {
  const { data: d, reload } = useData<{ hasKey: boolean; fromHost: boolean; refresh: { running: boolean; tried: number; better: number; total: number } }>('/api/logos/source');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  if (!d) return null;
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(''); setNote('');
    try {
      await api('/api/logos/key', { method: 'PUT', body: { key } });
      setKey(''); setNote(t('Saved. The logos Ledger already has are being replaced a few at a time; open the app again in a few minutes to see them.'));
      forgetLoaded(); reload();
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };
  const remove = async () => {
    setErr(''); setNote('');
    try { await api('/api/logos/key', { method: 'DELETE' }); setNote(t('Removed. The logos already fetched stay; new ones come from the free icon services again.')); reload(); } catch (e: any) { setErr(e.message); }
  };
  const credit = <small>{withParts(t('Logos provided by {link}.'), { link: <a href="https://logo.dev" target="_blank" rel="noopener noreferrer">Logo.dev</a> })}</small>;
  return (
    <AiBox title={t('Sharper logos')} state={d.fromHost || d.hasKey ? t('On') : t('Off')} go="sharper-logos">
      {d.fromHost ? (
        <p className="sub">{t("Already on for this copy: whoever hosts it has set it up, so shops' logos come from Logo.dev's database of company logos.")} {credit}</p>
      ) : d.hasKey ? (
        <>
          <p className="sub">{t("On. Shops' logos come from Logo.dev's database of proper company logos first, and from the free icon services only when it has none.")} {credit}</p>
          {d.refresh.running && <p className="sub" role="status">{t('Replacing the logos Ledger already has: {tried} of {total} checked so far.', { tried: d.refresh.tried, total: d.refresh.total })} <button type="button" className="link" onClick={reload}>{t('Check again')}</button></p>}
          {!d.refresh.running && d.refresh.tried > 0 && <p className="sub">{t("Last time, {better} of {tried} logos were replaced with Logo.dev's.", { better: d.refresh.better, tried: d.refresh.tried })}</p>}
          <p style={{ margin: 0 }}><button type="button" className="link" onClick={remove}>{t('Remove my Logo.dev key')}</button></p>
        </>
      ) : (
        <>
          <p className="sub">{t("Optional. Without it, a shop's logo is the small icon from its website. With a free Logo.dev account of your own, Ledger gets proper company logos instead, which look much cleaner.")}</p>
          <p className="guide-line"><GuideLink id="sharper-logos" /></p>
          <Reveal label={t('Set it up')}>
          <ol className="key-guide">
            <li>{withParts(t('{link} and make a free account. It asks a few questions first; choose the free {plan} plan.'), { link: <a className="button" href="https://www.logo.dev/" target="_blank" rel="noopener noreferrer">{t('Open Logo.dev')} ↗</a>, plan: <b>Community</b> })}</li>
            <li>{withParts(t('On its dashboard, copy the {key} (it starts with {start}). One is made for you already, so there is nothing to create. Not the secret key.'), { key: <b>CDN Publishable Key</b>, start: <code>pk_</code> })}</li>
            <li>{t('Paste it here.')}</li>
          </ol>
          <form onSubmit={save} noValidate className="token-form">
            <label className="field grow"><span>{t('Logo.dev publishable key')}</span><input type="text" value={key} autoComplete="off" spellCheck={false} placeholder="pk_…" onChange={(e) => { setKey(e.target.value.trim()); setErr(''); }} /></label>
            <button type="submit" className="primary" disabled={busy || key.length < 8}><Swap widest={[t('Checking…'), t('Save')]}>{busy ? t('Checking…') : t('Save')}</Swap></button>
          </form>
          <small>{t("What it sends: the website name of each shop (such as kroger.com) and your key, to Logo.dev. Nothing about your purchases or your household. Logo.dev's free plan asks that it be credited, which Ledger does here and in About.")}</small>
          </Reveal>
        </>
      )}
      {note && <p className="sub good" role="status">{note}</p>}
      {err && <p className="error" role="alert">{err}</p>}
    </AiBox>
  );
}

function LogoFinder() {
  const { data: f, reload } = useData('/api/logos/finder');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  if (!f) return null;
  const run = async () => {
    setBusy(true); setErr(''); setNote('');
    try {
      const r = (await api('/api/logos/finder/run', { method: 'POST' })).ran;
      setNote(r.checked ? [plural(r.checked, 'Checked {n} shop and found {found}.', 'Checked {n} shops and found {found}.', { found: plural(r.found, '{n} logo', '{n} logos') }), r.more ? t('There are more to check; press again or leave it to run by itself.') : '', t('Reload the page to see them.')].filter(Boolean).join(' ') : t('Every merchant has already been checked.'));
      reload();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <AiBox title={t('Logo finder')} state={f.on ? t('On') : t('Off')} go="logo-finder">
      {/* Why it is off comes first, before the controls it holds still; the row is dimmed as a whole. */}
      {f.logosOff && <small className="ai-box-note">{t('Off while shop logos are switched off.')}</small>}
      <label className={f.logosOff ? 'check check-off' : 'check'}>
        <input type="checkbox" checked={f.on} disabled={f.logosOff} onChange={async (e) => { await api('/api/logos/finder', { method: 'PUT', body: { on: e.target.checked } }); reload(); }} />
        <span>{t("Let the AI find logos for shops that don't have one")}</span>
      </label>
      {/* While held, nothing is going to happen, so no count is given. */}
      {!f.logosOff && <small className="ai-box-note">{!f.waiting ? t('{found} found so far.', { found: f.found }) : f.waiting >= 160 ? t('{found} found so far, {n} or more waiting to be checked.', { found: f.found, n: f.waiting }) : t('{found} found so far, {n} waiting to be checked.', { found: f.found, n: f.waiting })}</small>}
      <Tuck q={t('What it sends')}>{t("Every few hours the AI is sent the names of shops it hasn't seen (names only, no amounts or dates, and never payments to people) and asked which company each is. Each name is checked once.")}</Tuck>
      <div className="add-actions"><button disabled={busy || f.logosOff} onClick={run}>{busy ? t('Looking…') : t('Find logos now')}</button></div>
      {f.error && !err && <p className="error" role="alert">{t("The last automatic check didn't work.")} {f.error}</p>}
      {note && <p className="good" role="status">{note}</p>}
      {err && <p className="error" role="alert">{err}</p>}
    </AiBox>
  );
}

/** The summary email: who it's sent from, who gets it, and a look at this week's. */
function WeeklyEmail() {
  const { data: m, reload } = useData('/api/mail');
  const [user, setUser] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [adding, setAdding] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  if (!m) return null;
  const run = async (work: () => Promise<string>) => {
    setErr(''); setNote(''); setBusy(true);
    try { setNote(await work()); reload(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api('/api/mail', { method: 'PUT', body: { user: user ?? m.user, ...(password.trim() ? { password } : {}) } });
      const first = !m.hasPassword && !!password.trim();
      setPassword(''); setUser(null);
      return first ? t('Saved. Add who it goes to, then press "Send a test to me" to check it works.') : t('Saved.');
    });
  };
  // Each address is saved as soon as it's added or removed.
  const addAddress = (e: React.FormEvent) => {
    e.preventDefault();
    const a = adding.trim();
    if (!a) return setErr(t('Type an email address to add.'));
    if (m.to.some((x: string) => x.toLowerCase() === a.toLowerCase())) return setErr(t('{email} is already on the list.', { email: a }));
    run(async () => { await api('/api/mail', { method: 'PUT', body: { to: [...m.to, a] } }); setAdding(''); return t('{email} added.', { email: a }); });
  };
  const removeAddress = (a: string) => run(async () => {
    const s = await api('/api/mail', { method: 'PUT', body: { to: m.to.filter((x: string) => x !== a) } });
    return t('{email} removed.', { email: a }) + (m.on && !s.on ? ' ' + t('Nobody is left on the list, so the summary email is turned off.') : '');
  });
  const when = (ms: number) => new Date(ms).toLocaleString(locale(), { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return (
    <section className="card">
      <div className="card-head"><h2>{t('Summary email')}</h2>{m.on && <span className="good">{t('On')}</span>}</div>
      <p className="sub first">{t("A short summary on the days you choose: what's left before payday, the first bills due, recent spending and any budgets running over. It names your bills and paychecks with their amounts, but never account numbers, and the subject line has no figures.")}</p>
      <Tuck q={t('How it is sent')}>{t("It's sent from a Gmail account of yours, using an app password: 16 letters Google makes for Ledger alone. It isn't your normal Gmail password, and you can cancel it at Google whenever you like.")}</Tuck>
      <div className="ai-sent">
        <AiBox title={t('Sent from')} state={m.hasPassword && m.user ? m.user : t('Not set up yet')} go="mail-from">
          {!m.hasPassword && (
            <Reveal label={t('Set it up (about five minutes, once)')}>
        <div className="key-guide mail-guide">
          <small>{t('Setting it up takes about five minutes, once. Any Gmail account will do; the summary can still go to other addresses.')}</small>
          <ol>
            <li>{withParts(t("{bold} if it isn't on already. Google only makes app passwords for accounts that have it."), { bold: <b>{t('Turn on 2-Step Verification,')}</b> })} <a className="button" href="https://myaccount.google.com/signinoptions/twosv" target="_blank" rel="noreferrer">{t('Open 2-Step Verification')} ↗</a></li>
            <li><b>{t('Make the app password.')}</b> <a className="button" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">{t("Open Google's app passwords page")}</a> {t('Sign in if asked, type a name such as Ledger, and press Create.')}</li>
            <li>{withParts(t("{bold} Google shows. It shows them only once; the spaces don't matter."), { bold: <b>{t('Copy the 16 letters')}</b> })}</li>
            <li>{withParts(t('{bold} with the Gmail address they belong to, and press Save.'), { bold: <b>{t('Paste them below')}</b> })}</li>
            <li>{withParts(t('{bold} then press "Send a test to me" to see it arrive.'), { bold: <b>{t('Add who it goes to,')}</b> })}</li>
          </ol>
          <small>{t("If Google says app passwords aren't available for your account, 2-Step Verification is off, or the account is run by a school or employer that has switched them off. A personal Gmail account works.")}</small>
        </div>
            </Reveal>
          )}
          {m.hasPassword
            ? <Reveal label={t('Change the address or app password')}>
      <form onSubmit={save} noValidate className="token-form">
        <label className="field"><span>{t("Gmail address it's sent from")}</span>
          <input type="email" value={user ?? m.user} autoComplete="off" placeholder={t('Your Gmail address')} onChange={(e) => setUser(e.target.value)} />
        </label>
        <label className="field"><span>{m.hasPassword ? t('App password (saved; type to replace)') : t('App password')}</span>
          <input type="password" value={password} autoComplete="new-password" placeholder={m.hasPassword ? '••••••••••••••••' : t('16 letters from Google')} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button type="submit" disabled={busy}>{t('Save')}</button>
      </form>
                <div><button type="button" disabled={busy} onClick={() => run(async () => { await api('/api/mail/password', { method: 'DELETE' }); return t('App password removed and the summary email turned off.'); })}>{t('Remove app password')}</button></div>
              </Reveal>
            : <>
      <form onSubmit={save} noValidate className="token-form">
        <label className="field"><span>{t("Gmail address it's sent from")}</span>
          <input type="email" value={user ?? m.user} autoComplete="off" placeholder={t('Your Gmail address')} onChange={(e) => setUser(e.target.value)} />
        </label>
        <label className="field"><span>{m.hasPassword ? t('App password (saved; type to replace)') : t('App password')}</span>
          <input type="password" value={password} autoComplete="new-password" placeholder={m.hasPassword ? '••••••••••••••••' : t('16 letters from Google')} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button type="submit" disabled={busy}>{t('Save')}</button>
      </form>
              </>}
        </AiBox>
        <AiBox title={t('Sent to')} state={m.to.length ? plural(m.to.length, '{n} address', '{n} addresses') : t('Nobody yet')} go="mail-to">
      <div className="mail-to">
        <ul>
          {m.to.map((a: string) => (
            <li key={a}>
              <span>{a}</span>
              <button type="button" disabled={busy} onClick={() => removeAddress(a)} aria-label={t('Remove {email}', { email: a })}>
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </li>
          ))}
        </ul>
        <form onSubmit={addAddress} noValidate>
          <input type="email" value={adding} autoComplete="off" placeholder={t('Add an email address')} aria-label={t('Email address to add')} onChange={(e) => { setAdding(e.target.value); setErr(''); }} />
          <button type="submit" disabled={busy}>{t('Add')}</button>
        </form>
      </div>
        </AiBox>
        <AiBox title={t('When')} state={m.schedule} go="mail-when">
      <div className="mail-when">
        <div className="days" role="group" aria-label={t('Days to send')}>
          {Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'short' })).map((d, i) => {
            const on = m.days.includes(i);
            return (
              <button key={d} type="button" className={on ? 'on' : ''} aria-pressed={on} disabled={busy}
                onClick={() => run(async () => { await api('/api/mail', { method: 'PUT', body: { days: on ? m.days.filter((x: number) => x !== i) : [...m.days, i] } }); return ''; })}>{d}</button>
            );
          })}
        </div>
        <label className="field"><span>{t('At')}</span>
          <select value={m.hour} disabled={busy} onChange={(e) => run(async () => { await api('/api/mail', { method: 'PUT', body: { hour: Number(e.target.value) } }); return ''; })}>
            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{new Date(2023, 0, 1, h).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })}</option>)}
          </select>
        </label>
        <div className="quick">
          <button className="link" disabled={busy} onClick={() => run(async () => { await api('/api/mail', { method: 'PUT', body: { days: [1, 2, 3, 4, 5] } }); return ''; })}>{t('Weekdays')}</button>
          <button className="link" disabled={busy} onClick={() => run(async () => { await api('/api/mail', { method: 'PUT', body: { days: [0, 1, 2, 3, 4, 5, 6] } }); return ''; })}>{t('Every day')}</button>
          <button className="link" disabled={busy} onClick={() => run(async () => { await api('/api/mail', { method: 'PUT', body: { days: [0] } }); return ''; })}>{t('Sundays only')}</button>
        </div>
      </div>
        </AiBox>
      </div>
      <div className="add-actions mail-acts">
        <button className="primary" disabled={busy} onClick={() => run(async () => { setPreview(await api('/api/mail/preview')); return ''; })}>{t("Preview today's email")}</button>
        {m.hasPassword && m.user && <button disabled={busy} onClick={() => run(async () => t('Test sent to {email}. Tests go only to that address.', { email: (await api('/api/mail/test', { method: 'POST' })).sentTo }))}>{t('Send a test to me')}</button>}
        {m.on
          ? <button disabled={busy} onClick={() => run(async () => { await api('/api/mail', { method: 'PUT', body: { on: false } }); return t('Summary email turned off.'); })}>{t('Turn off')}</button>
          : <button disabled={busy} onClick={() => run(async () => { await api('/api/mail', { method: 'PUT', body: { on: true } }); return t('Summary email turned on.'); })}>{t('Turn on')}</button>}
      </div>
      {m.on && m.nextSend && <p className="sub">{t('Next one: {when}, to {who}.', { when: when(m.nextSend), who: m.to.reduce((all: string, x: string) => (all ? t('{list} and {last}', { list: all, last: x }) : x), '') })}{m.lastSent ? ' ' + t('Last sent {when}.', { when: when(m.lastSent) }) : ''}</p>}
      {m.lastError && <p className="error" role="alert">{t("The last email didn't go out.")} {m.lastError}</p>}
      {note && <p className="good" role="status">{note}</p>}
      {err && <p className="error" role="alert">{err}</p>}
      {preview && (
        <div className="mail-preview">
          <div className="sub"><b>{t('Subject:')}</b> {preview.subject} · <button className="link" onClick={() => setPreview(null)}>{t('Hide')}</button></div>
          <iframe title={t("Today's email")} sandbox="allow-same-origin" srcDoc={preview.html} onLoad={(e) => { const f = e.currentTarget; const h = f.contentDocument?.documentElement.scrollHeight; if (h) f.style.height = `${h}px`; }} />
        </div>
      )}
    </section>
  );
}

// The scene menu, in three labeled groups: the
// automatic choices, the four seasons, then the holidays in the order the year plays them, which is the order of
// the "Show these holidays" checklist. The order is fixed; it does not follow what a household has checked.
const SCENE_GROUPS: [string, [string, string][]][] = [
  [t('Automatic'), [['auto-seasons', t('The seasons, and the holidays you check')], ['auto', t('Only the holidays you check')]]],
  [t('Seasons'), [['spring', t('Spring')], ['summer', t('Summer')], ['autumn', t('Autumn')], ['winter', t('Winter')]]],
  [t('Holidays'), HOLIDAY_NAMES],
];
const SCENES: [string, string][] = SCENE_GROUPS.flatMap(([, list]) => list);
const blend = (colors: string[], angle = 135) => (colors.length === 1 ? colors[0] : `linear-gradient(${angle}deg, ${colors.join(', ')})`);

/** A row of color dots with "Automatic" first and a color picker last. */
function ColorChoice({ value, choices, auto, onChange, label }: { value: string; choices: string[]; auto: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className="dots" role="group" aria-label={label}>
      <button type="button" className={`dot auto ${value === '' ? 'on' : ''}`} aria-pressed={value === ''} onClick={() => onChange('')}>{auto}</button>
      {choices.map((c) => (
        <button key={c} type="button" className={`dot ${value.toLowerCase() === c ? 'on' : ''}`} style={{ background: c }} aria-pressed={value.toLowerCase() === c} aria-label={`${label}: ${c}`} onClick={() => onChange(c)} />
      ))}
      <label className="pick-color">
        <input type="color" value={value || choices[0]} aria-label={t('{label}: choose any color', { label })} onChange={(e) => onChange(e.target.value)} />
        {t('Any color')}
      </label>
    </div>
  );
}

// How the app looks on this device: backdrop, colors and typeface. Remembered on this device only.
/** This device's language. Kept on the device: each person in a household reads their own. */
function LanguageChoice() {
  const now = lang();
  return (
    <section className="card">
      <p className="sub first">{t("The language Ledger uses on this device. Until you choose one, it follows the device's language.")}</p>
      {/* In the open, since it says what stays as typed. */}
      <p className="sub">{t('Menus, buttons, dates and amounts follow the language you choose. Your categories, shops and notes stay as you typed them. Each device in your household keeps its own choice.')}</p>
      <div className="seg" role="group" aria-label={t('Language')} data-go="language-choice">
        {LANGS.map((l) => <button key={l.id} type="button" lang={l.locale} className={now === l.id ? 'on' : ''} aria-pressed={now === l.id} onClick={() => { if (l.id !== now) setLang(l.id); }}>{l.name}</button>)}
      </div>
      {/* iOS has its own language row for each app (the app's own words follow it, and so do these pages until a
          choice is made here). Its path differs by iOS version, so the sentence names no levels; the Mac's is left out. */}
      {inPhoneApp() && !inMacApp() && <p className="sub">{t('You can also choose it in the Settings app: find Ledger there, then Language.')}</p>}
      {/* Inside the apps, where TestFlight's own feedback is the way to send a screenshot. */}
      {(window as any).ledgerApp && now !== 'en' && <Tuck q={t('A word sounds wrong?')}>{t("Take a screenshot and send it with TestFlight's Share Beta Feedback.")}</Tuck>}
    </section>
  );
}

function Appearance() {
  const el = document.querySelector('seasonal-backdrop');
  const [look, setLook] = useState<Look>(readLook);
  const [size, setSize] = useState(readSize);
  const [motion, setMotion] = useState(el?.getAttribute('motion') !== 'off');
  const [cast, setCast] = useState(el?.getAttribute('characters') !== 'off');
  const [days, setDays] = useState(holidays);
  const phone = typeof matchMedia === 'function' && matchMedia('(max-width: 760px)').matches;
  const [fade, setFade] = useState(() => { try { return localStorage.getItem('ledger-page-fade') || '0.2'; } catch { return '0.2'; } });
  const keep = (key: string, value: string, attr: string) => {
    el?.setAttribute(attr, value);
    try { localStorage.setItem(key, value); } catch { /* private window: applies until reload */ }
  };
  const change = (c: Partial<Look>) => setLook(saveLook(c));
  // Whether the page is showing dark right now, to preview the colorways as they'll appear.
  // Redraw when the device itself switches between light and dark, so the choices shown keep up.
  const [, deviceFlipped] = useState(0);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-color-scheme: dark)'), on = () => deviceFlipped((n) => n + 1);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  const darkNow = look.scheme === 'dark' || (look.scheme === 'auto' && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches);
  const isScene = SCENES.some(([id]) => id === look.backdrop);
  const custom = look.backdrop === 'custom';
  // A photo of your own as the backdrop. The picture stays on this device (src/photo.ts).
  const [pic, setPic] = useState<PhotoMeta | null>(readPhotoMeta);
  const [picUrl, setPicUrl] = useState('');
  const [picBusy, setPicBusy] = useState(false);
  const [picErr, setPicErr] = useState('');
  useEffect(() => { let on = true; photoUrl().then((u) => { if (on) setPicUrl(u); }); return () => { on = false; }; }, [pic]);
  const photoOn = look.backdrop === 'photo' && !!pic;
  const pickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPicBusy(true); setPicErr('');
    try { setPic(await choosePhoto(file)); change({ backdrop: 'photo' }); }
    catch (x: any) { setPicErr(x?.message || t('That picture could not be kept on this device.')); }
    setPicBusy(false);
  };
  const tunePhoto = (c: Partial<PhotoMeta>) => { if (!pic) return; const next = { ...pic, ...c }; savePhotoMeta(next); setPic(next); change({}); };
  const dropPhoto = async () => { await removePhoto(); setPic(null); setPicUrl(''); if (look.backdrop === 'photo') change({ backdrop: 'none' }); };
  const setColor = (i: number, v: string) => change({ backdrop: 'custom', colors: look.colors.map((c, j) => (j === i ? v : c)) });
  const changed = JSON.stringify(look) !== JSON.stringify(STANDARD_LOOK);
  // What each folded part is set to, shown beside its title.
  const lookNote = [
    t('{font} typeface', { font: FONTS.find((f) => f.id === look.font)?.label ?? '' }),
    look.accent || look.ink ? t('your colors') : '',
    t('{seconds}-second page fade', { seconds: fade }),
  ].filter(Boolean).join(', ');
  const presetName = look.backdrop === 'none' ? (darkNow ? t('Onyx') : t('Ivory')) : COLORWAYS.find((w) => w.id === look.backdrop)?.label || '';
  // Light or dark belongs with each theme it applies to, so the same control is shown inside those folds.
  const lightDark = (auto = t('Automatic')) => (
    <div className="look-scheme" data-go="look-scheme">
      <span className="label">{t('Light or dark')}</span>
      <div className="dots" role="group" aria-label={t('Light or dark')}>
        {(['auto', 'light', 'dark'] as const).map((v) => (
          <button key={v} type="button" className={`dot auto ${look.scheme === v ? 'on' : ''}`} aria-pressed={look.scheme === v} onClick={() => change({ scheme: v })}>{v === 'auto' ? auto : v === 'light' ? t('Light') : t('Dark')}</button>
        ))}
      </div>
      {auto === t('Automatic') && <small>{t("Automatic follows this device's own setting.")}</small>}
    </div>
  );
  return (
    <>
    <section className="card" data-go="appearance">

      <Fold plain id="look-preset" title={t('Preset Color Theme')} startOpen={!!presetName} note={presetName ? t('{name}, in use', { name: presetName }) : t('Not in use')}>
      <div className="look-row" data-go="look-preset">
        <small>{t("Still backdrops: nothing moves. Onyx and Ivory are Ledger's plain dark and light looks.")}</small>
        <div className="swatches">
          {/* The app's plain look, with solid panels and no glass. */}
          {/* Both are always offered (it was one swatch named by the device's light or dark setting, so a
              phone in light mode never saw "Onyx": a family member, 2026-11-19). Choosing one sets light or dark too. */}
          <button type="button" className={`swatch ${look.backdrop === 'none' && darkNow ? 'on' : ''}`} aria-pressed={look.backdrop === 'none' && darkNow} onClick={() => change({ backdrop: 'none', scheme: 'dark' })}>
            <i style={{ background: 'linear-gradient(135deg, #0e0f13, #1c1e26)' }} />{t('Onyx')}
          </button>
          <button type="button" className={`swatch ${look.backdrop === 'none' && !darkNow ? 'on' : ''}`} aria-pressed={look.backdrop === 'none' && !darkNow} onClick={() => change({ backdrop: 'none', scheme: 'light' })}>
            <i style={{ background: 'linear-gradient(135deg, #f5f4f0, #ffffff)', boxShadow: 'inset 0 0 0 1px rgba(0,0,0,.18)' }} />{t('Ivory')}
          </button>
          {COLORWAYS.map((w) => (
            <button key={w.id} type="button" className={`swatch ${look.backdrop === w.id ? 'on' : ''}`} aria-pressed={look.backdrop === w.id} onClick={() => change({ backdrop: w.id })}>
              <i style={{ background: blend(darkNow ? w.dark : w.light) }} />{w.label}
            </button>
          ))}
        </div>
        {COLORWAYS.some((w) => w.id === look.backdrop) && lightDark()}
      </div>
      </Fold>

      <Fold plain id="look-custom" title={t('Custom Color Theme')} startOpen={custom} note={custom ? t('In use') : t('Not in use')}>
      <div className="look-row">
        <small>{t('One color for a solid backdrop, or up to four blended together. Light or dark text is chosen to suit them.')}</small>
        <div className="swatches">
          <button type="button" className={`swatch ${custom ? 'on' : ''}`} aria-pressed={custom} onClick={() => change({ backdrop: 'custom' })}>
            <i style={{ background: blend(look.colors, look.angle) }} />{t('Custom')}
          </button>
        </div>
        {custom && (
          <>
            <div className="custom-colors">
              {look.colors.map((c, i) => (
                <span className="stop" key={i}>
                  <input type="color" value={c} aria-label={t('Color {n}', { n: i + 1 })} onChange={(e) => setColor(i, e.target.value)} />
                  {look.colors.length > 1 && <button type="button" className="link" aria-label={t('Remove color {n}', { n: i + 1 })} onClick={() => change({ colors: look.colors.filter((_, j) => j !== i) })}>{t('Remove')}</button>}
                </span>
              ))}
              {look.colors.length < 4 && <button type="button" onClick={() => change({ colors: [...look.colors, look.colors.at(-1) as string] })}>{t('Add a color')}</button>}
              {look.colors.length > 1 && (
                <select value={look.angle} aria-label={t('Direction of the blend')} onChange={(e) => change({ angle: Number(e.target.value) })}>
                  <option value="160">{t('Corner to corner')}</option>
                  <option value="180">{t('Top to bottom')}</option>
                  <option value="90">{t('Left to right')}</option>
                  <option value="45">{t('Bottom left to top right')}</option>
                </select>
              )}
            </div>
            <div className="custom-preview" style={{ background: blend(look.colors, look.angle) }} aria-hidden="true" />
          </>
        )}
      </div>
      </Fold>

      <Fold plain id="look-scenes" title={t('Holiday and Season Themes')} startOpen={isScene} note={isScene ? t('{name}, in use', { name: SCENES.find(([id]) => id === look.backdrop)?.[1] ?? '' }) : t('Not in use')}>
      <div className="look-row" data-go="look-scenes">
        <small>{t('Moving scenes with falling leaves or snow and, on a computer, a holiday greeting. Automatic changes with the calendar.')}</small>
        <select value={isScene ? look.backdrop : ''} aria-label={t('Holiday and season themes')} onChange={(e) => e.target.value && change({ backdrop: e.target.value })}>
          {!isScene && <option value="">{t('Not in use: choose one')}</option>}
          {SCENE_GROUPS.map(([group, list]) => <optgroup key={group} label={group}>{list.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</optgroup>)}
        </select>
      </div>
      <div className="team-own scene-own" data-go="scene-own">
        <div className="team-own-head"><b>{t('Make the scenes your own')}</b></div>
        <small>{t('How scenes behave on this device, whichever one is showing.')}</small>
      <SceneState on={motion} set={(v) => { setMotion(v); keep('ledger-backdrop-motion', v ? 'on' : 'off', 'motion'); }} />
      <label className="row check">
        <span className="grow">{phone ? t('Holiday fireworks') : t('Holiday greeting and fireworks')}<small>{phone ? t("Behind the page on New Year's and the Fourth of July. The greeting appears on the computer only") : t('A greeting at the foot of the side menu on a holiday, such as "Merry Christmas"; fireworks stay behind the page')}</small></span>
        <input type="checkbox" checked={cast} onChange={(e) => { setCast(e.target.checked); try { localStorage.setItem('ledger-backdrop-characters', e.target.checked ? 'on' : 'off'); } catch { /* private window */ } el?.setAttribute('characters', !e.target.checked ? 'off' : 'fireworks'); dispatchEvent(new Event('ledger-greeting')); }} />
      </label>
        {isScene && lightDark()}
      <div className="holiday-list" data-go="holiday-list">
        <b>{t('Show these holidays')}</b>
        <small>{t("For everyone in this household. Automatic shows a holiday's scene and greeting only if it is checked here.")}</small>
        <div className="holiday-checks">
          {HOLIDAY_NAMES.map(([id, label]) => (
            <label key={id}><input type="checkbox" checked={days.split(' ').includes(id)} onChange={async (e) => {
              const next = HOLIDAY_NAMES.map(([h]) => h).filter((h) => (h === id ? e.target.checked : days.split(' ').includes(h)));
              try { const r = await api('/api/holidays', { method: 'PUT', body: { list: next } }); setHolidays(r.holidays); setDays(r.holidays); forgetLoaded(); applyLook(); } catch (x: any) { alert(x.message); }
            }} />{label}</label>
          ))}
        </div>
      </div>
      </div>
      </Fold>

      <Fold plain id="look-team" title={t('Team Themes')} startOpen={look.backdrop === 'team'} note={look.backdrop === 'team' && readTeam() ? t('{name}, in use', { name: readTeam()!.name || t('Your team') }) : readTeam() ? t('Not in use') : t('None chosen')}>
        <TeamLook inUse={look.backdrop === 'team'} use={() => change({ backdrop: 'team' })} standard={() => change(STANDARD_LOOK)} scheme={lightDark()} />
      </Fold>

      <Fold plain id="look-photo" title={t('Your Own Photo')} startOpen={photoOn} note={photoOn ? t('In use') : pic ? t('Not in use') : t('None chosen')}>
      <div className="look-row look-photo">
        <small>{t("Use a picture of your own as the backdrop. It is kept on this device only and is never sent to Ledger's server, so each phone or computer chooses its own. Ledger picks light or dark text, tints the cards and takes an accent color from the picture to suit it.")}</small>
        <div className="add-actions">
          <label className={`button primary ${picBusy ? 'busy' : ''}`}>{picBusy ? t('Preparing…') : pic ? t('Choose a different photo') : t('Choose a photo')}<input type="file" accept="image/*" disabled={picBusy} onChange={pickPhoto} hidden /></label>
          {pic && !photoOn && <button type="button" onClick={() => change({ backdrop: 'photo' })}>{t('Use it again')}</button>}
          {pic && <button type="button" onClick={dropPhoto}>{t('Remove the photo')}</button>}
        </div>
        {picErr && <p className="error" role="alert">{picErr}</p>}
        {pic && (
          <>
            {picUrl && !photoOn && <div className="photo-preview" style={{ backgroundImage: `url("${picUrl}")` }} aria-hidden="true" />}
            {picUrl && photoOn && <PhotoFrame url={picUrl} pic={pic} onChange={tunePhoto} scheme={(look.scheme || 'auto') as 'auto' | 'light' | 'dark'} />}
            {photoOn && (
              <div className="photo-tune">
                <label>{t('Dim the photo')}<input type="range" min="0" max="80" step="5" value={pic.dim} onChange={(e) => tunePhoto({ dim: Number(e.target.value) })} /><span>{pct(pic.dim / 100)}</span></label>
                <label>{t('Zoom in')}<input type="range" min="1" max="3" step="0.05" value={framing(pic).zoom} onChange={(e) => tunePhoto({ zoom: Number(e.target.value) })} /><span>{framing(pic).zoom === 1 ? t('Fit') : `${framing(pic).zoom.toFixed(1)}x`}</span></label>
                <label>{t('Blur it')}<input type="range" min="0" max="24" step="2" value={pic.blur} onChange={(e) => tunePhoto({ blur: Number(e.target.value) })} /><span>{pic.blur === 0 ? t('Sharp') : `${pic.blur}`}</span></label>
                <small>{t('More dimming makes words that sit straight on the picture easier to read. Light or dark text follows the picture unless you choose one here.')}</small>
              </div>
            )}
          </>
        )}
        {photoOn && lightDark(t('Suits the photo'))}
      </div>
      </Fold>

      <Fold plain id="look-colors" title={t('Text, Size and Accent')} note={lookNote}>
      <div className="look-row" data-go="look-general"><small>{t('These apply whichever theme is in use.')}</small></div>
      <div className="look-row">
        <span className="label">{t('Accent color')}</span>
        <small>{t('Used for buttons, links, highlights and chart lines. Automatic follows the backdrop.')}</small>
        <ColorChoice label={t('Accent color')} value={look.accent} choices={ACCENTS} auto={t('Automatic')} onChange={(v) => change({ accent: v })} />
      </div>

      <div className="look-row">
        <span className="label">{t('Text color')}</span>
        <small>{t('Automatic is near-white on dark and near-black on light. Smaller print uses a softer shade of the same color.')}</small>
        <ColorChoice label={t('Text color')} value={look.ink} choices={INKS} auto={t('Automatic')} onChange={(v) => change({ ink: v })} />
      </div>

      <div className="look-row">
        <span className="label">{t('Display size')}</span>
        <select value={size} aria-label={t('Display size')} onChange={(e) => { setSize(e.target.value); saveSize(e.target.value); }}>
          {SIZES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <span className="label">{t('Typeface')}</span>
        <select value={look.font} aria-label={t('Typeface')} onChange={(e) => change({ font: e.target.value })}>
          {FONTS.map((f) => <option key={f.id} value={f.id} style={{ fontFamily: f.stack || undefined }}>{f.label}</option>)}
        </select>
      </div>
      <div className="row">
        <span className="grow">{t('Fade between pages')}<small>{t('How long one page takes to fade into the next. Try each, then tap around the menu.')}</small></span>
        <select value={fade} aria-label={t('Fade between pages')} onChange={(e) => {
          setFade(e.target.value);
          document.documentElement.style.setProperty('--page-fade', `${e.target.value}s`);
          try { localStorage.setItem('ledger-page-fade', e.target.value); } catch { /* private window: applies until reload */ }
        }}>
          <option value="0.2">{t('Quick (0.2 seconds)')}</option>
          <option value="0.35">{t('Smooth (0.35 seconds)')}</option>
          <option value="0.5">{t('Slow (0.5 seconds)')}</option>
          <option value="0.8">{t('Very slow (0.8 seconds)')}</option>
        </select>
      </div>
      </Fold>
    </section>
    <p className="group-foot look-foot"><span>{t('Saved on this device only.')}</span>{changed && <button type="button" className="link" onClick={() => change(STANDARD_LOOK)}>{t('Back to the standard look')}</button>}</p>
    </>
  );
}

/** Phones that send their Apple Pay purchases here, and how to set one up. */
/**
 * Inside the iPhone app: let the app itself take the Shortcut's report (2026-11-29). The app keeps a
 * purchase made out of reach of home and sends it, with the time it happened, once Ledger answers
 * again; a report posted straight to this address is simply lost when the phone can't reach it.
 */
/** The section's name: inside the iPhone and iPad app it also switches on adding a purchase by asking Siri. */
const tapsForVoice = () => inPhoneApp() && !inMacApp();
const tapsTitle = () => tapsForVoice() ? t('Apple Pay and Siri') : t('Apple Pay purchases');
/** "this iPhone", "this iPad" or "this Mac" whole, since other languages bend "this" to the word after it. */
const thisDevice = () => { const d = deviceWord(); return d === 'Mac' ? t('this Mac') : d === 'iPad' ? t('this iPad') : t('this iPhone'); };
const ThisDevice = () => { const d = deviceWord(); return d === 'Mac' ? t('This Mac') : d === 'iPad' ? t('This iPad') : t('This iPhone'); };
// The parts of a purchase the bank left out, in words: "shop and amount".
const partsLeftOut = (missing: string[], shopName = false) => missing
  .map((m) => (m === 'merchant' ? (shopName && missing.length === 1 ? t('shop name') : t('shop')) : m === 'amount' ? t('amount') : m === 'card' ? t('card') : m))
  .reduce((all, x) => (all ? t('{list} and {last}', { list: all, last: x }) : x), '');

/** What this phone has learned from "Which card is this?": which account each Wallet card name means. Kept on the
 *  phone only (each person's card of the same name is a different account); Forget asks again next time. */
function KnownCards({ cards, accounts }: { cards: { card: string; id: string }[]; accounts: any[] }) {
  const [all, setAll] = useState(false);
  const name = (id: string) => accounts.find((a: any) => String(a.id) === id)?.name || t('an account no longer in Ledger');
  const shown = all ? cards : cards.slice(0, 4);
  return (
    <div className="tap-known" data-go="tap-known">
      <p className="sub">{t('Cards {device} knows', { device: thisDevice() })}</p>
      {shown.map((c) => (
        <div className="row" key={c.card}>
          <span className="grow wrap">{c.card} → {name(c.id)}</span>
          <button type="button" onClick={() => tellApp({ type: 'tap-forget-card', card: c.card })}>{t('Forget')}</button>
        </div>
      ))}
      {cards.length > 4 && !all && <button type="button" className="link" onClick={() => setAll(true)}>{t('Show all {n}', { n: cards.length })}</button>}
    </div>
  );
}

/** The card the first "Turn this on" opens on a device: the automation in Shortcuts comes first,
 *  with the film and a button into Shortcuts. The app hands a shortcuts: link to the Shortcuts app itself. */
function TapIntro({ close }: { close: () => void }) {
  return (
    <Modal title={t('One step in Shortcuts first')} onClose={close}>
      <div className="tap-intro">
        <p className="sub first">{t('To log each purchase when you tap to pay with Apple Pay, Ledger needs one automation in the Shortcuts app. It takes about two minutes, and you only do it once.')}</p>
        <div className="add-actions">
          <button type="button" className="primary" onClick={() => { close(); showGuide('apple-pay'); }}>▶ {t('Watch how to set it up (1:44)')}</button>
          <a className="button-link" href="shortcuts://" onClick={close}>{t('Open Shortcuts')}</a>
        </div>
        <p className="sub"><small>{t('Then tap to pay once with Apple Pay. Come back here to see whether it worked.')}</small></p>
      </div>
    </Modal>
  );
}

function AppTaps({ accounts, done }: { accounts: any[]; done: () => void }) {
  const [state, setState] = useState(appTaps());
  const [account, setAccount] = useState('');
  const [err, setErr] = useState('');
  const [intro, setIntro] = useState(false);
  useEffect(() => {
    const changed = () => setState(appTaps() ? { ...appTaps()! } : null);
    addEventListener('ledger-app-changed', changed);
    return () => removeEventListener('ledger-app-changed', changed);
  }, []);
  if (!inPhoneApp() || inMacApp() || !state) return null;
  const on = async () => {
    setErr('');
    try {
      const r = await api('/api/taps', { method: 'POST', body: { name: 'Ledger app on this phone', account_id: Number(account || accounts[0]?.id) } });
      tellApp({ type: 'tap-on', key: r.key, server: location.origin });
      // iPhone only: an iPad can't tap to pay in a shop, so there is no Wallet automation to make on it.
      if (deviceWord() === 'iPhone' && tapIntroDue(!!state.proven)) { tapIntroSeen(); setIntro(true); }
      done();
    } catch (x: any) { setErr(x.message); }
  };
  // What the app's last report says, and whether this phone's automation is proven (src/tapState.ts).
  const proven = !!state.proven;
  const { when, missing, leftOut, askedAmount, test, heard, whole, keptNow, label, ok } = tapState(state.last || '', state.held?.length ?? 0, proven);
  const steps = (
    <ol className="tap-app-steps">
      <li>{withParts(t('On this iPhone, open {shortcuts} and start a new automation: tap {plus} and choose an automation, as the film does, or tap {automation} at the bottom, then {plus}. (If you already have a Wallet automation, open it and skip to step 3.)'), { shortcuts: <b>{t('Shortcuts')}</b>, plus: <b>+</b>, automation: <b>{t('Automation')}</b> })}</li>
      <li>{withParts(t('Choose {wallet}, "When I tap a Wallet Card or Pass" (on an older iPhone it is called Transaction). Check the cards to report, leave every category checked, choose {run} and tap {next}, then {blank}.'), { wallet: <b>Wallet</b>, run: <b>{t('Run Immediately')}</b>, next: <b>{t('Next')}</b>, blank: <b>{t('New Blank Automation')}</b> })}</li>
      <li>{withParts(t('Search for {ledger} and add the action {record}. If the automation has a {url} step from before, remove it.'), { ledger: <b>Ledger</b>, record: <b>Record a Purchase</b>, url: <b>{t('Get Contents of URL')}</b> })}</li>
      <li>{withParts(t("Fill each of its three boxes from the payment itself: tap {merchant}, choose {transaction} (on some phones it's called Shortcut Input), then {merchant}. Do the same for {amount}, and for {card}. A filled box shows a small card icon and the detail's name; one still showing its own name, faded, is empty. Once filled, the amount shows as two parts, Amount and a currency such as USD: that's right, leave the currency as it is."), { merchant: <b>Merchant</b>, transaction: <b>{t('Transaction')}</b>, amount: <b>Amount</b>, card: <b>Card or Pass</b> })}</li>
      <li>{withParts(t('Tap {done}. After the next time you tap to pay with Apple Pay, this card says which of the three details arrived.'), { done: <b>{t('Done')}</b> })}</li>
    </ol>
  );
  const setUp = (
    <>
      <div className="add-actions"><button type="button" className={whole ? undefined : 'primary'} onClick={() => showGuide('apple-pay')}>▶ {t('Watch how to set it up (1:44)')}</button><a className="button-link" href="shortcuts://">{t('Open Shortcuts')}</a></div>
      <Reveal label={t('Prefer written steps?')}>{steps}</Reveal>
    </>
  );
  return (
    <div className="app-taps" data-go="app-taps">
      {intro && <TapIntro close={() => setIntro(false)} />}
      <AiBox title={ThisDevice()} state={!state.on ? t('Off') : <span className={`tap-state ${ok ? 'ok' : 'wait'}`}><i aria-hidden="true" />{label}</span>}>
        {!state.on ? (
          <>
            <p className="sub">{t("Add a purchase to Ledger each time you tap to pay with Apple Pay. If Ledger can't be reached, the app keeps them and sends them later.")}</p>
            <p className="sub">{t('Turning this on also lets you say "Hey Siri, add a purchase in Ledger."')}</p>
            <label className="field"><span>{t('Put purchases on')}</span>
              <select value={account || String(accounts[0]?.id ?? '')} onChange={(e) => setAccount(e.target.value)}>
                {accounts.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            <small>{t("when the card's name doesn't match an account")}</small></label>
            <div className="add-actions"><button type="button" className="primary" onClick={on}>{t('Turn this on')}</button></div>
          </>
        ) : whole ? (
          <>
            {keptNow && proven && <p className="sub">{t("Your bank didn't send this purchase's details. Add the amount below.")}</p>}
            {!keptNow && <p className="sub">{askedAmount ? t('Working. The last purchase ({when}) arrived without its amount; nothing is waiting now.', { when }) : missing.length ? t('Working. The last purchase ({when}) came without its {part}. Your bank left it out.', { when, part: partsLeftOut(missing, true) }) : t('Working. Last purchase arrived {when}, complete.', { when })}</p>}
            {state.pending > 0 && <p className="sub">{plural(state.pending, '{n} purchase is waiting. It goes to Ledger when the app next opens.', '{n} purchases are waiting. They go to Ledger when the app next opens.')}</p>}
            <Tuck q={t('Two things Wallet does')}>
              <p>{t("Wallet gives Ledger a card's name, not its last four digits. If two of your cards have the same name, Ledger asks which one paid the first time, then remembers it on {device}.", { device: thisDevice() })}</p>
              <p>{t('If a card is slow to send the payment details to Ledger, Ledger asks you to fill in the amount.')}</p>
            </Tuck>
            <Reveal label={t('Set it up again')}>{setUp}</Reveal>
          </>
        ) : heard ? (
          <>
            <p className="sub">{t('The last purchase ({when}) arrived without its {part}.', { when, part: partsLeftOut(missing) })}</p>
            <p className="sub over">{withParts(t('Fix: in your Shortcuts automation, fill {boxes} from {transaction}.', { boxes: missing.map((m: string) => m === 'card' ? 'Card or Pass' : m[0].toUpperCase() + m.slice(1)).reduce((all: string, x: string) => (all ? t('{list} and {last}', { list: all, last: x }) : x), '') }), { transaction: <b>{t('Transaction')}</b> })}</p>
            {setUp}
          </>
        ) : (
          <>
            {test
              ? <><p className="sub">{t('A test from Shortcuts reached Ledger ({when}). Now tap to pay once with Apple Pay to finish.', { when })}</p>
                <Tuck q={t('If that was a real purchase')}>{withParts(t("Then the three boxes in the automation aren't filled from {transaction} yet. The written steps below show how."), { transaction: <b>{t('Transaction')}</b> })}</Tuck></>
              : <p className="sub">{t('One more step: set up the automation in Shortcuts, then tap to pay once with Apple Pay to test it.')}</p>}
            {setUp}
          </>
        )}
        {!!state.held?.length && (() => {
          // Waiting for an amount, or for "Which card is this?" (two accounts fit the card's name).
          const n = state.held!.length, cards = state.held!.filter((h) => h.choices?.length).length;
          const what = cards === n ? 'card' : cards ? 'answer' : 'amount';
          return (
            <div className="held-line" data-go="held-line">
              <p className="sub">{what === 'card' ? plural(n, '{n} purchase is waiting for its card.', '{n} purchases are waiting for their card.') : what === 'answer' ? plural(n, '{n} purchase is waiting for your answer.', '{n} purchases are waiting for your answer.') : plural(n, '{n} purchase is waiting for its amount.', '{n} purchases are waiting for their amount.')}{!state.on && ' ' + t('Turn this on to add them.')}</p>
              <div className="add-actions"><button type="button" className="primary" onClick={() => dispatchEvent(new Event('ledger-held'))}>{cards === n ? t('Choose the card') : cards ? t('Answer') : state.held![0].merchant ? t('Add the amount') : t('Add the details')}</button></div>
            </div>
          );
        })()}
        {state.on && !!state.cards?.length && <KnownCards cards={state.cards} accounts={accounts} />}
        {state.on && <div className="add-actions tap-off"><button type="button" onClick={async () => { if (state.pending > 0 && !(await sure(plural(state.pending, "Turn this off? {n} waiting purchase won't be sent.", "Turn this off? {n} waiting purchases won't be sent.")))) return; tellApp({ type: 'tap-off' }); }}>{t('Turn this off')}</button></div>}
        {state.on && <p className="sub tap-try"><small>{t('Try: "Hey Siri, add a purchase in Ledger."')}</small></p>}
        {err && <p className="error" role="alert">{err}</p>}
      </AiBox>
    </div>
  );
}

function ApplePay() {
  const { data, reload } = useData<any>('/api/taps');
  const [name, setName] = useState('');
  const [account, setAccount] = useState('');
  const [made, setMade] = useState<{ key: string; name: string } | null>(null);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');
  if (!data) return null;
  const address = `${location.origin}/api/tap`;
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const r = await api('/api/taps', { method: 'POST', body: { name, account_id: Number(account || data.accounts[0]?.id) } });
      setMade({ key: r.key, name: name.trim() }); setName(''); reload();
    } catch (x: any) { setErr(x.message); }
  };
  const copy = async (what: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(what); } catch { setCopied(''); } };
  const when = (ms: number) => new Date(ms).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return (
    <section className="card">
      <div className="card-head"><h2 className="sf-title"><TapMark />{tapsTitle()}</h2></div>
      <p className="sub first">
        {tapsForVoice() ? t('Ledger can add each purchase the moment you tap to pay with Apple Pay, or when you ask Siri.') : t('Your iPhone can tell Ledger about each purchase the moment you tap to pay with Wallet.')}
      </p>
      <Tuck q={t('How it works')}>{t("Each phone gets its own key. A key can add a purchase and nothing else: it can't read your data or sign in. With the Ledger app on the phone, the app takes the report and keeps it if home can't be reached at that moment; without the app, the phone reports straight to this address.")}</Tuck>
      {data.keys.length > 0 && (
        <div>
          {data.keys.map((k: any) => (
            <div className="row" key={k.id}>
              <span className="grow wrap">{k.name}<small>{t('Purchases go to {account} unless the card says otherwise', { account: k.account ?? t('an account that no longer exists') })} · {k.last_used ? t('last used {when}, {n} so far', { when: when(k.last_used), n: k.uses }) : t('not used yet')}</small></span>
              <button onClick={async () => { await api(`/api/taps/${k.id}`, { method: 'DELETE' }); if (made?.name === k.name) setMade(null); reload(); }}>{t('Remove')}</button>
            </div>
          ))}
        </div>
      )}
      {data.keys.length > 0 && (
        <div className="tap-recent">
          <div className="group-head"><span>{t('What your phones have sent lately')}</span></div>
          {(data.recent ?? []).length === 0 && <p className="sub">{t('Nothing has arrived since this list began on November 18, 2026.')}</p>}
          {(data.recent ?? []).map((r: any, i: number) => (
            <div className="row" key={i}>
              <span className="grow wrap">{r.merchant || (r.outcome === 'wrong key' ? t("A report with a key Ledger doesn't know") : t('A report with nothing in it'))}
                <small>{when(r.at)} · {r.outcome === 'recorded' ? t('added to {account}', { account: r.detail }) : r.outcome === 'already recorded' ? t('already recorded, so not added twice') : r.detail || r.outcome}{r.phone ? ` · ${r.phone}` : ''}</small></span>
              {r.amount != null && <span className="num">{cents(Number(r.amount))}</span>}
            </div>
          ))}
          <Tuck q={t('If a purchase is missing from this list')}>{t("If a purchase isn't listed here, the phone's report never reached Ledger: the automation didn't run for that payment, the phone couldn't reach your home server at that moment, or Ledger was restarting for an update (last restart {when}). Add it with the + button; the bank's entry will still replace it.", { when: when(data.startedAt) })}</Tuck>
        </div>
      )}
      <AppTaps accounts={data.accounts} done={reload} />
      {siriHere() && <SiriList />}
      {(() => { const form = (<form onSubmit={add} noValidate className="token-form">
        <label className="field"><span>{t('Name for the phone')}</span>
          <input type="text" value={name} placeholder={t("Sam's iPhone")} onChange={(e) => { setName(e.target.value); setErr(''); }} />
        </label>
        <label className="field"><span>{t('Its purchases usually go on')}</span>
          <select value={account || String(data.accounts[0]?.id ?? '')} onChange={(e) => setAccount(e.target.value)}>
            {data.accounts.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <button type="submit" className={inPhoneApp() && !inMacApp() ? undefined : 'primary'}>{t('Add a phone')}</button>
      </form>);
        return inPhoneApp() && !inMacApp() ? <Reveal label={t("Add a phone that doesn't have the Ledger app")}>{form}</Reveal> : form; })()}
      {err && <p className="error" role="alert">{err}</p>}
      {made && (
        <div className="tap-steps">
          <p><b>{t('Key for {name}.', { name: made.name })}</b> {t("It's shown this once, so finish these steps on that phone now. If you lose it, remove the phone above and add it again.")}</p>
          <div className="tap-copy"><code>{made.key}</code><button type="button" onClick={() => copy('key', made.key)}><Swap>{copied === 'key' ? t('Copied') : t('Copy key')}</Swap></button></div>
          <div className="tap-copy"><code>{address}</code><button type="button" onClick={() => copy('address', address)}><Swap>{copied === 'address' ? t('Copied') : t('Copy address')}</Swap></button></div>
          <ol>
            <li>{withParts(t('On the iPhone, open {shortcuts}, tap {automation} at the bottom, then {plus}.'), { shortcuts: <b>{t('Shortcuts')}</b>, automation: <b>{t('Automation')}</b>, plus: <b>+</b> })}</li>
            <li>{withParts(t('Choose {wallet}, "When I tap a Wallet Card or Pass" (on an older iPhone it is called Transaction). Check the cards to report (Apple Card, and your debit card if you like), leave every category checked, choose {run} and tap {next}.'), { wallet: <b>Wallet</b>, run: <b>{t('Run Immediately')}</b>, next: <b>{t('Next')}</b> })}</li>
            <li>{withParts(t('Tap {blank}, then search for and add the action {url}. Be careful: there is a similar one called "Get Component of URL", which is the wrong one. The right one has a green icon and offers a Method setting.'), { blank: <b>{t('New Blank Automation')}</b>, url: <b>{t('Get Contents of URL')}</b> })}</li>
            <li>{withParts(t('In the URL box, paste the address above. Tap the arrow to show more, and set {method} to {post} and {body} to {json}.'), { method: <b>{t('Method')}</b>, post: <b>POST</b>, body: <b>{t('Request Body')}</b>, json: <b>JSON</b> })}</li>
            <li>{t('Add four text fields to the body:')}
              <ul>
                <li><code>key</code>: {t('paste the key above')}</li>
                <li><code>merchant</code>: {withParts(t("tap the box, choose {transaction} (on some phones it's called Shortcut Input), then {merchant}"), { transaction: <b>{t('Transaction')}</b>, merchant: <b>Merchant</b> })}</li>
                <li><code>amount</code>: {withParts(t('{transaction}, then {detail}'), { transaction: <b>{t('Transaction')}</b>, detail: <b>Amount</b> })}</li>
                <li><code>card</code>: {withParts(t('{transaction}, then {detail}'), { transaction: <b>{t('Transaction')}</b>, detail: <b>Card or Pass</b> })}</li>
              </ul>
            </li>
            <li>{withParts(t('Tap {done}. The next time that phone pays with one of those cards, the purchase appears in Transactions.'), { done: <b>{t('Done')}</b> })}</li>
          </ol>
          <p className="sub">{t("The phone has to be able to reach this address when it pays: on your home Wi-Fi, or anywhere with Tailscale on. A purchase made out of reach isn't sent, and is picked up later from the card's monthly export.")}</p>
        </div>
      )}
    </section>
  );
}

export default function Connections({ onChanged }: { onChanged: () => void }) {
  const { data: s, error, reload } = useData('/api/simplefin');
  const { data: auth, reload: reloadAuth } = useData('/api/auth/status');
  const taxesOn = useTaxes();
  // The sections that are simply on or off carry a switch on their row; each still has the same switch inside.
  const { data: mailSt, reload: reloadMail } = useData<any>('/api/mail');
  const { data: alertSt, reload: reloadAlerts } = useData<any>('/api/alerts');
  const { data: tipSt, reload: reloadTips } = useData<any>('/api/highlight');
  const { data: stmtSt, reload: reloadStmt } = useData<{ on?: boolean }>('/api/statements/remind');
  const { data: aiRow } = useData<any>('/api/ai');
  const { data: recapSt } = useData<any>('/api/recap/settings');
  const { data: allowSt, reload: reloadAllow } = useData<any>('/api/allowance');
  const flip = (path: string, body: any, then: () => void) => async () => {
    try { await api(path, { method: 'PUT', body }); } catch (e: any) { alert(e.message); }
    then(); window.dispatchEvent(new Event('ledger-refresh'));
  };
  const mailReady = !!(mailSt?.hasPassword && mailSt?.user && mailSt?.to?.length);
  const gig = useGig();
  const { data: family } = useData('/api/family');
  const { data: repoStats } = useData<any>('/api/repo');
  const { data: flyStats } = useData<any>('/api/fly');
  const { data: update } = useData<any>('/api/update');
  const { data: phoneKeys } = useData<any>('/api/glance/keys');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [errQuiet, setErrQuiet] = useState(false);   // the error is today's checks used up: not a failure
  if (error) return <p className="error">{error}</p>;
  if (!s || !auth) return null;

  const refresh = () => { reload(); reloadAuth(); onChanged(); };
  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setErr('');
    try { await fn(); } catch (e: any) { setErr(e.message); setErrQuiet(!!e.limit); }
    setBusy('');
    refresh();
  };
  const connect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return setErr(t('Paste your SimpleFIN setup token.'));
    run(t('Connecting and reading your accounts…'), async () => {
      try { await api('/api/simplefin/connect', { method: 'POST', body: { token } }); }
      catch (e) {
        // The token can be taken and only the first reading fail (a bank still to sign in to at SimpleFIN): the
        // connection is kept, and the section below says so instead of an error beside a token that won't work twice.
        const now = await api<any>('/api/simplefin').catch(() => null);
        if (!now?.connected) throw e;
      }
      setToken('');
    });
  };
  // Signing out. On a copy that opens with the web address's sign-in alone, leaving Ledger isn't enough: the
  // Google or email check is still passed, so Ledger would let the device straight back in. So that check is
  // signed out of too, at Cloudflare's own sign-out address for this site.
  const signOut = async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* signed out already */ }
    forgetLoaded();
    if (auth?.access?.login && auth.access.email) { location.href = '/cdn-cgi/access/logout'; return; }
    refresh();
  };
  // Nothing protects this copy yet: no Ledger password and no sign-in at the web address either.
  const needsPassword = !s.passwordSet && !s.locked && s.networkOpen;
  const r = s.lastResult;

  const showPhoneApp = !auth.demo && !!(inPhoneApp() || phoneKeys?.keys?.length);
  const showApplePay = !auth.canErase && !auth.ingress;
  const signIn = (
    <>
      {/* Once a password is set it is one row that opens, like every other section; until then the form shows. */}
      {s.passwordSet ? (
        <Fold id="password" go="password" title={t('Password')} note={t('On. Change it, sign out, or give another adult a sign-in')}>
            <p className="sub first">{t('Ledger asks for your password on each new device or browser, then keeps that device signed in for as long as you keep using it (it signs out after 90 days without a visit).')}</p>
            <div className="add-actions" style={{ flexWrap: 'wrap' }}>
              <button onClick={signOut}>{t('Sign out on this device')}</button>
              <PasswordTools />
            </div>
            {auth.access && <AccessChoice auth={auth} onChanged={refresh} />}
            <People />
        </Fold>
      ) : (
      <section className="card" data-go="password">
        <div className="card-head"><h2>{t('Password')}</h2></div>
        {auth.access?.login ? (
          <>
            <p className="sub first">{t('You open this copy with the sign-in at its web address (Google, or a code sent to your email). There is no Ledger password.')}</p>
            <div className="add-actions" style={{ flexWrap: 'wrap' }}>
              <button onClick={signOut}>{t('Sign out on this device')}</button>
              <button className="link" onClick={() => run('', async () => { const r = await api('/api/auth/signout-others', { method: 'POST' }); alert(r.signedOut ? plural(r.signedOut, 'Signed out {n} other device.', 'Signed out {n} other devices.') : t('No other devices were signed in.')); })}>{t('Sign out my other devices')}</button>
            </div>
            <small>{t('Signing out here also signs this device out of the Google or email check, so the next visit asks for it again.')}</small>
            <p className="sub" style={{ marginTop: 14 }}>{t("Add a Ledger password as a spare key. It is your way back in if the sign-in at the web address ever can't be confirmed, and it lets you give each adult a sign-in of their own:")}</p>
            <PasswordForm mode="setup" onDone={refresh} />
          </>
        ) : auth.ingress ? (
          <>
            <p className="sub first">{t('Home Assistant signs you in, so Ledger needs no password of its own here. Add one only if you also want to open Ledger outside Home Assistant, at its own address: that address stays closed until a password is set.')}</p>
            <PasswordForm mode="setup" onDone={refresh} />
          </>
        ) : (window as any).ledgerApp?.icloud ? (
          // A Ledger kept inside the iPhone, iPad or Mac app: nothing but the app can reach it, and the app's own lock guards it.
          <p className="sub first">{t("This Ledger is kept inside the app on {device}, and only the app can open it, so it needs no password of its own. The app's lock ({lock}) is what guards it: Settings, \"App Preferences\".", { device: thisDevice(), lock: inMacApp() ? t("Touch ID or your Mac's password") : t('Face ID or your passcode') })}</p>
        ) : auth.thisMac ? (
          <>
            <p className="sub first">
              {s.networkOpen
                ? t('Other devices on your Wi-Fi can open Ledger right now. Set a password before connecting your bank, so only you can see it.')
                : t('Only this computer can open Ledger right now. A password is needed before you open it to your phone.')}
            </p>
            <PasswordForm mode="setup" onDone={refresh} />
            <small>{t("Ledger can't email you a reset: if you forget it, the password is cleared with one command on the computer that runs Ledger (the project's README has it, under \"If you forget the password\"). Save it in your password manager.")}</small>
          </>
        ) : (
          <p className="sub first">{auth.demo ? t('Passwords are switched off in the demo, so nobody can lock it. On your own Ledger this is where you set one, add a sign-in for each person, and add Face ID or a fingerprint.') : t('No password is set yet. Open Ledger on the computer that runs it, or on a device on the same home network, to create one.')}</p>
        )}
      </section>
      )}
      {s.passwordSet && <Fold id="passkeys" go="passkeys" title={t('Passkeys')} note={t('Sign in with Face ID, Touch ID or your device PIN')}><div className="in-fold"><Passkeys /></div></Fold>}
    </>
  );

  return (
    <div className="stack narrow">
      <NeedsBox banks={s.banks || []} />
      <SettingsSearch />
      {/* How the app looks is a different kind of setting from the connections below, so it sits at the top beside the password. */}
      {/* The groups run in the order of setting Ledger up, then everyday changes, then what is rarely touched.
          Until a password is set, signing in comes first, because nothing below it can be reached without one. */}
      {!s.passwordSet && <h3 className="group-title">{t('Sign-in and security')}</h3>}
      {!s.passwordSet && signIn}

      <h3 className="group-title">{t('Banks and accounts')}</h3>
      <Fold id="bank" title={<span className="sf-title"><img src={at('/logos/simplefin.png')} alt="" />SimpleFIN Sync</span>} note={s.connected ? (s.lastError ? t('Connected, but the last sync failed') : r ? t('Connected. Last synced {when}', { when: ago(r.at) }) : t('Connected. Not synced yet')) : t('For your banks. Paste your setup token here')} startOpen={!s.connected}>
      <div className="in-fold">
      <section className="card">
        <div className="card-head"><h2 className="sf-title"><img src={at('/logos/simplefin.png')} alt="" />SimpleFIN Sync</h2>{s.connected && <span className="good">{t('Connected')}</span>}</div>
        {!s.connected ? (
          <>
            <p className="guide-line"><GuideLink id="bank" /></p>
            <p className="sub first">{t('Ledger reads your banks through SimpleFIN Bridge, a separate service ($1.50 a month or $15 a year, paid to them) for banks, cards and loans in the U.S. and Canada. Your bank passwords go to SimpleFIN, never to Ledger.')} <a href="https://beta-bridge.simplefin.org/search-institutions" target="_blank" rel="noreferrer">{t('See if your bank is supported')} ↗</a></p>
            <Tuck q={t('Good to know before you sign up')}>
              {t("It is optional: without it you can still add purchases yourself or import files from your bank. SimpleFIN visits each bank about once a day, so balances and new purchases can be up to 24 hours behind your bank's own app; Ledger shows when the bank's figures were last updated, and anything you add yourself counts straight away.")}
              {s.sampleData ? ' ' + t('Your first sync replaces the sample data with your real accounts; your categories, budgets, and tax settings stay.') : ''}
            </Tuck>
            <div className="key-guide">
              <ol>
                <li><b>{t('Open SimpleFIN and make an account.')}</b> <a className="button" href="https://bridge.simplefin.org/" target="_blank" rel="noreferrer">{t('Open SimpleFIN')} ↗</a></li>
                <li><b>{t('Connect your banks there.')}</b> {t("You sign in to each bank on SimpleFIN's site, not here.")}</li>
                <li>{withParts(t('{bold} for a new app, and copy it. It is one long line of letters and numbers, and it works once.'), { bold: <b>{t('Still in SimpleFIN, make a setup token')}</b> })}</li>
                <li>{withParts(t('{bold}, marked "SimpleFIN setup token", then press Connect.'), { bold: <b>{t('Come back here and paste it into the box below')}</b> })}</li>
              </ol>
            </div>
            {needsPassword ? (
              <p className="advice">{t('Set a password in the box above first. The box for your SimpleFIN setup token appears here once you have.')}</p>
            ) : (
              <form onSubmit={connect} noValidate className="token-form" data-go="bank-token">
                <label className="field"><span>{t('SimpleFIN setup token')}</span>
                  <input type="text" value={token} autoComplete="off" spellCheck={false} placeholder={t('Paste the long token from SimpleFIN here')} disabled={!!busy} onChange={(e) => { setToken(e.target.value); setErr(''); }} />
                </label>
                <button type="submit" className="primary" disabled={!!busy}>{t('Connect')}</button>
              </form>
            )}
          </>
        ) : (
          <>
            <p className="sub first">
              {r ? t('Last synced {when}: {found} across {accounts}.', { when: ago(r.at), found: plural(r.added, '{n} new transaction', '{n} new transactions'), accounts: plural(r.accounts, '{n} account', '{n} accounts') }) : t('Not synced yet.')}{' '}
              {s.asks ? t("Ledger checks for new figures every few hours while it's running, up to {most} times a day ({all} so far today).", { most: s.asks.most, all: s.asks.all }) : t("Ledger checks by itself every few hours while it's running.")}
            </p>
            <div className="add-actions">
              <button className="primary" disabled={!!busy} onClick={() => run(t('Syncing…'), () => api('/api/simplefin/sync', { method: 'POST' }))}>{t('Sync now')}</button>
              <button disabled={!!busy} onClick={async () => (await sure(t('Disconnect SimpleFIN? Your accounts and transactions stay, but they stop updating.'))) && run('', () => api('/api/simplefin/disconnect', { method: 'POST' }))}>{t('Disconnect')}</button>
            </div>
          </>
        )}
        {s.asks && <Tuck q={t('Why only 12?')}><p>{t('SimpleFIN asks apps to check no more than 24 times a day, and can switch off one that checks too often. A household can have two Ledgers on one SimpleFIN connection, so each keeps to half.')}</p></Tuck>}
        {busy && <p className="sub" role="status">{busy}</p>}
        {/* Today's checks used up is not a failure: said quietly, not in red. */}
        {err && (errQuiet ? <p className="sub" role="status">{err}</p> : <p className="error" role="alert">{err}</p>)}
        {!err && s.lastError && (s.connected && !r ? (
          // Connected, but nothing read yet: amber like setup's, with the same way to use a different token (2026-12-06).
          <div role="status">
            <p className="sub over">{withParts(t("{bold} but the first reading didn't work."), { bold: <b>{t('Connected,')}</b> })}</p>
            <p className="fine">{bankFailWords(s.lastError)}</p>
            <p className="sub"><button type="button" className="link" disabled={!!busy} onClick={async () => (await sure(t("Remove this connection so you can paste a different token? Your SimpleFIN account isn't changed."), { yes: t('Remove it') })) && run('', () => api('/api/simplefin/disconnect', { method: 'POST' }))}>{t('Used the wrong token? Paste a different one')}</button></p>
          </div>
        ) : <p className="error">{t('The last automatic sync failed: {error}', { error: s.lastError })}</p>)}
        {s.limitNote && Date.now() - s.limitNote.at < 14 * 86400000 && (
          <div className="advice advice-warn">
            <p><b>{t('Warning from SimpleFIN')} · {new Date(s.limitNote.at).toLocaleString(deviceLocale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</b></p>
            <p>{s.limitNote.text}</p>
          </div>
        )}
        {r?.messages?.length > 0 && (
          <div className="advice">
            <p><b>{t('Messages from SimpleFIN')}</b></p>
            {r.messages.map((m: string) => <p key={m}>{m}</p>)}
          </div>
        )}
      </section>
      </div>
      </Fold>
      {s.accounts.length > 0 && (
        <Fold id="accounts" title={t('Synced accounts')} note={(s.banks || []).some((b: any) => b.state !== 'ok') ? t('A bank needs your attention') : plural(s.accounts.length, '{n} account, all up to date', '{n} accounts, all up to date')}>
        <SyncedAccounts accounts={s.accounts} banks={s.banks || []} left={s.left || []} onChanged={refresh} />
        </Fold>
      )}

      {needsPassword ? null : <Fold id="import" title={t('Import a file')} note={t("For accounts the bank connection can't reach, such as Apple Card")}><ImportFile sampleData={s.sampleData} onDone={refresh} /></Fold>}

      <SharingRows />

      {needsPassword ? null : <h3 className="group-title">{t('Income')}</h3>}
      {needsPassword ? null : <Fold id="paydays" title={t('Paydays')} note={t('When each paycheck arrives and how much it is')}><Paydays /></Fold>}
      {needsPassword ? null : <Fold id="gig" title={t('Side gig')} note={gig.on ? t('{name}: income with no tax taken out', { name: gig.name }) : t('Income with no tax taken out, such as tutoring or deliveries')}><SideGig /></Fold>}
      {needsPassword || !gig.classes ? null : <Fold id="vipkid" title={t('{name} class calendar', { name: gig.name })} note={t("Reads your classes to work out each Friday's pay")}><VipkidCalendar /></Fold>}

      {needsPassword ? null : <h3 className="group-title">{t('Budget and features')}</h3>}
      {needsPassword ? null : <Fold id="currency" title={t('Currency')} note={t('Amounts are written in {code}', { code: currencyCode() })}><CurrencySettings /></Fold>}
      {needsPassword ? null : <Fold id="budget-month" title={t('Budget month')} note={t('Starts on {day}', { day: budgetDayWords(budgetStartDay()) })}><BudgetMonth /></Fold>}
      {needsPassword ? null : <Fold id="taxes-on" title={t('Tax section')} note={taxesOn ? t('An estimate of US federal and state income tax') : t('Switched off')} toggle={{ on: taxesOn, label: t('Tax section'), set: (on) => { setTaxes(on); } }}>
        <section className="card">
          <div className="card-head"><h2>{t('Tax section')}</h2>{taxesOn && <span className="good">{t('On')}</span>}</div>
          <p className="sub first">{t('The Taxes page estimates United States federal and state income tax.')}</p>
          <Tuck q={t('What switching it off does')}>{t('If you live somewhere else it has nothing useful to say. Switched off, it leaves the menu, and Ledger stops holding money back for tax in the forecast, asking for pay stubs and sending the January tax pack. Nothing you entered is lost, and you can switch it back on here.')}</Tuck>
          <label className="row check"><span className="grow">{t('Use the tax section')}</span><input type="checkbox" checked={taxesOn} onChange={(e) => setTaxes(e.target.checked)} /></label>
        </section>
      </Fold>}
      {needsPassword ? null : <Fold id="allowance" title={t('Allowances')} note={t('A notebook of what you hold for each child')} toggle={allowSt ? { on: !!allowSt.on, label: t('Allowances'), set: (on) => { flip('/api/allowance', { on }, reloadAllow)(); } } : undefined}><AllowanceSwitch /></Fold>}
      {needsPassword ? null : <Fold id="rules" title={t('What Ledger has learned')} note={t('Rules for filing purchases and claiming them for tax')}><Rules /></Fold>}

      {needsPassword ? null : <h3 className="group-title">{t('Notifications')}</h3>}
      {needsPassword ? null : <DeviceNotify />}
      {needsPassword ? null : <Fold id="alerts" title={t('Email alerts')} note={t('Emails when checking runs low, a bill is due, a budget tips over or a bank connection drops, and the pay stub reminder')} toggle={alertSt ? { on: !!alertSt.on, label: t('Alerts'), disabled: !alertSt.canSend && !alertSt.on, why: t('Set up the summary email first'), set: (on) => { flip('/api/alerts', { on }, reloadAlerts)(); } } : undefined}><Alerts /></Fold>}
      {needsPassword ? null : <Fold id="email" title={t('Summary email')} note={mailSt?.on ? t('Sent {when}', { when: mailSt.schedule }) : mailReady ? t('A short summary sent on the days you choose') : t('Not set up yet: open to add the sending address')} toggle={mailSt ? { on: !!mailSt.on, label: t('Summary email'), disabled: !mailReady && !mailSt.on, why: t('Set it up first: open this row'), set: (on) => { flip('/api/mail', { on }, reloadMail)(); } } : undefined}><WeeklyEmail /></Fold>}
      {needsPassword ? null : <Fold id="stmt-remind" go="stmt-remind" title={t('Statement reminders')} note={t("Reminds you of this year's statements not yet uploaded")} toggle={stmtSt ? { on: stmtSt.on !== false, label: t('Statement reminders'), set: (on) => { flip('/api/statements/remind', { on }, reloadStmt)(); } } : undefined}>
        <p className="sub first">{t("A notice on the dashboard for each debt with statements you haven't uploaded this year. Never by email.")}</p>
        <Tuck q={t('How Ledger knows which ones')}>{t("It learns each debt's usual statement day from the statements already uploaded, so it starts once one is in. It asks for this year's months, and in January and February also for last December's. Off here is off for everyone in the household, on every device.")}</Tuck>
      </Fold>}
      {needsPassword ? null : <Fold id="tips" title={t('Feature of the week')} note={t('One suggestion a week in the side menu, on a computer')} toggle={tipSt ? { on: tipSt.on !== false, label: t('Feature of the week'), set: (on) => { flip('/api/highlight', { on }, reloadTips)(); } } : undefined}><WeekTipSettings /></Fold>}

      <h3 className="group-title">{t('Look')}</h3>
      <Fold id="language" go="language" title={t('Language')} note={lang() === 'en' ? 'English' : `${LANGS.find((l) => l.id === lang())!.name} · ${t('Beta')}`}><LanguageChoice /></Fold>
      <Appearance />

      {needsPassword ? null : <h3 className="group-title">{t('AI')}</h3>}
      {needsPassword ? null : <Fold id="ai" title={t('AI and logos')} note={aiRow ? (aiRow.paused ? t('Paused') : aiRow.source || recapSt?.viaHa ? (aiRow.usage?.cost >= 0.005 ? t('On · about {amount} this month', { amount: `$${aiRow.usage.cost.toFixed(2)}` }) : t('On')) : t('Off')) : t('Your AI key, which model does what, privacy and logos')}><AiRecap /></Fold>}

      {needsPassword || !(showPhoneApp || showApplePay || auth.ingress) ? null : <h3 className="group-title">{auth.ingress ? t('Apps and devices') : t('This device')}</h3>}
      {!needsPassword && !auth.demo && canMoveHere() && <Fold id="move-here" title={t('Move this Ledger onto {device}', { device: thisDevice() })} note={t('Keep it on {device} instead of a server', { device: thisDevice() })}><MoveHere hosted={!!auth.invited} /></Fold>}
      {needsPassword || auth.demo || !(inPhoneApp() || phoneKeys?.keys?.length) ? null : <Fold id="phone-app" title={<span className="sf-title"><DevicesMark />{t('App Preferences')}</span>} note={inMacApp() ? t('Touch ID lock, notifications and the menu bar figure') : t('Face ID lock, notifications and the home-screen widget')}><PhoneApp /></Fold>}
      {needsPassword || auth.canErase || auth.ingress ? null : <Fold id="applepay" title={<span className="sf-title"><TapMark />{tapsTitle()}</span>} note={tapsForVoice() ? t('When you tap to pay, or by asking Siri') : t('An iPhone reports each purchase as you tap to pay, including Apple Card')}><ApplePay /></Fold>}
      {needsPassword || !auth.ingress ? null : <Fold id="ha-sensors" title={t('Home Assistant sensors')} note={t('Optional: let automations react to bills, a low balance or budgets')}><HaSensors /></Fold>}

      {s.passwordSet && <h3 className="group-title">{t('Sign-in and security')}</h3>}
      {s.passwordSet && signIn}

      {needsPassword ? null : <h3 className="group-title">{t('Your data')}</h3>}
      {needsPassword ? null : <Fold id="export" title={t('Download your data')} note={auth.ingress ? t('Your transactions or your whole Ledger, as a file, and how Ledger is backed up') : t('Your transactions or your whole Ledger, as a file')}>
        <section className="card">
          <div className="card-head"><h2>{t('Download your data')}</h2></div>
          <div className="ai-sent">
            <AiBox title={t('Your transactions')} state={t('A spreadsheet')} go="export-csv">
              <p className="sub first">{t('Every transaction as a spreadsheet file that opens in Excel, Numbers or Google Sheets. It holds your transactions only, not the rest of Ledger.')}</p>
              <Tuck q={t('What is in the file')}>{t('A CSV with the date, account, description, amount, category, note and any tax claim for each transaction. For your own records, or to hand to whoever prepares your taxes.')}</Tuck>
              <div className="add-actions"><a className="button-link" href={at('/api/export/transactions.csv')} download>{t('Download transactions')}</a></div>
            </AiBox>
            {!(window as any).ledgerApp?.icloud && !auth.demo && <WholeLedger />}
          </div>
          {auth.ingress ? (
            <div className="backup-note">
              <h3>{t('Backing up everything')}</h3>
              <p className="sub">{withParts(t('The whole of Ledger (accounts, budgets, settings, receipts) is included in {bold}, and is kept wherever those are kept.'), { bold: <b>{t("Home Assistant's own backups")}</b> })}</p>
              <Reveal label={t('Three things worth doing in Home Assistant')}>
                <ol className="sub">
                  <li>{withParts(t('{bold} (Settings, System, Backups), so a recent copy always exists.'), { bold: <b>{t('Switch on automatic backups')}</b> })}</li>
                  <li><b>{t('Keep a copy off this machine.')}</b> {t('If you subscribe to Home Assistant Cloud, it stores an encrypted copy of your latest backup for you. A network drive works too. A backup that lives only on this machine is lost with it.')}</li>
                  <li>{withParts(t("{bold} Home Assistant shows you somewhere safe. A backup holds your figures and any keys you saved in Ledger, and without that key an encrypted backup can't be opened again."), { bold: <b>{t('Leave encryption on, and save the encryption key')}</b> })}</li>
                </ol>
                <p className="sub">{t('To bring Ledger back, restore the backup in Home Assistant. Ledger pauses for the few seconds a backup takes, so the copy is whole.')}</p>
              </Reveal>
            </div>
          ) : !auth.canErase ? (
            <Tuck q={t('Other ways to back up')}>{t("Everything also lives in Ledger's data folder on the machine that runs it. Copying that folder somewhere else now and then is a full backup too.")}</Tuck>
          ) : null}
        </section>
      </Fold>}
      {needsPassword || (window as any).ledgerApp?.icloud || auth.demo ? null : <Fold id="bring-in" title={t('Bring in a Ledger')} note={t('Replace this Ledger with one from a file')}><BringInLedger /></Fold>}
      {needsPassword || auth.demo ? null : <Fold id="problems" go="problems" title={t('Problem notes')} note={problemsWhere()}><Problems /></Fold>}
      {needsPassword || !update?.offered ? null : <Fold id="updates" title={t('Updates')} note={!update.on ? t('Checking is switched off') : update.newer ? t('Ledger {version} is available', { version: update.latest }) : t('Running Ledger {version}', { version: update.current })}><UpdateSettings /></Fold>}
      {needsPassword || !auth.canErase ? null : <Fold id="erase" title={t('Delete everything')} note={t('Wipe your copy of Ledger for good')}><EraseEverything hasPassword={!!auth.passwordSet} /></Fold>}

      {needsPassword || !(family?.configured || repoStats?.offered || flyStats?.offered) ? null : <h3 className="group-title">{t('Hosting')}</h3>}
      {needsPassword || !family?.configured ? null : <Fold id="family" title={t('Family requests')} note={family.open ? t('The request page is open') : t('Requests from family for their own copy')}><FamilyRequests /></Fold>}
      {needsPassword || !repoStats?.offered ? null : <Fold id="repo" title={<span className="sf-title"><GitHubMark />{t('On GitHub')}</span>} note={repoStats.facts ? (repoStats.traffic ? t('{stars} stars, {open} open reports, {clones} downloads in 14 days', { stars: repoStats.facts.stars, open: (repoStats.issues || []).filter((i: any) => i.open).length, clones: repoStats.traffic.clones }) : t('{stars} stars, {open} open reports', { stars: repoStats.facts.stars, open: (repoStats.issues || []).filter((i: any) => i.open).length })) : t('How the published copy is doing')}><RepoStats /></Fold>}
      {needsPassword || !flyStats?.offered ? null : <Fold id="demo-stats" title={<span className="sf-title"><img src={at('/logos/flyio.png')} alt="" />{t('The public demo')}</span>} note={flyStats.connected ? t('about {amount} this month, {n} requests', { amount: `$${flyStats.month.projected.toFixed(2)}`, n: flyStats.month.requests.toLocaleString(deviceLocale()) }) : t('Its traffic and likely cost')}><DemoStats /></Fold>}

      {needsPassword ? null : <p className="sub">{withParts(t('{tour} for a quick look around. {setup} to go through your household, accounts, paydays and budgets step by step. {about} explains how everything works, and is where to ask for something or report a problem.'), { tour: <button className="link" onClick={() => dispatchEvent(new Event('ledger-tour'))}>{t('Take the tour')}</button>, setup: <button className="link" onClick={() => dispatchEvent(new Event('ledger-setup'))}>{t('Open the setup guide')}</button>, about: <a href="#about">{t('About Ledger')}</a> })}</p>}
      {/* Not on a family copy: a phone's report can't pass the Cloudflare sign-in in front of its address. */}
    </div>
  );
}

/**
 * Framing your own photo (to crop or align it). A small window the shape of
 * this device's screen shows the picture as it will sit behind the app; dragging it moves the picture, the
 * arrow keys nudge it, and the Zoom slider beside it crops in. Nothing is cut from the stored picture: only
 * the point kept in view and the zoom are remembered, on this device, so it can always be changed back.
 */
/**
 * Movement in the scene behind the page, as one box with one button: it says whether the scene is moving
 * right now and, if it isn't, why (looked at on this device, a second at a time), and its button pauses it
 * or starts it again. There is no separate checkbox.
 */
function SceneState({ on, set }: { on: boolean; set: (on: boolean) => void }) {
  const [why, setWhy] = useState<'' | 'calm' | 'stuck'>('');
  useEffect(() => {
    let last = -1, alive = true;
    const look = () => {
      const el = document.querySelector('seasonal-backdrop') as any;
      if (!alive || !el) return;
      const showing = !!document.documentElement.dataset.season && !el.theme?.flat;
      const n = Number(el.frames || 0), moved = last >= 0 ? n - last : -1; last = n;
      setWhy(el.calm?.matches ? 'calm' : showing && on && moved === 0 ? 'stuck' : '');
    };
    look(); const t = setInterval(look, 1000);
    return () => { alive = false; clearInterval(t); };
  }, [on]);
  const paused = !on || !!why;
  return (
    <div className={`scene-move ${paused ? 'paused' : ''}`} role="status" data-go="scene-move">
      <span className="grow"><b>{!paused && <i className="scene-dot" aria-hidden="true" />}{paused ? t('Movement is paused') : t('Movement is on')}</b>
        <small>{why === 'calm' ? t('This device is set to reduce motion, and Ledger follows that (on a Mac: System Settings, Accessibility, Motion; on an iPhone: Settings, Accessibility, Motion).')
          : !on ? t('Every scene stays still on this device: no falling leaves or snow, drifting clouds or twinkling stars.')
          : why === 'stuck' ? t('The scene should be moving but is not. Your device may have Low Power Mode on, or this page may not be in view. Reloading the page usually starts it again.')
          : t('Falling leaves and snow, drifting clouds and twinkling stars, in whichever scene is showing.')}</small></span>
      {why !== 'calm' && <button type="button" className={on ? '' : 'primary'} onClick={() => set(!on)}>{on ? t('Pause it') : t('Switch it on')}</button>}
    </div>
  );
}

function PhotoFrame({ url, pic, onChange, scheme }: { url: string; pic: PhotoMeta; onChange: (c: Partial<PhotoMeta>) => void; scheme: 'auto' | 'light' | 'dark' }) {
  const f = framing(pic);
  const box = useRef<HTMLDivElement>(null);
  const from = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const [drag, setDrag] = useState(false);
  // The hint over the picture stays until it has been moved once on this device.
  const [hinted, setHinted] = useState(() => { try { return localStorage.getItem('ledger-photo-hinted') === '1'; } catch { return false; } });
  const seen = () => { if (!hinted) { setHinted(true); try { localStorage.setItem('ledger-photo-hinted', '1'); } catch { /* private window */ } } };
  const tall = typeof innerWidth === 'number' && innerHeight > innerWidth;
  const down = (e: React.PointerEvent) => { from.current = { px: e.clientX, py: e.clientY, x: f.x, y: f.y }; setDrag(true); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); };
  const move = (e: React.PointerEvent) => {
    const s0 = from.current, el = box.current;
    if (!s0 || !el) return;
    // Dragging the picture right brings its left side into view, so the point in view moves the other way.
    const r = el.getBoundingClientRect(), by = 100 / f.zoom;
    onChange({ x: Math.max(0, Math.min(100, Math.round(s0.x - ((e.clientX - s0.px) / r.width) * by))), y: Math.max(0, Math.min(100, Math.round(s0.y - ((e.clientY - s0.py) / r.height) * by))) });
  };
  const up = () => { if (from.current) seen(); from.current = null; setDrag(false); };
  const key = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2, d = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, number[]>)[e.key];
    if (!d) return;
    e.preventDefault();
    onChange({ x: Math.max(0, Math.min(100, f.x + d[0])), y: Math.max(0, Math.min(100, f.y + d[1])) });
  };
  const moved = f.x !== 50 || f.y !== 50 || f.zoom !== 1;
  // The preview carries the same dim and blur as the real backdrop (the blur scaled to the preview's size),
  // since the real one is behind the page and hard to judge.
  const [ratio, setRatio] = useState(0.3);
  useEffect(() => { const el = box.current; if (el) setRatio(Math.max(0.1, Math.min(1, el.getBoundingClientRect().width / Math.max(1, innerWidth)))); }, [url]);
  const tone = photoTone(pic, scheme);
  return (
    <>
      <b className="photo-frame-head" data-go="photo-frame">{t('Adjust framing')}</b>
      <div ref={box} className={`photo-frame ${tall ? 'tall' : ''} ${drag ? 'drag' : ''}`} style={{ aspectRatio: `${innerWidth} / ${innerHeight}`, ['--fx' as any]: `${f.x}%`, ['--fy' as any]: `${f.y}%`, ['--fz' as any]: f.zoom }}
        role="img" tabIndex={0} aria-label={t('Your photo as it sits behind the app. Drag it, or use the arrow keys, to move it.')}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
        <i style={{ backgroundImage: `url("${url}")`, filter: tone.blur ? `blur(${(tone.blur * ratio).toFixed(2)}px)` : undefined }} />
        <span className="photo-frame-veil" style={{ background: tone.veil }} aria-hidden="true" />
        {!hinted && !drag && <span className="photo-frame-hint" aria-hidden="true">{t('Drag to move · Zoom below to crop')}</span>}
      </div>
      <small>{t('This window is the shape of this screen, and shows the dim and blur you set below. Drag the picture to move it into place, and zoom in to crop closer.')}{moved && <> <button type="button" className="link" onClick={() => onChange({ x: 50, y: 50, zoom: 1 })}>{t('Center it again')}</button></>}</small>
    </>
  );
}
