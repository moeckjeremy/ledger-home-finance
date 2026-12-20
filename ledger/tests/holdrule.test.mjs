// The device replay's rule for record numbers (server/localmark.js, resolve): a change made again may name a record
// only by a number the replay can be sure of: one made by a create in the same batch whose new number came back, or
// one that was already there before the batch's first change. Any other change is held, shown as not kept, and never
// sent to the old number, where another device's record may sit by now.
// Two throwaway Ledgers that start alike: the notes are written by real requests on A, then made again on B, which
// has meanwhile made records of its own with the same numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sample, ok, dbRun, seenMark, savedMark } from './overlaphelp.mjs';

const local = { LEDGER_LOCAL_SECRET: 'h'.repeat(40), LEDGER_REPLAY_NEXT: '1' };
const notes = (L) => fs.readFileSync(path.join(L.dir, 'unsent.jsonl'), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x));
const q = (L, sql, ...p) => dbRun(L, (d) => d.prepare(sql).all(...p).map((r) => Object.values(r)));
const v = (L, sql, ...p) => q(L, sql, ...p)[0]?.[0];
const cat = (L) => v(L, "SELECT min(id) FROM categories WHERE kind = 'expense'");
const checking = (L) => v(L, "SELECT min(id) FROM accounts WHERE type = 'checking'");
// Purchases typed onto cash: one typed onto a bank account waits for the bank's own entry, and an edit of it is held.
const cash = (L) => v(L, "SELECT min(id) FROM accounts WHERE type = 'cash'");
// Each note marked as the device marks it, from the Ledger as it is now.
const marked = (L, list) => list.map((e) => ({ ...e, seen: dbRun(L, (d) => seenMark(d, e.m, e.p, e.b)) || undefined, ...(e.m === 'POST' && e.p === '/transactions' ? { saved: dbRun(L, (d) => savedMark(d, e.b)) || undefined } : {}) }));
// A purchase typed in by hand, the same in both Ledgers, as one both devices had before either changed anything.
const shared = (A, B) => { for (const L of [A, B]) dbRun(L, (d) => d.prepare("INSERT INTO transactions (account_id, date, merchant, amount, category_id, manual) VALUES (?, '2026-11-20', 'HR Shared', -10, ?, 1)").run(cash(L), cat(L))); return v(A, "SELECT id FROM transactions WHERE merchant = 'HR Shared'"); };
const buy = (L, merchant, amount = 12.34, account = cash) => ok(L, 'POST', '/api/transactions', { merchant, date: '2026-12-01', amount, category_id: cat(L), account_id: account(L) });
async function pair(t) {
  const A = await sample(t, local), B = await sample(t, local);
  return { A, B, merge: async () => { await new Promise((r) => setTimeout(r, 200)); /* each side's last note is written just after its answer */ fs.writeFileSync(path.join(B.dir, 'unsent.jsonl'), notes(A).map((x) => JSON.stringify(x) + '\n').join('')); const r = await B.call('POST', '/api/local/replay', { since: 0 }); assert.equal(r.status, 200, r.text); return r.body; } };
}

test('still made: a plain purchase, an edit of an older purchase, and an edit of a purchase made in the same batch', async (t) => {
  const { A, B, merge } = await pair(t);
  const older = shared(A, B);
  const mine = await buy(A, 'HR Mine');
  await ok(A, 'PATCH', `/api/transactions/${older}`, { amount: 44.44 });
  await ok(A, 'PATCH', `/api/transactions/${mine.id}`, { amount: 55.55 });
  await buy(A, 'HR Plain');
  const theirs = await buy(B, 'HR Theirs', 9);
  assert.equal(theirs.id, mine.id, 'B made its own purchase with the same number');
  const result = await merge();
  assert.deepEqual(result, { done: 4, failed: 0, of: 4, what: [] });
  assert.deepEqual(q(B, "SELECT merchant, amount FROM transactions WHERE merchant LIKE 'HR %' AND merchant <> 'HR Shared' ORDER BY id"), [['HR Theirs', -9], ['HR Mine', -55.55], ['HR Plain', -12.34]]);
  assert.equal(v(B, 'SELECT amount FROM transactions WHERE id = ?', older), -44.44, 'the older purchase edited');
});

