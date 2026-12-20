// A replay must never change a record that is no longer the one it made: after a restart it compares with the look kept
// as each change was answered, a made record's look covers its children and figures, and a holding's figures are
// compared whatever the edit sends. Made-up Ledgers on this machine only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startLedger } from './helpers.mjs';
import { dbRun, ok, stamped } from './overlaphelp.mjs';

const env = { LEDGER_LOCAL_SECRET: 'q'.repeat(40), LEDGER_REPLAY_NEXT: '1' };
const journal = (L) => path.join(L.dir, 'unsent.jsonl');
const count = (L) => { try { return fs.readFileSync(journal(L), 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };
const one = (L, sql, ...p) => dbRun(L, (d) => { const r = d.prepare(sql).get(...p); return r ? Object.values(r)[0] : undefined; });
const settle = async (L, n) => { for (let i = 0; i < 150 && count(L) < n; i++) await new Promise((go) => setTimeout(go, 20)); assert.equal(count(L), n); };
const gone = async (pid) => { for (let i = 0; i < 200; i++) { try { process.kill(pid, 0); } catch { return; } await new Promise((r) => setTimeout(r, 25)); } throw new Error('the engine did not end'); };
const batchOf = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'unsent.replaying.json'), 'utf8')); } catch { return null; } };
async function two(t) {
  const A = await startLedger(env), B = await startLedger(env);
  t.after(async () => { await A.stop(); await B.stop(); });
  return { A, B };
}
const replay = async (A, B, n) => { await settle(A, n); fs.copyFileSync(journal(A), journal(B)); return ok(B, 'POST', '/api/local/replay', { since: 0 }); };

test('RP-4: a removal with no record named (a saved key cleared) is held; the key saved on the other device stays', async (t) => {
  const { A, B } = await two(t);
  await ok(A, 'DELETE', '/api/home-value/key');
  await ok(B, 'PUT', '/api/home-value/key', { key: 'made-up-newer-key-on-b' });
  await settle(B, 1);
  const r = await replay(A, B, 1);
  assert.equal(r.failed, 1, JSON.stringify(r));
  assert.equal(one(B, "SELECT value FROM settings WHERE key = 'rentcast_key'"), 'made-up-newer-key-on-b');
});

test('RP-5: a holding edit that sends no shares does not wipe the shares corrected on the other device', async (t) => {
  const { A, B } = await two(t);
  const inv = one(A, "SELECT min(id) FROM accounts WHERE type = 'investment'");
  const h = (await ok(A, 'POST', `/api/investments/${inv}/holdings`, { name: 'RP fund', value: 1000, shares: 10 })).id;
  await settle(A, 1);
  const row = dbRun(A, (d) => ({ ...d.prepare('SELECT * FROM holdings WHERE id = ?').get(h) }));
  dbRun(B, (d) => d.prepare(`INSERT INTO holdings (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(() => '?').join(',')})`).run(...Object.values(row)));
  fs.writeFileSync(journal(A), '');
  await ok(A, 'PATCH', `/api/holdings/${h}`, { name: 'RP fund renamed', value: 1000 });
  await ok(B, 'PATCH', `/api/holdings/${h}`, { name: 'RP fund', value: 1500, shares: 15 });
  await settle(B, 1);
  const r = await replay(A, B, 1);
  assert.equal(r.failed, 1, JSON.stringify(r));
  assert.deepEqual([one(B, 'SELECT shares FROM holdings WHERE id = ?', h), one(B, 'SELECT value FROM holdings WHERE id = ?', h)], [15, 1500]);
});

