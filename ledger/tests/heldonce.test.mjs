// The list of changes not made (server/localmark.js) shows each change exactly once, and a change is never saved
// without its note. Two changes noted in the same millisecond to the same address are two rows, read apart; a stop
// between listing rows and recording that they were listed never brings back rows already read; a change whose note
// can't be written is refused, so the person sees it wasn't saved; a receipt removed through a split part or a
// transfer is named as a receipt.
// Throwaway Ledgers on this machine. The replay list is empty here, so every change is held and listed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startLedger } from './helpers.mjs';
import { dbRun } from './overlaphelp.mjs';

const SECRET = 's'.repeat(40);
const journal = (L) => path.join(L.dir, 'unsent.jsonl');
const notes = (L) => { try { return fs.readFileSync(journal(L), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x)); } catch { return []; } };
const put = (L, list) => fs.writeFileSync(journal(L), list.map((x) => JSON.stringify(x) + '\n').join(''));
const held = async (L) => (await L.call('GET', '/api/replay/held')).body.items;
const read = (L, keys) => L.call('POST', '/api/replay/held/read', { keys });
const replay = (L) => L.call('POST', '/api/local/replay', { since: 0 });
const goal = async (L, name) => { const r = await L.call('POST', '/api/goals', { name, target: 100 }); assert.equal(r.status, 200, r.text); };

// A stop just after the list file is put in place: the next write of the replay's own file fails once.
const faults = String.raw`
import fs from 'node:fs';
import path from 'node:path';
const dir = process.env.LEDGER_DATA_DIR, on = (s) => fs.existsSync(path.join(dir, 'fault-' + s));
const rename = fs.renameSync; let last = '';
fs.renameSync = function (a, b, ...r) {
  const to = String(b);
  if (on('after-list') && last.endsWith('/held.json') && to.endsWith('/unsent.replaying.json')) { fs.rmSync(path.join(dir, 'fault-after-list')); last = to; throw Object.assign(new Error('made-up stop'), { code: 'EIO' }); }
  last = to; return rename(a, b, ...r);
};`;
const withFaults = { args: ['--import', 'data:text/javascript,' + encodeURIComponent(faults)] };

test('two changes noted in the same millisecond to the same address are two rows, each read on its own', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET, LEDGER_HELD_MOST: '1' });
  t.after(() => L.stop());
  await goal(L, 'Trip'); await goal(L, 'Bikes');
  const two = notes(L).filter((e) => e.p === '/goals');
  assert.equal(two.length, 2);
  put(L, two.map((e) => ({ ...e, t: two[0].t })));
  const seen = [];
  for (let round = 0; round < 4 && seen.length < 3; round++) {
    await replay(L);
    const rows = await held(L);
    if (!rows.length) break;
    seen.push(...rows.map((x) => x.text));
    assert.equal((await read(L, rows.map((x) => x.key))).status, 200);
  }
  assert.deepEqual(seen.map((x) => x.match(/“(\w+)”/)?.[1]).sort(), ['Bikes', 'Trip'], `each shown once: ${JSON.stringify(seen)}`);
});

test('reading six rows leaves the seventh, even when it shares a millisecond with one of them', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
  t.after(() => L.stop());
  for (const n of ['A', 'B', 'C', 'D', 'E', 'F', 'G']) await goal(L, `Goal${n}`);
  const list = notes(L).filter((e) => e.p === '/goals');
  list[6].t = list[5].t;
  put(L, list);
  await replay(L);
  const rows = await held(L);
  assert.equal(rows.length, 7, 'seven rows');
  assert.equal(new Set(rows.map((x) => x.key)).size, 7, 'seven keys');
  const after = (await read(L, rows.slice(0, 6).map((x) => x.key))).body.items;
  assert.deepEqual(after.map((x) => x.text.match(/“(\w+)”/)?.[1]), ['GoalG'], 'the seventh is still listed');
});

