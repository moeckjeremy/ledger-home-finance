// A replayed change that writes over a figure (a balance typed in, a holding's shares) goes only when the figure there
// is still the one the person's device replaced (server/localmark.js, figures in server/replayroutes.js): an older
// edit never quietly replaces a newer figure. An edit that writes no figure isn't held because one moved.
// Made-up Ledgers on this machine only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startLedger } from './helpers.mjs';
import { dbRun, ok } from './overlaphelp.mjs';

const env = { LEDGER_LOCAL_SECRET: 'g'.repeat(40) };
const journal = (L) => path.join(L.dir, 'unsent.jsonl');
const count = (L) => { try { return fs.readFileSync(journal(L), 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };
const one = (L, sql, ...p) => dbRun(L, (d) => { const r = d.prepare(sql).get(...p); return r ? Object.values(r)[0] : undefined; });
const copyRow = (from, to, table, id) => {
  const row = dbRun(from, (d) => ({ ...d.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) }));
  dbRun(to, (d) => d.prepare(`INSERT OR REPLACE INTO ${table} (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(() => '?').join(',')})`).run(...Object.values(row)));
};
const settle = async (L, n) => { for (let i = 0; i < 150 && count(L) < n; i++) await new Promise((go) => setTimeout(go, 20)); assert.equal(count(L), n); };

// Two copies sharing a debt kept by hand (balance 100) and a holding typed in (10 shares).
async function copies(t) {
  const A = await startLedger(env), B = await startLedger(env);
  t.after(async () => { await A.stop(); await B.stop(); });
  const debt = (await ok(A, 'POST', '/api/accounts', { name: 'Figures loan', type: 'loan', balance: 100, apr: 5, min_payment: 10 })).id;
  const inv = one(A, "SELECT min(id) FROM accounts WHERE type = 'investment'");
  const hold = (await ok(A, 'POST', `/api/investments/${inv}/holdings`, { name: 'Figures fund', value: 1000, shares: 10 })).id;
  await settle(A, 2);
  for (const [table, id] of [['accounts', debt], ['holdings', hold]]) copyRow(A, B, table, id);
  fs.writeFileSync(journal(A), '');
  return { A, B, debt, hold };
}
const replay = async (A, B, n) => { await settle(A, n); fs.copyFileSync(journal(A), journal(B)); return ok(B, 'POST', '/api/local/replay', { since: 0 }); };
const owed = (L, id) => one(L, 'SELECT balance FROM accounts WHERE id = ?', id);

test('two balances typed by hand on two devices: the older does not replace the newer', async (t) => {
  const { A, B, debt } = await copies(t);
  await ok(A, 'PATCH', `/api/accounts/${debt}`, { balance: 110 });
  await ok(B, 'PATCH', `/api/accounts/${debt}`, { balance: 120 });
  await settle(B, 1);
  const r = await replay(A, B, 1);
  assert.equal(r.failed, 1, JSON.stringify(r));
  assert.equal(owed(B, debt), -120, 'the figure typed on this device stays');
});

// An account's figures are not made again by itself (server/replayroutes.js, REPLAY): held and listed, never written.
// The figure check stays in front for any route that joins later.
test('a balance typed on one device and unchanged on the other is held and listed, not written', async (t) => {
  const { A, B, debt } = await copies(t);
  const before = owed(B, debt);
  await ok(A, 'PATCH', `/api/accounts/${debt}`, { balance: 110 });
  const r = await replay(A, B, 1);
  assert.deepEqual([r.done, r.failed, r.what.length], [0, 1, 1], JSON.stringify(r));
  assert.equal(owed(B, debt), before);
});

test('an account edit that writes no figure is held too, and the balance moved meanwhile stays', async (t) => {
  const { A, B, debt } = await copies(t);
  await ok(A, 'PATCH', `/api/accounts/${debt}`, { apr: 6.5 });
  await ok(B, 'PATCH', `/api/accounts/${debt}`, { balance: 120 });
  await settle(B, 1);
  const r = await replay(A, B, 1);
  assert.deepEqual([r.done, r.failed], [0, 1], JSON.stringify(r));
  assert.notEqual(one(B, 'SELECT apr FROM accounts WHERE id = ?', debt), 6.5);
  assert.equal(owed(B, debt), -120);
});

test('a holding\'s shares changed on the other device are not replaced by an older edit', async (t) => {
  const { A, B, hold } = await copies(t);
  await ok(A, 'PATCH', `/api/holdings/${hold}`, { name: 'Figures fund renamed', value: 1000, shares: 10 });
  await ok(B, 'PATCH', `/api/holdings/${hold}`, { name: 'Figures fund', value: 1500, shares: 15 });
  await settle(B, 1);
  const r = await replay(A, B, 1);
  assert.equal(r.failed, 1, JSON.stringify(r));
  assert.equal(one(B, 'SELECT shares FROM holdings WHERE id = ?', hold), 15);
});
