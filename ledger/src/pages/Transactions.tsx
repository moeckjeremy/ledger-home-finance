import { CfoOwl } from './Cfo';
import { KindChips, KindWindow, kindLabel, MEALS_NOTE } from '../GigClaim';
import { Hint } from '../GoLinks';
import { GO, jump, goTo } from '../go';
import { at, setPage } from '../base';
import { EmojiPick } from '../icons';
import { CatIcon } from '../icons';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { addedToast, type Added } from '../addedToast';
import { clearOfFloating } from '../floatClear';
import { api, cents, money, dayLong, dayShort, useData, useGig, useOwners, handoff, budgetStartDay, periodLong, householdAddAccount } from '../lib';
import { CategoryPicker, Logo, LogoPicker, Roll, Sheet, SwipeRow, TxAmount, isPhone, offerUndo, pickReceipt, shrinkPicture, Tuck, sure, More, Empty, openIn, Swap } from '../ui';
import type { SheetItem } from '../ui';
import { GuideLink, showGuide } from '../GuideLink';
import { t, plural, locale, deviceLocale } from '../i18n';
import { tn } from '../tNodes';

// Payment apps and checks cover many unrelated things (a haircut one week,
// groceries the next), so a category chosen for one should never spread to the rest.
const MIXED_PAYEE = /venmo|cash ?app|paypal|square|zelle|apple pay|check #|check first|teller|withdrawal|deposit|transfer/i;

type ToastAction = { label: string; run: () => void };
type Toast = { text: string; note?: string; warn?: boolean; after?: string; actions?: ToastAction[]; added?: boolean } | null;
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const daysAgo = (date: string) => Math.floor((Date.parse(todayIso()) - Date.parse(date)) / 86400000);
// Matches WAITING_DAYS in server/waiting.js.
const WAITING_DAYS = 10;
const LAST_ACCOUNT = 'ledger-add-account';

function AddForm({ cats, accounts, onAdded, onClose, onNewCategory, start = 'out' }: { cats: any[]; accounts: any[]; onAdded: (added: Added) => void; onClose: () => void; onNewCategory?: () => void; start?: 'in' | 'out' }) {
  // Which way the money went. Until 2026-11-18 the category decided (an income category meant money
  // in), so a refund or a reimbursement filed under a spending category could only be entered as a
  // purchase. Now it is asked outright, and "Add a deposit" in the + menu starts on money in.
  const [dir, setDir] = useState<'in' | 'out'>(start);
  const firstOf = (kind: string) => String(cats.find((c) => c.kind === kind)?.id ?? cats[0]?.id ?? '');
  // Money in starts as a plain deposit, which counts as neither income nor spending; pay is chosen on purpose.
  const firstIn = () => String(cats.find((c) => c.key === 'Deposit')?.id ?? firstOf('income'));
  // A category made on the spot ("New category…" in the menu): its name and icon, created when the transaction is added.
  const [newCat, setNewCat] = useState({ name: '', icon: '' });
  // Start on the account used last time, so a debit card purchase is two fields and a tap.
  let last = '';
  try { last = localStorage.getItem(LAST_ACCOUNT) ?? ''; } catch { /* private window */ }
  // This device's own last account first; on a device that has never added one, the household's; then Cash.
  const cash = accounts.find((a) => String(a.id) === last) ?? accounts.find((a) => a.id === householdAddAccount()) ?? accounts.find((a) => a.type === 'cash') ?? accounts[0];
  const [dup, setDup] = useState(false);
  const [f, setF] = useState({ date: todayIso(), merchant: '', amount: '', category_id: start === 'in' ? firstIn() : firstOf('expense'), account_id: String(cash?.id ?? ''), notes: '' });
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: any) => { setF({ ...f, [k]: e.target.value }); setErr(''); setDup(false); };
  // Switching direction picks that direction's usual category; any category can then be chosen.
  const turn = (to: 'in' | 'out') => { setDir(to); setErr(''); setDup(false); setF((x) => ({ ...x, category_id: x.category_id === 'new' ? x.category_id : to === 'in' ? firstIn() : firstOf('expense') })); };
  // Choosing an income category means money in. (Money in under a spending category is a refund or reimbursement.)
  const pickCategory = (e: any) => { const c = cats.find((x) => String(x.id) === e.target.value); if (c?.kind === 'income') setDir('in'); set('category_id')(e); };
  const chosen = cats.find((c) => String(c.id) === f.category_id);
  const paidWith = accounts.find((a) => String(a.id) === f.account_id);
  const willWait = paidWith && paidWith.type !== 'cash' && !paidWith.manual;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.merchant.trim()) return setErr(dir === 'in' ? t('Enter where the money came from.') : t('Enter where the money went.'));
    if (!(Number(f.amount) > 0)) return setErr(t('Enter an amount above 0.'));
    if (!f.date) return setErr(t('Choose a date.'));
    if (f.category_id === 'new' && !newCat.name.trim()) return setErr(t('Give the new category a name.'));
    try {
      let categoryId = Number(f.category_id);
      if (f.category_id === 'new') {
        // Made first; if the transaction then can't be added, the category is kept and already chosen for the next try.
        const c = await api('/api/categories', { method: 'POST', body: newCat });
        categoryId = c.id;
        setF({ ...f, category_id: String(c.id) });
        onNewCategory?.();
      }
      const r = await api('/api/transactions', { method: 'POST', body: { ...f, amount: Number(f.amount), category_id: categoryId, account_id: Number(f.account_id), direction: dir, force: dup } });
      try { localStorage.setItem(LAST_ACCOUNT, f.account_id); } catch { /* private window */ }
      onAdded({ name: f.merchant.trim(), amount: Number(f.amount), into: dir === 'in', waiting: !!r.waiting, budget: r.budget ?? null });
    } catch (e: any) {
      setErr(e.message);
      setDup(!!e.duplicate);
    }
  };

  return (
    <form className="card add-form" ref={clearOfFloating} onSubmit={submit} noValidate>
      <div className="card-head"><h2>{t('Add a transaction')}</h2><GuideLink id="add" /></div>
      <div className="seg dir-pick" role="group" aria-label={t('Which way the money went')}>
        <button type="button" className={dir === 'out' ? 'on' : ''} aria-pressed={dir === 'out'} onClick={() => turn('out')}>{t('Money out')}</button>
        <button type="button" className={dir === 'in' ? 'on' : ''} aria-pressed={dir === 'in'} onClick={() => turn('in')}>{t('Money in')}</button>
      </div>
      <div className="add-grid">
        <label>{dir === 'in' ? t('From') : t('Description')}<input type="text" value={f.merchant} onChange={set('merchant')} placeholder={dir === 'in' ? t('Paycheck, refund, reimbursement') : t('Farmers market')} autoFocus /></label>
        <label>{t('Amount')}<input type="number" min="0" step="0.01" inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder="24.50" /></label>
        <label>{t('Date')}<input type="date" value={f.date} max={todayIso()} onChange={set('date')} /></label>
        <label>{t('Category')}
          <select value={f.category_id} onChange={pickCategory}>
            {cats.filter((c) => !c.hidden || String(c.id) === String(f.category_id)).map((c) => <option key={c.id} value={c.id}>{c.name}{c.kind === 'aside' ? ` ${t('(not counted)')}` : ''}</option>)}
            <option value="new">＋ {t('New category…')}</option>
          </select>
        </label>
        {f.category_id === 'new' && (
          <div className="new-cat-inline">
            <label>{t("New category's name")}<input type="text" value={newCat.name} maxLength={40} placeholder={t('Haircuts')} autoFocus onChange={(e) => { setNewCat({ ...newCat, name: e.target.value }); setErr(''); }} /></label>
            <EmojiPick value={newCat.icon} onChange={(v) => setNewCat({ ...newCat, icon: v })} />
          </div>
        )}
        <label>{dir === 'in' ? t('Into') : t('Paid with')}
          <select value={f.account_id} onChange={set('account_id')}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label>{t('Note')}<input type="text" value={f.notes} onChange={set('notes')} placeholder={t('Split with Sam')} /></label>
      </div>
      {dir === 'in' && chosen?.kind === 'expense' && <p className="sub">{t('Filed under {name}, this counts against that spending, the way a refund or a reimbursement should. Pay goes under Income.', { name: chosen.name })}</p>}
      {dir === 'in' && chosen?.key === 'Deposit' && <Tuck q={t('What a plain deposit is')}>{t("A plain deposit: it doesn't count as income or as spending. Use it for a gift, card rewards, money you moved, or anything you're unsure of. Choose Income for pay, or a spending category for a refund or reimbursement.")}</Tuck>}
      {willWait && dir === 'out' && <Tuck q={t('What happens when the bank lists it')}>{t("The bank will list this purchase itself in a day or two. Until then it shows as waiting for the bank, and the bank's entry replaces it, keeping your category and note. It doesn't change the account balance.")}</Tuck>}
      {willWait && dir === 'in' && <Tuck q={t('What happens when the bank lists it')}>{t("The bank will list this deposit itself in a day or two. Until then it shows as waiting for the bank and counts toward your checking estimate; the bank's entry then replaces it, keeping your category and note. If the bank holds part of a deposit, the estimate runs ahead until the hold clears.")}</Tuck>}
      {err && <p className="error" role="alert">{err}</p>}
      <div className="add-actions">
        <button type="submit" className="primary">{dup ? t('Add anyway') : dir === 'in' ? t('Add deposit') : t('Add transaction')}</button>
        <button type="button" onClick={onClose}>{t('Cancel')}</button>
      </div>
    </form>
  );
}

/**
 * Deposits that were filed as income before Ledger stopped assuming every deposit is pay, and that
 * don't match a payday or a side gig. The household says which really are income; the rest move to
 * "Other deposits". Nothing moves until they choose. Shown only while there are some.
 */
function DepositReview({ onChanged }: { onChanged: () => void }) {
  const { data, reload } = useData<{ rows: any[]; count: number; total: number }>('/api/deposits/review');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!data?.count) return null;
  const answer = async (ids: number[], income: boolean) => {
    setBusy(true);
    try { await api('/api/deposits/review', { method: 'POST', body: { ids, income } }); reload(); onChanged(); } finally { setBusy(false); }
  };
  const all = data.rows.map((r) => r.id);
  return (
    <section className="card deposit-review">
      <div className="row">
        <span className="grow wrap"><b>{plural(data.count, "{n} deposit is counted as income but doesn't match a paycheck", "{n} deposits are counted as income but don't match a paycheck")}</b>
          <small>{t('{amount} in all. Ledger used to treat every deposit as income. Say which of these really are; the rest become "Other deposits", which count as neither income nor spending.', { amount: cents(data.total) })}</small></span>
        <button onClick={() => setOpen(!open)}>{open ? t('Hide') : t('Review them')}</button>
      </div>
      {open && <>
        {data.rows.map((r) => (
          <div key={r.id} className="row">
            <span className="grow wrap">{r.merchant}<small>{dayShort(r.date)} · {r.account}{r.notes ? ` · ${r.notes}` : ''}</small></span>
            <span className="num good">+{cents(r.amount)}</span>
            <span className="review-answers">
              <button disabled={busy} onClick={() => answer([r.id], true)}>{t('Income')}</button>
              <button disabled={busy} onClick={() => answer([r.id], false)}>{t('Not income')}</button>
            </span>
          </div>
        ))}
        <div className="add-actions">
          <button disabled={busy} onClick={async () => { if ((await sure(t('Move all {n} to "Other deposits"? They will stop counting as income.', { n: all.length })))) answer(all, false); }}>{t('None of these are income')}</button>
          <button disabled={busy} onClick={() => answer(all, true)}>{t('All of these are income')}</button>
        </div>
        <p className="guide-line"><GuideLink id="leave-out" /></p>
      </>}
    </section>
  );
}

/**
 * Purchases left in "Other" (server/catsuggest.js): Claude is shown the merchant names and the household's
 * categories and suggests where each belongs. Nothing moves until File is pressed.
 */
