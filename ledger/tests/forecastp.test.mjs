// The forecast in cases it once got wrong (made-up figures, a pretend day): one payment pays one
// occurrence of a bill, never two; money dated ahead is not in checking today.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');
async function setup(t, today) {
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: `${today}T12:00:00`, NODE_OPTIONS: `--import ${pretend}` });
  t.after(() => L.stop());
  const a = (await L.call('GET', '/api/accounts')).body;
  const checking = (a.accounts || a).find((x) => x.type === 'checking');
  const c = (await L.call('GET', '/api/categories')).body;
  const cats = (Array.isArray(c) ? c : c.categories);
  const utilities = cats.find((x) => /utilit/i.test(x.name)) || cats.find((x) => x.kind === 'expense' && x.fixed);
  const income = cats.find((x) => x.kind === 'income');
  const bill = async (name, amount, day, category = utilities) => {
    const r = await L.call('POST', '/api/recurrings', { name, amount, day, category_id: category.id });
    assert.equal(r.status, 200, r.text);
  };
  const typed = async (merchant, amount, date, category = utilities) => {
    const r = await L.call('POST', '/api/transactions', { date, merchant, amount, category_id: category.id, account_id: checking.id, force: true });
    assert.equal(r.status, 200, r.text);
    return r.body;
  };
  const cashflow = async () => { const r = await L.call('GET', '/api/cashflow'); assert.equal(r.status, 200, r.text); return r.body; };
  return { L, bill, typed, cashflow, income, utilities };
}

test('P-1: a payment already on its way pays this month\'s bill only, not next month\'s too', async (t) => {
  const { bill, typed, cashflow } = await setup(t, '2027-03-04');
  await bill('City Power', 123.45, 6);
  await typed('City Power', 123.45, '2027-03-03');
  const o = await cashflow();
  const rows = o.events.filter((e) => e.name === 'City Power');
  assert.ok(!rows.some((e) => e.key === '2027-03-06'), `March is paid: ${JSON.stringify(rows)}`);
  const april = rows.find((e) => e.key === '2027-04-06');
  assert.ok(april, `April is in the forecast (horizon ${o.horizon})`);
  assert.equal(april.alreadyOut, false, 'the March payment does not also pay April');
});

test('P-4: money typed in with a later date is not in checking today, and is counted on its own day', async (t) => {
  const { typed, cashflow, income } = await setup(t, '2027-03-04');
  const before = await cashflow();
  await typed('Tax refund', 600, '2027-03-20', income);
  await typed('Furniture store', 250, '2027-03-22');
  const after = await cashflow();
  assert.equal(after.balance, before.balance, 'checking now is unchanged by money dated ahead');
  const ahead = after.events.filter((e) => e.kind === 'typed').map((e) => [e.date, e.amount]);
  assert.deepEqual(ahead, [['2027-03-20', 600], ['2027-03-22', -250]], 'each is in the forecast on its own day');
});

test('P-16: typical daily spending is the 60 days before today: nothing from today or dated ahead', async (t) => {
  const { typed, cashflow, L } = await setup(t, '2027-03-04');
  const c = (await L.call('GET', '/api/categories')).body;
  const dining = (Array.isArray(c) ? c : c.categories).find((x) => x.kind === 'expense' && /dining|restaurant/i.test(x.name));
  const before = (await cashflow()).typicalSpendPerDay;
  await typed('Harbor Grill', 90, '2027-03-04', dining);
  await typed('Harbor Grill', 90, '2027-03-09', dining);
  assert.equal((await cashflow()).typicalSpendPerDay, before);
  await typed('Harbor Grill', 60, '2027-03-01', dining);
  assert.equal((await cashflow()).typicalSpendPerDay, Math.round((before + 1) * 100) / 100, 'a day within the 60 counts, over 60');
});

test('P-2: changing one week of a weekly bill changes that week only', async (t) => {
  const { L, cashflow, utilities } = await setup(t, '2027-03-04');
  const r = await L.call('POST', '/api/recurrings', { name: 'Tutor', amount: 100, category_id: utilities.id, every: 'week:1', anchor: '2027-03-06' });
  assert.equal(r.status, 200, r.text);
  const tutor = async () => (await cashflow()).events.filter((e) => e.name === 'Tutor').map((e) => [e.key, -e.amount || 0]);
  const before = await tutor();
  assert.ok(before.length >= 3, `weekly rows: ${JSON.stringify(before)}`);
  const put = await L.call('PUT', '/api/cashflow/amount', { kind: 'bill', name: 'Tutor', date: '2027-03-06', amount: 0 });
  assert.equal(put.status, 200, put.text);
  const after = await tutor();
  assert.deepEqual(after, before.map(([k, a]) => [k, k === '2027-03-06' ? 0 : a]), 'only the 6th changed');
  const moved = await L.call('PUT', '/api/cashflow/amount', { kind: 'bill', name: 'Tutor', date: '2027-03-13', to: '2027-03-15' });
  assert.equal(moved.status, 200, moved.text);
  const rows = (await cashflow()).events.filter((e) => e.name === 'Tutor').map((e) => [e.key, e.date]);
  assert.deepEqual(rows.filter(([k, d]) => k !== d), [['2027-03-13', '2027-03-15']], 'only the 13th moved');
});

