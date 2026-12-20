// Small money faults, one test each: an amount that rounds to nothing is refused, not kept as 0.00; a file can't be
// imported into a home, vehicle or policy; a paycheck whose amount is averaged is still a payday; "Rewards Checking"
// is a checking account; a pending row's "02/30" is not a day; six months back from the 31st stays in its month; and
// the estimate's mileage is the report's, rounded once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');
const TODAY = '2027-03-04';

test('amounts, imports and paydays through the routes', async (t) => {
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: `${TODAY}T12:00:00`, NODE_OPTIONS: `--import ${pretend}` });
  t.after(() => L.stop());
  const sql = (q, ...a) => { const d = new DatabaseSync(path.join(L.dir, 'ledger.db')); try { return /^\s*select/i.test(q) ? d.prepare(q).all(...a) : d.prepare(q).run(...a); } finally { d.close(); } };
  const checking = sql("SELECT id FROM accounts WHERE type = 'checking' ORDER BY id LIMIT 1")[0].id;
  const expense = sql("SELECT id FROM categories WHERE kind = 'expense' ORDER BY id LIMIT 1")[0].id;
  const income = sql("SELECT id FROM categories WHERE kind = 'income' ORDER BY id LIMIT 1")[0].id;

  // An amount that would be stored as 0.00 is refused, when added and when edited.
  const before = sql('SELECT COUNT(*) n FROM transactions')[0].n;
  for (const amount of [0.004, 0.0049, 0]) {
    const r = await L.call('POST', '/api/transactions', { account_id: checking, category_id: expense, date: TODAY, merchant: 'Zeta Sample Shop', amount });
    assert.equal(r.status, 400, `adding ${amount}`);
  }
  assert.equal(sql('SELECT COUNT(*) n FROM transactions')[0].n, before, 'nothing was kept');
  const ok = await L.call('POST', '/api/transactions', { account_id: checking, category_id: expense, date: TODAY, merchant: 'Zeta Sample Shop', amount: 0.005 });
  assert.equal(ok.status, 200, ok.text);
  const row = sql("SELECT id, amount FROM transactions WHERE merchant = 'Zeta Sample Shop'")[0];
  assert.equal(row.amount, -0.01, 'half a cent rounds to a cent and is kept');
  assert.equal((await L.call('PATCH', `/api/transactions/${row.id}`, { amount: 0.004 })).status, 400, 'an edit to nothing is refused');
  assert.equal(sql('SELECT amount FROM transactions WHERE id = ?', row.id)[0].amount, -0.01, 'and the purchase is as it was');

  // A file goes into the bank or card account it came from, never a home, a vehicle or a policy.
  const csv = 'Date,Description,Amount\n2027-03-01,Zeta File Shop,-12.50\n';
  for (const type of ['property', 'insurance']) {
    const id = Number(sql('INSERT INTO accounts (name, institution, type, balance, manual) VALUES (?,?,?,0,1)', `Zeta ${type}`, 'Sample', type).lastInsertRowid);
    assert.equal((await L.call('POST', '/api/import', { csv, account_id: id })).status, 400, `import into ${type}`);
    assert.equal((await L.call('POST', '/api/import', { csv, new_account: { name: `New ${type}`, type } })).status, 400, `a new ${type} account for a file`);
    assert.equal(sql('SELECT COUNT(*) n FROM accounts WHERE name = ?', `New ${type}`)[0].n, 0, 'no account was left behind');
  }
  assert.equal(sql("SELECT COUNT(*) n FROM transactions WHERE merchant = 'Zeta File Shop'")[0].n, 0);
  // A sample account goes when the first real data arrives, so a file aimed at one is refused in plain words
  // and the sample household is still there.
  const aimed = await L.call('POST', '/api/import', { csv, account_id: checking });
  assert.equal(aimed.status, 400);
  assert.equal(aimed.body.error, 'Choose an account to import into.');
  assert.equal(sql('SELECT COUNT(*) n FROM accounts WHERE id = ?', checking)[0].n, 1, 'nothing was cleared by the refused file');

  // The estimate's mileage is the report's: the year's miles times the rate, rounded once.
  assert.equal((await L.call('PUT', '/api/gig', { name: 'Refereeing', match: 'league pay' })).status, 200);
  // The estimate is for the tax year Ledger is on.
  const taxYear = (await L.call('GET', '/api/tax')).body.year;
  assert.ok(taxYear >= 2026, 'the estimate says its year');
  for (const date of [`${taxYear}-01-05`, `${taxYear}-01-06`, `${taxYear}-01-07`]) assert.equal((await L.call('POST', '/api/gig-miles', { date, miles: 0.5 })).status, 200);
  const costsBefore = (await L.call('GET', '/api/tax')).body.gigs.find((g) => g.name === 'Refereeing').costs;
  assert.equal((await L.call('PUT', '/api/gig-miles/rate', { year: taxYear, rate: 0.67 })).status, 200);
  const report = (await L.call('PUT', '/api/gig-miles/estimate', { year: taxYear, on: true })).body;
  const mileage = report.each.find((g) => g.name === 'Refereeing').mileage;
  assert.equal(mileage, 1.01, 'three half-mile trips at 0.67');
  const costsAfter = (await L.call('GET', '/api/tax')).body.gigs.find((g) => g.name === 'Refereeing').costs;
  assert.equal(Math.round((costsAfter - costsBefore) * 100) / 100, mileage, 'the estimate adds exactly the report\'s mileage');

  // A paycheck set to the average of recent deposits is a payday like any other.
  sql('DELETE FROM pay_schedules');
  sql("INSERT INTO pay_schedules (name, merchant_like, rule, amount_mode) VALUES ('Zeta Payroll', 'ZETA PAYROLL%', 'monthdays:15', 'average')");
  for (const [date, amount] of [['2026-12-15', 2500], ['2027-01-15', 2400], ['2027-02-15', 2600]]) {
    sql("INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes) VALUES (?, ?, 'ZETA PAYROLL', ?, ?, '')", checking, date, amount, income);
  }
  const flow = (await L.call('GET', '/api/cashflow')).body;
  assert.equal(flow.nextPayday?.date, '2027-03-15', 'the averaged paycheck is the next payday');
  assert.equal(flow.nextPayday.amount, 2500);
});

