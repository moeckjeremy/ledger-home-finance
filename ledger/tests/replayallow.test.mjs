// What a replay makes again by itself in the next release (server/replayroutes.js, REPLAY_NEXT; 0.2.14's list is empty,
// tests/replayroutes.test.mjs), proven by looking, not by reading the handler:
// every table of a diverged copy B is read before and after, and any row changed outside the one record named and the
// side settings the route lists fails the test. A body that could touch a second row is held, and B is then unchanged
// altogether. With the list empty (LEDGER_REPLAY_NONE), nothing at all is written. Made-up Ledgers only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { sample, ok, dbRun, dump, stamped } from './overlaphelp.mjs';
import { REPLAY_NEXT } from '../server/replayroutes.js';

const local = { LEDGER_LOCAL_SECRET: 'w'.repeat(40), LEDGER_REPLAY_NEXT: '1' };
const journal = (L) => path.join(L.dir, 'unsent.jsonl');
const one = (L, sql, ...p) => dbRun(L, (d) => { const r = d.prepare(sql).get(...p); return r ? Object.values(r)[0] : undefined; });
const write = (L, list) => fs.writeFileSync(journal(L), stamped(L.dir, list).map((e) => JSON.stringify(e) + '\n').join(''));
const replay = (L) => ok(L, 'POST', '/api/local/replay', { since: 0 });

// Two copies of one sample, as two devices sharing a Ledger. B has moved on: a purchase of its own, a category's
// budget, a merchant rule, a zero-based assignment, so a write that reaches past its one record shows.
async function copies(t, env = {}) {
  const A = await sample(t, { ...local, ...env }), B = await sample(t, { ...local, ...env });
  const ids = dbRun(A, (d) => ({
    cat: d.prepare("SELECT min(id) n FROM categories WHERE kind = 'expense'").get().n,
    other: d.prepare("SELECT max(id) n FROM categories WHERE kind = 'expense'").get().n,
    cash: d.prepare("SELECT min(id) n FROM accounts WHERE type = 'cash'").get().n,
    checking: d.prepare("SELECT min(id) n FROM accounts WHERE type = 'checking'").get().n,
    shared: d.prepare('SELECT min(id) n FROM transactions WHERE manual = 1 AND pair IS NULL AND split_of IS NULL').get().n,
  }));
  if (!ids.shared) {
    const made = [];
    for (const L of [A, B]) made.push((await ok(L, 'POST', '/api/transactions', { date: '2026-12-01', merchant: 'RA shared', amount: 5, category_id: ids.cat, account_id: ids.cash })).id);
    assert.equal(made[0], made[1], 'the shared purchase has one number on both');
    ids.shared = made[0];
  }
  await ok(B, 'POST', '/api/transactions', { date: '2026-12-02', merchant: 'RA only on B', amount: 9, category_id: ids.cat, account_id: ids.cash });
  await ok(B, 'PATCH', `/api/categories/${ids.other}`, { budget: 321 });
  dbRun(B, (d) => {
    d.prepare('INSERT OR REPLACE INTO rules (merchant, category_id) VALUES (?, ?)').run('RA only on B', ids.cat);
    d.prepare("INSERT INTO zero_assign (month, category_id, amount) VALUES ('2026-11', ?, 40)").run(ids.cat);
  });
  return { A, B, ...ids };
}
// Every row of every table, as text, by table: what was there before and isn't after, and the reverse.
function changes(before, after) {
  const out = [];
  for (const table of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const was = new Set((before[table] || []).map((r) => JSON.stringify(r))), now = new Set((after[table] || []).map((r) => JSON.stringify(r)));
    for (const r of was) if (!now.has(r)) out.push({ table, gone: JSON.parse(r) });
    for (const r of now) if (!was.has(r)) out.push({ table, came: JSON.parse(r) });
  }
  return out;
}
// Written by every replay, whatever it makes: the mark of the batch this Ledger has been through (server/localmark.js).
const MACHINERY = ['settings.replay_batch'];
const aside = (c, side) => { const row = c.gone || c.came; return side.includes(c.table) || (c.table === 'settings' && side.includes(`settings.${row.key}`)); };
const strays = (diff, side = []) => diff.filter((c) => !aside(c, [...MACHINERY, ...side]));
// The changes allowed: the one purchase named (its row, before and after) and the route's side writes.
function onlyThese(diff, txId, side = []) {
  const stray = strays(diff, side).filter((c) => !(c.table === 'transactions' && (c.gone || c.came).id === txId));
  assert.deepEqual(stray, [], `rows changed outside the one purchase: ${JSON.stringify(stray).slice(0, 600)}`);
}
// A's change, noted as the app notes it, made again on B: B's whole database before and after.
async function across(c, act) {
  fs.writeFileSync(journal(c.A), '');
  await act(c.A);
  // Each note is written just after its answer: wait until the journal has them all (it stops growing), not a set time,
  // so a busy machine doesn't copy it half-written.
  let size = -1;
  for (let i = 0; i < 100; i++) {
    await new Promise((go) => setTimeout(go, 60));
    const now = fs.statSync(journal(c.A)).size;
    if (now > 0 && now === size) break;
    size = now;
  }
  fs.copyFileSync(journal(c.A), journal(c.B));
  const before = dump(c.B);
  const r = await replay(c.B);
  const diff = changes(before, dump(c.B));
  // Then iCloud has it all, as the app says once it does: the next round starts clean.
  for (const L of [c.A, c.B]) await ok(L, 'POST', '/api/local/sent', { upto: Date.now() + 1000 });
  return { r, diff };
}
const side = (key) => REPLAY_NEXT[key].side;

