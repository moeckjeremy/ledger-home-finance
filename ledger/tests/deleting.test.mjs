// Removing things (2026-12-08, from a checklist's "tests for anything that deletes data"): only what was added by hand
// can be removed, nothing else goes with it but what belongs to it, and Undo puts it back whole; a category's
// purchases move to Other and come back with Undo; and "Delete everything" works only on a family copy, only with the
// words typed out and the password, and leaves an empty copy that still needs its setup code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

const today = () => new Date().toISOString().slice(0, 10);
const rowsOf = (body) => (Array.isArray(body) ? body : body.rows || body.transactions || []);
const allTx = async (L) => rowsOf((await L.call('GET', '/api/transactions?range=all')).body);
const listOf = (body, key) => (Array.isArray(body) ? body : body[key]);

test('a purchase, an account and a category: only what may go goes, and Undo puts it back', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const before = await allTx(L);
  const fromBank = before.find((r) => !r.manual && !r.pending);
  assert.ok(fromBank, 'the sample has purchases from the bank');
  assert.equal((await L.call('DELETE', `/api/transactions/${fromBank.id}`)).status, 400, 'what the bank sent cannot be removed');
  assert.equal((await allTx(L)).length, before.length);

  // A purchase added by hand: removed alone, then put back as it was.
  const cat = listOf((await L.call('GET', '/api/categories')).body, 'categories').find((c) => c.kind === 'expense');
  const added = await L.call('POST', '/api/transactions', { account_id: fromBank.account_id, date: today(), merchant: 'Periwinkle Bakery', amount: 12.5, category_id: cat.id });
  assert.ok(added.status < 300, added.text);
  const mine = (await allTx(L)).find((r) => r.merchant === 'Periwinkle Bakery');
  const gone = await L.call('DELETE', `/api/transactions/${mine.id}`);
  assert.equal(gone.status, 200);
  const after = await allTx(L);
  assert.equal(after.length, before.length, 'only the one purchase went');
  assert.ok(!after.some((r) => r.merchant === 'Periwinkle Bakery'));
  assert.equal((await L.call('POST', '/api/undo', { token: gone.body.undo })).status, 200);
  const back = (await allTx(L)).find((r) => r.merchant === 'Periwinkle Bakery');
  assert.ok(back, 'Undo put it back');
  assert.deepEqual([back.amount, back.date, back.category_id, back.account_id], [mine.amount, mine.date, mine.category_id, mine.account_id]);
  assert.equal((await L.call('POST', '/api/undo', { token: gone.body.undo })).status, 400, 'an Undo is used once');

  // Accounts: one with purchases stays; one added by hand with none can go, and comes back with Undo.
  assert.equal((await L.call('DELETE', `/api/accounts/${fromBank.account_id}`)).status, 400);
  const made = await L.call('POST', '/api/setup/account', { name: 'Marigold Savings', type: 'savings', balance: 50 });
  assert.equal(made.status, 200, made.text);
  const names = async () => listOf((await L.call('GET', '/api/accounts')).body, 'accounts').map((a) => a.name);
  const dropped = await L.call('DELETE', `/api/accounts/${made.body.id}`);
  assert.equal(dropped.status, 200, dropped.text);
  assert.ok(!(await names()).includes('Marigold Savings'));
  assert.equal((await L.call('POST', '/api/undo', { token: dropped.body.undo })).status, 200);
  assert.ok((await names()).includes('Marigold Savings'), 'Undo put the account back');

  // A category: its purchases move to Other, and Undo puts them back in it.
  const inCat = (await allTx(L)).filter((r) => r.category_id === cat.id).map((r) => r.id).sort();
  assert.ok(inCat.length > 0);
  const removed = await L.call('DELETE', `/api/categories/${cat.id}`);
  assert.equal(removed.status, 200, removed.text);
  assert.equal(removed.body.to, 'Other');
  assert.ok(!(await allTx(L)).some((r) => r.category_id === cat.id));
  assert.equal((await L.call('POST', '/api/undo', { token: removed.body.undo })).status, 200);
  assert.deepEqual((await allTx(L)).filter((r) => r.category_id === cat.id).map((r) => r.id).sort(), inCat, 'every purchase is back in its category');
  assert.equal(L.errors().includes('Error'), false, L.errors());
});

