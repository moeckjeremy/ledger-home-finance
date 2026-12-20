// A change listed to enter again carries what was typed (server/localmark.js, figureOf): a savings goal's target, what
// was saved and its date; the category of a purchase edit or choice that changed nothing else; a purchase's amount and
// category. Only what the note held. Made-up Ledgers on this machine only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startLedger } from './helpers.mjs';
import { dbRun } from './overlaphelp.mjs';

const env = { LEDGER_LOCAL_SECRET: 'f'.repeat(40) };
const note = (i, m, p, b) => ({ t: 1_700_000_000_000 + i * 1000, top: {}, m, p, b, w: crypto.randomBytes(6).toString('hex') });

test('rows to enter again carry a goal\'s target, saved and date, and a category chosen alone', async (t) => {
  let L = await startLedger(env);
  t.after(() => L.stop());
  const { dir } = L;
  const cat = dbRun(L, (d) => d.prepare("SELECT id, name FROM categories WHERE kind = 'expense' ORDER BY id LIMIT 1").get());
  await L.stop({ keep: true });
  const notes = [
    note(0, 'POST', '/goals', { name: 'Trip', target: 1234.5, saved: 200, target_date: '2027-06-30' }),
    note(1, 'PATCH', '/goals/7', { target: 900 }),
    note(2, 'PATCH', '/goals/7', { name: 'Renamed only' }),
    note(3, 'POST', '/goals', { name: 'Tax pot', follow: 'tax' }),
    { ...note(4, 'PATCH', '/transactions/5', { category_id: cat.id }), cn: cat.name },
    { ...note(5, 'POST', '/transactions/categorize', { ids: [5], category_id: cat.id }), cn: cat.name },
    { ...note(6, 'POST', '/transactions', { merchant: 'Corner Market', amount: 4.25, category_id: cat.id, date: '2026-12-01' }), cn: cat.name },
    note(7, 'POST', '/goals/7/move', { amount: 50 }),
    note(8, 'POST', '/goals', { name: 'Odd', target: 'abc', target_date: 'soon' }),
    note(9, 'PATCH', '/transactions/6', { category_id: cat.id }),
  ];
  // Set aside with a Ledger no longer here: each is listed to enter again.
  fs.writeFileSync(path.join(dir, 'unsent.jsonl'), notes.map((e) => JSON.stringify(e) + '\n').join(''));
  fs.writeFileSync(path.join(dir, 'unsent.elsewhere'), '');
  L = await startLedger(env, { dir });
  const rows = (await L.call('GET', '/api/replay/held')).body.items;
  assert.equal(rows.length, notes.length, JSON.stringify(rows.map((x) => x.text)));
  const by = (i) => rows.find((x) => x.key === notes[i].w);
  const typed = (x) => Object.fromEntries(['amount', 'cat', 'target', 'saved', 'due', 'follows'].filter((k) => x[k] !== undefined).map((k) => [k, x[k]]));
  assert.deepEqual(typed(by(0)), { target: 1234.5, saved: 200, due: '2027-06-30' });
  assert.deepEqual(typed(by(1)), { target: 900 });
  assert.deepEqual(typed(by(2)), {}, 'an edit of the name alone carries no figure');
  assert.deepEqual(typed(by(3)), { follows: 'tax' });
  assert.deepEqual(typed(by(4)), { cat: cat.name }, 'a category changed alone is named');
  assert.deepEqual(typed(by(5)), { cat: cat.name }, 'a category chosen for a purchase is named');
  assert.deepEqual(typed(by(6)), { amount: 4.25, cat: cat.name });
  assert.deepEqual(typed(by(7)), {}, 'money moved into a goal is not its target');
  assert.deepEqual(typed(by(8)), {}, 'a target or date that is not one is left out');
  assert.deepEqual(typed(by(9)), {}, 'a note without its category\'s name shows none: the number is never looked up in this Ledger');
  // Never in the words the bar and a notification use.
  for (const x of rows) assert.doesNotMatch(x.text + x.label, /1,?234|900|2027|200\b/, x.text);
});
