// A removal is never made again on another copy (server/localmark.js): what it would take away may have changed
// there, or have more belonging to it than this device saw. It stays and is listed to remove again. Made-up Ledgers only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startLedger } from './helpers.mjs';
import { dbRun, ok } from './overlaphelp.mjs';

const env = { LEDGER_LOCAL_SECRET: 'n'.repeat(40), LEDGER_REPLAY_NEXT: '1' };
const journal = (L) => path.join(L.dir, 'unsent.jsonl');
const count = (L) => { try { return fs.readFileSync(journal(L), 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };
const one = (L, sql, ...p) => dbRun(L, (d) => { const r = d.prepare(sql).get(...p); return r ? Object.values(r)[0] : undefined; });
const settle = async (L, n) => { for (let i = 0; i < 150 && count(L) < n; i++) await new Promise((go) => setTimeout(go, 20)); assert.equal(count(L), n); };
const copyRow = (from, to, table, id) => { const row = dbRun(from, (d) => ({ ...d.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) })); dbRun(to, (d) => d.prepare(`INSERT INTO ${table} (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(() => '?').join(',')})`).run(...Object.values(row))); };
async function two(t) {
  const A = await startLedger(env), B = await startLedger(env);
  t.after(async () => { await A.stop(); await B.stop(); });
  const cat = one(A, "SELECT min(id) FROM categories WHERE kind = 'expense'"), cash = one(A, "SELECT min(id) FROM accounts WHERE type = 'cash'");
  const replay = async (n) => { await settle(A, n); fs.copyFileSync(journal(A), journal(B)); return ok(B, 'POST', '/api/local/replay', { since: 0 }); };
  return { A, B, cat, cash, replay };
}

test('a card removed on one device, a statement credit added to it on the other: both stay, the removal listed', async (t) => {
  const { A, B, replay } = await two(t);
  const acct = (await ok(A, 'POST', '/api/accounts', { name: 'NR card', institution: 'Made up', type: 'credit', balance: 100, apr: 20, min_payment: 25 })).id;
  copyRow(A, B, 'accounts', acct);
  fs.writeFileSync(journal(A), '');
  await ok(A, 'DELETE', `/api/accounts/${acct}`);
  await ok(B, 'POST', '/api/card-credits', { account_id: acct, name: 'NR travel credit', amount: 50, every: 'year', month: 1, word: 'travel' });
  await settle(B, 1);
  const r = await replay(1);
  assert.deepEqual([r.failed, r.still?.length], [1, 1], JSON.stringify(r));
  assert.equal(one(B, 'SELECT count(*) FROM accounts WHERE id = ?', acct), 1);
  assert.equal(one(B, 'SELECT count(*) FROM card_credits WHERE account_id = ?', acct), 1);
});

test('a category removed on one device, a rule filed under it on the other: both stay', async (t) => {
  const { A, B, replay } = await two(t);
  const c = (await ok(A, 'POST', '/api/categories', { name: 'NR hobby', budget: 0 })).id;
  copyRow(A, B, 'categories', c);
  fs.writeFileSync(journal(A), '');
  await ok(A, 'DELETE', `/api/categories/${c}`);
  dbRun(B, (d) => d.prepare('INSERT INTO rules (merchant, category_id) VALUES (?, ?)').run('NR Shop', c));
  const r = await replay(1);
  assert.equal(r.still?.length, 1, JSON.stringify(r));
  assert.equal(one(B, 'SELECT count(*) FROM categories WHERE id = ?', c), 1);
  assert.equal(one(B, "SELECT category_id FROM rules WHERE merchant = 'NR Shop'"), c);
});

test('clearing next month\'s plan is held: the amount added on the other device stays (no record named)', async (t) => {
  const { A, B, cat, replay } = await two(t);
  const now = new Date(), y = now.getFullYear() + (now.getMonth() === 11 ? 1 : 0), month = `${y}-${String((now.getMonth() + 1) % 12 + 1).padStart(2, '0')}`;
  await ok(A, 'DELETE', `/api/budget-plan?month=${month}`);
  await ok(B, 'PUT', '/api/budget-plan', { month, category_id: cat, amount: 321 });
  await settle(B, 1);
  const r = await replay(1);
  assert.equal(r.failed, 1, JSON.stringify(r));
  assert.equal(one(B, 'SELECT budget FROM budget_plan WHERE month = ? AND category_id = ?', month, cat), 321);
});

test('a bill\'s link emptied is a removal and held; a link set is held too (not made again by itself)', async (t) => {
  const { A, B, replay } = await two(t);
  dbRun(B, (d) => d.prepare('INSERT INTO bill_links (name, url) VALUES (?, ?)').run('nr power', 'https://example.com/pay'));
  await ok(A, 'PUT', '/api/bills/link', { name: 'NR Power', url: '' });
  await ok(A, 'PUT', '/api/bills/link', { name: 'NR Water', url: 'https://example.com/water' });
  const r = await replay(2);
  assert.deepEqual([r.done, r.failed, r.still?.length, r.what.length], [0, 2, 1, 1], JSON.stringify(r));
  assert.equal(one(B, "SELECT url FROM bill_links WHERE name = 'nr power'"), 'https://example.com/pay');
  assert.equal(one(B, "SELECT count(*) FROM bill_links WHERE name = 'nr water'"), 0);
});

test('a purchase added and removed again in the batch: no pair logic, the purchase is made and its removal held', async (t) => {
  const { A, B, cat, cash, replay } = await two(t);
  const id = (await ok(A, 'POST', '/api/transactions', { date: '2026-12-01', category_id: cat, account_id: cash, merchant: 'NR oops', amount: 9, force: true })).id;
  await ok(A, 'DELETE', `/api/transactions/${id}`);
  const r = await replay(2);
  assert.deepEqual([r.done, r.failed, r.what, r.still?.length], [1, 1, [], 1], JSON.stringify(r));
  assert.equal(one(B, "SELECT count(*) FROM transactions WHERE merchant = 'NR oops'"), 1);
});

test('a purchase added, changed, then removed in the batch: made with its change, the removal held', async (t) => {
  const { A, B, cat, cash, replay } = await two(t);
  const id = (await ok(A, 'POST', '/api/transactions', { date: '2026-12-01', category_id: cat, account_id: cash, merchant: 'NR leaned on', amount: 9, force: true })).id;
  await ok(A, 'PATCH', `/api/transactions/${id}`, { notes: 'NR note' });
  await ok(A, 'DELETE', `/api/transactions/${id}`);
  const r = await replay(3);
  assert.deepEqual([r.done, r.still?.length], [2, 1], JSON.stringify(r));
  assert.equal(one(B, "SELECT notes FROM transactions WHERE merchant = 'NR leaned on'"), 'NR note');
});

test('a transfer made and one half removed in the batch: neither is made again, both listed', async (t) => {
  const { A, B, replay } = await two(t);
  const from = one(A, "SELECT min(id) FROM accounts WHERE type = 'checking'"), to = one(A, "SELECT min(id) FROM accounts WHERE type = 'savings'");
  await ok(A, 'POST', '/api/transfers', { from, to, amount: 44, date: '2026-12-01' });
  const half = one(A, "SELECT max(id) FROM transactions WHERE merchant LIKE 'Transfer to %'");
  await ok(A, 'DELETE', `/api/transactions/${half}`);
  const r = await replay(2);
  assert.deepEqual([r.done, r.failed, r.still?.length], [0, 2, 1], JSON.stringify(r));
  assert.equal(one(B, "SELECT count(*) FROM transactions WHERE abs(amount) = 44"), 0);
});

test('a removal noted on an earlier day is named with its day, so a list over several days reads in order', async (t) => {
  const { A, B, cat, cash, replay } = await two(t);
  const id = (await ok(A, 'POST', '/api/transactions', { date: '2026-12-01', category_id: cat, account_id: cash, merchant: 'NR yesterday', amount: 9, force: true })).id;
  copyRow(A, B, 'transactions', id);
  fs.writeFileSync(journal(A), '');
  await ok(A, 'DELETE', `/api/transactions/${id}`);
  await settle(A, 1);
  const earlier = Date.now() - 2 * 86400000;
  const [line] = fs.readFileSync(journal(A), 'utf8').split('\n').filter(Boolean).map((l) => ({ ...JSON.parse(l), t: earlier }));
  fs.writeFileSync(journal(A), JSON.stringify(line) + '\n');
  const r = await replay(1);
  const day = new Date(earlier).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  assert.match(r.still?.[0] || '', new RegExp(` on ${day} at \\d`), JSON.stringify(r));
});

test('held removals are listed oldest first, whatever order they were noted in', async (t) => {
  const { A, B, cat, cash, replay } = await two(t);
  const ids = [];
  for (const m of ['NR first', 'NR second']) {
    const id = (await ok(A, 'POST', '/api/transactions', { date: '2026-12-01', category_id: cat, account_id: cash, merchant: m, amount: 9, force: true })).id;
    copyRow(A, B, 'transactions', id); ids.push(id);
  }
  fs.writeFileSync(journal(A), '');
  for (const id of ids) await ok(A, 'DELETE', `/api/transactions/${id}`);
  await settle(A, 2);
  const now = Date.now();
  const lines = fs.readFileSync(journal(A), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  // The second removal is given the earlier time: it must come first.
  lines[0].t = now - 60000; lines[1].t = now - 3600000;
  fs.writeFileSync(journal(A), lines.map((l) => JSON.stringify(l) + '\n').join(''));
  const r = await replay(2);
  assert.equal(r.still?.length, 2, JSON.stringify(r));
  assert.match(r.still[0], /NR second/, JSON.stringify(r.still));
});