test('a purchase added is made again, and nothing else changes', async (t) => {
  const c = await copies(t);
  for (const body of [
    { date: '2026-12-03', merchant: 'RA plain', amount: 12, category_id: c.cat, account_id: c.cash },
    { date: '2026-12-03', merchant: 'RA deposit', amount: 30, category_id: c.cat, account_id: c.cash, direction: 'in', notes: 'RA a note' },
    // Past the duplicate check onto cash, which no bank fills in: nothing to be twice.
    { date: '2026-12-03', merchant: 'RA forced', amount: 31, category_id: c.cat, account_id: c.cash, force: true },
  ]) {
    const { r, diff } = await across(c, (A) => ok(A, 'POST', '/api/transactions', body));
    assert.deepEqual([r.done, r.failed], [1, 0], JSON.stringify(r));
    const made = one(c.B, 'SELECT id FROM transactions WHERE merchant = ?', body.merchant);
    assert.ok(made, body.merchant);
    onlyThese(diff, made, side('POST /transactions'));
  }
});

test('a purchase added with anything more in what was sent is held, and B is unchanged', async (t) => {
  const c = await copies(t);
  // A field the route doesn't list (a split, a receipt, a transfer's other half as some future form might send) can't be
  // told apart with certainty: the whole change is held.
  const { r, diff } = await across(c, async (A) => {
    fs.appendFileSync(journal(A), JSON.stringify({ t: Date.now(), m: 'POST', p: '/transactions', id: 99999, b: { date: '2026-12-03', merchant: 'RA extra', amount: 4, category_id: c.cat, account_id: c.cash, parts: [{ amount: 2 }] } }) + '\n');
  });
  assert.deepEqual([r.done, r.failed], [0, 1], JSON.stringify(r));
  assert.deepEqual(strays(diff), []);
});

test('a purchase edited is made again, and nothing else changes', async (t) => {
  const c = await copies(t);
  for (const body of [{ notes: 'RA edited note' }, { merchant: 'RA renamed', amount: 6.5, date: '2026-12-04' }]) {
    const { r, diff } = await across(c, (A) => ok(A, 'PATCH', `/api/transactions/${c.shared}`, body));
    assert.deepEqual([r.done, r.failed], [1, 0], JSON.stringify(r));
    onlyThese(diff, c.shared, side('PATCH /transactions/:id'));
  }
  assert.equal(one(c.B, 'SELECT merchant FROM transactions WHERE id = ?', c.shared), 'RA renamed');
});

test('a purchase moved to another account, or kept from a split\'s parts, is held, and B is unchanged', async (t) => {
  const c = await copies(t);
  for (const body of [{ account_id: c.checking }, { waiting: false }, { notes: 'RA with a move', account_id: c.checking }]) {
    const { r, diff } = await across(c, (A) => ok(A, 'PATCH', `/api/transactions/${c.shared}`, body));
    assert.deepEqual([r.done, r.failed], [0, 1], `${JSON.stringify(body)}: ${JSON.stringify(r)}`);
    assert.deepEqual(strays(diff), [], JSON.stringify(body));
  }
});

test('a purchase\'s category set is made again, and nothing else changes', async (t) => {
  const c = await copies(t);
  const { r, diff } = await across(c, (A) => ok(A, 'POST', '/api/transactions/categorize', { ids: [c.shared], category_id: c.other }));
  assert.deepEqual([r.done, r.failed], [1, 0], JSON.stringify(r));
  onlyThese(diff, c.shared, side('POST /transactions/categorize'));
  assert.equal(one(c.B, 'SELECT category_id FROM transactions WHERE id = ?', c.shared), c.other);
});

