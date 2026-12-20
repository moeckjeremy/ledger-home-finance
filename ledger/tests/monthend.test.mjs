// Bills on the 29th, 30th and 31st in shorter months, and impossible days refused where a date is typed in (an outside
// review, 2026-12-12). new Date(2027, 1, 31) is March 3, so a bill on the 31st used to skip February entirely, and
// Date.parse reads "2027-02-30" as March 2, so such a day could be typed in. Pretend days; made-up bills.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');

async function on(t, day) {
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: `${day}T12:00:00`, NODE_OPTIONS: `--import ${pretend}` });
  t.after(() => L.stop());
  const cat = (await L.call('GET', '/api/categories')).body.find((c) => c.kind === 'expense');
  const bill = async (name, body) => {
    const r = await L.call('POST', '/api/recurrings', { name, amount: 40, category_id: cat.id, ...body });
    assert.equal(r.status, 200, r.text);
  };
  const due = async (name) => (await L.call('GET', '/api/summary')).body.upcoming.find((u) => u.name === name)?.next;
  return { L, bill, due };
}

test('a bill on the 31st falls on the last day of February, of a 30-day month and of a leap February', async (t) => {
  const feb = await on(t, '2027-02-10');
  await feb.bill('Month End Sample', { day: 31 });
  await feb.bill('Yearly Leap Sample', { day: 29, month: 2 });
  assert.equal(await feb.due('Month End Sample'), '2027-02-28', 'February has no 31st: the 28th, not March 3');
  assert.equal(await feb.due('Yearly Leap Sample'), '2027-02-28', 'a yearly bill on Feb 29 in a common year: the 28th');
  const flow = (await feb.L.call('GET', '/api/cashflow')).body;
  assert.ok(flow.events.some((e) => e.name === 'Month End Sample' && e.date === '2027-02-28'), 'the forecast takes it out in February');

  const leap = await on(t, '2028-02-10');
  await leap.bill('Month End Sample', { day: 30 });
  assert.equal(await leap.due('Month End Sample'), '2028-02-29', 'a leap February ends on the 29th');

  const april = await on(t, '2027-04-05');
  await april.bill('Month End Sample', { day: 31 });
  assert.equal(await april.due('Month End Sample'), '2027-04-30', 'April has 30 days');

  const jan = await on(t, '2027-01-31');
  await jan.bill('Month End Sample', { day: 31 });
  assert.equal(await jan.due('Month End Sample'), '2027-01-31', 'on the 31st itself, it is due today');
});

// Paydays and regular card payments step months the same way, and the bill calendar and the
// forecast must agree on a day-31 bill (their disagreement was the review's point).
test('a payday and a card payment on the 31st, and the calendar agreeing with the forecast', async (t) => {
  const feb = await on(t, '2027-02-10');
  const r = await feb.L.call('POST', '/api/paydays', { name: 'Month End Pay Sample', rule: 'monthdays:31', amount_mode: 'fixed', amount: 900 });
  assert.equal(r.status, 200, r.text);
  const two = await feb.L.call('POST', '/api/paydays', { name: 'Twice Pay Sample', rule: 'monthdays:30,last', amount_mode: 'fixed', amount: 100 });
  assert.equal(two.status, 200, two.text);
  await feb.bill('Calendar Sample', { day: 31 });
  const flow = (await feb.L.call('GET', '/api/cashflow')).body;
  // Feb 28, 2027 is a Sunday: the pay arrives on the Friday before, as for any weekend payday. Never March 3.
  const pays = flow.events.filter((e) => e.name === 'Month End Pay Sample').map((e) => e.date);
  assert.equal(pays[0], '2027-02-26', `the payday is February's last working day, not March: ${pays}`);
  assert.equal(flow.events.filter((e) => e.name === 'Twice Pay Sample' && e.date.startsWith('2027-02')).length, 1, 'the 30th and the last day fall together in February: paid once');
  for (const month of ['2027-02', '2027-04']) {
    const view = month === '2027-04' ? await on(t, '2027-04-05') : feb;
    if (view !== feb) await view.bill('Calendar Sample', { day: 31 });
    const cal = (await view.L.call('GET', `/api/bills/calendar?month=${month}`)).body;
    const onCal = cal.days.filter((d) => d.bills.some((b) => b.name === 'Calendar Sample')).map((d) => d.date);
    assert.deepEqual(onCal, [await view.due('Calendar Sample')], `the calendar and the forecast agree in ${month}`);
  }

  const card = await on(t, '2027-02-10');
  const all = (await card.L.call('GET', '/api/accounts')).body;
  const checking = (all.accounts || all).find((a) => a.type === 'checking');
  const moving = (await card.L.call('GET', '/api/categories')).body.find((c) => c.kind === 'transfer');
  for (const date of ['2026-10-31', '2026-11-30', '2026-12-31', '2027-01-31']) {
    const p = await card.L.call('POST', '/api/transactions', { date, merchant: 'Card Autopay Sample', amount: 250, category_id: moving.id, account_id: checking.id, direction: 'out', force: true });
    assert.equal(p.status, 200, p.text);
  }
  const cardFlow = (await card.L.call('GET', '/api/cashflow')).body;
  const next = cardFlow.events.find((e) => e.name === 'Card Autopay Sample');
  assert.ok(next, 'the regular card payment is in the forecast');
  assert.equal(next.key, '2027-02-28', 'last made on January 31: next on February 28, not March 3');
});

test('an impossible day is refused where a date is typed in', async (t) => {
  const { L } = await on(t, '2027-03-11');
  const all = (await L.call('GET', '/api/accounts')).body;
  const account = (all.accounts || all).find((a) => a.type === 'checking');
  const cat = (await L.call('GET', '/api/categories')).body.find((c) => c.kind === 'expense');
  for (const date of ['2027-02-30', '2027-02-29', '2027-04-31']) {
    const r = await L.call('POST', '/api/transactions', { date, merchant: 'Odd Day Sample', amount: 5, category_id: cat.id, account_id: account.id, direction: 'out', force: true });
    assert.equal(r.status, 400, `${date} is refused`);
  }
  const ok = await L.call('POST', '/api/transactions', { date: '2027-02-28', merchant: 'Odd Day Sample', amount: 5, category_id: cat.id, account_id: account.id, direction: 'out', force: true });
  assert.equal(ok.status, 200, ok.text);
  const every = await L.call('POST', '/api/recurrings', { name: 'Every Other Sample', amount: 9, category_id: cat.id, every: 'month:2', anchor: '2027-02-30' });
  assert.equal(every.status, 400, 'a rhythm cannot start on a day that does not exist');
  const goal = await L.call('POST', '/api/goals', { name: 'Odd Goal Sample', target: 100, target_date: '2027-06-31' });
  assert.ok(goal.status >= 400, 'nor a goal end on one');
});
