// Plan by paycheck (server/paychecks.js, 2026-12-07). Checked on the sample household with a paycheck every two
// weeks: the view is offered only once a payday is set up; each bill sits on the last paycheck before its due day;
// "Pay from an earlier paycheck" moves one bill one time or every time and puts it back; the forecast itself is not
// changed by a move; a short paycheck shows as negative "left"; and with "give every dollar a job" on, a bill
// planned from a paycheck in an earlier budget month can have its money set aside in that month, once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test('plan by paycheck: grouping, moving a bill, short paychecks and setting money aside', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());

  assert.deepEqual((await L.call('GET', '/api/paychecks')).body, { has: false, cards: [] }, 'no paydays: nothing offered');
  assert.equal((await L.call('POST', '/api/paydays', { name: 'Paycheck', rule: `every:14:${plus(3)}`, amount_mode: 'fixed', amount: 2100 })).status, 200);

  const plan = (await L.call('GET', '/api/paychecks')).body;
  assert.equal(plan.has, true);
  const pays = plan.cards.filter((c) => !c.before);
  assert.ok(pays.length >= 3, 'several paychecks ahead');
  for (let i = 0; i < pays.length; i++) {
    assert.equal(pays[i].amount, 2100);
    assert.equal(pays[i].until, pays[i + 1]?.date ?? pays[i].until);
    for (const b of pays[i].bills) assert.ok(b.date >= pays[i].date && b.date < pays[i].until, `${b.name} due ${b.date} sits on the paycheck before it`);
    assert.equal(pays[i].left, Math.round((pays[i].amount - pays[i].bills.reduce((a, b) => a + b.amount, 0)) * 100) / 100);
  }

  // Move the first bill that can go one paycheck earlier, just this time.
  const at = pays.findIndex((c) => c.bills.some((b) => b.earlier.length));
  const bill = pays[at].bills.find((b) => b.earlier.length);
  const events = async () => JSON.stringify((await L.call('GET', '/api/cashflow')).body.events);
  const forecast = await events();
  const moved = (await L.call('PUT', '/api/paychecks/move', { name: bill.name, key: bill.key, back: 1 })).body;
  const there = moved.cards.filter((c) => !c.before)[at - 1].bills.find((b) => b.name === bill.name && b.key === bill.key);
  assert.ok(there, 'it now sits on the paycheck before');
  assert.equal(there.moved.every, false);
  assert.equal(there.date, bill.date, 'still due on its own day');
  assert.equal(await events(), forecast, 'the bank balance outlook is not changed by a plan');

  // Every time: each later one of that bill moves too; then back to where it was.
  const every = (await L.call('PUT', '/api/paychecks/move', { name: bill.name, key: bill.key, back: 1, every: true })).body;
  const all = every.cards.flatMap((c) => c.bills).filter((b) => b.name === bill.name && b.earlier.length + (b.moved ? 1 : 0) > 0);
  assert.ok(all.length && all.every((b) => b.moved?.every), 'every one of that bill is planned early');
  const back = (await L.call('PUT', '/api/paychecks/move', { name: bill.name, key: bill.key, back: 0 })).body;
  assert.ok(!back.cards.flatMap((c) => c.bills).some((b) => b.moved), 'put back');
  assert.equal((await L.call('PUT', '/api/paychecks/move', { name: bill.name, key: bill.key, back: 5 })).status, 400);

  // A paycheck carrying more bills than its pay is short.
  const big = (await L.call('PUT', '/api/paydays/1', { name: 'Paycheck', rule: `every:14:${plus(3)}`, amount_mode: 'fixed', amount: 100 }));
  assert.equal(big.status, 200, big.text);
  const lean = (await L.call('GET', '/api/paychecks')).body;
  assert.ok(lean.cards.some((c) => !c.before && c.left < 0), 'a short paycheck has a negative "left"');

  // Give every dollar a job: a bill moved onto a paycheck in an earlier budget month offers to set its money aside.
  await L.call('PUT', '/api/zero', { on: true });
  await L.call('PUT', '/api/paydays/1', { name: 'Paycheck', rule: `every:14:${plus(3)}`, amount_mode: 'fixed', amount: 2100 });
  const p2 = (await L.call('GET', '/api/paychecks')).body;
  const cards2 = p2.cards.filter((c) => !c.before);
  // A transfer has no spending category, so it is never offered a set-aside; which bill crosses a month first
  // depends on today's date, so the transfers are left out of the choice.
  const cross = cards2.flatMap((c, i) => c.bills.filter((b) => b.kind !== 'transfer' && b.earlier.some((e) => e.back === 1) && b.date.slice(0, 7) !== cards2[i - 1]?.date.slice(0, 7) && i > 0 && b.date.slice(0, 7) > cards2[i - 1].date.slice(0, 7)))[0];
  assert.ok(cross, 'a bill whose paycheck before it falls in the month before');
  {
    const r = (await L.call('PUT', '/api/paychecks/move', { name: cross.name, key: cross.key, back: 1 })).body;
    const row = r.cards.flatMap((c) => c.bills).find((b) => b.name === cross.name && b.key === cross.key);
    assert.ok(row.aside, 'set aside is offered');
    assert.ok(!r.cards.flatMap((c) => c.bills).some((x) => x.kind === 'transfer' && x.aside), 'a transfer is never offered a set-aside');
    {
      const month = row.aside.month;
      const before = (await L.call('GET', `/api/zero?month=${month}`)).body.assignedMonth || 0;
      const done = (await L.call('POST', '/api/paychecks/aside', { name: cross.name, key: cross.key })).body;
      assert.ok(done.cards.flatMap((c) => c.bills).find((b) => b.name === cross.name && b.key === cross.key).aside.done);
      const after = (await L.call('GET', `/api/zero?month=${month}`)).body.assignedMonth;
      assert.equal(Math.round((after - before) * 100) / 100, row.aside.amount, 'the amount is given to the category in that month');
      await L.call('POST', '/api/paychecks/aside', { name: cross.name, key: cross.key });
      assert.equal((await L.call('GET', `/api/zero?month=${month}`)).body.assignedMonth, after, 'only once');
    }
  }
  assert.equal(L.errors().includes('Error'), false, L.errors());
});

