// The confirmation after + Add (the designer's UX audit, 2026-12-12): the add route says what the purchase's category
// has left this budget month, from the same figures as the Budgets page, and nothing when there is nothing true to
// say. Sample names only; runs on a pretend day so the budget month is fixed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');

async function setup(t) {
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: '2027-03-11T12:00:00', NODE_OPTIONS: `--import ${pretend}` });
  t.after(() => L.stop());
  const a = (await L.call('GET', '/api/accounts')).body;
  const accounts = a.accounts || a;
  const checking = accounts.find((x) => x.type === 'checking');
  const c = (await L.call('GET', '/api/categories')).body;
  const cats = Array.isArray(c) ? c : c.categories;
  const sql = (q, ...args) => { const d = new DatabaseSync(path.join(L.dir, 'ledger.db')); try { return d.prepare(q)[/^\s*select/i.test(q) ? 'all' : 'run'](...args); } finally { d.close(); } };
  const add = async (body) => { const r = await L.call('POST', '/api/transactions', { date: '2027-03-10', merchant: 'Sample Shop', amount: 10, account_id: checking.id, direction: 'out', force: true, ...body }); assert.equal(r.status, 200, r.text); return r.body; };
  const cat = (name) => cats.find((x) => x.name === name);
  return { L, checking, cats, cat, sql, add };
}

test('spending in a budgeted category says what is left, the same figure as the Budgets page, and over shows as negative', async (t) => {
  const { L, cat, add } = await setup(t);
  const g = cat('Groceries');
  const spent = (await L.call('GET', '/api/summary')).body.categories.find((x) => x.id === g.id).spent;
  await L.call('PATCH', `/api/categories/${g.id}`, { budget: Math.ceil(spent) + 50 });   // room left, whatever the sample spent
  const first = await add({ category_id: g.id, amount: 42.5 });
  const page = (await L.call('GET', '/api/summary')).body.categories.find((x) => x.id === g.id);
  assert.equal(first.budget.category, 'Groceries');
  assert.ok(first.budget.left > 0);
  assert.equal(first.budget.left, Math.round((page.budget - page.spent) * 100) / 100, 'matches the Budgets page');
  const over = await add({ category_id: g.id, amount: Math.round((first.budget.left + 12) * 100) / 100 });
  assert.equal(over.budget.left, -12, 'twelve over');
});

test('nothing after the dot: money in, a transfer, a category with no budget, an earlier month, an account left out', async (t) => {
  const { L, checking, cats, cat, add } = await setup(t);
  const g = cat('Groceries');
  await L.call('PATCH', `/api/categories/${g.id}`, { budget: 100 });
  assert.equal((await add({ category_id: g.id, direction: 'in' })).budget, null, 'money in');
  const transfer = cats.find((x) => x.kind === 'transfer');
  assert.equal((await add({ category_id: transfer.id })).budget, null, 'a transfer');
  const none = cats.find((x) => x.kind === 'expense' && x.name !== 'Other' && x.id !== g.id);
  await L.call('PATCH', `/api/categories/${none.id}`, { budget: 0 });
  assert.equal((await add({ category_id: none.id })).budget, null, 'no budget');
  assert.equal((await add({ category_id: g.id, date: '2027-01-15' })).budget, null, 'an earlier budget month');
  assert.equal((await L.call('PATCH', `/api/accounts/${checking.id}/budget`, { out: true })).status, 200);
  assert.equal((await add({ category_id: g.id })).budget, null, 'an account left out of the budget');
});

test('a purchase filed in Other says it has no category yet', async (t) => {
  const { cat, add } = await setup(t);
  assert.deepEqual((await add({ category_id: cat('Other').id })).budget, { other: true });
});

test('a failure working out the figure never fails the add: the purchase is saved once, the answer is 200 with no figure, and the error log has it', async (t) => {
  const { L, cat, sql, add } = await setup(t);
  const g = cat('Groceries');
  await L.call('PATCH', `/api/categories/${g.id}`, { budget: 10000 });
  sql('DROP TABLE budget_plan');   // the Budgets figures read it first (applyDuePlans); the add itself never does
  const before = sql("SELECT COUNT(*) n FROM transactions WHERE merchant = 'Sample Broken Shop'")[0].n;
  const r = await add({ category_id: g.id, merchant: 'Sample Broken Shop' });
  assert.ok(r.id > 0);
  assert.equal(r.budget, null);
  assert.equal(sql("SELECT COUNT(*) n FROM transactions WHERE merchant = 'Sample Broken Shop'")[0].n, before + 1, 'saved once');
  assert.equal(sql("SELECT COUNT(*) n FROM error_log WHERE where_ LIKE '%budget left%'")[0].n, 1, 'noted in the error log');
});

