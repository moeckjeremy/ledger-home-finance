// For a Ledger kept inside one of the apps and used on several of the household's devices through
// their own iCloud (2026-12-02). The app saves the Ledger to iCloud after it changes, and must tell
// what the person changed from what Ledger did by itself: a bank update can be fetched again by any
// device, so it is never worth a "which copy do you want to keep?" question; a typed purchase is.
// So two small marker files are kept beside the data, each holding only the time of the last such
// change. Nothing else reads them and they hold nothing about the household.
// Does nothing on any other kind of copy.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { db, dbPath, onWrite, ledgerMark, ledgerNow, LedgerReplaced, getSetting, setSetting, forgetSettings } from './db.js';
import { cents } from './money.js';
import { ROUTES, SEEN, CHILDREN, FIGURES, findRoute, numbersIn, strayNumbers, removesBy, replayable, replayList, ADD_LOOK } from './replayroutes.js';
import { getRecurrings } from './recurring.js';
import { LEFT } from './leftnames.js';

const on = process.env.HOST === '127.0.0.1' && (process.env.LEDGER_LOCAL_SECRET || '').length >= 32;
const file = (kind) => path.join(path.dirname(dbPath), kind === 'user' ? 'changed-user' : 'changed-auto');

/** Note that the Ledger changed: 'user' for something a person did, 'auto' for something Ledger did itself. */
// The request whose change is being made, followed through every await (see installLocalMark).
const writing = new AsyncLocalStorage();

export function markChanged(kind) {
  if (!on) return;
  try { fs.writeFileSync(file(kind), String(Date.now()), { mode: 0o600 }); } catch { /* the app then saves a little later than it might */ }
}

// Requests that change nothing worth keeping, or whose change is Ledger's own (the bank update marks itself).
const QUIET = /^\/(local\/|replay\/held|simplefin\/sync|cfo\/ask|highlight\/(seen|another)|auth\/|transactions\/scan|statements\/read|paystub\/read|paydays\/read-calendar|logos\/draw|team\/|update\/check|prices\/refresh|categories\/suggest$|setup\/budgets\/suggest|import\/preview)/;

