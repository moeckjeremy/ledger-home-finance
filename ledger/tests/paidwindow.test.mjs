// A bill paid before its day belongs to the occurrence whose window it falls in: from EARLY (20) days before the day
// to LATE (7) after (2026-12-12). Before, a day-1 bill paid on the 25th was taken out again
// on the 1st (audit packet B), and a payment 18 days early showed the bill late after its day. Pretend days;
// made-up bills. The bills list (/api/summary), the forecast (/api/cashflow) and the calendar must agree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');
const NAME = 'Zeta Mortgage Sample', AMOUNT = 1450.37;

async function on(t, day, { payments = [], bill = { day: 1 } } = {}) {
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: `${day}T12:00:00`, NODE_OPTIONS: `--import ${pretend}` });
  t.after(() => L.stop());
  const cats = (await L.call('GET', '/api/categories')).body;
  const cat = cats.find((c) => c.kind === 'expense' && c.name === 'Housing') || cats.find((c) => c.kind === 'expense');
  const all = (await L.call('GET', '/api/accounts')).body;
  const acc = (all.accounts || all).find((a) => a.type === 'checking');
  const r = await L.call('POST', '/api/recurrings', { name: NAME, amount: AMOUNT, category_id: cat.id, ...bill });
  assert.equal(r.status, 200, r.text);
  // Past payments go straight into the file (the form refuses dates far back only for other reasons; this keeps the test about bills).
  const ids = [];
  const d = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  try {
    for (const date of payments) {
      ids.push(Number(d.prepare('INSERT INTO transactions (date, merchant, amount, category_id, account_id) VALUES (?,?,?,?,?)').run(date, NAME, -AMOUNT, cat.id, acc.id).lastInsertRowid));
    }
  } finally { d.close(); }
  const due = async () => (await L.call('GET', '/api/summary')).body.upcoming.find((u) => u.name === NAME);
  const forecast = async () => (await L.call('GET', '/api/cashflow')).body.events.filter((e) => e.name === NAME).map((e) => e.date);
  return { L, due, forecast, ids };
}

async function expect(t, today, payments, next, why, bill) {
  const { due, forecast } = await on(t, today, { payments, bill });
  const b = await due();
  assert.equal(b.next, next, `${why} (today ${today}): next due`);
  const f = await forecast();
  assert.ok(!f.some((d) => d < next), `${why}: the forecast takes nothing out before ${next}: ${f}`);
  assert.equal(new Set(f).size, f.length, `${why}: never twice`);
  if (f.length) assert.equal(f[0], next, `${why}: the forecast's first is the bills list's next`);
}

test('a day-1 bill paid on the 25th each month: never due between payments, never doubled', async (t) => {
  const paid = ['2027-01-25', '2027-02-25', '2027-03-25'];
  await expect(t, '2027-03-27', paid, '2027-05-01', 'two days after paying April early');
  await expect(t, '2027-04-02', paid, '2027-05-01', 'the day after April 1, already paid');
  await expect(t, '2027-04-26', [...paid, '2027-04-25'], '2027-06-01', 'May paid on Apr 25');
  await expect(t, '2027-04-20', paid, '2027-05-01', 'before May is paid, May is next');
});

test('a month missed: due from its day, late for a week, then the next', async (t) => {
  const paid = ['2027-01-25']; // February's, early; nothing for March
  await expect(t, '2027-02-27', paid, '2027-03-01', 'March unpaid, before its day');
  await expect(t, '2027-03-03', paid, '2027-03-03', 'March unpaid, two days late: due today');
  await expect(t, '2027-03-10', paid, '2027-04-01', 'March unpaid, more than a week late: the next');
});

test('paid 18 days early: not due, and not late after its day', async (t) => {
  await expect(t, '2027-03-27', ['2027-03-14'], '2027-05-01', 'paid Mar 14 for Apr 1');
  await expect(t, '2027-04-02', ['2027-03-14'], '2027-05-01', 'the day after, not late');
});

test('a day-31 bill paid on the 20th across February', async (t) => {
  await expect(t, '2027-02-22', ['2027-01-20', '2027-02-20'], '2027-03-31', 'February paid on the 20th', { day: 31 });
  await expect(t, '2027-03-02', ['2027-01-20', '2027-02-20'], '2027-03-31', 'March 2: February was paid', { day: 31 });
});

test('a yearly bill paid in the weeks before next year\'s date', async (t) => {
  await expect(t, '2027-12-30', ['2027-12-28'], '2029-01-10', 'paid Dec 28 for Jan 10', { day: 10, month: 1 });
});

test('"That wasn\'t it" on a payment taken as next month\'s brings that month back, and it stays', async (t) => {
  const { L, due, forecast, ids } = await on(t, '2027-03-27', { payments: ['2027-02-25', '2027-03-25'] });
  const before = await due();
  assert.equal(before.next, '2027-05-01');
  assert.equal(before.paid_by?.id, ids[1], 'the paid-ahead row shows which charge paid it');
  const r = await L.call('POST', '/api/bills/not-paid', { name: NAME, tx_id: ids[1] });
  assert.equal(r.status, 200, r.text);
  assert.equal((await due()).next, '2027-04-01', 'April is due again');
  assert.equal((await forecast())[0], '2027-04-01');
  await L.call('GET', '/api/summary');
  assert.equal((await due()).next, '2027-04-01', 'and stays');
});
