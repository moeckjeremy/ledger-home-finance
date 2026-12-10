// "Ask your CFO" (Claude Financial Officer): type a question about your money and
// Claude answers it from the app's own figures. It can look things up but can't
// change anything. The conversation lives on this page only: leaving the page or
// pressing "New conversation" starts afresh.
import { GO, jump, goTo, CFO_PLACES } from '../go';
import { useEffect, useRef, useState } from 'react';
import { api, cents, dayShort, useAi, useData, useGig } from '../lib';
import { shrinkPicture, Empty } from '../ui';
import { GuideLink } from '../GuideLink';

// `actions`: changes the CFO proposed in this answer, each waiting for Confirm or Cancel; `result` once answered.
type Turn = { who: 'you' | 'cfo'; text: string; links?: { id: string; label: string }[]; sources?: { url: string; title: string }[]; looked?: string[]; cost?: number; failed?: boolean; file?: File; actions?: { id: string; summary: string; result?: string; bad?: boolean }[] };

const IDEAS = [
  'How much do we have left before the next paycheck, and what comes out before then?',
  'Why did my forecast change?',
  'What have we spent on groceries and eating out this month?',
  'Which bills are due in the next two weeks?',
  // About the app itself: the CFO is given a map of Ledger (server/howto.js).
  'What can Ledger do that I might not have found yet?',
];
// One more for a household with a side gig. It says "my side gig", not the gig's name (the owner, 2026-12-01).
const gigIdea = () => 'How much have I set aside for my side gig taxes, and how much should it be?';

/** The seal from the owner's sketch: CFO in the middle, "Claude Financial Officer" round the ring. */
export function CfoSeal({ size = 96 }: { size?: number }) {
  // "Claude Financial Officer" where the CFO is Claude; "Chief Financial Officer" where a household uses another
  // model, through its Home Assistant (the owner, 2026-11-24) or a service chosen in Settings (2026-12-06).
  const { claude } = useAi();
  return (
    <svg className="cfo-seal" viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
      <defs><path id="cfo-arc" d="M 50 50 m -34 0 a 34 34 0 1 1 68 0 a 34 34 0 1 1 -68 0" /></defs>
      <circle className="outer" cx="50" cy="50" r="47" />
      <circle className="inner" cx="50" cy="50" r="25" />
      <text className="ring"><textPath href="#cfo-arc" startOffset="1%" textLength="212" lengthAdjust="spacing">{claude ? 'CLAUDE' : 'CHIEF'} · FINANCIAL · OFFICER ·</textPath></text>
      <text className="mid" x="50" y="50" textAnchor="middle" dominantBaseline="central">CFO</text>
    </svg>
  );
}

