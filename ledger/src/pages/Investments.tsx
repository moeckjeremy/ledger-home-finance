import { currencySymbol, pct } from '../lib';
import { useState } from 'react';
import { api, dayShort, forgetLoaded, money, useData } from '../lib';
import { Logo, MoneyInput, Tuck, sure, offerUndo } from '../ui';
import { t, locale, deviceLocale } from '../i18n';

/**
 * Accounts page, "Investments": what each investment account holds and how its value has moved.
 * Holdings come from the bank where it lists them, or are typed in here. Ledger looks up no prices:
 * a bank-fed value is as fresh as the bank's last update, and a typed one is as fresh as you keep it.
 */
const signed = (n: number) => `${n >= 0 ? '+' : '-'}${money(Math.abs(n))}`;
// The sentence with its {gain} blank drawn as the colored figure.
const withGain = (s: string, el: React.ReactNode) => { const i = s.indexOf('{gain}'); return i < 0 ? s : <>{s.slice(0, i)}{el}{s.slice(i + 6)}</>; };
const tone = (n: number) => (n > 0.004 ? 'good' : n < -0.004 ? 'bad' : 'sub');

function HoldingForm({ account, holding, onDone }: { account: number; holding?: any; onDone: () => void }) {
  const [f, setF] = useState({ name: holding?.name || '', symbol: holding?.symbol || '', shares: holding?.shares != null ? String(holding.shares) : '', value: holding ? String(holding.value) : '', cost: holding?.cost != null ? String(holding.cost) : '' });
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); setErr(''); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api(holding ? `/api/holdings/${holding.id}` : `/api/investments/${account}/holdings`, { method: holding ? 'PATCH' : 'POST', body: f });
      forgetLoaded(); onDone();
    } catch (x: any) { setErr(x.message); }
  };
  return (
    <form onSubmit={submit} noValidate className="holding-form">
      <div className="add-grid">
        <label>{t('What it is')}<input type="text" value={f.name} autoFocus maxLength={80} placeholder={t('Total market index fund')} onChange={(e) => set('name')(e.target.value)} /></label>
        <label>{t('Symbol, if it has one')}<input type="text" value={f.symbol} maxLength={12} placeholder="VTSAX" autoCapitalize="characters" onChange={(e) => set('symbol')(e.target.value)} /></label>
        <label>{t('Shares')}<input type="number" min="0" step="any" inputMode="decimal" value={f.shares} placeholder={t('Optional')} onChange={(e) => set('shares')(e.target.value)} /></label>
        <label>{t('Worth today')}<MoneyInput value={f.value} onChange={set('value')} placeholder="0.00" /></label>
        <label>{t('What you paid in all')}<MoneyInput value={f.cost} onChange={set('cost')} placeholder={t('Optional')} /></label>
      </div>
      <div className="add-actions">
        <button type="submit" className="primary">{holding ? t('Save') : t('Add holding')}</button>
        <button type="button" onClick={onDone}>{t('Cancel')}</button>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
    </form>
  );
}

