// In a Ledger kept in an app, an add is made inside a savepoint so a note that can't be written takes it back whole
// (server/localmark.js). The savepoint must open only as the add route's handler starts: opened while the request's
// body was still arriving, anything another request saved meanwhile fell inside it: answered as saved, yet not
// committed (nor journaled on the phone) until that add finished, and lost if the app ended first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const SECRET = 's'.repeat(40);

test('a change saved while an add is still arriving is committed at once, and kept when that add is taken back', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
  t.after(() => L.stop());
  const { port } = new URL(L.url);
  // The add's headers go now; its body never does, and the connection is closed after another change is saved.
  const add = http.request({ host: '127.0.0.1', port, path: '/api/transactions', method: 'POST', headers: { 'x-ledger-local': SECRET, 'content-type': 'application/json', 'content-length': '200' } });
  add.on('error', () => {});
  add.flushHeaders();
  await new Promise((ok) => setTimeout(ok, 300));
  const goal = await L.call('POST', '/api/goals', { name: 'Saved meanwhile', target: 5 });
  assert.equal(goal.status, 200, goal.text);
  // Read from another connection: a change answered as saved is committed, whatever else is still on its way.
  const outside = () => { const d = new DatabaseSync(path.join(L.dir, 'ledger.db')); try { return d.prepare("SELECT COUNT(*) n FROM goals WHERE name = 'Saved meanwhile'").get().n; } finally { d.close(); } };
  assert.equal(outside(), 1, 'committed while the add is still arriving');
  add.destroy();
  await new Promise((ok) => setTimeout(ok, 300));
  const goals = (await L.call('GET', '/api/goals')).body.goals.map((g) => g.name);
  assert.ok(goals.includes('Saved meanwhile'), `the other change is kept (${JSON.stringify(goals)})`);
  // And an ordinary add still goes through, noted.
  const accts = (await L.call('GET', '/api/accounts')).body; const acc = (accts.accounts || accts).find((a) => a.type === 'checking');
  const cats = (await L.call('GET', '/api/categories')).body; const cat = (cats.categories || cats).find((c) => c.kind === 'expense');
  const ok = await L.call('POST', '/api/transactions', { merchant: 'After the closed one', amount: 4, date: '2026-12-01', category_id: cat.id, account_id: acc.id });
  assert.equal(ok.status, 200, ok.text);
});