// ---- Changes that haven't reached iCloud, kept so they can be made again ----------------------------
// When two of the household's devices change the Ledger before either has caught up, the app does not ask
// which to keep (2026-12-02: someone who isn't technical would see that as an error). The device that is
// behind takes the newer Ledger and then makes its own unsent changes again on top of it, so both sets
// survive. For that, each change a person makes is noted here as the request it was: method, address and
// what was sent. The notes sit beside the data, readable only by this app, and are dropped once the app
// says they reached iCloud. A change too large to note (a picture) is marked as one that can't be redone.
const logFile = () => path.join(path.dirname(dbPath), 'unsent.jsonl');
// The changes a replay didn't make, kept on this device until the person has read them: through a restart, the app
// being closed and another Ledger taken in before they look (a list that vanished unread would lose them as surely).
// Beside the Ledger, never in it, so it is never shared or brought in with a file. Words, and a purchase's amount so it
// can be entered again (shown only in the opened list).
const heldFile = () => path.join(path.dirname(dbPath), 'held.json');
// The keys of rows the person has read, kept apart so a row read is never listed again, whatever stops a replay between
// putting rows on the list and recording that it did. Keys only, nothing about the change. Written before a read row
// leaves the list, so a stop between the two leaves it listed, never lost. The newest READ_KEPT are kept.
const readFile = () => path.join(path.dirname(dbPath), 'held-read.json');
const READ_KEPT = (process.env.LEDGER_TEST === '1' && Number(process.env.LEDGER_READ_KEPT)) || 20000;
function readMarks() {
  let v;
  // Not there: no marks. Damaged (it doesn't parse): no marks either, a row may then be listed again, shown twice rather
  // than lost. Not readable (any other error) is unknown: it throws, so nothing is listed or marked over the marks kept.
  let text;
  try { text = fs.readFileSync(readFile(), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return new Map(); throw Object.assign(e, { unsure: true }); }
  try { v = JSON.parse(text); } catch { return new Map(); }
  return new Map(v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v).filter(([, t]) => Number.isFinite(t)) : []);
}
// A test Ledger may set a smaller most, to show what happens when it is reached.
const HELD_MOST = (process.env.LEDGER_TEST === '1' && Number(process.env.LEDGER_HELD_MOST)) || 2000;
class HeldFull extends Error { constructor() { super('The list of changes not made is full. Read it on this device, then Ledger can catch up.'); this.name = 'HeldFull'; } }
// One list for the device. Rows from earlier versions, with or without the Ledger number they once carried, are kept
// and shown: nothing on the list is ever dropped unread. Another Ledger is never put in place over unread rows (the
// app asks the person to read them first), so the list always belongs to the Ledger in place.
// A list that is there but damaged (it doesn't parse, isn't a list, or has a row without its key or words) is never
// filtered in silence: its bytes are copied aside once, under their own hash, and read back before anything can write
// the list again (a copy that can't be made throws, marked unsure, and nothing is rewritten). The good rows stay, and one
// row says part of the list couldn't be read: the same damage is listed once, a different one again. Reading that row
// never removes the copy (erase does).
const heldRowOk = (x) => !!x && typeof x.key === 'string' && typeof x.text === 'string';
function readHeldFile() {
  // Read as bytes: the damaged copy and its name are made from exactly what is on disk, so bytes that aren't valid
  // text are never lost to a decoding and two different damaged files never share a name.
  let bytes;
  try { bytes = fs.readFileSync(heldFile()); } catch (e) { if (e.code === 'ENOENT') return []; throw Object.assign(e, { unsure: true }); }
  const text = bytes.toString('utf8');
  let v;
  // Bytes that don't survive as text are damage too, even inside a list that would otherwise read.
  if (Buffer.from(text, 'utf8').equals(bytes)) { try { v = JSON.parse(text); } catch { v = undefined; } }
  if (Array.isArray(v) && v.every(heldRowOk)) return v;
  const hash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const copy = path.join(path.dirname(dbPath), `held.damaged-${hash}.json`);
  keepCopy(copy, bytes);
  const good = Array.isArray(v) ? v.filter(heldRowOk) : [], key = `damaged:held-${hash}`;
  // Its row carries a read mark once read (below, dropHeld), so the same damage met again is not listed twice.
  return good.some((x) => x.key === key) || readMarks().has(key) ? good : [...good, { key, t: 0, removed: false, text: DAMAGED, label: "Part of this list couldn't be read" }];
}
// A copy already there is trusted only if it holds exactly these bytes; one that differs (cut short, say) is written
// again. One that can't be read stops here (unsure), before anything rewrites the list.
function keepCopy(copy, bytes) {
  let have;
  try { have = fs.readFileSync(copy); } catch (e) { if (e.code !== 'ENOENT') throw Object.assign(e, { unsure: true }); }
  if (!have || !have.equals(bytes)) writeWhole(copy, bytes);
}
export function readHeld() { return readHeldFile(); }
// A file set aside whose bytes read but whose content doesn't (cut JSON, not a list, bytes that aren't text) goes the
// way a damaged held.json does: kept byte for byte beside the Ledger, one row lists it, and the file goes, so damage at
// rest never holds the catch-up for good. A read that fails throws (unsure) and the file stays. Null when it is gone.
const GONE_DAMAGED = Symbol('damaged');
const batchOk = (b) => !!b && Array.isArray(b.mine) && Array.isArray(b.all);
// A note in a batch is an object with its method and address; anything else (a null, a number) is damage. Those that
// read go on as usual, so one bad entry never costs the rest.
const noteOk = (e) => !!e && typeof e === 'object' && !Array.isArray(e) && typeof e.m === 'string' && typeof e.p === 'string';
const rowsGood = (v) => v.filter(heldRowOk);
const batchGood = (b) => ({ ...b, mine: b.mine.filter(noteOk), all: b.all.filter(noteOk) });
const entries = (v) => (Array.isArray(v) ? v.length : v.mine.length + v.all.length);
function readAside(file, ok, good) {
  let bytes;
  try { bytes = fs.readFileSync(file); } catch (e) { if (e.code === 'ENOENT') return null; throw Object.assign(e, { unsure: true }); }
  const text = bytes.toString('utf8');
  let v;
  if (Buffer.from(text, 'utf8').equals(bytes)) { try { v = JSON.parse(text); } catch { v = undefined; } }
  // Whole and every entry readable: as it is. Whole with some entries that aren't: the bytes are kept and listed as
  // damage below, and the entries that read go on (the caller rewrites or removes the file as usual).
  let rest = null;
  if (ok(v)) { if (!good) return v; rest = good(v); if (entries(rest) === entries(v)) return v; }
  // An empty file holds nothing to read again (both are written whole through a copy, so it is a write that never
  // happened): it goes quietly.
  if (!bytes.length) { fs.unlinkSync(file); return GONE_DAMAGED; }
  const hash = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  keepCopy(path.join(path.dirname(dbPath), `held.damaged-${hash}.json`), bytes);
  // Listed before the file goes; read, it keeps a read mark, so a file that couldn't be removed is never listed twice.
  addHeld([{ key: `damaged:aside-${hash}`, t: 0, removed: false, text: DAMAGED, label: "Part of a list set aside couldn't be read" }]);
  if (rest) return rest;
  fs.unlinkSync(file);
  return GONE_DAMAGED;
}
// Adds what fits of `items` and returns the keys it listed. No row is ever dropped to make room: what doesn't fit throws
// HeldFull after the rest is written, so a batch longer than the list goes on in parts as it is read.
function addHeld(items, already = new Set()) {
  if (!items.length) return [];
  const all = readHeldFile(), keys = new Set(all.map((x) => x.key)), read = readMarks();
  const fresh = items.filter((x, i) => !keys.has(x.key) && !already.has(x.key) && !read.has(x.key) && items.findIndex((y) => y.key === x.key) === i);
  if (!fresh.length) return [];
  const fits = fresh.slice(0, Math.max(0, HELD_MOST - all.length));
  if (fits.length) writeWhole(heldFile(), JSON.stringify([...all, ...fits].sort((a, b) => a.t - b.t)));
  if (fits.length < fresh.length) throw Object.assign(new HeldFull(), { listed: fits.map((x) => x.key) });
  return fits.map((x) => x.key);
}
function dropHeld(keys) {
  const gone = new Set(keys), rows = readHeldFile(), now = Date.now();
  const read = readMarks();
  // Every row read gets a mark, a cut line's too: a set-aside list that couldn't be removed is turned into rows again,
  // and its cut line must not be listed again. A line cut inside its first bytes may share its name with a different
  // one: in the device's own list the mark is dropped when such a line turns up again (readNotes); in a list set aside
  // the second is not listed, and both are kept in unsent.damaged.txt.
  for (const x of rows) if (gone.has(x.key)) read.set(x.key, now);
  writeWhole(readFile(), JSON.stringify(Object.fromEntries([...read].sort((a, b) => b[1] - a[1]).slice(0, READ_KEPT))));
  // The damaged lines go aside before their rows leave the list: if that can't be done, the rows stay listed (a line
  // still in the journal drops its mark when next read, so it would be listed again anyway).
  setDamagedAside(keys.filter((k) => rows.some((x) => x.key === k)));
  writeWhole(heldFile(), JSON.stringify(rows.filter((x) => !gone.has(x.key))));
}
// A purchase on this copy that an edit or a category could leave wrong while changing only its own row: one that is
// split (or a part), a side of a transfer, waiting for the bank or still pending, marked as not paying a bill, paying a
// bill or a gig, or a credit on a card with statement credits. Held then, and listed. A reason, or null.
const tableThere = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
function purchaseBusy(id) {
  const t = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
  if (!t) return 'gone';
  if (t.split_of != null || db.prepare('SELECT 1 FROM transactions WHERE split_of = ? LIMIT 1').get(id)) return 'split';
  if (t.pair != null || db.prepare("SELECT 1 FROM categories WHERE id = ? AND kind = 'transfer'").get(t.category_id)) return 'transfer';
  if (t.waiting || t.pending) return 'waiting';
  if (tableThere('bill_unpaired') && db.prepare('SELECT 1 FROM bill_unpaired WHERE tx_id = ?').get(id)) return 'bill';
  if (tableThere('gig_jobs') && db.prepare('SELECT 1 FROM gig_jobs WHERE paid_tx = ?').get(id)) return 'gig';
  if (t.amount > 0 && tableThere('card_credits') && db.prepare('SELECT 1 FROM card_credits WHERE account_id = ?').get(t.account_id)) return 'credit';
  if (getRecurrings().some((r) => r.paid_tx === id)) return 'bill';
  return null;
}
// A purchase added past the duplicate check, onto an account whose charges the bank lists on this copy.
function addBusy(b) {
  if (!b?.force) return null;
  const a = db.prepare('SELECT type, manual FROM accounts WHERE id = ?').get(Number(b.account_id));
  return !a ? 'gone' : a.type !== 'cash' && !a.manual ? 'forced' : null;
}
// A purchase added, whole, as this copy saved it (ADD_LOOK, server/replayroutes.js).
function savedLook(id) {
  if (!columnsOf.has('transactions:add')) { const have = new Set(db.prepare('PRAGMA table_info(transactions)').all().map((c) => c.name)); columnsOf.set('transactions:add', ADD_LOOK.filter((c) => have.has(c))); }
  const cols = columnsOf.get('transactions:add');
  const row = db.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(', ')} FROM transactions WHERE id = ?`).get(id);
  return row ? crypto.createHash('sha256').update(JSON.stringify(cols.map((c) => row[c]))).digest('hex').slice(0, 16) : null;
}
const ADD_PATH = '/transactions';
// The address as it was asked for, without "/api" or a query: `req.path` changes as the request moves between routers.
const addressOf = (req) => req.originalUrl.split('?')[0].replace(/^\/api(?=\/)/, '');
// The purchase an allowed change is about, by its number on this copy.
const purchaseIn = (key, sendAs) => Number(key === 'POST /transactions/categorize' ? sendAs.b?.ids?.[0] : sendAs.p.split('?')[0].split('/')[2]);
// What is sent with a change is noted so it can be made again, but never a secret: a key, a token, a password, a setup
// code or a calendar's private link is taken out first. A change that was nothing but a secret (connecting the bank,
// saving a key) is noted without what was sent and is not made again; the household is told to set it up again.
// tests/unsent.test.mjs reads every route and fails when one takes a field named like a secret that this misses.
export const SECRET_FIELD = /^(key|keys|token|password|passcode|code|secret|calendar|access|access_url|api_key|apikey|app_password)$/i;
// A few routes use one of those names for something that is not a secret (By paycheck's `key` is a bill's usual date).
// Home Assistant's calendar is named by its entity id, not by a private link.
export const NOT_SECRET = { '/paychecks/move': ['key'], '/paychecks/aside': ['key'], '/gig/pay': ['haCalendar'] };
function stripSecrets(body, p = '') {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { body, had: false };
  const plain = NOT_SECRET[String(p).split('?')[0]] || [];
  let had = false;
  const out = {};
  for (const [k, v] of Object.entries(body)) { if (SECRET_FIELD.test(k) && !plain.includes(k)) had = true; else out[k] = v; }
  return { body: out, had };
}
const BIG = 400_000;
// A change whose note couldn't be written is not made: saved here with no note, it would never reach the household's
// other devices nor be listed. The person is told it wasn't saved (server/errorlog.js answers it in these words).
export const NOT_NOTED = "This wasn't saved because Ledger couldn't record the change. Try again.";
class NotNoted extends Error { constructor() { super(NOT_NOTED); this.name = 'NotNoted'; } }
const newW = () => crypto.randomBytes(6).toString('hex');
// Forced to disk as it is written, as the database's own change is: a note lost to a power cut while its change was
// kept would leave that change never sent and never listed.
// Written whole or not at all: a write that comes up short or fails is cut back to where the list ended, so no half
// line is left to spoil it, and the caller refuses the change.
function note(entry) {
  let fd = null, size = null;
  try {
    fd = fs.openSync(logFile(), 'a', 0o600);
    size = fs.fstatSync(fd).size;
    // After a line cut off by a stop, the note starts on a line of its own: the cut line stays as it is, to be listed.
    const data = Buffer.from((size > 0 && !endsWithBreak(size) ? '\n' : '') + JSON.stringify(entry) + '\n', 'utf8');
    for (let at = 0; at < data.length;) {
      const n = fs.writeSync(fd, data, at, data.length - at);
      if (!(n > 0)) throw new Error('The note could not be written in full.');
      at += n;
    }
    fs.fsyncSync(fd);
    return true;
  } catch {
    if (fd != null && size != null) try { fs.ftruncateSync(fd, size); fs.fsyncSync(fd); } catch { /* cut off before the next note */ }
    return false;
  } finally { if (fd != null) try { fs.closeSync(fd); } catch { /* already closed */ } }
}
function endsWithBreak(size) {
  const rd = fs.openSync(logFile(), 'r'), b = Buffer.alloc(1);
  try { fs.readSync(rd, b, 0, 1, size - 1); } finally { fs.closeSync(rd); }
  return b[0] === 0x0a;
}
// A change made again whose fresh note couldn't be written: it is in the Ledger, but nothing on disk says so yet. Kept
// here, by batch and place, so the replay can write the note again or record the place as made, never send it twice.
const lostNotes = new Map();
const madeHere = new Map();
// No list at all is an empty one. A list that is there but can't be read, or has a line that isn't whole, throws and
// is left exactly as it is: it may be the only record of changes not yet in iCloud, and replacing it with what could
// be read would lose the rest.
function readNotes(from = logFile(), { aside = false } = {}) {
  let text;
  try { text = fs.readFileSync(from, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  const out = [], byW = new Map(), damaged = [];
  for (const l of text.split('\n').filter(Boolean)) {
    let e = null;
    try { e = JSON.parse(l); } catch { /* below */ }
    // How a change noted as it was being made was finally answered: kept on its note.
    if (e && typeof e === 'object' && typeof e.of === 'string' && Number.isInteger(e.st) && !('m' in e)) { const n = byW.get(e.of); if (n) n.st = e.st; continue; }
    if (!(e && typeof e === 'object' && typeof e.m === 'string' && typeof e.p === 'string')) { damaged.push(l); continue; }
    if (typeof e.w === 'string') byW.set(e.w, e);
    out.push(e);
  }
  // A list set aside with a Ledger no longer here is never replayed, so it is read whole: its good notes, and each
  // damaged line as a row of its own.
  if (aside) return { notes: out, damaged };
  if (damaged.length) {
    // Never passed over in silence: each damaged line is listed for the person to read, and only once it has been read
    // does it leave the list of changes (dropHeld), so the device catches up again.
    // A cut line read is moved aside with its row, so one in this list now is a new one, even with the same bytes (a
    // change cut inside its first few bytes leaves only "{"): its read mark goes and it is listed. Lists set aside keep
    // their marks, since they can be turned into rows again.
    if (from === logFile()) {
      try {
        const keys = new Set(damaged.map(damagedKey)), marks = readMarks();
        if ([...keys].some((k) => marks.has(k))) { for (const k of keys) marks.delete(k); writeWhole(readFile(), JSON.stringify(Object.fromEntries(marks))); }
        addHeld(damaged.map(damagedRow));
      } catch { /* listed on the next try */ }
    }
    throw new Error('The list of changes not yet in iCloud has a damaged line; it is kept as it is.');
  }
  return out;
}
// A line of the list of changes that can't be read: most often one cut off when the app was ended as the change was
// being recorded (its change was then never made), or one a later note was once written onto.
const damagedKey = (l) => 'damaged:' + crypto.createHash('sha256').update(l).digest('hex').slice(0, 16);
const DAMAGED = "Ledger couldn't read part of its record of changes on this device. Check whether anything you entered is missing, and enter it again if it is.";
const damagedRow = (l) => ({ key: damagedKey(l), t: 0, removed: false, text: DAMAGED, label: 'A change that was cut off' });
// Once read, damaged lines leave the list of changes; a copy is kept beside it (erase removes it).
function setDamagedAside(keys) {
  const gone = new Set(keys.filter((k) => k.startsWith('damaged:')));
  if (!gone.size || !there(logFile())) return;
  const lines = fs.readFileSync(logFile(), 'utf8').split('\n').filter(Boolean);
  const out = lines.filter((l) => gone.has(damagedKey(l)));
  if (!out.length) return;
  fs.appendFileSync(path.join(path.dirname(dbPath), 'unsent.damaged.txt'), out.join('\n') + '\n', { mode: 0o600 });
  writeWhole(logFile(), lines.filter((l) => !gone.has(damagedKey(l))).map((l) => l + '\n').join(''));
}
// Written whole, flushed and read back, then put in place and read back again, so an app ended part-way leaves the old
// list or the new one, never half of one; and a write that failed or came up short throws, leaving the old one where
// it was. Whatever called it then stops before anything is removed.
function writeWhole(file, text) {
  // Every failure here is unknown to the caller (a write that came up short, a read-back that differs, after the rename
  // too): marked unsure, so it waits and refuses rather than taking it for damaged content.
  try { writeWholeNow(file, text); } catch (e) {
    // Its temporary copy is never the list: removed if still there, so failed writes leave nothing behind.
    try { fs.unlinkSync(`${file}.tmp`); } catch { /* not there, or removed at the next write */ }
    throw Object.assign(e, { unsure: true });
  }
}
function writeWholeNow(file, text) {
  const tmp = `${file}.tmp`, data = Buffer.isBuffer(text) ? text : Buffer.from(text, 'utf8');
  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    for (let at = 0; at < data.length;) {
      const n = fs.writeSync(fd, data, at, data.length - at);
      if (!(n > 0)) throw new Error('The list could not be written in full.');
      at += n;
    }
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  if (!fs.readFileSync(tmp).equals(data)) throw new Error('The list did not read back as it was written.');
  fs.renameSync(tmp, file);
  if (!fs.readFileSync(file).equals(data)) throw new Error('The list did not read back as it was written.');
}
const writeNotes = (list) => writeWhole(logFile(), list.map((e) => JSON.stringify(e)).join('\n') + (list.length ? '\n' : ''));

/** After the secret check: any request that changed something marks the Ledger as changed by a person, and is noted. */
/** Wraps the add route's handler: the savepoint its add is made in opens as the handler starts, which is synchronous,
 *  so nothing from another request can run between the two. */
export const withAddSavepoint = (handler) => (req, res, next) => {
  const at = res.locals.addAt;
  if (at) {
    res.locals.addAt = null;
    db.exec(`SAVEPOINT ${at.name}`);
    if (at.name === 'replay_add') res.locals.expect = at.expect; else res.locals.noteAdd = true;
  }
  try { return handler(req, res, next); } catch (e) {
    // A handler that throws before it answers takes its add back at once: left for the response's close, a later
    // turn, the savepoint would stay open, and another request's change would land inside it (or, on the phone, be
    // refused).
    takeBackAdd(res);
    throw e;
  }
};
const takeBackAdd = (res) => {
  if (res.locals.expect) { res.locals.expect = null; try { db.exec('ROLLBACK TO replay_add; RELEASE replay_add'); } catch { /* already closed */ } }
  if (res.locals.noteAdd) { res.locals.noteAdd = false; try { db.exec('ROLLBACK TO note_add; RELEASE note_add'); } catch { /* already closed */ } }
};
export function installLocalMark(app) {
  if (!on) return;
  // Once a change's note has failed, every later write of that request is refused too (a route that caught the first).
  onWrite((does) => { const c = writing.getStore(); if (!c || (c.noted && !c.failed) || !does()) return; if (c.failed) throw new NotNoted(); c.early(); });
  // Notes written before secrets were taken out: taken out now, once at start.
  let old = [];
  try { old = readNotes(); } catch (e) { console.error(e.message); }
  if (old.some((e) => e.b && stripSecrets(e.b, e.p).had)) try {
    writeNotes(old.map((e) => { if (!e.b) return e; const { body, had } = stripSecrets(e.b, e.p); if (!had) return e; const { b, ...keep } = e; return Object.keys(body).length ? { ...keep, b: body, partly: true } : { ...keep, secret: true }; }));
  } catch { /* tried again at the next start */ }
  app.use('/api', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS' && !QUIET.test(req.path)) {
      // While notes from the Ledger that was here are still to be set aside, the list of changes belongs to that Ledger:
      // a change made now would be noted in it, set aside with it and listed to enter again though it is made here.
      // Refused before anything is written; each refusal tries the set-aside once more, so a passing fault clears.
      if (setAsideOwed()) return res.status(503).json({ error: OWED });
      // The highest number of each kind of record just before this change runs: a replay of changes from here on can
      // then tell a record that was already there (shared with the household's other devices) from one made since.
      const top = tops();
      const was = wasFor(req.path);
      // A change made again by the replay below names the Ledger it is meant for: if another is in place by now it is
      // not made, so nothing lands twice; and its note carries the replay's id, so an interrupted replay can tell
      // its own notes from the person's.
      const again = req.headers['x-ledger-local'] && req.headers['x-ledger-replay'];
      if (again) {
        const [id, at, pos] = String(again).split(':');
        if (Number(at) !== ledgerNow()) return res.status(409).json({ error: 'Your Ledger was replaced while this was running, so nothing was saved. Try again.' });
        res.locals.replay = id;
        if (/^\d+$/.test(pos || '')) res.locals.pos = Number(pos);
        // An add made again with the row the other copy saved: made inside a savepoint, compared, and taken back whole
        // if this copy saved it differently. The savepoint is opened by the add route itself (withAddSavepoint), never
        // here: the request's body is still arriving at this point, and anything another request changed meanwhile
        // would fall inside it and be taken back with it.
        const expect = req.headers['x-ledger-expect'];
        if (expect && req.method === 'POST' && addressOf(req) === ADD_PATH) {
          res.locals.addAt = { name: 'replay_add', expect: String(expect) };
          // The phone engine counts on this: a savepoint its memory dropped stays held, refusing every change, until this
          // take-back closes it, even for a request that died before its answer.
          res.on('close', () => { if (res.locals.expect) { res.locals.expect = null; try { db.exec('ROLLBACK TO replay_add; RELEASE replay_add'); } catch { /* already closed */ } } });
        }
      }
      // An ordinary add is noted at its answer, after it is made: made inside a savepoint (opened by the route, as
      // above), so a note that can't be written takes it back whole and the person is told it wasn't saved.
      if (!again && req.method === 'POST' && addressOf(req) === ADD_PATH) {
        res.locals.addAt = { name: 'note_add' };
        // As above: the phone engine counts on this take-back to close a dropped savepoint.
        res.on('close', () => { if (res.locals.noteAdd) { res.locals.noteAdd = false; try { db.exec('ROLLBACK TO note_add; RELEASE note_add'); } catch { /* already closed */ } } });
      }
      const json = res.json.bind(res);
      res.json = (body) => {
        if (body && typeof body === 'object' && Number.isInteger(body.id)) res.locals.madeId = body.id;
        if (req.method === 'POST' && addressOf(req) === ADD_PATH && res.statusCode < 400 && Number.isInteger(res.locals.madeId)) { try { res.locals.saved = savedLook(res.locals.madeId); } catch { /* none: an add made again from it is held */ } }
        if (res.locals.expect) {
          const same = res.statusCode < 400 && res.locals.saved && res.locals.saved === res.locals.expect;
          res.locals.expect = null;
          if (same) db.exec('RELEASE replay_add');
          else {
            db.exec('ROLLBACK TO replay_add; RELEASE replay_add');
            res.locals.madeId = null; res.locals.saved = null;
            res.status(422);
            return json({ error: 'This copy would save that purchase differently, so it was not made.', held: 'differs' });
          }
        }
        if (res.locals.noteAdd) {
          res.locals.noteAdd = false;
          let ok = true;
          if (res.statusCode < 400) { ctx.noted = true; try { ok = noteNow(); } catch (e) { ok = false; console.error(e.message); } }
          if (!ok) {
            db.exec('ROLLBACK TO note_add; RELEASE note_add');
            res.locals.madeId = null; res.locals.saved = null;
            res.status(503);
            return json({ error: NOT_NOTED });
          }
          // Kept only if it closes: a release refused (the phone's engine, its memory rebuilt, has already dropped the add)
          // answers as a note that can't be written does. The add's note is on disk by now; the answer's status marks it
          // as perhaps not saved (writeHead below), so it is listed with "check whether it was saved" and never made again.
          try { db.exec('RELEASE note_add'); } catch (e) {
            console.error(e.message);
            try { db.exec('ROLLBACK TO note_add; RELEASE note_add'); } catch { /* already closed */ }
            res.locals.madeId = null; res.locals.saved = null;
            res.status(503);
            // The phone's engine says what to do, and when it can't tell whether the add was kept it never says try again.
            return json({ error: e?.code === 'LEDGER_JOURNAL' ? e.message : NOT_NOTED });
          }
        }
        // A change the replay made again: how the record it names looks as it answers, kept with its note, so a restart
        // compares later changes with this and never with whatever has taken the record's place since.
        if (res.locals.replay && res.statusCode < 400) { try { res.locals.look = lookAfter(req.method, req.originalUrl.replace(/^\/api(?=\/)/, ''), req.body, res.locals.madeId); } catch { /* none: later changes to it are held */ } }
        return json(body);
      };
      // The note is written as the answer's status is set, before any of the answer goes out (Node calls writeHead
      // first, whether a route answers with json, send or end): a change answered is always noted, even if the engine
      // is stopped a moment later. Noting it after the answer had left would leave a change saved here that is never
      // sent to the other devices, nor listed.
      // Sooner still, at the first statement that changes the Ledger (told by db.js, the request followed through every
      // await by `writing`): a route that saves and then waits on another site (prices, a calendar, an update check)
      // is noted before it waits. An add and a change made again by the replay are noted at the answer, which their
      // notes need (the saved row's look); both run start to finish without waiting.
      const atHead = !!again || (req.method === 'POST' && addressOf(req) === ADD_PATH);
      const ctx = { noted: false, failed: false, w: null, early: null };
      ctx.early = () => {
        if (atHead || ctx.noted) return;
        ctx.noted = true; ctx.w = newW();
        let ok = false;
        try { ok = noteNow(); } catch (e) { console.error(e.message); }
        if (!ok) { ctx.failed = true; throw new NotNoted(); }
      };
      const writeHead = res.writeHead;
      let headed = false;
      res.writeHead = function (...args) {
        if (!headed) {
          headed = true;
          if (Number.isInteger(args[0])) res.statusCode = args[0];
          try {
            if (!ctx.noted) { ctx.noted = true; noteNow(); }
            // Noted as it was made, then refused or failed: the note says so, so it is listed as perhaps not saved.
            else if (ctx.w && res.statusCode >= 400) note({ of: ctx.w, st: res.statusCode, t: Date.now() });
            else if (ctx.w) markChanged('user');
          } catch (e) { console.error(e.message); }
        }
        return writeHead.apply(this, args);
      };
      // True once the note is on disk (or there was nothing to note); false when it couldn't be written.
      const noteNow = () => {
        if (!ctx.w && res.statusCode >= 400) return true;
        // Every note has its own id, which names it on the list of changes not made (never its time and address).
        ctx.w ||= newW();
        const { body, had } = stripSecrets(req.body, req.originalUrl.replace(/^\/api(?=\/)/, ''));
        const rest = body && typeof body === 'object' ? Object.keys(body).length : 0;
        const sent = body && typeof body === 'object' ? JSON.stringify(body) : '';
        // The address as it was asked for, without the "/api" in front (by now `req.path` has that back on it).
        // A purchase's category by name, as this Ledger calls it now, so the change can be told again from a Ledger
        // where that number means another category or none (figureOf).
        let cn = null;
        try { if (body && typeof body === 'object' && /^\/transactions(\/|$)/.test(req.originalUrl.replace(/^\/api(?=\/)/, '')) && body.category_id !== '' && body.category_id != null && Number.isInteger(Number(body.category_id))) cn = db.prepare('SELECT name FROM categories WHERE id = ?').get(Number(body.category_id))?.name || null; } catch { /* no name */ }
        const entry = { t: Date.now(), top, ...(cn ? { cn: String(cn).slice(0, 60) } : {}), ...(was ? { was } : {}), ...(res.locals.seen ? { seen: res.locals.seen } : {}), ...(res.locals.saved ? { saved: res.locals.saved } : {}), m: req.method, p: req.originalUrl.replace(/^\/api(?=\/)/, ''), ...(had && !rest ? { secret: true } : sent.length > BIG ? { big: true } : sent ? { b: body, ...(had ? { partly: true } : {}) } : {}), ...(res.locals.madeId != null ? { id: res.locals.madeId } : {}), ...(res.locals.replay ? { r: res.locals.replay } : {}), ...(res.locals.pos != null ? { k: res.locals.pos } : {}), ...(res.locals.look ? { look: res.locals.look } : {}), ...(ctx.w ? { w: ctx.w } : {}) };
        const kept = note(entry);
        if (!kept && res.locals.replay && res.locals.pos != null) lostNotes.set(`${res.locals.replay}:${res.locals.pos}`, entry);
        markChanged('user');
        return kept;
      };
      return writing.run(ctx, next);
    }
    next();
  });
}

// What a change to one record was about, as it was just before the change: kept with its note so that a change held
// back can still be named ("the transfer you removed", "your change to the savings goal “Trip”"). Names stay on the
// device, as the rest of the note does; amounts are not kept.
const WAS = [
  [/^\/transactions\/(\d+)(?:\/|$)/, (n) => { const r = db.prepare('SELECT merchant, pair, split_of FROM transactions WHERE id = ?').get(n); return r && { kind: r.pair ? 'transfer' : r.split_of ? 'part' : 'purchase', name: r.merchant }; }],
  [/^\/allowance\/kids\/(\d+)(?:\/|$)/, (n) => { const r = db.prepare('SELECT name FROM kids WHERE id = ?').get(n); return r && { kind: 'kid', name: r.name }; }],
  [/^\/goals\/(\d+)(?:\/|$)/, (n) => { const r = db.prepare('SELECT name FROM goals WHERE id = ?').get(n); return r && { kind: 'goal', name: r.name }; }],
  [/^\/recurrings\/(\d+)(?:\/|$)/, (n) => { const r = db.prepare('SELECT name FROM recurrings WHERE id = ?').get(n); return r && { kind: 'bill', name: r.name }; }],
];
function wasFor(p) {
  for (const [re, look] of WAS) {
    const m = re.exec(p);
    if (!m) continue;
    try { const w = look(Number(m[1])); return w ? { kind: w.kind, name: String(w.name || '').trim().slice(0, 60) } : null; } catch { return null; }
  }
  return null;
}

// A change that couldn't be made again, in words the person will recognize ("the $42.10 purchase at the grocery store you
// added at 3:12 PM"), from the note of the request it was. Empty when the note doesn't say enough.
const dayOf = (t) => { try { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); } catch { return ''; } };
const clock = (t) => { try { return new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
const AREAS = { transactions: 'a transaction', transfers: 'a transfer', recurrings: 'a bill', bills: 'a bill', categories: 'a category', 'category-groups': 'a category group',
  accounts: 'an account', goals: 'a savings goal', debts: 'a debt', zero: 'a budget amount', 'budget-plan': 'a budget amount', budgets: 'a budget amount',
  cashflow: 'the forecast', paydays: 'a payday', gig: 'your side gig', gigs: 'a side gig', allowance: 'an allowance', tax: 'the Taxes page', settings: 'a setting', changes: 'a planned change', holdings: 'a holding',
  investments: 'a holding', setup: 'your setup', mail: 'email', ai: 'the AI settings', 'card-credits': 'a card credit', alerts: 'notifications',
  receipts: 'a receipt', mileage: 'mileage', odometer: 'mileage', paystub: 'a pay stub', paychecks: 'a paycheck', statements: 'a statement' };
function describe(e, held = false) {
  const b = e.b && typeof e.b === 'object' ? e.b : {};
  const parts = e.p.split('?')[0].split('/').filter(Boolean);
  const area = parts[0] || '', sub = parts[parts.length - 1] || '';
  // The day too when it wasn't today, so changes held over several days read in order ("on Dec 13 at 9:41 AM").
  const at = clock(e.t), day = dayOf(e.t), when = at ? `${day ? ` on ${day}` : ''} at ${at}` : '';
  // A change held back is named by what it was about, never by an amount.
  const amount = !held && Number.isFinite(Number(b.amount)) && b.amount !== '' && b.amount != null ? cents(Math.abs(Number(b.amount))) : '';
  const name = String(b.merchant || b.name || (held && e.was?.name) || '').trim().slice(0, 60);
  if (e.big) return `a picture or file you added${when}`;
  const w = e.was && typeof e.was === 'object' ? e.was : null, called = w?.name ? `“${w.name}”` : '';
  const gone = e.m === 'DELETE';
  // A purchase's receipt removed: the receipt is named, never the purchase, part or transfer, which was never removed.
  if (area === 'transactions' && sub === 'receipt' && gone) return w?.name ? `the ${w.name} receipt you removed${when}` : `a receipt you removed${when}`;
  if (w?.kind === 'transfer') return gone ? `the transfer you removed${when}` : `your change to a transfer${when}`;
  if (w?.kind === 'part') return `${gone ? 'a part you removed from' : 'your change to a part of'} the split purchase${called ? ` ${called}` : ''}${when}`;
  // A removal held back names the thing, which is still there ("the savings goal “Trip” you removed … is still here").
  const kept = gone && held;
  if (w?.kind === 'kid' && called) return kept ? `the allowance for ${called} you removed${when}` : `${gone ? 'removing' : 'your change to'} the allowance for ${called}${when}`;
  if (w?.kind === 'goal' && called) return kept ? `the savings goal ${called} you removed${when}` : `${gone ? 'removing' : 'your change to'} the savings goal ${called}${when}`;
  if (w?.kind === 'bill' && called) return kept ? `the bill ${called} you removed${when}` : `${gone ? 'removing' : 'your change to'} the bill ${called}${when}`;
  if (w?.kind === 'purchase' && called && gone) return `the purchase ${called} you removed${when}`;
  if (e.secret) return `a connection you set up${when} (set it up again)`;
  if (area === 'transactions' && e.m === 'POST' && parts.length === 1 && name) return `the ${amount ? amount + ' ' : ''}${b.direction === 'in' ? 'deposit from' : 'purchase at'} ${name} you added${when}`;
  if (area === 'transfers' && e.m === 'POST') return `the ${amount ? amount + ' ' : ''}transfer you recorded${when}`;
  if (area === 'transactions' && e.m === 'PATCH' && (name || amount)) return `your edit to ${name ? `“${name}”` : 'a transaction'}${amount ? ` (${amount})` : ''}${when}`;
  if (area === 'transactions' && e.m === 'DELETE') return `a transaction you removed${when}`;
  if (area === 'transactions' && sub === 'split') return `a purchase you split${when}`;
  if (area === 'transactions' && sub === 'categorize') { const shop = String(b.applyToMerchant || '').trim().slice(0, 60); return shop ? `the category you chose for all ${shop} purchases${when}` : `a category you chose for a purchase${when}`; }
  if (area === 'recurrings' && e.m === 'POST' && name) return `the bill “${name}”${amount ? ` (${amount})` : ''} you added${when}`;
  if (area === 'recurrings' && e.m === 'PATCH' && name) return `your change to the bill “${name}”${when}`;
  if (area === 'goals' && e.m === 'POST' && name) return `the savings goal “${name}” you added${when}`;
  if (area === 'categories' && e.m === 'POST' && name) return `the category “${name}” you added${when}`;
  if (area === 'setup' && sub === 'account' && name) return `the account “${name}” you added${when}`;
  if (area === 'accounts' && e.m === 'POST' && name) return `the account “${name}” you added${when}`;
  const what = AREAS[area];
  // Never without words: every change not made is listed, even one about something with no name here.
  if (!what) return `${e.m === 'DELETE' ? 'something you removed' : 'a change you made'}${when}`;
  return `${e.m === 'DELETE' ? 'something you removed from' : 'a change you made to'} ${what}${when}`.replace('removed from a ', 'removed: a ').replace('removed from an ', 'removed: an ');
}

// One change not made, as the person reads it: what it was, when, and whether it was a removal (the thing is still here).
// The one place a note gets its name on the list, used by the replay and by notes set aside alike: its own id, or for
// a note written before notes had one, what it says (when, what, where, with what) and, for one said word for word more
// than once, which time it is. The name is the same wherever the note is met: in a replay, in the list put back after
// a stop, or set aside with a Ledger no longer here, so a row read is never listed again.
function noteKeys(list) {
  const seen = new Map();
  return list.map((e) => {
    if (typeof e?.w === 'string' && e.w) return e.w;
    const h = crypto.createHash('sha256').update(JSON.stringify([e.t, e.m, e.p, e.b ?? null, e.id ?? null])).digest('hex').slice(0, 16);
    const n = seen.get(h) || 0;
    seen.set(h, n + 1);
    return `old:${h}:${n}`;
  });
}
function heldItem(f) {
  const removed = !!(f.removal || (f.held && f.e.m === 'DELETE'));
  const text = describe(removed ? { ...f.e, m: 'DELETE' } : f.e, f.held || removed);
  if (!text) return null;
  // Noted as it was being made, then refused or failed: it may not have been saved here.
  const maybe = Number(f.e.st) >= 400;
  return { key: f.key, t: Number(f.e.t) || 0, removed, text: maybe ? `${text} (check whether it was saved before entering it again)` : text, label: rowOf(f.e, removed), ...(maybe ? { maybe: true } : {}), ...(removed ? {} : figureOf(f.e)) };
}
// A change is entered again from the list alone, so its row carries what was typed: a purchase's amount and its
// category's name when this Ledger has it (the category alone, for an edit or a choice that changed nothing else); a
// savings goal's target, what was saved so far and its date. Only what the note itself holds, so a note
// without a target shows none (the page sends the whole goal on every edit, so its notes do carry one). A row that may
// already have been saved shows no figure: whether to enter it again is the question there. Shown only inside the opened list on this device, never in the bar or a
// notification.
function figureOf(e) {
  const b = e.b && typeof e.b === 'object' ? e.b : null, parts = String(e.p || '').split('?')[0].split('/').filter(Boolean);
  if (!b) return {};
  const num = (v) => (v !== '' && v != null && Number.isFinite(Number(v)) ? Number(v) : null);
  if (parts[0] === 'goals' && ((e.m === 'POST' && parts.length === 1) || (e.m === 'PATCH' && parts.length === 2))) {
    if (b.follow === 'tax') return { follows: 'tax' };
    const target = num(b.target), saved = num(b.saved), due = typeof b.target_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.target_date) ? b.target_date : null;
    // An edit that set what was saved to 0 says so; a new goal starting at 0 needs no line.
    return { ...(target > 0 ? { target } : {}), ...(saved > 0 || (saved === 0 && e.m === 'PATCH') ? { saved } : {}), ...(due ? { due } : {}) };
  }
  if (parts[0] !== 'transactions') return {};
  const choice = e.m === 'POST' && parts.length === 2 && parts[1] === 'categorize';
  if (parts.length > 2 || (parts.length === 2 && e.m !== 'PATCH' && !choice)) return {};
  // The category's name as it was when the change was made (`cn`, written with the note). Never looked up now: the
  // Ledger here may be another one, where the same number names a different category. A note without it shows none.
  const cat = typeof e.cn === 'string' && e.cn ? e.cn : null;
  const amount = choice ? null : num(b.amount);
  return { ...(amount != null ? { amount: Math.abs(amount) } : {}), ...(cat ? { cat: String(cat).slice(0, 60) } : {}) };
}
// The same change as a short row for the list ("Removed · Corner Market", "Edited goal · Trip", "Bill · Power"): what was
// done and to what kind, then its name. A purchase's kind goes unsaid. Never an amount (that is the row's own field).
const KIND_OF = { purchase: '', transfer: 'transfer', part: 'split part', goal: 'goal', bill: 'bill', kid: 'allowance' };
const KIND_AT = { transactions: '', transfers: 'transfer', recurrings: 'bill', bills: 'bill', goals: 'goal', categories: 'category', allowance: 'allowance', accounts: 'account', setup: 'account', 'card-credits': 'card credit', holdings: 'holding', investments: 'holding' };
function rowOf(e, removed) {
  const b = e.b && typeof e.b === 'object' ? e.b : {}, w = e.was && typeof e.was === 'object' ? e.was : null;
  const parts = e.p.split('?')[0].split('/').filter(Boolean), area = parts[0] || '';
  const name = String(w?.name || b.merchant || b.name || '').trim().slice(0, 60);
  const kind = w?.kind && Object.hasOwn(KIND_OF, w.kind) ? KIND_OF[w.kind] : Object.hasOwn(KIND_AT, area) ? KIND_AT[area] : null;
  // A category set for purchases: by the shop when it was for every purchase there, else by the purchase's name.
  if (area === 'transactions' && parts[1] === 'categorize') {
    const shop = String(b.applyToMerchant || '').trim().slice(0, 60);
    return shop ? `Category changed · all ${shop} purchases` : name ? `Category changed · one ${name} purchase` : 'Category changed';
  }
  if (area === 'transactions' && parts[2] === 'receipt' && removed) return name ? `Receipt removed · ${name}` : 'Receipt removed';
  const made = e.m === 'POST' && parts.length === 1;
  // One pattern, what happened then to what: "Purchase added · Corner Market", "Goal changed · Trip", "Bill removed · Power".
  const verb = removed ? 'removed' : made ? 'added' : 'changed';
  const noun = kind === '' ? 'purchase' : kind;
  const head = noun ? `${noun[0].toUpperCase()}${noun.slice(1)} ${verb}` : null;
  if (head && name) return `${head} · ${name}`;
  // No name to show: what happened to what kind ("Goal removed"), else what it was about, in words.
  if (head) return head;
  const what = AREAS[area];
  const plain = removed ? `Removed: ${what || 'something'}` : what ? `A change to ${what}` : 'A change';
  return plain;
}

/** After the JSON parser. The app's own two calls: these changes reached iCloud; make these changes again. */
/** Set by the App Store app while its free trial hasn't been started or has ended (`POST /api/local/hold`):
 *  the Ledger inside it stops updating from the bank by itself until it is unlocked. Kept in memory only,
 *  so a fresh start is never held until the app says so again, which it does on every page load. */
let held = false;
export const bankHeld = () => on && held;

export function installLocalReplay(app, port) {
  routesApp = app;
  // Before the change runs, with what was sent read: how each record it names looks now, kept with its note, so the
  // replay makes it again only on records still as the person saw them.
  app.use('/api', (req, res, next) => {
    if (on && req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS' && !QUIET.test(req.path)) {
      try { res.locals.seen = seenFor(req.method, req.originalUrl.replace(/^\/api(?=\/)/, ''), req.body); } catch { /* none: held by its kind alone */ }
    }
    next();
  });
  if (!on) return;
  // The changes a replay didn't make, for the page to list; marked read by their keys once the person has seen them.
  // A list that can't be read is answered as such, never thrown: the error handler would write to the Ledger.
  app.get('/api/replay/held', (_req, res) => { try { res.json({ items: readHeld() }); } catch { res.status(503).json({ error: 'Ledger could not read the list of changes. It will try again.' }); } });
  app.post('/api/replay/held/read', (req, res) => {
    const keys = Array.isArray(req.body?.keys) ? req.body.keys.filter((k) => typeof k === 'string').slice(0, HELD_MOST) : [];
    try { dropHeld(keys); } catch {
      // Its last write can be in place though its read-back failed: look again before saying it wasn't done.
      let took;
      // Taken effect only if none of them is still on the list the person sees (a read mark alone doesn't take it off).
      try { const listed = new Set(readHeldFile().map((x) => x.key)); took = keys.every((k) => !listed.has(k)); }
      catch { return res.status(503).json({ error: 'Ledger could not read the list of changes. It will try again.' }); }
      if (!took) return res.status(503).json({ error: 'Ledger could not mark these as read. Try again.' });
    }
    // Rows set aside from a Ledger no longer here, waiting for room: as many as now fit.
    takeLeftovers();
    try { res.json({ items: readHeld() }); } catch { res.status(503).json({ error: 'Ledger could not read the list of changes. It will try again.' }); }
  });
  app.post('/api/local/hold', (req, res) => { held = req.body?.on === true; res.json({ held }); });
  // Everything up to this moment is in iCloud: forget the notes. Never while a replay runs (the app can say this from
  // another of its looks meanwhile): refused, and the app says it again on a later look, so a fresh note that proves a
  // change was made is never taken from under a replay that may yet be ended part-way.
  app.post('/api/local/sent', async (req, res) => {
    // Never forget a list whose Ledger isn't known yet (see setAsideOwed).
    if (setAsideOwed()) return res.status(503).json({ error: OWED });
    if (replaying) return res.status(409).json({ error: 'Your changes are being made again. Try again in a moment.' });
    // Nor while a replay left part-way waits on disk to be finished: its fresh notes are what tell it which changes
    // were already made.
    let waiting = null;
    try { waiting = readBatch(); } catch { waiting = { done: false }; }
    if (waiting && !waiting.done) return res.status(409).json({ error: 'Your changes are still being made again. Try again in a moment.' });
    const upto = Number(req.body?.upto) || 0;
    try {
      const left = readBatch();
      const notes = readNotes().filter((e) => e.t > upto);
      writeNotes(notes);
      // A finished replay's answer and its mark in the Ledger go only once every change it made is in iCloud: an
      // earlier upload's word leaves them, so the same replay asked for again is still answered, not made twice.
      if (left?.done && !notes.some((n) => n.r === left.batch)) { dropBatch(); if (getSetting('replay_batch') === left.batch) forgetBatchMark(); }
      res.json({ ok: true });
    } catch (e) {
      console.error('The list of changes not yet in iCloud could not be updated:', e.message);
      res.status(503).json({ error: 'Ledger could not update its list of changes. It will try again.' });
    }
  });
  // The newer Ledger from another device is in place: make this device's unsent changes again, in order.
  // Something this device made (a purchase, say) gets a new number in the newer Ledger, so later changes to
  // that same thing are pointed at the new number.
  // One replay at a time: the app asks again on its next look until it is answered, and a second run alongside the
  // first would make the changes the first had already made again. The app takes the 409 as "later". A replay left
  // part-way by an app that was ended is finished under the same rule (`resume`), so the two can never both run.
  const once = async (work) => {
    if (replaying) return null;
    replaying = true;
    try { return await work(); } finally { replaying = false; }
  };
  app.post('/api/local/replay', async (req, res) => {
    let out;
    try { out = await once(async () => replay(req, res)); } catch (e) {
      if (res.headersSent) return;
      if (e instanceof LedgerReplaced) return res.status(409).json({ error: 'Your Ledger was replaced while this was running. Try again.' });
      // Storage failed somewhere: whatever was in place stays in place, and the app asks again on its next look.
      console.error('Making changes again stopped:', e.message);
      if (e instanceof HeldFull) return res.status(503).json({ error: e.message, full: true });
      return res.status(503).json({ error: 'Ledger could not keep its list of changes. It will try again.' });
    }
    if (out === null && !res.headersSent) res.status(409).json({ error: 'Your changes are already being made again. Try again in a moment.' });
  });
  resume = () => once(async () => {
    try {
      const left = readBatch();
      if (left && !left.done) await finish(left);
      // A mark with no batch at all (the app ended between the two, or the batch couldn't be written): nothing was sent,
      // the list is as it was, and the mark names nothing.
      else if (!left && batchGone() && getSetting('replay_batch')) forgetBatchMark();
    } catch (e) { console.error('A replay left part-way waits for the next try:', e.message); }
  });

  async function replay(req, res) {
    if (!takeLeftovers()) return res.status(503).json({ error: OWED });
    const left = readBatch();
    if (left?.done) {
      // The same replay asked for again (its answer never reached the app): the same answer, nothing made twice.
      if (getSetting('replay_batch') === left.batch) return res.json(left.result);
      dropBatch();
    } else if (left) {
      const result = await finish(left);
      if (result) return res.json(result);
    }
    const since = Number(req.body?.since) || 0;
    const all = readNotes();
    const mine = all.filter((e) => e.t > since);
    const batch = { batch: crypto.randomBytes(6).toString('hex'), since, all, mine, top: mine[0]?.top || null, done: false };
    // In this order, so an app ended at any step leaves something `finish` reads rightly: the batch's id in the Ledger
    // it is made into, then the batch itself, then the list emptied (the changes made again are noted afresh).
    setSetting('replay_batch', batch.batch);
    try { writeWhole(batchFile(), JSON.stringify(batch)); } catch (e) { try { forgetBatchMark(); } catch { /* the next start clears it */ } throw e; }
    writeNotes([]);
    res.json(await run(batch, new Set(), new Map()));
  }

  // A replay an ended app left part-way. Into another Ledger by now: the batch goes back as it was read, with the
  // person's own changes since, and nothing of it counts as made. Into the same one (its id is still in it): the
  // positions already noted afresh are done, their new numbers are taken up again, and only the rest is sent.
  async function finish(left) {
    const notes = readNotes();
    if (getSetting('replay_batch') !== left.batch) { putBackBatch(left, notes); return null; }
    writeNotes(minus(notes, left.all));
    const done = new Set(), madeIds = new Map(), looksAt = new Map();
    // Places recorded as made though their fresh note was lost: done, and their note written now if it can be.
    const made = { ...(left.made || {}), ...Object.fromEntries([...madeHere].filter(([key]) => key.startsWith(`${left.batch}:`)).map(([key, id]) => [key.split(':')[1], id])) };
    for (const [k, v] of Object.entries(made)) {
      const was = left.mine[Number(k)];
      if (!was) continue;
      // What was recorded: the new number, and (since it was kept) the address and body the change was sent with.
      const id = v && typeof v === 'object' ? v.id : v;
      const sent = v && typeof v === 'object' && typeof v.p === 'string' ? { p: v.p, ...(v.b === undefined ? {} : { b: v.b }), ...(v.look ? { look: v.look } : {}) } : null;
      if (!notes.some((n) => n.r === left.batch && n.k === Number(k))) {
        const { t, top, was: what, ...rest } = was;
        // Written as it was sent: the address it had on the other device may now name another record here.
        if (note({ ...rest, ...(sent || {}), t: Date.now(), ...(Number.isInteger(id) ? { id } : {}), r: left.batch, k: Number(k) })) notes.push({ r: left.batch, k: Number(k), id });
      }
      notes.push({ r: left.batch, k: Number(k), ...(Number.isInteger(id) ? { id } : {}), ...(sent?.look ? { look: sent.look } : {}) });
    }
    for (const n of notes) {
      if (n.r !== left.batch || !Number.isInteger(n.k) || !left.mine[n.k]) continue;
      done.add(n.k);
      if (Number.isInteger(n.id)) madeIds.set(n.k, n.id);
      if (n.look && typeof n.look === 'object') looksAt.set(n.k, n.look);
    }
    return run(left, done, madeIds, looksAt);
  }

  async function run(batch, already, madeIds = new Map(), looksAt = new Map()) {
    const { mine } = batch;
    let done = already.size; const failed = [];
    for (const k of already) if (mine[k].partly) failed.push({ k, e: { ...mine[k], secret: true } });
    // Made again only into the Ledger that was in place when this began (server/db.js, ledgerMark). If yet another
    // arrives part-way, what was made again went with the one it replaced: the list goes back to what it was before
    // this began, followed by anything the person changed meanwhile, for the replay that follows that Ledger. Each
    // change sent names that Ledger, its batch and its place in it, so one under way at the moment it is replaced is
    // refused, and an ended app's replay can tell which were made.
    const same = ledgerMark();
    // The numbers this batch's own creates had on this device: never anyone else's record, whatever the mark says.
    const safe = batch.top ? null : untouched(mine);
    // Built in the batch's own order, so each change meets the numbers as they stood when it was made, after a restart
    // too: a number counts as this batch's own only from the create that made it, and each create starts its number
    // afresh. A number reused after a delete is a new record: a second create held or failed must never inherit the
    // first one's new number (it would point a later delete at someone else's record), and a change made before the
    // reuse names the record that was there before the batch.
    const renumber = new Map(), claimed = new Set();
    // How each record this batch made or changed looked just after, as this replay left it. A new number is where the
    // record is thought to have gone, never proof by itself: a later change to it goes through only while it still
    // looks as the replay left it (resolve), so nothing else's record is changed or removed under that number.
    // Kept in the replay's file as it goes, so a restart compares with how this replay left each record, not with
    // whatever is there by then (another record may have taken its place meanwhile).
    const left = new Map(Object.entries(batch.left && typeof batch.left === 'object' ? batch.left : {}));
    const keepLeft = () => { batch.left = Object.fromEntries(left); try { writeWhole(batchFile(), JSON.stringify(batch)); } catch { /* the look is still held here; a restart without it holds instead */ } };
    const leave = (key, to) => { const [table] = key.split('/'); const l = madeLook(table, to); if (l === 'gone') left.delete(key); else left.set(key, l); keepLeft(); };
    const putBack = () => { putBackBatch(batch, readNotes()); throw new LedgerReplaced(); };
    for (let k = 0; k < mine.length; k++) {
      const e = mine[k];
      const born = createdBy(e) && e.id != null ? `${createdBy(e)}/${e.id}` : null;
      if (born) { renumber.delete(born); claimed.add(born); }
      // Done before a restart: its new number again, and the look kept when it was made (never taken afresh).
      if (already.has(k)) {
        if (born && Number.isInteger(madeIds.get(k))) renumber.set(born, madeIds.get(k));
        // The look its note kept as it was answered, for the record this batch made that it names.
        const lk = looksAt.get(k);
        if (lk) {
          const key = born || (() => { const r = findRoute(e.m, e.p); const x = r && numbersIn(r, e.p, e.b).places[0]; return x ? `${x.table}/${x.n}` : null; })();
          if (key && renumber.get(key) === lk.n) { left.set(key, lk.l); keepLeft(); }
        }
        continue;
      }
      if (born) left.delete(born);
      if (!same()) putBack();
      if (e.big || e.secret) { failed.push({ k, e }); continue; }
      // Noted as it was being made, then answered with a refusal or a failure: perhaps not saved here, so never made
      // again; listed, with that said.
      if (Number(e.st) >= 400) { failed.push({ k, e, held: true }); continue; }
      // A removal is never made again on another copy: what it would take away may have changed there, or have more
      // belonging to it, than this device saw. It stays, and the person is told it is still there to remove again.
      const how = findRoute(e.m, e.p);
      if (how && !how.decl.hold && removesBy(how.decl, e.b)) { failed.push({ k, e, held: true, removal: true }); continue; }
      // Only what is listed as made again by itself (replayroutes.js, REPLAY) is sent; the rest is held and listed.
      if (!replayable(how, e.b)) { failed.push({ k, e, held: true }); continue; }
      // Made again only with the mark of every record it names as the person saw them (its category and account by
      // name and kind included): a note without one, from an older Ledger, is held.
      if (!e.seen || typeof e.seen !== 'object') { failed.push({ k, e, held: true }); continue; }
      // Every record this change names, in its address and in what was sent, looked up once by the number it had when
      // it was noted (a purchase made again as 101 must not then be taken for the next purchase that had 101). One that
      // can't be known for certain holds the change back, and it is shown as not kept: never sent to the old number.
      const sendAs = resolve(e, batch.top, renumber, claimed, safe, left);
      if (!sendAs) { failed.push({ k, e, held: true }); continue; }
      if (replayList()[how.key].purchase && purchaseBusy(purchaseIn(how.key, sendAs))) { failed.push({ k, e, held: true }); continue; }
      if (replayList()[how.key].added && (addBusy(sendAs.b) || typeof e.saved !== 'string')) { failed.push({ k, e, held: true }); continue; }
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api${sendAs.p}`, {
          method: e.m, headers: { 'content-type': 'application/json', 'x-ledger-local': process.env.LEDGER_LOCAL_SECRET, 'x-ledger-replay': `${batch.batch}:${ledgerNow()}:${k}`, ...(replayList()[how.key].added ? { 'x-ledger-expect': e.saved } : {}) },
          body: sendAs.b === undefined ? undefined : JSON.stringify(sendAs.b),
        });
        if (!same()) putBack();
        if (r.status === 422) { failed.push({ k, e, held: true }); continue; }   // this copy would have saved it differently: nothing made
        if (!r.ok) { if (r.status !== 404) failed.push({ k, e, status: r.status }); continue; }   // 404: the other device already removed it
        done++;
        // Made again without the key or password that was taken out of its note: the rest is in place, and the
        // household is told to enter that part again, as for a change that was only a key.
        if (e.partly) failed.push({ k, e: { ...e, secret: true } });
        const table = createdBy(e);
        let madeId = null;
        if (table && e.id != null) {
          // Unread or unnumbered, later changes to what it made are held, not pointed at the old number.
          const made = await r.json().catch(() => null);
          if (!same()) putBack();
          if (made && Number.isInteger(made.id)) { renumber.set(`${table}/${e.id}`, made.id); leave(`${table}/${e.id}`, made.id); madeId = made.id; }
        } else await r.arrayBuffer().catch(() => null);
        for (const [key, to] of sendAs.mapped) leave(key, to);
        await new Promise((go) => setImmediate(go));
        const key = `${batch.batch}:${k}`, lost = lostNotes.get(key);
        if (lost) {
          lostNotes.delete(key);
          if (!note(lost)) {
            // Made, but nothing on disk says so: recorded as made before anything else happens, and the replay stops
            // with a failure the app asks again after. Never sent again.
            const record = { id: madeId ?? lost.id ?? null, p: sendAs.p, ...(sendAs.b === undefined ? {} : { b: sendAs.b }), ...(lost.look ? { look: lost.look } : {}) };
            madeHere.set(key, record);
            const stop = new Error('A change was made but could not be noted.');
            try { writeWhole(batchFile(), JSON.stringify({ ...batch, made: { ...(batch.made || {}), [k]: record } })); } catch (x) { stop.message += ` ${x.message}`; }
            stop.stop = true;
            throw stop;
          }
        }
      } catch (err) { if (err instanceof LedgerReplaced || err?.stop) throw err; if (!same()) putBack(); failed.push({ k, e }); }
    }
    if (!same()) putBack();
    // What couldn't be kept, in words, for the page to show (six at most; nothing here leaves the device).
    // A removal held back left the thing where it is: named apart (`still`), since "enter it again" is untrue for it.
    const stillHere = (f) => f.removal || (f.held && f.e.m === 'DELETE');
    const what = [...new Set(failed.filter((f) => !stillHere(f)).map((f) => describe(f.e, f.held)).filter(Boolean))].slice(0, 6);
    // Named as removals whatever the address's method (an emptied link is the link taken away).
    // Oldest first, as the person made them, whatever order the replay met them in.
    const stillAll = [...new Set(failed.filter(stillHere).sort((x, y) => (Number(x.e.t) || 0) - (Number(y.e.t) || 0)).map((f) => describe({ ...f.e, m: 'DELETE' }, true)).filter(Boolean))];
    // Every one, so the person can find each to remove again (the page names six and shows the rest on asking).
    const still = stillAll.slice(0, 200);
    const result = { done, failed: failed.length, of: mine.length, what, ...(still.length ? { still } : {}) };
    // Every change not made, for the person to read, before the batch is marked done: a stop in between makes the
    // replay run again, and each is kept once by its key.
    // Each one listed is recorded in the batch, so a batch longer than the list goes on in parts as the person reads
    // it, and nothing is listed twice: a change already listed and read isn't listed again when the batch goes on.
    const named = noteKeys(mine);
    const items = failed.map((f) => heldItem({ ...f, key: named[f.k] })).filter(Boolean).sort((x, y) => x.t - y.t);
    const onDisk = readBatch() || batch;
    const listedBefore = new Set(Array.isArray(onDisk.listed) ? onDisk.listed : []);
    const recordListed = (keys) => { if (keys.length) writeWhole(batchFile(), JSON.stringify({ ...onDisk, listed: [...listedBefore, ...keys] })); };
    try { recordListed(addHeld(items, listedBefore)); } catch (e) { if (e instanceof HeldFull) recordListed(e.listed || []); throw e; }
    // Kept, marked done, until the app says these reached iCloud: an answer lost on the way is given again, not redone.
    writeWhole(batchFile(), JSON.stringify({ ...batch, done: true, result }));
    return result;
  }
}