// RH-7: "apply to all" changes every purchase at that shop and its rule, including ones only B has.
test('a category set for every purchase at a shop, or for several at once, is held, and B is unchanged', async (t) => {
  const c = await copies(t);
  const second = (await ok(c.A, 'POST', '/api/transactions', { date: '2026-12-01', merchant: 'RA second', amount: 3, category_id: c.cat, account_id: c.cash })).id;
  for (const body of [
    { ids: [c.shared], category_id: c.other, applyToMerchant: 'RA only on B' },
    { ids: [c.shared, second], category_id: c.other },
  ]) {
    const { r, diff } = await across(c, (A) => ok(A, 'POST', '/api/transactions/categorize', body));
    assert.deepEqual([r.done, r.failed], [0, 1], `${JSON.stringify(body)}: ${JSON.stringify(r)}`);
    assert.deepEqual(strays(diff), [], JSON.stringify(body));
  }
  assert.equal(one(c.B, "SELECT category_id FROM transactions WHERE merchant = 'RA only on B'"), c.cat);
});

// RH-1: starting zero-based budgeting over is declared as removing nothing, and wiped every assignment on B.
test('RH-1: starting zero-based budgets over on A is held; every assignment on B stays', async (t) => {
  const c = await copies(t);
  const { r, diff } = await across(c, (A) => ok(A, 'POST', '/api/zero/reset', {}));
  assert.deepEqual([r.done, r.failed], [0, 1], JSON.stringify(r));
  assert.deepEqual(strays(diff), []);
  assert.equal(one(c.B, 'SELECT count(*) FROM zero_assign'), 1);
});

// RH-2: a purchase made and its (absent) receipt removed was taken for a purchase made and removed, and both were left
// out. No pair is ever left out now: the purchase is made, and the receipt's removal is held and named.
test('RH-2: a purchase made and its receipt removed: the purchase is made on B, the removal listed', async (t) => {
  const c = await copies(t);
  const { r } = await across(c, async (A) => {
    const { id } = await ok(A, 'POST', '/api/transactions', { date: '2026-12-03', merchant: 'RA receipt gone', amount: 7, category_id: c.cat, account_id: c.cash });
    await ok(A, 'DELETE', `/api/transactions/${id}/receipt`);
  });
  assert.deepEqual([r.done, r.failed, r.still?.length], [1, 1, 1], JSON.stringify(r));
  assert.equal(one(c.B, "SELECT count(*) FROM transactions WHERE merchant = 'RA receipt gone'"), 1);
});

// The floor: with nothing listed, a batch of every kind writes nothing to B and lists every change.
test('with the list empty, nothing is written: every change is listed', async (t) => {
  const c = await copies(t, { LEDGER_REPLAY_NONE: '1' });
  const { r, diff } = await across(c, async (A) => {
    const { id } = await ok(A, 'POST', '/api/transactions', { date: '2026-12-03', merchant: 'RA floor', amount: 8, category_id: c.cat, account_id: c.cash });
    await ok(A, 'PATCH', `/api/transactions/${c.shared}`, { notes: 'RA floor note' });
    await ok(A, 'POST', '/api/transactions/categorize', { ids: [c.shared], category_id: c.other });
    await ok(A, 'POST', '/api/goals', { name: 'RA floor goal', target: 100 });
    await ok(A, 'POST', '/api/zero/reset', {});
    await ok(A, 'DELETE', `/api/transactions/${id}`);
  });
  assert.deepEqual([r.done, r.failed], [0, 6], JSON.stringify(r));
  assert.deepEqual(strays(diff), [], 'nothing written to B');
  const held = (await ok(c.B, 'GET', '/api/replay/held')).items;
  assert.equal(held.length, 6, JSON.stringify(held));
  assert.equal(held.filter((x) => x.removed).length, 1);
  assert.ok(held.every((x) => !/\$|\d+\.\d\d/.test(x.text)), 'no amounts in the list');
});

