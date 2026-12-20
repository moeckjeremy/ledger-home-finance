// How far the checking forecast looks, and that everything it says uses that one end (audit point 4, the screens' point
// 2): through the second salary payday when the search finds it; else through the next payday and never less than
// three weeks (monthly pay, whose second payday is past the 35-day search); with no salary payday, the five weeks the
// screens name. Paydays are made over whatever span a caller asks for (the bills calendar looks up to 100 days), and
// a regular transfer out of checking is labeled by where it goes, never by an account's name. Runs on a pretend day.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');
const TODAY = '2027-03-04';

async function ledger(t, pay) {
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: `${TODAY}T12:00:00`, NODE_OPTIONS: `--import ${pretend}` });
  t.after(() => L.stop());
  const sql = (q, ...a) => { const d = new DatabaseSync(path.join(L.dir, 'ledger.db')); try { return /^\s*select/i.test(q) ? d.prepare(q).all(...a) : d.prepare(q).run(...a); } finally { d.close(); } };
  sql('DELETE FROM pay_schedules');
  if (pay) sql("INSERT INTO pay_schedules (name, merchant_like, rule, amount_mode, amount) VALUES ('Zeta Payroll Sample', 'ZETA PAYROLL%', ?, 'fixed', 3000)", pay);
  return { L, sql };
}
const cats = async (L) => { const c = (await L.call('GET', '/api/categories')).body; return (Array.isArray(c) ? c : c.categories); };

test('monthly pay a month away: the bills before payday are all in, and every figure ends on the same day', async (t) => {
  const { L } = await ledger(t, 'monthdays:1');
  const bills = (await cats(L)).find((x) => x.kind === 'expense' && x.fixed) || (await cats(L)).find((x) => x.kind === 'expense');
  assert.equal((await L.call('POST', '/api/recurrings', { name: 'Zeta Rent Sample', amount: 1234, day: 28, category_id: bills.id })).status, 200);
  const o = (await L.call('GET', '/api/cashflow')).body;
  assert.equal(o.nextPayday?.date, '2027-04-01', 'the next payday is 28 days away');
  assert.ok(o.horizon >= '2027-04-01', `the forecast reaches payday (ends ${o.horizon})`);
  assert.equal(o.horizonDays, Math.round((Date.parse(o.horizon) - Date.parse(TODAY)) / 86400000));
  const rent = o.events.find((e) => e.name === 'Zeta Rent Sample');
  assert.equal(rent?.date, '2027-03-28', 'a bill on day 24 of 28 is in the forecast');
  const before = o.events.filter((e) => e.date < o.nextPayday.date).at(-1);
  assert.equal(o.beforePayday, before.balance, '"Left before payday" is the balance after the last row before payday, the rent included');
  assert.ok(o.lowest.date <= o.horizon, 'the lowest point is within the same end');
  assert.ok(o.events.every((e) => e.date <= o.horizon), 'and so is every row');
});

test('no salary payday: five weeks, and a monthly bill falls twice in them', async (t) => {
  const { L } = await ledger(t, null);
  const bills = (await cats(L)).find((x) => x.kind === 'expense' && x.fixed) || (await cats(L)).find((x) => x.kind === 'expense');
  assert.equal((await L.call('POST', '/api/recurrings', { name: 'Zeta Phone Sample', amount: 61, day: 6, category_id: bills.id })).status, 200);
  const o = (await L.call('GET', '/api/cashflow')).body;
  assert.equal(o.nextPayday, null);
  assert.equal(o.horizonDays, 35, 'the five weeks the screens name');
  assert.deepEqual(o.events.filter((e) => e.name === 'Zeta Phone Sample').map((e) => e.date), ['2027-03-06', '2027-04-06']);
});

test('paydays reach as far as the bills calendar looks', async (t) => {
  const { L } = await ledger(t, 'monthdays:1');
  const cal = (await L.call('GET', '/api/bills/calendar?month=2027-06')).body;
  const june = (cal.proj?.series || []).find((s) => s.date === '2027-06-01');
  assert.ok(june?.extra.some((e) => e.kind === 'pay' && e.name === 'Zeta Payroll Sample'), 'June 1st\'s paycheck is in the projection three months out');
  const may = (cal.proj?.series || []).find((s) => s.date === '2027-04-30');
  assert.ok(may?.extra.some((e) => e.kind === 'pay'), 'and May 1st\'s, a Saturday, paid the Friday before');
});

