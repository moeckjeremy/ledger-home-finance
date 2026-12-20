// A replayed delete goes through only when what it removes is exactly as the person saw it (server/localmark.js,
// resolve): the record on every field compared, and what goes with it compared itself (a purchase's receipt, an
// account's statement checks, a tax document's file by its bytes). Anything else is held and named; a delete with no
// mark of what was seen is held too. Made-up Ledgers on this machine only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startLedger } from './helpers.mjs';
import { dbRun, ok, set, stamped } from './overlaphelp.mjs';

const env = { LEDGER_LOCAL_SECRET: 'd'.repeat(40) };
const journal = (L) => path.join(L.dir, 'unsent.jsonl');
const count = (L) => { try { return fs.readFileSync(journal(L), 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };
const one = (L, sql, ...p) => dbRun(L, (d) => { const r = d.prepare(sql).get(...p); return r ? Object.values(r)[0] : undefined; });
const put = (L, sql, ...p) => dbRun(L, (d) => d.prepare(sql).run(...p));

// Two copies with the same purchase (`pid`), the same receipt on it, the same statement check and tax document.
async function copies(t) {
  const A = await startLedger(env), B = await startLedger(env);
  t.after(async () => { await A.stop(); await B.stop(); });
  const acct = one(A, "SELECT min(id) FROM accounts WHERE type = 'checking'"), cat = one(A, "SELECT min(id) FROM categories WHERE kind = 'expense'");
  const pid = (await ok(A, 'POST', '/api/transactions', { date: '2026-12-01', merchant: 'Shared by hand', amount: 9, category_id: cat, account_id: acct, force: true })).id;
  const row = dbRun(A, (d) => ({ ...d.prepare('SELECT * FROM transactions WHERE id = ?').get(pid) }));
  put(B, `INSERT INTO transactions (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(() => '?').join(',')})`, ...Object.values(row));
  for (let i = 0; i < 150 && count(A) < 1; i++) await new Promise((go) => setTimeout(go, 20));
  fs.writeFileSync(journal(A), '');
  for (const L of [A, B]) {
    set(L, { taxdocs_on: '1' });
    put(L, 'INSERT OR REPLACE INTO receipts (transaction_id, image, type, at) VALUES (?, ?, ?, ?)', pid, Buffer.from('receipt as both saw it'), 'image/jpeg', 1000);
    put(L, 'INSERT OR REPLACE INTO statement_checks (account_id, start, end, opening, closing, gap, created) VALUES (?, ?, ?, ?, ?, ?, ?)', acct, '2026-11-01', '2026-11-30', 100, 200, 0, 1000);
    put(L, 'INSERT OR REPLACE INTO tax_docs (id, year, name, type, data, size, at) VALUES (?, ?, ?, ?, ?, ?, ?)', 1, 2026, 'W-2.pdf', 'application/pdf', Buffer.from('aaaaaaaa'), 8, 1000);
  }
  assert.equal(one(B, 'SELECT count(*) FROM transactions WHERE id = ?', pid), 1, 'the purchase is on both');
  return { A, B, pid, acct };
}
async function replayOn(A, B, n) {
  for (let i = 0; i < 150 && count(A) < n; i++) await new Promise((go) => setTimeout(go, 20));
  assert.equal(count(A), n);
  fs.copyFileSync(journal(A), journal(B));
  return ok(B, 'POST', '/api/local/replay', { since: 0 });
}

test('a receipt replaced on the other device is not removed by a delete that saw the one before; the same receipt is', async (t) => {
  const { A, B, pid } = await copies(t);
  await ok(A, 'DELETE', `/api/transactions/${pid}/receipt`);
  put(B, 'UPDATE receipts SET image = ? WHERE transaction_id = ?', Buffer.from('a corrected scan, same type'), pid);
  const r = await replayOn(A, B, 1);
  assert.equal(r.failed, 1, JSON.stringify(r));
  assert.equal(Buffer.from(one(B, 'SELECT image FROM receipts WHERE transaction_id = ?', pid)).toString(), 'a corrected scan, same type');
  // Unchanged there too: removals are never made again on another copy, so the receipt stays and is listed.
  const C = await startLedger(env); t.after(() => C.stop());
  const row = dbRun(B, (d) => ({ ...d.prepare('SELECT * FROM transactions WHERE id = ?').get(pid) }));
  put(C, `INSERT INTO transactions (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(() => '?').join(',')})`, ...Object.values(row));
  put(C, 'INSERT OR REPLACE INTO receipts (transaction_id, image, type, at) VALUES (?, ?, ?, ?)', pid, Buffer.from('receipt as both saw it'), 'image/jpeg', 1000);
  fs.copyFileSync(journal(A), journal(C));
  const rc = await ok(C, 'POST', '/api/local/replay', { since: 0 });
  assert.deepEqual([rc.failed, rc.still?.length], [1, 1], JSON.stringify(rc));
  assert.equal(one(C, 'SELECT count(*) FROM receipts WHERE transaction_id = ?', pid), 1);
});

test('removing a purchase is held when its receipt changed on the other device', async (t) => {
  const { A, B, pid } = await copies(t);
  await ok(A, 'DELETE', `/api/transactions/${pid}`);
  put(B, 'UPDATE receipts SET at = 2000 WHERE transaction_id = ?', pid);
  const r = await replayOn(A, B, 1);
  assert.equal(r.failed, 1, JSON.stringify(r));
  assert.equal(one(B, 'SELECT count(*) FROM transactions WHERE id = ?', pid), 1);
});

test('a statement check made again on the other device is not cleared by a delete that saw the one before', async (t) => {
  const { A, B, acct } = await copies(t);
  await ok(A, 'DELETE', `/api/accounts/${acct}/statement`);
  put(B, 'UPDATE statement_checks SET closing = 250, created = 2000 WHERE account_id = ?', acct);
  const r = await replayOn(A, B, 1);
  assert.equal(r.failed, 1, JSON.stringify(r));
  assert.equal(one(B, 'SELECT closing FROM statement_checks WHERE account_id = ?', acct), 250);
});

test('a different tax document of the same year, name, type and size is not removed in the first one\'s place', async (t) => {
  const { A, B } = await copies(t);
  await ok(A, 'DELETE', '/api/tax/docs/1');
  put(B, 'UPDATE tax_docs SET data = ? WHERE id = 1', Buffer.from('bbbbbbbb'));
  const r = await replayOn(A, B, 1);
  assert.equal(r.failed, 1, JSON.stringify(r));
  assert.equal(Buffer.from(one(B, 'SELECT data FROM tax_docs WHERE id = 1')).toString(), 'bbbbbbbb');
});

test('a delete with no mark of what was seen is held; the purchase stays', async (t) => {
  const L = await startLedger(env); t.after(() => L.stop());
  const acct = one(L, "SELECT min(id) FROM accounts WHERE type = 'checking'"), cat = one(L, "SELECT min(id) FROM categories WHERE kind = 'expense'");
  const pid = (await ok(L, 'POST', '/api/transactions', { date: '2026-12-01', merchant: 'Added by hand', amount: 9, category_id: cat, account_id: acct, force: true })).id;
  for (let i = 0; i < 150 && count(L) < 1; i++) await new Promise((go) => setTimeout(go, 20));
  fs.writeFileSync(journal(L), stamped(L.dir, [{ t: 1, m: 'DELETE', p: `/transactions/${pid}` }]).map((e) => JSON.stringify(e) + '\n').join(''));
  const r = await ok(L, 'POST', '/api/local/replay', { since: 0 });
  assert.equal(r.failed, 1, JSON.stringify(r));
  assert.equal(one(L, 'SELECT count(*) FROM transactions WHERE id = ?', pid), 1);
  // Named apart: the thing is still here, so the page never asks for it to be entered again.
  assert.deepEqual(r.what, [], JSON.stringify(r));
  assert.equal(r.still?.length, 1, JSON.stringify(r));
  assert.match(r.still[0], /removed/);
});

test('a purchase removed on one device and as it was on the other stays, listed to remove again', async (t) => {
  const { A, B, pid } = await copies(t);
  await ok(A, 'DELETE', `/api/transactions/${pid}`);
  const r = await replayOn(A, B, 1);
  assert.deepEqual([r.failed, r.what.length, r.still?.length], [1, 0, 1], JSON.stringify(r));
  assert.match(r.still[0], /removed/);
  assert.equal(one(B, 'SELECT count(*) FROM transactions WHERE id = ?', pid), 1);
});