// The list of what wasn't made stays until the person has read it: across a restart (the app closed and opened), another
// Ledger taken in, and a second replay before they look. Read rows go; the rest stay.
test('the list of changes not made survives a restart, another Ledger taken in and a second replay, until read', async (t) => {
  const c = await copies(t);
  const held = async () => (await ok(c.B, 'GET', '/api/replay/held')).items;
  await across(c, async (A) => {
    await ok(A, 'POST', '/api/goals', { name: 'RA kept goal', target: 100 });
    await ok(A, 'POST', '/api/zero/reset', {});
  });
  assert.equal((await held()).length, 2);
  await c.B.restart();
  assert.equal((await held()).length, 2, 'after a restart');
  // Another Ledger taken in before the person looks: the other device's file put in place, as the apps do it.
  const theirs = path.join(c.B.dir, '..', `ra-theirs-${process.pid}.db`);
  dbRun(c.A, (d) => d.exec(`VACUUM INTO '${theirs.replace(/'/g, "''")}'`));
  await c.B.restart((dir) => {
    for (const x of ['', '-wal', '-shm']) fs.rmSync(path.join(dir, `ledger.db${x}`), { force: true });
    fs.renameSync(theirs, path.join(dir, 'ledger.db'));
  });
  assert.equal(one(c.B, "SELECT count(*) FROM goals WHERE name = 'RA kept goal'"), 1, 'B now holds the other device\'s Ledger');
  assert.equal((await held()).length, 2, 'after another Ledger was taken in');
  await across(c, (A) => ok(A, 'POST', '/api/goals', { name: 'RA second round', target: 50 }));
  const all = await held();
  assert.equal(all.length, 3, 'a second replay adds to the list');
  assert.ok(all[0].t <= all[1].t && all[1].t <= all[2].t, 'oldest first');
  const left = (await ok(c.B, 'POST', '/api/replay/held/read', { keys: all.slice(0, 2).map((x) => x.key) })).items;
  assert.deepEqual(left.map((x) => x.key), [all[2].key]);
  await c.B.restart();
  assert.deepEqual((await held()).map((x) => x.key), [all[2].key], 'read ones stay gone, the rest stays');
  // Reading the list is never itself a change to make again elsewhere.
  assert.ok(!fs.readFileSync(journal(c.B), 'utf8').includes('/replay/held'));
});

// ---- What B holds decides too: a change allowed by its body is held when the record on B is one it could leave wrong
// while changing only that one row, or isn't the record the person meant.

// The states of a purchase on B under which an edit or a category could be wrong with one row changed.
const STATES = {
  'a split\'s whole purchase': (d, c) => d.prepare("INSERT INTO transactions (account_id, date, merchant, amount, category_id, manual, split_of) VALUES (?, '2026-12-01', 'RA part', -2, ?, 1, ?)").run(c.cash, c.cat, c.shared),
  'a split\'s part': (d, c) => { const p = d.prepare("INSERT INTO transactions (account_id, date, merchant, amount, category_id, manual) VALUES (?, '2026-12-01', 'RA whole', -20, ?, 1)").run(c.cash, c.cat); d.prepare('UPDATE transactions SET split_of = ? WHERE id = ?').run(Number(p.lastInsertRowid), c.shared); },
  'a side of a transfer': (d, c) => { const p = d.prepare("INSERT INTO transactions (account_id, date, merchant, amount, category_id, manual) VALUES (?, '2026-12-01', 'RA other side', 5, ?, 1)").run(c.checking, c.cat); d.prepare('UPDATE transactions SET pair = ? WHERE id = ?').run(Number(p.lastInsertRowid), c.shared); },
  'waiting for the bank': (d, c) => d.prepare('UPDATE transactions SET waiting = 1 WHERE id = ?').run(c.shared),
  'still pending at the bank': (d, c) => d.prepare('UPDATE transactions SET pending = 1 WHERE id = ?').run(c.shared),
  'marked as not paying a bill': (d, c) => d.prepare("INSERT INTO bill_unpaired (tx_id, name) VALUES (?, 'ra bill')").run(c.shared),
  'paying a gig': (d, c) => d.prepare("INSERT INTO gig_jobs (name, amount, date, done, created, paid_tx) VALUES ('RA gig', 5, '2026-12-01', 1, '2026-12-01', ?)").run(c.shared),
  // The purchase a credit (money back) on both copies; only B has statement credits on that card.
  'a credit on a card with statement credits': (d, c) => { dbRun(c.A, (a) => a.prepare('UPDATE transactions SET amount = 5 WHERE id = ?').run(c.shared)); d.prepare('UPDATE transactions SET amount = 5 WHERE id = ?').run(c.shared); d.prepare("INSERT INTO card_credits (account_id, name, amount) VALUES (?, 'RA credit', 5)").run(one(c.B, 'SELECT account_id FROM transactions WHERE id = ?', c.shared)); },
};
test('an edit or a category of a purchase that B holds split, as a transfer, waiting, pending, against a bill, a gig or a card credit is held, and B is unchanged', async (t) => {
  for (const [state, make] of Object.entries(STATES)) {
    for (const [what, act] of [
      ['an edit', (c) => (A) => ok(A, 'PATCH', `/api/transactions/${c.shared}`, { merchant: 'RA should not land', amount: 7 })],
      ['a category', (c) => (A) => ok(A, 'POST', '/api/transactions/categorize', { ids: [c.shared], category_id: c.other })],
    ]) {
      const c = await copies(t);
      dbRun(c.B, (d) => make(d, c));
      const { r, diff } = await across(c, act(c));
      assert.deepEqual([r.done, r.failed], [0, 1], `${what}, ${state}: ${JSON.stringify(r)}`);
      assert.deepEqual(strays(diff), [], `${what}, ${state}`);
    }
  }
});

