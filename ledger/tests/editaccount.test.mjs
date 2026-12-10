// Edit can move a typed purchase to another account (his ask, 2026-12-05, after a tap landed on the wrong card: "On
// the edit button, it needs to allow the ability to edit payment"). Afterward it behaves as if it had been typed on
// that account: the checking estimate and each card follow, a hand-kept balance moves once, left out of the budget
// follows the account, and the bank's own entry there takes it over. The bank is a stand-in on this Mac.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const now = Math.floor(Date.now() / 1000);
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();

async function setup(t) {
  const bank = { tx: { visa: [] } };
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    const acct = (id, name, balance, transactions = []) => ({ id, name, conn_id: 'c1', currency: 'USD', balance: String(balance), 'balance-date': now, transactions });
    res.end(JSON.stringify({ errors: [], connections: [{ conn_id: 'c1', name: 'Harbor Bank' }],
      accounts: [acct('chk', 'Harbor Checking', 1000), acct('visa', 'Harbor Visa', -200, bank.tx.visa), acct('zeph', 'Zephyr Card', -100)] }));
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
  await sync();
  const ids = Object.fromEntries((await L.call('GET', '/api/accounts')).body.accounts.map((a) => [a.name, a.id]));
  const hand = (await L.call('POST', '/api/setup/account', { name: 'Envelope Checking', type: 'checking', balance: 500 }));
  assert.equal(hand.status, 200, hand.text);
  ids.hand = hand.body.id ?? (await L.call('GET', '/api/accounts')).body.accounts.find((a) => a.name === 'Envelope Checking').id;
  const read = (sql, ...a) => { const db = new DatabaseSync(path.join(L.dir, 'ledger.db'), { readOnly: true }); try { return db.prepare(sql).all(...a).map((r) => ({ ...r })); } finally { db.close(); } };
  const cat = read("SELECT id FROM categories WHERE kind = 'expense' ORDER BY id LIMIT 1")[0].id;
  const type = async (merchant, amount, account) => {
    const r = await L.call('POST', '/api/transactions', { date: today, merchant, amount, category_id: cat, account_id: account, force: true });
    assert.equal(r.status, 200, r.text);
    return r.body.id;
  };
  const move = (id, account) => L.call('PATCH', `/api/transactions/${id}`, { account_id: account });
  const balance = async (id) => (await L.call('GET', '/api/accounts')).body.accounts.find((a) => a.id === id).balance;
  return { L, bank, sync, ids, cat, type, move, read, balance };
}

test('moved from checking to a card: the checking estimate gets it back, and it waits on the card', async (t) => {
  const { L, ids, type, move, read } = await setup(t);
  const id = await type('Corner Cafe', 25, ids['Harbor Checking']);
  const before = (await L.call('GET', '/api/checking')).body.estimate;
  const r = await move(id, ids['Harbor Visa']);
  assert.equal(r.status, 200, r.text);
  assert.equal((await L.call('GET', '/api/checking')).body.estimate, before + 25, 'no longer taken off checking');
  assert.deepEqual(read('SELECT account_id, waiting FROM transactions WHERE id = ?', id), [{ account_id: ids['Harbor Visa'], waiting: 1 }]);
  // And on to the other card.
  assert.equal((await move(id, ids['Zephyr Card'])).status, 200);
  assert.deepEqual(read('SELECT account_id, waiting FROM transactions WHERE id = ?', id), [{ account_id: ids['Zephyr Card'], waiting: 1 }]);
});

test('moved onto an account kept by hand: its balance moves once, and back when moved off', async (t) => {
  const { ids, type, move, read, balance } = await setup(t);
  const id = await type('Farmers Market', 20, ids['Harbor Visa']);
  assert.equal(await balance(ids.hand), 500);
  assert.equal((await move(id, ids.hand)).status, 200);
  assert.equal(await balance(ids.hand), 480);
  assert.deepEqual(read('SELECT waiting FROM transactions WHERE id = ?', id), [{ waiting: 0 }], 'an ordinary entry there, not waiting');
  assert.equal((await move(id, ids.hand)).status, 200, 'saving it again on the same account changes nothing');
  assert.equal(await balance(ids.hand), 480);
  assert.equal((await move(id, ids['Harbor Visa'])).status, 200);
  assert.equal(await balance(ids.hand), 500);
});

