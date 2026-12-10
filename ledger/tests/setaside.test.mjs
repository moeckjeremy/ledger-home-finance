// Set aside vs. in the bank (2026-12-09, server/setaside.js): what the carry-over budgets and the goals linked to
// checking hold, set beside what checking shows. Nothing shows while there is no fund or no checking account; a goal
// linked to savings isn't counted; an overspent carry-over category holds nothing; more set aside than checking is
// "short" by the difference. The forecast hands the total over for its one sentence and its own figures don't move.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.006, `${what}: ${a} should be ${b}`);

test('carry-over budgets and goals linked to checking add up to set aside; free to use and short follow checking', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const ok = (r) => { assert.ok(r.status === 200, r.text); return r.body; };

  // The sample household has checking but no fund yet: nothing to show, and the forecast says nothing either.
  assert.deepEqual(ok(await L.call('GET', '/api/set-aside')), { funds: [] });
  const before = ok(await L.call('GET', '/api/cashflow'));
  assert.equal(before.setAside, 0);

  const accounts = ok(await L.call('GET', '/api/accounts')).accounts;
  const checking = accounts.find((a) => a.type === 'checking');
  const savings = accounts.find((a) => a.type === 'savings');

  // A new category that carries over: this month's 150, less 40 spent, is 110 set aside.
  const cat = ok(await L.call('POST', '/api/categories', { name: 'Car repairs', budget: 150, icon: '🔧' })).id;
  ok(await L.call('PATCH', `/api/categories/${cat}`, { rollover: true }));
  ok(await L.call('POST', '/api/transactions', { date: today, merchant: 'Corner Garage', amount: 40, category_id: cat, account_id: savings.id, force: true }));
  // A goal linked to checking holds its target (checking has more than that); one linked to savings isn't in checking.
  ok(await L.call('POST', '/api/goals', { name: 'Holiday', icon: '🏖️', target: 1000, account_id: checking.id }));
  ok(await L.call('POST', '/api/goals', { name: 'Emergency fund', target: 5000, account_id: savings.id }));
  // A goal with a typed amount and no account could be anywhere, so it isn't counted either.
  ok(await L.call('POST', '/api/goals', { name: 'Typed', target: 500, saved: 200 }));

  const est = ok(await L.call('GET', '/api/checking')).estimate;
  const a = ok(await L.call('GET', '/api/set-aside'));
  assert.deepEqual(a.funds.map((f) => [f.kind, f.name, f.amount]), [['goal', 'Holiday', 1000], ['budget', 'Car repairs', 110]], 'largest first, only the two funds in checking');
  assert.equal(a.funds[0].account, checking.name);
  near(a.setAside, 1110, 'set aside');
  near(a.checking, est, 'checking is the forecast\'s own starting figure');
  near(a.free, est - 1110, 'free to use');
  assert.equal(a.short, 0, 'not short while checking holds more');
  assert.equal(a.accounts, 1);

  // The forecast carries the total for "What this figure counts", and its own figures are unchanged by it.
  const after = ok(await L.call('GET', '/api/cashflow'));
  near(after.setAside, 1110, 'forecast\'s set-aside total');
  near(after.balance, before.balance, 'the forecast still starts from the same checking figure');

  // More set aside than checking shows: short by the difference, and free to use goes below zero.
  ok(await L.call('PATCH', `/api/categories/${cat}`, { budget: Math.ceil(est) + 500 }));
  const s = ok(await L.call('GET', '/api/set-aside'));
  const total = 1000 + Math.ceil(est) + 500 - 40;
  near(s.setAside, total, 'set aside with the larger budget');
  assert.ok(s.free < 0, 'free to use below zero');
  near(s.short, total - s.checking, 'short by how much more is set aside than checking shows');
  near(s.short, -s.free, 'short is the free figure without its minus');
  assert.equal(s.funds[0].name, 'Car repairs', 'the larger fund now comes first');

  // Overspent: a carry-over category with nothing left holds nothing, and isn't taken off the goal.
  ok(await L.call('PATCH', `/api/categories/${cat}`, { budget: 20 }));
  const o = ok(await L.call('GET', '/api/set-aside'));
  assert.deepEqual(o.funds.map((f) => f.name), ['Holiday']);
  near(o.setAside, 1000, 'only the goal');

  // Carry over switched off and the goal unlinked: nothing to show again.
  ok(await L.call('PATCH', `/api/categories/${cat}`, { rollover: false }));
  const goal = ok(await L.call('GET', '/api/goals')).goals.find((g) => g.name === 'Holiday');
  ok(await L.call('PATCH', `/api/goals/${goal.id}`, { account_id: null }));
  assert.deepEqual(ok(await L.call('GET', '/api/set-aside')), { funds: [] });
  assert.equal(ok(await L.call('GET', '/api/cashflow')).setAside, 0);
});

test('nothing before the first bank reading: a Ledger with no checking account shows no line, even with a fund', async (t) => {
  const L = await startLedger({ LEDGER_FRESH: '1' });
  t.after(() => L.stop());
  const cats = (await L.call('GET', '/api/categories')).body;
  const cat = cats.find((c) => c.kind === 'expense');
  assert.ok(cat, 'a fresh Ledger has its starter categories');
  assert.equal((await L.call('PATCH', `/api/categories/${cat.id}`, { budget: 200 })).status, 200);
  assert.equal((await L.call('PATCH', `/api/categories/${cat.id}`, { rollover: true })).status, 200);
  const r = await L.call('GET', '/api/set-aside');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body, { funds: [] });
});
