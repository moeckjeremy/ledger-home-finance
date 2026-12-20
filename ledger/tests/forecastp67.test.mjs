// Two rules, on made-up figures. (1) On one day money out is taken before money in: a paycheck and the rent due the
// same day must not read as covered just because the paycheck was listed first; "left before payday" keeps meaning the
// days before. (2) A purchase typed in whose name shares no word with the bank's is taken over by the bank's entry only
// when nothing else could be meant: one typed entry of that amount, one bank entry of that amount, a few days apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');

test('a paycheck and a larger bill on the same day: the bill is taken first, and the stretch is not called covered', async (t) => {
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: '2027-03-04T12:00:00', NODE_OPTIONS: `--import ${pretend}` });
  t.after(() => L.stop());
  const d = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  d.prepare('DELETE FROM pay_schedules').run();
  d.prepare("INSERT INTO pay_schedules (name, merchant_like, rule, amount_mode, amount) VALUES ('Zeta Payroll Sample', 'ZETA PAYROLL%', 'monthdays:5', 'fixed', 2000)").run();
  d.close();
  const c = (await L.call('GET', '/api/categories')).body;
  const fixed = (Array.isArray(c) ? c : c.categories).find((x) => x.kind === 'expense' && x.fixed);
  const first = (await L.call('GET', '/api/cashflow')).body;
  assert.equal(first.nextPayday?.date, '2027-03-05');
  const rent = Math.round(first.beforePayday + 400);
  assert.equal((await L.call('POST', '/api/recurrings', { name: 'Zeta Rent Sample', amount: rent, day: 5, category_id: fixed.id })).status, 200);
  const o = (await L.call('GET', '/api/cashflow')).body;
  const day = o.events.filter((e) => e.date === '2027-03-05');
  const iRent = day.findIndex((e) => e.name === 'Zeta Rent Sample'), iPay = day.findIndex((e) => e.kind === 'pay');
  assert.ok(iRent >= 0 && iPay >= 0 && iRent < iPay, 'the rent is listed before the paycheck that day');
  assert.equal(o.beforePayday, first.beforePayday, '"left before payday" is still the days before payday');
  const outs = day.filter((e) => e.amount < 0);
  assert.ok(day.indexOf(outs.at(-1)) < iPay, 'all of that day\'s money out comes before any money in');
  assert.equal(o.lowByPayday, outs.at(-1).balance, 'the stretch to payday answers for payday\'s own bills');
  assert.ok(o.lowByPayday <= first.beforePayday - rent + 0.011 && o.lowByPayday < 0, `at least 400 short: ${o.lowByPayday}`);
  assert.ok(o.lowest.balance <= o.lowByPayday, 'and the lowest point shows it');
  assert.ok(day[iPay].balance > 0, 'the paycheck then brings it back');
});

const now = Math.floor(Date.now() / 1000);
const iso = (ms) => { const x = new Date(ms); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
async function bankSetup(t) {
  const bank = { chk: [] };
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ errors: [], connections: [{ conn_id: 'c1', name: 'Harbor Bank' }], accounts: [{ id: 'chk', name: 'Harbor Checking', conn_id: 'c1', currency: 'USD', balance: '1000', 'balance-date': now, transactions: bank.chk }] }));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  let L = await startLedger();
  await L.stop({ keep: true });
  const d = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  d.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('simplefin_access', `http://u:p@127.0.0.1:${server.address().port}/simplefin`);
  d.close();
  L = await startLedger({}, { dir: L.dir });
  t.after(async () => { await L.stop(); await new Promise((ok) => server.close(ok)); });
  const sync = async () => { const r = await L.call('POST', '/api/simplefin/sync'); assert.equal(r.status, 200, r.text); };
  const read = (sql, ...a) => { const db = new DatabaseSync(path.join(L.dir, 'ledger.db'), { readOnly: true }); try { return db.prepare(sql).all(...a).map((r) => ({ ...r })); } finally { db.close(); } };
  await sync();
  const acct = read("SELECT id FROM accounts WHERE name = 'Harbor Checking'")[0].id;
  const cat = read("SELECT id FROM categories WHERE kind = 'expense' ORDER BY id LIMIT 1")[0].id;
  const typed = async (merchant, amount, daysAgo = 0, notes = '') => {
    const r = await L.call('POST', '/api/transactions', { date: iso(Date.now() - daysAgo * 86400000), merchant, amount, category_id: cat, account_id: acct, notes, force: true });
    assert.equal(r.status, 200, r.text);
    return r.body.id;
  };
  const rows = () => read('SELECT id, merchant, amount, waiting, manual, notes, sfin_id FROM transactions WHERE account_id = ? AND split_of IS NULL ORDER BY id', acct);
  return { bank, sync, typed, rows };
}
const tx = (id, payee, amount) => ({ id, payee, description: payee, amount: String(amount), posted: now, transacted_at: now, pending: false });

