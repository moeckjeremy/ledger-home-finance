// For a Ledger kept inside one of the apps and used on several of the household's devices through
// their own iCloud (2026-12-02). The app saves the Ledger to iCloud after it changes, and must tell
// what the person changed from what Ledger did by itself: a bank update can be fetched again by any
// device, so it is never worth a "which copy do you want to keep?" question; a typed purchase is.
// So two small marker files are kept beside the data, each holding only the time of the last such
// change. Nothing else reads them and they hold nothing about the household.
// Does nothing on any other kind of copy.
import fs from 'node:fs';
import path from 'node:path';
import { dbPath } from './db.js';
import { cents } from './money.js';

const on = process.env.HOST === '127.0.0.1' && (process.env.LEDGER_LOCAL_SECRET || '').length >= 32;
const file = (kind) => path.join(path.dirname(dbPath), kind === 'user' ? 'changed-user' : 'changed-auto');

/** Note that the Ledger changed: 'user' for something a person did, 'auto' for something Ledger did itself. */
export function markChanged(kind) {
  if (!on) return;
  try { fs.writeFileSync(file(kind), String(Date.now()), { mode: 0o600 }); } catch { /* the app then saves a little later than it might */ }
}

// Requests that change nothing worth keeping, or whose change is Ledger's own (the bank update marks itself).
const QUIET = /^\/(local\/|simplefin\/sync|cfo\/ask|highlight\/(seen|another)|auth\/|transactions\/scan|statements\/read|paystub\/read|paydays\/read-calendar|logos\/draw|team\/|update\/check|prices\/refresh|categories\/suggest$|setup\/budgets\/suggest|import\/preview)/;

// ---- Changes that haven't reached iCloud, kept so they can be made again ----------------------------
// When two of the household's devices change the Ledger before either has caught up, the app does not ask
// which to keep (2026-12-02: someone who isn't technical would see that as an error). The device that is
// behind takes the newer Ledger and then makes its own unsent changes again on top of it, so both sets
// survive. For that, each change a person makes is noted here as the request it was: method, address and
// what was sent. The notes sit beside the data, readable only by this app, and are dropped once the app
// says they reached iCloud. A change too large to note (a picture) is marked as one that can't be redone.
const logFile = () => path.join(path.dirname(dbPath), 'unsent.jsonl');
const BIG = 400_000;
function note(entry) { try { fs.appendFileSync(logFile(), JSON.stringify(entry) + '\n', { mode: 0o600 }); } catch { /* then it can't be redone */ } }
function readNotes() {
  try { return fs.readFileSync(logFile(), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
}
function writeNotes(list) { try { fs.writeFileSync(logFile(), list.map((e) => JSON.stringify(e)).join('\n') + (list.length ? '\n' : ''), { mode: 0o600 }); } catch { /* kept as it was */ } }

/** After the secret check: any request that changed something marks the Ledger as changed by a person, and is noted. */
export function installLocalMark(app) {
  if (!on) return;
  app.use('/api', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS' && !QUIET.test(req.path)) {
      const json = res.json.bind(res);
      res.json = (body) => { if (body && typeof body === 'object' && Number.isInteger(body.id)) res.locals.madeId = body.id; return json(body); };
      res.on('finish', () => {
        if (res.statusCode >= 400) return;
        const sent = req.body && typeof req.body === 'object' ? JSON.stringify(req.body) : '';
        // The address as it was asked for, without the "/api" in front (by now `req.path` has that back on it).
        note({ t: Date.now(), m: req.method, p: req.originalUrl.replace(/^\/api(?=\/)/, ''), ...(sent.length > BIG ? { big: true } : sent ? { b: req.body } : {}), ...(res.locals.madeId != null ? { id: res.locals.madeId } : {}) });
        markChanged('user');
      });
    }
    next();
  });
}

