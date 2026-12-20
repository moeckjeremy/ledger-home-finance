import { useState } from 'react';
import { creditEnds } from '../creditLine';
import { api, cents, dayShort, money } from '../lib';
import { MoneyInput, More, offerUndo } from '../ui';
import { goTo } from '../go';
import { CatIcon } from '../icons';
import { t, plural, locale } from '../i18n';

/**
 * Accounts page, a credit card's "Card credits" (server/cardcredits.js).
 * One row per credit with money left: the amount left, right-aligned, and when it ends (a monthly one: when it
 * renews), amber within 14 days of its end and never red. Credits used up are one line of names. The fee line is
 * two plain figures with no color: Ledger records, it never says keep or cancel. At most four rows, then "Show all".
 */
const EVERY: [string, string][] = [['month', t('Every month')], ['quarter', t('Every quarter')], ['half', t('Twice a year')], ['year', t('Once a year')]];
// The month names in the chosen language, capitalized as a list item.
const MONTHS = Array.from({ length: 12 }, (_, i) => { const m = new Date(2000, i, 15).toLocaleDateString(locale(), { month: 'long' }); return m.charAt(0).toUpperCase() + m.slice(1); });
const SHOWN = 4;

export type Card = { account_id: number; name: string; fee: { amount: number; from: 'bank' | 'typed'; date?: string } | null; usedThisYear: number; credits: Credit[] };
type Credit = { id: number; name: string; amount: number; every: string; year_starts: number; matches: string; quiet: boolean; ends: string; renews: string; used: number; left: number; usedUp: boolean; near: boolean; rows: { id: number; date: string; merchant: string; amount: number; typed: boolean }[] };

/** The quiet line under a card's row: what is left of its credits, amber when one ends within 14 days. */
export function CardCreditsLine({ card, onOpen }: { card?: Card; onOpen: () => void }) {
  if (!card?.credits.length) return null;
  const left = card.credits.reduce((n, c) => n + c.left, 0);
  const near = card.credits.some((c) => c.near);
  return <small className="sub"><button type="button" className={`link cc-line ${near ? 'warn' : ''}`} onClick={onOpen}>{left > 0.005 ? t('Card credits: {amount} left', { amount: money(left) }) : t('Card credits: all used up')}</button></small>;
}

function Form({ accountId, c, onDone, onCancel }: { accountId: number; c?: Credit; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState({ name: c?.name || '', amount: c ? String(c.amount) : '', every: c?.every || 'year', year_starts: c?.year_starts || 1, matches: c?.matches || '' });
  const [err, setErr] = useState('');
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const body = { ...f, amount: Number(f.amount), account_id: accountId };
      await api(c ? `/api/card-credits/${c.id}` : '/api/card-credits', { method: c ? 'PATCH' : 'POST', body });
      onDone();
    } catch (e: any) { setErr(e.message || t('Could not save the credit.')); }
  };
  return (
    <form className="cc-form" onSubmit={save} noValidate>
      <div className="add-grid">
        <label className="field"><span>{t('Name')}</span><input type="text" value={f.name} maxLength={60} placeholder={t('Dining')} autoFocus onChange={(e) => { setF({ ...f, name: e.target.value }); setErr(''); }} /></label>
        <label className="field"><span>{t('Amount')}</span><MoneyInput value={f.amount} placeholder="150.00" onChange={(v) => { setF({ ...f, amount: v }); setErr(''); }} /></label>
        <label className="field"><span>{t('Renews')}</span><select value={f.every} onChange={(e) => setF({ ...f, every: e.target.value })}>{EVERY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        {f.every !== 'month' && <label className="field"><span>{t('Year starts in')}</span><select value={f.year_starts} onChange={(e) => setF({ ...f, year_starts: Number(e.target.value) })}>{MONTHS.map((m, i) => <option key={i} value={i + 1}>{i === 0 ? m : t('{month} (card anniversary)', { month: m })}</option>)}</select></label>}
        <label className="field" style={{ gridColumn: '1 / -1' }}><span>{t("Word on the bank's credit (optional)")}</span><input type="text" value={f.matches} maxLength={40} placeholder={f.name || t('dining')} onChange={(e) => setF({ ...f, matches: e.target.value })} /></label>
      </div>
      <small>{t('Credits on this card with this word in the description count toward the credit. Leave it empty to use the name.')}</small>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="add-actions"><button type="submit" className="primary">{c ? t('Save') : t('Add credit')}</button><button type="button" onClick={onCancel}>{t('Cancel')}</button></div>
    </form>
  );
}

