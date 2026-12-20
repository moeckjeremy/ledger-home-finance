// The first catch-up after an update from 0.2.13: that version's notes are bare ({ t, m, p, b, id }) and carry no
// mark of what the person saw, so the replay can't tell whether the records they name are still the same here.
// Every one is listed for the person to make again: nothing is written to the Ledger, and nothing is dropped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sample, dbRun, dump } from './overlaphelp.mjs';

const local = { LEDGER_LOCAL_SECRET: 'o'.repeat(40) };
const v = (L, sql) => dbRun(L, (d) => Object.values(d.prepare(sql).get() || {})[0]);
const withoutBatch = (all) => ({ ...all, settings: all.settings.filter((r) => r.key !== 'replay_batch') });

test('a journal written by 0.2.13 is listed whole after the update: nothing made, nothing lost', async (t) => {
  const L = await sample(t, local);
  const cat = v(L, "SELECT min(id) FROM categories WHERE kind = 'expense'");
  const cash = v(L, "SELECT min(id) FROM accounts WHERE type = 'cash'");
  const there = v(L, 'SELECT min(id) FROM transactions');
  const next = v(L, 'SELECT max(id) FROM transactions') + 1;
  // The three changes the list would allow when marked, and two it never allows, in that version's own shape.
  const old = [
    { t: 5001, m: 'POST', p: '/transactions', b: { merchant: 'Old add', date: '2026-12-01', amount: 9, category_id: cat, account_id: cash }, id: next },
    { t: 5002, m: 'PATCH', p: `/transactions/${there}`, b: { notes: 'Old edit' } },
    { t: 5003, m: 'POST', p: '/transactions/categorize', b: { ids: [there], category_id: cat } },
    { t: 5004, m: 'POST', p: '/goals', b: { name: 'Old goal', target: 100 } },
    { t: 5005, m: 'DELETE', p: `/transactions/${there}` },
  ];
  const before = withoutBatch(dump(L));
  fs.writeFileSync(path.join(L.dir, 'unsent.jsonl'), old.map((e) => JSON.stringify(e) + '\n').join(''));
  const r = await L.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.done, 0, JSON.stringify(r.body));
  assert.equal(r.body.failed, old.length, JSON.stringify(r.body));
  assert.deepEqual(withoutBatch(dump(L)), before, 'nothing written to the Ledger');
  const held = async () => ((await L.call('GET', '/api/replay/held')).body?.items || []).map((x) => x.t).sort();
  assert.deepEqual(await held(), old.map((e) => e.t), 'every change listed');
  // Still listed after the engine starts again, until the person reads it.
  await L.restart();
  const after = await held();
  assert.deepEqual(after, old.map((e) => e.t), 'still listed after a restart');
});
