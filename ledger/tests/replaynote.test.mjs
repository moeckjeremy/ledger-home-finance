// A change made again whose fresh note can't be written (server/localmark.js, run and finish): it is in the Ledger, so
// it is never sent a second time. The note is written again at once if it can be; if not, the place is recorded as
// made and the replay answers a failure, and the next replay (after a restart too) counts it done and writes its note.
// Throwaway Ledgers; the storage fault is made by a hook loaded into the throwaway engine only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startLedger } from './helpers.mjs';
import { dbRun, stamped } from './overlaphelp.mjs';

const local = { LEDGER_LOCAL_SECRET: 'n'.repeat(40), LEDGER_REPLAY_NEXT: '1' };
const journal = (L) => path.join(L.dir, 'unsent.jsonl');
const notes = (L) => fs.readFileSync(journal(L), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x));
const rows = (L) => dbRun(L, (d) => d.prepare("SELECT merchant FROM transactions WHERE merchant LIKE 'RN %' ORDER BY id").all().map((r) => r.merchant));
// Each "fail-append-N" file fails the next N appends to the notes, then goes.
const hook = String.raw`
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
};`;
const withHook = { args: ['--import', 'data:text/javascript,' + encodeURIComponent(hook)] };
async function ready(t) {
  const L = await startLedger(local, withHook);
  t.after(() => L.stop());
  const n = dbRun(L, (d) => ({ cat: d.prepare("SELECT min(id) n FROM categories WHERE kind = 'expense'").get().n, acct: d.prepare("SELECT min(id) n FROM accounts WHERE type = 'checking'").get().n, id: d.prepare('SELECT max(id) n FROM transactions').get().n }));
  fs.writeFileSync(journal(L), stamped(L.dir, [{ t: 1001, m: 'POST', p: '/transactions', id: n.id + 1, b: { merchant: 'RN Once', date: '2026-12-01', amount: 15, category_id: n.cat, account_id: n.acct } }]).map((x) => JSON.stringify(x) + '\n').join(''));
  return L;
}
const fresh = (L) => notes(L).filter((e) => e.r && e.k === 0);

test('a fresh note lost once is written again; the replay goes through once', async (t) => {
  const L = await ready(t);
  fs.writeFileSync(path.join(L.dir, 'fail-append'), '1');
  const r = await L.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(rows(L), ['RN Once']);
  assert.equal(fresh(L).length, 1, 'its fresh note is there');
});

for (const restart of [false, true]) test(`a fresh note that can't be written at all: a failure, then made once${restart ? ', across a restart' : ''}`, async (t) => {
  let L = await ready(t);
  fs.writeFileSync(path.join(L.dir, 'fail-append'), '2');
  const r = await L.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(r.status, 503, r.text);
  assert.deepEqual(rows(L), ['RN Once'], 'made once');
  assert.equal(fresh(L).length, 0);
  if (restart) {
    // Started again, the engine finishes the replay left part-way by itself: the place recorded as made is done.
    const { dir } = L; await L.stop({ keep: true }); L = await startLedger(local, { dir }); t.after(() => L.stop());
    for (let i = 0; i < 100 && !fresh(L).length; i++) await new Promise((go) => setTimeout(go, 50));
    assert.equal(fresh(L).length, 1, 'finished at start, its fresh note written');
  } else assert.equal((await L.call('POST', '/api/local/sent', { upto: Date.now() + 1000 })).status, 409, 'nothing let go while it is unfinished');
  const again = await L.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(again.status, 200, again.text);
  assert.deepEqual(rows(L), ['RN Once'], 'still once');
  assert.equal(fresh(L).length, 1, 'its fresh note written now');
});
