// An add made again on another copy is compared with the row the first copy saved (server/localmark.js, savedLook),
// so tests that write notes by hand stamp them with the same look (tests/overlaphelp.mjs, savedMark). This keeps the two
// the same: for every kind of add, the helper's look, worked out before the add, equals the one the engine notes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sample, ok, dbRun, savedMark } from './overlaphelp.mjs';

const local = { LEDGER_LOCAL_SECRET: 'l'.repeat(40) };
const one = (L, sql) => dbRun(L, (d) => Object.values(d.prepare(sql).get() || {})[0]);

test('the look a hand-written add is stamped with is the one the engine notes, for every kind of add', async (t) => {
  const L = await sample(t, local);
  const ids = {
    expense: one(L, "SELECT min(id) FROM categories WHERE kind = 'expense'"),
    income: one(L, "SELECT min(id) FROM categories WHERE kind = 'income'"),
    cash: one(L, "SELECT min(id) FROM accounts WHERE type = 'cash'"),
    checking: one(L, "SELECT min(id) FROM accounts WHERE type = 'checking'"),
    savings: one(L, "SELECT min(id) FROM accounts WHERE type IN ('savings', 'credit') AND id != (SELECT min(id) FROM accounts WHERE type = 'checking')"),
  };
  dbRun(L, (d) => d.prepare("INSERT INTO deduct_rules (merchant, pct, kind, gig_id) VALUES ('AL rule%', 40, 'business', NULL)").run());
  if (ids.savings) await ok(L, 'PATCH', `/api/accounts/${ids.savings}/budget`, { out: true });
  const kinds = [
    { date: '2026-12-01', merchant: 'AL cash', amount: 12.345, category_id: ids.expense, account_id: ids.cash },
    { date: '2026-12-01', merchant: 'AL waits', amount: 7, category_id: ids.expense, account_id: ids.checking, notes: 'a note' },
    { date: '2026-12-01', merchant: 'AL pay', amount: 100, category_id: ids.income, account_id: ids.cash },
    { date: '2026-12-01', merchant: 'AL refund', amount: 5, category_id: ids.expense, account_id: ids.cash, direction: 'in' },
    { date: '2026-12-01', merchant: 'AL rule shop', amount: 30, category_id: ids.expense, account_id: ids.cash },
    ...(ids.savings ? [{ date: '2026-12-01', merchant: 'AL left out', amount: 9, category_id: ids.expense, account_id: ids.savings, force: true }] : []),
  ];
  for (const body of kinds) {
    const expect = dbRun(L, (d) => savedMark(d, body));
    fs.writeFileSync(path.join(L.dir, 'unsent.jsonl'), '');
    await ok(L, 'POST', '/api/transactions', body);
    let note;
    for (let i = 0; i < 50 && !note; i++) { await new Promise((go) => setTimeout(go, 40)); note = fs.readFileSync(path.join(L.dir, 'unsent.jsonl'), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x)).find((e) => e.p === '/transactions'); }
    assert.ok(note?.saved, `${body.merchant}: the engine noted the row`);
    assert.equal(expect, note.saved, body.merchant);
  }
  assert.ok(ids.savings, 'an account to leave out of spending');
});
