// A change made again whose note couldn't be written is recorded as made, and its note is written later (server/
// localmark.js, finish): with the address and body it was actually sent with, never the one it had on the other
// device, which may now name another record. Throwaway Ledgers; the faults are made by hooks loaded into the
// throwaway engine only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startLedger } from './helpers.mjs';
import { dbRun, ok, stamped } from './overlaphelp.mjs';

const env = { LEDGER_LOCAL_SECRET: 'r'.repeat(40), LEDGER_REPLAY_NEXT: '1' };
const journal = (dir) => path.join(dir, 'unsent.jsonl');
const notes = (dir) => { try { return fs.readFileSync(journal(dir), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x)); } catch { return []; } };
const batchOf = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'unsent.replaying.json'), 'utf8')); } catch { return null; } };
const gone = async (pid) => { for (let i = 0; i < 200; i++) { try { process.kill(pid, 0); } catch { return; } await new Promise((r) => setTimeout(r, 25)); } throw new Error('the engine did not end'); };
// Ends the engine at once once the replay has the answer for position 0; fails the next N appends to the notes while a
// "fail-append" file says N.
const hooks = String.raw`
import fs from 'node:fs';
import path from 'node:path';
const dir = process.env.LEDGER_DATA_DIR, flag = path.join(dir, 'fail-append'), open = fs.openSync;
// A note is appended by opening the notes for adding: that opening fails.
fs.openSync = function (p, how, ...rest) {
  if (String(p).endsWith('/unsent.jsonl') && how === 'a' && fs.existsSync(flag)) {
    const left = Number(fs.readFileSync(flag, 'utf8')) - 1;
    if (left > 0) fs.writeFileSync(flag, String(left)); else fs.rmSync(flag);
    throw Object.assign(new Error('made-up failed append'), { code: 'EIO' });
  }
  return open(p, how, ...rest);
};
const orig = globalThis.fetch;
globalThis.fetch = async function (url, init) {
  const r = await orig(url, init);
  if (process.env.RECOVER_KILL && String(init?.headers?.['x-ledger-replay'] || '').split(':')[2] === '0') process.kill(process.pid, 'SIGKILL');
  return r;
};`;
const withHooks = { args: ['--import', 'data:text/javascript,' + encodeURIComponent(hooks)] };

test('a note written after a lost append names the purchase as it was sent, not its number on the other device', async (t) => {
  const A = await startLedger({ ...env, RECOVER_KILL: '1' }, withHooks);
  t.after(() => A.stop({ keep: true }));
  const { dir } = A;
  const { cat, acct, n } = dbRun(A, (d) => ({ cat: d.prepare("SELECT min(id) n FROM categories WHERE kind = 'expense'").get().n, acct: d.prepare("SELECT min(id) n FROM accounts WHERE type = 'cash'").get().n, n: d.prepare('SELECT max(id) n FROM transactions').get().n }));
  // On cash: an edit to a purchase typed onto a bank-fed account waits for the bank's entry and is held, not made again.
  const list = stamped(dir, [
    { t: 1, m: 'POST', p: '/transactions', id: n + 1, b: { merchant: 'Recover made', date: '2026-12-01', amount: 15, category_id: cat, account_id: acct } },
    { t: 2, m: 'PATCH', p: `/transactions/${n + 1}`, b: { notes: 'Recover note' } },
  ]);
  // Another purchase here already has the number the other device used, so the one made again gets the next.
  await ok(A, 'POST', '/api/transactions', { merchant: 'Recover other', date: '2026-12-01', amount: 3, category_id: cat, account_id: acct, force: true });
  for (let i = 0; i < 100 && !notes(dir).length; i++) await new Promise((go) => setTimeout(go, 20));
  fs.writeFileSync(journal(dir), list.map((x) => JSON.stringify(x) + '\n').join(''));
  await A.call('POST', '/api/local/replay', { since: 0 }).catch(() => null);
  await gone(A.pid);
  // Started again with the next two appends failing: the edit is made, its note is lost twice, its place recorded.
  fs.writeFileSync(path.join(dir, 'fail-append'), '2');
  let L = await startLedger(env, { dir, ...withHooks });
  const first = L;
  t.after(() => first.stop({ keep: true }).catch(() => null));
  for (let i = 0; i < 200 && !batchOf(dir)?.made?.[1] && batchOf(dir)?.made?.[1] !== null; i++) await new Promise((go) => setTimeout(go, 25));
  assert.ok(Object.hasOwn(batchOf(dir)?.made || {}, '1'), JSON.stringify(batchOf(dir)));
  await L.stop({ keep: true });
  L = await startLedger(env, { dir });
  t.after(() => L.stop());
  for (let i = 0; i < 200 && !(batchOf(dir)?.done); i++) await new Promise((go) => setTimeout(go, 25));
  const made = dbRun(L, (d) => d.prepare("SELECT id, notes FROM transactions WHERE merchant = 'Recover made'").get());
  assert.ok(made && made.id !== n + 1, 'made again under another number');
  assert.equal(made.notes, 'Recover note', 'the edit is on it');
  const edit = notes(dir).filter((x) => x.r && x.k === 1);
  assert.equal(edit.length, 1, JSON.stringify(notes(dir)));
  assert.equal(edit[0].p, `/transactions/${made.id}`, 'its note names the purchase as it was sent');
});
