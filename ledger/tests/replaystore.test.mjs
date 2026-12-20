// The device replay when storage fails or the app's word that changes reached iCloud comes at an awkward moment
// (server/localmark.js). A write that fails, or says it wrote everything when it didn't, never removes the only good
// copy: the replay answers a failure, the list stays where it was, and once storage works again each change is made
// exactly once. "These reached iCloud" never takes evidence from a replay that is running or one it doesn't cover.
// Throwaway Ledgers on this machine; storage faults are made by a hook loaded into the throwaway engine only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startLedger } from './helpers.mjs';
import { sample, dbRun, stamped } from './overlaphelp.mjs';

const local = { LEDGER_LOCAL_SECRET: 's'.repeat(40), LEDGER_REPLAY_NEXT: '1' };
const journal = (L) => path.join(L.dir, 'unsent.jsonl');
const batchFile = (L) => path.join(L.dir, 'unsent.replaying.json');
const read = (L) => { try { return fs.readFileSync(journal(L), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x)); } catch { return []; } };
const write = (L, list) => fs.writeFileSync(journal(L), stamped(L.dir, list).map((x) => JSON.stringify(x) + '\n').join(''));
const items = (L) => dbRun(L, (d) => d.prepare("SELECT merchant, amount FROM transactions WHERE merchant LIKE 'RS %' ORDER BY id").all().map((r) => [r.merchant, r.amount]));
const one = (L, name = 'RS Local', t = 1001) => dbRun(L, (d) => ({ t, m: 'POST', p: '/transactions', id: d.prepare('SELECT max(id) n FROM transactions').get().n,
  b: { merchant: name, date: '2026-12-01', amount: 12.34, category_id: d.prepare("SELECT min(id) n FROM categories WHERE kind = 'expense'").get().n, account_id: d.prepare("SELECT min(id) n FROM accounts WHERE type = 'checking'").get().n } }));
const replay = (L) => L.call('POST', '/api/local/replay', { since: 0 });

// Storage faults, switched on by a file beside the data: a rename onto the notes that fails, or a write to a list being
// written whole that says it wrote everything but wrote only its first 12 bytes.
const faults = String.raw`
import fs from 'node:fs';
import path from 'node:path';
const dir = process.env.LEDGER_DATA_DIR, on = (s) => fs.existsSync(path.join(dir, 'fault-' + s));
const rename = fs.renameSync, open = fs.openSync, write = fs.writeSync, paths = new Map();
fs.renameSync = function (a, b, ...r) { if (on('rename') && String(b).endsWith('/unsent.jsonl')) throw Object.assign(new Error('made-up failed rename'), { code: 'ENOSPC' }); return rename(a, b, ...r); };
fs.openSync = function (p, ...r) { const fd = open(p, ...r); paths.set(fd, String(p)); return fd; };
fs.writeSync = function (fd, data, ...r) {
  if (on('short') && /\.tmp$/.test(paths.get(fd) || '') && Buffer.isBuffer(data)) { write(fd, data, 0, Math.min(12, data.length)); return data.length; }
  return write(fd, data, ...r);
};`;
const withFaults = { args: ['--import', 'data:text/javascript,' + encodeURIComponent(faults)] };
const fault = (L, s, yes = true) => (yes ? fs.writeFileSync(path.join(L.dir, 'fault-' + s), 'yes') : fs.rmSync(path.join(L.dir, 'fault-' + s), { force: true }));

test('a put-back that cannot be written keeps the batch; once storage works it goes back and is made once', async (t) => {
  const L = await startLedger(local, withFaults);
  t.after(() => L.stop());
  const all = stamped(L.dir, [one(L)]);
  // A batch left part-way into another Ledger (its mark is not this one's): it must go back to the list.
  fs.writeFileSync(batchFile(L), JSON.stringify({ batch: 'another-ledger', since: 0, all, mine: all, top: all[0].top, done: false }));
  write(L, []);
  fault(L, 'rename');
  const r = await replay(L);
  assert.equal(r.status, 503, `a failure the app sees: ${r.text}`);
  assert.deepEqual(JSON.parse(fs.readFileSync(batchFile(L), 'utf8')).all, all, 'the batch is still there');
  assert.deepEqual(items(L), []);
  fault(L, 'rename', false);
  const again = await replay(L);
  assert.equal(again.status, 200, again.text);
  assert.deepEqual(items(L), [['RS Local', -12.34]], 'made exactly once');
});

test('a batch write that comes up short is caught before the list is emptied; nothing is lost', async (t) => {
  let L = await startLedger(local, withFaults);
  t.after(() => L.stop());
  const list = [one(L)];
  write(L, list);
  fault(L, 'short');
  const r = await replay(L);
  assert.equal(r.status, 503, `a failure the app sees: ${r.text}`);
  assert.deepEqual(read(L), list, 'the list is as it was');
  assert.equal(fs.existsSync(batchFile(L)), false, 'no half-written batch was put in place');
  assert.equal(dbRun(L, (d) => d.prepare("SELECT value FROM settings WHERE key = 'replay_batch'").get()), undefined, 'and no mark left naming it');
  fault(L, 'short', false);
  // Started again, then twice more, with storage working: exactly one purchase.
  for (let i = 0; i < 2; i++) { const { dir } = L; await L.stop({ keep: true }); L = await startLedger(local, { dir }); }
  const again = await replay(L);
  assert.equal(again.status, 200, again.text);
  assert.deepEqual(items(L), [['RS Local', -12.34]]);
});

test('an upload acknowledged up to before the replay\'s own notes keeps its answer: asked again, nothing is made twice', async (t) => {
  const L = await sample(t, local);
  write(L, [one(L)]);
  const first = await replay(L);
  assert.equal(first.status, 200, first.text);
  const fresh = read(L)[0];
  assert.ok(fresh.t > 2000);
  assert.equal((await L.call('POST', '/api/local/sent', { upto: 2000 })).status, 200);
  const again = await replay(L);
  assert.deepEqual(again.body, first.body, 'the same answer');
  assert.deepEqual(items(L), [['RS Local', -12.34]], 'made once');
  // Acknowledged up to the replay's own notes: now let go.
  assert.equal((await L.call('POST', '/api/local/sent', { upto: fresh.t })).status, 200);
  assert.equal(fs.existsSync(batchFile(L)), false, 'the finished replay is let go once iCloud has its changes');
});

test('acknowledging while the notes cannot be written answers a failure and keeps the finished replay', async (t) => {
  const L = await startLedger(local, withFaults);
  t.after(() => L.stop());
  write(L, [one(L)]);
  const first = await replay(L);
  assert.equal(first.status, 200, first.text);
  fault(L, 'rename');
  const r = await L.call('POST', '/api/local/sent', { upto: Date.now() + 1000 });
  assert.equal(r.status, 503, r.text);
  assert.ok(fs.existsSync(batchFile(L)), 'the finished replay is kept');
  const again = await replay(L);
  assert.deepEqual(again.body, first.body, 'asked again: the same answer');
  fault(L, 'rename', false);
  assert.equal((await L.call('POST', '/api/local/sent', { upto: Date.now() + 1000 })).status, 200);
  assert.equal(fs.existsSync(batchFile(L)), false);
  assert.deepEqual(items(L), [['RS Local', -12.34]], 'made once');
});