test('a purchase paying a bill on B is held from an edit or a category', async (t) => {
  const c = await copies(t);
  // A monthly bill that the shared purchase pays on B (found by its name and amount, server/recurring.js).
  // The purchase the same on both copies; only B has the bill it pays.
  for (const L of [c.A, c.B]) dbRun(L, (d) => d.prepare('UPDATE transactions SET merchant = ?, amount = -80, date = ?, account_id = ?, waiting = 0 WHERE id = ?').run('RA Power Company', '2026-12-05', c.checking, c.shared));
  await ok(c.B, 'POST', '/api/recurrings', { name: 'RA Power Company', amount: 80, day: 5, category_id: c.cat });
  // Which purchase pays it, as the engine works it out (getRecurrings), read on B's own folder.
  const paid = Number(execFileSync(process.execPath, ['--input-type=module', '-e', "const { getRecurrings } = await import('./server/recurring.js'); console.log(getRecurrings().find((b) => b.name === 'RA Power Company')?.paid_tx ?? '')"], { env: { ...process.env, LEDGER_DATA_DIR: c.B.dir, LEDGER_TEST: '1' }, cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), '..') }).toString().trim().split('\n').pop());
  if (paid !== c.shared) { t.skip(`B's bill isn't found paid by the purchase here (${paid}), so this state can't be shown`); return; }
  const { r, diff } = await across(c, (A) => ok(A, 'PATCH', `/api/transactions/${c.shared}`, { notes: 'RA should not land' }));
  assert.deepEqual([r.done, r.failed], [0, 1], JSON.stringify(r));
  assert.deepEqual(strays(diff), []);
});

test('a purchase added past the duplicate check onto an account the bank fills in is held', async (t) => {
  const c = await copies(t);
  const { r, diff } = await across(c, (A) => ok(A, 'POST', '/api/transactions', { date: '2026-12-03', merchant: 'RA forced bank', amount: 31, category_id: c.cat, account_id: c.checking, force: true }));
  assert.deepEqual([r.done, r.failed], [0, 1], JSON.stringify(r));
  assert.deepEqual(strays(diff), []);
});

test('the category and account named are the ones the person saw: renamed or removed on B, the change is held', async (t) => {
  const cases = [
    ['an add, its category renamed on B', (d, c) => d.prepare('UPDATE categories SET name = ? WHERE id = ?').run('RA renamed category', c.cat), (c) => (A) => ok(A, 'POST', '/api/transactions', { date: '2026-12-03', merchant: 'RA add', amount: 4, category_id: c.cat, account_id: c.cash })],
    ['an add, its category removed on B', (d, c) => { d.prepare('UPDATE transactions SET category_id = ? WHERE category_id = ?').run(c.other, c.cat); d.prepare('DELETE FROM zero_assign WHERE category_id = ?').run(c.cat); d.prepare('UPDATE rules SET category_id = ? WHERE category_id = ?').run(c.other, c.cat); d.prepare('DELETE FROM categories WHERE id = ?').run(c.cat); }, (c) => (A) => ok(A, 'POST', '/api/transactions', { date: '2026-12-03', merchant: 'RA add', amount: 4, category_id: c.cat, account_id: c.cash })],
    ['an add, its category another kind on B', (d, c) => d.prepare("UPDATE categories SET kind = 'income' WHERE id = ?").run(c.cat), (c) => (A) => ok(A, 'POST', '/api/transactions', { date: '2026-12-03', merchant: 'RA add', amount: 4, category_id: c.cat, account_id: c.cash })],
    ['an add, its account renamed on B', (d, c) => d.prepare('UPDATE accounts SET name = ? WHERE id = ?').run('RA renamed wallet', c.cash), (c) => (A) => ok(A, 'POST', '/api/transactions', { date: '2026-12-03', merchant: 'RA add', amount: 4, category_id: c.cat, account_id: c.cash })],
    ['a category, the one chosen renamed on B', (d, c) => d.prepare('UPDATE categories SET name = ? WHERE id = ?').run('RA renamed other', c.other), (c) => (A) => ok(A, 'POST', '/api/transactions/categorize', { ids: [c.shared], category_id: c.other })],
  ];
  for (const [what, make, act] of cases) {
    const c = await copies(t);
    dbRun(c.B, (d) => make(d, c));
    const { r, diff } = await across(c, act(c));
    assert.deepEqual([r.done, r.failed], [0, 1], `${what}: ${JSON.stringify(r)}`);
    assert.deepEqual(strays(diff), [], what);
  }
});

