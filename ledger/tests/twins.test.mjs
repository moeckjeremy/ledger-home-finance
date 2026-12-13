// A bank disconnected and connected again at SimpleFIN lists every account under a new id (2026-12-05: a household's
// Ledger, moved to an iPhone, then reconnected at SimpleFIN the same day, had every account doubled with its history
// again). Today's code carries each account on in the one it already has, and a Ledger the older code doubled is
// folded back by itself on its next update. Nothing here reaches the internet: the bank is a stand-in on this machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BEFORE_FIX = '2a6f98e';   // main just before the fix: it made the twins
const DAY = 86400;
const now = Math.floor(Date.now() / 1000);

// Five accounts at one bank, each with six purchases over the last three months.
const NAMES = [['Harbor Checking', 1200], ['Harbor Savings', 5000], ['Harbor Cash Rewards', -300], ['Harbor Travel Card', -200], ['Harbor Auto Loan', -8000]];
function listing(prefix, names = NAMES) {
  return names.map(([name, balance], i) => ({
    id: `${prefix}-${i}`, name, conn_id: 'c1', currency: 'USD', balance: String(balance), 'balance-date': now,
    transactions: Array.from({ length: 6 }, (_, k) => ({ id: `${prefix}-${i}-${k}`, posted: now - k * 15 * DAY - 3600, amount: (-(10 * (i + 1) + k + 0.25)).toFixed(2), description: `Corner Grocery ${i}${k}` })),
  }));
}

async function standIn() {
  const bank = { accounts: [] };
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ errors: [], accounts: bank.accounts, connections: [{ conn_id: 'c1', name: 'Harbor Bank' }] }));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  bank.url = `http://bank-user:bank-pass@127.0.0.1:${server.address().port}/simplefin`;
  bank.close = () => new Promise((ok) => server.close(ok));
  return bank;
}
// TWINS_PHONE=<the phone pack's app folder> TWINS_NODE=<Node 18> runs today's code as the iPhone app does (Node 18,
// --jitless, sql.js): `npm run test:phone-twins` in the app repository's notes. The older code always runs here.
const PHONE = process.env.TWINS_PHONE ? { cwd: process.env.TWINS_PHONE, node: process.env.TWINS_NODE, args: ['--jitless'] } : {};
const PHONE_ENV = process.env.TWINS_PHONE ? { LEDGER_LOCAL_SECRET: 'twinstwinstwinstwinstwinstwinstwins', LEDGER_PHONE_SNAPSHOT_MS: '20', NODE_ENV: 'production' } : {};
const settle = () => new Promise((r) => setTimeout(r, process.env.TWINS_PHONE ? 400 : 0));   // the phone engine writes its file a moment later
const put = (dir, key, value) => { const d = new DatabaseSync(path.join(dir, 'ledger.db')); try { d.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value); } finally { d.close(); } };
const read = (dir, sql, ...a) => { const d = new DatabaseSync(path.join(dir, 'ledger.db')); try { return d.prepare(sql).all(...a).map((r) => ({ ...r })); } finally { d.close(); } };

// A Ledger connected to the stand-in. `code` runs older code unpacked from git.
async function connected(bank, { dir, code } = {}) {
  const how = code ? [{}, { cwd: code }] : [PHONE_ENV, PHONE];
  let L = await startLedger(how[0], { dir, ...how[1] });
  await L.stop({ keep: true });
  put(L.dir, 'simplefin_access', bank.url);
  L = await startLedger(how[0], { dir: L.dir, ...how[1] });
  return L;
}
async function sync(L) { const r = await L.call('POST', '/api/simplefin/sync'); assert.equal(r.status, 200, r.text); await settle(); return r.body; }

// Started again on the same folder with the day's count of SimpleFIN checks cleared (it allows 12 a day, and the
// first update alone asks several times), under the older code or today's.
async function again(L, code) {
  await L.stop({ keep: true });
  put(L.dir, 'simplefin_asks', 'null');
  return code ? startLedger({}, { dir: L.dir, cwd: code }) : startLedger(PHONE_ENV, { dir: L.dir, ...PHONE });
}