test('held: a transfer made in the batch and one half removed: neither made again; the other device\'s purchase at that number stays', async (t) => {
  const { A, B, merge } = await pair(t);
  const savings = v(A, "SELECT min(id) FROM accounts WHERE type = 'savings'");
  await ok(A, 'POST', '/api/transfers', { from: checking(A), to: savings, amount: 123.45, date: '2026-12-01' });
  const half = v(A, "SELECT max(id) FROM transactions WHERE merchant LIKE 'Transfer to %'");
  await ok(A, 'DELETE', `/api/transactions/${half}`);
  const theirs = await buy(B, 'HR Theirs', 31);
  assert.equal(theirs.id, half);
  const result = await merge();
  assert.deepEqual([result.done, result.failed], [0, 2], JSON.stringify(result));
  // A transfer is not made again by itself; the removal is named apart from what wasn't kept.
  assert.deepEqual([result.what.length, result.still?.length], [1, 1], JSON.stringify(result));
  assert.match(result.what[0], /^the transfer you recorded at /, result.what[0]);
  assert.match(result.still[0], /^the transfer you removed at /, result.still[0]);
  assert.equal(v(B, 'SELECT amount FROM transactions WHERE id = ?', half), -31, 'the other device\'s purchase is untouched');
});

test('held: removing a part of a purchase split in the batch', async (t) => {
  const { A, B, merge } = await pair(t);
  const p = await buy(A, 'HR Split', 50, checking);
  await ok(A, 'POST', `/api/transactions/${p.id}/split`, { parts: [{ amount: 20, category_id: cat(A) }] });
  const part = v(A, 'SELECT id FROM transactions WHERE split_of = ?', p.id);
  await ok(A, 'DELETE', `/api/transactions/${part}`);
  await buy(B, 'HR Theirs 1', 7); const theirs = await buy(B, 'HR Theirs 2', 8);
  assert.equal(theirs.id, part);
  const result = await merge();
  assert.deepEqual([result.done, result.failed], [1, 2], JSON.stringify(result));
  assert.match(result.what[0], /^a purchase you split at /, JSON.stringify(result));
  assert.match(result.still?.[0] || '', /^a part you removed from the split purchase \u201cHR Split\u201d at /, JSON.stringify(result));
  assert.equal(v(B, 'SELECT amount FROM transactions WHERE id = ?', part), -8, 'never sent to the other device\'s purchase');
  assert.deepEqual(q(B, "SELECT amount FROM transactions WHERE merchant = 'HR Split' ORDER BY id"), [[-50]], 'the purchase is made; its split is held, not made again by itself');
});

test('held: a child, a savings goal and a bill made and edited in the batch; none made again, the other device\'s at those numbers stay', async (t) => {
  const { A, B, merge } = await pair(t);
  for (const L of [A, B]) await ok(L, 'PUT', '/api/allowance', { on: true });
  const make = async (L, tag) => {
    await ok(L, 'POST', '/api/allowance/kids', { name: `HR Kid ${tag}`, weekly: 4 });
    await ok(L, 'POST', '/api/goals', { name: `HR Goal ${tag}`, target: 100 });
    await ok(L, 'POST', '/api/recurrings', { name: `HR Bill ${tag}`, amount: 10, day: 5, category_id: cat(L) });
    return { kid: v(L, 'SELECT max(id) FROM kids'), goal: v(L, 'SELECT max(id) FROM goals'), bill: v(L, 'SELECT max(id) FROM recurrings') };
  };
  const a = await make(A, 'A');
  await ok(A, 'PATCH', `/api/allowance/kids/${a.kid}`, { weekly: 15 });
  await ok(A, 'PATCH', `/api/goals/${a.goal}`, { target: 999 });
  await ok(A, 'PATCH', `/api/recurrings/${a.bill}`, { amount: 77 });
  const b = await make(B, 'B');
  assert.deepEqual(b, a, 'B made its own with the same numbers');
  const result = await merge();
  assert.deepEqual([result.done, result.failed], [0, 7], JSON.stringify(result));   // none of these is made again by itself
  assert.ok(result.what.some((w) => /^the savings goal \u201cHR Goal A\u201d you added at /.test(w)), JSON.stringify(result.what));
  assert.ok(result.what.some((w) => /^the bill \u201cHR Bill A\u201d/.test(w)), JSON.stringify(result.what));
  assert.ok(!result.what.some((w) => /\$/.test(w)), 'no amount for anything held');
  assert.equal(v(B, 'SELECT weekly FROM kids WHERE id = ?', a.kid), 4);
  assert.equal(v(B, 'SELECT target FROM goals WHERE id = ?', a.goal), 100);
  assert.equal(v(B, 'SELECT amount FROM recurrings WHERE id = ?', a.bill), 10);
  assert.deepEqual(q(B, "SELECT name FROM kids WHERE name LIKE 'HR %' ORDER BY id"), [['HR Kid B']], 'nothing of A\'s is made');
});

