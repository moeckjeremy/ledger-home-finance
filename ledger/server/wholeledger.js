// The whole Ledger as one file, and bringing one in (2026-12-03; from the checklist: a full backup and
// restore for every kind of copy, and the way a household can take its Ledger from one home to another).
//
// DOWNLOAD (`GET /api/export/ledger`): a copy of the database with everything a household entered: accounts,
// transactions, budgets, bills, goals, receipts, tax figures and documents, settings. Always left out: who can
// sign in (password, sessions, people, passkeys), the keys given to phones, and anything that belongs to
// whoever hosts the copy. Left out unless asked for with `?connections=1`: the bank connection and the keys
// and passwords saved for other services, because the file is not locked and a bank connection can read
// every linked account. The file is locked with a password unless the person chooses otherwise, and a file
// with the connections in it is always locked.
//
// BRING IN (`POST /api/import/ledger`, then `/apply`): the file's contents take the place of this copy's.
// It is done table by table inside the running database, never by swapping the file, so: this copy's own
// sign-ins and host settings are untouched (nobody is locked out by a restore); a file from an older Ledger
// fits (columns it lacks take their defaults); and a file from a NEWER Ledger is refused, since this copy
// would silently drop what it doesn't know. What was here is first set aside beside the database as
// `ledger-before-restore.db`. A bank connection is only brought in when the file came from this same copy
// (`copy_id`): two copies updating from one bank connection drift apart, so a moved Ledger connects afresh.
//
// Not for a Ledger kept inside the iPhone, iPad or Mac app, which has its own Backups.
import fs from 'node:fs';
import { scrubKept } from './filetypes.js';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
// Loaded only where it exists. The engine inside the iPhone and iPad app has no `node:sqlite` (it uses a
// stand-in), and a plain import here stopped that engine, and the app with it, from starting at all
// (2026-12-03: found within hours, by the simulator closing). Those Ledgers have Backups instead.
let DatabaseSync = null;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { /* the phone's engine */ }
import express from 'express';
import { db, dbPath, getSetting, setSetting, forgetSettings, iso, newLedger } from './db.js';
import { secret, sealAll, open } from './secrets.js';
import { rerunSteps, highestStep } from './migrations.js';

// Never in a file, and never replaced by one.
const NOT_DATA = ['sessions', 'people', 'passkeys', 'glance_keys', 'tap_keys', 'tap_log', 'family', 'family_emails', 'active_days', 'fly_days', 'repo_days', 'feedback'];
// `ai_own_waits` (server/ai.js): a key that arrives inside a file is never the household choosing it, so a wait set
// here outlasts any bring-in, and a file can't set one either.
const STAYS = ['ai_own_waits', 'password_hash', 'reset_hash', 'reset_until', 'passkey_origins', 'passkeys_reset', 'copy_id', 'start_look',
  'access_team', 'access_aud', 'access_emails', 'access_login', 'ai_host_off',
  'cf_token', 'cf_config', 'join_url', 'join_key', 'join_notified', 'github_repo', 'github_token', 'fly_app', 'fly_org', 'fly_token', 'fly_checked', 'fly_error', 'restore_token',
  // A copy whose Ledger moved into the apps stops reading the bank (server/simplefin.js); that is this copy's own
  // decision, so a file (an older backup made before the move) never lifts it. Only "Use it here again" does.
  'moved_to_app'];
