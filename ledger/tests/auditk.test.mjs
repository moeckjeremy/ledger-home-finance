// Faults in the figures, each shown failing before its fix: a small
// deposit from the payer taken as the paycheck, pay stubs from two years added together, a bill on the 31st missing
// from February's spending pace, a waiting row too old to hold money back still hiding a bill, budgets kept past the
// cent, a goal shown as 100% with money still to go, the debt picture stopping short of the plan's date, spreadsheet
// cells a spreadsheet would run as formulas, and whole-money figures rounded or trimmed differently on the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { startLedger } from './helpers.mjs';
import { csvCell } from '../server/csv.js';
import { wholeOf } from '../src/wholeMoney.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');

async function fresh(t, today) {
  const L = await startLedger({ LEDGER_FRESH: '1', TZ: 'America/Chicago', LEDGER_PRETEND_DATE: `${today}T12:00:00`, NODE_OPTIONS: `--import ${pretend}` });
  t.after(() => L.stop());
  const sql = (q, ...a) => { const d = new DatabaseSync(path.join(L.dir, 'ledger.db')); try { return /^\s*select/i.test(q) ? d.prepare(q).all(...a) : d.prepare(q).run(...a); } finally { d.close(); } };
  const ok = async (method, p, body) => { const r = await L.call(method, p, body); assert.equal(r.status, 200, `${method} ${p}: ${r.text}`); return r.body; };
  const cats = await ok('GET', '/api/categories');
  const cat = (name) => (Array.isArray(cats) ? cats : cats.categories).find((x) => x.name === name).id;
  await ok('POST', '/api/setup/account', { name: 'Checking', type: 'checking', balance: 1000 });
  const checking = sql("SELECT id FROM accounts WHERE type = 'checking'")[0].id;
  return { L, sql, ok, cat, checking };
}

// Each case is its own Ledger: the forecast is worked out once per change the app makes, and rows written straight
// into the file here are not such a change.
async function payday(t, deposits) {
  const h = await fresh(t, '2027-03-04');
  h.sql("INSERT INTO pay_schedules (name, merchant_like, rule, amount_mode, amount) VALUES ('Zeta Payroll', 'ZETA PAYROLL%', 'monthdays:5', 'fixed', 2500)");
  for (const [date, amount] of deposits) h.sql("INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes) VALUES (?, ?, 'ZETA PAYROLL', ?, ?, '')", h.checking, date, amount, h.cat('Income'));
  return (await h.ok('GET', '/api/cashflow')).events.filter((e) => e.kind === 'pay' && e.date === '2027-03-05').length;
}
test('a small deposit from the payer is not the paycheck', async (t) => {
  assert.equal(await payday(t, [['2027-03-03', 35]]), 1, 'a 35 reimbursement two days early leaves the 2,500 paycheck in the forecast');
});
test('a paycheck split between two deposits, a day early, is the paycheck', async (t) => {
  assert.equal(await payday(t, [['2027-03-04', 2000], ['2027-03-04', 500]]), 0);
});

test('pay stubs from an earlier year never add to this year\'s wages', async (t) => {
  const h = await fresh(t, '2026-07-01');
  const stub = (employer, pay_date, ytd) => h.ok('POST', '/api/paystub/apply', {
    who: 'you', wages: ytd, pretax: 0, federal: 0, state: 0, employer, pay_date, frequency: 'biweekly', left: 0,
    parts: { gross: { ytd, this: 0 }, pretax: { ytd: 0, this: 0 }, federal: { ytd: 0, this: 0 }, state: { ytd: 0, this: 0 } } });
  await stub('Old Job Sample', '2025-12-19', 60000);
  await stub('New Job Sample', '2026-06-26', 35000);
  const p = await h.ok('GET', '/api/paystub');
  const you = p.coverage.people.find((x) => x.who === 'you');
  assert.equal(you.wages, 35000, 'only 2026\'s stub makes the yearly wages');
  assert.equal(you.total, 35000);
  assert.ok(you.jobs.some((j) => j.stale), 'the 2025 stub is still kept, marked as another year');
});