function Matched({ c, onChanged }: { c: Credit; onChanged: () => void }) {
  const notIt = async (id: number, undo = false) => { try { await api(`/api/card-credits/${c.id}/not`, { method: 'POST', body: { transaction_id: id, undo } }); onChanged(); } catch { /* stays as it was */ } };
  if (!c.rows.length) return <small className="sub cc-rows">{c.every === 'month' ? t('Nothing counted yet this month.') : t('Nothing counted yet this period.')} {t('Ledger looks for "{word}" on money coming back on this card.', { word: c.matches || c.name })}</small>;
  return (
    <div className="cc-rows">
      {c.rows.map((r) => (
        <div key={r.id} className="row check-line">
          <span className="sub">{dayShort(r.date)}</span>
          <span className="grow wrap">{r.merchant}<small>{r.typed ? t('added by you') + ' · ' : ''}<button type="button" className="link" onClick={() => notIt(r.id)}>{t("That wasn't it")}</button></small></span>
          <span className="num good">+{cents(r.amount)}</span>
        </div>
      ))}
    </div>
  );
}

export function CardCredits({ accountId, card, onChanged, onClose }: { accountId: number; card?: Card; onChanged: () => void; onClose: () => void }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const [fee, setFee] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const credits = card?.credits || [];
  const live = credits.filter((c) => !c.usedUp);
  const usedUp = credits.filter((c) => c.usedUp);
  const shown = all ? live : live.slice(0, SHOWN);
  const done = () => { setAdding(false); setEditing(null); onChanged(); };
  const remove = async (c: Credit) => { try { const r = await api(`/api/card-credits/${c.id}`, { method: 'DELETE' }); onChanged(); offerUndo(t('{name} removed.', { name: c.name }), r.undo); } catch (e: any) { setErr(e.message || t('It could not be removed.')); } };
  const quiet = async (c: Credit) => { try { await api(`/api/card-credits/${c.id}/quiet`, { method: 'POST', body: { quiet: !c.quiet } }); onChanged(); } catch { /* stays as it was */ } };
  const saveFee = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api(`/api/accounts/${accountId}/annual-fee`, { method: 'PUT', body: { fee: fee === '' ? '' : Number(fee) } }); setFee(null); setErr(''); onChanged(); }
    catch (e: any) { setErr(e.message || t('Could not save the fee.')); }
  };
  const when = (c: Credit) => (c.every === 'month' ? t('renews {day}', { day: dayShort(c.renews) }) : t('ends {day}', { day: dayShort(c.ends) }));

  return (
    <div className="card-credits" data-go="card-credits">
      <div className="cc-head"><b>{t('Card credits')}</b><button type="button" className="link" onClick={onClose}>{t('Close')}</button></div>
      {!credits.length && !adding && <p className="sub">{t("Add the credits that come with this card, and Ledger keeps track of what's left before each one runs out.")}</p>}
      {shown.map((c) => editing === c.id ? <Form key={c.id} accountId={accountId} c={c} onDone={done} onCancel={() => setEditing(null)} /> : (
        <div key={c.id} className="cc-item">
          <div className="row cc-row">
            <button type="button" className="grow link-plain" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>{c.name}{c.used > 0 && <small>{t('{used} of {amount} used', { used: money(c.used), amount: money(c.amount) })}</small>}</button>
            <span className="cc-fig"><b className={`num ${c.near ? 'warn' : ''}`}>{t('{amount} left', { amount: money(c.left) })}</b><small className="sub">{when(c)}</small></span>
            <More name={c.name} sub={`${t('{amount} left', { amount: money(c.left) })} · ${when(c)}`} items={() => [
              { label: t('Edit'), run: () => setEditing(c.id) },
              { label: t('What counted'), hint: t('The money back Ledger matched with it'), run: () => setOpen(c.id) },
              { label: c.quiet ? t('Remind me about this one') : t("Don't remind me about this one"), hint: t('The line on the dashboard before it ends'), run: () => quiet(c) },
              { label: t('Remove'), danger: true, run: () => remove(c) },
            ]} />
          </div>
          {open === c.id && <Matched c={c} onChanged={onChanged} />}
        </div>
      ))}
      {live.length > SHOWN && <button type="button" className="link cc-all" onClick={() => setAll(!all)}>{all ? t('Show fewer') : t('Show all {n}', { n: live.length })}</button>}
      {usedUp.length > 0 && (
        <p className="sub cc-used">{t('Used up:')} {usedUp.map((c, i) => <span key={c.id}>{i > 0 && ', '}<button type="button" className="link-plain" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>{c.name}</button></span>)}</p>
      )}
      {usedUp.filter((c) => open === c.id).map((c) => <Matched key={c.id} c={c} onChanged={onChanged} />)}
      {(card?.fee || card?.usedThisYear) ? (
        <p className="cc-fee">{t('This year:')} {credits.length ? <>{t('{amount} in credits used', { amount: money(card.usedThisYear) })}{card.fee ? ' · ' : ''}</> : null}{card.fee ? t('{amount} annual fee', { amount: money(card.fee.amount) }) : ''}</p>
      ) : null}
      {adding ? <Form accountId={accountId} onDone={done} onCancel={() => setAdding(false)} /> : (
        <div className="cc-actions">
          <button type="button" onClick={() => setAdding(true)}>{t('Add a credit')}</button>
          {/* A typed fee wins over the bank's row, so it can always be changed. */}
          {fee === null && <button type="button" className="link" onClick={() => { setFee(card?.fee ? String(card.fee.amount) : ''); setErr(''); }}>{card?.fee ? t('Change the annual fee') : t('Add the annual fee')}</button>}
        </div>
      )}
      {fee !== null && (
        <form className="rename set-balance" onSubmit={saveFee}>
          <label>{t('Annual fee')}<MoneyInput value={fee} placeholder="95.00" onChange={setFee} /></label>
          <button type="submit" className="primary">{t('Save')}</button>
          <button type="button" onClick={() => setFee(null)}>{t('Cancel')}</button>
          {err && <small className="error">{err}</small>}
          <small>{t('A fee you type here is used, even if the bank shows a different one.')}</small>
        </form>
      )}
      {/* Web views swallow alert(): a failed remove shows here (security review, 2026-12-12). */}
      {err && fee === null && <p className="error" role="alert">{err}</p>}
    </div>
  );
}