// In a file only when asked for.
// ai_other_url too (2026-12-08): an own model's address means a computer on this household's network, not the next one's.
// This copy's own email: where it writes, the address its password signs in with, and the name it signs with.
const MAIL_OWN = ['mail_to', 'mail_user', 'mail_your_name'];
const CONNECTIONS = ['simplefin_access', 'anthropic_api_key', 'ai_other_key', 'ai_other_url', 'mail_password', 'logodev_key', 'rentcast_key', 'vk_password', 'gig_ics'];
const MARKS = ['export_at', 'export_copy', 'export_connections'];
// What reaches out from a Ledger comes in switched off, whoever made the file: a file is only data, and a made-up one
// could otherwise set this copy to send its figures to an AI or a mail address of the file's choosing, or point it at
// an address on the network this copy runs in. Addresses of the household's own (its own AI model, the class
// calendar's server, a side gig's calendar link) are not brought in at all. The household turns each back on in
// Settings, and is told which ones after the bring-in. [what it is, the settings that turn it off]
const OFF_AFTER = [
  ['another AI', { ai_via: '', ai_other_service: '', ai_other_model: '', ai_other_url: '' }, (s) => !!(s.ai_via || s.ai_other_service)],
  ['the email summary', { mail_on: '' }, (s) => s.mail_on === '1'],
  ['the class calendar', { vk_server: '' }, (s) => !!s.vk_server],
  ['logos', { logos_off: '1' }, (s) => s.logos_off !== '1'],
  ['the update check', { update_check: '0' }, (s) => s.update_check !== '0'],
  // Alerts go by the same email as the summary but have a switch of their own; the address they go to is the file's.
  ['email alerts', { alerts_on: '0' }, (s) => s.alerts_on === '1'],
  ['price look-ups on Investments', { prices_on: '0' }, (s) => s.prices_on === '1'],
];
// Tables and columns an older Ledger had and this one no longer makes: an old file carrying them still comes in, and
// they are left behind. None so far (checked against 0.2.0 and 0.2.8 in tests/bringin.test.mjs); add a name here, never
// remove one, when a table or column is dropped or renamed.
const RETIRED_TABLES = [];
const RETIRED_COLUMNS = [];   // 'table.column'

const inApp = () => !DatabaseSync || (process.env.HOST === '127.0.0.1' && (process.env.LEDGER_LOCAL_SECRET || '').length >= 32);
const q = (name) => `"${String(name).replace(/"/g, '""')}"`;
const lit = (text) => `'${String(text).replace(/'/g, "''")}'`;
const tablesOf = (d, schema = 'main') => d.prepare(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all().map((r) => r.name);
const columnsOf = (d, table, schema = 'main') => d.prepare('SELECT name FROM pragma_table_info(?, ?)').all(table, schema).map((r) => r.name);
// Each Ledger names its own temporary folders after its database's place, so at start it can clear what an earlier run
// of itself left (a file unlocked with its password and then never brought in, or a stop mid-download) without
// touching another Ledger's on the same machine (audit packet I).
const TMP = `ledger-${crypto.createHash('sha256').update(path.resolve(dbPath)).digest('hex').slice(0, 10)}-`;
const tmpFile = (tag) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), TMP)); fs.chmodSync(dir, 0o700); return path.join(dir, `${tag}.db`); };
export function clearLeftovers() {
  try { for (const n of fs.readdirSync(os.tmpdir())) if (n.startsWith(TMP)) fs.rmSync(path.join(os.tmpdir(), n), { recursive: true, force: true }); } catch { /* the system clears it in time */ }
}
const drop = (file) => { try { fs.rmSync(path.dirname(file), { recursive: true, force: true }); } catch { /* left for the system to clear */ } };

/** A tidy copy of this Ledger at `file`, with what never travels taken out. */
function writeCopy(file, withConnections, forApp = false) {
  db.exec(`VACUUM INTO ${lit(file)}`);
  fs.chmodSync(file, 0o600);
  const d = new DatabaseSync(file);
  try {
    const has = new Set(tablesOf(d));
    for (const t of NOT_DATA) if (has.has(t)) d.exec(`DELETE FROM ${q(t)}`);
    const gone = withConnections ? STAYS : [...STAYS, ...CONNECTIONS];
    d.prepare(`DELETE FROM settings WHERE key IN (${gone.map(() => '?').join(',')})`).run(...gone);
    // A device replay's mark belongs to the Ledger it was made into, never to a copy of it (server/localmark.js).
    d.prepare("DELETE FROM settings WHERE key = 'replay_batch'").run();
    // The file opens anywhere: the bank connection goes in plain (the file is locked with its own password, or the
    // export refuses it unlocked) and is sealed again by whichever Ledger brings it in.
    if (withConnections) {
      const bank = secret('simplefin_access');
      if (bank) d.prepare("UPDATE settings SET value = ? WHERE key = 'simplefin_access'").run(bank);
      else d.prepare("DELETE FROM settings WHERE key = 'simplefin_access'").run();   // one this Ledger can't open isn't passed on
    }
    if (!withConnections && has.has('gig_pay') && columnsOf(d, 'gig_pay').includes('ics')) d.exec("UPDATE gig_pay SET ics = ''");
    const mark = d.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
    mark.run('export_at', new Date().toISOString());
    mark.run('export_copy', getSetting('copy_id'));
    mark.run('export_connections', withConnections ? '1' : '0');
    // A copy on its way into one of the apps: the app sends no email and is told about updates by the App Store.
    if (forApp) { for (const key of ['mail_on', 'alerts_on', 'update_check']) mark.run(key, '0'); d.prepare("DELETE FROM settings WHERE key = 'moved_to_app'").run(); }
    d.exec('VACUUM');
  } finally { d.close(); }
}