// ---- A replay kept on disk while it runs --------------------------------------------------------------------------
const batchFile = () => path.join(path.dirname(dbPath), 'unsent.replaying.json');
// None when there is no batch file; a file that is there but can't be read or isn't whole throws, and is kept: it may be
// the only copy of the changes it lists.
function readBatch(from = batchFile()) {
  let text;
  try { text = fs.readFileSync(from, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  let b = null;
  try { b = JSON.parse(text); } catch { /* damaged */ }
  if (b && Array.isArray(b.mine) && Array.isArray(b.all)) return b;
  throw new Error('The replay in progress could not be read; it is kept as it is.');
}
const batchGone = () => !there(batchFile());
// Gone, or already gone (ENOENT). A batch that can't be removed throws: the caller keeps its mark and answers 503.
function dropBatch() { try { fs.unlinkSync(batchFile()); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
// ---- Which record each number names ------------------------------------------------------------------------------
// Where the numbers are in each change, and what it makes, is declared per route (server/replayroutes.js).
const KINDS = [...new Set(Object.values(ROUTES).flatMap((d) => [...Object.values({ ...d.path, ...(typeof d.body === 'function' ? { id: 'pay_schedules' } : d.body), ...d.query }).map((s) => s.split(' ')[0].replace(/!$/, '')), ...(d.makes || []), ...(d.id ? [d.id] : [])]))];
const tops = () => {
  const out = {};
  for (const t of KINDS) { try { out[t] = db.prepare(`SELECT COALESCE(MAX(id), 0) n FROM ${t}`).get().n; } catch { out[t] = 0; } }
  return out;
};
const createdBy = (e) => (e.m === 'POST' && findRoute(e.m, e.p)?.decl.id) || null;
// What a change may make, for a list written before changes carried `top`; a route not declared could make anything.
function kindsMade(e) {
  const route = findRoute(e.m, e.p);
  if (!route) return ['*'];
  return [...new Set([...(route.decl.makes || []), ...(route.decl.id ? [route.decl.id] : [])])];
}
// For such a list: the kinds of record nothing in it could have made. A number of one of these kinds names a record that
// was already there before the list began; a number of any other kind can't be told apart, and its change is held.
function untouched(mine) {
  const made = new Set(mine.flatMap(kindsMade));
  return made.has('*') ? new Set() : new Set(KINDS.filter((t) => !made.has(t)));
}
// How a record looks, short: the fields SEEN names for it (all but its number for a kind not named), or "gone".
const columnsOf = new Map();
function looks(table, n, about) {
  let cols = SEEN[table]?.[about ? 'whole' : 'ident'];
  if (!cols) {
    if (!columnsOf.has(table)) columnsOf.set(table, db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name).filter((c) => c !== 'id'));
    cols = columnsOf.get(table);
  }
  const digest = about ? SEEN[table]?.digest || [] : [];
  const row = db.prepare(`SELECT ${[...cols, ...digest].map((c) => `"${c}"`).join(', ')} FROM ${table} WHERE id = ?`).get(n);
  if (!row) return 'gone';
  return crypto.createHash('sha256').update(JSON.stringify([...cols.map((c) => row[c]), ...digest.map((c) => bytesOf(row[c]))])).digest('hex').slice(0, 16);
}
// A file kept in a record, by its bytes.
const bytesOf = (v) => (v == null ? null : crypto.createHash('sha256').update(Buffer.from(v)).digest('hex'));
// The record a change names (what it made, else the first record in its address) and how it looks now.
function lookAfter(method, p, body, madeId) {
  const route = findRoute(method, p);
  if (!route) return null;
  const table = method === 'POST' && route.decl.id && Number.isInteger(madeId) ? route.decl.id : null;
  const at = table ? { table, n: madeId } : numbersIn(route, p, body).places[0];
  return at ? { n: at.n, l: madeLook(at.table, at.n) } : null;
}
// How a record a replay made looks: its fields, what belongs to it, and every figure a route writes over on it.
function madeLook(table, n) {
  const whole = looks(table, n, true);
  if (whole === 'gone') return 'gone';
  const kids = Object.entries(CHILDREN).filter(([, c]) => c.parent === table).map(([child]) => childLooks(child, n));
  const cols = FIGURES[table] || [];
  const figs = cols.length ? db.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(', ')} FROM ${table} WHERE id = ?`).get(n) : null;
  return crypto.createHash('sha256').update(JSON.stringify([whole, kids, figs ? cols.map((c) => figs[c]) : null])).digest('hex').slice(0, 16);
}
// What belongs to record `n` in a child table (CHILDREN): every row, its files by their bytes; "none" when there are none.
function childLooks(child, n) {
  const c = CHILDREN[child];
  let rows;
  if (c.of) n = db.prepare(c.of).get(n)?.n ?? n;
  try { rows = db.prepare(`SELECT ${[...c.cols, ...(c.digest || [])].map((x) => `"${x}"`).join(', ')} FROM ${child} WHERE ${c.by} = ? ORDER BY rowid`).all(n); } catch { return 'none'; }
  if (!rows.length) return 'none';
  return crypto.createHash('sha256').update(JSON.stringify(rows.map((r) => [...c.cols.map((x) => r[x]), ...(c.digest || []).map((x) => bytesOf(r[x]))]))).digest('hex').slice(0, 16);
}
// The figures a change writes over, as they stand (`figures` in server/replayroutes.js), or null when it writes none.
function figuresOf(route, places, body) {
  const f = route.decl.figures;
  const at = places[0];
  if (!f || !at || !body || typeof body !== 'object') return null;
  const cols = [...new Set(Object.entries(f).filter(([field]) => field === '*' || Object.hasOwn(body, field)).flatMap(([, c]) => c))];
  if (!cols.length) return null;
  const row = db.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(', ')} FROM ${at.table} WHERE id = ?`).get(at.n);
  return { key: `=${at.table}/${at.n}`, was: row ? crypto.createHash('sha256').update(JSON.stringify(cols.map((c) => row[c]))).digest('hex').slice(0, 16) : 'gone' };
}
function seenFor(method, p, body) {
  const route = findRoute(method, p);
  if (!route) return null;
  const seen = {};
  const figs = figuresOf(route, numbersIn(route, p, body).places, body);
  if (figs) seen[figs.key] = figs.was;
  for (const x of numbersIn(route, p, body).places) {
    const key = `${x.table}/${x.n}`;
    // A delete is held unless the record is exactly as seen, on every field compared.
    const whole = x.about || method === 'DELETE';
    if (whole || !seen[key]) seen[key] = `${whole ? 'w' : 'i'}:${looks(x.table, x.n, whole)}`;
    for (const child of x.children || []) seen[`${child}<${key}`] = `w:${childLooks(child, x.n)}`;
  }
  return Object.keys(seen).length ? seen : null;
}

// The change with every number pointed at the right record, or null when any can't be known: a route not declared, a
// number where none is declared, a record made in this batch whose new number wasn't given, one that isn't as the person
// saw it (changed or removed on the other device, or its number now another record's), or (for a list from before
// `top`) a record of a kind something in the list could have made.
function resolve(e, top, renumber, claimed, safe, left = new Map()) {
  const route = findRoute(e.m, e.p);
  if (!route || route.decl.hold) return null;
  if (e.b !== undefined && strayNumbers(route, e.b).length) return null;
  const { places, build, odd } = numbersIn(route, e.p, e.b);
  if (odd) return null;
  // Figures written over: as the person's device had them, or held. (A record this batch made has no earlier figure.)
  const figs = renumber.has(`${places[0]?.table}/${places[0]?.n}`) ? null : figuresOf(route, places, e.b);
  if (figs && e.seen?.[figs.key] !== figs.was) return null;
  const mapped = new Map();
  for (const x of places) {
    const key = `${x.table}/${x.n}`;
    const to = renumber.get(key);
    if (to != null) {
      if (left.get(key) !== madeLook(x.table, to)) return null;
      x.set(to); mapped.set(key, to); continue;
    }
    if (claimed.has(key)) return null;
    if (!(top ? x.n <= (top[x.table] || 0) : safe?.has(x.table))) return null;
    // Still the record the person saw: a change from before this was kept goes by the rule above alone, except a
    // delete, the one change here that loses something, which goes only with a mark of what was seen to compare.
    const was = e.seen?.[key];
    if (e.seen && !was) return null;
    if (!was && e.m === 'DELETE') return null;
    if (was && was !== `${was[0]}:${looks(x.table, x.n, was[0] === 'w')}`) return null;
    // And what goes with it, compared itself.
    for (const child of x.children || []) {
      const had = e.seen?.[`${child}<${key}`];
      if (!had) { if (e.m === 'DELETE') return null; continue; }
      if (had !== `w:${childLooks(child, x.n)}`) return null;
    }
  }
  return { ...build(), mapped };
}
// `list` without one of each of `gone`, matched as written.
function minus(list, gone) {
  const left = new Map();
  for (const g of gone) { const s = JSON.stringify(g); left.set(s, (left.get(s) || 0) + 1); }
  return list.filter((n) => { const s = JSON.stringify(n); const c = left.get(s); if (!c) return true; left.set(s, c - 1); return false; });
}
// The batch back as it was read, then the person's own changes since (none of the batch's fresh notes); written
// before the batch file goes, so an app ended in between finds the batch again and puts it back the same way.
function putBackBatch(batch, notes) {
  writeNotes([...batch.all, ...minus(notes.filter((n) => n.r !== batch.batch), batch.all)]);
  // A batch that can't be removed here is left as an app ended in between would leave it: the next start finds it and
  // puts it back the same way (the batch's own notes are taken out first), so nothing is made or listed twice.
  try { dropBatch(); } catch (e) { console.error('A replay put back waits to be removed:', e.message); }
}
let replaying = false;
let resume = async () => {};
/** At start, once the server is listening: a replay an ended app left part-way is finished, or put back. */
// A replay is never finished or started while notes from the Ledger that was here are still in the way: they would be
// taken for this Ledger's (a batch of theirs finished against this one, their journal sent as its own).
export const resumeReplay = () => { checkRoutes(); return takeLeftovers() ? resume() : Promise.resolve(); };

// ---- Notes left by a Ledger that is no longer here -----------------------------------------------------------------
// When the app puts another Ledger in place (a restore, or one brought in from the first screen; never a newer copy of
// the same Ledger from another device, whose notes are made again on it), it leaves `unsent.elsewhere` beside the data.
// The notes and any replay on disk then belong to the Ledger that was here: they are set aside before anything reads
// them, and become rows on the list of changes not made. Nothing of them is made, none counts as the new Ledger's own
// change, and nothing marks it changed. A row that doesn't fit yet waits in its file for the next start or replay.
const elsewhere = () => path.join(path.dirname(dbPath), 'unsent.elsewhere');
const stampFile = () => path.join(path.dirname(dbPath), 'unsent.elsewhere.stamp');
export const OWED = "This wasn't saved: Ledger couldn't update its list of changes. Try again in a moment.";
/** Whether a set-aside is still owed after one more try: the marker is there, so the list of changes may still be the
 *  other Ledger's. The marker goes only once both files have moved, so this holds however the last try ended. */
function setAsideOwed() {
  if (!on) return false;
  try { if (!there(elsewhere())) return false; } catch { return true; }
  if (!takeLeftovers()) return true;
  try { return there(elsewhere()); } catch { return true; }
}
/** Whether a file of the set-aside is there. Only "not there" (ENOENT) is an answer of no; anything else can't tell, and
 *  throws marked `unsure`, so the caller waits and refuses rather than acting as if the file were absent. */
function there(p) {
  try { fs.statSync(p); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw Object.assign(e, { unsure: true }); }
}
// The rule for this whole path: only a file known not to be there (ENOENT) counts as not there. A file, a folder or a
// stamp that can't be looked at or read is unknown, and an unknown never picks a new stamp, moves, converts or lists:
// it waits for the next try, and the answer is false (changes, a replay and forgetting the list are refused while the
// marker is there; a replay is refused while a conversion can't tell).
function takeLeftovers() {
  if (!on) return true;
  const dir = path.dirname(dbPath);
  let unsure = false;
  try {
    if (there(elsewhere())) {
      // One stamp for the journal and the batch, written down before either moves: an app ended between the two moves,
      // or a move that fails, takes up the same stamp at the next try, so the journal always finds its batch. A file of
      // that stamp already set aside is never written over (the set-aside waits, logged, with the gate shut).
      let stamp = null;
      // Only a stamp that is not there at all lets a new one be chosen. One that can't be read, or reads wrong, may be the
      // one the journal already moved under: the set-aside waits (changes refused) until it reads.
      let text = null;
      try { text = fs.readFileSync(stampFile(), 'utf8').trim(); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      if (text !== null) { if (!/^\d+$/.test(text)) throw new Error('the set-aside stamp reads wrong'); stamp = text; }
      else { stamp = String(Date.now()); writeWhole(stampFile(), stamp); }
      for (const [from, to] of [[logFile(), `unsent.leftover-${stamp}.jsonl`], [batchFile(), `unsent.leftover-${stamp}.replaying.json`]]) {
        if (!there(from)) continue;
        if (there(path.join(dir, to))) throw new Error(`${to} is set aside already`);
        fs.renameSync(from, path.join(dir, to));
      }
      // The stamp goes first: an app ended between the two leaves the marker alone, and the next try finds nothing to move.
      fs.unlinkSync(stampFile());
      fs.unlinkSync(elsewhere());
    }
  } catch (e) { console.error('Notes from the Ledger that was here could not be set aside:', e.message); return false; }
  const names = () => { try { return fs.readdirSync(dir).filter((n) => LEFT.test(n)).sort(); } catch (e) { throw Object.assign(e, { unsure: true }); } };
  // Each set-aside file is turned once into the rows it lists, each named as its own replay named it, and kept as rows.
  let first;
  try { first = names(); } catch (e) { console.error('Notes from the Ledger that was here wait for the next try:', e.message); return false; }
  for (const name of first) {
    const [, stamp, kind] = LEFT.exec(name), file = path.join(dir, name);
    if (!kind) continue;
    // A batch waits while the journal set aside with it is still here, however the journal's turn went (it failed,
    // or the app ended part-way): the journal is cut off by the batch, so it must always find it.
    try { if (kind !== 'jsonl' && there(path.join(dir, `unsent.leftover-${stamp}.jsonl`))) continue; } catch (e) { unsure = true; console.error('Notes from the Ledger that was here wait for the next try:', e.message); continue; }
    try {
      let items, cut = [];
      if (kind === 'jsonl') {
        // When its batch was set aside too, the batch lists its own changes (and those it made again are its own
        // notes): only changes noted after the batch was taken are this file's. A replay stopped after taking its
        // batch but before emptying the list leaves every note the batch holds here too, those from before its start
        // included, which the batch's rows already leave out or list.
        // A batch whose content is damaged is kept and listed as damage (readAside); then nothing is taken by it, and
        // every note here is listed: a change listed twice is better than one lost. If the damaged batch can't be
        // removed, this journal waits behind it for the next try (unsure), its notes kept.
        let batchToo = there(path.join(dir, `unsent.leftover-${stamp}.replaying.json`));
        const taken = new Set();
        if (batchToo) {
          const b = readAside(path.join(dir, `unsent.leftover-${stamp}.replaying.json`), batchOk, batchGood);
          if (b === GONE_DAMAGED || b === null) batchToo = false;
          else for (const e of b.all) taken.add(e?.w || JSON.stringify(e));
        }
        const read = readNotes(file, { aside: true });
        const notes = read.notes.filter((e) => !(batchToo && e.r) && !taken.has(e.w || JSON.stringify(e))), named = noteKeys(notes);
        cut = read.damaged;
        items = [...notes.map((e, k) => heldItem({ k, e, key: named[k], held: true })), ...cut.map(damagedRow)];
      } else {
        // Named and cut off as its own replay did: only the changes after its starting point (`mine`, by `since`),
        // named among those, and none it had already listed (read since, or still on the list).
        const b = readAside(file, batchOk, batchGood);
        if (b === GONE_DAMAGED || b === null) continue;
        const mine = Array.isArray(b.mine) ? b.mine : (Array.isArray(b.all) ? b.all : []).filter((e) => e.t > (Number(b.since) || 0));
        const named = noteKeys(mine), listed = new Set(Array.isArray(b.listed) ? b.listed : []);
        items = mine.map((e, k) => heldItem({ k, e, key: named[k], held: true })).filter((x) => x && !listed.has(x.key));
      }
      writeWhole(path.join(dir, `unsent.leftover-${stamp}-${kind === 'jsonl' ? 'n' : 'b'}.rows.json`), JSON.stringify(items.filter(Boolean).sort((x, y) => x.t - y.t)));
      // The damaged lines themselves are kept beside the Ledger, as for the list in use (erase removes them). If the file
      // can't be removed below, the next start converts it again: its rows (a damaged one has no read mark) are listed
      // twice and its lines kept twice here, never lost.
      if (cut.length) fs.appendFileSync(path.join(dir, 'unsent.damaged.txt'), cut.join('\n') + '\n', { mode: 0o600 });
      fs.unlinkSync(file);
    } catch (e) { if (!(e instanceof HeldFull) && e.code !== 'ENOENT') unsure = true; console.error('Notes from the Ledger that was here wait for the next try:', e.message); }
  }
  // The rows go on the list as they fit. What is on the list or read leaves the file, so it only ever shrinks and is
  // gone once all of it has been listed.
  let rowFiles;
  try { rowFiles = names().filter((n) => n.endsWith('.rows.json')); } catch (e) { console.error('Rows set aside wait for the next try:', e.message); return false; }
  for (const name of rowFiles) {
    const file = path.join(dir, name);
    let items;
    try { items = readAside(file, Array.isArray, rowsGood); } catch (e) { if (!(e instanceof HeldFull) && e.code !== 'ENOENT') unsure = true; console.error('Rows set aside wait for the next try:', e.message); continue; }
    if (items === null || items === GONE_DAMAGED) continue;
    try { addHeld(items); fs.unlinkSync(file); continue; } catch (e) { if (!(e instanceof HeldFull)) { if (e.code !== 'ENOENT') unsure = true; console.error('Rows set aside wait for the next try:', e.message); continue; } }
    try {
      const listed = new Set(readHeldFile().map((x) => x.key)), read = readMarks();
      const rest = items.filter((x) => !listed.has(x.key) && !read.has(x.key));
      if (rest.length) writeWhole(file, JSON.stringify(rest)); else fs.unlinkSync(file);
    } catch (e) { if (e.code !== 'ENOENT') unsure = true; console.error('Rows set aside wait for the next try:', e.message); }
  }
  return !unsure;
}
// The iPhone's engine takes a Ledger in while it runs: the notes are set aside as it arrives.
process.on('ledger-data-replaced', () => takeLeftovers());
// Once the server has every route: one that changes something, is noted, and isn't declared for the replay is named in
// the log (and by tests/replayroutes.test.mjs), so a new route can't be forgotten. Its changes are held meanwhile.
let routesApp = null;
function checkRoutes() {
  if (!routesApp || !on) return;
  const missing = [];
  for (const layer of routesApp.router?.stack || []) {
    const r = layer.route;
    if (!r || typeof r.path !== 'string' || !r.path.startsWith('/api/')) continue;
    for (const m of Object.keys(r.methods).map((x) => x.toUpperCase())) {
      if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(m)) continue;
      const p = r.path.slice(4);
      if (QUIET.test(p)) continue;
      if (!ROUTES[`${m} ${p}`]) missing.push(`${m} ${p}`);
    }
  }
  if (missing.length) console.error('Changes not declared for the replay (held):', JSON.stringify(missing));
}

// The mark names the one Ledger a replay on this device was made into. It never lingers past its batch, and it never
// arrives with a Ledger from anywhere else (a saved file, a bring-in or its Undo, server/wholeledger.js; or another
// device's copy taken in): a copy saved part-way through an old replay must not pass for the Ledger a batch left on
// disk was made into.
function forgetBatchMark() { db.prepare("DELETE FROM settings WHERE key = 'replay_batch'").run(); forgetSettings(); }
process.on('ledger-data-replaced', forgetBatchMark);
