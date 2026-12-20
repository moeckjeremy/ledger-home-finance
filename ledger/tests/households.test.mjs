// Made-up households, each built in an empty Ledger through the routes a person uses, on a pretend day, with every
// expected answer worked out by hand from the stated rules (written beside each assertion), never read back from
// Ledger first. A wrong answer here is either a wrong sheet, fixed with its reason, or a fault in Ledger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');

// `dir` starts again on a household an earlier pretend day left (later(), below), to let a month go by.
async function household(t, today, dir) {
  const L = await startLedger({ LEDGER_FRESH: '1', TZ: 'America/Chicago', LEDGER_PRETEND_DATE: `${today}T12:00:00`, NODE_OPTIONS: `--import ${pretend}` }, dir ? { dir } : {});
  t.after(() => L.stop());
  const ok = async (method, p, body) => { const r = await L.call(method, p, body); assert.equal(r.status, 200, `${method} ${p}: ${r.text}`); return r.body; };
  const cats = await ok('GET', '/api/categories');
  const cat = (name) => { const c = (Array.isArray(cats) ? cats : cats.categories).find((x) => x.name === name); assert.ok(c, name); return c.id; };
  const account = async (name, type, balance) => (await ok('POST', '/api/setup/account', { name, type, balance })).id
    ?? (await ok('GET', '/api/accounts')).accounts.find((a) => a.name === name).id;
  const bill = (name, amount, day, category) => ok('POST', '/api/recurrings', { name, amount, day, category_id: cat(category) });
  const pay = (name, rule, amount, kind = 'job') => ok('POST', '/api/paydays', { name, rule, amount_mode: 'fixed', amount, kind });
  const spend = (account_id, date, merchant, amount, category) => ok('POST', '/api/transactions', { date, merchant, amount, category_id: cat(category), account_id, force: true });
  // The same household on a later pretend day.
  const later = async (day) => { await L.stop({ keep: true }); return household(t, day, L.dir); };
  return { L, ok, cat, account, bill, pay, spend, later };
}
const rows = (o, name) => o.events.filter((e) => e.name === name).map((e) => e.date);

// 1. One paycheck every other Friday; rent due on the 1st, paid on the 27th of the month before.
test('household 1: biweekly pay, rent paid five days early', async (t) => {
  const h = await household(t, '2027-03-27');   // a Saturday
  const checking = await h.account('Checking', 'checking', 2000);
  await h.pay('Paycheck', 'every:14:2027-04-02', 1600);   // Apr 2, Apr 16, Apr 30
  await h.bill('Rent', 1200, 1, 'Housing');
  await h.bill('Phone', 60, 3, 'Bills and utilities');
  await h.bill('Electric', 90, 10, 'Bills and utilities');
  await h.bill('Internet', 70, 18, 'Bills and utilities');
  await h.spend(checking, '2027-03-27', 'Oak Street Rent', 1200, 'Housing');
  const o = await h.ok('GET', '/api/cashflow');
  // By hand: 2,000 less the rent typed today = 800 in checking.
  assert.equal(o.balance, 800, 'checking after the rent typed today');
  // The second payday (Apr 16) is 20 days off, inside the 35-day search: the forecast runs through it.
  assert.equal(o.nextPayday.date, '2027-04-02');
  assert.equal(o.horizon, '2027-04-16');
  // Rent for Apr 1 was paid on Mar 27, 5 days early (within 20): not taken again. April's Phone and Electric are in;
  // Internet (Apr 18) is after the horizon; March's are more than 7 days past and nobody paid them, so not shown.
  assert.deepEqual(rows(o, 'Rent'), [], 'rent already paid');
  assert.deepEqual(rows(o, 'Phone'), ['2027-04-03']);
  assert.deepEqual(rows(o, 'Electric'), ['2027-04-10']);
  assert.deepEqual(rows(o, 'Internet'), []);
  assert.deepEqual(rows(o, 'Paycheck'), ['2027-04-02', '2027-04-16']);
  // Before payday nothing is due, so 800 is left; the lowest point is today's 800.
  assert.equal(o.beforePayday, 800);
  assert.equal(o.lowest.balance, 800);
  // After: +1,600 = 2,400; Phone 2,340; Electric 2,250; payday 3,850.
  assert.deepEqual(o.events.map((e) => [e.date, e.balance]), [['2027-04-02', 2400], ['2027-04-03', 2340], ['2027-04-10', 2250], ['2027-04-16', 3850]]);
});
const payDays = async (h, month) => (await h.ok('GET', `/api/bills/calendar?month=${month}`)).days.filter((d) => d.pay?.length).map((d) => d.date);
const billDays = async (h, month, name) => (await h.ok('GET', `/api/bills/calendar?month=${month}`)).days.filter((d) => d.bills.some((b) => b.name === name)).map((d) => d.date);