/** The CFO in person: an owl in half-moon reading glasses and a blue bow tie, drawn by hand in curves (2026-11-29; the first one was circles and ovals). It blinks now and then, and looks from side to side while working on an answer. */
export function CfoOwl({ size = 120, thinking = false, reading = false, done = false, paper = '' }: { size?: number; thinking?: boolean; reading?: boolean; done?: boolean; paper?: string }) {
  // `reading`: he holds a sheet in his wings and reads it line by line (the receipt reader). `paper` is a
  // picture to show on the sheet; `done` plays the finish (he looks up, a check mark lands on the sheet).
  const sheet = 'M41 82h39v35l-4.875-2.4-4.875 2.4-4.875-2.4-4.875 2.4-4.875-2.4-4.875 2.4-4.875-2.4-4.875 2.4z';
  return (
    <svg className={`cfo-owl ${thinking ? 'thinking' : ''} ${reading ? 'reading' : ''} ${done ? 'done' : ''}`} viewBox="0 0 120 132" width={size} height={size * 1.1} aria-hidden="true">
      <defs>
        <linearGradient id="owl-body" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stopColor="#8a6443"/><stop offset="1" stopColor="#553a25"/></linearGradient>
        <linearGradient id="owl-head" x1="0.2" y1="0" x2="0.6" y2="1"><stop offset="0" stopColor="#94704d"/><stop offset="1" stopColor="#6a4a31"/></linearGradient>
        <linearGradient id="owl-belly" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f6e9cf"/><stop offset="1" stopColor="#dcc39a"/></linearGradient>
        <radialGradient id="owl-disc" cx="0.5" cy="0.42" r="0.62"><stop offset="0" stopColor="#ead2ab"/><stop offset="1" stopColor="#c39c70"/></radialGradient>
        <radialGradient id="owl-iris" cx="0.42" cy="0.38" r="0.7"><stop offset="0" stopColor="#ffd25e"/><stop offset="0.7" stopColor="#e79a2a"/><stop offset="1" stopColor="#b86a14"/></radialGradient>
        <linearGradient id="owl-beak" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f6c152"/><stop offset="1" stopColor="#c9801f"/></linearGradient>
        <linearGradient id="owl-tie" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5ea2f0"/><stop offset="1" stopColor="#2f6fc4"/></linearGradient>
        <radialGradient id="owl-shadow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stopColor="#000" stopOpacity="0.32"/><stop offset="1" stopColor="#000" stopOpacity="0"/></radialGradient>
      </defs>
      <ellipse cx="61" cy="125.5" rx="34" ry="5.5" fill="url(#owl-shadow)"/>
      {/* tail */}
      <path d="M40 112c-5 5-8 9-8 13 5-1 9-3 13-7zM47 115c-3 5-4 8-3 12 4-2 7-5 9-9z" fill="#4a3220"/>
      {/* feet */}
      <g fill="#e2a63c"><path d="M46 117c-3 2-6 5-7 8 2 .6 3.400 0 4.600-1.500 .2 1.600 1 2.600 2.600 2.800 1.300-.6 1.800-1.800 1.800-3.200 1 1.300 2.200 1.800 3.800 1.400-.4-3.200-2.600-6-5.800-7.500z"/><path d="M74 117c3 2 6 5 7 8-2 .6-3.400 0-4.600-1.500-.2 1.600-1 2.600-2.600 2.800-1.300-.6-1.800-1.800-1.800-3.200-1 1.300-2.200 1.800-3.800 1.400 .4-3.200 2.600-6 5.800-7.500z"/></g>
      {/* body */}
      <path d="M60 46c23 0 37.500 19 36.500 45-.7 18-14.500 30-36.500 30s-35.800-12-36.500-30c-1-26 13.500-45 36.500-45z" fill="url(#owl-body)"/>
      {/* belly */}
      <path d="M60 70c15 0 22.500 13 21 28-1.300 13-9.500 21.500-21 21.500s-19.700-8.500-21-21.500c-1.500-15 6-28 21-28z" fill="url(#owl-belly)"/>
      <g fill="#c7a878"><path d="M49 90c1.600 3.400 4.400 3.400 6 0-1.200 1.500-4.800 1.500-6 0zM65 90c1.600 3.400 4.400 3.400 6 0-1.200 1.500-4.800 1.500-6 0zM57 98.500c1.600 3.400 4.400 3.400 6 0-1.200 1.500-4.800 1.500-6 0zM47.500 105c1.600 3.400 4.400 3.400 6 0-1.200 1.500-4.800 1.500-6 0zM66.500 105c1.600 3.400 4.400 3.400 6 0-1.200 1.500-4.800 1.500-6 0zM57 112c1.600 3.400 4.400 3.400 6 0-1.200 1.500-4.800 1.500-6 0z"/></g>
      <g className="head">
        {/* head with ear tufts in one shape */}
        <path d="M60 16c9 0 17 2 23.500 6.500 3.500-3 8-4.800 13-4.500 .8 6.500-1 12.500-4.500 17.500 3.500 9 2 20-5 28.500-6.500 8-16.500 12-27 12s-20.500-4-27-12c-7-8.500-8.500-19.500-5-28.500-3.500-5-5.300-11-4.500-17.500 5-.3 9.500 1.500 13 4.500 6.500-4.500 14.500-6.500 23.500-6.500z" fill="url(#owl-head)"/>
        <path d="M27 22c1.500 3.500 3.800 6.500 7 9M93 22c-1.500 3.500-3.800 6.500-7 9" stroke="#4a3220" strokeWidth="1.400" fill="none" strokeLinecap="round" opacity=".6"/>
        <g fill="#d9bb8f" opacity=".55"><circle cx="52" cy="21" r="1.100"/><circle cx="60" cy="19" r="1.300"/><circle cx="68" cy="21.500" r="1"/><circle cx="56" cy="25" r=".9"/><circle cx="64.500" cy="25" r="1"/></g>
        {/* facial disc */}
        <path d="M60 33c5.500-8 22-9 27.500 4 4.500 11-1 25-12.500 29.500-6 2.300-11.500 .5-15-4-3.500 4.500-9 6.300-15 4C33.500 62 28 48 32.500 37 38 24 54.500 25 60 33z" fill="url(#owl-disc)"/>
        {/* eyes */}
        <ellipse cx="46" cy="47" rx="12.600" ry="13" fill="#fdf6e6"/><ellipse cx="74" cy="47" rx="12.600" ry="13" fill="#fdf6e6"/>
        <g className="pupils">
          <circle cx="46.500" cy="48" r="8.200" fill="url(#owl-iris)"/><circle cx="73.500" cy="48" r="8.200" fill="url(#owl-iris)"/>
          <circle cx="46.500" cy="48" r="4.700" fill="#1b1612"/><circle cx="73.500" cy="48" r="4.700" fill="#1b1612"/>
          <circle cx="48.600" cy="45.600" r="2" fill="#fff"/><circle cx="75.600" cy="45.600" r="2" fill="#fff"/>
          <circle cx="44.300" cy="50.600" r=".9" fill="#fff" opacity=".7"/><circle cx="71.300" cy="50.600" r=".9" fill="#fff" opacity=".7"/>
        </g>
        <g className="lids" fill="#c9a577"><rect x="32" y="33" width="28" height="28" rx="14"/><rect x="60" y="33" width="28" height="28" rx="14"/></g>
        {/* brows */}
        <path d="M34.500 33.500c6.500-5.500 16.500-5 22.500 2.500-7-3.800-14.500-4.600-22.500-2.500z" fill="#5a3f28" opacity=".85"/><path d="M85.500 33.500c-6.500-5.500-16.500-5-22.500 2.500 7-3.800 14.500-4.600 22.500-2.500z" fill="#5a3f28" opacity=".85"/>
        {/* beak */}
        <path d="M60 51.500c4 .5 5.800 3.500 4.600 7-1 2.800-2.800 5-4.600 6.500-1.800-1.500-3.600-3.700-4.600-6.500-1.200-3.500 .6-6.500 4.600-7z" fill="url(#owl-beak)"/>
        <path d="M58.200 53.500c1-.8 2.200-.9 3.200-.4" stroke="#ffe7a6" strokeWidth="1" fill="none" strokeLinecap="round"/>
      {/* glasses */}
        <g fill="none" stroke="#e3c16f" strokeLinecap="round" strokeWidth="1.600">
          <path d="M35 55.500h23a11.500 8.500 0 0 1-23 0zM62 55.500h23a11.500 8.500 0 0 1-23 0z" fill="#ffffff" fillOpacity=".10"/>
          <path d="M35 55.500l-7.500-6M85 55.500l7.500-6M58 55.500h4"/>
        </g>
        </g>
      {/* bow tie */}
      <path d="M60 81c-5-5.500-10.500-7.500-14-7-1.300 4.500-1.300 10 0 14.500 3.500 .5 9-1.500 14-7.500z" fill="url(#owl-tie)"/><path d="M60 81c5-5.500 10.500-7.500 14-7 1.300 4.500 1.300 10 0 14.500-3.500 .5-9-1.500-14-7.500z" fill="url(#owl-tie)"/>
      <path d="M60 81c-4-.6-8-.2-13.400 1.500M60 81c4-.6 8-.2 13.400 1.500" stroke="#245aa3" strokeWidth="1" fill="none" strokeLinecap="round" opacity=".7"/>
      <rect x="56.400" y="76.800" width="7.200" height="8.400" rx="2.600" fill="#2a63b3"/><path d="M57.800 78.600h4.400" stroke="#7db5f5" strokeWidth="1" strokeLinecap="round"/>
      {reading && (
        <g className="paper">
          <path d={sheet} fill="#000" opacity=".2" transform="translate(1 1.6)" />
          <clipPath id="owl-sheet"><path d={sheet} /></clipPath>
          <path d={sheet} fill="#fbfaf6" />
          {paper
            ? <image href={paper} x="41" y="82" width="39" height="35" preserveAspectRatio="xMidYMin slice" clipPath="url(#owl-sheet)" opacity=".94" />
            : <path d="M46 88.500h20M46 95h29M46 101.500h17M46 108h29" stroke="#a3a8b4" strokeWidth="1.800" strokeLinecap="round" />}
          <rect className="scan" x="43" y="86" width="35" height="5" rx="2.500" fill="#4a93ea" opacity=".32" />
          <g className="tick"><circle cx="60.500" cy="99" r="9" fill="#2fae6a" /><path d="M56 99.300l3.200 3.200 5.800-6.400" stroke="#fff" strokeWidth="2.200" fill="none" strokeLinecap="round" strokeLinejoin="round" /></g>
        </g>
      )}
      {/* wings */}
      <g className="wing l"><path d="M27 74c-7 11-7 30 6 41 1-5 1.400-9 .8-13 2 2.500 3.600 3.500 5.700 4-1.500-5-1.800-9-1.400-13 1.400 2 2.600 3 4.400 3.600-4-8-8-16-15.500-22.600z" fill="#4f3622"/><path d="M27.500 78c-3 9-2 20 3.500 28M32 84c-.5 6 .5 12 3.500 17" stroke="#3b2717" strokeWidth="1.100" fill="none" strokeLinecap="round" opacity=".7"/></g>
      <g className="wing r"><path d="M93 74c7 11 7 30-6 41-1-5-1.400-9-.8-13-2 2.500-3.600 3.500-5.700 4 1.500-5 1.800-9 1.400-13-1.400 2-2.600 3-4.400 3.600 4-8 8-16 15.500-22.600z" fill="#4f3622"/><path d="M92.500 78c3 9 2 20-3.500 28M88 84c.5 6-.5 12-3.500 17" stroke="#3b2717" strokeWidth="1.100" fill="none" strokeLinecap="round" opacity=".7"/></g>
    </svg>
  );
}

