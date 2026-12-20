// Changing a bill's amount or day (bills sometimes fall on a slightly different day, and some, like water and
// electric, vary in amount; offered on both the calendar and the list). One pop-up, opened from a bill's "⋯" on the list and from "Change" on the calendar's
// day panel, so both places work the same way.
//
//   Just this time   the next occurrence only: a new amount, a new day, or both. It is the forecast's own one-time
//                    change (PUT /api/cashflow/amount), so the dashboard, the calendar and the balance all follow.
//   From now on      a bill added by hand: its usual amount and day. A bill Ledger found in the bank's entries: a new
//                    amount from a chosen day (its day follows the bank). Paydays and card payments have only the first.
import { useState } from 'react';
import { api, cents, dayShort } from '../lib';
import { Modal, MoneyInput } from '../ui';
import { GuideLink } from '../GuideLink';
import { t, lang } from '../i18n';

export type BillTarget = {
  kind: 'bill' | 'pay' | 'card' | 'transfer'; name: string;
  /** Its usual date, which a one-time change is saved under. */ key: string;
  /** The date it is shown on now (the usual one, or where it was moved to). */ date: string;
  /** What it is shown as now, as a positive number. */ amount: number;
  /** Its usual amount, when `amount` was typed for this time. */ usual?: number;
  moved?: boolean; set?: boolean; estimate?: boolean;
  source?: string; id?: number; seasonal?: boolean; rhythm?: boolean; day?: number;
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plus = (date: string, n: number) => { const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + n); return iso(d); };
// "the 5th" in English; other languages write the day's number as it is.
const nth = (n: number) => (lang() === 'en' ? `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}` : String(n));
const plain = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

/** The small words under a changed bill's name, the same on the list and the calendar: "Moved from Dec 5",
 *  "$84.00 this time", or, when both changed, "Moved from Dec 5 · changed amount" (the row's amount shows the figure). */
export function changedTag(b: { moved?: boolean; set?: boolean; amount: number; from?: string }) {
  const moved = b.moved && b.from ? t('Moved from {day}', { day: dayShort(b.from) }) : '';
  return moved && b.set ? t('{moved} · changed amount', { moved }) : moved || (b.set ? t('{amount} this time', { amount: cents(b.amount) }) : '');
}
/** The tag itself: quiet ink with a small calendar mark. A changed bill is not a problem, so it is never amber. */
export function ChangedTag(p: { moved?: boolean; set?: boolean; amount: number; from?: string }) {
  const words = changedTag(p);
  if (!words) return null;
  return (
    <small className="bill-once" data-go="bill-once">
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M2.500 4.500h11v9h-11zM2.500 7h11M5.500 2.500v3M10.500 2.500v3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
      {words}
    </small>
  );
}