test('P-2: a weekly bill\'s change kept by month (older copies) lands on one occurrence', async (t) => {
  const { L, utilities } = await setup(t, '2027-03-04');
  const r = await L.call('POST', '/api/recurrings', { name: 'Tutor', amount: 100, category_id: utilities.id, every: 'week:1', anchor: '2027-03-06' });
  assert.equal(r.status, 200, r.text);
  await L.stop({ keep: true });
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  db.prepare("INSERT INTO outlook_amounts (kind, name, period, amount) VALUES ('bill', 'Tutor', '2027-03', 0)").run();
  db.prepare("INSERT INTO outlook_dates (kind, name, period, date) VALUES ('bill', 'Tutor', '2027-03', '2027-03-22')").run();
  db.close();
  const again = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: '2027-03-04T12:00:00', NODE_OPTIONS: `--import ${pretend}` }, { dir: L.dir });
  t.after(() => again.stop());
  const rows = (await again.call('GET', '/api/cashflow')).body.events.filter((e) => e.name === 'Tutor' && e.key < '2027-04');
  assert.deepEqual(rows.map((e) => [e.key, e.date, -e.amount || 0]),
    [['2027-03-06', '2027-03-06', 0], ['2027-03-13', '2027-03-13', 100], ['2027-03-20', '2027-03-22', 100], ['2027-03-27', '2027-03-27', 100]]);
});

test('P-5: a bill moved later is still due after its usual day has gone, and one moved in from past the horizon is counted', async (t) => {
  const { L, bill, cashflow } = await setup(t, '2027-03-01');
  await bill('Lawn care', 300, 2);
  const put = await L.call('PUT', '/api/cashflow/amount', { kind: 'bill', name: 'Lawn care', date: '2027-03-02', to: '2027-03-05' });
  assert.equal(put.status, 200, put.text);
  await L.stop({ keep: true });
  // Three days on: the usual day (the 2nd) has gone, the moved day (the 5th) is tomorrow.
  const later = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: '2027-03-04T12:00:00', NODE_OPTIONS: `--import ${pretend}` }, { dir: L.dir });
  t.after(() => later.stop());
  const o = (await later.call('GET', '/api/cashflow')).body;
  const rows = o.events.filter((e) => e.name === 'Lawn care').map((e) => [e.key, e.date]);
  assert.deepEqual(rows[0], ['2027-03-02', '2027-03-05'], `moved, still due: ${JSON.stringify(rows)}`);

  // Past the forecast's end, moved into it.
  const end = o.horizon;
  const farDay = Number(end.slice(8)) + 3 <= 28 ? Number(end.slice(8)) + 3 : 1;
  const far = farDay === 1 ? `${end.slice(0, 5)}${String(Number(end.slice(5, 7)) + 1).padStart(2, '0')}-01` : `${end.slice(0, 8)}${String(farDay).padStart(2, '0')}`;
  const add = await later.call('POST', '/api/recurrings', { name: 'Window cleaning', amount: 80, day: Number(far.slice(8)), category_id: (await later.call('GET', '/api/categories')).body.find?.((c) => c.kind === 'expense')?.id ?? 1 });
  assert.equal(add.status, 200, add.text);
  const back = await later.call('PUT', '/api/cashflow/amount', { kind: 'bill', name: 'Window cleaning', date: far, to: end });
  assert.equal(back.status, 200, back.text);
  const o2 = (await later.call('GET', '/api/cashflow')).body;
  assert.ok(o2.events.some((e) => e.name === 'Window cleaning' && e.date === end && e.key === far), `moved in from ${far} to ${end}`);
});