// 2. Paid on the 15th and the last day, bills on the 29th, 30th and 31st, in a leap-year February.
test('household 2: 15th-and-last pay, month-end bills, February 2028', async (t) => {
  const h = await household(t, '2028-02-10');   // a Thursday
  await h.account('Checking', 'checking', 3000);
  await h.pay('Paycheck', 'monthdays:15,last', 2100);
  await h.bill('Car payment', 410, 29, 'Loan payments');
  await h.bill('Car insurance', 130, 30, 'Insurance');
  await h.bill('Gym', 40, 31, 'Subscriptions');
  const o = await h.ok('GET', '/api/cashflow');
  // Feb 15 2028 is a Tuesday; Feb 29 (leap day, the month's last) a Tuesday: neither moves. Horizon: the second payday.
  assert.deepEqual(rows(o, 'Paycheck'), ['2028-02-15', '2028-02-29']);
  assert.equal(o.horizon, '2028-02-29');
  // The 29th exists in February 2028; the 30th and 31st fall on the month's last day, the 29th.
  assert.deepEqual(rows(o, 'Car payment'), ['2028-02-29']);
  assert.deepEqual(rows(o, 'Car insurance'), ['2028-02-29']);
  assert.deepEqual(rows(o, 'Gym'), ['2028-02-29']);
  // Before Feb 15 nothing is due: 3,000 left. After Feb 15: 5,100; Feb 29: less 580, plus 2,100 = 6,620.
  assert.equal(o.beforePayday, 3000);
  assert.equal(o.events.at(-1).balance, 6620);
  // April 2028: the 15th is a Saturday and the 30th a Sunday, so pay comes the Friday before (the 14th and 28th).
  // The bills keep their days: the 29th (Saturday), and the 30th and 31st on the 30th.
  assert.deepEqual(await payDays(h, '2028-04'), ['2028-04-14', '2028-04-28']);
  assert.deepEqual(await billDays(h, '2028-04', 'Car payment'), ['2028-04-29']);
  assert.deepEqual(await billDays(h, '2028-04', 'Gym'), ['2028-04-30']);
  // March 2028: the 15th a Wednesday, the 31st a Friday.
  assert.deepEqual(await payDays(h, '2028-03'), ['2028-03-15', '2028-03-31']);
});