test('the list is one for the device: another Ledger in place keeps every unread row, and Ledger itself never clears it', async (t) => {
  const c = await copies(t);
  const held = async () => (await ok(c.B, 'GET', '/api/replay/held')).items;
  await across(c, (A) => ok(A, 'POST', '/api/goals', { name: 'RA mine', target: 100 }));
  assert.equal((await held()).length, 1);
  // Another household's Ledger put in place (the app asks for the list to be read first; the engine never drops it).
  const other = await sample(t, local), elsewhere = path.join(c.B.dir, '..', `ra-other-${process.pid}.db`);
  dbRun(other, (d) => d.exec(`VACUUM INTO '${elsewhere.replace(/'/g, "''")}'`));
  await c.B.restart((dir) => { for (const x of ['', '-wal', '-shm']) fs.rmSync(path.join(dir, `ledger.db${x}`), { force: true }); fs.renameSync(elsewhere, path.join(dir, 'ledger.db')); });
  assert.equal((await held()).length, 1, 'the unread row is still listed');
  assert.equal(one(c.B, "SELECT count(*) FROM settings WHERE key = 'ledger_id'"), 0, 'no Ledger number is written');
});

test('a full list stops the replay unfinished, says so, and drops nothing; it finishes once the list is read', async (t) => {
  const c = await copies(t, { LEDGER_HELD_MOST: '2' });
  const held = async () => (await ok(c.B, 'GET', '/api/replay/held')).items;
  await across(c, (A) => ok(A, 'POST', '/api/goals', { name: 'RA one', target: 1 }));
  await across(c, (A) => ok(A, 'POST', '/api/goals', { name: 'RA two', target: 2 }));
  assert.equal((await held()).length, 2);
  fs.writeFileSync(journal(c.A), '');
  await ok(c.A, 'POST', '/api/goals', { name: 'RA three', target: 3 });
  await new Promise((go) => setTimeout(go, 200));
  fs.copyFileSync(journal(c.A), journal(c.B));
  const full = await c.B.call('POST', '/api/local/replay', { since: 0 });
  assert.ok(full.status >= 500, `refused: ${full.status} ${full.text}`);
  assert.match(full.text, /full/);
  assert.equal((await held()).length, 2, 'nothing dropped');
  assert.notEqual(JSON.parse(fs.readFileSync(path.join(c.B.dir, 'unsent.replaying.json'), 'utf8')).done, true, 'not finished');
  await ok(c.B, 'POST', '/api/replay/held/read', { keys: (await held()).map((x) => x.key) });
  const again = await replay(c.B);
  assert.deepEqual([again.done, again.failed], [0, 1], JSON.stringify(again));
  assert.equal((await held()).length, 1);
});

test('a list that can\'t be written stops the replay unfinished; it finishes, with the list, once it can be', async (t) => {
  const c = await copies(t);
  const file = path.join(c.B.dir, 'held.json');
  fs.mkdirSync(file);   // where the list goes, a folder: it can't be written
  fs.writeFileSync(journal(c.A), '');
  await ok(c.A, 'POST', '/api/goals', { name: 'RA unwritten', target: 3 });
  await new Promise((go) => setTimeout(go, 200));
  fs.copyFileSync(journal(c.A), journal(c.B));
  const r = await c.B.call('POST', '/api/local/replay', { since: 0 });
  assert.ok(r.status >= 500, `refused: ${r.status} ${r.text}`);
  assert.notEqual(JSON.parse(fs.readFileSync(path.join(c.B.dir, 'unsent.replaying.json'), 'utf8')).done, true, 'not finished');
  fs.rmSync(file, { recursive: true });
  const again = await replay(c.B);
  assert.deepEqual([again.done, again.failed], [0, 1], JSON.stringify(again));
  assert.equal((await ok(c.B, 'GET', '/api/replay/held')).items.length, 1);
});

// Cases found by review of the allowlist: each states what must happen, and each failed before its fix.
const held = async (L) => (await ok(L, 'GET', '/api/replay/held')).items || [];

