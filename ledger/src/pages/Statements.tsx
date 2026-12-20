import { Hint } from '../GoLinks';
import { GO, jump } from '../go';
import { useEffect, useRef, useState } from 'react';
import { api, cents, currencySymbol, useData } from '../lib';
import { Modal, shrinkPicture, Few, Tuck, Logo } from '../ui';
import { t, plural, locale, deviceLocale } from '../i18n';

// Reading statements (server/statements.js): choose several PDF statements, or photos of them, at once.
// Each is read by Claude in turn and laid out for checking: which account it belongs to, its closing balance,
// what was paid, interest, the minimum and the rate. Nothing is saved until "Save what's checked".
const asDataUrl = (file: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error(t("That file couldn't be opened."))); r.readAsDataURL(file); });
const DEBTS = ['credit', 'auto', 'mortgage', 'loan'];
const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
// "Still to upload" (the pop-up didn't say which debts need statements or which months).
// Months as 'Oct, Nov', last year's as 'Dec 2026', more than three as a range ('Jul to Nov').
const monthName = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  const name = new Date(y, m - 1, 15).toLocaleDateString(deviceLocale(), { month: 'short' });
  return y === new Date().getFullYear() ? name : `${name} ${y}`;
};
const monthIndex = (ym: string) => { const [y, m] = ym.split('-').map(Number); return y * 12 + m; };
// A range only when the months run on without a gap ("Jul to Nov"); with gaps a range would claim months that are in.
const monthsSaid = (list: string[]) => {
  if (list.length <= 3) return list.map(monthName).join(', ');
  const unbroken = list.every((m, i) => i === 0 || monthIndex(m) === monthIndex(list[i - 1]) + 1);
  return unbroken ? t('{from} to {to}', { from: monthName(list[0]), to: monthName(list[list.length - 1]) }) : t('{list} and {n} more', { list: list.slice(0, 3).map(monthName).join(', '), n: list.length - 3 });
};
/** A sentence with its {link} blank drawn as the given link. */
const withAi = (s: string, el: React.ReactNode) => { const i = s.indexOf('{link}'); return i < 0 ? s : <>{s.slice(0, i)}{el}{s.slice(i + 6)}</>; };
type Due = { id: number; name: string; missing: string[]; closes?: string[] };
const PENCIL = <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M10.5 2.5l3 3L6 13H3v-3z" /><path d="M9 4l3 3" /></svg>;
// "Type it in" (a way in without AI):
// the whole row opens a small form for one statement, which saves the same point a read statement does.
function TypeItIn({ d, onDone, onCancel }: { d: Due; onDone: (date: string, replaced: boolean) => void; onCancel: () => void }) {
  const [f, setF] = useState({ date: d.closes?.[0] || '', balance: '', payment: '', interest: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { const r = await api<{ replaced?: boolean }>(`/api/debts/${d.id}/statement`, { method: 'POST', body: f }); onDone(f.date, !!r?.replaced); }
    catch (x: any) { setErr(x.message); }
    setBusy(false);
  };
  const box = (k: keyof typeof f, label: string, opt?: boolean) => (
    <label className="field"><span>{opt ? t('{label} (optional)', { label }) : label}</span>
      <input type={k === 'date' ? 'date' : 'text'} inputMode={k === 'date' ? undefined : 'decimal'} value={f[k]} placeholder={k === 'date' ? '' : `${currencySymbol()}0.00`} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  );
  return (
    <form className="type-stmt" onSubmit={save}>
      <b className="type-stmt-head">{d.name} · {d.missing[0] ? t('{month} statement', { month: monthName(d.missing[0]) }) : t('Statement')}</b>
      <div className="add-grid">{box('date', t('Statement date'))}{box('balance', t('Closing balance'))}{box('payment', t('Payment'), true)}{box('interest', t('Interest charged'), true)}</div>
      <small className="sub">{t("Typing a month again replaces what's there for it.")}</small>
      {err && <small className="bad" role="alert">{err}</small>}
      <div className="add-actions"><button type="submit" className="primary" disabled={busy}>{t('Save statement')}</button><button type="button" onClick={onCancel}>{t('Cancel')}</button></div>
    </form>
  );
}
function StillToUpload({ due, seen, reload }: { due: Due[]; seen: boolean; reload: () => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const [saved, setSaved] = useState('');
  if (!due.length && !seen) return null;
  return (
    <div className="still-upload" data-go="still-upload">
      <div className="group-head"><span>{t('Still to upload')}</span></div>
      {saved && <p className="good" role="status">{saved}</p>}
      {due.length ? (
        <Few items={due} word={t('debts')}>{(d) => (
          <div key={d.id} className="still-item">
            <button type="button" className={`row still-row tap${open === d.id ? ' open' : ''}`} aria-expanded={open === d.id} onClick={() => { setSaved(''); setOpen(open === d.id ? null : d.id); }}>
              <Logo name={d.name} />
              <span className="grow"><span className="still-name">{d.name}</span><small className="sub">{monthsSaid(d.missing)}</small></span>
              <span className="still-type">{PENCIL} {t('Type it in')}</span>
            </button>
            {open === d.id && <TypeItIn key={d.closes?.[0] || d.id} d={d} onCancel={() => setOpen(null)} onDone={(date, replaced) => { setSaved(replaced ? t('Replaced the {day} statement for {name}.', { day: day(date), name: d.name }) : t('Saved the {day} statement for {name}.', { day: day(date), name: d.name })); reload(); dispatchEvent(new Event('ledger-refresh')); }} />}
          </div>
        )}</Few>
      ) : <p className="sub">{t('All caught up for this year.')}</p>}
      <Tuck q={t('Why upload them')}>{t("Each statement fills in that month of the debt's graph: what you owed, what you paid and the interest. Uploading them keeps your debt graphs exact. A debt connected to your bank keeps its balance up to date by itself; statements add the interest and the history.")}</Tuck>
    </div>
  );
}
const day = (d: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(deviceLocale(), { month: 'short', day: 'numeric', year: 'numeric' }) : t('no date'));

export function StatementReader({ onClose, onSaved, forAccount, forImport }: { onClose: () => void; onSaved: () => void; forAccount?: number; forImport?: boolean }) {
  const { data: info } = useData<any>('/api/statements/accounts');
  const { data: remind, reload: reloadRemind } = useData<{ on?: boolean; due?: Due[] }>('/api/statements/remind');
  const due = (remind?.on && remind.due) || [];
  const [seen, setSeen] = useState(false);
  if (due.length && !seen) setSeen(true);
  const canRead = !info || info.canRead;
  const canReadRef = useRef(canRead); canReadRef.current = !forImport ? canRead : !!info?.canRead;
  const busyRef = useRef(false);
  const box = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [done, setDone] = useState<any>(null);
  // Opened from Settings, Import a file: the transactions are the point, so that box starts checked.
  const [keep, setKeep] = useState({ history: true, rate: true, transactions: !!forImport });
  const accounts: any[] = info?.accounts || [];

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => { const list = [...(e.target.files || [])]; e.target.value = ''; readFiles(list); };
  const readFiles = async (list: File[]) => {
    if (busyRef.current) return;
    const files = list.filter((f) => f.type === 'application/pdf' || f.type.startsWith('image/')).slice(0, 24);
    if (!files.length) { if (list.length) setErr(t('Drop PDFs or pictures of statements.')); return; }
    busyRef.current = true;
    setErr(''); setDone(null);
    const read: any[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setBusy(t('Reading {i} of {n}: {file}', { i: i + 1, n: files.length, file: f.name }));
      try {
        const data = f.type === 'application/pdf' ? await asDataUrl(f) : await shrinkPicture(f).catch(() => { throw new Error(t("That picture couldn't be opened.")); });
        const r = await api('/api/statements/read', { method: 'POST', body: { file: data } });
        read.push({ ...r, account_id: r.account_id || forAccount || null, file: f.name, key: `${f.name}-${i}-${Date.now()}` });
      } catch (x: any) {
        read.push({ file: f.name, key: `${f.name}-${i}-${Date.now()}`, failed: x.message || t("That file couldn't be read.") });
      }
      setRows((old) => [...old.filter((o) => !read.some((n) => n.key === o.key)), ...read].sort((a, b) => String(a.period_end || '').localeCompare(String(b.period_end || ''))));
    }
    setBusy(''); busyRef.current = false;
  };
  // Statements dragged onto Ledger while this window is open come here, not to the receipt reader.
  // The app-wide drop in src/App.tsx stands aside while a .statement-reader is on screen.
  const dropRef = useRef(readFiles); dropRef.current = readFiles;
  useEffect(() => {
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
      if ((e.target as HTMLElement | null)?.closest?.('input[type="file"]')) return;
      e.preventDefault();
      if (canReadRef.current) dropRef.current([...e.dataTransfer.files]);
    };
    addEventListener('drop', drop);
    return () => removeEventListener('drop', drop);
  }, []);
  const set = (key: string, change: any) => setRows(rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const good = rows.filter((r) => !r.failed);
  const ready = good.filter((r) => r.account_id);
  const txCount = ready.reduce((n, r) => n + (r.transactions?.length || 0), 0);
  const typeOf = (id: number) => accounts.find((a) => a.id === Number(id))?.type;
  const save = async () => {
    setErr(''); setBusy(t('Saving…'));
    try {
      const r = await api('/api/statements/apply', { method: 'POST', body: { items: ready.map((x) => ({ account_id: Number(x.account_id), period_end: x.period_end, new_balance: x.new_balance, payments: x.payments, interest: x.interest, principal: x.principal, minimum: x.minimum, apr: x.apr, transactions: x.transactions, keep })) } });
      setDone(r); setRows([]); onSaved(); dispatchEvent(new CustomEvent('ledger-refresh'));
    } catch (x: any) { setErr(x.message); }
    setBusy('');
  };

  return (
    <Modal title={forImport ? t('Read a statement') : canRead ? t('Upload debt statements') : t('Debt statements')} onClose={onClose}>
      <div className="statement-reader" data-can-read={(forImport ? info?.canRead : canRead) ? '1' : '0'}>
        {forImport && <p className="sub first">{t("For an account the bank connection can't reach, when all you have is the statement: a PDF, or a photo of a paper one. Claude lists its transactions, you choose the account, and any already in Ledger are skipped. A CSV export is more exact when your bank offers one.")}</p>}
        {/* What leaves the device stays in the open (the Settings house rule); the rest is behind the "?". */}
        {!forImport && due.length > 0 && (canRead
          ? <p className="first">{t('Ledger is missing these months of statements. Upload them all at once, and your CFO matches each one to the right debt for you.')}</p>
          : <p className="first">{t('Ledger is missing these months of statements.')} {withAi(t('Type in each closing balance, or {link} and your CFO reads them for you.'), <a href="#connections" onClick={(e) => { onClose(); jump(GO.ai)(e as any); }}>{t('switch on AI')}</a>)}</p>)}
        {!forImport && canRead && <p className="sub">{due.length ? t('Choose PDFs or photos.') : t('Choose one or more statements, as PDFs or photos.')} {t('Each is read by Claude and not kept, and nothing is saved until you say so.')}</p>}
        {!forImport && canRead && <Tuck q={t('What Ledger reads')}>{t('PDFs from your bank, card or lender, or photos of paper ones. Ledger reads the balance, payment, interest and rate from each, for debts already on this page, and shows you what it read before anything is saved.')}</Tuck>}
        {!forImport && <StillToUpload due={due} seen={seen} reload={reloadRemind} />}
        {info && !info.canRead ? (forImport || !due.length ? <p className="sub"><Hint text={info.why} /></p> : null) : (
          <div className="add-actions pick-statements">
            <button type="button" className="primary" disabled={!!busy} onClick={() => box.current?.click()}>{rows.length ? t('Add more statements') : t('Choose statements')}</button>
            <input ref={box} type="file" accept="application/pdf,image/*" multiple onChange={pick} hidden />
            {/* On a phone or tablet, the camera too. A label for an input that is always in the
                page, not hidden, so the phone opens the camera from the tap itself, as "Read a receipt" does. */}
            {touch && <label className="button quiet-cam" htmlFor="stmt-camera" aria-disabled={!!busy}>{t('Take a photo')}</label>}
            {touch && <input id="stmt-camera" className="camera-box" type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true" disabled={!!busy} onChange={pick} />}
          </div>
        )}
        {touch && canRead && !forImport && (
          <small className="sub">{t('Photograph the summary page, the one with the balance, payment and interest.')}</small>
        )}
        {busy && <p className="sub" role="status">{busy}</p>}
        {done && <p className="good" role="status">{t('Saved.')} {done.history > 0 && plural(done.history, '{n} statement added to the graphs.', '{n} statements added to the graphs.') + ' '}{done.rates > 0 && plural(done.rates, 'Rate and payment updated on {n} account.', 'Rate and payment updated on {n} accounts.') + ' '}{done.added + done.skipped > 0 && plural(done.added, '{n} transaction added, {skipped} already here.', '{n} transactions added, {skipped} already here.', { skipped: done.skipped }) + ' '}{done.problems?.length > 0 && done.problems.join(' ')}</p>}

        {rows.map((r) => r.failed ? (
          <div className="stmt" key={r.key}><b>{r.file}</b><small className="bad">{r.failed}</small><button type="button" className="link" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>{t('Remove')}</button></div>
        ) : (
          <div className="stmt" key={r.key}>
            <div className="stmt-head">
              <b>{[r.institution, r.account_name].filter(Boolean).join(' ') || r.file}{r.last4 ? ` ··${r.last4}` : ''}</b>
              <span className="when">{r.period_start ? t('{from} to {to}', { from: day(r.period_start), to: day(r.period_end) }) : day(r.period_end)}</span>
              <button type="button" className="link" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>{t('Remove')}</button>
            </div>
            <div className="stmt-figs">
              <span><i>{t('Balance')}</i>{r.new_balance != null ? cents(r.new_balance) : t('not shown')}</span>
              <span><i>{t('Paid')}</i>{r.payments != null ? cents(r.payments) : t('not shown')}</span>
              <span><i>{t('Interest')}</i>{r.interest != null ? cents(r.interest) : t('not shown')}</span>
              {r.fees > 0 && <span><i>{t('Fees')}</i>{cents(r.fees)}</span>}
              <span><i>{t('Minimum')}</i>{r.minimum != null ? cents(r.minimum) : t('not shown')}</span>
              <span><i>{t('Rate')}</i>{r.apr != null ? `${r.apr}%` : t('not shown')}</span>
              {r.transactions?.length > 0 && <span><i>{t('Transactions')}</i>{r.transactions.length}</span>}
            </div>
            {r.promo_apr != null && <small className="stmt-promo">{r.promo_expires ? t('A promotional rate of {rate}% applies now and ends {day}.', { rate: r.promo_apr, day: day(r.promo_expires) }) : t('A promotional rate of {rate}% applies now.', { rate: r.promo_apr })} {r.apr != null ? t('After that the rate is {rate}%.', { rate: r.apr }) : t('After that the rate is the standard one.')}</small>}
            {r.unsure && <small>{t("Claude's note: {note}", { note: r.unsure })}</small>}
            <label className="field"><span>{t('This statement is for')}</span>
              <select value={r.account_id || ''} onChange={(e) => set(r.key, { account_id: e.target.value ? Number(e.target.value) : null })}>
                <option value="">{t('Choose an account…')}</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              {r.account_id && !DEBTS.includes(typeOf(r.account_id)) && <small>{t('Not a debt, so only its transactions can be saved.')}</small>}
            </label>
          </div>
        ))}

        {good.length > 0 && (
          <div className="stmt-save">
            <label className="hint-every"><input type="checkbox" checked={keep.history} onChange={(e) => setKeep({ ...keep, history: e.target.checked })} /> {t("Add each statement's balance, payment and interest to that debt's graph")}</label>
            <label className="hint-every"><input type="checkbox" checked={keep.rate} onChange={(e) => setKeep({ ...keep, rate: e.target.checked })} /> {t("Set each debt's rate and monthly payment from its newest statement")}</label>
            {txCount > 0 && <label className="hint-every"><input type="checkbox" checked={keep.transactions} onChange={(e) => setKeep({ ...keep, transactions: e.target.checked })} /> {plural(txCount, 'Also add the {n} listed transaction (any already in Ledger are skipped)', 'Also add the {n} listed transactions (any already in Ledger are skipped)')}</label>}
            {txCount > 0 && keep.transactions && <small>{t('Worth a look afterward: a transaction read from a statement can be misread. They are added to the account each statement is for.')}</small>}
            {ready.length < good.length && <small className="bad">{plural(good.length - ready.length, '{n} statement has no account chosen and will be left out.', '{n} statements have no account chosen and will be left out.')}</small>}
            <div className="add-actions">
              <button type="button" className="primary" disabled={!!busy || !ready.length || !(keep.history || keep.rate || keep.transactions)} onClick={save}>{t("Save what's checked")}</button>
              <button type="button" onClick={onClose}>{t('Cancel')}</button>
            </div>
          </div>
        )}
        {err && <p className="error" role="alert"><Hint text={err} /></p>}
      </div>
    </Modal>
  );
}
