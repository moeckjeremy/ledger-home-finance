// A purchase still pending at the bank has already left the available balance, so the forecast must not take a bill out
// again when that purchase IS the bill. It decides that by the bill rules' match (server/recurring.js billMatcher: the
// bill's distinctive words, its own category, or an exact unusual amount), never by a similar amount alone: a
// dinner pending for the same amount must not hide a bill (audit packet A, point 3). Runs on a pretend day.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');
const TODAY = '2027-03-11';

async function withPending(t, merchant, catName) {
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: `${TODAY}T12:00:00`, NODE_OPTIONS: `--import ${pretend}` });
  t.after(() => L.stop());
  const a = (await L.call('GET', '/api/accounts')).body;
  const checking = (a.accounts || a).find((x) => x.type === 'checking');
  const c = (await L.call('GET', '/api/categories')).body;
  const cats = (Array.isArray(c) ? c : c.categories).filter((x) => x.kind === 'expense');
  const bills = cats.find((x) => /utilit/i.test(x.name)) || cats.find((x) => x.fixed);
  const cat = catName ? cats.find((x) => x.name === catName) : bills;
  const d = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  try {
    d.prepare('INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes, sfin_id, pending) VALUES (?, ?, ?, ?, ?, ?, ?, 1)')
      .run(checking.id, TODAY, merchant, -63.17, cat.id, '', 'test:pending-1');
    // A sync also keeps the bank's pending list on its own (server/simplefin.js), as the forecast once read it.
    d.prepare('INSERT INTO pending_tx (account_id, date, merchant, amount) VALUES (?, ?, ?, ?)').run(checking.id, TODAY, merchant, -63.17);
  } finally { d.close(); }
  // The bill is added afterwards through the app, so the forecast is worked out with the pending row in place.
  assert.equal((await L.call('POST', '/api/recurrings', { name: 'Zeta Water Sample', amount: 63.17, day: 15, category_id: bills.id })).status, 200);
  const r = await L.call('GET', '/api/cashflow');
  assert.equal(r.status, 200, r.text);
  return r.body.events.filter((e) => e.kind === 'bill' && e.name === 'Zeta Water Sample');
}

test('a pending dinner for the same amount does not hide a bill', async (t) => {
  const march = (await withPending(t, 'Corner Diner', 'Dining out')).filter((e) => e.key.startsWith('2027-03'));
  assert.equal(march.length, 1, 'the bill is still due in March');
  assert.ok(!march[0].alreadyOut, 'and it is still taken out of the forecast');
});

test('a pending charge that names the bill is not taken out twice', async (t) => {
  const march = (await withPending(t, 'ZETA WATER SAMPLE AUTOPAY')).filter((e) => e.key.startsWith('2027-03'));
  assert.ok(march.every((e) => e.alreadyOut), 'March\'s bill is either gone or marked as already out');
});

// Packet A, checked (2026-12-13): a regular card payment from checking that is pending on its due day,
// or pending the day before, is not taken out again. The bank's balance already holds it, and the regular payment's
// next date is worked out from it (recurring.js detect reads pending rows), so no forecast row takes it again.
async function cardPaidPending(t, pendingDay) {
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: `${TODAY}T12:00:00`, NODE_OPTIONS: `--import ${pretend}` });
  t.after(() => L.stop());
  const a = (await L.call('GET', '/api/accounts')).body;
  const checking = (a.accounts || a).find((x) => x.type === 'checking');
  const d = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  try {
    const transfer = d.prepare("SELECT id FROM categories WHERE kind = 'transfer' ORDER BY id LIMIT 1").get().id;
    const add = d.prepare('INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes, sfin_id, pending) VALUES (?, ?, ?, ?, ?, \'\', ?, ?)');
    for (const day of ['2026-12-11', '2027-01-11', '2027-02-11']) add.run(checking.id, day, 'ZETA CARD AUTOPAY', -250, transfer, `test:card-${day}`, 0);
    add.run(checking.id, pendingDay, 'ZETA CARD AUTOPAY', -250, transfer, 'test:card-pending', 1);
    d.prepare('INSERT INTO pending_tx (account_id, date, merchant, amount) VALUES (?, ?, ?, ?)').run(checking.id, pendingDay, 'ZETA CARD AUTOPAY', -250);
  } finally { d.close(); }
  await L.call('PUT', '/api/settings', { currency: 'USD' });   // a write, so answers worked out before are worked out again
  const r = await L.call('GET', '/api/cashflow');
  assert.equal(r.status, 200, r.text);
  // The dashboard's forecast stops at the next payday; the bills calendar carries the same forecast on to April.
  const cal = await L.call('GET', '/api/bills/calendar?month=2027-04');
  assert.equal(cal.status, 200, cal.text);
  return { cf: r.body, cal: cal.body };
}

for (const [label, day] of [['on its due day', TODAY], ['the day before', '2027-03-10']]) {
  test(`a regular card payment pending ${label} is not taken out again`, async (t) => {
    const { cf, cal } = await cardPaidPending(t, day);
    assert.equal(cf.balance, cal.proj?.start ?? cf.balance, 'both start from the bank\'s balance, which already holds the pending payment');
    assert.ok(!cf.events.some((e) => e.kind === 'card' && /zeta card/i.test(e.name) && e.key < '2027-04'), 'no row takes March\'s again');
    assert.ok(cf.events.filter((e) => /zeta card/i.test(e.name)).every((e) => e.key === day.replace('2027-03', '2027-04')), 'April\'s, if the forecast reaches it, is the next one');
    const rows = (cal.proj?.series || []).flatMap((d) => d.extra.filter((e) => e.kind === 'card' && /zeta card/i.test(e.name)).map((e) => ({ ...e, date: d.date })));
    assert.deepEqual(rows.map((e) => e.date), [day.replace('2027-03', '2027-04')], 'next month, once, and still regular');
    // The low point counts it once: up to payday the calendar's lowest day is the dashboard's, with nothing more taken.
    const march = (cal.proj?.series || []).filter((d) => d.date <= cf.horizon);
    assert.equal(Math.min(...march.map((d) => d.balance)), Math.min(cf.balance, ...cf.events.map((e) => e.balance)));
  });
}