test('AA-1: a purchase removed on B and typed again under the same number keeps B\'s, from an edit and from a category', async (t) => {
  for (const kind of ['edit', 'category']) {
    const A = await sample(t, local), B = await sample(t, local);
    const cat = one(A, "SELECT min(id) FROM categories WHERE kind = 'expense'"), other = one(A, "SELECT max(id) FROM categories WHERE kind = 'expense'"), cash = one(A, "SELECT min(id) FROM accounts WHERE type = 'cash'");
    const body = { date: '2026-12-04', merchant: 'AA1 twin', amount: 6, category_id: cat, account_id: cash };
    const ids = [];
    for (const L of [A, B]) ids.push((await ok(L, 'POST', '/api/transactions', body)).id);
    assert.equal(ids[0], ids[1], 'one number on both');
    const id = ids[0];
    // On B: removed, then the same purchase typed again; it takes the freed number.
    await ok(B, 'DELETE', `/api/transactions/${id}`);
    const again = (await ok(B, 'POST', '/api/transactions', { ...body, force: true })).id;
    assert.equal(again, id, 'the number used again');
    const before = one(B, 'SELECT json_object(\'amount\', amount, \'category_id\', category_id) FROM transactions WHERE id = ?', id);
    const { r } = await across({ A, B }, (L) => kind === 'edit' ? ok(L, 'PATCH', `/api/transactions/${id}`, { amount: 60 }) : ok(L, 'POST', '/api/transactions/categorize', { ids: [id], category_id: other }));
    assert.deepEqual([r.done, r.failed], [0, 1], `${kind}: ${JSON.stringify(r)}`);
    assert.equal(one(B, 'SELECT json_object(\'amount\', amount, \'category_id\', category_id) FROM transactions WHERE id = ?', id), before, `${kind}: B's purchase unchanged`);
  }
});

test('AA-2: a purchase added onto an account B leaves out of spending, or one a deduction rule on B matches, is held', async (t) => {
  for (const kind of ['off budget', 'deduct rule']) {
    const c = await copies(t);
    if (kind === 'off budget') await ok(c.B, 'PATCH', `/api/accounts/${c.checking}/budget`, { out: true });
    else dbRun(c.B, (d) => d.prepare("INSERT INTO deduct_rules (merchant, pct, kind, gig_id) VALUES ('AA2%', 50, 'business', NULL)").run());
    const { r, diff } = await across(c, (A) => ok(A, 'POST', '/api/transactions', { date: '2026-12-05', merchant: 'AA2 shop', amount: 20, category_id: c.cat, account_id: c.checking }));
    assert.deepEqual([r.done, r.failed], [0, 1], `${kind}: ${JSON.stringify(r)}`);
    // Made and taken back in one savepoint: not even the purchases' running count moved.
    assert.deepEqual(strays(diff), [], `${kind}: B unchanged`);
    assert.equal(one(c.B, "SELECT count(*) FROM transactions WHERE merchant = 'AA2 shop'"), 0, kind);
  }
});

test('AA-3: one batch longer than the list can hold goes on once the list is read, each change listed once', async (t) => {
  const c = await copies(t, { LEDGER_HELD_MOST: '2', LEDGER_TEST: '1' });
  fs.writeFileSync(journal(c.A), '');
  for (const name of ['AA3 one', 'AA3 two', 'AA3 three']) await ok(c.A, 'POST', '/api/goals', { name, target: 10 });
  await new Promise((go) => setTimeout(go, 300));
  fs.copyFileSync(journal(c.A), journal(c.B));
  const seen = new Set(), statuses = [];
  for (let round = 0; round < 4; round++) {
    const r = await c.B.call('POST', '/api/local/replay', { since: 0 });
    statuses.push(r.status);
    const items = await held(c.B);
    for (const x of items) { assert.ok(!seen.has(x.key), 'listed once'); seen.add(x.key); }
    if (items.length) await ok(c.B, 'POST', '/api/replay/held/read', { keys: items.map((x) => x.key) });
    if (r.status === 200) break;
    await c.B.restart();
  }
  assert.equal(seen.size, 3, `every change listed: ${seen.size}, answers ${statuses}`);
});

test('AA-4: a full list keeps every row: nothing is dropped to make room, across another Ledger in place and a restart', async (t) => {
  const c = await copies(t, { LEDGER_HELD_MOST: '2', LEDGER_TEST: '1' });
  for (const name of ['AA4 one', 'AA4 two']) await across(c, (A) => ok(A, 'POST', '/api/goals', { name, target: 10 }));
  const first = (await held(c.B)).map((x) => x.key);
  assert.equal(first.length, 2);
  const other = await sample(t, local), elsewhere = path.join(c.B.dir, '..', `aa4-other-${process.pid}.db`);
  dbRun(other, (d) => d.exec(`VACUUM INTO '${elsewhere.replace(/'/g, "''")}'`));
  await c.B.restart((dir) => { for (const x of ['', '-wal', '-shm']) fs.rmSync(path.join(dir, `ledger.db${x}`), { force: true }); fs.renameSync(elsewhere, path.join(dir, 'ledger.db')); });
  fs.writeFileSync(journal(c.B), JSON.stringify({ t: Date.now(), m: 'POST', p: '/goals', b: { name: 'AA4 other', target: 5 } }) + '\n');
  const r = await c.B.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(r.status, 503, 'the list is full: the replay waits, unfinished');
  await c.B.restart();
  assert.deepEqual((await held(c.B)).map((x) => x.key), first, 'both unread rows are still there, none replaced');
});

