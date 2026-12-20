// A number used again after a delete is a new record (server/localmark.js, run): a second create that is held never
// inherits the first one's new number, so a later delete can't reach someone else's purchase, in a replay that runs
// through and in one ended part-way and started again; and a change made before the reuse names the record that was
// there before. Made-up Ledgers on this machine only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startLedger } from './helpers.mjs';
import { dbRun, ok } from './overlaphelp.mjs';

const env = { LEDGER_LOCAL_SECRET: 'f'.repeat(40), LEDGER_REPLAY_NEXT: '1' };
const journal = (L) => path.join(L.dir, 'unsent.jsonl');
const batchOf = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'unsent.replaying.json'), 'utf8')); } catch { return null; } };
const value = (L, sql, ...p) => dbRun(L, (d) => Object.values(d.prepare(sql).get(...p) || {})[0]);
const count = (L) => { try { return fs.readFileSync(journal(L), 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };
const has = (L, m) => value(L, 'SELECT count(*) FROM transactions WHERE merchant = ?', m);
const gone = async (pid) => { for (let i = 0; i < 200; i++) { try { process.kill(pid, 0); } catch { return; } await new Promise((r) => setTimeout(r, 25)); } throw new Error('the engine did not end'); };
const settled = async (dir) => { for (let i = 0; i < 200 && batchOf(dir) && !batchOf(dir).done; i++) await new Promise((r) => setTimeout(r, 25)); };
// Ends the engine at once when the replay has had the answer for position `at`.
const killer = String.raw`
const orig = globalThis.fetch;
const at = String(process.env.REUSE_KILL || '');
globalThis.fetch = async function (url, init) {
  const pos = String(init?.headers?.['x-ledger-replay'] || '').split(':')[2];
  const r = await orig(url, init);
  if (pos !== undefined && pos === at) process.kill(process.pid, 'SIGKILL');
  return r;
};`;

async function copies(t, killAt) {
  const A = await startLedger(env);
  t.after(() => A.stop());
  const B = killAt == null ? await startLedger(env) : await startLedger({ ...env, REUSE_KILL: String(killAt) }, { args: ['--import', 'data:text/javascript,' + encodeURIComponent(killer)] });
  t.after(() => B.stop({ keep: killAt != null }));
  const cash = value(A, "SELECT min(id) FROM accounts WHERE type = 'cash'");
  const bank = value(A, "SELECT min(id) FROM accounts WHERE type = 'checking'");
  const cat = value(A, "SELECT min(id) FROM categories WHERE kind = 'expense'");
  assert.ok(cash && bank && cat);
  const buy = async (L, merchant, account_id = cash) => (await ok(L, 'POST', '/api/transactions', { date: '2026-12-01', category_id: cat, account_id, merchant, amount: 22, force: true })).id;
  return { A, B, buy, bank };
}
async function journalOf(A, n) {
  for (let i = 0; i < 150 && count(A) < n; i++) await new Promise((go) => setTimeout(go, 20));
  assert.equal(count(A), n, 'every change noted before the list is copied');
}

// On A: a purchase made and removed, a bank purchase reusing its number, a cash purchase that stays, the bank purchase
// removed. On B: another purchase already has that number, and the bank account was renamed, so the bank purchase is
// held. Before, the delete followed the first purchase's new number and removed the one that stays.
async function reuse(t, killAt) {
  const { A, B, buy, bank } = await copies(t, killAt);
  const n = await buy(A, 'Reuse temporary');
  assert.equal(await buy(B, 'Reuse unrelated'), n);
  await ok(B, 'PATCH', `/api/accounts/${bank}/name`, { name: 'Reuse bank renamed' });
  await ok(A, 'DELETE', `/api/transactions/${n}`);
  assert.equal(await buy(A, 'Reuse bank entry', bank), n, 'the number is used again');
  assert.equal(await buy(A, 'Reuse keep'), n + 1);
  await ok(A, 'DELETE', `/api/transactions/${n}`);
  await journalOf(A, 5);
  fs.copyFileSync(journal(A), journal(B));
  return { A, B };
}
const after = (B) => ({ unrelated: has(B, 'Reuse unrelated'), keep: has(B, 'Reuse keep'), temporary: has(B, 'Reuse temporary'), bank: has(B, 'Reuse bank entry') });

test('a held second create never inherits the first one\'s number: the later delete leaves the other purchases alone', async (t) => {
  const { B } = await reuse(t);
  const r = await ok(B, 'POST', '/api/local/replay', { since: 0 });
  assert.deepEqual(after(B), { unrelated: 1, keep: 1, temporary: 1, bank: 0 }, JSON.stringify(r));
  // Removals are never made again on another copy: the first purchase is made and both removals are listed; the bank
  // purchase, its account renamed on B, is held.
  assert.deepEqual([r.done, r.failed, r.still?.length], [2, 3, 2], JSON.stringify(r));
});

test('the same, with the engine ended just after the purchase that stays is made, and started again', async (t) => {
  const { B } = await reuse(t, 3);
  await B.call('POST', '/api/local/replay', { since: 0 }).catch(() => null);
  await gone(B.pid);
  const L = await startLedger(env, { dir: B.dir });
  t.after(() => L.stop());
  await settled(L.dir);
  assert.equal(batchOf(L.dir)?.done, true, 'the replay finished after the restart');
  assert.deepEqual(after(L), { unrelated: 1, keep: 1, temporary: 1, bank: 0 });
});

// On A: a shared purchase removed, then a new purchase that reuses its number. B has the shared purchase as it was.
test('a change made before a number is reused names the record that was there before', async (t) => {
  const { A, B, buy } = await copies(t);
  const id = await buy(A, 'Reuse shared');
  await journalOf(A, 1);
  const row = dbRun(A, (d) => d.prepare('SELECT * FROM transactions WHERE id = ?').get(id));
  dbRun(B, (d) => d.prepare(`INSERT INTO transactions (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(() => '?').join(',')})`).run(...Object.values(row)));
  fs.writeFileSync(journal(A), '');
  await ok(A, 'DELETE', `/api/transactions/${id}`);
  assert.equal(await buy(A, 'Reuse replacement'), id);
  await journalOf(A, 2);
  fs.copyFileSync(journal(A), journal(B));
  const r = await ok(B, 'POST', '/api/local/replay', { since: 0 });
  // The removal is held, never sent: the shared purchase stays and is listed to remove again; the new one is made.
  assert.equal(has(B, 'Reuse shared'), 1, JSON.stringify(r));
  assert.equal(r.still?.length, 1, JSON.stringify(r));
  assert.equal(has(B, 'Reuse replacement'), 1);
});