/** What a file holds, for the person to read before anything is replaced. Throws a plain sentence if it can't be used. */
function look(file) {
  const head = Buffer.alloc(16);
  const fd = fs.openSync(file, 'r'); fs.readSync(fd, head, 0, 16, 0); fs.closeSync(fd);
  if (head.toString('latin1') !== 'SQLite format 3\u0000') throw new Error("That isn't a Ledger file. Choose the file that \"Download my whole Ledger\" saved.");
  let d;
  try { d = new DatabaseSync(file, { readOnly: true }); } catch { throw new Error("That file couldn't be opened."); }
  try {
    const theirs = tablesOf(d), ours = new Set(tablesOf(db));
    for (const need of ['accounts', 'transactions', 'categories', 'settings']) if (!theirs.includes(need)) throw new Error("That isn't a Ledger file. Choose the file that \"Download my whole Ledger\" saved.");
    if (d.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw new Error('That file is damaged and can\'t be used.');
    // Made by a newer Ledger: a table or column this one doesn't have (its contents would be dropped without a word), or
    // a database change past this Ledger's last.
    const newer = new Error('That file was made by a newer Ledger than this one. Update this Ledger first, then bring it in.');
    if (theirs.some((t) => !ours.has(t) && !RETIRED_TABLES.includes(t))) throw newer;
    for (const t of theirs.filter((x) => ours.has(x))) {
      const have = new Set(columnsOf(db, t));
      if (columnsOf(d, t).some((c) => !have.has(c) && !RETIRED_COLUMNS.includes(`${t}.${c}`))) throw newer;
    }
    if (theirs.includes('migrations') && (Number(Object.values(d.prepare('SELECT MAX(n) FROM migrations').get() || {})[0]) || 0) > highestStep()) throw newer;
    const one = (sql) => Object.values(d.prepare(sql).get() || {})[0];
    const set = (key) => d.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value || '';
    return {
      accounts: one('SELECT COUNT(*) FROM accounts'), transactions: one('SELECT COUNT(*) FROM transactions'),
      first: one('SELECT MIN(date) FROM transactions') || '', last: one('SELECT MAX(date) FROM transactions') || '',
      madeAt: set('export_at'), sameCopy: set('export_copy') !== '' && set('export_copy') === getSetting('copy_id'),
      hasBank: set('simplefin_access') !== '', hasKeys: set('export_connections') === '1',
    };
  } finally { d.close(); }
}

const asidePath = () => path.join(path.dirname(dbPath), 'ledger-before-restore.db');
/** A waiting Undo copy's exact name: the bring-in's token is twelve random bytes, written as 24 hex letters. Anything
 *  else beside it, a note someone keeps there with a similar name included, is not Ledger's to remove. */
export const WAITING_UNDO = /^ledger-before-restore\.db\.new-[0-9a-f]{24}$/;
// A bring-in writes its new Undo copy as `<aside>.new-<token>` and the same token into the Ledger inside its own
// transaction. Killed after COMMIT but before the rename, the next start finds a copy whose token the Ledger holds: that
// bring-in happened, so the copy takes its place. Any other copy belongs to a bring-in that never committed and goes.
// Without the token the two can't be told apart, and Undo would go back two steps instead of one.
function settleAside() {
  const aside = asidePath(), dir = path.dirname(aside), base = `${path.basename(aside)}.new`;
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => WAITING_UNDO.test(n)); } catch { return; }
  const token = db.prepare("SELECT value FROM settings WHERE key = 'restore_token'").get()?.value || '';
  for (const n of names) {
    const f = path.join(dir, n);
    try { if (token && n === `${base}-${token}`) fs.renameSync(f, aside); else fs.rmSync(f, { force: true }); } catch { /* tried again next start */ }
  }
}