// A change that couldn't be made again, in words the person will recognize ("the $42.10 purchase at the grocery store you
// added at 3:12 PM"), from the note of the request it was. Empty when the note doesn't say enough.
const clock = (t) => { try { return new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
const AREAS = { transactions: 'a transaction', transfers: 'a transfer', recurrings: 'a bill', bills: 'a bill', categories: 'a category', 'category-groups': 'a category group',
  accounts: 'an account', goals: 'a savings goal', debts: 'a debt', zero: 'a budget amount', 'budget-plan': 'a budget amount', budgets: 'a budget amount',
  cashflow: 'the forecast', paydays: 'a payday', gig: 'your side gig', gigs: 'a side gig', allowance: 'an allowance', tax: 'the Taxes page', settings: 'a setting', changes: 'a planned change', holdings: 'a holding' };
function describe(e) {
  const b = e.b && typeof e.b === 'object' ? e.b : {};
  const parts = e.p.split('?')[0].split('/').filter(Boolean);
  const area = parts[0] || '', sub = parts[parts.length - 1] || '';
  const at = clock(e.t), when = at ? ` at ${at}` : '';
  const amount = Number.isFinite(Number(b.amount)) && b.amount !== '' && b.amount != null ? cents(Math.abs(Number(b.amount))) : '';
  const name = String(b.merchant || b.name || '').trim().slice(0, 60);
  if (e.big) return `a picture or file you added${when}`;
  if (area === 'transactions' && e.m === 'POST' && parts.length === 1 && name) return `the ${amount ? amount + ' ' : ''}${b.direction === 'in' ? 'deposit from' : 'purchase at'} ${name} you added${when}`;
  if (area === 'transfers' && e.m === 'POST') return `the ${amount ? amount + ' ' : ''}transfer you recorded${when}`;
  if (area === 'transactions' && e.m === 'PATCH' && (name || amount)) return `your edit to ${name ? `“${name}”` : 'a transaction'}${amount ? ` (${amount})` : ''}${when}`;
  if (area === 'transactions' && e.m === 'DELETE') return `a transaction you removed${when}`;
  if (area === 'transactions' && sub === 'split') return `a purchase you split${when}`;
  if (area === 'recurrings' && e.m === 'POST' && name) return `the bill “${name}”${amount ? ` (${amount})` : ''} you added${when}`;
  if (area === 'recurrings' && e.m === 'PATCH' && name) return `your change to the bill “${name}”${when}`;
  if (area === 'goals' && e.m === 'POST' && name) return `the savings goal “${name}” you added${when}`;
  if (area === 'categories' && e.m === 'POST' && name) return `the category “${name}” you added${when}`;
  const what = AREAS[area];
  if (!what) return '';
  return `${e.m === 'DELETE' ? 'something you removed from' : 'a change you made to'} ${what}${when}`.replace('removed from a ', 'removed: a ').replace('removed from an ', 'removed: an ');
}

/** After the JSON parser. The app's own two calls: these changes reached iCloud; make these changes again. */
/** Set by the App Store app while its free trial hasn't been started or has ended (`POST /api/local/hold`):
 *  the Ledger inside it stops updating from the bank by itself until it is unlocked. Kept in memory only,
 *  so a fresh start is never held until the app says so again, which it does on every page load. */
let held = false;
export const bankHeld = () => on && held;

export function installLocalReplay(app, port) {
  if (!on) return;
  app.post('/api/local/hold', (req, res) => { held = req.body?.on === true; res.json({ held }); });
  // Everything up to this moment is in iCloud: forget the notes.
  app.post('/api/local/sent', (req, res) => {
    const upto = Number(req.body?.upto) || 0;
    writeNotes(readNotes().filter((e) => e.t > upto));
    res.json({ ok: true });
  });
  // The newer Ledger from another device is in place: make this device's unsent changes again, in order.
  // Something this device made (a purchase, say) gets a new number in the newer Ledger, so later changes to
  // that same thing are pointed at the new number.
  app.post('/api/local/replay', async (req, res) => {
    const since = Number(req.body?.since) || 0;
    const all = readNotes();
    const mine = all.filter((e) => e.t > since);
    writeNotes([]);                                      // the changes made again below are noted afresh
    const renumber = new Map();                          // "transactions/527" -> 531
    const kind = (p) => p.split('?')[0].split('/')[1] || '';
    let done = 0; const failed = [];
    for (const e of mine) {
      if (e.big) { failed.push({ e }); continue; }
      let p = e.p;
      for (const [was, now] of renumber) {
        const [k, id] = was.split('/');
        if (kind(p) === k) p = p.replace(new RegExp(`/${id}(?=/|\\?|$)`), `/${now}`);
      }
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api${p}`, {
          method: e.m, headers: { 'content-type': 'application/json', 'x-ledger-local': process.env.LEDGER_LOCAL_SECRET },
          body: e.b === undefined ? undefined : JSON.stringify(e.b),
        });
        if (!r.ok) { if (r.status !== 404) failed.push({ e, status: r.status }); continue; }   // 404: the other device already removed it
        done++;
        if (e.id != null && e.m === 'POST') { const made = await r.json().catch(() => null); if (made && Number.isInteger(made.id) && made.id !== e.id) renumber.set(`${kind(e.p)}/${e.id}`, made.id); }
      } catch { failed.push({ e }); }
    }
    // What couldn't be kept, in words, for the page to show (six at most; nothing here leaves the device).
    const what = [...new Set(failed.map((f) => describe(f.e)).filter(Boolean))].slice(0, 6);
    res.json({ done, failed: failed.length, of: mine.length, what });
  });
}