test('a bill on the 31st is in February\'s spending pace, on the 28th', async (t) => {
  const h = await fresh(t, '2027-02-10');
  const bills = h.cat('Bills and utilities');
  h.sql('UPDATE categories SET fixed = 1, budget = 600 WHERE id = ?', bills);
  await h.ok('POST', '/api/recurrings', { name: 'Zeta Power', amount: 600, day: 31, category_id: bills });
  const s = await h.ok('GET', '/api/summary');
  const last = s.daily.at(-1);
  assert.equal(last.date, '2027-02-28');
  assert.ok(last.pace >= 600, `the 600 bill is in the pace by the 28th (pace ${last.pace})`);
});

// A waiting row (typed in, not yet seen from the bank) stops a bill being taken out a second time only while the
// estimate still holds its money back (10 days). An older one is taken to have reached the bank already.
async function billWith(t, waitingOn) {
  const h = await fresh(t, '2027-03-04');
  const bills = h.cat('Bills and utilities');
  h.sql("INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes, waiting) VALUES (?, ?, 'Zeta Power', -120, ?, '', 1)", h.checking, waitingOn, bills);
  await h.ok('POST', '/api/recurrings', { name: 'Zeta Power', amount: 120, day: 9, category_id: bills });
  return (await h.ok('GET', '/api/cashflow')).events.find((e) => e.name === 'Zeta Power' && e.date === '2027-03-09');
}
test('a waiting purchase too old to hold money back no longer stands in for a bill', async (t) => {
  // Jan 3: 60 days back, past the bill rules' 45-day look-back, so only the pending match could have hidden it.
  const bill = await billWith(t, '2027-01-03');
  assert.ok(bill, 'March\'s bill is in the forecast');
  assert.equal(bill.alreadyOut, false, 'and it is taken out of checking');
});
test('a waiting purchase from two days ago is that bill\'s payment', async (t) => {
  const bill = await billWith(t, '2027-03-02');
  assert.ok(!bill || bill.alreadyOut, 'March\'s bill is not taken out again');
});

test('budgets are kept to the cent; a goal short of its amount is never 100%', async (t) => {
  const h = await fresh(t, '2027-03-04');
  const { id } = await h.ok('POST', '/api/categories', { name: 'Zeta Hobby', budget: 33.3333 });
  assert.equal(h.sql('SELECT budget FROM categories WHERE id = ?', id)[0].budget, 33.33);
  await h.ok('PATCH', `/api/categories/${id}`, { budget: 10.019 });
  assert.equal(h.sql('SELECT budget FROM categories WHERE id = ?', id)[0].budget, 10.02);
  await h.ok('POST', '/api/goals', { name: 'Zeta Fund', target: 1000, saved: 995 });
  const g = (await h.ok('GET', '/api/goals')).goals.find((x) => x.name === 'Zeta Fund');
  assert.deepEqual([g.pct, g.done], [99, false]);
});

test('the debt picture reaches as far as the payoff plan', async (t) => {
  const h = await fresh(t, '2027-03-04');
  await h.ok('POST', '/api/accounts', { name: 'Zeta Loan', type: 'loan', balance: 54000, apr: 0, min_payment: 100 });
  const plan = await h.ok('GET', '/api/debts');
  assert.equal(plan.debts.find((d) => d.name === 'Zeta Loan').planMonths, 540);
  const g = await h.ok('GET', '/api/debts/graph');
  assert.ok(g.debtFree, 'the picture has a debt-free month, 540 months out');
});

test('spreadsheet cells: text a spreadsheet would run is written as text; numbers stay numbers', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell('+1 555'), "'+1 555");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell('-12.50'), '-12.50');
  assert.equal(csvCell('-2'), '-2');
  assert.equal(csvCell('-Sample note'), "'-Sample note");
  assert.equal(csvCell('Corner Market, Main St'), '"Corner Market, Main St"');
  assert.equal(csvCell(''), '');
});

test('whole money on the page rounds halves away from zero, as the server does', () => {
  assert.deepEqual([2.5, -2.5, -10.5, 10.49, -0.4].map(wholeOf), [3, -3, -11, 10, 0]);
  assert.ok(Object.is(wholeOf(-0.4), 0), 'never -0, which would be drawn as -$0');
});

