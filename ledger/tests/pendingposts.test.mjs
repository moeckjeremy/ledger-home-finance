// A purchase recategorized while it was pending keeps that category when the bank posts it under a new id (audit
// packet H: a correction made while pending was lost when it posted). The pending row becomes the posted one,
// so its id, category and note stay; only Other is chosen again for the posted
// name. The bank is a stand-in on this machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const now = Math.floor(Date.now() / 1000);

async function setup(t) {
  const bank = { visa: [] };
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    const acct = (id, name, balance, transactions = []) => ({ id, name, conn_id: 'c1', currency: 'USD', balance: String(balance), 'balance-date': now, transactions });
    res.end(JSON.stringify({ errors: [], connections: [{ conn_id: 'c1', name: 'Harbor Bank' }], accounts: [acct('chk', 'Harbor Checking', 1000), acct('visa', 'Harbor Visa', -200, bank.visa)] }));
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
  const visaRows = () => read("SELECT t.id, t.merchant, t.amount, t.pending, t.category_id, t.notes FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE a.name = 'Harbor Visa' ORDER BY t.id");
  const gifts = read("SELECT id FROM categories WHERE kind = 'expense' AND COALESCE(key, name) = 'Gifts'")[0]?.id
    ?? read("SELECT id FROM categories WHERE kind = 'expense' AND COALESCE(key, name) NOT IN ('Dining out', 'Other') ORDER BY id DESC LIMIT 1")[0].id;
  const write = (sql, ...a) => { const db = new DatabaseSync(path.join(L.dir, 'ledger.db')); try { db.prepare(sql).run(...a); } finally { db.close(); } };
  const books = read("SELECT id FROM categories WHERE kind = 'expense' AND id != ? ORDER BY id LIMIT 1", gifts)[0].id;
  return { L, bank, sync, visaRows, gifts, books, read, write };
}
const tx = (id, payee, amount, pending = false) => ({ id, payee, description: payee, amount: String(amount), posted: pending ? 0 : now, transacted_at: now, pending });

test('a category chosen while pending stays when the bank posts it under a new id', async (t) => {
  const { L, bank, sync, visaRows, gifts } = await setup(t);
  bank.visa = [tx('p1', 'CORNER BAKERY', -12.5, true)];
  await sync();
  const [pend] = visaRows();
  assert.equal(pend.pending, 1);
  assert.equal((await L.call('POST', '/api/transactions/categorize', { ids: [pend.id], category_id: gifts })).status, 200);
  assert.equal((await L.call('PATCH', `/api/transactions/${pend.id}`, { notes: 'cake for a party' })).status, 200);
  bank.visa = [tx('x9', 'CORNER BAKERY #12', -12.5)];
  await sync();
  const rows = visaRows();
  assert.equal(rows.length, 1, 'one row, not the pending one and a new one');
  assert.deepEqual([rows[0].id, rows[0].pending, rows[0].category_id, rows[0].notes, rows[0].merchant], [pend.id, 0, gifts, 'cake for a party', 'CORNER BAKERY #12']);
});

test('a tip added when it posts still carries over; an unrelated purchase does not', async (t) => {
  const { L, bank, sync, visaRows, gifts } = await setup(t);
  bank.visa = [tx('p2', 'CORNER DINER', -40, true)];
  await sync();
  const [pend] = visaRows();
  assert.equal((await L.call('POST', '/api/transactions/categorize', { ids: [pend.id], category_id: gifts })).status, 200);
  bank.visa = [tx('x2', 'CORNER DINER', -48), tx('x3', 'HARDWARE BARN', -40)];
  await sync();
  const rows = visaRows();
  assert.equal(rows.length, 2);
  const diner = rows.find((r) => r.merchant === 'CORNER DINER');
  assert.deepEqual([diner.id, diner.amount, diner.category_id], [pend.id, -48, gifts], 'the tip: same name, within 30 %');
  assert.notEqual(rows.find((r) => r.merchant === 'HARDWARE BARN').id, pend.id);
});

// Harder cases: two of the same amount, a dropped hold, a receipt, a still-listed row, the same update twice.
const setCat = async (L, id, category_id) => assert.equal((await L.call('POST', '/api/transactions/categorize', { ids: [id], category_id })).status, 200);