test('AA-5: an older Ledger, as released (nothing made again): starting writes nothing, and replaying writes only the batch mark', async (t) => {
  const c = await copies(t, { LEDGER_REPLAY_NEXT: '0' });
  const before = dump(c.B);
  await c.B.restart();
  assert.deepEqual(strays(changes(before, dump(c.B))), [], 'starting wrote nothing');
  const { r, diff } = await across(c, async (A) => {
    await ok(A, 'POST', '/api/transactions', { date: '2026-12-03', merchant: 'AA5 add', amount: 8, category_id: c.cat, account_id: c.cash });
    await ok(A, 'POST', '/api/goals', { name: 'AA5 goal', target: 10 });
  });
  assert.deepEqual([r.done, r.failed], [0, 2], JSON.stringify(r));
  assert.deepEqual(strays(changes(before, dump(c.B))), [], 'only the batch mark');
  assert.deepEqual(strays(diff), [], 'the replay wrote nothing');
  assert.equal(one(c.B, "SELECT count(*) FROM settings WHERE key = 'ledger_id'"), 0, 'no Ledger number');
  // Each is listed to enter again; the purchase with its amount and category, so the list alone is enough.
  const rows = await held(c.B);
  const buy = rows.find((x) => /AA5 add/.test(x.label)), goal = rows.find((x) => /AA5 goal/.test(x.label));
  assert.equal(buy?.amount, 8, JSON.stringify(rows));
  assert.equal(buy?.cat, one(c.B, 'SELECT name FROM categories WHERE id = ?', c.cat));
  assert.ok(goal && goal.amount === undefined && goal.cat === undefined, 'a goal carries no amount');
  assert.equal(buy.label, 'Purchase added · AA5 add', 'what happened, then to what');
  assert.equal(goal.label, 'Goal added · AA5 goal', 'a row with no amount says what happened');
});

test('AA-4: a list from an earlier version, its rows with and without a Ledger number, is kept and shown, not dropped', async (t) => {
  const c = await copies(t);
  fs.writeFileSync(path.join(c.B.dir, 'held.json'), JSON.stringify([
    { key: 'old:1', t: 1, removed: false, text: 'the savings goal “Old” you added', label: 'Goal · Old' },
    { key: 'old:2', t: 2, removed: true, text: 'a goal you removed', label: 'Removed: a goal', l: 'aaaaaaaaaaaaaaaa' },
    { key: 'old:3', t: 3, removed: false, text: 'the savings goal “Elsewhere” you added', label: 'Goal · Elsewhere', l: 'bbbbbbbbbbbbbbbb' },
  ]));
  assert.deepEqual((await held(c.B)).map((x) => x.key), ['old:1', 'old:2', 'old:3']);
  await across(c, (A) => ok(A, 'POST', '/api/goals', { name: 'AA4 new', target: 10 }));
  assert.equal((await held(c.B)).length, 4, 'the old rows are still there after a new one is added');
  await ok(c.B, 'POST', '/api/replay/held/read', { keys: ['old:2', 'old:3'] });
  const left = (await held(c.B)).map((x) => x.key);
  assert.equal(left.length, 2, 'read rows go, whatever number they carried');
  assert.equal(left[0], 'old:1');
});

test('RA-5: a receipt removed is listed as the receipt, never as the purchase', async (t) => {
  const c = await copies(t);
  await across(c, async (A) => {
    const { id } = await ok(A, 'POST', '/api/transactions', { date: '2026-12-03', merchant: 'RA5 shop', amount: 7, category_id: c.cat, account_id: c.cash });
    await ok(A, 'DELETE', `/api/transactions/${id}/receipt`);
  });
  const gone = (await held(c.B)).filter((x) => x.removed);
  assert.equal(gone.length, 1);
  assert.match(gone[0].text, /^the RA5 shop receipt you removed/, JSON.stringify(gone[0]));
  assert.equal(gone[0].label, 'Receipt removed · RA5 shop');
  assert.doesNotMatch(gone[0].text, /purchase/);
});