test('a regular transfer out of checking is labeled by where it goes', async (t) => {
  const { L, sql } = await ledger(t, 'monthdays:1');
  const transfer = sql("SELECT id FROM categories WHERE kind = 'transfer' ORDER BY id LIMIT 1")[0].id;
  const acct = (type) => sql('SELECT id FROM accounts WHERE type = ? ORDER BY id LIMIT 1', type)[0]?.id
    ?? sql("INSERT INTO accounts (name, institution, type, balance) VALUES (?, 'Sample bank', ?, 0)", `Sample ${type}`, type).lastInsertRowid;
  const checking = acct('checking'), savings = acct('savings'), card = acct('credit');
  const add = (account, date, merchant, amount) => sql('INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes) VALUES (?, ?, ?, ?, ?, \'\')', account, date, merchant, amount, transfer);
  for (const day of ['2026-12-20', '2027-01-20', '2027-02-20']) {
    add(checking, day, 'ONLINE XFER 4471', -200); add(savings, day, 'ONLINE XFER FROM CHK', 200);
    add(checking, day.replace('-20', '-22'), 'ONLINE XFER 8812', -333.33); add(card, day.replace('-20', '-23'), 'THANK YOU', 333.33);
    add(checking, day.replace('-20', '-24'), 'ZETA AUTOPAY', -150);
    add(checking, day.replace('-20', '-25'), 'MOVE MONEY 5521', -75);
  }
  const o = (await L.call('GET', '/api/cashflow')).body;
  const row = (name) => o.events.find((e) => e.name === name);
  assert.deepEqual([row('ONLINE XFER 4471')?.kind, row('ONLINE XFER 4471')?.to], ['transfer', 'savings'], 'its other half went into savings');
  assert.deepEqual([row('ONLINE XFER 8812')?.kind, row('ONLINE XFER 8812')?.to], ['card', 'card'], 'its other half paid a card');
  assert.deepEqual([row('ZETA AUTOPAY')?.kind, row('ZETA AUTOPAY')?.to], ['card', 'card'], 'no other half in Ledger, a card payment\'s words');
  assert.deepEqual([row('MOVE MONEY 5521')?.kind, row('MOVE MONEY 5521')?.to], ['transfer', 'other'], 'no other half and no card words');
  // Changing a transfer's amount keeps working, stored where a change made before the two were told apart is.
  const changed = await L.call('PUT', '/api/cashflow/amount', { kind: 'transfer', name: 'ONLINE XFER 4471', date: row('ONLINE XFER 4471').key, amount: 250 });
  assert.equal(changed.status, 200, changed.text);
  assert.equal(changed.body.events.find((e) => e.name === 'ONLINE XFER 4471').amount, -250);
  assert.equal(sql("SELECT kind FROM outlook_amounts WHERE name = 'ONLINE XFER 4471'")[0]?.kind, 'card');
});

test('two accounts took in the same amount: the transfer goes where the nearer one in date did', async (t) => {
  const { L, sql } = await ledger(t, 'monthdays:1');
  const transfer = sql("SELECT id FROM categories WHERE kind = 'transfer' ORDER BY id LIMIT 1")[0].id;
  const acct = (type) => sql('SELECT id FROM accounts WHERE type = ? ORDER BY id LIMIT 1', type)[0]?.id
    ?? sql("INSERT INTO accounts (name, institution, type, balance) VALUES (?, 'Sample bank', ?, 0)", `Sample ${type}`, type).lastInsertRowid;
  const checking = acct('checking'), savings = acct('savings'), card = acct('credit');
  const add = (account, date, merchant, amount) => sql('INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes) VALUES (?, ?, ?, ?, ?, \'\')', account, date, merchant, amount, transfer);
  for (const m of ['2026-12', '2027-01', '2027-02']) {
    // Savings takes in the same amount three days earlier; the card the same day.
    add(savings, `${m}-08`, 'SAMPLE DEPOSIT', 410); add(card, `${m}-11`, 'SAMPLE THANK YOU', 410);
    add(checking, `${m}-11`, 'ONLINE XFER 9090', -410);
  }
  const row = (await L.call('GET', '/api/cashflow')).body.events.find((e) => e.name === 'ONLINE XFER 9090');
  assert.deepEqual([row?.kind, row?.to], ['card', 'card']);
});