test('names, days and rounding, worked out without a server', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ledger-moneysmall-'));
  process.env.LEDGER_DATA_DIR = dir;
  process.env.LEDGER_FRESH = '1';
  try {
    await import('../server/db.js');

    const { guessType } = await import('../server/simplefin.js');
    assert.equal(guessType('Rewards Checking', 1200), 'checking');
    assert.equal(guessType('High Yield Rewards Savings', 300), 'savings');
    assert.equal(guessType('Cash Rewards', -40), 'credit', 'a rewards name with no word for an account is still a card');
    assert.equal(guessType('Rewards Checking Visa Card', -40), 'credit', 'a card says so');
    assert.equal(guessType('Everyday Checking', 10), 'checking');

    const { tidy } = await import('../server/scan.js');
    assert.equal(tidy('Pending: CKCD AUTH 02/30 ZETA SHOP', TODAY, TODAY).date, TODAY, 'February 30 is not a day');
    assert.equal(tidy('Pending: CKCD AUTH 02/28 ZETA SHOP', TODAY, TODAY).date, '2027-02-28');

    const { standOut } = await import('../server/debtgraph.js');
    const hist = [{ date: '2026-01-31', balance: 1200 }, { date: '2026-02-28', balance: 1000 }, { date: '2026-03-02', balance: 2000 }, { date: '2026-07-31', balance: 950 }];
    const said = standOut({ type: 'loan', balance: 900 }, hist, new Date(2026, 7, 31, 12)).join(' ');
    assert.match(said, /Feb/, `six months back from August 31 is the end of February: ${said}`);
    assert.doesNotMatch(said, /Mar/);

  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