test('P-3: a hold on one checking account does not hide a purchase typed in on another', async (t) => {
  const first = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: '2027-03-04T12:00:00', NODE_OPTIONS: `--import ${pretend}` });
  await first.stop({ keep: true });
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(first.dir, 'ledger.db'));
  db.exec("UPDATE accounts SET balance = 1000, available = 900 WHERE type = 'checking'");
  db.exec("DELETE FROM transactions WHERE waiting = 1 OR pending = 1");
  const joint = db.prepare("SELECT id FROM accounts WHERE type = 'checking'").get().id;
  // A second checking account at the same bank: a copy of the first with its own figures.
  const cols = db.prepare('PRAGMA table_info(accounts)').all().map((c) => c.name).filter((c) => !['id', 'name', 'balance', 'available', 'sfin_id'].includes(c));
  const personal = Number(db.prepare(`INSERT INTO accounts (name, balance, available, ${cols.join(', ')}) SELECT 'Personal checking', 500, 500, ${cols.join(', ')} FROM accounts WHERE id = ?`).run(joint).lastInsertRowid);
  const cat = db.prepare("SELECT id FROM categories WHERE kind = 'expense' LIMIT 1").get().id;
  db.prepare("INSERT INTO transactions (account_id, date, merchant, amount, category_id, manual, waiting) VALUES (?, '2027-03-03', 'Book shop', -70, ?, 1, 1)").run(personal, cat);
  db.close();
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: '2027-03-04T12:00:00', NODE_OPTIONS: `--import ${pretend}` }, { dir: first.dir });
  t.after(() => L.stop());
  assert.ok(joint !== personal);
  const o = (await L.call('GET', '/api/cashflow')).body;
  assert.equal(o.balance, 1330, 'joint 1,000 less its 100 hold, personal 500 less the 70 typed in');
  const est = (await L.call('GET', '/api/checking')).body;
  assert.deepEqual([est.held, est.basis], [170, 'each'], 'the page is told each account took its own larger figure');
});

test('P-8: a dinner that costs exactly what a bill does does not hide the bill', async (t) => {
  const { L, bill, typed, cashflow } = await setup(t, '2027-03-04');
  const c = (await L.call('GET', '/api/categories')).body;
  const dining = (Array.isArray(c) ? c : c.categories).find((x) => x.name === 'Dining out');
  await bill('City Power', 123.45, 6);
  await typed('Harbor Grill', 123.45, '2027-03-03', dining);
  const row = (await cashflow()).events.find((e) => e.name === 'City Power' && e.key === '2027-03-06');
  assert.ok(row, 'the bill is still due on the 6th');
  assert.equal(row.alreadyOut, false, 'and not taken as already gone');
});

test('P-17: a budget spent to the cent is not over it', async (t) => {
  const { L, typed } = await setup(t, '2027-03-04');
  const c = (await L.call('GET', '/api/categories')).body;
  const cat = (Array.isArray(c) ? c : c.categories).find((x) => x.kind === 'expense' && x.name === 'Pets') || (Array.isArray(c) ? c : c.categories).find((x) => x.kind === 'expense' && !x.fixed);
  const r = await L.call('POST', '/api/categories', { name: 'Stickers', icon: '⭐', kind: 'expense', budget: 0.3 });
  assert.equal(r.status, 200, r.text);
  const id = r.body.id;
  await typed('Paper shop', 0.1, '2027-03-02', { id });
  await typed('Paper shop', 0.2, '2027-03-03', { id });
  const a = (await L.call('GET', '/api/alerts')).body;
  const list = a.alerts || a.list || a;
  assert.ok(!JSON.stringify(list).includes('Stickers is over'), JSON.stringify(list).slice(0, 300));
  assert.ok(cat);
});

test('P-13: a planned price change goes by the bill\'s usual date, in the forecast and the bills calendar alike', async (t) => {
  const { L, bill, cashflow } = await setup(t, '2027-03-04');
  await bill('City Power', 123.45, 6);
  const ch = await L.call('POST', '/api/changes', { kind: 'bill', name: 'City Power', amount: 200, from: '2027-03-08' });
  assert.equal(ch.status, 200, ch.text);
  const mv = await L.call('PUT', '/api/cashflow/amount', { kind: 'bill', name: 'City Power', date: '2027-03-06', to: '2027-03-09' });
  assert.equal(mv.status, 200, mv.text);
  const f = (await cashflow()).events.find((e) => e.name === 'City Power' && e.key === '2027-03-06');
  const cal = (await L.call('GET', '/api/bills/calendar?month=2027-03')).body;
  const c = cal.days.find((d) => d.date === '2027-03-09').bills.find((b) => b.name === 'City Power');
  assert.deepEqual([-f.amount, c.amount], [123.45, 123.45]);
});

