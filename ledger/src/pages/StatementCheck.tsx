import { useEffect, useState } from 'react';
import { carriedOpening } from '../statementOpen';
import { api, cents, dayShort } from '../lib';
import { MoneyInput, Swap } from '../ui';
import { t, plural } from '../i18n';
import { withEl, withEls } from './Dashboard';

/**
 * Accounts page, "Check a statement": the statement's first and last day and the balance at each end,
 * compared with the transactions Ledger has for those days. Nothing is changed by a check; when the two
 * disagree it lists what could explain the difference, and the fixing is done on the Transactions page.
 */
// Built when asked, so the words follow the chosen language.
const why = (kind: string): string => ({
  twice: t('Entered twice? These look alike, and one of them is exactly the difference.'),
  extra: t('In Ledger, and exactly the difference. Is it on the statement?'),
  outside: t('Dated just outside these days in Ledger. If the statement lists it, that is the difference, and nothing is wrong.'),
  waiting: t('Still waiting for the bank in Ledger, so it was not counted. If the statement lists it, that is the difference.'),
  flipped: t('Typed the wrong way around? Money in entered as money out, or the reverse, leaves a difference of twice the amount.'),
  swapped: t('The difference divides evenly by 9, which is what two swapped digits leave (54.00 typed for 45.00). These are the amounts you typed yourself:'),
} as Record<string, string>)[kind] || '';

function Lines({ rows }: { rows: any[] }) {
  return <>{rows.map((r) => (
    <div key={r.id} className="row check-line">
      <span className="sub">{dayShort(r.date)}</span>
      <span className="grow wrap">{r.merchant}{r.typed && <small>{t('typed in')}</small>}</span>
      <span className={`num ${r.amount > 0 ? 'good' : ''}`}>{r.amount > 0 ? '+' : ''}{cents(r.amount)}</span>
    </div>
  ))}</>;
}

export function StatementCheck({ a, onClose }: { a: any; onClose: () => void }) {
  const owed = a.type === 'credit';
  const [f, setF] = useState({ start: '', end: '', opening: '', closing: '' });
  const [out, setOut] = useState<any>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  // Carry on from the last statement checked: the day after it ended, at the balance it ended on.
  useEffect(() => {
    api(`/api/accounts/${a.id}/statement`).then((d: any) => {
      if (d?.next) setF((x) => (x.start || x.opening ? x : { ...x, start: d.next.start, opening: carriedOpening(a.type, d.next.opening) }));
    }).catch(() => {});
  }, [a.id]);
  const set = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); setErr(''); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { setOut(await api(`/api/accounts/${a.id}/statement`, { method: 'POST', body: f })); setAll(false); }
    catch (x: any) { setErr(x.message || t('Could not check that.')); setOut(null); }
    setBusy(false);
  };
  // Each language puts its own article in these, so the sentence around them reads whole.
  const lookFor = (amount: number) => {
    const sum = cents(Math.abs(amount));
    return amount > 0 ? (owed ? t('payment or credit of {amount}', { amount: sum }) : t('deposit of {amount}', { amount: sum }))
      : (owed ? t('charge of {amount}', { amount: sum }) : t('withdrawal or purchase of {amount}', { amount: sum }));
  };
  return (
    <div className="statement-check">
      <p className="sub">{withEl(t('From the statement for {name}: its first and last day, and the balance at each end. Ledger adds up what it has for those days and says whether it comes to the same.'), 'name', <b>{a.name}</b>)}</p>
      <form onSubmit={submit} noValidate>
        <div className="add-grid">
          <label>{t('First day')}<input type="date" value={f.start} onChange={(e) => set('start')(e.target.value)} /></label>
          <label>{t('Last day')}<input type="date" value={f.end} onChange={(e) => set('end')(e.target.value)} /></label>
          <label>{owed ? t('Previous balance (owed)') : t('Balance at the start')}<MoneyInput value={f.opening} onChange={set('opening')} placeholder="0.00" /></label>
          <label>{owed ? t('New balance (owed)') : t('Balance at the end')}<MoneyInput value={f.closing} onChange={set('closing')} placeholder="0.00" /></label>
        </div>
        <div className="add-actions">
          <button type="submit" className="primary" disabled={busy}><Swap>{busy ? t('Checking…') : t('Check')}</Swap></button>
          <button type="button" onClick={onClose}>{t('Close')}</button>
        </div>
        {err && <p className="error" role="alert">{err}</p>}
      </form>
      {out && (
        <div className="check-result" role="status">
          {out.matches ? (
            <p className="good"><b>{t('✓ It matches.')}</b> {plural(out.count, "Ledger has {n} transaction from {start} to {end}, and they add up to exactly what the statement's balance moved by.", "Ledger has {n} transactions from {start} to {end}, and they add up to exactly what the statement's balance moved by.", { start: dayShort(out.start), end: dayShort(out.end) })}</p>
          ) : (
            <p><b className="bad">{t('Out by {amount}.', { amount: cents(Math.abs(out.gap)) })}</b> {t("Going by the statement's two balances, the transactions should add up to {amount}.", { amount: cents(out.expected) })} {t('The {n} Ledger has for those days add up to {amount}.', { n: out.count, amount: cents(out.got) })}</p>
          )}
          <p className="sub">{withEls(owed
            ? t("Ledger's totals for those days, to hold against the statement's own: {in} in (payments and credits) and {out} out (purchases, fees and interest).")
            : t("Ledger's totals for those days, to hold against the statement's own: {in} in (deposits) and {out} out (withdrawals and purchases)."), { in: <b>{cents(out.moneyIn)}</b>, out: <b>{cents(out.moneyOut)}</b> })} {t('Whichever one differs is the side to look through.')}{out.left > 0 && ' ' + plural(out.left, '{n} entry still pending or waiting for the bank was left out.', '{n} entries still pending or waiting for the bank were left out.')}</p>
          {out.ideas.map((i: any) => i.kind === 'missing' ? (
            <p key="missing" className="check-idea">{withEl(out.ideas.length > 1
              ? t("Otherwise, look on the statement for a {what} that Ledger doesn't have, or several that add up to it.")
              : t("Look on the statement for a {what} that Ledger doesn't have, or several that add up to it."), 'what', <b>{lookFor(i.amount)}</b>)} {t("Add what's missing on the Transactions page and check again.")}</p>
          ) : (
            <div key={i.kind} className="check-idea"><p>{why(i.kind)}</p><Lines rows={i.rows} /></div>
          ))}
          {out.count > 0 && <button className="link" onClick={() => setAll(!all)}>{all ? t('Hide the list') : plural(out.count, 'Show the {n} transaction Ledger counted', 'Show the {n} transactions Ledger counted')}</button>}
          {all && <Lines rows={out.rows} />}
        </div>
      )}
    </div>
  );
}