test('held: a change whose create gave no number, and one on an address the replay can\'t name; a list from before the mark', async (t) => {
  const L = await sample(t, local);
  const n = shared(L, L) && v(L, "SELECT max(id) FROM transactions WHERE merchant = 'HR Shared'");
  const top = { transactions: n, categories: 1e6, accounts: 1e6 };
  const list = [
    { t: 1001, top, m: 'POST', p: '/transactions', id: n + 1, b: { merchant: 'HR Made', date: '2026-12-01', amount: 5, category_id: cat(L), account_id: cash(L) } },
    { t: 1002, m: 'PATCH', p: `/made-up/${n}`, b: { amount: 1 } },
    { t: 1003, m: 'PATCH', p: `/transactions/${n}`, b: { amount: 66.66 } },
  ];
  fs.writeFileSync(path.join(L.dir, 'unsent.jsonl'), marked(L, list).map((x) => JSON.stringify(x) + '\n').join(''));
  const r = await ok(L, 'POST', '/api/local/replay', { since: 0 });
  assert.deepEqual([r.done, r.failed], [2, 1], JSON.stringify(r));
  assert.equal(v(L, 'SELECT amount FROM transactions WHERE id = ?', n), -66.66, 'a record older than the batch is still edited');
  // A list written before changes carried a mark: what it names counts as already there only for kinds of record nothing in
  // the list could have made.
  const old = async (list) => { const M = await sample(t, local); fs.writeFileSync(path.join(M.dir, 'unsent.jsonl'), marked(M, list(M)).map((x) => JSON.stringify(x) + '\n').join('')); return { M, r: await ok(M, 'POST', '/api/local/replay', { since: 0 }) }; };
  const plain = (M, merchant, t = 1001) => ({ t, m: 'POST', p: '/transactions', b: { merchant, date: '2026-12-01', amount: 5, category_id: cat(M), account_id: cash(M) } });
  const alone = await old((M) => [plain(M, 'HR Old plain')]);
  assert.deepEqual([alone.r.done, alone.r.failed], [1, 0], 'a plain purchase from before goes through: ' + JSON.stringify(alone.r));
  assert.equal(v(alone.M, "SELECT COUNT(*) FROM transactions WHERE merchant = 'HR Old plain'"), 1);
  const withEdit = await old((M) => { const n = shared(M, M) && v(M, "SELECT max(id) FROM transactions WHERE merchant = 'HR Shared'"); return [plain(M, 'HR Old plain'), { t: 1002, m: 'PATCH', p: `/transactions/${n}`, b: { amount: 1 } }]; });
  assert.deepEqual([withEdit.r.done, withEdit.r.failed], [1, 1], 'an edit of a purchase, in a list that also added purchases, is held: ' + JSON.stringify(withEdit.r));
  const withAccount = await old((M) => [{ t: 1001, m: 'POST', p: '/setup/account', b: { type: 'checking', name: 'HR Old account', balance: 5 } }, plain(M, 'HR Old plain', 1002)]);
  assert.deepEqual([withAccount.r.done, withAccount.r.failed], [0, 2], 'an account is held; a purchase naming an account, in a list that also added one, is held: ' + JSON.stringify(withAccount.r));
  assert.equal(v(withAccount.M, "SELECT COUNT(*) FROM transactions WHERE merchant = 'HR Old plain'"), 0);
  // A note with no mark of what the person saw (written by a Ledger from before marks) is held, even a plain purchase:
  // nothing proves its category and account are the ones meant.
  const M = await sample(t, local);
  fs.writeFileSync(path.join(M.dir, 'unsent.jsonl'), JSON.stringify(plain(M, 'HR Unmarked')) + '\n');
  const bare = await ok(M, 'POST', '/api/local/replay', { since: 0 });
  assert.deepEqual([bare.done, bare.failed], [0, 1], JSON.stringify(bare));
  assert.equal(v(M, "SELECT COUNT(*) FROM transactions WHERE merchant = 'HR Unmarked'"), 0);
});