// Ends the engine at once once the replay has the answer for position 0.
const killer = String.raw`
const orig = globalThis.fetch;
globalThis.fetch = async function (url, init) {
  const r = await orig(url, init);
  if (process.env.RP_KILL && String(init?.headers?.['x-ledger-replay'] || '').split(':')[2] === '0') process.kill(process.pid, 'SIGKILL');
  return r;
};`;
test('RP-1: after a restart, a purchase the replay made and something else then replaced is not changed by the rest of the batch', async (t) => {
  const L = await startLedger({ ...env, RP_KILL: '1' }, { args: ['--import', 'data:text/javascript,' + encodeURIComponent(killer)] });
  t.after(() => L.stop({ keep: true }));
  const { dir } = L;
  const { cat, acct, n } = dbRun(L, (d) => ({ cat: d.prepare("SELECT min(id) n FROM categories WHERE kind = 'expense'").get().n, acct: d.prepare("SELECT min(id) n FROM accounts WHERE type = 'checking'").get().n, n: d.prepare('SELECT max(id) n FROM transactions').get().n }));
  fs.writeFileSync(journal(L), stamped(dir, [
    { t: 1, m: 'POST', p: '/transactions', id: n + 1, b: { merchant: 'RP made', date: '2026-12-01', amount: 15, category_id: cat, account_id: acct } },
    { t: 2, m: 'PATCH', p: `/transactions/${n + 1}`, b: { notes: 'RP note' } },
  ]).map((x) => JSON.stringify(x) + '\n').join(''));
  await L.call('POST', '/api/local/replay', { since: 0 }).catch(() => null);
  await gone(L.pid);
  // While the engine is down, the purchase it made is replaced by a different one under the same number.
  const made = dbRun({ dir }, (d) => d.prepare("SELECT id FROM transactions WHERE merchant = 'RP made'").get().id);
  dbRun({ dir }, (d) => d.prepare("UPDATE transactions SET merchant = 'RP someone else', amount = -77 WHERE id = ?").run(made));
  const L2 = await startLedger(env, { dir });
  t.after(() => L2.stop());
  for (let i = 0; i < 200 && !batchOf(dir)?.done; i++) await new Promise((go) => setTimeout(go, 25));
  assert.equal(batchOf(dir)?.done, true);
  assert.equal(one(L2, 'SELECT notes FROM transactions WHERE id = ?', made), '', 'the replacement is left alone');
});

// Inside the engine: while the replay sends position 1, the holding it made at position 0 has its shares corrected.
// Changes the purchase the replay made at position 0 just before position 1 is sent: a correction made meanwhile.
const corrector = String.raw`
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
const orig = globalThis.fetch;
globalThis.fetch = async function (url, init) {
  if (String(init?.headers?.['x-ledger-replay'] || '').split(':')[2] === '1') { const d = new DatabaseSync(path.join(process.env.LEDGER_DATA_DIR, 'ledger.db')); try { d.prepare("UPDATE transactions SET amount = -77 WHERE merchant = 'RP2 made'").run(); } finally { d.close(); } }
  return orig(url, init);
};`;
test('RP-2: a purchase the replay made, its amount corrected meanwhile: an older edit to it is held', async (t) => {
  const L = await startLedger(env, { args: ['--import', 'data:text/javascript,' + encodeURIComponent(corrector)] });
  t.after(() => L.stop());
  const { cat, acct, n } = dbRun(L, (d) => ({ cat: d.prepare("SELECT min(id) n FROM categories WHERE kind = 'expense'").get().n, acct: d.prepare("SELECT min(id) n FROM accounts WHERE type = 'cash'").get().n, n: d.prepare('SELECT COALESCE(max(id), 0) n FROM transactions').get().n }));
  fs.writeFileSync(journal(L), stamped(L.dir, [
    { t: 1, m: 'POST', p: '/transactions', id: n + 1, b: { merchant: 'RP2 made', date: '2026-12-01', amount: 10, category_id: cat, account_id: acct } },
    { t: 2, m: 'POST', p: '/transactions', id: n + 2, b: { merchant: 'RP2 between', date: '2026-12-01', amount: 1, category_id: cat, account_id: acct } },
    { t: 3, m: 'PATCH', p: `/transactions/${n + 1}`, b: { amount: 12 } },
  ]).map((x) => JSON.stringify(x) + '\n').join(''));
  const r = await ok(L, 'POST', '/api/local/replay', { since: 0 });
  assert.deepEqual([r.done, r.failed], [2, 1], JSON.stringify(r));
  assert.equal(one(L, "SELECT amount FROM transactions WHERE merchant = 'RP2 made'"), -77, 'the correction stays');
});

// Lasting ids, step 2: the check that a record the replay made is still as it left it, and the write, happen as one
// (the commit witness), so a record replaced in between by one that looks the same is held.
test('ids step 2 acceptance: a twin swapped in between the check and the write is held', { todo: 'lasting ids step 2, the commit witness' }, () => {});
