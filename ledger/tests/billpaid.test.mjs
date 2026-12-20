// A bill added by hand leaves the forecast once the bank shows it paid, even when it was paid before its usual day
// (2026-12-08, a household reported a bill that cleared the bank days early while the forecast still took it out on
// its day, showing checking below zero; a paid bill should leave the forecast even if the household doesn't mark it).
// Runs on a pretend day so the dates are fixed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');
async function setup(t, today = '2027-03-11') {
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: `${today}T12:00:00`, NODE_OPTIONS: `--import ${pretend}` });
  t.after(() => L.stop());
  const a = (await L.call('GET', '/api/accounts')).body;
  const checking = (a.accounts || a).find((x) => x.type === 'checking');
  const c = (await L.call('GET', '/api/categories')).body;
  const cats = (Array.isArray(c) ? c : c.categories).filter((x) => x.kind === 'expense');
  const bills = cats.find((x) => /housing|mortgage|rent/i.test(x.name)) || cats.find((x) => x.fixed) || cats[0];
  const groceries = cats.find((x) => x.name === 'Groceries'), other = cats.find((x) => x.name === 'Other');
  const bill = async (name, amount, day, category = bills) => {
    const r = await L.call('POST', '/api/recurrings', { name, amount, day, category_id: category.id });
    assert.equal(r.status, 200, r.text);
  };
  const charge = async (merchant, amount, date, category = bills) => {
    const r = await L.call('POST', '/api/transactions', { date, merchant, amount, category_id: category.id, account_id: checking.id, force: true });
    assert.equal(r.status, 200, r.text);
  };
  const forecast = async () => { const r = await L.call('GET', '/api/cashflow'); assert.equal(r.status, 200, r.text); return r.body.events.filter((e) => e.kind === 'bill'); };
  // This month's occurrence: with no payday the forecast looks five weeks ahead, so a monthly bill can fall twice in it.
  const dueOf = async (name) => (await forecast()).filter((e) => e.name === name && e.key < '2027-04').map((e) => e.date);
  return { L, bill, charge, dueOf, groceries, other };
}

test('a hand-added bill paid days before its usual day leaves the forecast until next month', async (t) => {
  const { bill, charge, dueOf } = await setup(t);
  await bill('Mortgage', 1384.27, 15);
  assert.deepEqual(await dueOf('Mortgage'), ['2027-03-15'], 'before the bank shows it, it is due on its day');
  await charge('Mortgage Service Center', 1384.27, '2027-03-07');
  const after = await dueOf('Mortgage');
  assert.ok(!after.includes('2027-03-15'), `paid on the 7th, so not taken out again on the 15th: ${after}`);
  assert.ok(after.every((d) => d >= '2027-04-15'), `next due in April: ${after}`);
});

test('a payment under another name is matched by its category and exact amount', async (t) => {
  const { bill, charge, dueOf } = await setup(t);
  await bill('House note', 812.5, 20);
  await charge('ACME LENDING 4471', 812.5, '2027-03-09');
  assert.ok(!(await dueOf('House note')).includes('2027-03-20'), 'paid on the 9th');
});

test('a look-alike purchase or last month\'s payment does not mark this month\'s bill paid', async (t) => {
  const { bill, charge, dueOf, groceries } = await setup(t);
  await bill('Gym', 40, 20);
  await charge('Corner Market', 40, '2027-03-08', groceries);             // same amount, unrelated shop, everyday category
  assert.deepEqual(await dueOf('Gym'), ['2027-03-20'], 'a grocery run is not the gym');
  await bill('City water', 61.25, 30);
  await charge('City Water Utility', 61.25, '2027-02-28');                // last month's, 30 days before this one
  assert.deepEqual(await dueOf('City water'), ['2027-03-30'], 'February\'s payment does not pay March');
});

test('one payment pays one bill, not two of the same amount', async (t) => {
  const { bill, charge, dueOf } = await setup(t);
  await bill('Streaming one', 15.49, 18);
  await bill('Streaming two', 15.49, 18);
  await charge('STREAMING ONE COM', 15.49, '2027-03-10');
  const one = await dueOf('Streaming one'), two = await dueOf('Streaming two');
  assert.ok(!one.includes('2027-03-18'), `the one named on the charge is paid: ${one}`);
  assert.deepEqual(two, ['2027-03-18'], 'the other is still due');
});

// The same for a bill Ledger found in the transactions by itself (an auto-drafted payment): three months on the
// 12th, then this month's draft came on the 5th, too soon after the last to look monthly, so the found bill still
// expected it on the 12th.
const MORTGAGE = 'MORTGAGE SERVICE CENTER';
async function threeMonths(charge) { for (const d of ['2026-12-12', '2027-01-12', '2027-02-12']) await charge(MORTGAGE, 1384.27, d); }

test('a bill Ledger found by itself, drafted a week early, is not taken out again on its usual day', async (t) => {
  const { charge, dueOf } = await setup(t, '2027-03-09');
  await threeMonths(charge);
  assert.deepEqual(await dueOf(MORTGAGE), ['2027-03-12'], 'found from three months, due on the 12th');
  await charge(MORTGAGE, 1384.27, '2027-03-05');
  const after = await dueOf(MORTGAGE);
  assert.ok(after.every((d) => d >= '2027-04-12'), `drafted on the 5th, so next due in April: ${after}`);
});