test('a bill issued on the 31st keeps its month-end day in the forecast from its billing history', async (t) => {
  const h = await fresh(t, '2027-02-10');
  const bills = h.cat('Bills and utilities');
  // Bills dated the last day of the month, each paid 24 days later.
  for (const [bill, paid] of [['2026-10-31', '2026-11-24'], ['2026-11-30', '2026-12-24'], ['2026-12-31', '2027-01-24']]) {
    h.sql("INSERT INTO bill_history (merchant, bill_date, amount) VALUES ('ZETA ELECTRIC', ?, 90)", bill);
    h.sql("INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes) VALUES (?, ?, 'ZETA ELECTRIC', -90, ?, '')", h.checking, paid, bills);
  }
  const r = (await h.ok('GET', '/api/summary')).upcoming.find((x) => x.name === 'ZETA ELECTRIC');
  // January 31, February 28, March 31 and April 30, each plus 24 days. Held at the 28th, they were Feb 21, Apr 21, May 22.
  assert.deepEqual([r.next, ...r.forecast.map((f) => f.date)], ['2027-02-24', '2027-03-24', '2027-04-24', '2027-05-24']);
});

// Home Assistant's own address can't be stood in for here (the Supervisor's is fixed), so this reads the source: a
// money sensor takes the household's currency, and no sensor names a currency of its own.
test('Home Assistant\'s money sensor carries the household\'s currency', () => {
  const src = readFileSync(path.join(root, 'server', 'hasensors.js'), 'utf8');
  assert.ok(!/unit: '(USD|EUR|GBP|CAD)'/.test(src), 'no sensor is fixed to one currency');
  assert.match(src, /s\.unit === 'currency' \? currency\(\)/);
});

test('a statement check carries an overdrawn checking balance below zero; a card owes a positive amount', async () => {
  const { carriedOpening } = await import('../src/statementOpen.ts');
  assert.equal(carriedOpening('checking', -150), '-150.00');
  assert.equal(carriedOpening('savings', 20.5), '20.50');
  assert.equal(carriedOpening('credit', -320.1), '320.10');
});

test('a reimbursement does not pull down the paycheck the forecast expects', async (t) => {
  const h = await fresh(t, '2027-03-04');
  h.sql("INSERT INTO pay_schedules (name, merchant_like, rule, amount_mode) VALUES ('Zeta Payroll', 'ZETA PAYROLL%', 'monthdays:15', 'average')");
  for (const [date, amount] of [['2026-12-15', 2500], ['2027-01-15', 2500], ['2027-02-15', 2500], ['2027-02-20', 35]]) {
    h.sql("INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes) VALUES (?, ?, 'ZETA PAYROLL', ?, ?, '')", h.checking, date, amount, h.cat('Income'));
  }
  const pay = (await h.ok('GET', '/api/cashflow')).events.find((e) => e.kind === 'pay' && e.date === '2027-03-15');
  assert.equal(pay?.amount, 2500, 'the average is of the paychecks, not of the 35 with them');
});

test('a missing figure stays missing, not a plausible zero', () => {
  assert.ok(Number.isNaN(wholeOf(NaN)));
});

test('Ledger\'s own transactions export reads back in with every shop\'s name as it was', async (t) => {
  const h = await fresh(t, '2027-03-04');
  const other = h.cat('Other');
  for (const [m, a] of [['=Zeta Formula Shop', -12.5], ['-Dash Market', -4], ['+Plus Cafe', -7.25], ['@At Hardware', -30], ['Corner Market, Main St', -18.4]]) {
    h.sql("INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes) VALUES (?, '2027-03-01', ?, ?, ?, '')", h.checking, m, a, other);
  }
  const csv = (await h.L.call('GET', '/api/export/transactions.csv')).text;
  assert.match(csv, /'=Zeta Formula Shop/, 'the export guards the name');
  const back = await h.ok('POST', '/api/import/preview', { csv });
  assert.deepEqual(back.sample.map((r) => r.merchant).sort(), ['+Plus Cafe', '-Dash Market', '=Zeta Formula Shop', '@At Hardware', 'Corner Market, Main St']);
});