function Account({ a, reload }: { a: any; reload: () => void }) {
  const [form, setForm] = useState<null | 'new' | number>(null);
  const [more, setMore] = useState(false);
  const done = () => { setForm(null); reload(); dispatchEvent(new CustomEvent('ledger-refresh')); };
  const remove = async (h: any) => {
    const r = await api(`/api/holdings/${h.id}`, { method: 'DELETE' }); forgetLoaded(); done(); offerUndo(t('{name} removed from {account}.', { name: h.name, account: a.name }), r.undo);
  };
  const shown = more ? a.holdings : a.holdings.slice(0, 6);
  const typed = a.holdings.some((h: any) => h.manual);
  const gap = a.holdings.length > 0 ? a.balance - a.held : 0;
  return (
    <div className="invest">
      <div className="row">
        <Logo name={a.institution} as={`account ${a.id}`} also={[a.name]} edit />
        <span className="grow wrap">{a.name}<small>{a.institution}{a.byHand ? ' · ' + t('kept by hand') : ''}</small></span>
        <span className="num"><b>{money(a.balance)}</b></span>
      </div>
      {a.spans.length > 0 ? (
        <div className="invest-spans">
          {a.spans.map((s: any) => (
            <div key={s.label} className="invest-span" title={t('From {day}, when it was {amount}', { day: dayShort(s.from), amount: money(s.was) })}>
              <span className="label">{s.label}</span>
              <b className={tone(s.change)}>{signed(s.change)}</b>
              {s.pct !== null && <small className={tone(s.change)}>{s.pct >= 0 ? '+' : ''}{pct(s.pct / 100, String(s.pct).split('.')[1]?.length || 0)}</small>}
              {Math.abs(s.added) >= 0.005 && <small className="sub">{s.added > 0 ? t('{amount} of it paid in', { amount: money(s.added) }) : t('{amount} taken out', { amount: money(-s.added) })}</small>}
            </div>
          ))}
        </div>
      ) : <p className="sub invest-none">{t('Ledger has only just met this account, so there is no change to show yet. It notes the value each day from here on.')}</p>}
      {a.gain !== null && <p className="sub invest-gain">{withGain(a.holdings.every((h: any) => h.cost !== null) ? t('Against what was paid for these holdings: {gain} on {cost}.', { cost: money(a.cost) }) : t('Against what was paid for the holdings with a cost: {gain} on {cost}.', { cost: money(a.cost) }), <b className={tone(a.gain)}>{signed(a.gain)}</b>)}</p>}
      {shown.map((h: any) => form === h.id ? <HoldingForm key={h.id} account={a.id} holding={h} onDone={done} /> : (
        <div key={h.id} className="row holding">
          <span className="grow wrap">{h.name}<small>{[h.symbol, h.price ? t('{price} a share', { price: `${currencySymbol()}${Number(h.price).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }) : '', h.shares != null ? t('{n} shares', { n: Number(h.shares).toLocaleString(locale(), { maximumFractionDigits: 4 }) }) : '', a.balance > 0 ? t('{n}% of the account', { n: Math.round((h.value / a.balance) * 100) }) : ''].filter(Boolean).join(' · ')}</small></span>
          <span className="num">{money(h.value)}{h.gain !== null && <small className={tone(h.gain)}>{signed(h.gain)}{h.gainPct !== null ? ` (${h.gainPct >= 0 ? '+' : ''}${h.gainPct}%)` : ''}</small>}</span>
          {h.manual && <span className="holding-acts"><button className="link" onClick={() => setForm(h.id)}>{t('Change')}</button><button className="link" onClick={() => remove(h)}>{t('Remove')}</button></span>}
        </div>
      ))}
      {a.holdings.length > 6 && <button className="link" onClick={() => setMore(!more)}>{more ? t('Show fewer') : t('Show all {n} holdings', { n: a.holdings.length })}</button>}
      {!a.byHand && Math.abs(gap) >= 1 && <small className="sub">{t("The holdings listed add up to {held}; the rest of the account ({gap}) is cash or something the bank doesn't itemize.", { held: money(a.held), gap: money(gap) })}</small>}
      {form === 'new' ? <HoldingForm account={a.id} onDone={done} /> : (a.byHand || a.holdings.length === 0 || typed) && (
        <p className="sub invest-add">
          {a.holdings.length === 0 && (a.byHand ? t('Nothing is listed in this account yet.') + ' ' : t("Your bank doesn't list what's inside this account. You can list it yourself.") + ' ')}
          <button className="link" onClick={() => setForm('new')}>{t('Add a holding')}</button>
          {a.byHand && a.holdings.length > 0 && <> · {t("the account's value follows what you list here")}</>}
        </p>
      )}
    </div>
  );
}

/** Price look-ups (server/prices.js): off until switched on, since it sends ticker symbols to an outside service. */
function Prices({ onChanged }: { onChanged: () => void }) {
  const { data: p, reload } = useData<any>('/api/prices');
  const [busy, setBusy] = useState(false);
  if (!p) return null;
  const put = async (path: string, method: string, body?: object) => { setBusy(true); try { await api(path, { method, body }); reload(); onChanged(); } finally { setBusy(false); } };
  return (
    <div className="invest-prices">
      <label className="row check"><span className="grow">{t('Look up prices for holdings that have a ticker symbol')}</span><input type="checkbox" checked={p.on} disabled={busy} onChange={(e) => put('/api/prices', 'PUT', { on: e.target.checked })} /></label>
      <p className="sub">{p.on
        ? <>{t("Prices are checked a few times a day. A holding you typed in with a share count is valued at shares times the latest price; a holding your bank reports keeps the bank's own value.")} {p.last ? t('Last checked {when}: {found} of {asked} symbols had a price.', { when: new Date(p.last.at).toLocaleString(deviceLocale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), found: p.last.found, asked: p.last.asked }) + ' ' : ''}<button className="link" disabled={busy} onClick={() => put('/api/prices/refresh', 'POST')}>{busy ? t('Checking…') : t('Check now')}</button></>
        : <>{t("Off. Switching it on sends the ticker symbols of what you hold, and nothing else, to Yahoo Finance to ask the price. Without it, figures are your bank's latest or the ones you typed.")}</>}</p>
    </div>
  );
}

export function InvestmentsCard() {
  const { data, reload } = useData('/api/investments');
  if (!data || data.accounts.length === 0) return null;
  return (
    <section className="card">
      <div className="card-head"><h2>{t('Investments')}</h2><span className="num">{money(data.total)}</span></div>
      <Tuck q={t('What these figures are')}>{t("What each account holds and how its value has moved. A change in value includes money you paid in, which is shown beside it where Ledger can see it. Figures are your bank's latest, or the ones you typed, unless price look-ups are switched on below.")}</Tuck>
      {data.accounts.map((a: any) => <Account key={a.id} a={a} reload={reload} />)}
      <Prices onChanged={reload} />
    </section>
  );
}