test('a stop between listing rows and recording them: rows read are never listed again', async (t) => {
  let L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET, LEDGER_HELD_MOST: '2' }, withFaults);
  t.after(() => L.stop());
  for (const n of ['One', 'Two', 'Three']) await goal(L, n);
  fs.writeFileSync(path.join(L.dir, 'fault-after-list'), 'yes');
  const first = await replay(L);
  assert.equal(first.status, 503, first.text);
  const { dir } = L; await L.stop({ keep: true }); L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET, LEDGER_HELD_MOST: '2' }, { dir, ...withFaults });
  const seen = [];
  for (let round = 0; round < 5; round++) {
    const rows = await held(L);
    seen.push(...rows.map((x) => x.text.match(/“(\w+)”/)?.[1]));
    if (rows.length) assert.equal((await read(L, rows.map((x) => x.key))).status, 200);
    const r = await replay(L);
    if (r.status === 200 && !(await held(L)).length) break;
  }
  assert.deepEqual(seen.sort(), ['One', 'Three', 'Two'], `each shown exactly once: ${JSON.stringify(seen)}`);
});

test('a change whose note cannot be written is refused and not saved', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
  t.after(() => L.stop());
  await goal(L, 'Kept');
  fs.chmodSync(journal(L), 0o444);
  t.after(() => { try { fs.chmodSync(journal(L), 0o644); } catch { /* gone */ } });
  const g = await L.call('POST', '/api/goals', { name: 'Unnoted', target: 50 });
  assert.ok(g.status >= 500, `refused: ${g.status} ${g.text}`);
  assert.match(String(g.body?.error || ''), /wasn't saved/i, g.text);
  const ids = dbRun(L, (d) => ({ cat: d.prepare("SELECT min(id) n FROM categories WHERE kind = 'expense'").get().n, acct: d.prepare("SELECT min(id) n FROM accounts WHERE type = 'checking' OR type = 'cash'").get().n }));
  const add = await L.call('POST', '/api/transactions', { merchant: 'Unnoted Shop', date: '2026-12-01', amount: 9.99, category_id: ids.cat, account_id: ids.acct });
  assert.ok(add.status >= 500, `refused: ${add.status} ${add.text}`);
  assert.match(String(add.body?.error || ''), /wasn't saved/i, add.text);
  assert.deepEqual(dbRun(L, (d) => ({
    goals: d.prepare("SELECT name FROM goals WHERE name IN ('Kept', 'Unnoted') ORDER BY name").all().map((r) => r.name),
    adds: d.prepare("SELECT COUNT(*) n FROM transactions WHERE merchant = 'Unnoted Shop'").get().n,
  })), { goals: ['Kept'], adds: 0 }, 'neither was saved');
  fs.chmodSync(journal(L), 0o644);
  await goal(L, 'Later');
  assert.ok(notes(L).some((e) => e.b?.name === 'Later'), 'once the list can be written again, changes are saved and noted');
});

test('a receipt removed through a split part or a transfer is named as a receipt', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
  t.after(() => L.stop());
  const base = { t: Date.now() - 60000, top: {}, m: 'DELETE' };
  put(L, [{ ...base, p: '/transactions/5/receipt', was: { kind: 'part', name: 'Corner Market' } }, { ...base, t: base.t + 1, p: '/transactions/6/receipt', was: { kind: 'transfer', name: 'To savings' } }]);
  const r = await replay(L);
  assert.equal(r.status, 200, r.text);
  const rows = await held(L);
  assert.deepEqual(rows.map((x) => x.label), ['Receipt removed · Corner Market', 'Receipt removed · To savings']);
  for (const x of rows) assert.match(x.text, /^the .* receipt you removed/, x.text);
  assert.ok(r.body.still.every((s) => /receipt you removed/.test(s)), JSON.stringify(r.body.still));
});

test('LR-4: with every listed row read and more of the batch still to come, the batch is not marked done (the app then puts no other Ledger in place)', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET, LEDGER_HELD_MOST: '2' });
  t.after(() => L.stop());
  for (const n of ['First', 'Second', 'Third']) await goal(L, n);
  const r = await replay(L);
  assert.equal(r.status, 503, r.text);
  const rows = await held(L);
  assert.equal(rows.length, 2);
  assert.equal((await read(L, rows.map((x) => x.key))).status, 200);
  assert.deepEqual(await held(L), [], 'nothing left to read');
  const batch = JSON.parse(fs.readFileSync(path.join(L.dir, 'unsent.replaying.json'), 'utf8'));
  assert.notEqual(batch.done, true, 'the batch is part-way: CloudBackup.replayUnfinished holds another Ledger back');
  // Going on in this Ledger: only the one not listed yet, then the batch is done.
  assert.equal((await replay(L)).status, 200);
  assert.deepEqual((await held(L)).map((x) => x.text.match(/“(\w+)”/)?.[1]), ['Third']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(L.dir, 'unsent.replaying.json'), 'utf8')).done, true);
});