function oldCode() {
  const code = mkdtempSync(path.join(tmpdir(), 'ledger-old-'));
  execFileSync('sh', ['-c', `git -C "${root}" archive ${BEFORE_FIX} server package.json | tar -x -C "${code}"`]);
  symlinkSync(path.join(root, 'node_modules'), path.join(code, 'node_modules'));
  mkdirSync(path.join(code, 'dist'));
  writeFileSync(path.join(code, 'dist', 'index.html'), '<!doctype html><title>old</title>');
  return code;
}

const months = () => [0, 1, 2, 3].map((k) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
// What the bank's own rows add up to, month by month, and net worth: what a doubling changes and a fold must restore.
async function figures(L) {
  const out = { net: (await L.call('GET', '/api/summary')).body.netWorth, months: {} };
  for (const m of months()) {
    const s = (await L.call('GET', `/api/summary?month=${m}`)).body;
    out.months[m] = s.spent;
  }
  const r = read(L.dir, "SELECT COUNT(*) n, ROUND(SUM(amount), 2) s FROM transactions WHERE sfin_id IS NOT NULL AND sfin_id NOT LIKE 'csv:%'")[0];
  out.rows = r.n; out.sum = r.s;
  return out;
}

test('a bank reconnected the same day: each account carries on, nothing is listed twice', async (t) => {
  const bank = await standIn();
  const L = await connected(bank);
  t.after(async () => { await L.stop(); await bank.close(); });
  bank.accounts = listing('old', NAMES.slice(0, 1));
  bank.accounts[0].transactions = bank.accounts[0].transactions.slice(0, 3);
  await sync(L);
  const [before] = read(L.dir, 'SELECT id FROM accounts WHERE sfin_id IS NOT NULL');
  // Reconnected at SimpleFIN: the same account and the same three purchases, all under new ids.
  bank.accounts = listing('new', NAMES.slice(0, 1));
  bank.accounts[0].transactions = bank.accounts[0].transactions.slice(0, 3);
  await sync(L);
  const accts = read(L.dir, 'SELECT id, sfin_id FROM accounts WHERE sfin_id IS NOT NULL OR feed_left IS NOT NULL');
  assert.deepEqual(accts, [{ id: before.id, sfin_id: 'new-0' }], 'one account, the same one, now under the new id');
  const rows = read(L.dir, 'SELECT sfin_id FROM transactions WHERE account_id = ? ORDER BY sfin_id', before.id).map((r) => r.sfin_id);
  assert.deepEqual(rows, ['new-0:new-0-0', 'new-0:new-0-1', 'new-0:new-0-2'], 'three transactions, not six, each now known by its new id');
});

test('a Ledger the older code doubled is folded back on its next update', async (t) => {
  const bank = await standIn();
  const code = oldCode();
  let L = await connected(bank, { code });
  t.after(async () => { await L.stop(); await bank.close(); rmSync(code, { recursive: true, force: true }); });

  // The older code: connected, then reconnected at SimpleFIN, which made a twin of each account.
  bank.accounts = listing('old');
  await sync(L);
  const olds = read(L.dir, 'SELECT id, name FROM accounts WHERE sfin_id IS NOT NULL ORDER BY id');
  assert.equal(olds.length, 5);
  const goal = await L.call('POST', '/api/goals', { name: 'Trip', target: 1000, account_id: olds[1].id });
  assert.equal(goal.status, 200, goal.text);
  const clean = await figures(L);
  assert.ok(Object.values(clean.months).some((v) => v > 0), 'the bank\'s purchases count as spending, so the comparison below means something');
  bank.accounts = listing('new');
  await sync(L);
  const twins = read(L.dir, 'SELECT id, name FROM accounts WHERE sfin_id LIKE \'new-%\' ORDER BY id');
  assert.equal(twins.length, 5, 'the older code made five twins');
  const doubled = await figures(L);
  assert.equal(doubled.rows, clean.rows * 2, 'every purchase is there twice');
  // A purchase typed on a twin after the doubling.
  const cat = read(L.dir, "SELECT id FROM categories WHERE kind = 'expense' ORDER BY id LIMIT 1")[0].id;
  const today = new Date(); const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const typed = await L.call('POST', '/api/transactions', { date: day, merchant: 'Farmers Market', amount: 7.5, category_id: cat, account_id: twins[0].id, force: true });
  assert.equal(typed.status, 200, typed.text);
  await settle();
  await L.stop({ keep: true });

  // Today's code, on the next update.
  L = await startLedger(PHONE_ENV, { dir: L.dir, ...PHONE });
  await sync(L);
  const left = read(L.dir, 'SELECT id, name, sfin_id FROM accounts WHERE sfin_id IS NOT NULL OR feed_left IS NOT NULL ORDER BY id');
  assert.deepEqual(left.map((a) => a.id), olds.map((a) => a.id), 'five accounts, each the older row');
  assert.deepEqual(left.map((a) => a.sfin_id), NAMES.map((_, i) => `new-${i}`), 'each now known by the new id');
  const after = await figures(L);
  assert.equal(after.rows, clean.rows, 'each purchase once');
  assert.equal(after.sum, clean.sum);
  assert.equal(after.net, clean.net, 'net worth is back');
  for (const m of months()) assert.ok(Math.abs(after.months[m] - clean.months[m]) < 0.01 || (m === months()[0] && Math.abs(after.months[m] - clean.months[m] - 7.5) < 0.01), `spending for ${m} is back (${after.months[m]} vs ${clean.months[m]})`);
  const g = read(L.dir, "SELECT account_id FROM goals WHERE name = 'Trip'");
  assert.deepEqual(g, [{ account_id: olds[1].id }], 'the goal is still linked to its account');
  assert.deepEqual(read(L.dir, "SELECT account_id FROM transactions WHERE merchant = 'Farmers Market'"), [{ account_id: olds[0].id }], 'the purchase typed on the twin is kept, on the account that stays');
  assert.deepEqual(read(L.dir, 'PRAGMA integrity_check'), [{ integrity_check: 'ok' }]);
  const st = (await L.call('GET', '/api/simplefin')).body;
  assert.equal((st.left || []).filter((n) => n.how === 'combined').length, 5, 'Settings says five were combined');

  // The update after: nothing more changes.
  await sync(L);
  assert.equal((await figures(L)).rows, clean.rows);
  assert.equal(read(L.dir, 'SELECT COUNT(*) n FROM accounts WHERE sfin_id IS NOT NULL')[0].n, 5);
});

test('two accounts that really share a name at one bank are left alone', async (t) => {
  const bank = await standIn();
  const L = await connected(bank);
  t.after(async () => { await L.stop(); await bank.close(); });
  const pair = [['Harbor Cash Rewards', -300], ['Harbor Cash Rewards', -450]];
  bank.accounts = listing('a', pair);
  await sync(L);
  await sync(L);
  assert.equal(read(L.dir, 'SELECT COUNT(*) n FROM accounts WHERE sfin_id IS NOT NULL')[0].n, 2);
  // A third card of the same name opens while both are still listed: a new account, never folded into one of them.
  bank.accounts = [...listing('a', pair), ...listing('b', [['Harbor Cash Rewards', -10]])];
  await sync(L);
  await sync(L);
  const accts = read(L.dir, 'SELECT sfin_id FROM accounts WHERE sfin_id IS NOT NULL ORDER BY sfin_id').map((r) => r.sfin_id);
  assert.deepEqual(accts, ['a-0', 'a-1', 'b-0']);
  assert.equal(read(L.dir, 'SELECT COUNT(*) n FROM transactions WHERE sfin_id IS NOT NULL')[0].n, 18);
  const st = (await L.call('GET', '/api/simplefin')).body;
  assert.equal((st.left || []).filter((n) => n.how === 'combined').length, 0);
});

test('an account kept by hand since it was last listed 40 days ago is never folded with a new one of its name', async (t) => {
  const bank = await standIn();
  const L = await connected(bank);
  t.after(async () => { await L.stop(); await bank.close(); });
  bank.accounts = listing('old', [['Harbor Travel Card', -90]]);
  await sync(L);
  bank.accounts = [...bank.accounts, ...listing('new', [['Harbor Travel Card', -60]])];
  await sync(L);      // both listed at once: a second account, as before
  await L.stop({ keep: true });
  const d = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  const day = 86400000;
  d.prepare("UPDATE accounts SET sfin_id = NULL, manual = 1, feed_seen = ?, feed_left = ? WHERE sfin_id LIKE 'old-%'").run(Date.now() - 40 * day, Date.now() - 38 * day);
  d.close();
  put(L.dir, 'simplefin_asks', 'null');
  const L2 = await startLedger(PHONE_ENV, { dir: L.dir, ...PHONE });
  t.after(() => L2.stop());
  bank.accounts = bank.accounts.filter((a) => !a.id.startsWith('old-'));
  await sync(L2);
  assert.equal(read(L2.dir, "SELECT COUNT(*) n FROM accounts WHERE name = 'Harbor Travel Card'")[0].n, 2, 'the account kept by hand for weeks stays its own');
  assert.equal(((await L2.call('GET', '/api/simplefin')).body.left || []).filter((n) => n.how === 'combined').length, 0);
});

test('a purchase typed on the older account and waiting for the bank is settled by the bank\'s row from the twin', async (t) => {
  const bank = await standIn();
  const code = oldCode();
  let L = await connected(bank, { code });
  t.after(async () => { await L.stop(); await bank.close(); rmSync(code, { recursive: true, force: true }); });
  bank.accounts = listing('old', NAMES.slice(0, 1));
  await sync(L);
  const [acct] = read(L.dir, 'SELECT id FROM accounts WHERE sfin_id IS NOT NULL');
  const cat = read(L.dir, "SELECT id FROM categories WHERE kind = 'expense' ORDER BY id LIMIT 1")[0].id;
  const today = new Date(); const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const typed = await L.call('POST', '/api/transactions', { date: day, merchant: 'Book Store', amount: 12.34, category_id: cat, account_id: acct.id, notes: 'gift', force: true });
  assert.equal(typed.status, 200, typed.text);
  assert.equal(read(L.dir, "SELECT waiting FROM transactions WHERE merchant = 'Book Store'")[0].waiting, 1, 'it waits for the bank');
  // Reconnected: the older code makes a twin, and the bank's row for that purchase lands on the twin.
  bank.accounts = listing('new', NAMES.slice(0, 1));
  bank.accounts[0].transactions.push({ id: 'new-0-book', posted: now - 600, amount: '-12.34', description: 'BOOK STORE 0042' });
  await sync(L);
  assert.equal(read(L.dir, "SELECT COUNT(*) n FROM transactions WHERE amount = -12.34")[0].n, 2, 'the older code left the entry and the bank\'s row side by side');
  await L.stop({ keep: true });
  L = await startLedger(PHONE_ENV, { dir: L.dir, ...PHONE });
  await sync(L);
  const rows = read(L.dir, 'SELECT account_id, waiting, sfin_id, category_id, notes FROM transactions WHERE amount = -12.34');
  assert.equal(rows.length, 1, 'one row');
  assert.equal(rows[0].account_id, acct.id);
  assert.equal(rows[0].waiting, 0, 'settled');
  assert.match(rows[0].sfin_id, /new-0-book$/);
  assert.equal(rows[0].category_id, cat, 'the typed category kept');
  assert.equal(rows[0].notes, 'gift');
  await sync(L);
  assert.equal(read(L.dir, 'SELECT COUNT(*) n FROM transactions WHERE amount = -12.34')[0].n, 1, 'and the next update adds nothing');
});

test('older accounts already kept by hand (no update for two days after the doubling) are folded too', async (t) => {
  const bank = await standIn();
  const code = oldCode();
  let L = await connected(bank, { code });
  t.after(async () => { await L.stop(); await bank.close(); rmSync(code, { recursive: true, force: true }); });
  bank.accounts = listing('old', NAMES.slice(0, 2));
  await sync(L);
  const olds = read(L.dir, 'SELECT id FROM accounts WHERE sfin_id IS NOT NULL ORDER BY id');
  const clean = await figures(L);
  bank.accounts = listing('new', NAMES.slice(0, 2));
  L = await again(L, code);
  for (let i = 0; i < 4; i++) await sync(L);
  await L.stop({ keep: true });
  put(L.dir, 'simplefin_asks', 'null');
  // Two days pass: the older code's next update retires the old ones, kept by hand with all they hold.
  const d = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  d.prepare("UPDATE accounts SET feed_missed_since = ? WHERE sfin_id LIKE '%old-%'").run(Date.now() - 3 * 86400000);
  d.close();
  L = await startLedger({}, { dir: L.dir, cwd: code });
  await sync(L);
  const kept = read(L.dir, 'SELECT id, sfin_id, manual FROM accounts WHERE feed_left IS NOT NULL ORDER BY id');
  assert.deepEqual(kept.map((a) => [a.id, a.sfin_id, a.manual]), olds.map((a) => [a.id, null, 1]), 'the older code kept them by hand');
  L = await again(L);
  await sync(L);
  const left = read(L.dir, 'SELECT id, sfin_id, manual, feed_left FROM accounts WHERE sfin_id IS NOT NULL OR feed_left IS NOT NULL ORDER BY id');
  assert.deepEqual(left, olds.map((a, i) => ({ id: a.id, sfin_id: `new-${i}`, manual: 0, feed_left: null })), 'connected again, under the new ids, as the older rows');
  const after = await figures(L);
  assert.equal(after.rows, clean.rows);
  assert.equal(after.net, clean.net);
  const notes = (await L.call('GET', '/api/simplefin')).body.left || [];
  assert.deepEqual(notes.map((n) => n.how), ['combined', 'combined'], 'Settings says they were combined, and no longer that they are kept by hand');
});

test('a fold that fails is undone whole, the update still goes through, and the next one folds', async (t) => {
  const bank = await standIn();
  const code = oldCode();
  let L = await connected(bank, { code });
  t.after(async () => { await L.stop(); await bank.close(); rmSync(code, { recursive: true, force: true }); });
  bank.accounts = listing('old', NAMES.slice(0, 2));
  await sync(L);
  bank.accounts = listing('new', NAMES.slice(0, 2));
  await sync(L);
  await L.stop({ keep: true });
  const shape = () => read(L.dir, 'SELECT id, sfin_id FROM accounts WHERE sfin_id IS NOT NULL ORDER BY id');
  const doubled = shape();
  assert.equal(doubled.length, 4);
  // Something in the database refuses the twin's removal partway through the fold (a stand-in for any failure).
  const d = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  d.exec("CREATE TRIGGER held BEFORE DELETE ON accounts BEGIN SELECT RAISE(ABORT, 'held for the test'); END");
  d.close();
  L = await startLedger(PHONE_ENV, { dir: L.dir, ...PHONE });
  bank.accounts = listing('new', NAMES.slice(0, 2));
  bank.accounts[0].transactions.push({ id: 'new-0-late', posted: now - 600, amount: '-4.10', description: 'Late Coffee' });
  await sync(L);
  assert.deepEqual(shape(), doubled, 'both pairs left exactly as they were');
  assert.equal(read(L.dir, "SELECT COUNT(*) n FROM transactions WHERE sfin_id LIKE '%new-0-late'")[0].n, 1, 'the update itself still went through');
  assert.equal(((await L.call('GET', '/api/simplefin')).body.left || []).filter((n) => n.how === 'combined').length, 0);
  assert.match(L.errors(), /left as they are \(held for the test\)/);
  await L.stop({ keep: true });
  const e = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  e.exec('DROP TRIGGER held');
  e.close();
  L = await startLedger(PHONE_ENV, { dir: L.dir, ...PHONE });
  await sync(L);
  assert.deepEqual(shape().map((a) => a.id), doubled.slice(0, 2).map((a) => a.id), 'folded on the next update');
  assert.equal(read(L.dir, "SELECT COUNT(*) n FROM transactions WHERE sfin_id LIKE '%new-0-late'")[0].n, 1, 'the late purchase once');
});