test('straight after the add, a purchase still waiting for the bank is already in the figure, as on Budgets', async (t) => {
  const { L, cat, add } = await setup(t);
  const g = cat('Groceries');
  const spent = (await L.call('GET', '/api/summary')).body.categories.find((x) => x.id === g.id).spent;
  await L.call('PATCH', `/api/categories/${g.id}`, { budget: Math.ceil(spent) + 500 });
  const r = await add({ category_id: g.id, amount: 77 });
  assert.equal(r.waiting, true, 'a typed purchase on a bank account waits for the bank');
  const page = (await L.call('GET', '/api/summary')).body.categories.find((x) => x.id === g.id);
  assert.equal(r.budget.left, Math.round((page.budget - page.spent) * 100) / 100);
  assert.equal(Math.round((page.spent - spent) * 100) / 100, 77, 'counted on Budgets too');
});

const fmt = { cents: (n) => `$${n.toFixed(2)}`, money: (n) => `$${Math.round(n)}` };
const { addedToast } = await import('../src/addedToast.ts');
const base = { name: 'Sample Market', amount: 42.5, into: false, waiting: false };
const with_ = (left, paycheck = false) => addedToast({ ...base, budget: { category: 'Groceries', left } }, paycheck, fmt);

test('the words: to the cent for the purchase, whole dollars left, amber only from a dollar over (the figure the person reads)', () => {
  assert.deepEqual(with_(118), { text: 'Added $42.50 at Sample Market', note: 'Groceries has $118 left', after: undefined });
  assert.deepEqual(with_(-12), { text: 'Added $42.50 at Sample Market', note: 'Groceries is $12 over', warn: true, after: undefined });
  assert.equal(with_(-0.4).note, 'Groceries is used up', '40 cents over reads as used up');
  assert.equal(with_(-0.4).warn, undefined, 'and is not amber');
  assert.equal(with_(0.4).note, 'Groceries is used up');
  assert.equal(with_(0.6).note, 'Groceries has $1 left');
  assert.equal(with_(0, true).note, 'Groceries is used up this month');
  assert.equal(with_(-0.5).note, 'Groceries is used up', 'rounds to -0, not a dollar over');
  assert.equal(with_(-0.6).note, 'Groceries is $1 over', 'a dollar shown is over');
  assert.equal(with_(-0.6).warn, true);
});

test('the words: By paycheck, Other, money in, no budget, and the bank sentence', () => {
  assert.equal(with_(118, true).note, 'Groceries has $118 left this month');
  assert.equal(with_(-12, true).note, 'Groceries is $12 over this month');
  assert.equal(addedToast({ ...base, budget: { other: true } }, false, fmt).note, 'no category yet');
  const paid = addedToast({ ...base, name: 'Paycheck', amount: 500, into: true, budget: null }, false, fmt);
  assert.deepEqual(paid, { text: 'Added $500.00 from Paycheck', after: undefined });
  assert.equal(addedToast({ ...base, budget: null }, false, fmt).note, undefined);
  assert.equal(addedToast({ ...base, waiting: true, budget: null }, false, fmt).after, "The bank's entry will replace this when it arrives.");
});

test('the page shows it: the note after a dot, amber when over, a full stop before the bank sentence', () => {
  const page = fs.readFileSync(path.join(root, 'src', 'pages', 'Transactions.tsx'), 'utf8');
  assert.match(page, /setToast\(addedToast\(a, paycheck, \{ cents, money \}\)\)/);
  assert.match(page, /className=\{toast\.warn \? 'warn' : undefined\}/);
  assert.match(page, /\{toast\.after && <>\. \{toast\.after\}<\/>\}/);
  const css = fs.readFileSync(path.join(root, 'src', 'styles.css'), 'utf8');
  assert.match(css, /\.toast \.warn \{ color: color-mix\(in srgb, var\(--warn\) 58%, var\(--bg\)\);/, 'amber readable on the inverted box');
});
