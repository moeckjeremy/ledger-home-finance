// A change made again on another device's newer Ledger goes only to a record still as the person saw it
// (server/localmark.js, `seen`): untouched there, it goes through; changed or removed there, or its number now another
// record's, it is held and named. Two throwaway Ledgers from the same sample, as two devices sharing one Ledger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sample, ok, dbRun } from './overlaphelp.mjs';

const local = { LEDGER_LOCAL_SECRET: 's'.repeat(40), LEDGER_REPLAY_NEXT: '1' };
const journal = (L) => path.join(L.dir, 'unsent.jsonl');
const notes = (L) => fs.readFileSync(journal(L), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x));
const v = (L, sql, ...p) => dbRun(L, (d) => Object.values(d.prepare(sql).get(...p) || {})[0]);
async function pair(t) {
  const A = await sample(t, local), B = await sample(t, local);
  return { A, B, start: () => { fs.writeFileSync(journal(A), ''); fs.writeFileSync(journal(B), ''); },
    // A change's note is written just after its answer goes out: a moment for the last one, as tests/holdrule does.
    merge: async () => { await new Promise((go) => setTimeout(go, 200)); fs.writeFileSync(journal(B), notes(A).map((x) => JSON.stringify(x) + '\n').join('')); return ok(B, 'POST', '/api/local/replay', { since: 0 }); } };
}
const shared = (L) => v(L, "SELECT min(id) FROM transactions WHERE pair IS NULL AND split_of IS NULL");

test('a purchase untouched on the other device takes the change', async (t) => {
  const { A, B, start, merge } = await pair(t);
  const id = shared(A); start();
  await ok(A, 'PATCH', `/api/transactions/${id}`, { notes: 'SG kept' });
  const out = await merge();
  assert.equal(out.failed, 0, JSON.stringify(out));
  assert.equal(v(B, 'SELECT notes FROM transactions WHERE id = ?', id), 'SG kept');
});

test('a purchase changed on the other device holds the change, and names it', async (t) => {
  const { A, B, start, merge } = await pair(t);
  const id = shared(A); const name = v(A, 'SELECT merchant FROM transactions WHERE id = ?', id); start();
  await ok(B, 'PATCH', `/api/transactions/${id}`, { notes: 'SG theirs' });
  await ok(A, 'PATCH', `/api/transactions/${id}`, { notes: 'SG mine' });
  const out = await merge();
  assert.equal(out.failed, 1, JSON.stringify(out));
  assert.equal(v(B, 'SELECT notes FROM transactions WHERE id = ?', id), 'SG theirs');
  assert.ok(out.what.some((w) => w.includes(name)), JSON.stringify(out));
});

test('a purchase removed on the other device and its number taken by a new one: held', async (t) => {
  const { A, B, start, merge } = await pair(t);
  const acct = v(A, "SELECT min(id) FROM accounts WHERE type = 'checking'"), cat = v(A, "SELECT min(id) FROM categories WHERE kind = 'expense'");
  const { id } = await ok(A, 'POST', '/api/transactions', { merchant: 'SG Old', date: '2026-12-01', amount: 9, category_id: cat, account_id: acct });
  assert.equal((await ok(B, 'POST', '/api/transactions', { merchant: 'SG Old', date: '2026-12-01', amount: 9, category_id: cat, account_id: acct })).id, id);
  start();
  await ok(B, 'DELETE', `/api/transactions/${id}`);
  assert.equal((await ok(B, 'POST', '/api/transactions', { merchant: 'SG New', date: '2026-12-02', amount: 4, category_id: cat, account_id: acct })).id, id);
  await ok(A, 'PATCH', `/api/transactions/${id}`, { notes: 'SG mine' });
  const out = await merge();
  assert.equal(out.failed, 1, JSON.stringify(out));
  assert.equal(v(B, 'SELECT notes FROM transactions WHERE id = ?', id), '');
});

// Goals and categories are not made again by itself (server/replayroutes.js, REPLAY): every change to them is held
// and named, untouched or not, and the other device keeps its own.
test('a savings goal: every change held and named, the other device\'s goals untouched', async (t) => {
  const { A, B, start, merge } = await pair(t);
  for (const L of [A, B]) await ok(L, 'POST', '/api/goals', { name: 'SG Trip', target: 500 });
  for (const L of [A, B]) await ok(L, 'POST', '/api/goals', { name: 'SG Car', target: 900 });
  const trip = v(A, "SELECT id FROM goals WHERE name = 'SG Trip'"), car = v(A, "SELECT id FROM goals WHERE name = 'SG Car'");
  start();
  await ok(B, 'PATCH', `/api/goals/${car}`, { name: 'SG Truck', target: 900 });
  await ok(A, 'PATCH', `/api/goals/${trip}`, { name: 'SG Trip', target: 600 });
  await ok(A, 'PATCH', `/api/goals/${car}`, { name: 'SG Car', target: 1200 });
  const out = await merge();
  assert.deepEqual([out.done, out.failed], [0, 2], JSON.stringify(out));
  assert.equal(v(B, 'SELECT target FROM goals WHERE id = ?', trip), 500);
  assert.equal(v(B, 'SELECT target FROM goals WHERE id = ?', car), 900);
  assert.ok(out.what.some((w) => w.includes('SG Car')), JSON.stringify(out));
});

test('a category: every change held, the other device\'s budgets untouched', async (t) => {
  const { A, B, start, merge } = await pair(t);
  const [c1, c2] = dbRun(A, (d) => d.prepare("SELECT id FROM categories WHERE kind = 'expense' ORDER BY id LIMIT 2").all().map((r) => r.id));
  start();
  await ok(B, 'PATCH', `/api/categories/${c2}`, { budget: 77 });
  await ok(A, 'PATCH', `/api/categories/${c1}`, { budget: 55 });
  await ok(A, 'PATCH', `/api/categories/${c2}`, { budget: 66 });
  const out = await merge();
  assert.deepEqual([out.done, out.failed], [0, 2], JSON.stringify(out));
  assert.notEqual(v(B, 'SELECT budget FROM categories WHERE id = ?', c1), 55);
  assert.equal(v(B, 'SELECT budget FROM categories WHERE id = ?', c2), 77);
});

test('two changes in a row to one record on this device both go through', async (t) => {
  const { A, B, start, merge } = await pair(t);
  const id = shared(A); start();
  await ok(A, 'PATCH', `/api/transactions/${id}`, { notes: 'SG one' });
  await ok(A, 'PATCH', `/api/transactions/${id}`, { notes: 'SG two' });
  const out = await merge();
  assert.equal(out.failed, 0, JSON.stringify(out));
  assert.equal(v(B, 'SELECT notes FROM transactions WHERE id = ?', id), 'SG two');
});