// 3. Retired: Social Security on the second Wednesday and a pension on the 1st, each a set amount.
test('household 3: second-Wednesday Social Security and a pension on the 1st', async (t) => {
  const h = await household(t, '2027-05-20');   // a Thursday
  await h.account('Checking', 'checking', 1500);
  await h.pay('Social Security', 'nthweekday:2:3', 1850, 'benefits');
  await h.pay('Pension', 'monthdays:1', 900, 'pension');
  await h.bill('Medicare supplement', 180, 5, 'Insurance');
  await h.bill('Utilities', 120, 22, 'Bills and utilities');
  const o = await h.ok('GET', '/api/cashflow');
  // June 1 2027 is a Tuesday (pension); the second Wednesday of June is the 9th. Both are set amounts, so both are
  // paydays the forecast runs through: next Jun 1, second Jun 9.
  assert.equal(o.nextPayday.date, '2027-06-01');
  assert.equal(o.horizon, '2027-06-09');
  // May 22 utilities: 1,380 (the lowest, and what is left before payday); Jun 1 +900 = 2,280; Jun 5 -180 = 2,100;
  // Jun 9 +1,850 = 3,950.
  assert.deepEqual(o.events.map((e) => [e.date, e.name, e.balance]), [
    ['2027-05-22', 'Utilities', 1380], ['2027-06-01', 'Pension', 2280], ['2027-06-05', 'Medicare supplement', 2100], ['2027-06-09', 'Social Security', 3950]]);
  assert.equal(o.beforePayday, 1380);
  assert.deepEqual([o.lowest.date, o.lowest.balance], ['2027-05-22', 1380]);
  // Three months out: July 1 (Thursday) and the second Wednesday, the 14th; August 1 is a Sunday, so the pension comes
  // Friday July 30, and August's second Wednesday is the 11th.
  assert.deepEqual(await payDays(h, '2027-07'), ['2027-07-01', '2027-07-14', '2027-07-30']);
  assert.deepEqual(await payDays(h, '2027-08'), ['2027-08-11']);
});

// 4. Wages elsewhere, plus a dog-walking gig: three payouts, an equipment purchase, a meal claimed at half, and miles.
// Looked at in February 2027, so 2026 is a whole year and its income is what was received, not a projection.
test('household 4: a side gig with equipment, a half-claimed meal and miles', async (t) => {
  const h = await household(t, '2027-02-01');
  const checking = await h.account('Checking', 'checking', 500);
  for (const d of ['2026-07-15', '2026-08-15', '2026-09-15']) await h.spend(checking, d, 'Rover payout', 1000, 'Income');
  await h.ok('PUT', '/api/gig', { name: 'Dog walking', match: 'rover' });
  const leash = (await h.spend(checking, '2026-05-02', 'Leash Supply', 200, 'Shopping')).id;
  const diner = (await h.spend(checking, '2026-06-10', 'Trail Diner', 70, 'Dining out')).id;
  await h.ok('POST', '/api/transactions/deduct', { id: leash, pct: 100, kind: 'vipkid' });
  await h.ok('POST', '/api/transactions/deduct', { id: diner, pct: 50, kind: 'vipkid' });
  await h.ok('PATCH', `/api/transactions/${leash}/gig-claim`, { kind: 'equipment' });
  await h.ok('PATCH', `/api/transactions/${diner}/gig-claim`, { kind: 'meals' });
  await h.ok('POST', '/api/gig-miles', { date: '2026-08-01', miles: 50, round: true, note: 'Park loop' });   // 100 miles
  await h.ok('PUT', '/api/gig-miles/rate', { year: 2026, rate: 0.7 });
  await h.ok('PUT', '/api/gig-miles/estimate', { on: true, year: 2026 });
  // Report: two claims, 200 + 35 = 235 claimed; 100 miles at 0.70 = 70.
  const g = (await h.ok('GET', '/api/gig-report?year=2026')).each.find((x) => x.name === 'Dog walking');
  assert.deepEqual([g.count, g.claimed, g.miles, g.mileage], [2, 235, 100, 70]);
  assert.deepEqual(g.byKind.map((k) => k.id).sort(), ['equipment', 'meals']);
  // Estimate: income 3,000 (the year is over), costs 235 + 70 = 305, profit 2,695.
  const est = await h.ok('GET', '/api/tax');
  const gig = est.gigs.find((x) => x.name === 'Dog walking');
  assert.deepEqual([gig.income, gig.costs, gig.profit], [3000, 305, 2695]);
  // Self-employment tax on it: 2,695 x 0.9235 = 2,488.83, x 15.3% = 380.79 (under the Social Security wage base).
  assert.equal(Math.round(est.with.seTax), 381);
});

