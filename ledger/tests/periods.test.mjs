// Budget months, transfers and time zones: the places dates and totals have gone wrong before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

const cents = (x) => Math.round(x * 100);
const today = () => new Date().toISOString().slice(0, 10);

test('moving the budget month\'s start day gives a month whose dates contain today, and moving it back restores the calendar month', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const calendar = (await L.call('GET', '/api/summary')).body;
  const moved = await L.call('PUT', '/api/budget-month', { day: 20 });
  assert.equal(moved.status, 200, moved.text);
  const s = (await L.call('GET', '/api/summary')).body;
  assert.ok(s.start <= today() && today() < s.end, `today ${today()} should be in ${s.start} to ${s.end}`);
  assert.equal(s.startDay, 20);
  assert.equal((await L.call('PUT', '/api/budget-month', { day: 40 })).status, 400, 'a day past the 28th is refused');
  await L.call('PUT', '/api/budget-month', { day: 1 });
  const back = (await L.call('GET', '/api/summary')).body;
  assert.equal(back.start, calendar.start);
  assert.equal(cents(back.spent), cents(calendar.spent));
});

test('a transfer between two accounts changes neither the month\'s spending nor its income', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const accounts = (await L.call('GET', '/api/accounts')).body;
  const list = accounts.accounts || accounts;
  const before = (await L.call('GET', '/api/summary')).body;
  const r = await L.call('POST', '/api/transfers', { date: today(), amount: 250, from: list.find((a) => a.type === 'cash').id, to: list.find((a) => a.type === 'savings').id });
  assert.equal(r.status, 200, r.text);
  const after = (await L.call('GET', '/api/summary')).body;
  assert.equal(cents(after.spent), cents(before.spent));
  assert.equal(cents(after.income), cents(before.income));
  assert.equal((await L.call('POST', '/api/transfers', { date: today(), amount: 5, from: list[0].id, to: list[0].id })).status, 400, 'the same account twice is refused');
});

for (const zone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Asia/Shanghai']) {
  test(`the summary and forecast answer sensibly when the server runs in ${zone}`, async (t) => {
    const L = await startLedger({ TZ: zone });
    t.after(() => L.stop());
    const s = await L.call('GET', '/api/summary');
    assert.equal(s.status, 200, s.text);
    assert.ok(s.body.start < s.body.end);
    const c = await L.call('GET', '/api/cashflow');
    assert.equal(c.status, 200, c.text);
    const dates = (c.body.events || []).map((e) => e.date).filter(Boolean);
    assert.deepEqual(dates, [...dates].sort());
    assert.ok(!dates.some((d) => d < c.body.today), 'nothing in the forecast is dated before its own today');
  });
}