/** Puts the file's contents in place of this Ledger's. Returns what was left out. */
function bringIn(file, { keepBank = false } = {}) {
  const turnedOff = [];
  const seen = look(file);
  if (keepBank) seen.sameCopy = true;   // going back to what this very copy held
  // What is here now is set aside first, so a wrong file is never the end of anything. It is written beside the
  // file Undo goes back to and takes its place only once the bring-in has committed (audit packet I): a
  // bring-in that fails, an Undo included, leaves the earlier one exactly as it was.
  const token = crypto.randomBytes(12).toString('hex');
  const aside = asidePath(), next = `${aside}.new-${token}`;
  settleAside();
  fs.rmSync(next, { force: true });
  db.exec(`VACUUM INTO ${lit(next)}`);
  fs.chmodSync(next, 0o600);
  let done = false;

  // Triggers number and file new rows as they are added; a restore puts rows back exactly as they were.
  const triggers = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND sql IS NOT NULL").all();
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec(`ATTACH DATABASE ${lit(file)} AS incoming`);
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const t of triggers) db.exec(`DROP TRIGGER IF EXISTS ${q(t.name)}`);
      const theirs = new Set(tablesOf(db, 'incoming'));
      for (const table of tablesOf(db)) {
        if (NOT_DATA.includes(table) || table === 'settings' || table === 'migrations') continue;
        db.exec(`DELETE FROM main.${q(table)}`);
        if (!theirs.has(table)) continue;
        const have = new Set(columnsOf(db, table, 'incoming'));
        const cols = columnsOf(db, table).filter((c) => have.has(c)).map(q).join(', ');
        if (cols) db.exec(`INSERT INTO main.${q(table)} (${cols}) SELECT ${cols} FROM incoming.${q(table)}`);
      }
      // Settings: this copy's sign-in and host settings stay; everything else is the file's. Saved keys and
      // passwords come in only from a file of this same Ledger: a file from anywhere else could carry keys of
      // someone else's choosing, so this copy keeps its own instead. The bank connection is never kept or brought
      // across from another Ledger (see the top of this file).
      const keep = [...STAYS, ...MARKS];
      // A backup of this same Ledger made without its connections carries none of them: this copy's own stay then,
      // rather than going with nothing in their place. Undo goes back exactly.
      const inFile = new Set(db.prepare(`SELECT key FROM incoming.settings WHERE COALESCE(value, '') != '' AND key IN (${CONNECTIONS.map(() => '?').join(',')})`).all(...CONNECTIONS).map((r) => r.key));
      // Where this copy's email goes is the household's own too: a file from another Ledger never sets it, or the day
      // alerts or the summary are turned back on, this copy's email would write to the addresses of the file's maker.
      // The address it sends from stays with its password: a sign-in is the pair, never this copy's password with the
      // file's address.
      const ownKeys = keepBank ? [] : seen.sameCopy ? CONNECTIONS.filter((k) => !inFile.has(k)) : [...CONNECTIONS.filter((k) => k !== 'simplefin_access'), ...MAIL_OWN];
      // What this copy keeps is also left out of what the file writes: a same-Ledger file's empty row for a key
      // (saved before that key was typed) would otherwise replace the key kept here with nothing.
      const leave = seen.sameCopy ? [...keep, ...ownKeys] : [...keep, ...CONNECTIONS, ...MAIL_OWN];
      const stay = [...STAYS, ...ownKeys];
      db.prepare(`DELETE FROM main.settings WHERE key NOT IN (${stay.map(() => '?').join(',')})`).run(...stay);
      db.prepare(`INSERT OR REPLACE INTO main.settings (key, value) SELECT key, value FROM incoming.settings WHERE key NOT IN (${leave.map(() => '?').join(',')})`).run(...leave);
      // A sealed bank connection this Ledger can't open is dropped, not stored as something nothing can use.
      const bank = db.prepare("SELECT value FROM main.settings WHERE key = 'simplefin_access'").get()?.value || '';
      if (open('simplefin_access', bank).state === 'unopenable') db.prepare("DELETE FROM main.settings WHERE key = 'simplefin_access'").run();
      // Undo goes back to what this copy itself held, so what was on stays on.
      if (!keepBank) {
      const theirsSet = Object.fromEntries(db.prepare('SELECT key, value FROM main.settings').all().map((r) => [r.key, r.value]));
      const setOne = db.prepare('INSERT OR REPLACE INTO main.settings (key, value) VALUES (?, ?)');
      for (const [what, off, wasOn] of OFF_AFTER) {
        if (wasOn(theirsSet)) turnedOff.push(what);
        for (const [k, v] of Object.entries(off)) setOne.run(k, v);
      }
      // With another AI off, the features would fall to Claude on this copy's key: a move nobody chose. So AI waits
      // for the household (server/ai.js, aiPaused) whenever the file had another AI on.
      if (OFF_AFTER.find(([what]) => what === 'another AI')[2](theirsSet)) setOne.run('ai_paused', '1');
      try {
        if (db.prepare("SELECT 1 FROM main.gig_pay WHERE COALESCE(cal, '') != ''").get()) turnedOff.push('side gig calendars');
        db.exec("UPDATE main.gig_pay SET cal = '', ics = '', ha_entity = '', cal_at = NULL, cal_error = ''");
      } catch { /* an older file without side gig pay */ }
      // A home's value looked up each month sends its address to the value service: off per home, like the rest.
      try {
        if (db.prepare("SELECT 1 FROM main.accounts WHERE value_auto = 1").get()) turnedOff.push('monthly home values on Accounts');
        db.exec('UPDATE main.accounts SET value_auto = 0 WHERE value_auto = 1');
      } catch { /* an older file without home values */ }
      }
      for (const t of triggers) db.exec(t.sql);
      // An older file's rows meet this Ledger's changes before anything reads them, and a step that fails on them
      // takes the whole bring-in back with it, leaving the Ledger as it was.
      rerunSteps();
      scrubKept(db);   // kept files of a type this Ledger never sends are not brought in
      db.prepare("INSERT OR REPLACE INTO main.settings (key, value) VALUES ('restore_token', ?)").run(token);
      // No device replay was made into the Ledger now in place, whatever the file or this copy held (server/localmark.js).
      db.prepare("DELETE FROM main.settings WHERE key = 'replay_batch'").run();
      db.exec('COMMIT');
      done = true;
      // Another Ledger is now the one here: work started before this (a look-up still waiting) finds that out
      // before it writes or asks again (server/db.js, ledgerMark). A bring-in that rolled back changed nothing.
      newLedger();
    } catch (e) { try { db.exec('ROLLBACK'); } catch { /* nothing open */ } throw e; }
  } finally {
    try { db.exec('DETACH DATABASE incoming'); } catch { /* not attached */ }
    db.exec('PRAGMA foreign_keys = ON');
    if (done) fs.renameSync(next, aside); else fs.rmSync(next, { force: true });
    sealAll();          // also forgets the kept settings
  }
  return { ...seen, bankLeftOut: seen.hasBank && !seen.sameCopy, turnedOff };
}

