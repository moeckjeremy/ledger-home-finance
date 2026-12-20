// An edit that is turned down changes nothing: every part of it is checked before any part is written
// (PATCH /api/transactions/:id). Throwaway Ledger only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';
import { dbRun } from './overlaphelp.mjs';

test('a refused edit leaves the purchase exactly as it was', async (t) => {
  const L = await startLedger(); t.after(() => L.stop());
  const made = await L.call('POST', '/api/transactions', { date: '2026-11-17', merchant: 'Kept as is', account_id: 1, category_id: 1, amount: 50, force: true });
  assert.equal(made.status, 200);
  const row = () => dbRun(L, (d) => ({ ...d.prepare('SELECT merchant, amount, date, notes, account_id FROM transactions WHERE id = ?').get(made.body.id) }));
  const was = row();
  const bad = await L.call('PATCH', `/api/transactions/${made.body.id}`, { notes: 'must not stay', amount: -5 });
  assert.equal(bad.status, 400);
  assert.deepEqual(row(), was, 'a refused amount: the notes sent with it are not kept');
  const card = dbRun(L, (d) => d.prepare("SELECT id FROM accounts WHERE type IN ('property', 'insurance', 'auto', 'mortgage', 'loan') LIMIT 1").get()?.id ?? 99999);
  const moved = await L.call('PATCH', `/api/transactions/${made.body.id}`, { merchant: 'Renamed', amount: 70, account_id: card });
  assert.equal(moved.status, 400);
  assert.deepEqual(row(), was, 'a refused account: the name and amount sent with it are not kept');
  const good = await L.call('PATCH', `/api/transactions/${made.body.id}`, { notes: 'kept', amount: 60 });
  assert.equal(good.status, 200);
  assert.deepEqual(row(), { ...was, notes: 'kept', amount: -60 }, 'an edit that is fine is made whole');
});

// The other edit routes: one refused edit each, which must leave the record exactly as it was, then one that is fine.
test('the other edit routes: a refused edit leaves accounts, categories, bills, goals and next month\'s plan as they were', async (t) => {
  const L = await startLedger(); t.after(() => L.stop());
  const get = (sql, ...p) => dbRun(L, (d) => { const r = d.prepare(sql).get(...p); return r ? { ...r } : r; });
  // A debt that is not a card: "paid in full" is refused, so the extra payment sent with it is not kept either.
  const loan = dbRun(L, (d) => Number(d.prepare("INSERT INTO accounts (name, institution, type, balance, manual) VALUES ('Sweep loan', 'Made up', 'loan', -5000, 1)").run().lastInsertRowid));
  const acct = () => get('SELECT extra_monthly, paid_full, min_only, forgive_count, apr FROM accounts WHERE id = ?', loan);
  let was = acct();
  assert.equal((await L.call('PATCH', `/api/accounts/${loan}`, { extra_monthly: 75, min_only: true, paid_full: true })).status, 400);
  assert.deepEqual(acct(), was, 'refused "paid in full": the extra payment and "minimum only" are not kept');
  assert.equal((await L.call('PATCH', `/api/accounts/${loan}`, { extra_monthly: 75, apr: 4, forgive_count: 9999 })).status, 400);
  assert.deepEqual(acct(), was, 'refused payment count: nothing sent with it is kept');
  assert.equal((await L.call('PATCH', `/api/accounts/${loan}`, { extra_monthly: 75, forgive_count: 12 })).status, 200);
  assert.deepEqual([acct().extra_monthly, acct().forgive_count], [75, 12]);

  // A category: an empty icon is refused, so the new name sent with it is not kept.
  const cat = dbRun(L, (d) => d.prepare("SELECT id FROM categories WHERE kind = 'expense' AND key IS NULL AND name NOT IN ('Other') ORDER BY id LIMIT 1").get().id);
  const category = () => get('SELECT name, icon FROM categories WHERE id = ?', cat);
  was = category();
  assert.equal((await L.call('PATCH', `/api/categories/${cat}`, { name: 'Sweep renamed', icon: '   ' })).status, 400);
  assert.deepEqual(category(), was, 'refused icon: the name is not kept');
  assert.equal((await L.call('PATCH', `/api/categories/${cat}`, { name: 'Sweep renamed' })).status, 200);
  assert.equal(category().name, 'Sweep renamed');

  // A bill: a refused amount keeps the name and day sent with it out.
  const bill = (await L.call('POST', '/api/recurrings', { name: 'Sweep bill', amount: 40, day: 5, category_id: cat })).body;
  const bid = bill.id ?? dbRun(L, (d) => d.prepare("SELECT id FROM recurrings WHERE name = 'Sweep bill'").get().id);
  const billRow = () => get('SELECT name, amount, day FROM recurrings WHERE id = ?', bid);
  was = billRow();
  assert.equal((await L.call('PATCH', `/api/recurrings/${bid}`, { name: 'Sweep changed', day: 9, amount: -1 })).status, 400);
  assert.deepEqual(billRow(), was, 'a refused bill edit changes nothing');

  // A goal: a refused target keeps the new name out.
  const made = await L.call('POST', '/api/goals', { name: 'Sweep goal', target: 500 });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const gid = dbRun(L, (d) => d.prepare("SELECT id FROM goals WHERE name = 'Sweep goal'").get().id);
  const goal = () => get('SELECT name, target FROM goals WHERE id = ?', gid);
  was = goal();
  assert.equal((await L.call('PATCH', `/api/goals/${gid}`, { name: 'Sweep goal changed', target: -3 })).status, 400);
  assert.deepEqual(goal(), was, 'a refused goal edit changes nothing');

  // Next month's plan: a refused amount writes no row.
  const rows = () => dbRun(L, (d) => d.prepare('SELECT count(*) n FROM budget_plan').get().n);
  const before = rows();
  const now = new Date(), next = `${now.getFullYear() + (now.getMonth() === 11 ? 1 : 0)}-${String((now.getMonth() + 1) % 12 + 1).padStart(2, '0')}`;
  assert.equal((await L.call('PUT', '/api/budget-plan', { month: next, category_id: cat, amount: -10 })).status, 400);
  assert.equal(rows(), before, 'a refused plan amount writes nothing');
});
