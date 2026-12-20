// What a replay may take as proof (server/localmark.js, resolve). A number this replay mapped a record to is where the
// record is thought to be, never proof by itself: a later change goes through only while the record looks as the replay
// left it. A record number written any other way than plainly ("008") holds its change rather than skipping the check.
// Made-up Ledgers on this machine only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startLedger } from './helpers.mjs';
import { dbRun, stamped } from './overlaphelp.mjs';

const env = { LEDGER_LOCAL_SECRET: 'p'.repeat(40), LEDGER_REPLAY_NEXT: '1' };
const write = (dir, list) => fs.writeFileSync(path.join(dir, 'unsent.jsonl'), stamped(dir, list).map((e) => JSON.stringify(e) + '\n').join(''));
const basics = (L) => dbRun(L, (d) => ({
  n: d.prepare('SELECT max(id) n FROM transactions').get().n,
  cat: d.prepare("SELECT id FROM categories WHERE kind = 'expense' ORDER BY id LIMIT 1").get().id,
  // Cash: a purchase typed onto a bank account waits for the bank's own entry, and an edit of it is held.
  acct: d.prepare("SELECT id FROM accounts WHERE type = 'cash' ORDER BY id LIMIT 1").get().id,
}));
const row = (L, merchant) => dbRun(L, (d) => { const r = d.prepare('SELECT amount, notes FROM transactions WHERE merchant = ?').get(merchant); return r && { ...r }; });
// Inside the engine: while the replay sends position 1, something else changes the purchase it made at position 0.
const meddler = String.raw`
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
const orig = globalThis.fetch;
globalThis.fetch = async function (url, init) {
  const pos = String(init?.headers?.['x-ledger-replay'] || '').split(':')[2];
  if (pos === '1') { const d = new DatabaseSync(path.join(process.env.LEDGER_DATA_DIR, 'ledger.db')); try { d.prepare("UPDATE transactions SET amount = -99.99 WHERE merchant = 'Proof made'").run(); } finally { d.close(); } }
  return orig(url, init);
};`;

test('a record the replay made and something else then changed: a later change to it is held, not sent to its new number', async (t) => {
  const L = await startLedger(env, { args: ['--import', 'data:text/javascript,' + encodeURIComponent(meddler)] });
  t.after(() => L.stop());
  const { n, cat, acct } = basics(L);
  write(L.dir, [
    { t: 1, m: 'POST', p: '/transactions', b: { date: '2026-12-01', merchant: 'Proof made', amount: 12.34, category_id: cat, account_id: acct }, id: n },
    { t: 2, m: 'POST', p: '/transactions', b: { date: '2026-12-01', merchant: 'Proof between', amount: 1, category_id: cat, account_id: acct }, id: n + 1 },
    { t: 3, m: 'PATCH', p: `/transactions/${n}`, b: { notes: 'Proof note' } },
  ]);
  const r = await L.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.failed, 1, r.text);
  assert.deepEqual(row(L, 'Proof made'), { amount: -99.99, notes: '' }, 'the change by something else stays; the edit is held');
});

test('the same with nothing in between: the edit goes to the purchase the replay made', async (t) => {
  const L = await startLedger(env);
  t.after(() => L.stop());
  const { n, cat, acct } = basics(L);
  write(L.dir, [
    { t: 1, m: 'POST', p: '/transactions', b: { date: '2026-12-01', merchant: 'Proof made', amount: 12.34, category_id: cat, account_id: acct }, id: n },
    { t: 2, m: 'PATCH', p: `/transactions/${n}`, b: { notes: 'Proof note' } },
    { t: 3, m: 'PATCH', p: `/transactions/${n}`, b: { notes: 'Proof note again' } },
  ]);
  const r = await L.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(r.body.failed, 0, r.text);
  assert.equal(row(L, 'Proof made').notes, 'Proof note again', 'each edit on the purchase made, the second after the first');
});

for (const odd of ['008', '+8', ' 8', '8.0']) {
  test(`a record number written as ${JSON.stringify(odd)} holds its change`, async (t) => {
    const L = await startLedger(env);
    t.after(() => L.stop());
    const { n, cat, acct } = basics(L);
    const as = odd.replace('8', String(acct));
    write(L.dir, [{ t: 1, m: 'POST', p: '/transactions', b: { date: '2026-12-01', merchant: 'Proof odd', amount: 5, category_id: cat, account_id: as }, id: n + 1 }]);
    const r = await L.call('POST', '/api/local/replay', { since: 0 });
    assert.equal(r.body.failed, 1, r.text);
    assert.equal(row(L, 'Proof odd'), undefined, 'nothing made');
  });
}
