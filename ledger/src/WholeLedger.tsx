import { useState } from 'react';
import { api, useData } from './lib';
import { at } from './base';
import { AiBox, Tuck, sure } from './ui';
import { t, plural, locale } from './i18n';
import { withEl } from './pages/Dashboard';

type Seen = { token: string; locked?: boolean; accounts: number; transactions: number; first: string; last: string; madeAt: string; sameCopy: boolean; hasBank: boolean; hasKeys: boolean };

const day = (iso: string | number) => (iso ? new Date(typeof iso === 'string' && iso.length <= 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' }) : '');

/** Settings, "Download your data": the whole Ledger as one file. Locked with a password unless the person
 *  chooses otherwise, and never unlocked with the bank connection in it (server/wholeledger.js).
 *  Not shown for a Ledger kept inside the apps, which has its own Backups. */
export function WholeLedger() {
  const [locked, setLocked] = useState(true);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [withKeys, setWithKeys] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const short = locked && password.length < 8, differ = locked && password !== again;

  const download = async () => {
    setErr('');
    if (short) return setErr(t('Choose a password of at least 8 characters.'));
    if (differ) return setErr(t("The two passwords don't match."));
    setBusy(true);
    try {
      const r = await api('/api/export/ledger', { method: 'POST', body: { password: locked ? password : '', connections: locked && withKeys } });
      // An ordinary download link, so the browser (or the app) saves the file the way it saves any other.
      const a = document.createElement('a');
      a.href = at(`/api/export/ledger?token=${encodeURIComponent(r.token)}`); a.download = '';
      document.body.appendChild(a); a.click(); a.remove();
      setPassword(''); setAgain('');
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <AiBox title={t('Your whole Ledger')} state={t('One file')} go="whole-ledger">
      <p className="sub first">{t("Everything you've entered, as one file. A full backup, or the way to move your Ledger somewhere else.")}</p>
      <div className="ledger-lock" role="radiogroup" aria-label={t('How the file is kept')}>
        <label className="check"><input type="radio" name="ledger-lock" checked={locked} onChange={() => setLocked(true)} /> <span><b>{t('Lock it with a password')}</b> {t('(recommended)')}</span></label>
        <label className="check"><input type="radio" name="ledger-lock" checked={!locked} onChange={() => { setLocked(false); setWithKeys(false); }} /> <span>{t('Leave it unlocked')}</span></label>
      </div>
      {locked ? (
        <>
          <div className="add-grid">
            <label className="field"><span>{t('Password for the file')}</span><input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t('At least 8 characters')} /></label>
            <label className="field"><span>{t('Type it again')}</span><input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} /></label>
          </div>
          <p className="sub">{t("Save this password somewhere safe, like your password manager. Without it the file can't be opened.")}</p>
          <label className="check"><input type="checkbox" checked={withKeys} onChange={(e) => setWithKeys(e.target.checked)} /> <span>{t('Include my bank connection and saved keys')}</span></label>
        </>
      ) : (
        <p className="sub over">{t('Anyone who has an unlocked file can read your finances. Your bank connection and saved keys are never put in one.')}</p>
      )}
      <Tuck q={t("What is and isn't in the file")}>
        {t('In it: accounts, transactions, budgets, bills, goals, receipts, tax figures and documents, and your settings. Never in it: your password for Ledger and who can sign in, and the keys given to phones.')}{' '}
        {t('The bank connection, AI key and email app password are left out unless you check the box, and only ever go into a locked file. Include them for a backup of this same Ledger.')}
      </Tuck>
      <div className="add-actions"><button type="button" disabled={busy} onClick={download}>{busy ? t('Making the file…') : t('Download my whole Ledger')}</button></div>
      {err && <p className="error" role="alert">{err}</p>}
    </AiBox>
  );
}

/** Settings, "Bring in a Ledger": its own section, because it replaces everything. Nothing changes until the
 *  words are typed; what was here is set aside first and can be put back with "Undo the last bring-in". */
export function BringInLedger() {
  const { data: state, reload } = useData('/api/import/ledger');
  const [seen, setSeen] = useState<Seen | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [words, setWords] = useState('');
  const [filePassword, setFilePassword] = useState('');
  const [done, setDone] = useState('');
  const [picked, setPicked] = useState('');

  const choose = async (file: File | undefined) => {
    setErr(''); setSeen(null); setWords(''); setFilePassword('');
    if (!file) return;
    setBusy(true);
    try {
      const res = await fetch('/api/import/ledger', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
      const told = await res.json().catch(() => null);
      if (!res.ok) throw new Error(told?.error || t("That file couldn't be read."));
      setSeen(told);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const open = async () => {
    if (!seen) return;
    setBusy(true); setErr('');
    try { setSeen(await api('/api/import/ledger/unlock', { method: 'POST', body: { token: seen.token, password: filePassword } })); setFilePassword(''); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  // A longer message stays long enough to be read before the page reloads.
  const after = (r: any, said: string) => { setDone(said); setTimeout(() => location.reload(), r.restarting ? 6000 : said.length > 60 ? 9000 : 2500); };
  const replace = async () => {
    if (!seen) return;
    setBusy(true); setErr('');
    try {
      const r = await api('/api/import/ledger/apply', { method: 'POST', body: { token: seen.token, confirm: words } });
      // What reaches out comes in switched off (server/wholeledger.js, OFF_AFTER); the list names each one.
      const off: string[] = Array.isArray(r.turnedOff) ? r.turnedOff : [];
      const own = off.some((w) => /AI|calendar|email/.test(w));
      const offList = off.length > 1 ? t('{list} and {last}', { list: off.slice(0, -1).join(', '), last: off[off.length - 1] }) : off[0];
      const offLine = off.length ? ' ' + t('These are off until you turn them on again: {list}.', { list: offList }) + (own ? ' ' + t('Enter your own addresses for them again.') : '') : '';
      after(r, (r.bankLeftOut ? t("Done. Your Ledger is in place. The bank connection wasn't brought in. Connect your bank here in Settings, SimpleFIN Sync.") : t('Done. Your Ledger is in place.')) + offLine);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };
  const undo = async () => {
    if (!(await sure(t('Go back to the Ledger from before the last bring-in? What is here now is set aside in its place, so this can be undone too.')))) return;
    setBusy(true); setErr('');
    try { after(await api('/api/import/ledger/undo', { method: 'POST' }), t('Done. The Ledger from before is back.')); }
    catch (e: any) { setErr(e.message); setBusy(false); reload(); }
  };

  if (done) return <section className="card"><p className="good" role="status">{done} {t('Reloading…')}</p></section>;
  return (
    <section className="card bring-in" data-go="bring-in-ledger">
      <div className="card-head"><h2>{t('Bring in a Ledger')}</h2></div>
      <p className="sub first">{t('Replace this Ledger with a whole-Ledger file, downloaded here or from another Ledger.')}</p>
      <div className="add-actions">
        <label className={`button${busy ? ' off' : ''}`}>{t('Choose a file…')}
          <input type="file" className="sr-only" accept=".ledger,application/octet-stream" disabled={busy} onChange={(e) => { setPicked(e.target.files?.[0]?.name || ''); choose(e.target.files?.[0]); }} /></label>
        <small className="bring-in-name">{picked || t('A file named like "Ledger 2026-12-03.ledger"')}</small>
      </div>
      {busy && !seen && <p className="sub">{t('Reading the file…')}</p>}
      {seen?.locked && (
        <>
          <label className="field"><span>{t('This file is locked. Its password')}</span>
            <input type="password" autoComplete="off" value={filePassword} onChange={(e) => setFilePassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && open()} /></label>
          <div className="add-actions"><button type="button" disabled={busy || !filePassword} onClick={open}>{t('Open the file')}</button></div>
        </>
      )}
      {seen && !seen.locked && (
        <>
          <p className="sub first">{withEl(seen.first
            ? t('This file holds {what}, from {from} to {to}.', { from: day(seen.first), to: day(seen.last) })
            : t('This file holds {what}.'), 'what', <b>{plural(seen.accounts, '{n} account and {count} transactions', '{n} accounts and {count} transactions', { count: seen.transactions.toLocaleString(locale()) })}</b>)}{seen.madeAt ? ' ' + t('It was saved on {day}.', { day: day(seen.madeAt) }) : ''}</p>
          <p className="sub over"><b>{t('This replaces everything in this Ledger.')}</b></p>
          <p className="sub">{t("What's here now is set aside first, so it can be brought back.")}</p>
          <Tuck q={t('What stays, and how to go back')}>{t('Who can sign in here stays as it is. What is here now is kept beside Ledger\'s data on the machine that runs it, and "Undo the last bring-in" in this section puts it back. Only the last one is kept.')}</Tuck>
          {seen.hasBank && !seen.sameCopy && <p className="sub">{t("The file's bank connection won't be brought in, because it came from a different Ledger. Connect your bank here afterward with a new SimpleFIN token, and disconnect the other Ledger, so two never update from the same connection.")}</p>}
          {seen.hasKeys && !seen.sameCopy && <p className="sub">{t("Its saved keys and passwords won't come in either. This Ledger keeps its own.")}</p>}
          {/* The words stay in English in every language: the server compares them as typed. */}
          <label className="field"><span>{withEl(t('Type {words} to go ahead'), 'words', <b>replace everything</b>)}</span>
            <input value={words} onChange={(e) => setWords(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="replace everything" /></label>
          <div className="add-actions">
            <button type="button" className="danger" disabled={busy || words.trim().toLowerCase() !== 'replace everything'} onClick={replace}>{busy ? t('Replacing…') : t('Replace everything')}</button>
            <button type="button" disabled={busy} onClick={() => { setSeen(null); setWords(''); setPicked(''); }}>{t('Cancel')}</button>
          </div>
        </>
      )}
      {!seen && state?.undo && (
        <div className="add-actions"><small className="bring-in-name">{t('A Ledger was brought in on {day}.', { day: day(state.undo.at) })}</small><button type="button" disabled={busy} onClick={undo}>{t('Undo the last bring-in')}</button></div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
    </section>
  );
}