// ---- Locking ----
// The same form the apps' folder backup writes ("LEDGERBK1", a 16-byte salt, the round count, then
// AES-256-GCM under PBKDF2-HMAC-SHA256), so a file locked here opens there and the other way about.
const MAGIC = Buffer.from('LEDGERBK1');
const ROUNDS = 600000;
const isLocked = (buf) => buf.length > 9 && buf.subarray(0, 9).equals(MAGIC);
function lock(plain, password) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), salt, ROUNDS, 32, 'sha256');
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(plain), c.final()]);
  const count = Buffer.alloc(4); count.writeUInt32BE(ROUNDS);
  return Buffer.concat([MAGIC, salt, count, iv, body, c.getAuthTag()]);
}
/** Null when the password is wrong. */
function unlock(file, password) {
  if (!isLocked(file) || file.length < 9 + 16 + 4 + 28) return null;
  const rounds = file.readUInt32BE(25);
  if (rounds < 10000 || rounds > 5000000) return null;
  try {
    const key = crypto.pbkdf2Sync(Buffer.from(password, 'utf8'), file.subarray(9, 25), rounds, 32, 'sha256');
    const d = crypto.createDecipheriv('aes-256-gcm', key, file.subarray(29, 41));
    d.setAuthTag(file.subarray(file.length - 16));
    return Buffer.concat([d.update(file.subarray(41, file.length - 16)), d.final()]);
  } catch { return null; }
}