function OtherReview({ cats, onChanged }: { cats: any[]; onChanged: () => void }) {
  const { data, reload } = useData<{ merchants: number; purchases: number; total: number; canAsk: boolean; why: string }>('/api/categories/suggest');
  const [rows, setRows] = useState<any[] | null>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [remember, setRemember] = useState(true);
  const [hidden, setHidden] = useState(() => { try { return Number(localStorage.getItem('ledger-other-hide') || 0) > Date.now(); } catch { return false; } });
  // Looking at them and filing them by hand, shop by shop, with no AI involved.
  const [shops, setShops] = useState<any[] | null>(null);
  const [openShop, setOpenShop] = useState('');
  const [chosen, setChosen] = useState<Record<string, string>>({});
  // While the list is open the card stays, even once fewer than five are left, so the last tick can be seen.
  if (!data || ((data.purchases < 5 || hidden) && !rows && !shops)) return null;
  const expense = cats.filter((c) => c.kind === 'expense' || c.kind === 'aside');
  // Shops with a category chosen and not yet saved; with two or more, "Save all" saves them together.
  const ready = (shops || []).filter((x) => !x.filed && chosen[x.merchant]);
  const saveAll = async () => {
    setErr('');
    try {
      const r = await api('/api/categories/suggest/apply', { method: 'POST', body: { items: ready.map((x) => ({ merchant: x.merchant, category_id: Number(chosen[x.merchant]) })), remember } });
      const names = new Map(ready.map((x) => [x.merchant, expense.find((c) => String(c.id) === String(chosen[x.merchant]))?.name || t('its new category')]));
      setShops((shops || []).map((x) => (names.has(x.merchant) ? { ...x, filed: r.rules ? plural(x.count, '{n} purchase moved to {name}, and put there from now on', '{n} purchases moved to {name}, and put there from now on', { name: names.get(x.merchant)! }) : plural(x.count, '{n} purchase moved to {name}', '{n} purchases moved to {name}', { name: names.get(x.merchant)! }) } : x)));
      reload(); onChanged(); dispatchEvent(new CustomEvent('ledger-refresh'));
    } catch (e: any) { setErr(e.message); }
  };
  const allButton = ready.length > 1 ? <div className="add-actions other-all"><button className="primary" onClick={saveAll}>{t('Save all {n}', { n: ready.length })}</button><small>{t("{n} shops have a category chosen and aren't saved yet.", { n: ready.length })}</small></div> : null;
  const hideFor = (days: number) => { try { localStorage.setItem('ledger-other-hide', String(Date.now() + days * 86400000)); } catch { /* private window */ } setHidden(true); setShops(null); };
  const show = async () => {
    if (shops) return setShops(null);
    setErr('');
    try { setShops((await api('/api/categories/other')).shops); } catch (e: any) { setErr(e.message); }
  };
  const fileShop = async (m: string) => {
    if (!chosen[m]) return;
    setErr('');
    try {
      const r = await api('/api/categories/suggest/apply', { method: 'POST', body: { items: [{ merchant: m, category_id: Number(chosen[m]) }], remember } });
      // The shop stays in the list with a check mark, so it is plain that it was saved and where it went.
      const name = expense.find((c) => String(c.id) === String(chosen[m]))?.name || t('its new category');
      setShops((shops || []).map((x) => (x.merchant === m ? { ...x, filed: r.rules ? plural(r.moved, '{n} purchase moved to {name}, and put there from now on', '{n} purchases moved to {name}, and put there from now on', { name }) : plural(r.moved, '{n} purchase moved to {name}', '{n} purchases moved to {name}', { name }) } : x)));
      reload(); onChanged(); dispatchEvent(new CustomEvent('ledger-refresh'));
    } catch (e: any) { setErr(e.message); }
  };
  const ask = async () => {
    setErr(''); setNote(''); setBusy(t('Asking Claude…'));
    try {
      const r = await api('/api/categories/suggest', { method: 'POST' });
      setRows(r.suggestions.map((s: any) => ({ ...s, on: true })));
      if (!r.suggestions.length) setNote(t("Claude didn't recognize any of them well enough to suggest a category."));
      else if (r.unsure) setNote(t("{n} it wasn't sure about were left in Other.", { n: r.unsure }));
    } catch (e: any) { setErr(e.message); }
    setBusy('');
  };
  const set = (m: string, change: any) => setRows((rows || []).map((r) => (r.merchant === m ? { ...r, ...change } : r)));
  const picked = (rows || []).filter((r) => r.on);
  const file = async () => {
    setErr(''); setBusy(t('Saving…'));
    try {
      const r = await api('/api/categories/suggest/apply', { method: 'POST', body: { items: picked.map((p) => ({ merchant: p.merchant, category_id: Number(p.category_id) })), remember } });
      setRows(null); setNote(r.rules ? plural(r.moved, '{n} purchase filed, and Ledger will file those shops the same way from now on.', '{n} purchases filed, and Ledger will file those shops the same way from now on.') : plural(r.moved, '{n} purchase filed.', '{n} purchases filed.'));
      reload(); onChanged(); dispatchEvent(new CustomEvent('ledger-refresh'));
    } catch (e: any) { setErr(e.message); }
    setBusy('');
  };
  return (
    <section className="card deposit-review other-review">
      <div className="row">
        <span className="grow wrap"><b>{data.purchases === 1 ? plural(data.merchants, '{n} purchase from {shops} shop is filed under "Other"', '{n} purchase from {shops} shops is filed under "Other"', { n: data.purchases, shops: data.merchants }) : plural(data.merchants, '{n} purchases from {shops} shop are filed under "Other"', '{n} purchases from {shops} shops are filed under "Other"', { n: data.purchases, shops: data.merchants })}</b>
          <small>{t('{amount} in all.', { amount: cents(data.total) })}</small></span>
        {!rows && data.canAsk && <button disabled={!!busy} onClick={ask}><Swap>{busy || t('Suggest categories')}</Swap></button>}
        {!rows && <button data-go="other-show" onClick={show}>{shops ? t('Close the list') : t('Show them')}</button>}
        {!rows && <More name={t('Purchases filed under Other')} items={() => [
          { label: t('Hide for a month'), hint: t('On this device'), run: () => hideFor(30) },
          { label: t('Hide for good'), hint: t('On this device. Nothing changes: they simply stay in Other.'), run: () => hideFor(36500) },
        ]} />}
      </div>
      {!rows && data.canAsk && <Tuck q={t('How suggestions work')}>{t('Claude can suggest a category for each shop from its name. Only the names are sent, and you check every suggestion before anything moves.')}</Tuck>}
      {shops && !rows && <>
        <Tuck q={t('How this list works')}>{tn(t("Shop by shop, largest first. Tap a shop to see its purchases. Choose a category to move all of that shop's purchases out of Other, or leave any you like where they are: Other is a fine place for them. Choosing a category doesn't save by itself: press the {save} button that appears beside it (or {saveAll} once you've chosen several), and the shop turns into a green check mark saying where it went."), { save: <b>{t('Save')}</b>, saveAll: <b>{t('Save all')}</b> })}</Tuck>
        {shops.length === 0 && <p className="sub">{t('Nothing is left in Other.')}</p>}
        {allButton}
        {shops.map((sh) => sh.filed ? (
          <div key={sh.merchant} className="row other-filed" role="status"><span className="grow wrap"><b>✓ {sh.merchant}</b><small>{t('Saved: {what}.', { what: sh.filed })}</small></span></div>
        ) : (
          <div key={sh.merchant} className="other-shop">
            <div className="row">
              <button type="button" className="grow wrap other-shop-name" aria-expanded={openShop === sh.merchant} onClick={() => setOpenShop(openShop === sh.merchant ? '' : sh.merchant)}><span>{sh.merchant} {openShop === sh.merchant ? '▴' : '▾'}<small>{plural(sh.count, '{n} purchase', '{n} purchases')} · {cents(sh.total)} · {t('last {day}', { day: dayShort(sh.last) })}</small></span></button>
              <span className="review-answers"><CategoryPicker cats={expense} value={chosen[sh.merchant] || ''} blank={t('Choose a category…')} onChange={(id) => setChosen({ ...chosen, [sh.merchant]: String(id) })} label={t('Category for {name}', { name: sh.merchant })} />
                {chosen[sh.merchant] && <button className="primary" onClick={() => fileShop(sh.merchant)}>{t('Save')}</button>}</span>
            </div>
            {chosen[sh.merchant] && <small className="other-unsaved">{sh.count === 1 ? t('Not saved yet: press Save to move this purchase.') : t('Not saved yet: press Save to move these {n} purchases.', { n: sh.count })}</small>}
            {openShop === sh.merchant && <div className="other-shop-list">{sh.purchases.map((p: any) => <div key={p.id} className="row"><span className="grow">{dayShort(p.date)}<small>{p.account}</small></span><span className="num">{cents(p.amount)}</span></div>)}{sh.count > sh.purchases.length && <small>{t('and {n} older', { n: sh.count - sh.purchases.length })}</small>}</div>}
          </div>
        ))}
        {allButton}
        {shops.length > 0 && <label className="other-pick"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> <span>{t('Put these shops in the same category from now on')}</span></label>}
      </>}
      {!rows && !data.canAsk && <Tuck q={t('Suggested categories')}><Hint text={data.why} /></Tuck>}
      {rows && rows.length > 0 && <>
        {rows.map((r) => (
          <div key={r.merchant} className="row">
            <label className="grow wrap other-pick"><input type="checkbox" checked={r.on} onChange={(e) => set(r.merchant, { on: e.target.checked })} /> <span>{r.merchant}<small>{plural(r.count, '{n} purchase', '{n} purchases')} · {cents(r.total)} · {t('last {day}', { day: dayShort(r.last) })}</small></span></label>
            <span className="review-answers"><CategoryPicker cats={expense} value={r.category_id} onChange={(id) => set(r.merchant, { category_id: id })} label={t('Category for {name}', { name: r.merchant })} /></span>
          </div>
        ))}
        <label className="hint-every"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> {t('Put these shops in the same category from now on')}</label>
        <div className="add-actions">
          <button className="primary" disabled={!!busy || !picked.length} onClick={file}><Swap>{busy || plural(picked.length, 'Save {n} shop', 'Save {n} shops')}</Swap></button>
          <button disabled={!!busy} onClick={() => setRows(null)}>{t('Cancel')}</button>
        </div>
      </>}
      {note && <p className="sub" role="status">{note}</p>}
      {err && <p className="error" role="alert">{err}</p>}
    </section>
  );
}

// Kinds of account a purchase is never paid from (the server refuses them too: NOT_PAID_FROM in server/index.js).
const NOT_PAID_FROM = ['property', 'insurance', 'auto', 'mortgage', 'loan'];