test('typed "Lunch" and one bank entry of that amount: taken over, and the typed name stays on the row', async (t) => {
  const { bank, sync, typed, rows } = await bankSetup(t);
  const id = await typed('Lunch', 40, 1, 'with the team');
  bank.chk = [tx('a1', 'ZQ HOLDINGS 0042', -40)];
  await sync();
  const all = rows().filter((r) => Math.abs(r.amount + 40) < 0.005);
  assert.equal(all.length, 1, JSON.stringify(all));
  assert.equal(all[0].id, id);
  assert.equal(all[0].waiting, 0);
  assert.equal(all[0].merchant, 'ZQ HOLDINGS 0042');
  assert.match(all[0].notes, /with the team/);
  assert.match(all[0].notes, /Lunch/, 'the name typed is kept beside the note');
});

test('two bank entries of that amount in one update: the typed one is not guessed onto either', async (t) => {
  const { bank, sync, typed, rows } = await bankSetup(t);
  const id = await typed('Lunch', 40, 1);
  bank.chk = [tx('b1', 'ZQ HOLDINGS 0042', -40), tx('b2', 'NORTHSIDE FUEL', -40)];
  await sync();
  const all = rows().filter((r) => Math.abs(r.amount + 40) < 0.005);
  assert.equal(all.length, 3, JSON.stringify(all));
  assert.equal(all.find((r) => r.id === id).waiting, 1, 'still waiting, to be asked about later');
});

test('a bank entry of that amount already here: a later one does not take the typed entry', async (t) => {
  const { bank, sync, typed, rows } = await bankSetup(t);
  bank.chk = [tx('c1', 'NORTHSIDE FUEL', -40)];
  await sync();
  const id = await typed('Lunch', 40, 0);
  bank.chk = [tx('c1', 'NORTHSIDE FUEL', -40), tx('c2', 'ZQ HOLDINGS 0042', -40)];
  await sync();
  const all = rows().filter((r) => Math.abs(r.amount + 40) < 0.005);
  assert.equal(all.length, 3, JSON.stringify(all));
  assert.equal(all.find((r) => r.id === id).waiting, 1);
});

test('two typed entries of that amount and one from the bank: neither is guessed', async (t) => {
  const { bank, sync, typed, rows } = await bankSetup(t);
  const a = await typed('Lunch', 40, 1), b = await typed('Gift', 40, 1);
  bank.chk = [tx('d1', 'ZQ HOLDINGS 0042', -40)];
  await sync();
  const all = rows().filter((r) => Math.abs(r.amount + 40) < 0.005);
  assert.equal(all.length, 3, JSON.stringify(all));
  assert.ok(all.filter((r) => r.id === a || r.id === b).every((r) => r.waiting === 1));
});

test('more than a few days apart with no word in common: not the same purchase', async (t) => {
  const { bank, sync, typed, rows } = await bankSetup(t);
  const id = await typed('Lunch', 40, 6);
  bank.chk = [tx('e1', 'ZQ HOLDINGS 0042', -40)];
  await sync();
  const all = rows().filter((r) => Math.abs(r.amount + 40) < 0.005);
  assert.equal(all.length, 2, JSON.stringify(all));
  assert.equal(all.find((r) => r.id === id).waiting, 1);
});

test('a shared word still pairs them, whatever else costs the same', async (t) => {
  const { bank, sync, typed, rows } = await bankSetup(t);
  const id = await typed('Harbor Grill', 40, 6);
  bank.chk = [tx('f1', 'HARBOR GRILL #2', -40), tx('f2', 'NORTHSIDE FUEL', -40)];
  await sync();
  const all = rows().filter((r) => Math.abs(r.amount + 40) < 0.005);
  assert.equal(all.length, 2, JSON.stringify(all));
  const mine = all.find((r) => r.id === id);
  assert.equal(mine.waiting, 0);
  assert.equal(mine.merchant, 'HARBOR GRILL #2');
});
