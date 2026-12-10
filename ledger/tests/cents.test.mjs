// Money is stored as floating point (REAL) and summed in SQL and JavaScript. These tests check that nothing drifts
// by a cent where it matters: many awkward amounts added together, a split's parts against the whole, and the
// forecast's running balance against the same sum done in whole cents (2026-12-06, the strengthening review; his
// "Sure, we can do that"; no rewrite to integer cents).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const cents = (x) => Math.round(x * 100);
const isCents = (x) => Math.abs(x * 100 - Math.round(x * 100)) < 1e-6;

// Amounts chosen to be awkward in binary (0.1, 0.2, 0.7, x.x5) plus a seeded spread, so a failure repeats.
function amounts(n) {
  const fixed = [0.1, 0.2, 0.3, 0.7, 1.15, 2.675, 10.05, 19.99, 33.33, 0.01, 1234.56, 99.95];
  let seed = 20261206;
  const next = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const out = fixed.map((a) => Math.round(a * 100) / 100);
  while (out.length < n) out.push(Math.round(next() * 25000) / 100 || 0.01);
  return out;
}

async function setup(t) {
  const L = await startLedger();
  t.after(() => L.stop());
  const accounts = (await L.call('GET', '/api/accounts')).body;
  const list = accounts.accounts || accounts;
  const cats = (await L.call('GET', '/api/categories')).body;
  const expense = (Array.isArray(cats) ? cats : cats.categories).filter((c) => c.kind === 'expense');
  return { L, checking: list.find((a) => a.type === 'checking'), expense };
}

test('two hundred awkward purchases move the checking estimate by exactly their total in cents', async (t) => {
  const { L, checking, expense } = await setup(t);
  const before = (await L.call('GET', '/api/cashflow')).body.balance;
  const list = amounts(200);
  for (const [i, amount] of list.entries()) {
    const r = await L.call('POST', '/api/transactions', { date: today(), merchant: `Cents test ${i}`, amount, category_id: expense[i % expense.length].id, account_id: checking.id, force: true });
    assert.equal(r.status, 200, r.text);
  }
  const after = (await L.call('GET', '/api/cashflow')).body.balance;
  const total = list.reduce((a, x) => a + cents(x), 0);          // the same sum in whole cents
  assert.equal(cents(before) - cents(after), total, `moved ${before - after}, expected ${total / 100}`);
  assert.ok(isCents(after), `the estimate is a whole number of cents: ${after}`);
});

test('a split\'s parts and what is left add up to the whole purchase exactly, each to the cent', async (t) => {
  const { L, checking, expense } = await setup(t);
  const add = await L.call('POST', '/api/transactions', { date: today(), merchant: 'Cents split', amount: 100, category_id: expense[0].id, account_id: checking.id, force: true });
  assert.equal(add.status, 200, add.text);
  const id = add.body.id ?? add.body.transaction?.id;
  const parts = [33.33, 33.33, 0.1, 0.2, 10.05].map((amount, i) => ({ amount, category_id: expense[(i + 1) % expense.length].id }));
  const s = await L.call('POST', `/api/transactions/${id}/split`, { parts });
  assert.equal(s.status, 200, s.text);
  const rows = (await L.call('GET', `/api/transactions?q=${encodeURIComponent('Cents split')}`)).body;
  const mine = (Array.isArray(rows) ? rows : rows.transactions || rows.rows || []).filter((r) => r.merchant === 'Cents split');
  assert.equal(mine.length, parts.length + 1, 'the original and its five parts');
  for (const r of mine) assert.ok(isCents(r.amount), `stored to the cent: ${r.amount}`);
  assert.equal(mine.reduce((a, r) => a + cents(r.amount), 0), -10000, 'they add to the $100.00 that was charged');
  assert.equal(cents(mine.find((r) => r.id === id).amount), -2299, 'the original keeps exactly what is left');
});

test('the forecast\'s running balance matches the same sum done in whole cents, event by event', async (t) => {
  const { L, expense } = await setup(t);
  const odd = [12.34, 0.1, 0.2, 49.99, 7.05, 101.01, 0.7, 19.95, 3.33, 88.88, 2.675, 60.6];
  for (const [i, amount] of odd.entries()) {
    const r = await L.call('POST', '/api/recurrings', { name: `Cents bill ${i}`, amount, day: (i * 2 + 1) % 28 + 1, category_id: expense[i % expense.length].id });
    assert.equal(r.status, 200, r.text);
  }
  const c = (await L.call('GET', '/api/cashflow')).body;
  assert.ok(c.events.length >= odd.length, 'the bills are in the forecast');
  let running = cents(c.balance);
  for (const e of c.events) {
    assert.ok(isCents(e.amount), `${e.name}: amount to the cent (${e.amount})`);
    if (!e.onCard && !e.alreadyOut && !e.aside) running += cents(e.amount);
    assert.equal(cents(e.balance), running, `${e.date} ${e.name}: balance ${e.balance}, expected ${running / 100}`);
    assert.ok(isCents(e.balance), `${e.date} ${e.name}: balance to the cent (${e.balance})`);
  }
});