/**
 * The dashboard's line, inside Needs a look: the soonest credit to end within 14 days with money
 * left, then "2 more credits end soon". It opens the card's credits on Accounts. "Don't remind me about this one" quiets that
 * credit only; it still shows on the card.
 */
export function CreditSoon({ soon, onQuiet }: { soon: { first: Credit & { card: string; account_id: number }; more: number }; onQuiet: () => void }) {
  const c = soon.first;
  const open = () => { try { sessionStorage.setItem('ledger-card-credits', String(c.account_id)); } catch { /* private window */ } goTo({ page: 'accounts', at: `[data-acct="${c.account_id}"]` }); };
  const quiet = async () => { try { await api(`/api/card-credits/${c.id}/quiet`, { method: 'POST', body: { quiet: true } }); onQuiet(); } catch { /* stays */ } };
  return (
    <div className="cc-soon">
      <button type="button" className="row needs-row link-plain" onClick={open} data-go="card-credit-soon">
        <CatIcon icon="💳" />
        <span className="grow">{creditEnds(c.name, dayShort(c.ends))}<small>{c.card}{soon.more > 0 ? ' · ' + plural(soon.more, '{n} more credit ends soon', '{n} more credits end soon') : ''}</small></span>
        <span className="num warn">{t('{amount} left', { amount: money(c.left) })}</span>
      </button>
      <div className="cc-quiet"><button type="button" className="link" onClick={quiet}>{t("Don't remind me about this one")}</button></div>
    </div>
  );
}