test('P-12: By paycheck lists a bill already on its way out without counting it against a paycheck', async (t) => {
  const { L, typed, utilities } = await setup(t, '2027-03-04');
  assert.equal((await L.call('POST', '/api/paydays', { name: 'Paycheck', rule: 'every:14:2027-03-05', amount_mode: 'fixed', amount: 1000 })).status, 200);
  const r = await L.call('POST', '/api/recurrings', { name: 'Tutor', amount: 100, category_id: utilities.id, every: 'week:1', anchor: '2027-03-06' });
  assert.equal(r.status, 200, r.text);
  await typed('Tutor', 100, '2027-03-04');
  const plan = (await L.call('GET', '/api/paychecks')).body;
  const card = plan.cards.find((c) => c.bills.some((b) => b.name === 'Tutor' && b.key === '2027-03-06'));
  const row = card.bills.find((b) => b.name === 'Tutor' && b.key === '2027-03-06');
  assert.equal(row.alreadyOut, true, 'the forecast has it as gone');
  assert.equal(card.billsTotal, Math.round(card.bills.filter((b) => !b.alreadyOut).reduce((a, b) => a + b.amount, 0) * 100) / 100, 'and the paycheck does not pay it again');
});

test('P-18: a bill can be moved 21 calendar days across the change of the clocks', async (t) => {
  const { L, bill } = await setup(t, '2027-10-20');
  await bill('Lawn care', 80, 25);
  const r = await L.call('PUT', '/api/cashflow/amount', { kind: 'bill', name: 'Lawn care', date: '2027-10-25', to: '2027-11-15' });
  assert.equal(r.status, 200, r.text);
  const far = await L.call('PUT', '/api/cashflow/amount', { kind: 'bill', name: 'Lawn care', date: '2027-10-25', to: '2027-11-16' });
  assert.equal(far.status, 400, '22 days is still too far');
});

test('P-11: a regular transfer out of a checking account left out of the budget is not taken from the forecast', async (t) => {
  const first = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: '2027-03-04T12:00:00', NODE_OPTIONS: `--import ${pretend}` });
  const before = (await first.call('GET', '/api/cashflow')).body.events.filter((e) => e.name === 'Transfer to savings').length;
  assert.ok(before > 0, 'the sample moves money to savings every month');
  await first.stop({ keep: true });
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(first.dir, 'ledger.db'));
  const joint = db.prepare("SELECT id FROM accounts WHERE type = 'checking'").get().id;
  const cols = db.prepare('PRAGMA table_info(accounts)').all().map((c) => c.name).filter((c) => !['id', 'name', 'sfin_id', 'off_budget'].includes(c));
  const other = Number(db.prepare(`INSERT INTO accounts (name, off_budget, ${cols.join(', ')}) SELECT 'Side checking', 1, ${cols.join(', ')} FROM accounts WHERE id = ?`).run(joint).lastInsertRowid);
  db.prepare("UPDATE transactions SET account_id = ? WHERE merchant = 'Transfer to savings'").run(other);
  db.close();
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: '2027-03-04T12:00:00', NODE_OPTIONS: `--import ${pretend}` }, { dir: first.dir });
  t.after(() => L.stop());
  assert.equal((await L.call('GET', '/api/cashflow')).body.events.filter((e) => e.name === 'Transfer to savings').length, 0);
});

test('P-2: a month-kept change written while Ledger runs (another device on an older version) still lands on one occurrence; old rows of either shape are cleared', async (t) => {
  const { L, utilities, typed } = await setup(t, '2027-03-04');
  const r = await L.call('POST', '/api/recurrings', { name: 'Tutor', amount: 100, category_id: utilities.id, every: 'week:1', anchor: '2027-03-06' });
  assert.equal(r.status, 200, r.text);
  assert.equal((await L.call('GET', '/api/cashflow')).status, 200);
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  db.prepare("INSERT INTO outlook_amounts (kind, name, period, amount) VALUES ('bill', 'Tutor', '2027-03', 0)").run();
  db.prepare("INSERT INTO outlook_amounts (kind, name, period, amount) VALUES ('bill', 'Old bill', '2026-12-20', 5)").run();
  db.prepare("INSERT INTO outlook_amounts (kind, name, period, amount) VALUES ('bill', 'Old bill', '2026-12', 5)").run();
  db.close();
  await typed('Paper shop', 3, '2027-03-04');   // any change, as another device's arrival would bring
  const rows = (await L.call('GET', '/api/cashflow')).body.events.filter((e) => e.name === 'Tutor' && e.key < '2027-04').map((e) => [e.key, -e.amount || 0]);
  assert.deepEqual(rows, [['2027-03-06', 0], ['2027-03-13', 100], ['2027-03-20', 100], ['2027-03-27', 100]]);
  const check = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  const left = check.prepare("SELECT name, period FROM outlook_amounts ORDER BY name, period").all().map((x) => `${x.name}|${x.period}`);
  check.close();
  assert.deepEqual(left, ['Tutor|2027-03-06'], 'the old rows of both shapes went; the Tutor change is under its day');
});