export function BillChange({ target: b, onClose, onDone }: { target: BillTarget; onClose: () => void; onDone: () => void }) {
  const today = iso(new Date());
  const lasting = b.kind === 'bill' && !b.seasonal;
  const [mode, setMode] = useState<'once' | 'always'>('once');
  const [amount, setAmount] = useState(plain(b.amount));
  const [date, setDate] = useState(b.date < today ? today : b.date);
  // From now on.
  const usual = b.usual ?? b.amount;
  const byHand = b.source === 'manual';
  const [always, setAlways] = useState(plain(usual));
  const [day, setDay] = useState(String(b.day || Number(b.key.slice(8))));
  const [from, setFrom] = useState(plus(today, 1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const send = async (run: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await run(); dispatchEvent(new Event('ledger-refresh')); onDone(); onClose(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  const saveOnce = () => {
    const n = Number(amount);
    if (!(n >= 0) || amount === '') return setError(t('Enter an amount of 0 or more.'));
    // An amount equal to the usual one is no change; the same goes for the usual day.
    send(() => api('/api/cashflow/amount', { method: 'PUT', body: { kind: b.kind, name: b.name, date: b.key, amount: Math.abs(n - usual) < 0.005 ? null : n, to: date === b.key ? '' : date } }));
  };
  const putBack = () => send(() => api('/api/cashflow/amount', { method: 'PUT', body: { kind: b.kind, name: b.name, date: b.key, amount: null, to: '' } }));
  const saveAlways = () => {
    const n = Number(always);
    if (!(n > 0)) return setError(t('Enter an amount above 0.'));
    if (byHand) return send(() => api(`/api/recurrings/${b.id}`, { method: 'PATCH', body: b.rhythm ? { amount: n } : { amount: n, day: Number(day) } }));
    send(() => api('/api/changes', { method: 'POST', body: { kind: 'bill', name: b.name, from, amount: n } }));
  };

  // Whole sentences for each kind, so no language has to fit a noun into another's sentence.
  const willBe = b.kind === 'pay' ? t('What this paycheck will be') : b.kind === 'card' ? t('What this payment will be') : b.kind === 'transfer' ? t('What this transfer will be') : t('What this bill will be');
  const onlyThis = b.kind === 'pay' ? t('This one paycheck only') : b.kind === 'card' ? t('This one payment only') : b.kind === 'transfer' ? t('This one transfer only') : t('This one bill only');
  const on = b.kind === 'bill' && !b.rhythm ? t('the {nth}', { nth: nth(Number(b.key.slice(8))) }) : dayShort(b.key);
  return (
    <Modal title={t('Change {name}', { name: b.name })} onClose={onClose}>
      <div className="bill-change" data-go="bill-change-form">
        <p className="sub bill-change-usual bill-change-top"><span>{b.estimate && !b.set ? t('Usually about {amount} on {day}', { amount: cents(usual), day: on }) : t('Usually {amount} on {day}', { amount: cents(usual), day: on })}</span>{b.kind === 'bill' && <GuideLink id="bill" />}</p>
        {b.kind === 'bill' && (
          <div className="seg bill-change-seg" role="group" aria-label={t('How long the change lasts')}>
            <button type="button" aria-pressed={mode === 'once'} className={mode === 'once' ? 'on' : ''} onClick={() => { setMode('once'); setError(''); }}>{t('Just this time')}</button>
            <button type="button" aria-pressed={mode === 'always'} disabled={!lasting} className={mode === 'always' ? 'on' : ''} onClick={() => { setMode('always'); setError(''); }}>{t('From now on')}</button>
          </div>
        )}
        {b.kind === 'bill' && !lasting && <p className="sub bill-change-usual">{t('Ledger works this bill out from its past bills, so it can only change one time.')}</p>}
        {mode === 'once' ? (
          <form onSubmit={(e) => { e.preventDefault(); saveOnce(); }} noValidate>
            <div className="add-grid">
              <label className="field"><span>{t('Amount')}</span><MoneyInput value={amount} onChange={setAmount} label={willBe} />
                {b.estimate && !b.set && <small>{t("Ledger's estimate from past bills")}</small>}</label>
              <label className="field"><span>{t('Date')}</span><input type="date" value={date} min={today} max={plus(b.key < today ? today : b.key, 21)} onChange={(e) => setDate(e.target.value)} />
                <small>{onlyThis}</small></label>
            </div>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="add-actions">
              <button type="submit" className="primary" disabled={busy}>{t('Save')}</button>
              {(b.moved || b.set) && <button type="button" disabled={busy} onClick={putBack}>{t('Put it back')}</button>}
              <button type="button" onClick={onClose}>{t('Cancel')}</button>
            </div>
          </form>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); saveAlways(); }} noValidate>
            <div className="add-grid">
              <label className="field"><span>{t('Amount')}</span><MoneyInput value={always} onChange={setAlways} label={t('What this bill will be from now on')} /></label>
              {byHand
                ? !b.rhythm && <label className="field"><span>{t('Day of the month')}</span><input type="number" inputMode="numeric" min={1} max={31} value={day} onChange={(e) => setDay(e.target.value)} /></label>
                : <label className="field"><span>{t('Starting')}</span><input type="date" value={from} min={plus(today, 1)} onChange={(e) => setFrom(e.target.value)} /></label>}
            </div>
            <p className="sub">{byHand ? (b.rhythm ? t('Its dates follow how often it comes round. Use Edit on the list to change that.') : t('This changes the bill itself, for every month ahead.')) : t("Ledger found this bill in your bank's entries, so its day follows the bank. The new amount is used from the day you choose.")}</p>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="add-actions">
              <button type="submit" className="primary" disabled={busy}>{t('Save')}</button>
              <button type="button" onClick={onClose}>{t('Cancel')}</button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