test('a found bill paid under another name and category is still seen paid by its exact amount', async (t) => {
  const { charge, dueOf, other } = await setup(t, '2027-03-09');
  await threeMonths(charge);
  await charge('MSC PMT 0042', 1384.27, '2027-03-08', other);
  const after = await dueOf(MORTGAGE);
  assert.ok(after.every((d) => d >= '2027-04-12'), `the same amount left the bank on the 8th: ${after}`);
});

test('a purchase a few cents off a large bill, in another shop and category, does not mark it paid', async (t) => {
  // The full kept tests caught this (2026-12-09): a $101.42 shopping trip "paid" a $101.01 bill when the
  // any-shop rule allowed half a percent. A bill wrongly taken out makes the forecast look better than it is.
  const { bill, charge, dueOf, other } = await setup(t);
  await bill('Clinic plan', 101.01, 15);
  await charge('Clothing Store', 101.42, '2027-03-07', other);
  assert.deepEqual(await dueOf('Clinic plan'), ['2027-03-15'], 'still due on its day');
  await charge('Payment', 101.01, '2027-03-08', other);
  assert.notDeepEqual(await dueOf('Clinic plan'), ['2027-03-15'], 'the exact amount to the cent does count');
});

// A wrong "paid" makes "Left before payday" too high, the one way the forecast
// must never be wrong. A word the bill shares with many shops (a town's name) doesn't count, a round amount needs more
// than the amount alone, and every match is shown on the bill with "That wasn't it".
test('a card charge in the same town, near the bill\'s amount, does not pay a utility named after the town', async (t) => {
  const { bill, charge, dueOf, other } = await setup(t);
  await bill('Water (Maple Utilities)', 55, 15);
  for (const [shop, d] of [['Corner Cafe Maple ST', '2026-11-03'], ['Gas Stop Maple ST', '2026-12-09'], ['Hardware Barn Maple ST', '2027-01-20'], ['Pharmacy Plus Maple ST', '2027-02-14']]) {
    await charge(shop, 23.4, d, other);
  }
  await charge('Taco Place Maple ST', 52, '2027-03-07', other);
  assert.deepEqual(await dueOf('Water (Maple Utilities)'), ['2027-03-15'], '"maple" is in five shops\' names, so it says nothing');
});

test('a round $200.00 withdrawal does not pay a $200.00 bill', async (t) => {
  const { bill, charge, dueOf, other } = await setup(t);
  await bill('Daycare', 200, 20);
  await charge('ATM WITHDRAWAL 0417', 200, '2027-03-08', other);
  assert.deepEqual(await dueOf('Daycare'), ['2027-03-20'], 'a round amount alone is not enough');
});

test('a bill taken as paid shows the charge, and "That wasn\'t it" puts it back in the forecast for good', async (t) => {
  const { L, bill, charge, dueOf, other } = await setup(t);
  await bill('Mortgage', 1384.27, 15);
  const before = (await L.call('GET', '/api/cashflow')).body;
  await charge('Mortgage Service Center', 1384.27, '2027-03-07');
  const paid = (await L.call('GET', '/api/cashflow')).body;
  assert.ok(!(await dueOf('Mortgage')).includes('2027-03-15'), 'paid on the 7th');
  assert.equal(paid.paidEarly, 1, 'the forecast says one bill was paid early');
  const row = (await L.call('GET', '/api/summary')).body.upcoming.find((u) => u.name === 'Mortgage');
  assert.equal(row.paid_by?.date, '2027-03-07');
  assert.equal(row.paid_by?.merchant, 'Mortgage Service Center');
  assert.equal(row.paid_by?.amount, 1384.27);
  const r = await L.call('POST', '/api/bills/not-paid', { name: 'Mortgage', tx_id: row.paid_by.id });
  assert.equal(r.status, 200, r.text);
  const back = (await L.call('GET', '/api/cashflow')).body;
  assert.deepEqual(await dueOf('Mortgage'), ['2027-03-15'], 'due on its day again');
  assert.equal(back.paidEarly, 0);
  const mort = (o) => o.events.filter((e) => e.kind === 'bill' && e.name === 'Mortgage').map((e) => [e.date, e.amount]);
  assert.deepEqual(mort(back), mort(before), 'the same Mortgage payment as before the charge, to the cent');
  const key = (e) => `${e.kind}|${e.name}|${e.date}|${e.amount}`;
  const added = back.events.map(key).filter((k) => !paid.events.map(key).includes(k));
  assert.equal(added.length, 1, `exactly one event comes back: ${added}`);
  const m = back.events.find((e) => e.kind === 'bill' && e.name === 'Mortgage');
  assert.equal(m.date, '2027-03-15');
  assert.equal(Math.abs(m.amount), 1384.27, 'the whole payment, to the cent');
  assert.equal(back.balance, paid.balance, 'the charge itself still counts in checking');
  assert.ok(!(await L.call('GET', '/api/summary')).body.upcoming.find((u) => u.name === 'Mortgage').paid_by, 'no longer shown as paid');
  await charge('Coffee Corner', 4.5, '2027-03-11', other);                 // the next update brings something new
  assert.deepEqual(await dueOf('Mortgage'), ['2027-03-15'], 'still due after the data changes');
  assert.equal((await L.call('POST', '/api/bills/not-paid', { name: 'Mortgage', tx_id: 999999 })).status, 400, 'an unknown charge is refused');
});