test('two pending purchases of the same amount at different shops each keep their own when both post', async (t) => {
  const { L, bank, sync, visaRows, gifts, books } = await setup(t);
  bank.visa = [tx('p1', 'CORNER BAKERY', -10, true), tx('p2', 'BOOK NOOK', -10, true)];
  await sync();
  const [bakery, nook] = visaRows();
  await setCat(L, bakery.id, gifts); await setCat(L, nook.id, books);
  await L.call('PATCH', `/api/transactions/${nook.id}`, { notes: 'for school' });
  bank.visa = [tx('x2', 'BOOK NOOK #4', -10), tx('x1', 'SQ *CORNER BAKERY', -10)];   // the other order, and renamed
  await sync();
  const rows = visaRows();
  assert.equal(rows.length, 2);
  const by = (name) => rows.find((r) => r.merchant.includes(name));
  assert.deepEqual([by('BAKERY').id, by('BAKERY').category_id], [bakery.id, gifts]);
  assert.deepEqual([by('NOOK').id, by('NOOK').category_id, by('NOOK').notes], [nook.id, books, 'for school']);
});

test('a hold that is dropped is not merged with an unrelated purchase of the same amount, and with a note it waits', async (t) => {
  const { L, bank, sync, visaRows, read } = await setup(t);
  bank.visa = [tx('h1', 'HARBOR HOTEL', -40, true)];
  await sync();
  const [hold] = visaRows();
  await L.call('PATCH', `/api/transactions/${hold.id}`, { notes: 'deposit for the trip' });
  bank.visa = [tx('g1', 'FUEL STOP', -40)];
  await sync();
  const rows = visaRows();
  assert.equal(rows.length, 2, 'the fuel is its own row');
  const fuel = rows.find((r) => r.merchant === 'FUEL STOP');
  assert.notEqual(fuel.id, hold.id);
  assert.equal(fuel.notes, '', 'the hold\'s note did not ride onto it');
  assert.deepEqual(read('SELECT pending, waiting, notes FROM transactions WHERE id = ?', hold.id), [{ pending: 0, waiting: 1, notes: 'deposit for the trip' }], 'the note is kept: the hold now waits for the bank');
});

test('a dropped hold with nothing added is removed as before', async (t) => {
  const { bank, sync, visaRows } = await setup(t);
  bank.visa = [tx('h2', 'HARBOR HOTEL', -40, true)];
  await sync();
  bank.visa = [];
  await sync();
  assert.deepEqual(visaRows(), []);
});

test('a pending purchase with a receipt keeps it when it posts under a renamed shop', async (t) => {
  const { bank, sync, visaRows, read, write } = await setup(t);
  bank.visa = [tx('p3', 'SQ *CORNER BAKERY', -12.5, true)];
  await sync();
  const [pend] = visaRows();
  write("INSERT INTO receipts (transaction_id, image, type, at) VALUES (?, X'00', 'image/jpeg', 1)", pend.id);
  bank.visa = [tx('x3', 'CORNER BAKERY SPRINGFIELD', -13.75)];
  await sync();
  const rows = visaRows();
  assert.deepEqual(rows.map((r) => r.id), [pend.id], 'one row, the same one');
  assert.equal(read('SELECT COUNT(*) n FROM receipts WHERE transaction_id = ?', pend.id)[0].n, 1, 'the receipt is still on it');
});

test('a pending purchase the bank still lists is never taken, and the same update twice changes nothing', async (t) => {
  const { L, bank, sync, visaRows, gifts } = await setup(t);
  bank.visa = [tx('p4', 'CORNER BAKERY', -12.5, true)];
  await sync();
  const [pend] = visaRows();
  await setCat(L, pend.id, gifts);
  bank.visa = [tx('p4', 'CORNER BAKERY', -12.5, true), tx('x4', 'CORNER BAKERY', -12.5)];   // a second purchase, posted
  await sync();
  let rows = visaRows();
  assert.equal(rows.length, 2);
  assert.equal(rows.find((r) => r.id === pend.id).pending, 1, 'the pending one is still pending, still itself');
  bank.visa = [tx('x4', 'CORNER BAKERY', -12.5), tx('x5', 'CORNER BAKERY', -12.5)];   // now it posts
  await sync();
  rows = visaRows();
  const once = JSON.stringify(rows);
  await sync();
  assert.equal(JSON.stringify(visaRows()), once, 'the same update again changes nothing');
  assert.equal(rows.length, 2);
  assert.equal(rows.find((r) => r.id === pend.id)?.category_id, gifts, 'the pending one became one of the posted rows');
});