// Audit packet C: "2 earlier, every time" on a bill with an occurrence whose own paycheck is the first or second
// one reached used to push it before today; the card was missing and the whole plan answered 500 until the move was
// undone, which the page could then no longer offer. Every payday offset of a two-week rhythm is tried.
test('plan by paycheck: a bill moved 2 earlier every time never goes before the next paycheck', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  assert.equal((await L.call('POST', '/api/paydays', { name: 'Paycheck', rule: `every:14:${plus(1)}`, amount_mode: 'fixed', amount: 2100 })).status, 200);
  let tried = 0;
  for (let off = 1; off <= 14; off++) {
    await L.call('PUT', '/api/paydays/1', { name: 'Paycheck', rule: `every:14:${plus(off)}`, amount_mode: 'fixed', amount: 2100 });
    const pays = (await L.call('GET', '/api/paychecks')).body.cards.filter((c) => !c.before);
    const all = pays.flatMap((c, i) => c.bills.map((b) => ({ ...b, i })));
    const two = all.find((b) => b.earlier.length === 2 && all.some((o) => o.name === b.name && o.i <= 1 && o.key !== b.key));
    if (!two) continue;
    tried++;
    const r = await L.call('PUT', '/api/paychecks/move', { name: two.name, key: two.key, back: 2, every: true });
    assert.equal(r.status, 200, `offset ${off}: ${r.text}`);
    const g = await L.call('GET', '/api/paychecks');
    assert.equal(g.status, 200, `offset ${off}: ${g.text}`);
    const shown = g.body.cards.filter((c) => !c.before).flatMap((c) => c.bills.filter((b) => b.name === two.name).map((b) => ({ ...b, on: c.date })));
    for (const b of shown) assert.ok(b.on <= b.date, `${b.name} due ${b.date} is paid from a paycheck on or before it`);
    assert.equal(shown.length, all.filter((o) => o.name === two.name).length, 'no occurrence lost');
    await L.call('PUT', '/api/paychecks/move', { name: two.name, key: two.key, back: 0 });
  }
  assert.ok(tried > 0, 'the sample household has such a bill');
});

// A guard: a stored move the plan can't place (here a value no form could send) puts that bill on its
// own paycheck and notes the error; the plan still answers, so "Put back" stays within reach.
test('plan by paycheck: a bad stored move never takes the plan down', async (t) => {
  const { DatabaseSync } = await import('node:sqlite');
  const path = await import('node:path');
  const L = await startLedger();
  t.after(() => L.stop());
  assert.equal((await L.call('POST', '/api/paydays', { name: 'Paycheck', rule: `every:14:${plus(3)}`, amount_mode: 'fixed', amount: 2100 })).status, 200);
  const pays = (await L.call('GET', '/api/paychecks')).body.cards.filter((c) => !c.before);
  const bill = pays.flatMap((c) => c.bills).find((b) => b.earlier.length);
  assert.ok(bill, 'a bill that could move');
  const d = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  try { d.prepare("INSERT OR REPLACE INTO paycheck_moves (name, period, back) VALUES (?, '*', 'not a number')").run(bill.name); } finally { d.close(); }
  await L.call('PUT', '/api/paychecks/move', { name: 'Nothing Sample', key: '2000-01-01', back: 0 }); // a write, so cached answers are worked out again
  const g = await L.call('GET', '/api/paychecks');
  assert.equal(g.status, 200, g.text);
  const again = g.body.cards.filter((c) => !c.before).flatMap((c) => c.bills).find((b) => b.name === bill.name && b.key === bill.key);
  assert.ok(again, 'the bill is still in the plan');
  assert.ok(!again.moved, 'on its own paycheck');
});
