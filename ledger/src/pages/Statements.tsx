import { Hint } from '../GoLinks';
import { GO, jump } from '../go';
import { useEffect, useRef, useState } from 'react';
import { api, cents, currencySymbol, useData } from '../lib';
import { Modal, shrinkPicture, Few, Tuck, Logo } from '../ui';

// Reading statements (server/statements.js): choose several PDF statements, or photos of them, at once.
// Each is read by Claude in turn and laid out for checking: which account it belongs to, its closing balance,
// what was paid, interest, the minimum and the rate. Nothing is saved until "Save what's checked".
const asDataUrl = (file: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error("That file couldn't be opened.")); r.readAsDataURL(file); });
const DEBTS = ['credit', 'auto', 'mortgage', 'loan'];
const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
// "Still to upload" (2026-12-05, the owner: the pop-up didn't say which debts need statements or which months).
// Months as 'Oct, Nov', last year's as 'Dec 2026', more than three as a range ('Jul to Nov'). Wording by the designer.
const monthName = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  const name = new Date(y, m - 1, 15).toLocaleDateString(undefined, { month: 'short' });
  return y === new Date().getFullYear() ? name : `${name} ${y}`;
};
const monthIndex = (ym: string) => { const [y, m] = ym.split('-').map(Number); return y * 12 + m; };
// A range only when the months run on without a gap ("Jul to Nov"); with gaps a range would claim months that are in.
const monthsSaid = (list: string[]) => {
  if (list.length <= 3) return list.map(monthName).join(', ');
  const unbroken = list.every((m, i) => i === 0 || monthIndex(m) === monthIndex(list[i - 1]) + 1);
  return unbroken ? `${monthName(list[0])} to ${monthName(list[list.length - 1])}` : `${list.slice(0, 3).map(monthName).join(', ')} and ${list.length - 3} more`;
};
type Due = { id: number; name: string; missing: string[]; closes?: string[] };
const PENCIL = <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M10.5 2.5l3 3L6 13H3v-3z" /><path d="M9 4l3 3" /></svg>;
// "Type it in" (2026-12-05, the owner asked for a way in without AI; layout by the designer, wording with marketing):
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
    <label className="field"><span>{opt ? `${label} (optional)` : label}</span>
      <input type={k === 'date' ? 'date' : 'text'} inputMode={k === 'date' ? undefined : 'decimal'} value={f[k]} placeholder={k === 'date' ? '' : `${currencySymbol()}0.00`} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  );
  return (
    <form className="type-stmt" onSubmit={save}>
      <b className="type-stmt-head">{d.name} · {d.missing[0] ? monthName(d.missing[0]) : ''} statement</b>
      <div className="add-grid">{box('date', 'Statement date')}{box('balance', 'Closing balance')}{box('payment', 'Payment', true)}{box('interest', 'Interest charged', true)}</div>
      <small className="sub">Typing a month again replaces what's there for it.</small>
      {err && <small className="bad" role="alert">{err}</small>}
      <div className="add-actions"><button type="submit" className="primary" disabled={busy}>Save statement</button><button type="button" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
function StillToUpload({ due, seen, reload }: { due: Due[]; seen: boolean; reload: () => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const [saved, setSaved] = useState('');
  if (!due.length && !seen) return null;
  return (
    <div className="still-upload" data-go="still-upload">
      <div className="group-head"><span>Still to upload</span></div>
      {saved && <p className="good" role="status">{saved}</p>}
      {due.length ? (
        <Few items={due} word="debts">{(d) => (
          <div key={d.id} className="still-item">
            <button type="button" className={`row still-row tap${open === d.id ? ' open' : ''}`} aria-expanded={open === d.id} onClick={() => { setSaved(''); setOpen(open === d.id ? null : d.id); }}>
              <Logo name={d.name} />
              <span className="grow"><span className="still-name">{d.name}</span><small className="sub">{monthsSaid(d.missing)}</small></span>
              <span className="still-type">{PENCIL} Type it in</span>
            </button>
            {open === d.id && <TypeItIn key={d.closes?.[0] || d.id} d={d} onCancel={() => setOpen(null)} onDone={(date, replaced) => { setSaved(`${replaced ? 'Replaced' : 'Saved'} the ${day(date)} statement for ${d.name}.`); reload(); dispatchEvent(new Event('ledger-refresh')); }} />}
          </div>
        )}</Few>
      ) : <p className="sub">All caught up for this year.</p>}
      <Tuck q="Why upload them">Each statement fills in that month of the debt's graph: what you owed, what you paid and the interest. Uploading them keeps your debt graphs exact. A debt connected to your bank keeps its balance up to date by itself; statements add the interest and the history.</Tuck>
    </div>
  );
}
const day = (d: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'no date');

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
    if (!files.length) { if (list.length) setErr('Drop PDFs or pictures of statements.'); return; }
    busyRef.current = true;
    setErr(''); setDone(null);
    const read: any[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setBusy(`Reading ${i + 1} of ${files.length}: ${f.name}`);
      try {
        const data = f.type === 'application/pdf' ? await asDataUrl(f) : await shrinkPicture(f).catch(() => { throw new Error("That picture couldn't be opened."); });
        const r = await api('/api/statements/read', { method: 'POST', body: { file: data } });
        read.push({ ...r, account_id: r.account_id || forAccount || null, file: f.name, key: `${f.name}-${i}-${Date.now()}` });
      } catch (x: any) {
        read.push({ file: f.name, key: `${f.name}-${i}-${Date.now()}`, failed: x.message || "That file couldn't be read." });
      }
      setRows((old) => [...old.filter((o) => !read.some((n) => n.key === o.key)), ...read].sort((a, b) => String(a.period_end || '').localeCompare(String(b.period_end || ''))));
    }
    setBusy(''); busyRef.current = false;
  };
  // Statements dragged onto Ledger while this window is open come here, not to the receipt reader (2026-12-05,
  // the owner). The app-wide drop in src/App.tsx stands aside while a .statement-reader is on screen.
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
    setErr(''); setBusy('Saving…');
    try {
      const r = await api('/api/statements/apply', { method: 'POST', body: { items: ready.map((x) => ({ account_id: Number(x.account_id), period_end: x.period_end, new_balance: x.new_balance, payments: x.payments, interest: x.interest, principal: x.principal, minimum: x.minimum, apr: x.apr, transactions: x.transactions, keep })) } });
      setDone(r); setRows([]); onSaved(); dispatchEvent(new CustomEvent('ledger-refresh'));
    } catch (x: any) { setErr(x.message); }
    setBusy('');
  };

  return (
    <Modal title={forImport ? 'Read a statement' : canRead ? 'Upload debt statements' : 'Debt statements'} onClose={onClose}>
      <div className="statement-reader" data-can-read={(forImport ? info?.canRead : canRead) ? '1' : '0'}>
        {forImport && <p className="sub first">For an account the bank connection can't reach, when all you have is the statement: a PDF, or a photo of a paper one. Claude lists its transactions, you choose the account, and any already in Ledger are skipped. A CSV export is more exact when your bank offers one.</p>}
        {/* What leaves the device stays in the open (the Settings house rule); the rest is behind the "?". */}
        {!forImport && due.length > 0 && (canRead
          ? <p className="first">Ledger is missing these months of statements. Upload them all at once, and your CFO matches each one to the right debt for you.</p>
          : <p className="first">Ledger is missing these months of statements. Type in each closing balance, or <a href="#connections" onClick={(e) => { onClose(); jump(GO.ai)(e as any); }}>switch on AI</a> and your CFO reads them for you.</p>)}
        {!forImport && canRead && <p className="sub">{due.length ? 'Choose PDFs or photos.' : 'Choose one or more statements, as PDFs or photos.'} Each is read by Claude and not kept, and nothing is saved until you say so.</p>}
        {!forImport && canRead && <Tuck q="What Ledger reads">PDFs from your bank, card or lender, or photos of paper ones. Ledger reads the balance, payment, interest and rate from each, for debts already on this page, and shows you what it read before anything is saved.</Tuck>}
        {!forImport && <StillToUpload due={due} seen={seen} reload={reloadRemind} />}
        {info && !info.canRead ? (forImport || !due.length ? <p className="sub"><Hint text={info.why} /></p> : null) : (
          <div className="add-actions pick-statements">
            <button type="button" className="primary" disabled={!!busy} onClick={() => box.current?.click()}>{rows.length ? 'Add more statements' : 'Choose statements'}</button>
            <input ref={box} type="file" accept="application/pdf,image/*" multiple onChange={pick} hidden />
            {/* On a phone or tablet, the camera too (the owner, 2026-12-05). A label for an input that is always in the
                page, not hidden, so the phone opens the camera from the tap itself, as "Read a receipt" does. */}
            {touch && <label className="button quiet-cam" htmlFor="stmt-camera" aria-disabled={!!busy}>Take a photo</label>}
            {touch && <input id="stmt-camera" className="camera-box" type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true" disabled={!!busy} onChange={pick} />}
          </div>
        )}
        {touch && canRead && !forImport && (
          <small className="sub">Photograph the summary page, the one with the balance, payment and interest.</small>
        )}
        {busy && <p className="sub" role="status">{busy}</p>}
        {done && <p className="good" role="status">Saved. {done.history > 0 && `${done.history} ${done.history === 1 ? 'statement' : 'statements'} added to the graphs. `}{done.rates > 0 && `Rate and payment updated on ${done.rates} ${done.rates === 1 ? 'account' : 'accounts'}. `}{done.added + done.skipped > 0 && `${done.added} ${done.added === 1 ? 'transaction' : 'transactions'} added, ${done.skipped} already here. `}{done.problems?.length > 0 && done.problems.join(' ')}</p>}

        {rows.map((r) => r.failed ? (
          <div className="stmt" key={r.key}><b>{r.file}</b><small className="bad">{r.failed}</small><button type="button" className="link" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>Remove</button></div>
        ) : (
          <div className="stmt" key={r.key}>
            <div className="stmt-head">
              <b>{[r.institution, r.account_name].filter(Boolean).join(' ') || r.file}{r.last4 ? ` ··${r.last4}` : ''}</b>
              <span className="when">{r.period_start ? `${day(r.period_start)} to ` : ''}{day(r.period_end)}</span>
              <button type="button" className="link" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>Remove</button>
            </div>
            <div className="stmt-figs">
              <span><i>Balance</i>{r.new_balance != null ? cents(r.new_balance) : 'not shown'}</span>
              <span><i>Paid</i>{r.payments != null ? cents(r.payments) : 'not shown'}</span>
              <span><i>Interest</i>{r.interest != null ? cents(r.interest) : 'not shown'}</span>
              {r.fees > 0 && <span><i>Fees</i>{cents(r.fees)}</span>}
              <span><i>Minimum</i>{r.minimum != null ? cents(r.minimum) : 'not shown'}</span>
              <span><i>Rate</i>{r.apr != null ? `${r.apr}%` : 'not shown'}</span>
              {r.transactions?.length > 0 && <span><i>Transactions</i>{r.transactions.length}</span>}
            </div>
            {r.promo_apr != null && <small className="stmt-promo">A promotional rate of {r.promo_apr}% applies now{r.promo_expires ? ` and ends ${day(r.promo_expires)}` : ''}. After that the rate is {r.apr != null ? `${r.apr}%` : 'the standard one'}.</small>}
            {r.unsure && <small>Claude's note: {r.unsure}</small>}
            <label className="field"><span>This statement is for</span>
              <select value={r.account_id || ''} onChange={(e) => set(r.key, { account_id: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Choose an account…</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              {r.account_id && !DEBTS.includes(typeOf(r.account_id)) && <small>Not a debt, so only its transactions can be saved.</small>}
            </label>
          </div>
        ))}

        {good.length > 0 && (
          <div className="stmt-save">
            <label className="hint-every"><input type="checkbox" checked={keep.history} onChange={(e) => setKeep({ ...keep, history: e.target.checked })} /> Add each statement's balance, payment and interest to that debt's graph</label>
            <label className="hint-every"><input type="checkbox" checked={keep.rate} onChange={(e) => setKeep({ ...keep, rate: e.target.checked })} /> Set each debt's rate and monthly payment from its newest statement</label>
            {txCount > 0 && <label className="hint-every"><input type="checkbox" checked={keep.transactions} onChange={(e) => setKeep({ ...keep, transactions: e.target.checked })} /> Also add the {txCount} listed {txCount === 1 ? 'transaction' : 'transactions'} (any already in Ledger are skipped)</label>}
            {txCount > 0 && keep.transactions && <small>Worth a look afterward: a transaction read from a statement can be misread. They are added to the account each statement is for.</small>}
            {ready.length < good.length && <small className="bad">{good.length - ready.length} {good.length - ready.length === 1 ? 'statement has' : 'statements have'} no account chosen and will be left out.</small>}
            <div className="add-actions">
              <button type="button" className="primary" disabled={!!busy || !ready.length || !(keep.history || keep.rate || keep.transactions)} onClick={save}>Save what's checked</button>
              <button type="button" onClick={onClose}>Cancel</button>
            </div>
          </div>
        )}
        {err && <p className="error" role="alert"><Hint text={err} /></p>}
      </div>
    </Modal>
  );
}