// 5. The budget month starts on the 20th. Groceries carries over; dining out does not; a vacation goal is kept in
// checking. Set up in February's budget month (Feb 20 to Mar 19), looked at in March's (Mar 20 to Apr 19).
test('household 5: a month starting the 20th, carry-over, and a goal kept in checking', async (t) => {
  let h = await household(t, '2027-02-25');
  const checking = await h.account('Checking', 'checking', 2000);
  await h.ok('PUT', '/api/budget-month', { day: 20 });
  await h.ok('PATCH', `/api/categories/${h.cat('Groceries')}`, { budget: 400 });
  await h.ok('PATCH', `/api/categories/${h.cat('Groceries')}`, { rollover: true });
  await h.ok('PATCH', `/api/categories/${h.cat('Dining out')}`, { budget: 150 });
  await h.ok('POST', '/api/goals', { name: 'Vacation', target: 600, account_id: checking });
  const listed = await h.ok('GET', '/api/goals');
  const goal = (Array.isArray(listed) ? listed : listed.goals).find((g) => g.name === 'Vacation').id;
  await h.spend(checking, '2027-02-22', 'Fresh Mart', 300, 'Groceries');
  await h.spend(checking, '2027-02-23', 'Noodle House', 100, 'Dining out');
  h = await h.later('2027-03-25');
  await h.spend(checking, '2027-03-21', 'Fresh Mart', 150, 'Groceries');
  await h.spend(checking, '2027-03-22', 'Noodle House', 60, 'Dining out');
  const s = await h.ok('GET', '/api/summary');
  assert.deepEqual([s.start, s.startDay], ['2027-03-20', 20]);
  const c = (name) => s.categories.find((x) => x.name === name);
  // Groceries: 400 this month plus February's 100 left (400 - 300) = 500 to spend; 150 spent, 350 left.
  assert.deepEqual([c('Groceries').base, c('Groceries').carry, c('Groceries').budget, c('Groceries').spent], [400, 100, 500, 150]);
  // Dining out does not carry: February's 50 left is gone; 150 - 60 = 90 left.
  assert.deepEqual([c('Dining out').budget, c('Dining out').spent], [150, 60]);
  // Checking: 2,000 - 300 - 100 - 150 - 60 = 1,390. Set aside: groceries' 350 left plus the goal's 600 (checking holds
  // more than its target) = 950; free to use 440.
  let a = await h.ok('GET', '/api/set-aside');
  assert.deepEqual(a.funds.map((f) => [f.name, f.amount]), [['Vacation', 600], ['Groceries', 350]]);
  assert.deepEqual([a.checking, a.setAside, a.free, a.short], [1390, 950, 440, 0]);
  // A goal of 2,000 holds all 1,390 checking has: 1,740 set aside, short by 350.
  await h.ok('PATCH', `/api/goals/${goal}`, { target: 2000 });
  a = await h.ok('GET', '/api/set-aside');
  assert.deepEqual([a.setAside, a.free, a.short], [1740, -350, 350]);
});