export function installWholeLedger(app, { firstSignIn }) {
  const waiting = new Map();   // token -> { file, until, locked?, out? }
  const clear = () => { for (const [k, v] of waiting) if (v.until < Date.now()) { drop(v.file); waiting.delete(k); } };
  clearLeftovers();
  settleAside();
  setInterval(clear, 60000).unref();   // a file waiting 15 minutes goes then, whether or not anyone asks again
  const hold = (entry) => { const token = crypto.randomBytes(18).toString('hex'); waiting.set(token, { until: Date.now() + 15 * 60000, ...entry }); return token; };
  const guard = (req, res) => {
    if (inApp()) { res.status(400).json({ error: 'This Ledger is kept in the app. Use Backups there.' }); return false; }
    if (!firstSignIn(req)) { res.status(403).json({ error: 'Only the first sign-in can do this.' }); return false; }
    return true;
  };

  // The file is made first (so a password never travels in an address), then fetched once with its token.
  app.post('/api/export/ledger', (req, res) => {
    if (!guard(req, res)) return;
    const password = String(req.body?.password || ''), withConnections = req.body?.connections === true;
    if (password && password.length < 8) return res.status(400).json({ error: 'Choose a password of at least 8 characters.' });
    if (withConnections && !password) return res.status(400).json({ error: 'A file with your bank connection in it has to be locked with a password.' });
    clear();
    const file = tmpFile('copy');
    try {
      writeCopy(file, withConnections, req.body?.forApp === true);
      if (password) fs.writeFileSync(file, lock(fs.readFileSync(file), password), { mode: 0o600 });
      res.json({ token: hold({ file, out: true }), locked: !!password });
    } catch (e) { drop(file); console.error('Whole-Ledger download failed:', e.message); res.status(500).json({ error: "The file couldn't be made. Try again." }); }
  });
  app.get('/api/export/ledger', (req, res) => {
    if (!guard(req, res)) return;
    clear();
    const token = String(req.query.token || ''), held = waiting.get(token);
    if (!held?.out) return res.status(400).json({ error: 'Ask for the file again from Settings.' });
    waiting.delete(token);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="Ledger ${iso(new Date())}.ledger"`);
    res.setHeader('Cache-Control', 'no-store');
    const stream = fs.createReadStream(held.file);
    stream.on('close', () => drop(held.file));
    stream.on('error', () => { drop(held.file); res.destroy(); });
    stream.pipe(res);
  });

  // This Ledger was moved into one of the apps (Settings there, "Move this Ledger onto this iPhone"): it stays as it
  // was, stops updating from the bank so two copies never share one connection, and says so on every page.
  app.post('/api/moved', (req, res) => {
    if (!guard(req, res)) return;
    if (req.body?.on === false) db.prepare("DELETE FROM settings WHERE key = 'moved_to_app'").run();
    else setSetting('moved_to_app', new Date().toISOString());
    forgetSettings();
    res.json({ ok: true, moved: getSetting('moved_to_app') || '' });
  });

  // Whether there is something to go back to after a bring-in.
  app.get('/api/import/ledger', (req, res) => {
    let undo = null;
    try { if (!inApp() && fs.existsSync(asidePath())) undo = { at: fs.statSync(asidePath()).mtimeMs }; } catch { /* none */ }
    res.json({ undo });
  });

  // The file is sent first and only looked at; nothing changes until `/apply`.
  app.post('/api/import/ledger', express.raw({ type: 'application/octet-stream', limit: '600mb' }), (req, res) => {
    if (!guard(req, res)) return;
    if (!Buffer.isBuffer(req.body) || req.body.length < 100) return res.status(400).json({ error: 'Choose the file that "Download my whole Ledger" saved.' });
    clear();
    const file = tmpFile('incoming');
    try {
      fs.writeFileSync(file, req.body, { mode: 0o600 });
      if (isLocked(req.body)) return res.json({ token: hold({ file, locked: true }), locked: true });
      const seen = look(file);
      res.json({ token: hold({ file }), ...seen });
    } catch (e) { drop(file); res.status(400).json({ error: e.message }); }
  });
  app.post('/api/import/ledger/unlock', (req, res) => {
    if (!guard(req, res)) return;
    clear();
    const token = String(req.body?.token || ''), held = waiting.get(token);
    if (!held?.locked) return res.status(400).json({ error: 'Choose the file again: it was sent too long ago.' });
    const plain = unlock(fs.readFileSync(held.file), String(req.body?.password || ''));
    if (!plain) return res.status(400).json({ error: "That password doesn't open this file." });
    try {
      fs.writeFileSync(held.file, plain, { mode: 0o600 });
      const seen = look(held.file);
      held.locked = false;
      res.json({ token, ...seen });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  const finish = (res, done) => {
    // A copy that restarts by itself does so now, so anything a newer Ledger adds at start-up is added to
    // what was brought in. Elsewhere it carries on, and the next start does the same.
    const restarts = fs.existsSync('/.dockerenv') || !!process.env.LEDGER_RELEASE;
    // It stops as soon as the answer has gone, with the database closed, so work started before the bring-in that is
    // still waiting on an answer from outside meets a closed database in a process that is ending (the mark in
    // server/db.js covers the copies that carry on). The timer is only for an answer that never reports it finished.
    let stopped = false;
    const stop = () => { if (stopped) return; stopped = true; console.log('A Ledger was brought in from a file. Restarting to finish.'); try { db.close(); } catch { /* closed */ } process.exit(0); };
    if (restarts) { res.once('finish', stop); res.once('close', stop); setTimeout(stop, 500).unref?.(); }
    res.json({ ok: true, ...done, restarting: restarts });
  };
  app.post('/api/import/ledger/apply', (req, res) => {
    if (!guard(req, res)) return;
    clear();
    const held = waiting.get(String(req.body?.token || ''));
    if (!held || held.locked || held.out) return res.status(400).json({ error: 'Choose the file again: it was sent too long ago.' });
    if (String(req.body?.confirm || '').trim().toLowerCase() !== 'replace everything') return res.status(400).json({ error: 'Type the words "replace everything" to go ahead.' });
    try {
      const done = bringIn(held.file);
      waiting.delete(String(req.body.token)); drop(held.file);
      finish(res, done);
    } catch (e) { console.error('Bringing in a Ledger failed:', e.message); res.status(400).json({ error: /newer Ledger|isn't a Ledger|damaged/.test(e.message) ? e.message : "That file couldn't be brought in. Nothing was changed." }); }
  });
  // Back to what was here before the last bring-in. What is here now is set aside in its turn, so this can be undone too.
  app.post('/api/import/ledger/undo', (req, res) => {
    if (!guard(req, res)) return;
    if (!fs.existsSync(asidePath())) return res.status(400).json({ error: 'There is nothing to go back to.' });
    const file = tmpFile('undo');
    try {
      fs.copyFileSync(asidePath(), file);
      const done = bringIn(file, { keepBank: true });
      drop(file);
      finish(res, done);
    } catch (e) { drop(file); console.error('Undoing a bring-in failed:', e.message); res.status(400).json({ error: "That couldn't be undone. Nothing was changed." }); }
  });
}