// A shared word must name the shop: a town, a state or a payment processor that many of the household's shops carry
// doesn't, so two different shops there never merge. A hold kept because the household added to it waits for the bank
// and is taken over only by a purchase that shares such a word, never by amount alone.
const old = (id, payee, amount) => ({ ...tx(id, payee, amount), posted: now - 20 * 86400, transacted_at: now - 20 * 86400 });
const town = [old('t1', 'GREEN GROCER MAPLEVILLE', -9), old('t2', 'TOY TRAIN MAPLEVILLE', -8), old('t3', 'RIVER PHARMACY MAPLEVILLE', -7), old('t4', 'BOOK NOOK MAPLEVILLE', -6)];

test('two shops in the same town are not merged, and a kept hold waits for its own shop', async (t) => {
  const { L, bank, sync, visaRows, read } = await setup(t);
  bank.visa = [...town, tx('h1', 'HARBOR HOTEL MAPLEVILLE', -40, true)];
  await sync();
  const hold = visaRows().find((r) => r.pending);
  await L.call('PATCH', `/api/transactions/${hold.id}`, { notes: 'deposit for the trip' });
  bank.visa = [...town, tx('g1', 'FUEL STOP MAPLEVILLE', -40)];
  await sync();
  assert.notEqual(visaRows().find((r) => r.merchant === 'FUEL STOP MAPLEVILLE').id, hold.id, 'not merged by the town');
  bank.visa = [...town, tx('g1', 'FUEL STOP MAPLEVILLE', -40), tx('g2', 'FUEL BARN MAPLEVILLE', -40)];
  await sync();
  assert.deepEqual(read('SELECT waiting, notes FROM transactions WHERE id = ?', hold.id), [{ waiting: 1, notes: 'deposit for the trip' }], 'an unrelated purchase of the same amount never takes the kept hold');
  bank.visa = [...town, tx('g1', 'FUEL STOP MAPLEVILLE', -40), tx('g2', 'FUEL BARN MAPLEVILLE', -40), tx('r1', 'HARBOR HOTEL #77 MAPLEVILLE', -40)];
  await sync();
  assert.deepEqual(read('SELECT waiting, pending, merchant, notes FROM transactions WHERE id = ?', hold.id), [{ waiting: 0, pending: 0, merchant: 'HARBOR HOTEL #77 MAPLEVILLE', notes: 'deposit for the trip' }], 'the real one takes it over, renamed');
});

test('two shops behind the same payment processor are not merged', async (t) => {
  const { L, bank, sync, visaRows } = await setup(t);
  bank.visa = [tx('pp1', 'PAYPAL *ONESHOP', -25, true)];
  await sync();
  const [pend] = visaRows();
  await L.call('PATCH', `/api/transactions/${pend.id}`, { notes: 'a gift' });
  bank.visa = [tx('pp2', 'PAYPAL *OTHERSHOP', -25)];
  await sync();
  const other = visaRows().find((r) => r.merchant === 'PAYPAL *OTHERSHOP');
  assert.notEqual(other.id, pend.id);
  assert.equal(other.notes, '');
});

test('a shop renamed with a store number and the town added is merged', async (t) => {
  const { L, bank, sync, visaRows, gifts } = await setup(t);
  bank.visa = [...town, tx('p9', 'SQ *CORNER BAKERY', -12.5, true)];
  await sync();
  const pend = visaRows().find((r) => r.pending);
  await setCat(L, pend.id, gifts);
  bank.visa = [...town, tx('x9', 'CORNER BAKERY #12 MAPLEVILLE', -12.5)];
  await sync();
  const row = visaRows().find((r) => r.merchant === 'CORNER BAKERY #12 MAPLEVILLE');
  assert.deepEqual([row.id, row.category_id], [pend.id, gifts]);
});