test('the add route opens its own savepoint', async () => {
  const fs = await import('node:fs');
  const index = fs.readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  const mark = fs.readFileSync(new URL('../server/localmark.js', import.meta.url), 'utf8');
  assert.match(index, /app\.post\('\/api\/transactions', withAddSavepoint\(\(req, res\) => \{/);
  assert.equal((mark.match(/db\.exec\('SAVEPOINT /g) || []).length, 0, 'no savepoint opened in the middleware');
});

// An add whose handler throws after writing its row, before it answers. The response's own close is held back here
// (1.5 s), as a slow connection would, so a savepoint left for it to close would stay open meanwhile. Taken back whole
// at once: answered by the error handler, the half-made add was released (kept) instead.
const throwing = 'data:text/javascript,' + encodeURIComponent(`
import http from 'node:http';
import { StatementSync } from 'node:sqlite';
const run = StatementSync.prototype.run;
StatementSync.prototype.run = function (...args) {
  const has = (a) => a === 'Throw here' || (a && typeof a === 'object' && Object.values(a).includes('Throw here'));
  // The add's own row is written, then the next statement the add makes fails.
  if (globalThis.armed) { globalThis.armed = false; throw new Error('made to fail'); }
  const out = run.apply(this, args);
  if (/^\\s*INSERT INTO transactions/i.test(this.sourceSQL || '') && args.some(has)) globalThis.armed = true;
  return out;
};
const emit = http.ServerResponse.prototype.emit;
http.ServerResponse.prototype.emit = function (name, ...rest) {
  if (name === 'close' || name === 'finish') { setTimeout(() => emit.call(this, name, ...rest), 1500); return true; }
  return emit.call(this, name, ...rest);
};`);

const addFor = async (L, merchant) => {
  const accts = (await L.call('GET', '/api/accounts')).body; const acc = (accts.accounts || accts).find((a) => a.type === 'checking');
  const cats = (await L.call('GET', '/api/categories')).body; const cat = (cats.categories || cats).find((c) => c.kind === 'expense');
  return { merchant, amount: 4, date: '2026-12-01', category_id: cat.id, account_id: acc.id };
};
const committed = (L, sql) => { const d = new DatabaseSync(path.join(L.dir, 'ledger.db')); try { return d.prepare(sql).get().n; } finally { d.close(); } };

test('an add whose handler throws after writing its row is taken back whole at once; a change saved straight after is committed', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET }, { args: ['--import', throwing] });
  t.after(() => L.stop());
  const bad = await L.call('POST', '/api/transactions', await addFor(L, 'Throw here'));
  assert.ok(bad.status >= 500, bad.text);
  const goal = await L.call('POST', '/api/goals', { name: 'Right after the throw', target: 5 });
  assert.equal(goal.status, 200, goal.text);
  assert.equal(committed(L, "SELECT COUNT(*) n FROM goals WHERE name = 'Right after the throw'"), 1, 'committed, not inside the thrown add');
  assert.equal(committed(L, "SELECT COUNT(*) n FROM transactions WHERE merchant = 'Throw here'"), 0);
});

// The add's savepoint can't be released (on the phone, its engine refusing after rebuilding its memory): the add is
// answered as not saved, and its note, already on disk, is marked as perhaps not saved, never made again as made.
const noRelease = 'data:text/javascript,' + encodeURIComponent(`
import { DatabaseSync } from 'node:sqlite';
const exec = DatabaseSync.prototype.exec;
let once = true;
DatabaseSync.prototype.exec = function (sql) {
  if (once && sql === 'RELEASE note_add') { once = false; throw new Error('refused'); }
  return exec.call(this, sql);
};`);

test('an add whose savepoint is refused at its release: 503, nothing saved, its note listed as perhaps not saved', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET }, { args: ['--import', noRelease] });
  t.after(() => L.stop());
  const file = path.join(L.dir, 'unsent.jsonl');
  const read = () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const before = read().length;
  const r = await L.call('POST', '/api/transactions', await addFor(L, 'Not released'));
  assert.equal(r.status, 503, r.text);
  assert.match(r.body.error, /couldn't record the change/);
  assert.equal(committed(L, "SELECT COUNT(*) n FROM transactions WHERE merchant = 'Not released'"), 0, 'not saved');
  const lines = read().slice(before);
  const add = lines.find((n) => n.m === 'POST' && n.p === '/transactions');
  assert.ok(add && add.w, JSON.stringify(lines));
  assert.ok(lines.some((n) => n.of === add.w && n.st === 503), `marked as refused: ${JSON.stringify(lines)}`);
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200);
  assert.equal(committed(L, "SELECT COUNT(*) n FROM transactions WHERE merchant = 'Not released'"), 0, 'never made again');
  const held = (await L.call('GET', '/api/replay/held')).body.items;
  const it = held.find((x) => x.key === add.w);
  assert.ok(it && it.maybe === true && /check whether it was saved before entering it again/.test(it.text), JSON.stringify(held));
  // And the next add goes through.
  assert.equal((await L.call('POST', '/api/transactions', await addFor(L, 'After it'))).status, 200);
});

// The phone's engine refuses the add's release because it can't tell whether the add was kept (a whole journal line
// written, its fsync and its cut-back both failed): its own words reach the person, never an invitation to try again.
const uncertainRelease = 'data:text/javascript,' + encodeURIComponent(`
import { DatabaseSync } from 'node:sqlite';
const exec = DatabaseSync.prototype.exec;
let once = true;
DatabaseSync.prototype.exec = function (sql) {
  if (once && sql === 'RELEASE note_add') { once = false; throw Object.assign(new Error("Ledger can't tell whether this change was saved on this device. Close Ledger and open it again before making more changes."), { code: 'LEDGER_JOURNAL' }); }
  return exec.call(this, sql);
};`);

test("a purchase whose release the phone's engine refuses as uncertain answers with the engine's words, never \"try again\"", async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET }, { args: ['--import', uncertainRelease] });
  t.after(() => L.stop());
  const r = await L.call('POST', '/api/transactions', await addFor(L, 'Uncertain one'));
  assert.equal(r.status, 503, r.text);
  assert.match(r.body.error, /Close Ledger and open it again before making more changes\./);
  assert.doesNotMatch(r.body.error, /Try again/i);
});
