// The money-critical paths, checked before every deploy and every app build (`npm test`). Each test starts its own
// throwaway Ledger with the sample household (tests/helpers.mjs), so nothing real is touched and tests can't
// disturb each other.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const cents = (x) => Math.round(x * 100);

async function setup(t) {
  const L = await startLedger();
  t.after(() => L.stop());
  const accounts = (await L.call('GET', '/api/accounts')).body;
  const list = accounts.accounts || accounts;
  const byType = (type) => list.find((a) => a.type === type);
  const cats = (await L.call('GET', '/api/categories')).body;
  const catList = Array.isArray(cats) ? cats : cats.categories;
  const expense = catList.filter((c) => c.kind === 'expense');
  return { L, byType, expense, catList };
}

test('a purchase typed on checking lowers the checking estimate by its amount, and removing it puts it back', async (t) => {
  const { L, byType, expense } = await setup(t);
  const before = (await L.call('GET', '/api/cashflow')).body.balance;
  const add = await L.call('POST', '/api/transactions', { date: today(), merchant: 'Test grocer', amount: 42.17, category_id: expense[0].id, account_id: byType('checking').id, force: true });
  assert.equal(add.status, 200, add.text);
  const after = (await L.call('GET', '/api/cashflow')).body.balance;
  assert.equal(cents(before - after), 4217, `checking went from ${before} to ${after}`);
  const id = add.body.id ?? add.body.transaction?.id;
  assert.ok(id, 'the new purchase has an id');
  const del = await L.call('DELETE', `/api/transactions/${id}`);
  assert.equal(del.status, 200, del.text);
  assert.equal(cents((await L.call('GET', '/api/cashflow')).body.balance), cents(before));
});

test('the forecast answers with a balance, a lowest point and its events in date order', async (t) => {
  const { L } = await setup(t);
  const c = (await L.call('GET', '/api/cashflow')).body;
  assert.equal(typeof c.balance, 'number');
  assert.ok(c.lowest && typeof c.lowest === 'object', 'has a lowest point');
  const dates = (c.events || []).map((e) => e.date).filter(Boolean);
  assert.deepEqual(dates, [...dates].sort(), 'events are in date order');
});

test('splitting a purchase leaves the month\'s spending exactly the same', async (t) => {
  const { L, byType, expense } = await setup(t);
  const add = await L.call('POST', '/api/transactions', { date: today(), merchant: 'Split shop', amount: 100, category_id: expense[0].id, account_id: byType('cash').id });
  assert.equal(add.status, 200, add.text);
  const id = add.body.id ?? add.body.transaction?.id;
  const before = (await L.call('GET', '/api/summary')).body.spent;
  const split = await L.call('POST', `/api/transactions/${id}/split`, { parts: [{ amount: 35.5, category_id: expense[1].id }] });
  assert.equal(split.status, 200, split.text);
  assert.equal(cents((await L.call('GET', '/api/summary')).body.spent), cents(before));
  // A split that takes the whole purchase is refused.
  const all = await L.call('POST', `/api/transactions/${id}/split`, { parts: [{ amount: 64.5, category_id: expense[1].id }] });
  assert.equal(all.status, 400);
});

test('importing the same file twice adds nothing the second time', async (t) => {
  const { L } = await setup(t);
  const csv = ['Date,Description,Amount', `${daysAgo(3)},Corner Market,-23.40`, `${daysAgo(2)},Fuel Stop,-41.00`, `${daysAgo(1)},Paycheck,1200.00`].join('\n');
  const first = await L.call('POST', '/api/import', { csv, new_account: { name: 'Test import', type: 'checking' } });
  assert.equal(first.status, 200, first.text);
  assert.equal(first.body.added, 3);
  const accounts = (await L.call('GET', '/api/accounts')).body;
  const acct = (accounts.accounts || accounts).find((a) => a.name === 'Test import');
  const again = await L.call('POST', '/api/import', { csv, account_id: acct.id });
  assert.equal(again.status, 200, again.text);
  assert.equal(again.body.added, 0, 'nothing new the second time');
  assert.equal(again.body.skipped, 3);
});

test('Apple Pay: the same purchase reported twice within moments is kept once; two real purchases minutes apart are both kept', async (t) => {
  const { L, byType } = await setup(t);
  const made = await L.call('POST', '/api/taps', { name: 'Test phone', account_id: byType('credit').id });
  assert.equal(made.status, 200, made.text);
  const key = made.body.key;
  const count = async () => (await L.call('GET', `/api/transactions?q=${encodeURIComponent('Test Cafe')}`)).body;
  const rows = (b) => (Array.isArray(b) ? b : b.transactions || b.rows || []).filter((r) => /Test Cafe/.test(r.merchant)).length;
  const now = Date.now();
  const tap = (at) => L.call('POST', '/api/tap', { key, merchant: 'Test Cafe', amount: '4.75', card: 'Gold card', at });
  assert.equal((await tap(now)).status, 200);
  await tap(now + 30_000);                               // the same purchase, reported again half a minute later
  assert.equal(rows(await count()), 1, 'a repeat within two minutes is the same purchase');
  await tap(now + 20 * 60_000);                          // a second coffee twenty minutes on
  assert.equal(rows(await count()), 2, 'a purchase twenty minutes later is a new one');
});

test('a statement typed in for a month clears that month from the statement reminder', async (t) => {
  const { L, byType } = await setup(t);
  const card = byType('credit');
  const may = `${new Date().getFullYear()}-05-12`;
  const first = await L.call('POST', `/api/debts/${card.id}/statement`, { date: may, balance: '1400', payment: '120', interest: '21' });
  assert.equal(first.status, 200, first.text);
  const due = (first.body.due || []).find((d) => d.id === card.id);
  if (!due || !due.missing.length) return t.skip('no month is due yet this early in the year');
  const month = due.missing[0], date = due.closes[0];
  const next = await L.call('POST', `/api/debts/${card.id}/statement`, { date, balance: '1300', payment: '120', interest: '20' });
  assert.equal(next.status, 200, next.text);
  const still = (next.body.due || []).find((d) => d.id === card.id)?.missing || [];
  assert.ok(!still.includes(month), `${month} should no longer be listed`);
  // Typing the same month again replaces it rather than adding a second statement.
  const again = await L.call('POST', `/api/debts/${card.id}/statement`, { date, balance: '1290' });
  assert.equal(again.body.replaced, true);
  // Figures that can't be right are refused.
  assert.equal((await L.call('POST', `/api/debts/${card.id}/statement`, { date: '2999-01-01', balance: '1' })).status, 400);
  assert.equal((await L.call('POST', `/api/debts/${card.id}/statement`, { date, balance: '-5' })).status, 400);
});