/** Claude's answer: paragraphs, "- " bullets and **bold**, nothing else. */
function Answer({ text }: { text: string }) {
  const bold = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') && p.endsWith('**') && p.length > 4 ? <b key={i}>{p.slice(2, -2)}</b> : p));
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => { if (list.length) { const items = list; blocks.push(<ul key={blocks.length}>{items.map((l, i) => <li key={i}>{bold(l)}</li>)}</ul>); list = []; } };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (/^[-*•]\s+/.test(line)) { list.push(line.replace(/^[-*•]\s+/, '')); continue; }
    flush();
    if (line) blocks.push(<p key={blocks.length}>{bold(line.replace(/^#+\s*/, ''))}</p>);
  }
  flush();
  return <>{blocks}</>;
}

/**
 * A bank screenshot or export file handed to the CFO (2026-11-24, the owner: "give CFO a current copy of my
 * bank statement so it can catch my ledger up"). It is the same reader as "Upload a receipt" and "Import a
 * file", behind the CFO's door: a picture is read by Claude and its rows come back to tick; a CSV is read by
 * the app itself. Nothing is added until the button is pressed, and what is added on a connected account
 * waits for the bank's own entry, so nothing is doubled when the bank catches up.
 */
function FileCard({ file }: { file: File }) {
  const csv = /\.csv$/i.test(file.name) || /csv/.test(file.type);
  const { data: accounts } = useData<any[]>('/api/import/accounts');
  const { data: cats } = useData<any[]>('/api/categories');
  const [accountId, setAccountId] = useState('');
  const [step, setStep] = useState<'pick' | 'busy' | 'ready' | 'done'>('pick');
  const [rows, setRows] = useState<any[]>([]);
  const [text, setText] = useState('');
  const [pv, setPv] = useState<any>(null);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!accounts?.length || accountId) return;
    let last = '';
    try { last = localStorage.getItem('ledger-add-account') ?? ''; } catch { /* private window */ }
    setAccountId(String((accounts.find((a) => String(a.id) === last) ?? accounts.find((a) => a.type === 'checking') ?? accounts[0]).id));
  }, [accounts, accountId]);
  // A CSV costs nothing to look at, so it is opened straight away.
  useEffect(() => {
    if (!csv) return;
    file.text().then(async (t) => { setText(t); try { setPv(await api('/api/import/preview', { method: 'POST', body: { csv: t } })); } catch (e: any) { setErr(e.message); } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const accountName = accounts?.find((a) => String(a.id) === accountId)?.name ?? 'the account';
  const pickAccount = (
    <label className="cfo-file-account">From which account?
      <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>{(accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
    </label>
  );
  const read = async () => {
    setErr(''); setStep('busy');
    try {
      const image = await shrinkPicture(file).catch(() => { throw new Error("That file isn't a picture the app can read. Use a screenshot, a photo, or your bank's CSV export."); });
      const r = await api('/api/transactions/scan', { method: 'POST', body: { image, account_id: Number(accountId) } });
      if (!r.items.length) { setErr("Nothing that looks like a transaction was found in that picture."); setStep('pick'); return; }
      setRows(r.items.map((it: any, i: number) => ({ ...it, key: i, on: !it.already, category_id: String(it.category_id) })));
      setStep('ready');
    } catch (e: any) { setErr(e.message); setStep('pick'); }
  };
  const edit = (key: number, change: object) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const chosen = rows.filter((r) => r.on);
  const add = async () => {
    setErr(''); setStep('busy');
    let added = 0, failed = 0;
    for (const r of chosen) {
      try { await api('/api/transactions', { method: 'POST', body: { date: r.date, merchant: r.merchant, amount: Number(r.amount), category_id: Number(r.category_id), account_id: Number(accountId), direction: r.direction, force: true } }); added++; } catch { failed++; }
    }
    try { localStorage.setItem('ledger-add-account', accountId); } catch { /* private window */ }
    setNote(`${added} added to ${accountName}${failed ? `, ${failed} could not be added` : ''}. They count from now, and when the bank's own entries arrive they take these over, so nothing is counted twice.`);
    setStep('done');
    dispatchEvent(new Event('ledger-refresh'));
  };
  const bring = async () => {
    setErr(''); setStep('busy');
    try {
      const r = await api('/api/import', { method: 'POST', body: { csv: text, flip: pv.flipped, account_id: Number(accountId) } });
      const pend = (r.pendingAdded || 0) + (r.pendingKnown || 0);
      setNote(`${r.added} transaction${r.added === 1 ? '' : 's'} added to ${accountName}${r.skipped ? `, ${r.skipped} already there and skipped` : ''}.${pend ? ` ${pend} pending charge${pend === 1 ? '' : 's'} in the file: ${r.pendingAdded} added as waiting for the bank, ${r.pendingKnown} already entered.` : ''}`);
      setStep('done');
      dispatchEvent(new Event('ledger-refresh'));
    } catch (e: any) { setErr(/FOREIGN KEY/.test(e.message) ? 'Ledger is still showing its sample data, so there is no account of yours to add these to yet. Bring this file in once from Settings, "Import a file", which makes the account; after that it works from here.' : e.message); setStep('pick'); }
  };

  if (step === 'done') return <p className="good" role="status">{note}</p>;
  if (step === 'busy') return <p className="sub cfo-file-busy"><CfoOwl size={40} thinking /> {rows.length || csv ? 'Adding them' : 'Reading it'}<span className="cfo-dots"><i /><i /><i /></span></p>;
  if (csv) {
    return (
      <div className="cfo-file">
        {pv ? <p><b>{file.name}</b> has {pv.count} transaction{pv.count === 1 ? '' : 's'} from {dayShort(pv.from)} to {dayShort(pv.to)}{pv.pending ? `, plus ${pv.pending} pending` : ''}. Anything Ledger already has is skipped, and pending rows are added as waiting for the bank.</p> : !err && <p className="sub">Opening {file.name}</p>}
        {pv && <>{pickAccount}<div className="add-actions"><button className="primary" disabled={!accountId} onClick={bring}>Add them to {accountName}</button></div></>}
        {err && <p className="error" role="alert">{err}</p>}
      </div>
    );
  }
  if (step === 'pick') {
    return (
      <div className="cfo-file">
        <p>I can read <b>{file.name || 'that picture'}</b> and list what is in it for you to check. Nothing is added until you say so. The picture is sent to Anthropic to be read, and isn't kept.</p>
        {pickAccount}
        <div className="add-actions"><button className="primary" disabled={!accountId} onClick={read}>Read it</button></div>
        {err && <p className="error" role="alert">{err}</p>}
      </div>
    );
  }
  const known = rows.filter((r) => r.already).length;
  return (
    <div className="cfo-file">
      <p>I found {rows.length} in the picture{known ? `; ${known} ${known === 1 ? 'is' : 'are'} already in Ledger and left unchecked` : ''}. Check what to add to <b>{accountName}</b>.</p>
      <div className="cfo-file-rows scan-rows">
        {rows.map((r) => (
          <label key={r.key} className={`cfo-file-row ${r.on ? '' : 'off'}`}>
            <input type="checkbox" checked={r.on} onChange={(e) => edit(r.key, { on: e.target.checked })} />
            <span className="grow">{r.merchant}<small>{dayShort(r.date)}{r.already ? ` · already ${r.already === 'bank' ? 'at the bank' : 'entered'}` : ''}</small></span>
            <span className="cfo-file-end">
              <b className={`num ${r.direction === 'in' ? 'good' : ''}`}>{r.direction === 'in' ? '+' : '-'}{cents(Number(r.amount))}</b>
              <select aria-label={`Category for ${r.merchant}`} value={r.category_id} onChange={(e) => edit(r.key, { category_id: e.target.value })}>
                {(cats ?? []).filter((c) => (r.direction === 'in' ? c.kind !== 'expense' || String(c.id) === r.category_id : c.kind === 'expense' || c.kind === 'aside') || String(c.id) === r.category_id).filter((c) => !c.hidden || String(c.id) === r.category_id).map((c) => <option key={c.id} value={c.id}>{c.name}{c.kind === 'aside' ? ' (not counted)' : ''}</option>)}
              </select>
            </span>
          </label>
        ))}
      </div>
      {rows.some((r) => r.lines?.length) && <p className="sub">This looks like a receipt. Added here it goes in as one purchase; "Upload a receipt" in the + menu can split it by item.</p>}
      <div className="add-actions"><button className="primary" disabled={!chosen.length} onClick={add}>Add {chosen.length} to Ledger</button></div>
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}

/**
 * The CFO on a public demo copy (server/democfo.js): no question can be typed, since the demo has no AI.
 * It offers example questions and shows an answer written ahead of time for each, and says so in plain
 * words, with what a key on your own copy adds.
 */
function DemoCfo() {
  const { data } = useData<any>('/api/cfo/demo');
  const [turns, setTurns] = useState<{ q: string; a: string }[]>([]);
  const [busy, setBusy] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (turns.length) end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [turns]);
  const show = async (id: string) => {
    if (busy) return;
    setBusy(id);
    try { const r = await api(`/api/cfo/demo/${id}`); setTurns((t) => [...t, { q: r.q, a: r.reply }]); }
    catch (e: any) { setTurns((t) => [...t, { q: data.questions.find((x: any) => x.id === id)?.q || '', a: e.message }]); }
    setBusy('');
  };
  if (!data) return null;
  const group = (kind: string) => data.questions.filter((x: any) => x.kind === kind);
  const asked = new Set(turns.map((t) => t.q));
  const buttons = (kind: string) => group(kind).map((x: any) => <button key={x.id} type="button" disabled={!!busy} className={asked.has(x.q) ? 'asked' : ''} onClick={() => show(x.id)}>{x.q}</button>);
  return (
    <div className="cfo cfo-demo">
      <section className="card cfo-intro">
        <CfoOwl size={turns.length ? 72 : 128} thinking={!!busy} />
        <h2>Ask about your money, or about Ledger</h2>
        <p className="sub">On your own Ledger you type any question and Claude answers from your figures. <b>No AI is connected here, so these are example questions with answers written ahead of time</b>, filled in with the made-up figures you're looking at. Choose one to see what an answer looks like.</p>
      </section>
      {turns.length > 0 && (
        <div className="cfo-thread" aria-live="polite">
          {turns.map((t, i) => (
            <div key={i}>
              <div className="cfo-turn you"><p>{t.q}</p></div>
              <div className="cfo-turn cfo"><small className="cfo-example">An example answer, written ahead of time</small><Answer text={t.a} /></div>
            </div>
          ))}
          <div ref={end} />
        </div>
      )}
      <section className="card cfo-demo-pick" data-go="cfo-demo">
        <h3>About your money</h3>
        <div className="cfo-ideas">{buttons('money')}</div>
        <h3>About using Ledger</h3>
        <div className="cfo-ideas">{buttons('app')}</div>
      </section>
      <p className="cfo-foot">With an Anthropic API key added in Settings on your own Ledger, the CFO answers whatever you ask in your own words. It looks up your real transactions, bills and forecast as it goes, remembers the conversation, reads a bank screenshot to catch Ledger up, looks up tax rules on official sites, and can propose a change for you to confirm. A question usually costs about a cent or less.</p>
    </div>
  );
}

export default function Cfo() {
  const gig = useGig();
  const ai = useAi();
  const { data: state } = useData<any>('/api/cfo');
  const { data: auth } = useData<any>('/api/auth/status');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [id, setId] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [turns, busy]);
  // A question drafted somewhere else in the app (a purchase someone isn't sure counts for tax) is put in the
  // box for them to read and send. It is never sent by itself: every question costs a little.
  useEffect(() => {
    const take = () => { try { const d = sessionStorage.getItem('ledger-cfo-draft'); if (d) { sessionStorage.removeItem('ledger-cfo-draft'); setQ(d); } } catch { /* private window */ } };
    take();
    addEventListener('ledger-cfo-ask', take);
    return () => removeEventListener('ledger-cfo-ask', take);
  }, []);

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    setQ('');
    setTurns((t) => [...t, { who: 'you', text }]);
    setBusy(true);
    try {
      const r = await api('/api/cfo/ask', { method: 'POST', body: { id, question: text } });
      setId(r.id);
      setTurns((t) => [...t, { who: 'cfo', text: r.reply, looked: r.looked, sources: r.sources, cost: r.cost, actions: r.actions, links: r.links }]);
    } catch (e: any) {
      setTurns((t) => [...t, { who: 'cfo', text: e.message, failed: true }]);
    } finally {
      setBusy(false);
    }
  };
  // Confirm or cancel a proposed change. Either way the buttons give way to what happened.
  // A "Show me" button: put the panel away, open the place and ring the control (or open one of the + menu's forms).
  const showMe = (id: string) => {
    const place = CFO_PLACES[id];
    if (!place) return;
    dispatchEvent(new Event('ledger-cfo-close'));
    setTimeout(() => ('run' in place ? (window as any).ledgerGo?.(place.run) : goTo(place)), 60);
  };
  const act = async (turn: number, action: string, confirm: boolean) => {
    const mark = (result: string, bad = false) => setTurns((ts) => ts.map((t, i) => (i === turn ? { ...t, actions: t.actions?.map((a) => (a.id === action ? { ...a, result, bad } : a)) } : t)));
    try {
      const r = await api('/api/cfo/act', { method: 'POST', body: { id, action, confirm } });
      mark(r.note);
      if (r.done) dispatchEvent(new Event('ledger-refresh'));
    } catch (e: any) { mark(e.message, true); }
  };
  const total = turns.reduce((a, t) => a + (t.cost || 0), 0);
  // A bank screenshot or export file: shown as a card in the conversation, which does the reading and adding.
  const attach = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setTurns((t) => [...t, { who: 'you', text: `📎 ${file.name || 'A picture'}` }, { who: 'cfo', text: '', file }]);
  };
  const fileBox = <input id="cfo-file" className="camera-box" type="file" accept="image/*,.csv,text/csv" tabIndex={-1} aria-hidden="true" onChange={attach} />;

  // A public demo, or a look around with made-up figures inside the apps while no AI is set up.
  if (auth?.demo || (auth?.madeUp && state && !state.ready)) return <DemoCfo />;
  if (state && !state.ready) {
    return (
      <section className="card cfo-intro">
        <CfoOwl size={128} />
        {state.limitNote ? <p className="sub">{state.limitNote}</p> : <Empty action={{ label: 'Set up AI', run: () => goTo(GO.ai) }}>Your CFO runs on Claude. Switch on AI to ask about your money in plain words.</Empty>}
      </section>
    );
  }
  return (
    <div className="cfo">
      {turns.length === 0 ? (
        <section className="card cfo-intro">
          <CfoOwl size={128} />
          <h2>Ask about your money, or about Ledger</h2>
          {ai.plain ? <p className="sub">Your {ai.claude ? 'Claude' : 'Chief'} Financial Officer answers from this month's totals, your accounts, bills, debts and savings goals, {ai.via === 'other' ? (ai.name === 'your AI' ? 'using the AI you chose in Settings' : `using ${ai.name}`) : 'using the AI set up in your Home Assistant'}. It also knows its way around Ledger, so you can ask how or where to do something. That is the basic CFO: it can't dig through single transactions, look up tax rules, read a screenshot or suggest changes. Those need an Anthropic key of your own, under <a href="#connections" onClick={jump(GO.ai)}>Settings, "AI and logos"</a>. It explains your figures; it doesn't give financial or tax advice.</p> : <><p className="sub">Ask about your money, or how to do something in Ledger. Your CFO answers from your own accounts, bills, budgets and taxes.</p><p className="sub">Attach a bank screenshot or file with the paperclip. Nothing changes until you confirm.</p><p className="sub">Your CFO is an AI. It explains your figures, but it isn't tax or investment advice.</p></>}
          <div className="cfo-ideas">
            {[...(ai.plain ? IDEAS.filter((q) => !/forecast change/.test(q)) : IDEAS), ...(gig.on && !ai.plain ? [gigIdea()] : [])].map((s) => <button key={s} type="button" onClick={() => ask(s)}>{s}</button>)}
            {!ai.plain && <label htmlFor="cfo-file" className="cfo-idea-file" role="button" tabIndex={0}>📎 Catch Ledger up with my bank: here's a screenshot or file</label>}
          </div>
          {!ai.plain && <p className="guide-line"><GuideLink id="catch-up" label="Show me how to catch up from my bank" /></p>}
        </section>
      ) : (
        <div className="cfo-thread" aria-live="polite">
          <div className="cfo-top"><button type="button" disabled={busy} onClick={() => { setTurns([]); setId(''); }}>↺ New conversation</button></div>
          {turns.map((t, i) => (
            <div key={i} className={`cfo-turn ${t.who} ${t.failed ? 'failed' : ''}`}>
              {t.who === 'you' ? <p>{t.text}</p> : t.file ? <FileCard file={t.file} /> : <Answer text={t.text} />}
              {t.actions?.map((a) => (
                <div key={a.id} className="cfo-action">
                  <span>{a.summary}</span>
                  {a.result ? <small className={a.bad ? 'bad' : 'good'} role="status">{a.result}</small> : (
                    <span className="cfo-action-buttons"><button className="primary" onClick={() => act(i, a.id, true)}>Confirm</button><button onClick={() => act(i, a.id, false)}>Cancel</button></span>
                  )}
                </div>
              ))}
              {t.who === 'cfo' && t.links?.some((l) => CFO_PLACES[l.id]) ? (
                <div className="cfo-links" data-go="cfo-links">
                  {t.links.filter((l) => CFO_PLACES[l.id]).map((l) => <button key={l.id} type="button" className="chip" onClick={() => showMe(l.id)}>Show me: {l.label} ›</button>)}
                </div>
              ) : null}
              {t.who === 'cfo' && t.sources?.length ? (
                <div className="cfo-sources"><small>From the official page{t.sources.length > 1 ? 's' : ''}. Check there before relying on it:</small>
                  {t.sources.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer">{s.title}</a>)}
                </div>
              ) : null}
              {t.who === 'cfo' && !t.failed && (t.looked?.length || t.cost) ? (
                <small>{t.looked?.length ? `Looked at ${t.looked.join(', ')}` : ''}{t.looked?.length && t.cost ? ' · ' : ''}{t.cost ? `about $${t.cost.toFixed(2)}` : ''}</small>
              ) : null}
            </div>
          ))}
          {busy && <div className="cfo-turn cfo thinking"><CfoOwl size={46} thinking /><span>Looking through your accounts</span><span className="cfo-dots"><i /><i /><i /></span></div>}
          <div ref={end} />
        </div>
      )}
      <form className="cfo-ask" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        {fileBox}
        {!ai.plain && <label htmlFor="cfo-file" className="cfo-attach" role="button" tabIndex={0} title="Give your CFO a bank screenshot or file" aria-label="Give your CFO a bank screenshot or file">📎</label>}
        <textarea value={q} rows={1} placeholder="Ask your CFO a question" aria-label="Your question" disabled={busy}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(q); } }} />
        <button type="submit" className="primary" disabled={busy || !q.trim()}>Ask</button>
      </form>
      <p className="cfo-foot">
        Your question and the figures needed to answer it are sent to {ai.to}. Answers are an explanation of your own numbers, not financial or tax advice.
        {turns.length > 0 && <> {total > 0 ? `This conversation: about $${total.toFixed(2)}. ` : ''}The CFO remembers this conversation for two hours, or until you start a new one.</>}
      </p>
    </div>
  );
}