test('"Delete everything": never on the owner\'s own copy; on a family copy only with the words and the password', async (t) => {
  // The owner's own copy (no setup code) can't be erased from the page at all.
  const own = await startLedger();
  assert.equal((await own.call('POST', '/api/auth/erase', { confirm: 'delete everything' })).status, 400);
  await own.stop();

  const CODE = 'family-setup-code-for-tests-2', PASSWORD = 'a test password 1';
  const L = await startLedger({ LEDGER_SETUP_CODE: CODE });
  assert.equal((await L.call('POST', '/api/auth/setup', { code: CODE, password: PASSWORD })).status, 200);
  const login = await fetch(L.url + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const erase = (body, c = cookie) => fetch(L.url + '/api/auth/erase', { method: 'POST', headers: { 'content-type': 'application/json', ...(c ? { cookie: c } : {}) }, body: JSON.stringify(body) }).then((r) => r.status);
  const made = await fetch(L.url + '/api/setup/account', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Marigold Checking', type: 'checking', balance: 10 }) });
  assert.equal(made.status, 200);

  assert.equal(await erase({ confirm: 'delete everything', password: PASSWORD }, null), 401, 'not without a sign-in');
  assert.equal(await erase({ confirm: 'delete it', password: PASSWORD }), 400, 'not without the words');
  assert.equal(await erase({ confirm: 'delete everything', password: 'not the password' }), 401, 'not without the password');
  const accounts = await (await fetch(L.url + '/api/accounts', { headers: { cookie } })).json();
  assert.ok(listOf(accounts, 'accounts').some((a) => a.name === 'Marigold Checking'), 'nothing was removed by the refusals');

  // Files beside the database that hold some of the Ledger: the earlier one set aside by a bring-in, and the notes of
  // changes not yet passed on. They go too.
  const fs = await import('node:fs'), path = await import('node:path');
  const beside = ['ledger-before-restore.db', 'ledger-before-restore.db-wal', 'ledger-before-restore.db.new-abc123abc123abc123abc123', 'unsent.jsonl', 'unsent.jsonl.tmp', 'unsent.replaying.json', 'unsent.replaying.json.tmp', 'held.json', 'held.json.tmp', 'changed-user', 'changed-auto'];
  for (const f of beside) fs.writeFileSync(path.join(L.dir, f), 'made-up');
  fs.writeFileSync(path.join(L.dir, 'options.json'), '{}');   // not Ledger's: stays
  // Not Ledger's either, though named like it: a note and a folder with something in it.
  fs.writeFileSync(path.join(L.dir, 'ledger.db-notes.txt'), 'kept by hand');
  fs.mkdirSync(path.join(L.dir, 'ledger.db-archive'));
  fs.writeFileSync(path.join(L.dir, 'ledger.db-archive', 'old.db'), 'kept by hand');
  fs.writeFileSync(path.join(L.dir, 'ledger-before-restore.db.new-notes.txt'), 'kept by hand');
  // Named almost like a waiting Undo copy (a letter more or less, or not its 24 hex letters): not Ledger's either.
  const near = ['ledger-before-restore.db.new-abc123abc123abc123abc123a', 'ledger-before-restore.db.new-abc123abc123abc123abc12', 'ledger-before-restore.db.new-' + 'z'.repeat(24), 'ledger-before-restore.db.new-abc123abc123abc123abc123.notes'];
  for (const f of near) fs.writeFileSync(path.join(L.dir, f), 'kept by hand');
  const theirs = ['options.json', 'ledger.db-notes.txt', 'ledger.db-archive', 'ledger-before-restore.db.new-notes.txt', ...near];
  assert.equal(await erase({ confirm: 'Delete everything', password: PASSWORD }), 200);
  await new Promise((r) => setTimeout(r, 1500));       // it stops itself; whatever runs it starts it again
  await L.stop({ keep: true });
  const left = fs.readdirSync(L.dir).sort();
  assert.deepEqual(left.filter((n) => !theirs.includes(n) && n !== 'carry.json'), [], `only what isn't Ledger's and the carried settings remain: ${left}`);
  for (const n of theirs) assert.ok(left.includes(n), `${n}, which is not Ledger's, stays`);
  assert.equal(fs.readFileSync(path.join(L.dir, 'ledger.db-archive', 'old.db'), 'utf8'), 'kept by hand', 'and what is inside it');
  const again = await startLedger({ LEDGER_SETUP_CODE: CODE }, { dir: L.dir });
  t.after(() => again.stop());
  const status = (await again.call('GET', '/api/auth/status')).body;
  assert.equal(status.passwordSet, false, 'the password went with everything else');
  assert.equal(status.needsSetupCode, true, 'the empty copy still needs its setup code');
  assert.equal((await again.call('GET', '/api/accounts')).status, 401, 'and opens nothing until then');
});