// 6. Two cards and a car loan, paid smallest balance first with 100 extra a month. Worked month by month by hand
// (interest is balance x APR / 1200, added before the month's payment; a finished debt's payment joins the extra):
//   Summit Card 600 at 12%, 50 a month: interest 6.00, 4.56, 3.11, 1.64, 0.15; with the extra 100 it is gone in month 5.
//   River Card 1,000 at 0%, 100 a month: 500 left after month 5; month 6 gets 100 + 150, month 7 the last 50: month 7.
//   Car loan 3,000 at 0%, 300 a month: 900 after month 7 (less the 100 left over that month: 800); month 8 takes
//   300 + 250 = 550, leaving 250, paid in month 9.
// Interest in all: 6 + 4.56 + 3.1056 + 1.636656 + 0.15302256 = 15.46.
test('household 6: two cards and a car loan, smallest first with 100 extra', async (t) => {
  const h = await household(t, '2027-03-04');
  await h.account('Checking', 'checking', 1000);
  await h.ok('POST', '/api/accounts', { name: 'River Card', type: 'credit', balance: 1000, apr: 0, min_payment: 100 });
  await h.ok('POST', '/api/accounts', { name: 'Summit Card', type: 'credit', balance: 600, apr: 12, min_payment: 50 });
  await h.ok('POST', '/api/accounts', { name: 'Car loan', type: 'auto', balance: 3000, apr: 0, min_payment: 300 });
  await h.ok('PUT', '/api/settings', { extra_payment: '100' });
  const plan = await h.ok('GET', '/api/debts');
  const d = (name) => plan.debts.find((x) => x.name === name);
  assert.deepEqual(['Summit Card', 'River Card', 'Car loan'].map((n) => [d(n).order, d(n).planMonths]), [[1, 5], [2, 7], [3, 9]]);
  assert.deepEqual([plan.compare.chosen.months, plan.compare.chosen.interest], [9, 15.46]);
  // The highest rate is also the smallest balance, so the other order is the same one.
  assert.equal(plan.compare.same, true);
  // Each alone at its own payment: River 1,000 / 100 = 10 months; the car loan 3,000 / 300 = 10; the Summit Card owes
  // 5,000 - 4,400 x 1.01^n after n months, zero at n = ln(5000/4400) / ln(1.01) = 12.85, so paid in month 13.
  assert.equal(d('Summit Card').minMonths, 13);
  assert.equal(d('River Card').minMonths, 10);
  assert.equal(d('Car loan').minMonths, 10);
});

// 7. A card with three statement credits and a 250 fee, looked at on June 20 2027.
test('household 7: a card\'s statement credits, the year\'s total and the fee', async (t) => {
  const h = await household(t, '2027-06-20');
  await h.account('Checking', 'checking', 1000);
  const card = await h.account('Orbit Card', 'credit', 0);
  const add = async (body) => (await h.ok('POST', '/api/card-credits', { account_id: card, ...body })).id;
  const dining = await add({ name: 'Dining', amount: 10, every: 'month', matches: 'dining credit' });
  await add({ name: 'Travel', amount: 200, every: 'year', matches: 'travel credit' });
  await add({ name: 'Streaming', amount: 30, every: 'quarter', matches: 'streaming credit' });
  await h.ok('PUT', `/api/accounts/${card}/annual-fee`, { fee: 250 });
  const back = (date, merchant, amount) => h.ok('POST', '/api/transactions', { date, merchant, amount, category_id: h.cat('Other'), account_id: card, direction: 'in', force: true });
  for (const d of ['2027-01-15', '2027-02-15', '2027-04-12']) await back(d, 'ORBIT DINING CREDIT', 10);
  await back('2027-06-05', 'ORBIT DINING CREDIT', 6);
  const second = (await back('2027-06-08', 'ORBIT DINING CREDIT', 6)).id;
  await back('2027-03-01', 'ORBIT TRAVEL CREDIT', 150);
  await back('2027-02-20', 'ORBIT STREAMING CREDIT', 30);
  await back('2027-05-05', 'ORBIT STREAMING CREDIT', 15);
  const read = async () => (await h.ok('GET', `/api/card-credits?account=${card}`)).cards[0];
  let c = await read();
  const cr = (name) => c.credits.find((x) => x.name === name);
  // Dining, June: 6 + 6 = 12, capped at 10: used up. Travel, the calendar year: 150 of 200, 50 left until Dec 31.
  // Streaming, April to June: 15 of 30, 15 left, ending June 30, 10 days away (within 14: near).
  assert.deepEqual([cr('Dining').used, cr('Dining').left, cr('Dining').usedUp], [10, 0, true]);
  assert.deepEqual([cr('Travel').used, cr('Travel').left, cr('Travel').ends, cr('Travel').near], [150, 50, '2027-12-31', false]);
  assert.deepEqual([cr('Streaming').used, cr('Streaming').left, cr('Streaming').ends, cr('Streaming').daysLeft, cr('Streaming').near], [15, 15, '2027-06-30', 10, true]);
  // This year: dining 10 + 10 + 10 + 10 (June capped) = 40, travel 150, streaming 30 + 15 = 45: 235, beside a 250 fee.
  assert.equal(c.usedThisYear, 235);
  assert.deepEqual(c.fee, { amount: 250, from: 'typed' });
  let soon = await h.ok('GET', '/api/card-credits/soon');
  assert.deepEqual([soon.first.name, soon.more], ['Streaming', 0]);
  // "That wasn't it" on June 8's 6: no other credit's word is in it, so it counts for none. Dining now 6 used, 4 left,
  // ending June 30 with money left, so near too; the year drops by 4 to 231. Both end June 30; more left comes first.
  await h.ok('POST', `/api/card-credits/${dining}/not`, { transaction_id: second });
  c = await read();
  assert.deepEqual([cr('Dining').used, cr('Dining').left, cr('Dining').near], [6, 4, true]);
  assert.equal(c.usedThisYear, 231);
  soon = await h.ok('GET', '/api/card-credits/soon');
  assert.deepEqual([soon.first.name, soon.more], ['Streaming', 1]);
});