/** Correcting an entry you typed in: its name, amount, date and the account it was paid with. The bank's own entries can't be changed. */
function EditForm({ tx, accounts = [], onDone, onClose }: { tx: any; accounts?: any[]; onDone: () => void; onClose: () => void }) {
  const [f, setF] = useState({ merchant: tx.merchant, amount: Math.abs(tx.amount).toFixed(2), date: tx.date, account_id: String(tx.account_id) });
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: any) => { setF({ ...f, [k]: e.target.value }); setErr(''); };
  // A transfer's two halves belong to their two accounts, so a transfer keeps its account.
  const movable = tx.pair == null && accounts.length > 1;
  const choices = accounts.filter((a) => !NOT_PAID_FROM.includes(a.type) || a.id === tx.account_id);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body: any = { merchant: f.merchant, amount: Number(f.amount), date: f.date };
    if (movable && f.account_id !== String(tx.account_id)) body.account_id = Number(f.account_id);
    try { await api(`/api/transactions/${tx.id}`, { method: 'PATCH', body }); onDone(); } catch (e: any) { setErr(e.message); }
  };
  return (
    <form className="split-form edit-form" onSubmit={save} noValidate>
      <b>{tx.amount > 0 ? t('Change this deposit') : t('Change this entry')}</b>
      <div className="edit-fields">
        <label>{t('Name')}<input type="text" value={f.merchant} maxLength={120} onChange={set('merchant')} autoFocus /></label>
        <label>{t('Amount')}<input type="number" min="0" step="0.01" inputMode="decimal" value={f.amount} onChange={set('amount')} /></label>
        <label>{t('Date')}<input type="date" value={f.date} max={todayIso()} onChange={set('date')} /></label>
        {movable && (
          <label>{tx.amount > 0 ? t('Into') : t('Paid with')}
            <select value={f.account_id} onChange={set('account_id')} data-go="edit-account">
              {choices.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="add-actions"><button type="submit" className="primary">{t('Save')}</button><button type="button" onClick={onClose}>{t('Cancel')}</button></div>
    </form>
  );
}

/**
 * A transfer you've already made in your bank's app, entered here so the
 * balances and forecast catch up before the bank reports it.
 */
function TransferForm({ accounts, onAdded, onClose }: { accounts: any[]; onAdded: (text: string) => void; onClose: () => void }) {
  const own = accounts.filter((a) => ['checking', 'savings'].includes(a.type));
  const cards = accounts.filter((a) => a.type === 'credit');
  const checking = own.find((a) => a.type === 'checking');
  // "Record a payment" on the Debt page lands here with the card already chosen.
  const [f, setF] = useState(() => {
    let card = '';
    try { card = sessionStorage.getItem('ledger-pay-debt') || ''; } catch { /* private window */ }
    if (card && cards.some((a) => String(a.id) === card)) return { from: String(checking?.id ?? own[0]?.id ?? ''), to: card, amount: '', date: todayIso() };
    return { from: String(own.filter((a) => a.type === 'savings').sort((a, b) => (b.balance ?? 0) - (a.balance ?? 0))[0]?.id ?? ''), to: String(checking?.id ?? ''), amount: '', date: todayIso() };
  });
  // Reached from "Record a payment" on the Debt page: Cancel goes back there.
  const [fromDebt] = useState(() => { try { return !!sessionStorage.getItem('ledger-pay-debt'); } catch { return false; } });
  useEffect(() => { try { sessionStorage.removeItem('ledger-pay-debt'); } catch { /* private window */ } }, []);
  const paying = cards.some((a) => String(a.id) === f.to);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: any) => { setF({ ...f, [k]: e.target.value }); setErr(''); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.from || !f.to) return setErr(t('Choose both accounts.'));
    if (f.from === f.to) return setErr(t('Choose two different accounts.'));
    if (!(Number(f.amount) > 0)) return setErr(t('Enter an amount above 0.'));
    setBusy(true);
    try {
      const r = await api('/api/transfers', { method: 'POST', body: { from: Number(f.from), to: Number(f.to), amount: Number(f.amount), date: f.date } });
      onAdded(t("{amount} from {from} to {to} recorded. The bank's entries will replace it when they arrive.", { amount: cents(r.amount), from: r.from, to: r.to }));
    } catch (x: any) { setErr(x.message); setBusy(false); }
  };
  return (
    <form className="card add-form" ref={clearOfFloating} onSubmit={submit} noValidate>
      <div className="card-head"><h2>{paying ? t('Record a card payment') : t('Record a transfer')}</h2></div>
      <p className="sub first">{paying
        ? t("Ledger can't move money. Make the payment with your bank or card, then enter it here: it comes out of your checking forecast straight away and counts toward what you've paid on the card this month. Any amount, as often as you like.")
        : t("Ledger can't move money. Make the transfer in your bank's app, then enter it here so the balance and forecast are right straight away.")}</p>
      <div className="add-grid">
        <label>{t('From')}
          <select value={f.from} onChange={set('from')}>
            {own.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label>{t('To')}
          <select value={f.to} onChange={set('to')}>
            {own.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            {cards.length > 0 && <optgroup label={t('Pay a card')}>{cards.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</optgroup>}
          </select>
        </label>
        <label>{t('Amount')}<input type="number" min="0" step="0.01" inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder="250.00" autoFocus /></label>
        <label>{t('Date')}<input type="date" value={f.date} max={todayIso()} onChange={set('date')} /></label>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="add-actions">
        <button type="submit" className="primary" disabled={busy}>{paying ? t('Record payment') : t('Record transfer')}</button>
        <button type="button" onClick={() => { onClose(); if (fromDebt) setPage('#debt'); }}>{t('Cancel')}</button>
      </div>
    </form>
  );
}

const shrink = shrinkPicture;

/**
 * Several purchases at once: Claude reads a screenshot of the bank's list and
 * the rows come back here to check before anything is added.
 */
/**
 * While a picture is being read: the CFO's owl looking over a receipt. Since 2026-11-29 he holds the sheet in his wings (the picture just taken, shrunk) and reads it line by
 * line; when the reading comes back he looks up and a check mark lands. Small transforms only, no blur.
 */
/** A made-up till receipt drawn in the page, for the look around. Keep it in step with SAMPLE_ITEMS in server/scan.js. */
function sampleReceipt(): string {
  const items: [string, number][] = [['Milk', 4.29], ['Bread', 3.49], ['Chicken', 11.87], ['Apples', 5.2], ['Coffee', 9.99], ['Pain reliever', 8.49], ['T-shirt', 14]];
  try {
    const c = document.createElement('canvas'); c.width = 360; c.height = 520;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fbfaf6'; g.fillRect(0, 0, 360, 520);
    g.fillStyle = '#1d1d1f'; g.textAlign = 'center'; g.font = 'bold 26px Menlo, monospace'; g.fillText('CORNER MARKET', 180, 52);
    g.font = '15px Menlo, monospace'; g.fillText('Thank you for shopping', 180, 78);
    g.textAlign = 'left'; g.font = '18px Menlo, monospace';
    let y = 130;
    for (const [name, amount] of items) { g.textAlign = 'left'; g.fillText(name, 28, y); g.textAlign = 'right'; g.fillText(amount.toFixed(2), 332, y); y += 38; }
    g.fillRect(28, y - 14, 304, 2); y += 26;
    g.font = 'bold 22px Menlo, monospace'; g.textAlign = 'left'; g.fillText('TOTAL', 28, y); g.textAlign = 'right'; g.fillText(items.reduce((a, x) => a + x[1], 0).toFixed(2), 332, y);
    return c.toDataURL('image/png');
  } catch { return ''; }
}

function OwlReading({ picture, done }: { picture: string; done: boolean }) {
  // Inside the iPhone app the phone gives its small "done" tap as he looks up.
  useEffect(() => {
    // The iPhone and Mac apps listen for this and play the payment chime; a browser does nothing with it.
    if (done) dispatchEvent(new Event('ledger-receipt-read'));
    if (!done || !(window as any).ledgerApp) return;
    try { (window as any).webkit?.messageHandlers?.ledger?.postMessage({ type: 'haptic', kind: 'success' }); } catch { /* not in the app */ }
  }, [done]);
  return (
    <div className="owl-reading" role="status">
      <span className="owl-reading-art">
        <CfoOwl size={150} reading done={done} paper={picture} />
      </span>
      {done ? <span>{t('Got it')}</span> : <span>{t('Your CFO is reading your receipt')}<span className="cfo-dots"><i /><i /><i /></span></span>}
    </div>
  );
}

/**
 * What was just read, said in a sentence before the rows that can be corrected: where, how much, what for
 * and which account. Nothing is added until the button below is pressed, and the sentence says so.
 */
function ReadSummary({ rows, cats, account }: { rows: any[]; cats: any[]; account: string }) {
  const name = (id: any) => cats.find((c) => String(c.id) === String(id))?.name || t('Other');
  const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : t('{a} and {b}', { a: xs.slice(0, -1).join(', '), b: xs[xs.length - 1] }));
  const one = rows.length === 1 ? rows[0] : null;
  let said: React.ReactNode;
  if (one) {
    const lines: any[] = one.lines || [];
    const kinds = [...new Set(lines.map((x) => String(x.category_id)))];
    const what = lines.length === 1 ? tn(t('for {item} ({category})'), { item: <b>{lines[0].name}</b>, category: name(lines[0].category_id) })
      : kinds.length > 1 ? tn(t('for {n} items across {categories}'), { n: lines.length, categories: <b>{list(kinds.map(name))}</b> })
      : lines.length > 1 ? tn(t('for {n} items of {category}'), { n: lines.length, category: <b>{name(kinds[0])}</b> })
      : tn(t('under {category}'), { category: <b>{name(one.category_id)}</b> });
    const money = cents(Math.abs(Number(one.amount) || 0));
    const parts = { amount: <b>{money}</b>, shop: <b>{one.merchant}</b>, account: <b>{account}</b>, what, day: one.date ? dayShort(one.date) : '' };
    said = one.direction === 'in'
      ? tn(account ? t('You received {amount} from {shop}, into your {account}.') : t('You received {amount} from {shop}.'), parts)
      : tn(one.date
        ? (account ? t('You made a purchase at {shop} {what} for {amount} on {day}, using your {account}.') : t('You made a purchase at {shop} {what} for {amount} on {day}.'))
        : (account ? t('You made a purchase at {shop} {what} for {amount}, using your {account}.') : t('You made a purchase at {shop} {what} for {amount}.')), parts);
  } else {
    const fresh = rows.filter((r) => !r.already).length;
    const found = { n: <b>{t('{n} transactions', { n: rows.length })}</b>, account: <b>{account}</b> };
    said = <>{tn(account ? t('I found {n} for your {account}') : t('I found {n}'), found)}{fresh < rows.length ? plural(rows.length - fresh, '; {n} is already in Ledger and left unchecked', '; {n} are already in Ledger and left unchecked') : null}.</>;
  }
  const known = one?.already;
  return (
    <div className="read-summary" data-go="read-summary">
      <CfoOwl size={52} />
      <p><b>{one ? t('Receipt read!') : t('All read!')}</b> {said} {known ? (known === 'bank' ? t('Your bank has already recorded this one, so nothing new will be added.') : t('You have already recorded this one, so nothing new will be added.')) : t('Nothing is added yet: change anything below that I got wrong, then add it.')}</p>
    </div>
  );
}

// Shop names and wording that mean fuel, for a receipt whose items weren't filed under the gas category.
const FUEL = /fuel|gasoline|unleaded|diesel|\bgas\b|shell|exxon|mobil|chevron|texaco|\bbp\b|valero|circle ?k|murphy|kum ?& ?go|casey|love'?s|speedway|marathon|phillips|conoco|sunoco|citgo|quiktrip|racetrac|sheetz|wawa|kwik|\barco\b|sinclair|costco gas|sam'?s fuel/i;

/**
 * After a fuel receipt is read: your CFO asks for the odometer reading (filling up
 * is when someone is standing by the car with Ledger open). The reading is kept with the vehicle and, once
 * there are two a couple of months apart, tells Ledger how much the vehicle is really driven, which is what
 * sets how fast its value is lowered. Entirely optional: "Not now" puts it away and the purchase is added as usual.
 */
function FuelAsk({ row, cats }: { row: any; cats: any[] }) {
  const { data: cars } = useData<any[]>('/api/vehicles');
  const [car, setCar] = useState('');
  const [miles, setMiles] = useState('');
  const [said, setSaid] = useState('');
  const [err, setErr] = useState('');
  const [gone, setGone] = useState(false);
  const gasIds = new Set(cats.filter((c) => /^gas\b/i.test(c.key || c.name)).map((c) => String(c.id)));
  const fuel = row.direction !== 'in' && (FUEL.test(row.merchant || '') || gasIds.has(String(row.category_id)) || (row.lines || []).some((l: any) => gasIds.has(String(l.category_id)) || FUEL.test(l.name || '')));
  if (!fuel || gone || !cars?.length) return null;
  const chosen = cars.find((c) => String(c.id) === car) || cars[0];
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    try { const r = await api(`/api/vehicles/${chosen.id}/odometer`, { method: 'POST', body: { miles, date: row.date } }); setSaid(r.said); }
    catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="read-summary fuel-ask" data-go="fuel-ask">
      <CfoOwl size={44} />
      {said ? <p>{said}</p> : (
        <form onSubmit={save} noValidate>
          <p><b>{t('A fill-up?')}</b> {cars.length === 1 ? tn(t("If you're by the car, tell me what the odometer says and I'll keep the mileage for {name} up to date."), { name: <b>{chosen.name}</b> }) : t("If you're by the car, tell me what the odometer says and I'll keep the mileage for it up to date.")} {chosen.lowering ? t("It helps Ledger judge how much it's driven, which sets how fast its value is lowered.") : t("It's then at hand when you check its value on Kelley Blue Book.")}{chosen.last ? ` ${t('Last time: {miles} miles on {day}.', { miles: Number(chosen.last.miles).toLocaleString(deviceLocale()), day: dayShort(chosen.last.date) })}` : ''}</p>
          <div className="fuel-ask-fields">
            {cars.length > 1 && <select value={String(chosen.id)} onChange={(e) => setCar(e.target.value)} aria-label={t('Which vehicle')}>{cars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
            <input type="text" inputMode="numeric" value={miles} placeholder={t('Odometer, in miles')} aria-label={t('Odometer reading in miles')} onChange={(e) => { setMiles(e.target.value.replace(/[^0-9,]/g, '')); setErr(''); }} />
            <button type="submit" className="primary" disabled={!miles}>{t('Save mileage')}</button>
            <button type="button" className="link" onClick={() => setGone(true)}>{t('Not now')}</button>
          </div>
          {err && <small className="error" role="alert">{err}</small>}
        </form>
      )}
    </div>
  );
}

function ScanForm({ cats, accounts, onAdded, onClose }: { cats: any[]; accounts: any[]; onAdded: (added: number, failed: number) => void; onClose: () => void }) {
  const banks = accounts.filter((a) => a.type !== 'cash' && a.type !== 'insurance' && !a.manual);
  let last = '';
  try { last = localStorage.getItem(LAST_ACCOUNT) ?? ''; } catch { /* private window */ }
  const [accountId, setAccountId] = useState(String((banks.find((a) => String(a.id) === last) ?? banks.find((a) => a.type === 'checking') ?? banks[0])?.id ?? ''));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [rows, setRows] = useState<any[] | null>(null);
  // The picture just read. A receipt's picture is kept with its purchase; a bank screenshot's is not.
  const [picture, setPicture] = useState('');
  // After a reading comes back the owl looks up and a check mark lands, then the sentence takes its place.
  const [settled, setSettled] = useState(true);
  useEffect(() => {
    if (!rows || settled) return;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const tx = setTimeout(() => setSettled(true), still ? 0 : 1250);
    return () => clearTimeout(tx);
  }, [rows, settled]);
  const keep = (id: number) => api(`/api/transactions/${id}/receipt`, { method: 'POST', body: { image: picture } }).catch(() => {});
  const { data: ai } = useData<any>('/api/recap/settings');

  const read = async (file: Blob | null | undefined) => {
    if (!file || busy) return;
    // In a look around with no AI, a real photo has nothing to read it: the form offers the made-up receipt instead.
    if ((window as any).ledgerMadeUp && !ai?.hasKey) return;
    setErr(''); setRows(null); setSettled(false); setBusy(true);
    try {
      const image = await shrink(file).catch(() => { throw new Error(t("That file isn't a picture the app can read. Use a PNG or JPEG screenshot.")); });
      setPicture(image);
      const r = await api('/api/transactions/scan', { method: 'POST', body: { image, account_id: Number(accountId) } });
      if (!r.items.length) setErr(t("Claude didn't find any transactions in that picture."));
// A receipt arrives with its items (`lines`: name, amount, category). The suggested split is worked
      // out from them, so moving an item to another category here changes the split.
      else setRows(r.items.map((it: any, i: number) => { const lines = (it.lines ?? []).map((x: any) => ({ ...x, category_id: String(x.category_id) })); return { ...it, key: i, on: !it.already, lines, split: new Set(lines.map((x: any) => x.category_id)).size > 1, showLines: false }; }));
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  // A look around with made-up figures: a made-up receipt is "read" with no key and nothing sent anywhere.
  const madeUp = !!(window as any).ledgerMadeUp;
  const readSample = async () => {
    if (busy) return;
    setErr(''); setRows(null); setSettled(false); setBusy(true);
    try {
      setPicture(sampleReceipt());
      const r = await api('/api/transactions/scan', { method: 'POST', body: { sample: true, account_id: Number(accountId) } });
      setRows(r.items.map((it: any, i: number) => { const lines = (it.lines ?? []).map((x: any) => ({ ...x, category_id: String(x.category_id) })); return { ...it, key: i, on: !it.already, lines, split: new Set(lines.map((x: any) => x.category_id)).size > 1 }; }));
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  // A photo just taken from the "+" menu arrives here and is read at once.
  useEffect(() => {
    const take = () => { const photo = handoff.photo; if (photo) { handoff.photo = null; read(photo); } };
    take();
    addEventListener('ledger-photo', take);
    return () => removeEventListener('ledger-photo', take);
  }, []);

  // A screenshot on the clipboard can be pasted straight in.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
      if (item) { e.preventDefault(); read(item.getAsFile()); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const edit = (key: number, change: object) => setRows((rs) => rs!.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const chosen = rows?.filter((r) => r.on) ?? [];
  // The parts of a split, worked out from the receipt's items: one per category, largest first.
  const partsOf = (r: any): { category_id: string; amount: number }[] => {
    const by = new Map<string, number>();
    for (const x of r.lines) by.set(x.category_id, (by.get(x.category_id) || 0) + x.amount);
    return [...by].map(([category_id, amount]) => ({ category_id, amount: Math.round(amount * 100) / 100 })).sort((a, b) => b.amount - a.amount);
  };
  // The first part is "the rest": the total less the other parts (so it follows the total if you correct it).
  const restOf = (r: any) => Math.round((Number(r.amount) - partsOf(r).slice(1).reduce((a, p) => a + p.amount, 0)) * 100) / 100;
  // Move one item, or every item of a category, to another category.
  const moveLine = (r: any, n: number, to: string) => { const lines = r.lines.map((x: any, j: number) => (j === n ? { ...x, category_id: to } : x)); edit(r.key, { lines, split: new Set(lines.map((x: any) => x.category_id)).size > 1 }); };
  const movePart = (r: any, from: string, to: string) => { const lines = r.lines.map((x: any) => (x.category_id === from ? { ...x, category_id: to } : x)); edit(r.key, { lines, split: new Set(lines.map((x: any) => x.category_id)).size > 1 }); };
  const catName = (id: string) => { const c = cats.find((x) => String(x.id) === String(id)); return c ? `${c.icon} ${c.name}` : t('a category'); };

  // A receipt for a purchase the bank has already listed: split that purchase as suggested, without adding anything.
  const splitExisting = async (r: any) => {
    if (!(restOf(r) > 0)) return setErr(t('The items of {name} add up to more than its total. Check the amount.', { name: r.merchant }));
    setBusy(true); setErr('');
    try {
      await api('/api/transactions/categorize', { method: 'POST', body: { ids: [r.existing_id], category_id: Number(partsOf(r)[0].category_id) } });
      await api(`/api/transactions/${r.existing_id}/split`, { method: 'POST', body: { parts: partsOf(r).slice(1).map((p) => ({ category_id: Number(p.category_id), amount: p.amount })) } });
      if (picture) await keep(r.existing_id);
      edit(r.key, { done: true });
      dispatchEvent(new Event('ledger-refresh'));
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };

  const addAll = async () => {
    for (const r of chosen) {
      if (!r.merchant.trim()) return setErr(t('Every row you add needs a description.'));
      if (!(Number(r.amount) > 0)) return setErr(t('Enter an amount above 0 for {name}.', { name: r.merchant }));
      if (!r.date) return setErr(t('Choose a date for {name}.', { name: r.merchant }));
      if (r.split) {
        if (!(restOf(r) > 0)) return setErr(t('The items of {name} add up to more than its total. Check the amount.', { name: r.merchant }));
      }
    }
    setBusy(true);
    let added = 0, failed = 0;
    for (const r of chosen) {
      try {
        const made = await api('/api/transactions', { method: 'POST', body: { date: r.date, merchant: r.merchant, amount: Number(r.amount), category_id: Number(r.split ? partsOf(r)[0].category_id : r.category_id), account_id: Number(accountId), direction: r.direction, force: true } });
        added++;
        // The split is made straight after the purchase. If that step fails the purchase is still there, as one.
        if (r.lines.length && picture && made?.id) await keep(made.id);
        if (r.split && made?.id) await api(`/api/transactions/${made.id}/split`, { method: 'POST', body: { parts: partsOf(r).slice(1).map((p) => ({ category_id: Number(p.category_id), amount: p.amount })) } }).catch(() => {});
      } catch { failed++; }
    }
    try { localStorage.setItem(LAST_ACCOUNT, accountId); } catch { /* private window */ }
    setBusy(false);
    onAdded(added, failed);
  };

  return (
    <section className="card add-form" ref={clearOfFloating}>
      <div className="card-head"><h2>{t('Add from a receipt')}</h2><GuideLink id="receipt" /></div>
      {ai && !ai.hasKey && madeUp ? (
        <>
          <p className="sub first">{t("In your own Ledger, with AI on, you photograph a receipt and it's filed item by item.")}</p>
          <p className="sub">{t('Nothing here is sent anywhere.')}</p>
          {!rows && <div className="add-actions"><button className="primary" data-go="sample-receipt" disabled={busy} onClick={readSample}>{t('Read a sample receipt')}</button></div>}
        </>
      ) : ai && !ai.hasKey ? (
        <p className="sub first">{ai.limitNote || tn(t('This uses Claude to read the picture, so it needs an Anthropic API key. Add one in {link}.'), { link: <a href="#connections" onClick={jump(GO.ai)}>{t('Settings, "AI and logos"')}</a> })}</p>
      ) : (
        <>
          <p className="sub first">{t("Photograph a paper receipt, or upload a picture you already have: a receipt, or a screenshot of your bank's list of pending or recent purchases. Claude reads it for you to check before anything is added. The picture is sent to Anthropic to be read. A receipt's picture is then kept with its purchase, in your own copy of Ledger, so you can look at it later; a bank screenshot isn't kept.")}</p>
          <div className="add-grid">
            <label>{rows ? t('Account to add these to') : t('Account in the picture')}
              <select value={accountId} disabled={busy} onChange={(e) => setAccountId(e.target.value)}>
                {banks.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            <label>{t('Upload a receipt')}
              <input type="file" accept="image/*" disabled={busy} onChange={(e) => { read(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && (
              <label className="pick-photo" onClick={(e) => {
                // Inside the iPhone app, the app's own scanner takes it (finds the receipt, straightens it), as from the + menu.
                const w = window as any, app = w.ledgerApp?.scanner && w.webkit?.messageHandlers?.ledger;
                if (!app || busy) return;
                try { app.postMessage({ type: 'scan-receipt' }); e.preventDefault(); } catch { /* fall back to the camera */ }
              }}>{t('Read a receipt')}
                <input type="file" accept="image/*" capture="environment" disabled={busy} onChange={(e) => { read(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            )}
          </div>
          {!rows && !busy && <p className="sub">{t('Or copy a picture and paste it here.')}</p>}
        </>
      )}
      {((busy && !rows) || (rows && !settled)) && <OwlReading picture={picture} done={!!rows} />}
      {rows && settled && <ReadSummary rows={rows} cats={cats} account={accounts.find((a) => String(a.id) === accountId)?.name || ''} />}
      {rows && rows.length === 1 && <FuelAsk key={rows[0].merchant + rows[0].date} row={rows[0]} cats={cats} />}
      {rows && (
        <div className="scan-rows">
          {rows.map((r) => (
            <div key={r.key} className="scan-item">
            <div className={`scan-row ${r.on ? '' : 'off'}`}>
              <input type="checkbox" checked={r.on} onChange={(e) => edit(r.key, { on: e.target.checked })} aria-label={t('Add {name}', { name: r.merchant })} />
              <input type="date" value={r.date} max={todayIso()} onChange={(e) => edit(r.key, { date: e.target.value })} aria-label={t('Date for {name}', { name: r.merchant })} />
              <span className="scan-name">
                <input type="text" value={r.merchant} onChange={(e) => edit(r.key, { merchant: e.target.value })} aria-label={t('Description')} />
                {r.already === 'bank' && <small>{t('Already in your transactions from the bank')}</small>}
                {r.already === 'typed' && <small>{t('You already added this one')}</small>}
                {!r.already && r.direction === 'in' && <small>{t('Money in')}</small>}
              </span>
              {r.split ? <span className="scan-splitnote">{t('Split below')}</span> : <CategoryPicker cats={cats} value={r.category_id} onChange={(id) => edit(r.key, { category_id: id })} label={t('Category for {name}', { name: r.merchant })} />}
              <input type="number" min="0" step="0.01" inputMode="decimal" value={r.amount} onChange={(e) => edit(r.key, { amount: e.target.value })} aria-label={t('Amount for {name}', { name: r.merchant })} />
            </div>
            {(() => {
              const parts = partsOf(r);
              const forBank = !r.on && r.already === 'bank' && !!r.existing_id;
              if (r.done) return <p className="scan-split-off good" role="status">{t('Done. The purchase already in your transactions is now split across {n} categories.', { n: parts.length })}</p>;
              if (!r.lines.length || !(r.on || forBank)) return r.lines.length && r.already === 'bank' ? <p className="scan-split-off">{t('This purchase is already in your transactions and has been split before, so there is nothing to add.')}</p> : null;
              // Every item on the receipt, each with its category: change one and the split follows.
              const review = (
                <>
                  <button type="button" className="scan-lines-toggle" aria-expanded={r.showLines} onClick={() => edit(r.key, { showLines: !r.showLines })}>{plural(r.lines.length, 'Review the {n} item', 'Review the {n} items')}</button>
                  {r.showLines && createPortal(
                    // The items open in their own glass window, so the form underneath stays short.
                    <div className="about-overlay" onClick={() => edit(r.key, { showLines: false })}>
                      <div className="about-pop scan-pop" role="dialog" aria-modal="true" aria-label={t('Items on the {name} receipt', { name: r.merchant })} onClick={(e) => e.stopPropagation()}>
                        <header className="about-pop-head">
                          <h2>{r.merchant}</h2>
                          <button className="about-close" onClick={() => edit(r.key, { showLines: false })} aria-label={t('Close')}>×</button>
                        </header>
                        <div className="about-page">
                          <p className="sub">{plural(r.lines.length, "{n} item, {amount} in all. Change where any item is filed; amounts include each item's tax.", "{n} items, {amount} in all. Change where any item is filed; amounts include each item's tax.", { amount: cents(Number(r.amount)) })}</p>
                          <div className="scan-lines">
                            {r.lines.map((x: any, n: number) => (
                              <div key={n} className="scan-line">
                                <span className="scan-line-name">{x.name}</span>
                                <span className="num">{cents(x.amount)}</span>
                                <CategoryPicker cats={cats.filter((c) => c.kind === 'expense' || c.kind === 'aside')} value={x.category_id} onChange={(id) => moveLine(r, n, id)} label={t('Category for {name}', { name: x.name })} />
                              </div>
                            ))}
                          </div>
                        </div>
                        <footer className="about-pop-foot scan-pop-foot">
                          <span className="scan-pop-sum">{parts.map((p, i) => <span key={p.category_id}>{catName(p.category_id)} <b>{cents(i === 0 ? Math.max(0, restOf(r)) : p.amount)}</b></span>)}</span>
                          <button className="primary" onClick={() => edit(r.key, { showLines: false })}>{t('Done')}</button>
                        </footer>
                      </div>
                    </div>,
                    document.body,
                  )}
                </>
              );
              if (!r.split) return <div className="scan-split-off">{parts.length > 1 ? <>{t('Kept as one purchase.')} <button type="button" className="link" onClick={() => edit(r.key, { split: true })}>{t('Split it as suggested')}</button></> : <>{t('Everything on this receipt was filed under {category}.', { category: catName(parts[0].category_id) })}</>} {review}</div>;
              return (
                <div className="scan-split">
                  <div className="scan-split-head"><b>{forBank ? t('Suggested split for the purchase already there') : t('Suggested split')}</b>{r.on && <button type="button" className="link" onClick={() => edit(r.key, { split: false, category_id: parts[0].category_id })}>{t('Keep it as one purchase')}</button>}</div>
                  {parts.map((p, i) => (
                    <div key={p.category_id} className="split-part">
                      <span className="num scan-rest">{cents(i === 0 ? Math.max(0, restOf(r)) : p.amount)}</span>
                      <CategoryPicker cats={cats.filter((c) => c.kind === 'expense' || c.kind === 'aside')} value={p.category_id} onChange={(id) => movePart(r, p.category_id, id)} label={t('Category of part {n}', { n: i + 1 })} />
                      <small>{plural(r.lines.filter((x: any) => x.category_id === p.category_id).length, '{n} item', '{n} items')}</small>
                    </div>
                  ))}
                  {review}
                  {forBank && <div><button type="button" className="primary" disabled={busy} onClick={() => splitExisting(r)}>{t('Split that purchase this way')}</button></div>}
                  <small className="sub">{forBank && `${t('Your bank has already listed this purchase, so nothing new is added: this splits the one that is there.')} `}{t("Ledger sorted the receipt's items into your categories and put each tax line with the items it was charged on, as far as the receipt shows. Changing a category here moves every item in it; open the items to move just one.")}</small>
                </div>
              );
            })()}
            </div>
          ))}
          <p className="sub">{t("Check the amounts against the picture. Each one you add shows as waiting for the bank and is replaced by the bank's entry when it posts.")}</p>
        </div>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      <div className="add-actions">
        {rows && <button type="button" className="primary" disabled={busy || !chosen.length} onClick={addAll}>{busy ? t('Adding…') : plural(chosen.length, 'Add {n} transaction', 'Add {n} transactions')}</button>}
        <button type="button" onClick={onClose}>{rows ? t('Cancel') : t('Close')}</button>
      </div>
    </section>
  );
}

/**
 * Splits one purchase across categories. Each part takes an amount and a category; whatever is left
 * stays on the original in its own category. Nothing changes until "Split it".
 */
function SplitForm({ tx, cats, onDone, onClose }: { tx: any; cats: any[]; onDone: () => void; onClose: () => void }) {
  const [parts, setParts] = useState([{ category_id: '', amount: '' }]);
  const [err, setErr] = useState('');
  const own = Math.abs(tx.amount);
  const taking = parts.reduce((a, p) => a + (Number(p.amount) || 0), 0);
  const left = Math.round((own - taking) * 100) / 100;
  const set = (i: number, k: 'category_id' | 'amount', v: string) => { setParts(parts.map((p, j) => (j === i ? { ...p, [k]: v } : p))); setErr(''); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const filled = parts.filter((p) => p.amount !== '' || p.category_id !== '');
    if (!filled.length || filled.some((p) => !(Number(p.amount) > 0) || !p.category_id)) return setErr(t('Give each part an amount and a category.'));
    if (left <= 0) return setErr(t('Leave something for the original category. To move the whole purchase, change its category instead.'));
    try {
      await api(`/api/transactions/${tx.id}/split`, { method: 'POST', body: { parts: filled.map((p) => ({ category_id: Number(p.category_id), amount: Number(p.amount) })) } });
      onDone();
    } catch (e: any) { setErr(e.message); }
  };
  return (
    <form className="split-form" onSubmit={save} noValidate>
      <p className="guide-line"><GuideLink id="split" /></p>
      <p className="sub first">{t('Split {name}, {amount}. Say how much belongs somewhere else; the rest stays in {category}.', { name: tx.merchant, amount: cents(own), category: tx.category })}</p>
      {parts.map((p, i) => (
        <div key={i} className="split-part">
          <input type="number" min="0" step="0.01" inputMode="decimal" placeholder={t('Amount')} aria-label={t('Amount of part {n}', { n: i + 1 })} value={p.amount} onChange={(e) => set(i, 'amount', e.target.value)} autoFocus={i === 0} />
          <CategoryPicker cats={cats.filter((c) => c.kind === tx.kind || c.kind === 'transfer' || (c.kind === 'aside' && tx.kind === 'expense') || (c.kind === 'expense' && tx.kind === 'aside'))} value={p.category_id} onChange={(id) => set(i, 'category_id', id)} label={t('Category of part {n}', { n: i + 1 })} blank={t('Choose a category')} allowNew={tx.kind === 'expense'} />
          {parts.length > 1 && <button type="button" className="link" onClick={() => setParts(parts.filter((_, j) => j !== i))}>{t('Remove')}</button>}
        </div>
      ))}
      <div className="split-part split-rest"><input type="text" readOnly tabIndex={-1} aria-label={t('What stays in {category}', { category: tx.category })} className={left <= 0 ? 'bad' : ''} value={cents(Math.max(0, left))} /><span className="sub">{t('stays in {category}, worked out for you', { category: tx.category })}</span></div>
      <div className="add-actions">
        <button type="submit" className="primary">{t('Split it')}</button>
        {parts.length < 8 && <button type="button" onClick={() => setParts([...parts, { category_id: '', amount: '' }])}>{t('Add another part')}</button>}
        <button type="button" onClick={onClose}>{t('Cancel')}</button>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
    </form>
  );
}

export default function Transactions({ month, review = false, start = '' }: { month: string; review?: boolean; start?: string }) {
  const [q, setQ] = useState('');
  // The search that covers everything hands a purchase's words over here.
  useEffect(() => {
    const take = () => { try { const v = sessionStorage.getItem('ledger-tx-q'); if (v) { sessionStorage.removeItem('ledger-tx-q'); setQ(v); setSearching(true); setRange('all'); } } catch { /* private window */ } };
    take();
    addEventListener('ledger-tx-q', take);
    return () => removeEventListener('ledger-tx-q', take);
  }, []);
  const [category, setCategory] = useState('');
  const [account, setAccount] = useState('');
  const owners = useOwners();
  const [range, setRange] = useState<'month' | 'all'>('month');
  // The month before this one, when Ledger has it: an empty new month offers it by name.
  const { data: monthList } = useData<string[]>('/api/months');
  const before = (() => { const [y, mo] = month.split('-').map(Number); const d = new Date(y, mo - 2, 1); const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; return monthList?.includes(k) ? k : ''; })();
  const monthWord = (m: string) => (budgetStartDay() === 1 ? new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1, 1).toLocaleDateString(locale(), { month: 'long' }) : periodLong(m));
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [bulkCat, setBulkCat] = useState('');
  const [toast, setToast] = useState<Toast>(null);
  const [adding, setAdding] = useState(start === 'add' || start === 'deposit');
  const [addDir, setAddDir] = useState<'in' | 'out'>(start === 'deposit' ? 'in' : 'out');
  const [scanning, setScanning] = useState(start === 'scan');
  const [transferring, setTransferring] = useState(start === 'transfer');
  // The row whose fine print is showing (phone layout).
  const [open, setOpen] = useState<number | null>(null);
  // The purchase being split across categories, if any.
  const [splitting, setSplitting] = useState<number | null>(null);
  // The hand-added entry being corrected, if any.
  const [editing, setEditing] = useState<number | null>(null);
  // The purchase whose receipt picture is being looked at.
  const [receipt, setReceipt] = useState<number | null>(null);
  // Keeps a picture with a purchase the bank brought in, or any other without one.
  const addReceipt = (tx: any) => pickReceipt(tx.split_of || tx.id, (error) => { if (error) alert(error); else reload(); });
  // The round "+" button asks this page to open a form.
  useEffect(() => {
    const onAdd = (e: Event) => { const what = (e as CustomEvent).detail; setAddDir(what === 'deposit' ? 'in' : 'out'); setAdding(what === 'add' || what === 'deposit'); setScanning(what === 'scan'); setTransferring(what === 'transfer'); };
    addEventListener('ledger-add', onAdd);
    return () => removeEventListener('ledger-add', onAdd);
  }, []);
  // Arriving by #transactions/add opens the form once; tidy the address so a reload doesn't reopen it.
  useEffect(() => { if (start === 'add' || start === 'deposit' || start === 'scan' || start === 'transfer') history.replaceState(null, '', '#transactions'); }, [start]);
  const [claimedOnly, setClaimedOnly] = useState(false);
  const [reviewOnly, setReviewOnly] = useState(review);
  // A new category being created for one transaction.
  const [creating, setCreating] = useState<any>(null);
  const [newCat, setNewCat] = useState({ name: '', icon: '' });
  const [searching, setSearching] = useState(false);
  const filtersOn = [q.trim(), range === 'all', category, account, reviewOnly, claimedOnly].filter(Boolean).length;
  const [newErr, setNewErr] = useState('');

  const params = new URLSearchParams();
  if (range === 'month') params.set('month', month);
  if (q.trim()) params.set('q', q.trim());
  if (category) params.set('category', category);
  if (account.startsWith('who:')) params.set('who', account.slice(4)); else if (account) params.set('account', account);
  if (claimedOnly) params.set('claimed', '1');
  if (reviewOnly) params.set('review', '1');
  const { data: txs, error, reload: reloadTxs } = useData<any[]>(`/api/transactions?${params}`);
  // The same checking estimate the dashboard shows; refreshed whenever the list changes.
  const { data: est, reload: reloadEst } = useData<any>('/api/checking');
  const reload = () => { reloadTxs(); reloadEst(); };
  const { data: cats, reload: reloadCats } = useData<any[]>('/api/categories');
  const { data: acc } = useData<any>('/api/accounts');

  useEffect(() => setPicked(new Set()), [month, q, category, account, range, claimedOnly, reviewOnly]);
  useEffect(() => {
    if (!toast) return;
    // Messages with buttons stay up longer, so there's time to press Undo.
    const tx = setTimeout(() => setToast(null), toast.actions?.length ? 20000 : 6000);
    return () => clearTimeout(tx);
  }, [toast]);

  const days = useMemo(() => {
    const out: { date: string; items: any[] }[] = [];
    for (const tx of txs ?? []) {
      if (out.at(-1)?.date !== tx.date) out.push({ date: tx.date, items: [] });
      out.at(-1)!.items.push(tx);
    }
    return out;
  }, [txs]);

  /** Change categories on the server. Returns how many changed and what to send back to undo it. */
  const categorize = async (body: object): Promise<{ changed: number; undo: any }> => {
    try {
      const r = await api('/api/transactions/categorize', { method: 'POST', body });
      reload();
      return r;
    } catch (e: any) {
      setToast({ text: e.message });
      return { changed: 0, undo: null };
    }
  };
  const undoAction = (undo: any): ToastAction => ({
    label: t('Undo'),
    run: async () => {
      try {
        await api('/api/transactions/restore', { method: 'POST', body: undo });
        reload();
        setToast({ text: t('Undone.') });
      } catch (e: any) {
        setToast({ text: e.message });
      }
    },
  });

  /**
   * After one transaction is moved: always offer Undo, and offer to apply the
   * same category to the merchant's other transactions unless it's a payment
   * app or similar, where each payment is for something different.
   */
  const afterMove = async (tx: any, category_id: number, name: string, first: { undo: any }, text: string) => {
    if (!first.undo) return;
    const { n } = await api(`/api/merchant-count?merchant=${encodeURIComponent(tx.merchant)}`);
    const actions: ToastAction[] = [];
    if (n > 1 && !MIXED_PAYEE.test(tx.merchant)) {
      actions.push({
        label: t('Apply to all {n} from {name}', { n, name: tx.merchant }),
        run: async () => {
          const all = await categorize({ category_id, applyToMerchant: tx.merchant });
          if (!all.undo) return;
          // Undoing this should also put the first transaction back where it started.
          const original = new Map(first.undo.items.map((it: any) => [it.id, it.category_id]));
          const items = all.undo.items.map((it: any) => (original.has(it.id) ? { id: it.id, category_id: original.get(it.id) } : it));
          setToast({ text: t('{n} transactions from {name} are now {category}. Future ones will follow.', { n: all.changed, name: tx.merchant, category: name }), actions: [undoAction({ items, rule: all.undo.rule })] });
        },
      });
    }
    actions.push(undoAction(first.undo));
    setToast({ text, actions });
  };

  const changeOne = async (tx: any, category_id: number) => {
    const name = cats?.find((c) => c.id === category_id)?.name ?? t('the new category');
    const first = await categorize({ ids: [tx.id], category_id });
    await afterMove(tx, category_id, name, first, t('{name} moved to {category}.', { name: tx.merchant, category: name }));
  };

  const createAndApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCat.name.trim()) return setNewErr(t('Enter a name for the category.'));
    try {
      const c = await api('/api/categories', { method: 'POST', body: newCat });
      reloadCats();
      const tx = creating;
      setCreating(null);
      setNewCat({ name: '', icon: '' });
      const first = await categorize({ ids: [tx.id], category_id: c.id });
      await afterMove(tx, c.id, c.name, first, t('{category} created and applied to {name}.', { category: c.name, name: tx.merchant }));
    } catch (e: any) {
      setNewErr(e.message);
    }
  };

  const applyBulk = async () => {
    if (!bulkCat) return;
    const r = await categorize({ ids: [...picked], category_id: Number(bulkCat) });
    if (r.undo) setToast({ text: t('{n} transactions recategorized.', { n: r.changed }), actions: [undoAction(r.undo)] });
    setPicked(new Set());
    setBulkCat('');
  };

  // Claim a purchase, or a share of it, as a business expense of the side gig (stored as kind 'vipkid').
  const gig = useGig();
  // Every side gig a purchase can be claimed for (server/gigreport.js): the first has no id.
  const gigs: { id: number | null; name: string }[] = gig.on ? [{ id: null, name: gig.name }, ...(gig.extras || []).map((x: any) => ({ id: x.id, name: x.name }))] : [];
  const gigName = (id: any) => gigs.find((g) => (g.id ?? null) === (id ?? null))?.name || gig.name;
  const claimedFor = (tx: any) => (tx.deduct_kind === 'teaching' ? t('teaching') : gigName(tx.gig_id));
  const [kindFor, setKindFor] = useState<any>(null);
  const claim = async (tx: any, pct: number, kind: 'vipkid' | 'teaching' = tx.deduct_kind, gigId: number | null = tx.gig_id ?? null) => {
    const label = kind === 'teaching' ? t('teaching') : gigName(gigId);
    try {
      await api('/api/transactions/deduct', { method: 'POST', body: { id: tx.id, pct, kind, gig: gigId } });
      reload();
      const { n } = await api(`/api/merchant-count?merchant=${encodeURIComponent(tx.merchant)}`);
      const what = pct > 0 ? t('{pct}% of {name} claimed for {what}.', { pct, name: tx.merchant, what: label }) : t('{name} is no longer claimed.', { name: tx.merchant });
      const actions: ToastAction[] = [];
      if (n > 1 && !MIXED_PAYEE.test(tx.merchant)) {
        actions.push({
          label: pct > 0 ? t('Claim all {n} from {name}', { n, name: tx.merchant }) : t('Unclaim all {n} from {name}', { n, name: tx.merchant }),
          run: async () => {
            const r = await api('/api/transactions/deduct', { method: 'POST', body: { pct, kind, gig: gigId, applyToMerchant: tx.merchant } });
            reload();
            setToast({ text: pct > 0 ? t('{n} purchases from {name} claimed at {pct}%. Future ones will follow.', { n: r.changed, name: tx.merchant, pct }) : t('{n} purchases from {name} unclaimed.', { n: r.changed, name: tx.merchant }) });
          },
        });
      }
      // Undo puts this one purchase back to how it was claimed before.
      actions.push({
        label: t('Undo'),
        run: async () => {
          await api('/api/transactions/deduct', { method: 'POST', body: { id: tx.id, pct: tx.deduct_pct, kind: tx.deduct_kind, gig: tx.gig_id ?? null } });
          reload();
          setToast({ text: t('Undone.') });
        },
      });
      setToast({ text: what, actions });
    } catch (e: any) {
      setToast({ text: e.message });
    }
  };

  // Puts a split purchase back together as one.
  const unsplit = async (tx: any) => {
    try { await api(`/api/transactions/${tx.id}/unsplit`, { method: 'POST' }); reload(); } catch (e: any) { setToast({ text: e.message }); }
  };
  // Leave a transaction out of spending and income (a double-posted charge, say), or put it back.
  const leaveOut = async (tx: any, on: boolean) => {
    if (on && !(await sure(tx.amount > 0 ? t('Leave {name} ({amount}) out of your income? It stays in the list, and "Put back" undoes this.', { name: tx.merchant, amount: cents(Math.abs(tx.amount)) }) : t('Leave {name} ({amount}) out of your spending and budgets? It stays in the list, and "Put back" undoes this.', { name: tx.merchant, amount: cents(Math.abs(tx.amount)) })))) return;
    try {
      await api(`/api/transactions/${tx.id}/leave-out`, { method: 'POST', body: { on } });
      reload();
      setToast({ text: on ? t('{name} is left out of your totals.', { name: tx.merchant }) : t('{name} counts again.', { name: tx.merchant }) });
    } catch (e: any) { setToast({ text: e.message }); }
  };
  const asIncome = async (tx: any) => {
    try { await api(`/api/transactions/${tx.id}/income`, { method: 'POST' }); reload(); setToast({ text: t('{name} now counts as income.', { name: tx.merchant }) }); } catch (e: any) { setToast({ text: e.message }); }
  };
  const asRefund = async (tx: any) => {
    try { const r = await api(`/api/transactions/${tx.id}/refund`, { method: 'POST' }); alert(r.from ? t('Filed as a refund under {category}, so it comes off that spending (matched to {from}).', { category: r.category, from: r.from }) : t('Filed as a refund under {category}, so it comes off that spending.', { category: r.category })); reload(); } catch (e: any) { alert(e.message); }
  };
  const remove = async (tx: any) => {
    // No "are you sure": Undo is offered for a few seconds, and for ten minutes the server can put it back.
    try {
      const r = await api(`/api/transactions/${tx.id}`, { method: 'DELETE' });
      reload();
      setToast(null);
      offerUndo(r.both ? t('Transfer removed, both sides of it.') : t('{name} removed.', { name: tx.merchant }), r.undo);
    } catch (e: any) {
      setToast({ text: e.message });
    }
  };

  // The bank never listed a purchase you typed in: keep it as an ordinary hand-added transaction.
  const keep = async (tx: any) => {
    try {
      await api(`/api/transactions/${tx.id}`, { method: 'PATCH', body: { waiting: false } });
      reload();
      setToast({ text: t('{name} kept.', { name: tx.merchant }) });
    } catch (e: any) {
      setToast({ text: e.message });
    }
  };

  // What sliding a row left uncovers on a phone.
  const swipeActions = (tx: any) => {
    const canClaim = tx.amount < 0 && tx.kind === 'expense' && (gig.on || gig.teachers > 0 || tx.deduct_pct > 0);
    if (!canClaim && !tx.manual) return null;
    return (
      <>
        {canClaim && (tx.deduct_pct > 0
          ? <button className="quiet" onClick={() => claim(tx, 0)}>{t('Unclaim')}</button>
          : <>{gigs.map((g) => <button key={g.id ?? 0} onClick={() => claim(tx, 100, 'vipkid', g.id)}>{t('Claim for {name}', { name: g.name })}</button>)}{gig.teachers > 0 && <button onClick={() => claim(tx, 100, 'teaching')}>{t('Claim for teaching')}</button>}</>)}
        {tx.manual ? <button className="danger" onClick={() => remove(tx)}>{t('Remove')}</button> : null}
      </>
    );
  };

  // On a phone, tapping a row (or its "⋯") opens one sheet of large buttons in place of the fine print's
  // small links. The conditions here mirror the links further down: change them together.
  const [sheet, setSheet] = useState<number | null>(null);
  // On a computer the row's choices open as a small menu under its "⋯" (the redesign); on a phone, as the sheet.
  const [sheetAt, setSheetAt] = useState<DOMRect | null>(null);
  // On a phone the checking card is one line until tapped.
  const [estOpen, setEstOpen] = useState(false);
  const sheetFor = (tx: any): SheetItem[] => {
    const whole = !tx.split_of && !tx.parts && tx.kind !== 'transfer';
    const stale = tx.waiting && daysAgo(tx.date) > WAITING_DAYS;
    const expense = tx.amount < 0 && tx.kind === 'expense';
    return [
      !tx.split_of && !tx.parts && !tx.pending && !tx.waiting && tx.kind !== 'transfer' && Math.abs(tx.amount) >= 0.02 && { label: t('Split across categories'), run: () => { setSplitting(tx.id); setOpen(tx.id); } },
      tx.parts > 0 && { label: t('Split again'), run: () => setSplitting(tx.id) },
      (tx.split_of || tx.parts > 0) && { label: t('Undo the split'), run: () => unsplit(tx) },
      ...(expense && !tx.deduct_pct ? gigs.map((g) => ({ label: t('Claim for {name}', { name: g.name }), hint: t('A business expense on your taxes'), run: () => claim(tx, 100, 'vipkid', g.id) })) : []),
      expense && tx.deduct_pct > 0 && tx.deduct_kind !== 'teaching' && gig.on && { label: tx.cost_kind ? t('Kind: {kind}', { kind: kindLabel(tx.cost_kind) }) : t('Kind of cost'), hint: t('Equipment, meals, supplies, fees and dues, or other'), run: () => setKindFor(tx) },
      expense && !tx.deduct_pct && gig.teachers > 0 && { label: t('Claim for teaching'), hint: t('A classroom expense on your taxes'), run: () => claim(tx, 100, 'teaching') },
      expense && tx.deduct_pct > 0 && { label: t('Unclaim'), hint: t('{pct}% is claimed for {what}', { pct: tx.deduct_pct, what: claimedFor(tx) }), run: () => claim(tx, 0) },
      tx.cat_key === 'Deposit' && tx.amount > 0 && !tx.pending && !tx.split_of && { label: t("It's income"), hint: t('Not counted as income now'), run: () => asIncome(tx) },
      tx.amount > 0 && tx.kind !== 'expense' && (tx.kind !== 'transfer' || tx.cat_key === 'Deposit') && !tx.pending && !tx.split_of && { label: t("It's a refund"), hint: t('Comes off the spending it refunds'), run: () => asRefund(tx) },
      stale && { label: t('Keep it'), hint: t('Not found at the bank after {n} days', { n: WAITING_DAYS }), run: () => keep(tx) },
      (tx.waiting || tx.manual) && !stale && whole && { label: t('Edit'), hint: t('Name, amount, date or account'), run: () => { setEditing(tx.id); setOpen(tx.id); } },
      tx.receipt && { label: t('See the receipt'), run: () => setReceipt(tx.split_of || tx.id) },
      !tx.receipt && tx.amount < 0 && !tx.pending && { label: t('Add a receipt'), hint: t('A picture kept with this purchase'), run: () => addReceipt(tx) },
      { label: t('Change the icon'), run: () => dispatchEvent(new CustomEvent('ledger-logo-edit', { detail: { key: tx.merchant, label: String(tx.merchant).trim() } })) },
      tx.left_out ? { label: t('Put back in your totals'), run: () => leaveOut(tx, false) }
        : !tx.pending && whole && { label: t('Leave out'), hint: t('Out of your totals: for a charge posted twice, or one that should not count'), run: () => leaveOut(tx, true) },
      tx.kind !== 'transfer' && { label: t('Show me how these work'), hint: t('A short guide to Leave out, refund and income'), run: () => showGuide('leave-out') },
      (tx.waiting || tx.manual) && { label: t('Remove'), danger: true, run: () => remove(tx) },
    ];
  };
  const sheetSub = (tx: any) => [
    dayLong(tx.date), tx.account, tx.notes,
    tx.pending && t('pending'), tx.waiting && t('waiting for the bank'), !tx.waiting && tx.manual && t('added by you'),
    tx.left_out && t('left out of your totals'),
    tx.split_of && t('part of a {amount} purchase', { amount: cents(Math.abs(tx.whole)) }), tx.parts > 0 && t('split: {part} of a {amount} purchase', { part: cents(Math.abs(tx.amount)), amount: cents(Math.abs(tx.whole)) }),
  ].filter(Boolean).join(' · ');
  const sheetTx = sheet == null ? null : txs?.find((tx: any) => tx.id === sheet);

  const toggle = (id: number) =>
    setPicked((p) => {
      const n = new Set(p);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  return (
    <div>
      {/* A kept receipt, shown in the same glass window as the About topics. */}
      {kindFor && <KindWindow t={kindFor} onClose={() => setKindFor(null)} onDone={reload} />}
      {receipt != null && createPortal(
        <div className="about-overlay" onClick={() => setReceipt(null)}>
          <div className="about-pop scan-pop" role="dialog" aria-modal="true" aria-label={t('Receipt')} onClick={(e) => e.stopPropagation()}>
            <header className="about-pop-head"><h2>{t('Receipt')}</h2><button className="about-close" onClick={() => setReceipt(null)} aria-label={t('Close')}>×</button></header>
            <div className="about-page receipt-view"><img src={at(`/api/transactions/${receipt}/receipt`)} alt={t('The receipt kept for this purchase')} /></div>
            <footer className="about-pop-foot scan-pop-foot">
              <button onClick={async () => { if ((await sure(t('Remove this picture? The purchase itself stays.')))) { await api(`/api/transactions/${receipt}/receipt`, { method: 'DELETE' }); setReceipt(null); reload(); } }}>{t('Remove the picture')}</button>
              <button className="primary" onClick={() => setReceipt(null)}>{t('Done')}</button>
            </footer>
          </div>
        </div>,
        document.body,
      )}
      <div className={`filters ${searching ? 'open' : ''}`}>
        {/* On a phone the search box and filters sit behind this one button. */}
        <button className="search-toggle" aria-expanded={searching} onClick={() => setSearching(!searching)}>
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <span>{t('Search transactions')}</span>
          {filtersOn > 0 && <b className="count">{filtersOn}</b>}
          <svg className="chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </button>
        <input type="search" placeholder={t('Search names, notes or an amount')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Search transactions')} />
        <select value={range} onChange={(e) => setRange(e.target.value as any)} aria-label={t('Date range')}>
          <option value="month">{t('This month')}</option>
          <option value="all">{t('All time')}</option>
        </select>
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t('Category')}>
          <option value="">{t('All categories')}</option>
          {cats?.map((c) => <option key={c.id} value={c.id}>{c.name}{c.kind === 'aside' ? ` ${t('(not counted)')}` : ''}</option>)}
        </select>
        <select value={account} onChange={(e) => setAccount(e.target.value)} aria-label={t('Account')}>
          <option value="">{t('All accounts')}</option>
          {owners.marked && owners.list.map((w) => <option key={w} value={`who:${w}`}>{t('{who} accounts', { who: owners.possessive(w) })}</option>)}
          {acc?.accounts.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <label className="check inline">
          <input type="checkbox" checked={reviewOnly} onChange={(e) => setReviewOnly(e.target.checked)} />
          {t('Needs a category')}
        </label>
        <label className="check inline">
          <input type="checkbox" checked={claimedOnly} onChange={(e) => setClaimedOnly(e.target.checked)} />
          {t('Tax deductions only')}
        </label>
        {filtersOn > 0 && <button className="link clear-filters" onClick={() => { setQ(''); setRange('month'); setCategory(''); setAccount(''); setReviewOnly(false); setClaimedOnly(false); }}>{t('Clear search')}</button>}
        {/* On a phone the round "+" button does these two. */}
        {!adding && <button className="primary add-btn" onClick={() => { setAddDir('out'); setAdding(true); setScanning(false); setTransferring(false); }}>{t('Add transaction')}</button>}
        {!scanning && <button className="add-btn" onClick={() => { setScanning(true); setAdding(false); setTransferring(false); }}>{t('Add from a receipt')}</button>}
        {!transferring && <button className="add-btn" onClick={() => { setTransferring(true); setAdding(false); setScanning(false); }}>{t('Record a transfer')}</button>}
      </div>

      {adding && cats && acc && (
        <AddForm
          key={addDir}
          start={addDir}
          onNewCategory={reloadCats}
          cats={cats.filter((c) => c.kind !== 'transfer' || c.key === 'Deposit')}
          accounts={acc.accounts}
          onClose={() => setAdding(false)}
          onAdded={(a) => { setAdding(false); reload(); let paycheck = false; try { paycheck = localStorage.getItem('ledger-budget-view') === 'paycheck'; } catch { /* private window */ } setToast({ ...addedToast(a, paycheck, { cents, money }), added: true }); }}
        />
      )}

      {transferring && acc && (
        <TransferForm accounts={acc.accounts} onClose={() => setTransferring(false)} onAdded={(text) => { setTransferring(false); reload(); reloadEst(); setToast({ text }); }} />
      )}

      {scanning && cats && acc && (
        <ScanForm
          cats={cats}
          accounts={acc.accounts}
          onClose={() => setScanning(false)}
          onAdded={(added, failed) => {
            setScanning(false); reload();
            setToast({ text: `${plural(added, '{n} transaction added.', '{n} transactions added.')}${failed ? ` ${t("{n} couldn't be added.", { n: failed })}` : ''} ${t("They'll be replaced by the bank's entries as those arrive.")}` });
          }}
        />
      )}

      <DepositReview onChanged={reload} />
      <OtherReview cats={cats || []} onChanged={reload} />
      {est && est.accounts.length > 0 && (
        <section className={`card estimate ${estOpen ? 'open' : ''}`}>
          <div className="estimate-top" onClick={() => setEstOpen(!estOpen)}>
            <div className="label">{t('Estimated in checking')}</div>
            <div className="value"><Roll value={est.estimate} format={cents} /></div>
            <button type="button" className="estimate-more" aria-expanded={estOpen} aria-label={t('How this figure is worked out')}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
          </div>
          {est.byHand ? (
            <div className="estimate-how">
              <small>{tn(t('You keep this account yourself, so this is the balance you gave it plus everything entered on it since. To correct it, use "Set balance" on the {accounts} page.'), { accounts: <a href="#accounts" onClick={jump(GO.setBalance)}>{t('Accounts')}</a> })}</small>
            </div>
          ) : (
          <div className="estimate-how">
            <div><span>{t('Posted at the bank')}</span><span className="num">{cents(est.posted)}</span></div>
            <div className={est.basis === 'bank' || est.basis === 'each' ? 'used' : ''}><span>{t('Pending purchases and payments at the bank')}</span><span className="num">{(est.bankOut ?? est.bankPending) > 0 ? `-${cents(est.bankOut ?? est.bankPending)}` : cents(0)}</span></div>
            <div className={est.basis === 'waiting' || est.basis === 'each' ? 'used' : ''}><span>{t('Entered by you, waiting for the bank')}{est.waitingCount ? ` (${est.waitingCount})` : ''}</span><span className="num">{est.waiting > 0 ? `-${cents(est.waiting)}` : est.waiting < 0 ? `+${cents(-est.waiting)}` : cents(0)}</span></div>
            {est.fileOut > 0 && <div className={est.basis === 'waiting' || est.basis === 'each' ? 'used' : ''}><span>{t("From your bank's file, newer than the bank's last reading")}{est.fileCount ? ` (${est.fileCount})` : ''}</span><span className="num">-{cents(est.fileOut)}</span></div>}
            {est.bankIn > 0 && <div className={est.bankIn >= est.incoming ? 'used' : ''}><span>{t('Money in the bank has received and not yet posted')}</span><span className="num">+{cents(est.bankIn)}</span></div>}
            {est.incoming > 0 && <div className={est.incoming > (est.bankIn || 0) ? 'used' : ''}><span>{t("Money in you've recorded, waiting for the bank")}{est.incomingCount ? ` (${est.incomingCount})` : ''}</span><span className="num">+{cents(est.incoming)}</span></div>}
            <small>
              {est.basis === 'each'
                ? t('Pending and waiting purchases mostly overlap, so each account takes off only the larger of the two: {amount} in all.', { amount: cents(est.held) })
                : t('The pending and waiting lines mostly cover the same purchases, so only the larger one is taken off.')}
              {est.bankAsOf || est.syncedAt ? ` ${t("The bank's figures are from {when}; anything since then only counts if you've entered it.", { when: new Date(est.bankAsOf ?? est.syncedAt).toLocaleString(locale(), { weekday: 'short', hour: 'numeric', minute: '2-digit' }) })}` : ''}
            </small>
          </div>
          )}
        </section>
      )}

      {creating && (
        <form className="card add-form" onSubmit={createAndApply} noValidate>
          <div className="card-head"><h2>{t('New category for {name}', { name: creating.merchant })}</h2></div>
          <div className="add-grid">
            <label>{t('Name')}<input type="text" value={newCat.name} autoFocus placeholder={t('Haircuts')} onChange={(e) => { setNewCat({ ...newCat, name: e.target.value }); setNewErr(''); }} /></label>
            <EmojiPick value={newCat.icon} onChange={(v) => setNewCat({ ...newCat, icon: v })} />
          </div>
          {newErr && <p className="error" role="alert">{newErr}</p>}
          <div className="add-actions">
            <button type="submit" className="primary">{t('Create and apply')}</button>
            <button type="button" onClick={() => setCreating(null)}>{t('Cancel')}</button>
          </div>
        </form>
      )}

      {reviewOnly && (
        <p className="sub" style={{ margin: '0 0 12px' }}>
          {t('Showing what still needs a category: everything in "Other", plus Venmo and Cash App transfers. The bank doesn\'t pass along Venmo\'s notes, so those need you to say what each was.')}
        </p>
      )}

      <section className="card">
        {error && <p className="error">{error}</p>}
        {!txs && !error && <div className="skel" aria-busy="true">{[72, 58, 80, 64, 76, 52].map((w, i) => <i key={i} style={{ width: `${w}%`, height: 16 }} />)}</div>}
        {txs && txs.length === 0 && (q || category || account || review
          ? <p className="sub">{t('No transactions match. Try a different search or date range.')}</p>
          : range === 'month'
            // A month with nothing in it yet (the 1st, before the bank has reported) says which month
            // and offers the way to everything earlier.
            ? <Empty icon="🧾" action={{ label: t('Add a purchase'), run: () => openIn('add') }} quiet={before ? { label: t('See {month}', { month: monthWord(before) }), run: () => dispatchEvent(new CustomEvent('ledger-month', { detail: before })) } : { label: t('Show every month'), run: () => setRange('all') }}>{t('No transactions recorded for {month}, yet. Purchases show up here as they come in.', { month: monthWord(month) })}</Empty>
            : <Empty icon="🧾" action={{ label: t('Add a purchase'), run: () => openIn('add') }} quiet={{ label: t('Connect your bank'), run: () => goTo(GO.bank) }}>{t('No transactions recorded yet. Purchases and deposits show up here as they come in.')}</Empty>)}
        {txs?.length === 500 && <p className="sub">{t('Showing the latest 500. Narrow the search to see older ones.')}</p>}
        {days.map((d) => (
          <div key={d.date}>
            <div className="day-head">{dayLong(d.date)}</div>
            {d.items.map((tx) => (
              <div key={tx.id}>
              <SwipeRow actions={swipeActions(tx)}>
              <div className={`tx ${picked.has(tx.id) ? 'picked' : ''} ${open === tx.id ? 'open' : ''}`}>
                <input type="checkbox" checked={picked.has(tx.id)} onChange={() => toggle(tx.id)} aria-label={t('Select {name}', { name: tx.merchant })} />
                <button type="button" className="logo-btn" aria-label={t('Change the icon for {name}', { name: tx.merchant })} title={t('Change this icon')} onClick={() => { if (isPhone()) return dispatchEvent(new CustomEvent('ledger-logo-edit', { detail: { key: tx.merchant, label: String(tx.merchant).trim() } })); setOpen(tx.id); setTimeout(() => dispatchEvent(new CustomEvent('ledger-logo-open', { detail: tx.id })), 0); }}><Logo name={tx.merchant} fallback={tx.icon} /></button>
                <span className="grow" onClick={(e) => { if (!(e.target as HTMLElement).closest('button, input, select, a')) { if (isPhone()) { setSheetAt(null); setSheet(tx.id); } } }}>
                  <span className="tx-name">
                    {tx.merchant}
                    {tx.waiting ? <i className="pulse" role="img" aria-label={t('Waiting for the bank')} /> : null}
                    {tx.left_out ? <em className="left-out-tag">{t('left out')}</em> : null}
                    {tx.kind === 'aside' ? <em className="left-out-tag" title={t('This category is left out of the budget (Budgets page).')}>{t('not counted')}</em> : null}
                    {!tx.left_out && tx.acct_out ? <em className="left-out-tag" title={t('This account is left out of the budget (Accounts page). Choose a category to count this one purchase.')}>{t('account left out')}</em> : null}
                    {!tx.waiting && tx.settled_at && Date.now() - tx.settled_at < 3 * 86400000 ? <i className="matched" role="img" aria-label={t("The bank's entry matched the one you added")}>✓</i> : null}
                  </span>
                  <small className="tx-info">{sheetSub(tx).split(' · ').slice(1).join(' · ')}{tx.deduct_pct > 0 ? ` · ${t('claimed for {what}', { what: claimedFor(tx) })}${tx.cost_kind ? `, ${kindLabel(tx.cost_kind).toLowerCase()}` : ''}${tx.deduct_pct < 100 ? `, ${tx.deduct_pct}%` : ''}` : ''}{tx.receipt ? ` · ${t('receipt kept')}` : ''}</small>
                  <small className="tx-fine">
                    {tx.account}{tx.notes ? ` · ${tx.notes}` : ''}
                    {tx.receipt ? <> · <button className="link" onClick={() => setReceipt(tx.split_of || tx.id)}>{t('Receipt')}</button></> : tx.amount < 0 && !tx.pending ? <> · <button className="link" onClick={() => addReceipt(tx)}>{t('Add a receipt')}</button></> : null}
                    {tx.left_out
                      ? <> · <span className="bad">{t('left out of your totals')}</span> · <button className="link" onClick={() => leaveOut(tx, false)}>{t('Put back')}</button></>
                      : !tx.pending && !tx.split_of && !tx.parts && tx.kind !== 'transfer' ? <> · <button className="link" onClick={() => leaveOut(tx, true)} title={t("For a charge the bank posted twice, or one that shouldn't count")}>{t('Leave out')}</button></> : null}
                    {tx.pending ? ` · ${t('pending')}` : null}
                    {!tx.waiting && tx.settled_at && Date.now() - tx.settled_at < 3 * 86400000 ? ` · ${t('matched to the purchase you entered')}` : null}
                    {tx.waiting ? (
                      daysAgo(tx.date) > WAITING_DAYS
                        ? <> · <span className="bad">{t('not found at the bank after {n} days', { n: WAITING_DAYS })}</span> · <button className="link" onClick={() => keep(tx)}>{t('Keep')}</button> · <button className="link" onClick={() => remove(tx)}>{t('Remove')}</button></>
                        : <> · {t('waiting for the bank')}{!tx.split_of && !tx.parts && tx.kind !== 'transfer' ? <> · <button className="link" onClick={() => { setEditing(tx.id); setOpen(tx.id); }}>{t('Edit')}</button></> : null} · <button className="link" onClick={() => remove(tx)}>{t('Remove')}</button></>
                    ) : tx.manual ? <> · {t('added by you')}{!tx.split_of && !tx.parts && tx.kind !== 'transfer' ? <> · <button className="link" onClick={() => { setEditing(tx.id); setOpen(tx.id); }}>{t('Edit')}</button></> : null} · <button className="link" onClick={() => remove(tx)}>{t('Remove')}</button></> : null}
                    {tx.split_of ? <> · {t('part of a {amount} purchase', { amount: cents(Math.abs(tx.whole)) })} · <button className="link" onClick={() => unsplit(tx)}>{t('Undo split')}</button></>
                      : tx.parts > 0 ? <> · {t('split: {part} of a {amount} purchase', { part: cents(Math.abs(tx.amount)), amount: cents(Math.abs(tx.whole)) })} · <button className="link" onClick={() => setSplitting(tx.id)}>{t('Split again')}</button> · <button className="link" onClick={() => unsplit(tx)}>{t('Undo split')}</button></>
                        : !tx.pending && !tx.waiting && tx.kind !== 'transfer' && Math.abs(tx.amount) >= 0.02 ? <> · <button className="link" onClick={() => { setSplitting(tx.id); setOpen(tx.id); }}>{t('Split')}</button></> : null}
                    {/* Money back from a shop: file it under the category of the purchase it refunds, so it comes off that spending. */}
                    {tx.cat_key === 'Deposit' && tx.amount > 0 && !tx.pending && !tx.split_of && <> · {t('not counted as income')} · <button className="link" onClick={() => asIncome(tx)}>{t("It's income")}</button></>}
                    {tx.amount > 0 && tx.kind !== 'expense' && (tx.kind !== 'transfer' || tx.cat_key === 'Deposit') && !tx.pending && !tx.split_of && <> · <button className="link" onClick={() => asRefund(tx)}>{t("It's a refund")}</button></>}
                    {tx.amount < 0 && tx.kind === 'expense' && (
                      tx.deduct_pct > 0 ? (
                        <> · <span className="claimed">{tx.deduct_kind === 'teaching' ? t('Teaching deduction') : t('{name} deduction', { name: gigName(tx.gig_id) })}{' '}
                          <input
                            key={tx.deduct_pct} type="number" min="1" max="100" defaultValue={tx.deduct_pct} aria-label={t('Share of {name} to claim, in percent', { name: tx.merchant })}
                            onBlur={(e) => { const v = Number(e.target.value); if (v > 0 && v <= 100 && v !== tx.deduct_pct) claim(tx, v); else e.target.value = String(tx.deduct_pct); }}
                            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                          />%</span> · <button className="link" onClick={() => claim(tx, 0)}>{t('Unclaim')}</button>
                          {tx.deduct_kind !== 'teaching' && gig.on && <><br /><KindChips t={tx} onDone={() => reload()} />{tx.cost_kind === 'meals' && <span className="meals-note">{MEALS_NOTE}</span>}</>}</>
                      ) : (gig.on || gig.teachers > 0) ? (
                        <> · {tn(t('Claim for {list}'), { list: <>{gigs.map((g, i) => <span key={g.id ?? 0}>{i > 0 && (i === gigs.length - 1 && !gig.teachers ? t(' or ') : ', ')}<button className="link" onClick={() => claim(tx, 100, 'vipkid', g.id)} aria-label={t('Claim {name} for {gig}', { name: tx.merchant, gig: g.name })}>{g.name}</button></span>)}{gig.on && gig.teachers > 0 && t(' or ')}{gig.teachers > 0 && <button className="link" onClick={() => claim(tx, 100, 'teaching')} aria-label={t('Claim {name} for teaching', { name: tx.merchant })}>{t('teaching')}</button>}</> })}</>
                      ) : null
                    )}
                    {' · '}<LogoPicker name={tx.merchant} openOn={tx.id} />
                  </small>
                </span>
                <span className="cat">
                  <span className="cat-chip" aria-hidden="true"><CatIcon icon={tx.icon} /><span>{tx.category}</span></span>
                  <select value={tx.category_id} aria-label={t('Category for {name}', { name: tx.merchant })}
                    onChange={(e) => { if (e.target.value === 'new') { setCreating(tx); setNewErr(''); } else changeOne(tx, Number(e.target.value)); }}>
                    {cats?.filter((c) => !c.hidden || c.id === tx.category_id).map((c) => <option key={c.id} value={c.id}>{c.name}{c.kind === 'aside' ? ` ${t('(not counted)')}` : ''}</option>)}
                    <option value="new">＋ {t('New category…')}</option>
                  </select>
                </span>
                <TxAmount amount={tx.amount} />
                <button type="button" className="more-btn" data-go="tx-more" aria-label={t('More for {name}', { name: tx.merchant })} aria-haspopup="menu" onClick={(e) => { setSheetAt(isPhone() ? null : e.currentTarget.getBoundingClientRect()); setSheet(tx.id); }}>⋯</button>
              </div>
              </SwipeRow>
              {editing === tx.id && <EditForm tx={tx} accounts={acc?.accounts} onDone={() => { setEditing(null); reload(); setToast({ text: t('Saved.') }); }} onClose={() => setEditing(null)} />}
              {splitting === tx.id && cats && <SplitForm tx={tx} cats={cats} onDone={() => { setSplitting(null); reload(); }} onClose={() => setSplitting(null)} />}
              </div>
            ))}
          </div>
        ))}
      </section>

      {picked.size > 0 && (
        <div className="bulk">
          <span>{t('{n} selected', { n: picked.size })}</span>
          <CategoryPicker cats={cats ?? []} value={bulkCat} onChange={setBulkCat} label={t('Category to move them to')} blank={t('Choose a category')} />
          <button onClick={applyBulk}>{t('Recategorize')}</button>
          <button onClick={() => setPicked(new Set())}>{t('Clear')}</button>
        </div>
      )}

      {sheetTx && (
        <Sheet title={`${sheetTx.merchant}  ${sheetTx.amount > 0 ? '+' : ''}${cents(Math.abs(sheetTx.amount))}`} sub={sheetSub(sheetTx)} items={sheetFor(sheetTx)} anchor={sheetAt} onClose={() => setSheet(null)}>
          {sheetTx.amount < 0 && sheetTx.kind === 'expense' && sheetTx.deduct_pct > 0 && (
            <label className="sheet-field">{t('Share claimed for {what}', { what: sheetTx.deduct_kind === 'teaching' ? t('teaching') : gig.name })}
              <span><input key={sheetTx.deduct_pct} type="number" min="1" max="100" inputMode="decimal" defaultValue={sheetTx.deduct_pct}
                onBlur={(e) => { const v = Number(e.target.value); if (v > 0 && v <= 100 && v !== sheetTx.deduct_pct) claim(sheetTx, v); else e.target.value = String(sheetTx.deduct_pct); }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />%</span>
            </label>
          )}
        </Sheet>
      )}

      {toast && (
        <div className="toast" role="status">
          <span>{toast.added && <svg className="drawn-check" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="10" /><path d="M5.5 10.4l3 3 6-6.4" pathLength={1} /></svg>}{toast.text}{toast.note && <> · <span className={toast.warn ? 'warn' : undefined}>{toast.note}</span></>}{toast.after && <>. {toast.after}</>}</span>
          {toast.actions?.map((a) => <button key={a.label} onClick={a.run}>{a.label}</button>)}
        </div>
      )}
    </div>
  );
}
