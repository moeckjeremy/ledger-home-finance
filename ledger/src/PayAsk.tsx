import { useEffect, useState } from 'react';
import { api, cents } from './lib';
import { Modal, MoneyInput, Swap } from './ui';
import { inPhoneApp } from './PhoneApp';
import { t } from './i18n';

/**
 * "Did you pay it?", asked inside Ledger's iPhone app and, since 2026-11-29, its Mac app (which opens the
 * biller's page in the browser and says so when Ledger is clicked back into).
 *
 * There, a bill's "Pay it" link opens the biller's own page in a panel inside the app. When that
 * panel is put away the app says so (`ledger-link-closed`), and if the link was a bill's, Ledger
 * asks whether it was paid. A yes records it as waiting for the bank, exactly as "It's pending at
 * the bank" does, so the forecast moves at once. Ledger still pays nothing itself.
 *
 * Checking is the standard account. "From a different account" records it
 * on a savings account or a card instead, and a checkbox makes that account the standard for this
 * bill from then on (`PUT /api/bills/pay-from`), so next time the first button names it.
 * Outside the app the link opens a browser tab as it always has and nothing is asked.
 */
type Bill = { name: string; amount: number; at: number; from?: number };
type Account = { id: number; name: string; type: string; manual?: number; off_budget?: number };
let last: Bill | null = null;

/** Called as a bill's pay link is followed. `from` is the account this bill is usually paid from, if one was chosen. */
export function notePay(name: string, amount: number, from?: number) {
  last = inPhoneApp() ? { name, amount: Math.abs(Number(amount) || 0), at: Date.now(), from: from || undefined } : null;
}

export function PayAsk() {
  const [bill, setBill] = useState<Bill | null>(null);
  const [amount, setAmount] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [other, setOther] = useState(false);
  const [pick, setPick] = useState('');
  const [always, setAlways] = useState(false);
  useEffect(() => {
    const closed = () => {
      // Only for a pay link followed in the last half hour; any other outside link asks nothing.
      if (!last || Date.now() - last.at > 30 * 60000) return;
      setBill(last); setAmount(last.amount ? last.amount.toFixed(2) : ''); setErr(''); setOther(false); setPick(''); setAlways(false); last = null;
      api<any>('/api/accounts').then((d) => setAccounts((d.accounts || []).filter((a: Account) => ['checking', 'savings', 'credit'].includes(a.type)))).catch(() => {});
    };
    addEventListener('ledger-link-closed', closed);
    return () => removeEventListener('ledger-link-closed', closed);
  }, []);
  if (!bill) return null;
  const close = () => setBill(null);
  // The standard account: the one chosen for this bill, else checking (the same one the server picks).
  const checking = [...accounts].filter((a) => a.type === 'checking' && !a.off_budget).sort((a, b) => (a.manual || 0) - (b.manual || 0) || a.id - b.id)[0];
  const usual = accounts.find((a) => a.id === bill.from) || checking;
  const others = accounts.filter((a) => a.id !== usual?.id);
  const paid = async (accountId?: number, remember = false) => {
    if (!(Number(amount) > 0)) return setErr(t('Enter what you paid.'));
    setBusy(true);
    try {
      await api('/api/cashflow/pending', { method: 'POST', body: { name: bill.name, amount: Number(amount), account_id: accountId || undefined } });
      if (remember && accountId) await api('/api/bills/pay-from', { method: 'PUT', body: { name: bill.name, account_id: accountId === checking?.id ? 0 : accountId } });
      dispatchEvent(new Event('ledger-refresh'));
      close();
    } catch (x: any) { setErr(x.message); }
    setBusy(false);
  };
  return (
    <Modal title={t('Did you pay {name}?', { name: bill.name })} onClose={close}>
      <div className="pay-ask" data-go="pay-ask">
        <p className="sub first">
          {bill.amount ? t("Ledger can count it now, before the bank reports it: {amount} is what it expected. It is kept as waiting for the bank, and the bank's entry takes its place when it arrives.", { amount: cents(bill.amount) }) : t("Ledger can count it now, before the bank reports it. It is kept as waiting for the bank, and the bank's entry takes its place when it arrives.")}
        </p>
        <label className="field"><span>{t('What you paid')}</span>
          <MoneyInput label={t('What you paid')} value={amount} onChange={(v) => { setAmount(v); setErr(''); }} />
        </label>
        {err && <p className="sub bad">{err}</p>}
        {!other && (
          <div className="add-actions">
            <button type="button" className="primary" disabled={busy} onClick={() => paid(bill.from && usual ? usual.id : undefined)}><Swap>{busy ? t('Saving…') : bill.from && usual ? t('Yes, from {account}', { account: usual.name }) : t('Yes, from checking')}</Swap></button>
            {others.length > 0 && <button type="button" onClick={() => { setOther(true); setPick(String(others[0].id)); }}>{t('From a different account')}</button>}
            <button type="button" onClick={close}>{t('Not yet')}</button>
          </div>
        )}
        {other && (
          <div className="pay-ask-other">
            <label className="field"><span>{t('Which account it came out of')}</span>
              <select value={pick} onChange={(e) => setPick(e.target.value)}>
                {others.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            <label className="check"><input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} /> <span>{t('Make this the usual account for {name}', { name: bill.name })}</span></label>
            <div className="add-actions">
              <button type="button" className="primary" disabled={busy || !pick} onClick={() => paid(Number(pick), always)}><Swap>{busy ? t('Saving…') : t('Record it')}</Swap></button>
              <button type="button" onClick={() => setOther(false)}>{t('Back')}</button>
            </div>
          </div>
        )}
        <p className="sub">{t('"Not yet" changes nothing. If you paid some way Ledger doesn\'t track, close this: the payment shows when a bank reports it.')}</p>
      </div>
    </Modal>
  );
}