// 8. A checking account fed by a bank (a stand-in on this machine, connected by writing the access setting a real
// connection would hold). Three holds come in; the household types a grocery run the bank hasn't listed and adds a note
// to two holds; then the bank posts two, drops two, and lists the groceries. Real dates (no pretend day): the bank's
// rows are stamped now.
test('household 8: pending purchases that post, are dropped, or wait', async (t) => {
  const now = Math.floor(Date.now() / 1000);
  const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const bank = { balance: 1000, available: 1000, tx: [] };
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ errors: [], connections: [{ conn_id: 'c1', name: 'Harbor Bank' }],
      accounts: [{ id: 'chk', name: 'Harbor Checking', conn_id: 'c1', currency: 'USD', balance: String(bank.balance), 'available-balance': String(bank.available), 'balance-date': now, transactions: bank.tx }] }));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => server.close(ok)));
  let L = await startLedger({ LEDGER_FRESH: '1' });
  await L.stop({ keep: true });
  const w = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  w.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('simplefin_access', `http://u:p@127.0.0.1:${server.address().port}/simplefin`);
  w.close();
  L = await startLedger({ LEDGER_FRESH: '1' }, { dir: L.dir });
  t.after(() => L.stop());
  const ok = async (method, p, body) => { const r = await L.call(method, p, body); assert.equal(r.status, 200, `${method} ${p}: ${r.text}`); return r.body; };
  const tx = (id, payee, amount, pending = false) => ({ id, payee, description: payee, amount: String(amount), posted: pending ? 0 : now, transacted_at: now, pending });
  const rows = () => { const r = new DatabaseSync(path.join(L.dir, 'ledger.db'), { readOnly: true }); try { return r.prepare("SELECT t.id, t.merchant, t.amount, t.pending, t.waiting, t.notes FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE a.type = 'checking' ORDER BY t.merchant").all().map((x) => ({ ...x })); } finally { r.close(); } };
  const estimate = async () => (await ok('GET', '/api/checking')).estimate;

  // Day one: three holds, 12.50 + 40 + 25 = 77.50; the bank shows 1,000 posted and 922.50 available.
  bank.tx = [tx('p1', 'CORNER BAKERY', -12.5, true), tx('p2', 'FUEL STOP', -40, true), tx('p3', 'TOWN HARDWARE', -25, true)];
  bank.available = 922.5;
  await ok('POST', '/api/simplefin/sync');
  const first = rows();
  assert.deepEqual(first.map((r) => [r.merchant, r.pending]), [['CORNER BAKERY', 1], ['FUEL STOP', 1], ['TOWN HARDWARE', 1]]);
  // In checking: 1,000 less the bank's 77.50 pending = 922.50.
  assert.equal(await estimate(), 922.5);
  // The household types a 63.20 grocery run the bank hasn't listed. Ledger's own count (63.20) and the bank's
  // (77.50) mostly describe the same purchases, so the larger is taken, never both: still 922.50.
  const cats = await ok('GET', '/api/categories');
  const groceries = cats.find((c) => c.name === 'Groceries').id;
  const checking = (await ok('GET', '/api/accounts')).accounts.find((a) => a.type === 'checking').id;
  await ok('POST', '/api/transactions', { date: today, merchant: 'Lakeside Grocer', amount: 63.2, category_id: groceries, account_id: checking, force: true });
  assert.equal(await estimate(), 922.5);
  const id = (m) => first.find((r) => r.merchant === m).id;
  await ok('PATCH', `/api/transactions/${id('CORNER BAKERY')}`, { notes: 'birthday cake' });
  await ok('PATCH', `/api/transactions/${id('TOWN HARDWARE')}`, { notes: 'returning this' });

  // Day two: the bakery posts under a store number, the groceries post, the fuel and hardware holds are dropped.
  // Posted: 1,000 - 12.50 - 63.20 = 924.30, nothing pending.
  bank.tx = [tx('x1', 'CORNER BAKERY #12', -12.5), tx('x2', 'LAKESIDE GROCER', -63.2)];
  bank.balance = 924.3; bank.available = 924.3;
  await ok('POST', '/api/simplefin/sync');
  const after = rows();
  // The bakery is the same row, posted, its note kept. The typed groceries row is taken over by the bank's (same
  // amount, same account, within 10 days). The fuel hold had nothing added: gone. The hardware hold has a note: it
  // waits for the bank.
  assert.deepEqual(after.map((r) => [r.merchant, r.pending, r.waiting, r.notes || '']), [
    ['CORNER BAKERY #12', 0, 0, 'birthday cake'], ['LAKESIDE GROCER', 0, 0, ''], ['TOWN HARDWARE', 0, 1, 'returning this']]);
  assert.equal(after.find((r) => r.merchant === 'CORNER BAKERY #12').id, id('CORNER BAKERY'));
  // In checking: 924.30 posted, less the 25 still waiting (within 10 days) = 899.30.
  assert.equal(await estimate(), 899.3);
});