test('an entry typed before a hand-kept account\'s balance was set leaves it with that balance corrected', async (t) => {
  const { L, ids, type, move, balance } = await setup(t);
  const id = await type('Hardware Store', 40, ids.hand);
  assert.equal(await balance(ids.hand), 460);
  // The balance is typed again afterward: 460 is now its starting point, and already includes the purchase.
  assert.equal((await L.call('PUT', `/api/accounts/${ids.hand}/balance`, { balance: 460 })).status, 200);
  assert.equal((await move(id, ids['Harbor Visa'])).status, 200);
  assert.equal(await balance(ids.hand), 500, 'the purchase was never paid from it, so its balance goes back up');
});

test('moved onto an account left out of the budget, spending drops by it; moved back, it counts again in its category', async (t) => {
  const { L, ids, cat, type, move, read } = await setup(t);
  assert.equal((await L.call('PATCH', `/api/accounts/${ids['Zephyr Card']}/budget`, { out: true })).status, 200);
  const spent = async () => (await L.call('GET', '/api/summary')).body.spent;
  const s0 = await spent();
  const id = await type('Toy Shop', 30, ids['Harbor Visa']);
  const s1 = await spent();
  assert.ok(Math.abs(s1 - s0 - 30) < 0.01, `counted at first (${s0} to ${s1})`);
  assert.equal((await move(id, ids['Zephyr Card'])).status, 200);
  assert.ok(Math.abs((await spent()) - s0) < 0.01, 'left out on the left-out card');
  assert.equal((await move(id, ids['Harbor Visa'])).status, 200);
  assert.ok(Math.abs((await spent()) - s1) < 0.01, 'counted again');
  assert.deepEqual(read('SELECT category_id, acct_out FROM transactions WHERE id = ?', id), [{ category_id: cat, acct_out: null }], 'in its own category');
});

test('the bank\'s own entries, transfers and loans are refused', async (t) => {
  const { L, bank, sync, ids, type, move, read } = await setup(t);
  bank.tx.visa = [{ id: 'v1', posted: now - 3600, amount: '-12.00', description: 'BOOKS' }];
  await sync();
  const [fromBank] = read("SELECT id FROM transactions WHERE sfin_id LIKE '%v1'");
  assert.equal((await move(fromBank.id, ids['Zephyr Card'])).status, 400, 'the bank decides where its own entries are');
  assert.equal((await L.call('POST', '/api/transfers', { from: ids['Harbor Checking'], to: ids.hand, amount: 50, date: today })).status, 200);
  const [half] = read("SELECT id FROM transactions WHERE pair IS NOT NULL ORDER BY id LIMIT 1");
  assert.equal((await move(half.id, ids['Zephyr Card'])).status, 400, 'a transfer keeps its accounts');
  const loan = await L.call('POST', '/api/accounts', { name: 'Car Loan', institution: 'Harbor Bank', type: 'auto', balance: 9000, apr: 6, min_payment: 300 });
  assert.equal(loan.status, 200, loan.text);
  const id = await type('Gas', 35, ids['Harbor Visa']);
  assert.equal((await move(id, loan.body.id)).status, 400, 'a purchase is not paid from a loan');
  assert.deepEqual(read('SELECT account_id FROM transactions WHERE id = ?', id), [{ account_id: ids['Harbor Visa'] }]);
});

test('the bank\'s entry on the new account takes the moved entry over, with no double', async (t) => {
  const { bank, sync, ids, cat, type, move, read } = await setup(t);
  const id = await type('Corner Cafe', 18.5, ids['Zephyr Card']);      // the tap landed on the wrong card
  assert.equal((await move(id, ids['Harbor Visa'])).status, 200);
  bank.tx.visa = [{ id: 'cafe', posted: now - 600, amount: '-18.50', description: 'CORNER CAFE 0042' }];
  await sync();
  const rows = read('SELECT id, account_id, waiting, category_id FROM transactions WHERE ABS(amount + 18.5) < 0.005');
  assert.deepEqual(rows, [{ id, account_id: ids['Harbor Visa'], waiting: 0, category_id: cat }]);
});

test('a purchase typed on a card before a hand-kept account\'s balance was last set still counts once when moved onto it', async (t) => {
  const { L, ids, type, move, balance } = await setup(t);
  const id = await type('Bakery', 15, ids['Harbor Visa']);
  assert.equal((await L.call('PUT', `/api/accounts/${ids.hand}/balance`, { balance: 500 })).status, 200);   // a newer starting point
  assert.equal((await move(id, ids.hand)).status, 200);
  assert.equal(await balance(ids.hand), 485);
});
