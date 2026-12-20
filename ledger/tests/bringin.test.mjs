// Bringing in a whole-Ledger file made by another version (design 6). An older file always comes in: every database
// change runs again on its rows inside the bring-in (server/migrations.js rerunSteps), and the names an older Ledger
// had and this one dropped are listed in wholeledger.js (RETIRED_TABLES, RETIRED_COLUMNS). A newer file is refused
// before anything changes: a table or column this Ledger doesn't know, or a database change past its last, would
// otherwise be dropped without a word. Test Ledgers only; the oldest is the real 0.2.0 code from git.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';
import { OLD, oldDatabase } from './olddb.mjs';

const post = (L, p, body, raw) => fetch(L.url + p, raw ? { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body }
  : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
async function bring(L, buf) {
  const sent = await post(L, '/api/import/ledger', buf, true);
  if (sent.status !== 200) return sent;
  return post(L, '/api/import/ledger/apply', { token: sent.body.token, confirm: 'replace everything' });
}
async function fileOf(A) {
  const made = await A.call('POST', '/api/export/ledger', {});
  assert.equal(made.status, 200, made.text);
  return Buffer.from(await (await fetch(`${A.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
}
// A file changed by hand: written out, changed with SQL, read back.
function changed(buf, dir, sql) {
  const f = path.join(dir, 'changed.db');
  fs.writeFileSync(f, buf);
  const d = new DatabaseSync(f);
  try { d.exec(sql); } finally { d.close(); }
  const out = fs.readFileSync(f); fs.rmSync(f); return out;
}
const read = (L, sql) => { const d = new DatabaseSync(path.join(L.dir, 'ledger.db'), { readOnly: true }); try { return d.prepare(sql).all(); } finally { d.close(); } };

test('a file from the oldest public Ledger (0.2.0) comes in, brought up to date, and the Ledger starts again cleanly', { timeout: 120000 }, async (t) => {
  const old = await oldDatabase(OLD['0.2.0']);
  const B = await startLedger();
  t.after(async () => { await B.stop(); fs.rmSync(old.code, { recursive: true, force: true }); });
  assert.ok(old.up, 'the 0.2.0 code started');
  const f = path.join(old.data, 'ledger.db');
  const d = new DatabaseSync(f);
  d.exec("INSERT INTO goals (name, target, created) VALUES ('Kept from 0.2.0', 400, '2026-01-01')");
  d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); d.close();

  const r = await bring(B, fs.readFileSync(f));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(((await B.call('GET', '/api/goals')).body.goals || []).some((g) => g.name === 'Kept from 0.2.0'));
  const steps = read(B, 'SELECT MAX(n) n FROM migrations')[0].n;
  assert.ok(steps >= 6, 'this Ledger keeps its own list of changes');
  assert.ok(read(B, "SELECT 1 FROM sqlite_master WHERE name IN ('tx_cat', 'tx_not_it_ad')").length === 2, 'the index and the trigger are there');
  await B.stop({ keep: true });
  const again = await startLedger({}, { dir: B.dir });
  t.after(() => again.stop());
  assert.equal((await again.call('GET', '/api/summary')).status, 200);
  assert.equal(again.errors().includes('Error'), false, again.errors().slice(-800));
});

test('a file from a newer Ledger is refused and nothing changes: an unknown column, an unknown table, a later database change', { timeout: 60000 }, async (t) => {
  const A = await startLedger();
  const B = await startLedger();
  t.after(async () => { await A.stop(); await B.stop(); });
  await B.call('POST', '/api/goals', { name: 'Only in B', target: 5 });
  const file = await fileOf(A);
  for (const [what, sql] of [
    ['an unknown column', 'ALTER TABLE goals ADD COLUMN later_thing TEXT'],
    ['an unknown table', 'CREATE TABLE later_things (id INTEGER PRIMARY KEY)'],
    ['a later database change', "INSERT INTO migrations (n, name, at) VALUES (999, 'later', '2030-01-01')"],
  ]) {
    const r = await bring(B, changed(file, B.dir, sql));
    assert.equal(r.status, 400, what);
    assert.match(r.body.error || '', /newer Ledger/, what);
    assert.ok(((await B.call('GET', '/api/goals')).body.goals || []).some((g) => g.name === 'Only in B'), `${what}: nothing changed`);
  }
  assert.equal((await bring(B, file)).status, 200, 'the same file unchanged comes in');
});

test('an older file\'s rows are brought up to date inside the bring-in: a stale mark goes, and the shorter list of changes stays behind', { timeout: 60000 }, async (t) => {
  const A = await startLedger();
  const B = await startLedger();
  t.after(async () => { await A.stop(); await B.stop(); });
  const file = changed(await fileOf(A), A.dir, `
    INSERT INTO card_credits (id, account_id, name, amount) VALUES (77, (SELECT MIN(id) FROM accounts), 'Old credit', 10);
    INSERT INTO card_credit_not (credit_id, transaction_id) VALUES (77, 999999);
    INSERT INTO bill_unpaired (tx_id, name) VALUES (999999, 'Water');
    DROP TRIGGER IF EXISTS tx_not_it_ad; DROP INDEX IF EXISTS tx_cat;
    DELETE FROM migrations WHERE n >= 4;`);
  const r = await bring(B, file);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(read(B, 'SELECT * FROM card_credit_not WHERE transaction_id = 999999'), [], 'a mark naming no purchase is gone');
  assert.deepEqual(read(B, 'SELECT * FROM bill_unpaired WHERE tx_id = 999999'), []);
  assert.equal(read(B, "SELECT name FROM card_credits WHERE id = 77")[0]?.name, 'Old credit', 'the credit itself came in');
  assert.ok(read(B, 'SELECT n FROM migrations').length >= 6, 'this Ledger\'s list of changes stays whole');
  assert.equal(read(B, "SELECT 1 FROM sqlite_master WHERE name IN ('tx_cat', 'tx_not_it_ad')").length, 2);
});