// 9. Paid once a month, on the 1st: the second payday (Friday April 30, for Saturday May 1) is 57 days off, past the
// 35-day search, so the forecast runs through the next payday, April 1, 28 days off. Rent falls on day 24 of those 28,
// after the 21 days an earlier version stopped at: it must be in "Left before payday", and the lowest point, the
// label's date and the forecast's end must agree.
test('household 9: monthly pay, rent between day 21 and payday', async (t) => {
  const h = await household(t, '2027-03-04');   // a Thursday
  await h.account('Checking', 'checking', 1600);
  await h.pay('Paycheck', 'monthdays:1', 2800);
  await h.bill('Rent', 1100, 28, 'Housing');
  await h.bill('Phone', 50, 10, 'Bills and utilities');
  await h.bill('Streaming', 15, 20, 'Subscriptions');
  const o = await h.ok('GET', '/api/cashflow');
  assert.equal(o.nextPayday.date, '2027-04-01');
  assert.deepEqual([o.horizon, o.horizonDays], ['2027-04-01', 28], 'through the next payday, which is more than 21 days off');
  // Mar 10 phone 1,550; Mar 20 streaming 1,535; Mar 28 rent 435; Apr 1 pay 3,235.
  assert.deepEqual(o.events.map((e) => [e.date, e.name, e.balance]), [
    ['2027-03-10', 'Phone', 1550], ['2027-03-20', 'Streaming', 1535], ['2027-03-28', 'Rent', 435], ['2027-04-01', 'Paycheck', 3235]]);
  assert.equal(o.beforePayday, 435, 'left before payday counts the rent on the 28th');
  assert.deepEqual([o.lowest.date, o.lowest.balance], ['2027-03-28', 435]);
  assert.ok(o.lowest.date <= o.horizon && o.nextPayday.date === o.horizon, 'the label\'s date is the forecast\'s end');
});
