// Two devices of one household each made a new category while apart, and both got the same number. When the device
// with changes not yet passed on catches up, a purchase it added and a category-only edit it made under its own
// category of that number are held for the household, named as they were made, and never filed under the other
// device's category of that number. (A regression test: one number, two different categories.) Throwaway Ledgers on this machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startLedger } from './helpers.mjs';
import { dbRun } from './overlaphelp.mjs';

const env = { LEDGER_LOCAL_SECRET: 's'.repeat(40) };
const note = (i, m, p, b, more = {}) => ({ t: 1_700_000_000_000 + i * 1000, top: {}, m, p, b, w: crypto.randomBytes(6).toString('hex'), ...more });

test('a category number made on two devices apart: the changes are held under their own name, nothing is filed under the other', async (t) => {
  let L = await startLedger(env);
  t.after(() => L.stop());
  const { dir } = L;
  // This Ledger's newest category, made here.
  assert.ok((await L.call('POST', '/api/categories', { name: 'Dog care', kind: 'expense', icon: '🐕' })).status < 300);
  const mine = dbRun(L, (d) => d.prepare("SELECT id FROM categories WHERE name = 'Dog care'").get());
  const acct = dbRun(L, (d) => d.prepare('SELECT id FROM accounts ORDER BY id LIMIT 1').get());
  const tx = dbRun(L, (d) => d.prepare('SELECT id, category_id FROM transactions ORDER BY id LIMIT 1').get());
  const before = dbRun(L, (d) => d.prepare('SELECT count(*) AS n FROM transactions').get()).n;
  await L.stop({ keep: true });
  // The other device's changes, made under its own category of the same number ("Gym" there).
  const notes = [
    note(0, 'POST', '/transactions', { date: '2026-12-01', merchant: 'Gym visit', amount: 25, category_id: mine.id, account_id: acct.id }, { cn: 'Gym' }),
    note(1, 'PATCH', `/transactions/${tx.id}`, { category_id: mine.id }, { cn: 'Gym' }),
  ];
  fs.writeFileSync(path.join(dir, 'unsent.jsonl'), notes.map((e) => JSON.stringify(e) + '\n').join(''));
  fs.writeFileSync(path.join(dir, 'unsent.elsewhere'), '');
  L = await startLedger(env, { dir });
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200);
  const rows = (await L.call('GET', '/api/replay/held')).body.items;
  for (const [i, n] of notes.entries()) {
    const r = rows.find((x) => x.key === n.w);
    assert.ok(r, `change ${i} is held: ${JSON.stringify(rows.map((x) => x.key))}`);
    assert.equal(r.cat, 'Gym', `change ${i} is named as it was made`);
  }
  assert.equal(dbRun(L, (d) => d.prepare('SELECT count(*) AS n FROM transactions').get()).n, before, 'the purchase is not added');
  assert.equal(dbRun(L, (d) => d.prepare("SELECT count(*) AS n FROM transactions WHERE merchant = 'Gym visit'").get()).n, 0);
  assert.equal(dbRun(L, (d) => d.prepare('SELECT category_id FROM transactions WHERE id = ?').get(tx.id)).category_id, tx.category_id, 'the edit is not applied');
});
