// Helpers for tests where one piece of work overlaps another (a look-up still waiting when a Ledger is brought in, a
// switch turned off mid-run): throwaway Ledgers, a whole-Ledger file made and brought in, and a stand-in service
// whose first answer can be held until the test lets it go.
import assert from 'node:assert/strict';
import path from 'node:path';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { SEEN, CHILDREN, ADD_LOOK, findRoute, numbersIn } from '../server/replayroutes.js';
import fs from 'node:fs';
import os from 'node:os';
import { startLedger } from './helpers.mjs';

export const PASSWORD = 'sample backup only';

/** A throwaway Ledger that can be restarted on the same folder. */
export async function sample(t, env = {}) {
  let current = await startLedger(env);
  t.after(async () => { await current.stop(); });
  return {
    get dir() { return current.dir; },
    get url() { return current.url; },
    call: (...args) => current.call(...args),
    // `between(dir)`: done while it is stopped (a newer Ledger put in place, as the apps take one in).
    async restart(between) { const dir = current.dir; await current.stop({ keep: true }); if (between) await between(dir); current = await startLedger(env, { dir }); },
  };
}
// The highest number of each kind of record in the Ledger at `dir`, put on the first of a hand-written list of notes as
// the engine puts it on every note it writes (server/localmark.js): what a replay counts as already there.
export function stamped(dir, list) {
  if (!list.length) return list;
  const d = new DatabaseSync(path.join(dir, 'ledger.db'));
  try {
    if (!list[0].top) {
      const top = {};
      for (const { name } of d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
        try { top[name] = d.prepare(`SELECT COALESCE(MAX(id), 0) n FROM "${name}"`).get().n; } catch { /* no number column */ }
      }
      list[0].top = top;   // in place, so a test comparing against its own list sees what was written
    }
    // Each note marked with the records it names as they are now, as the device marks a note when the change is made
    // (server/localmark.js, seenFor). A note written with `seen: null` is left without one, as an older Ledger's.
    for (const e of list) {
      if (e.seen === null) { delete e.seen; continue; }
      if (e.seen === undefined) { const s = seenMark(d, e.m, e.p, e.b); if (s) e.seen = s; }
      // An add carries the row as it was saved (`saved: null`: none, as an older Ledger's note).
      if (e.saved === null) delete e.saved;
      else if (e.saved === undefined && e.m === 'POST' && e.p === '/transactions') { const v = savedMark(d, e.b); if (v) e.saved = v; }
    }
    return list;
  } finally { d.close(); }
}
// The row an add saves (server/index.js, POST /api/transactions), made in a throwaway copy of the Ledger so its
// triggers run too, then hashed as the engine hashes it (server/localmark.js, savedLook). tests/addlook.test.mjs keeps
// this the same as the engine's own for every kind of add it compares.
export function savedMark(d, b) {
  if (!b || typeof b !== 'object') return null;
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-saved-')), 'copy.db');
  try {
    d.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    const c = new DatabaseSync(tmp);
    try {
      const cat = c.prepare('SELECT kind FROM categories WHERE id = ?').get(Number(b.category_id));
      const account = c.prepare('SELECT type, manual FROM accounts WHERE id = ?').get(Number(b.account_id));
      if (!cat || !account) return null;
      // Rounded to cents before the sign, as the engine does.
      const amt = Math.round(Number(b.amount) * 100) / 100, name = String(b.merchant || '').trim().slice(0, 120);
      const signed = Math.round((b.direction === 'in' ? amt : b.direction === 'out' ? -amt : cat.kind === 'income' ? amt : -amt) * 100) / 100;
      const waiting = account.type !== 'cash' && !account.manual ? 1 : 0;
      const rule = cat.kind === 'expense' && signed < 0 ? c.prepare('SELECT pct, kind, gig_id FROM deduct_rules WHERE ? LIKE merchant ORDER BY length(merchant) DESC LIMIT 1').get(name) : null;
      const r = c.prepare('INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes, manual, waiting, deduct_pct, deduct_kind, gig_id) VALUES (?,?,?,?,?,?,1,?,?,?,?)')
        .run(Number(b.account_id), b.date, name, signed, Number(b.category_id), String(b.notes || '').slice(0, 500), waiting, rule?.pct ?? 0, rule?.kind ?? 'vipkid', rule?.gig_id ?? null);
      const have = new Set(c.prepare('PRAGMA table_info(transactions)').all().map((x) => x.name));
      const cols = ADD_LOOK.filter((x) => have.has(x));
      const row = c.prepare(`SELECT ${cols.map((x) => `"${x}"`).join(', ')} FROM transactions WHERE id = ?`).get(Number(r.lastInsertRowid));
      return hash(cols.map((x) => row[x]));
    } finally { c.close(); }
  } finally { fs.rmSync(path.dirname(tmp), { recursive: true, force: true }); }
}
// The same marks the engine makes (server/localmark.js: looks, childLooks, figuresOf, seenFor), on an open copy.
const hash = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
const bytesOf = (v) => (v == null ? null : crypto.createHash('sha256').update(Buffer.from(v)).digest('hex'));
function looksIn(d, table, n, about) {
  let cols = SEEN[table]?.[about ? 'whole' : 'ident'];
  if (!cols) cols = d.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name).filter((c) => c !== 'id');
  const digest = about ? SEEN[table]?.digest || [] : [];
  const row = d.prepare(`SELECT ${[...cols, ...digest].map((c) => `"${c}"`).join(', ')} FROM ${table} WHERE id = ?`).get(n);
  if (!row) return 'gone';
  return crypto.createHash('sha256').update(JSON.stringify([...cols.map((c) => row[c]), ...digest.map((c) => bytesOf(row[c]))])).digest('hex').slice(0, 16);
}
function childLooksIn(d, child, n) {
  const c = CHILDREN[child];
  let rows;
  if (c.of) n = d.prepare(c.of).get(n)?.n ?? n;
  try { rows = d.prepare(`SELECT ${[...c.cols, ...(c.digest || [])].map((x) => `"${x}"`).join(', ')} FROM ${child} WHERE ${c.by} = ? ORDER BY rowid`).all(n); } catch { return 'none'; }
  if (!rows.length) return 'none';
  return hash(rows.map((r) => [...c.cols.map((x) => r[x]), ...(c.digest || []).map((x) => bytesOf(r[x]))]));
}
export function seenMark(d, method, p, body) {
  const route = findRoute(method, p);
  if (!route) return null;
  const seen = {};
  const { places } = numbersIn(route, p, body);
  const f = route.decl.figures, at = places[0];
  if (f && at && body && typeof body === 'object') {
    const cols = [...new Set(Object.entries(f).filter(([field]) => field === '*' || Object.hasOwn(body, field)).flatMap(([, c]) => c))];
    if (cols.length) {
      const row = d.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(', ')} FROM ${at.table} WHERE id = ?`).get(at.n);
      seen[`=${at.table}/${at.n}`] = row ? hash(cols.map((c) => row[c])) : 'gone';
    }
  }
  for (const x of numbersIn(route, p, body).places) {
    const key = `${x.table}/${x.n}`;
    const whole = x.about || method === 'DELETE';
    if (whole || !seen[key]) seen[key] = `${whole ? 'w' : 'i'}:${looksIn(d, x.table, x.n, whole)}`;
    for (const child of x.children || []) seen[`${child}<${key}`] = `w:${childLooksIn(d, child, x.n)}`;
  }
  return Object.keys(seen).length ? seen : null;
}
export function dbRun(L, fn) { const d = new DatabaseSync(path.join(L.dir, 'ledger.db')); try { return fn(d); } finally { d.close(); } }
export const set = (L, pairs) => dbRun(L, (d) => { const put = d.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)'); for (const [k, v] of Object.entries(pairs)) put.run(k, v); });
export const setting = (L, k) => dbRun(L, (d) => d.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value);
export async function ok(L, method, url, body) { const r = await L.call(method, url, body); assert.equal(r.status, 200, r.text); return r.body; }
export async function backup(L, connections = false) {
  const made = await ok(L, 'POST', '/api/export/ledger', { password: PASSWORD, connections });
  const r = await fetch(`${L.url}/api/export/ledger?token=${encodeURIComponent(made.token)}`);
  assert.equal(r.status, 200);
  return Buffer.from(await r.arrayBuffer());
}
export async function restore(L, file) {
  const sent = await fetch(`${L.url}/api/import/ledger`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file });
  assert.equal(sent.status, 200);
  const opened = await ok(L, 'POST', '/api/import/ledger/unlock', { token: (await sent.json()).token, password: PASSWORD });
  return ok(L, 'POST', '/api/import/ledger/apply', { token: opened.token, confirm: 'replace everything' });
}
export const undo = (L) => ok(L, 'POST', '/api/import/ledger/undo', {});

/** A stand-in service. `responder(res, hold, n)`: call `hold(fn)` to keep the n-th answer until `wait()`'s release. */
export async function service(t, responder) {
  let release, hits = 0;
  const ready = new Promise((resolve) => { release = resolve; });
  const server = createServer((req, res) => { req.resume(); req.on('end', () => responder(res, release, ++hits)); });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  return {
    url: `http://127.0.0.1:${server.address().port}`, hits: () => hits,
    wait: () => Promise.race([ready, new Promise((_, reject) => setTimeout(() => reject(new Error('the expected request never arrived')), 8000).unref())]),
  };
}
export const json = (res, body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

// The whole database, table by table. Sign-ins are left out: every request the test makes touches its own.
export const dump = (L) => dbRun(L, (d) => Object.fromEntries(d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'sessions' ORDER BY name").all()
  .map(({ name }) => [name, d.prepare(`SELECT * FROM "${name}"`).all().map((r) => ({ ...r }))])));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * `prepare(L, s)` sets a Ledger up (both Ledgers when `both`, else only the one the work runs in); `start(L, s)` begins
 * the work and returns its promise; `how` is 'bring-in' (another Ledger's file) or 'undo' (the work begins in a Ledger
 * just brought in, and Undo puts the earlier one back). `restarts`: `start` is a restart whose start-up begins the work,
 * so the replacement waits until the restarted Ledger answers (the work may reach the stand-in before it does).
 */
export async function across(t, { standIn, env = () => ({}), prepare, both = false, start, how = 'bring-in', restarts = false }) {
  const s = await standIn(t);
  const A = await sample(t, env(s)), B = await sample(t, env(s));
  if (both) await prepare(A, s, false);
  const file = await backup(A);
  if (how === 'undo') { if (both) await prepare(B, s, false); await restore(B, file); await prepare(B, s, true); } else await prepare(B, s, true);
  const pending = Promise.resolve(start(B, s)).catch((e) => e);
  const release = await s.wait();
  if (restarts) await pending;
  if (how === 'undo') await undo(B); else await restore(B, file);
  const after = dump(B), asked = s.hits();
  release();
  const answered = await pending;
  await pause(500);
  assert.deepEqual(dump(B), after, 'the Ledger now in place is exactly as the replacement left it');
  assert.equal(s.hits(), asked, 'no further request went out');
  return answered;
}
