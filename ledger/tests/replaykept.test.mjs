// The device replay kept on disk while it runs (server/localmark.js). The engine is ended at once (SIGKILL, nothing
// tidied) at a chosen point of a replay, started again on the same folder, and must finish what was left: each change
// once, an edit on the purchase it was made to. Another Ledger in place by then gets the list back as it was read;
// a second start, or the same replay asked for again, changes nothing. Made-up Ledgers on this machine only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startLedger } from './helpers.mjs';
import { dbRun, dump, stamped } from './overlaphelp.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const env = { LEDGER_LOCAL_SECRET: 'k'.repeat(40), LEDGER_REPLAY_NEXT: '1' };
const notesOf = (dir) => { try { return fs.readFileSync(path.join(dir, 'unsent.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const batchOf = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'unsent.replaying.json'), 'utf8')); } catch { return null; } };
const purchases = (L) => dbRun(L, (d) => d.prepare("SELECT merchant, amount FROM transactions WHERE merchant LIKE 'R6 %' ORDER BY id").all().map((r) => [r.merchant, r.amount]));
const gone = async (pid) => { for (let i = 0; i < 200; i++) { try { process.kill(pid, 0); } catch { return; } await new Promise((r) => setTimeout(r, 25)); } throw new Error('the engine did not end'); };
const settled = async (dir) => { for (let i = 0; i < 200 && batchOf(dir) && !batchOf(dir).done; i++) await new Promise((r) => setTimeout(r, 25)); };

// Ends the engine at once when the replay sends position `at`: before it goes ('before'), or once its answer is back ('after').
const killer = String.raw`
const orig = globalThis.fetch;
const [when, at] = String(process.env.R6_KILL || ':').split(':');
globalThis.fetch = async function (url, init) {
  const pos = String(init?.headers?.['x-ledger-replay'] || '').split(':')[2];
  if (pos === undefined || pos !== at) return orig(url, init);
  if (when === 'before') process.kill(process.pid, 'SIGKILL');
  const r = await orig(url, init);
  if (when === 'after') process.kill(process.pid, 'SIGKILL');
  return r;
};`;
const withKiller = { args: ['--import', 'data:text/javascript,' + encodeURIComponent(killer)] };

// Two purchases noted with numbers the newer Ledger already uses (so each is made again under another), then an edit
// of the first. The edit must land on the first, whichever of the three the engine was ended at.
function threeNotes(L) {
  return dbRun(L, (d) => {
    const n = d.prepare('SELECT max(id) n FROM transactions').get().n;
    const cat = d.prepare("SELECT id FROM categories WHERE kind = 'expense' ORDER BY id LIMIT 1").get().id;
    // Cash: a purchase typed onto a bank account waits for the bank's own entry, and an edit of it is held.
    const acct = d.prepare("SELECT id FROM accounts WHERE type = 'cash' ORDER BY id LIMIT 1").get().id;
    const buy = (merchant, id, t) => ({ t, m: 'POST', p: '/transactions', b: { date: '2026-12-01', merchant, amount: 12.34, category_id: cat, account_id: acct }, id });
    return [buy('R6 First', n, 1001), buy('R6 Second', n + 1, 1002), { t: 1003, m: 'PATCH', p: `/transactions/${n}`, b: { amount: 27.89 } }];
  });
}
const write = (dir, list) => fs.writeFileSync(path.join(dir, 'unsent.jsonl'), stamped(dir, list).map((e) => JSON.stringify(e) + '\n').join(''));
const expected = [['R6 First', -27.89], ['R6 Second', -12.34]];

// A Ledger whose replay was ended at `point`; returns the engine started again on its folder, and the notes as written.
async function endedAt(t, point) {
  const A = await startLedger({ ...env, R6_KILL: point }, withKiller);
  t.after(() => A.stop({ keep: true }));   // ended already when the replay works as it should
  const list = threeNotes(A);
  write(A.dir, list);
  await A.call('POST', '/api/local/replay', { since: 0 }).catch(() => null);
  await gone(A.pid);
  return { dir: A.dir, list };
}
async function again(t, dir) {
  const L = await startLedger(env, { dir });
  t.after(() => L.stop());
  await settled(dir);
  return L;
}

for (const [point, what] of [['before:0', 'before its first change is sent'], ['after:0', 'once its first change is made and answered'], ['before:2', 'as its last change is sent']]) {
  test(`an engine ended ${what} finishes the replay when started again: each change once, the edit on the first purchase`, async (t) => {
    const { dir } = await endedAt(t, point);
    const L = await again(t, dir);
    assert.deepEqual(purchases(L), expected);
    assert.equal(batchOf(dir)?.done, true, 'the replay is marked finished');
    exactNotes(L, dir);
  });
}

// After a finished replay exactly its three fresh notes wait for iCloud: in order, each with its batch and place, each
// purchase with the number it was made under, and the edit pointing at the first purchase's new number.
function exactNotes(L, dir) {
  const ids = dbRun(L, (d) => d.prepare("SELECT id FROM transactions WHERE merchant LIKE 'R6 %' ORDER BY id").all().map((r) => r.id));
  const b = batchOf(dir).batch, notes = notesOf(dir);
  assert.deepEqual(notes.map((n) => [n.r, n.k, n.m, n.p]), [[b, 0, 'POST', '/transactions'], [b, 1, 'POST', '/transactions'], [b, 2, 'PATCH', `/transactions/${ids[0]}`]], 'the three fresh notes');
  assert.deepEqual(notes.slice(0, 2).map((n) => n.id), ids, 'each purchase noted with its new number');
}

test('a replay that runs through keeps exactly its fresh notes', async (t) => {
  const L = await startLedger(env);
  t.after(() => L.stop());
  write(L.dir, threeNotes(L));
  const r = await L.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.done, 3, r.text);
  assert.deepEqual(purchases(L), expected);
  exactNotes(L, L.dir);
});

test('another Ledger in place by the next start: the list goes back exactly as it was read, then a replay makes each change once', async (t) => {
  const { dir, list } = await endedAt(t, 'after:0');
  // Another device's Ledger taken in meanwhile: it has neither the purchase made nor this replay's mark.
  dbRun({ dir }, (d) => { d.prepare("DELETE FROM transactions WHERE merchant LIKE 'R6 %'").run(); d.prepare("DELETE FROM settings WHERE key = 'replay_batch'").run(); });
  const L = await again(t, dir);
  assert.deepEqual(purchases(L), [], 'nothing was made in the other Ledger');
  assert.deepEqual(notesOf(dir), list, 'the list is back as it was read');
  assert.equal(batchOf(dir), null);
  const r = await L.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(purchases(L), expected);
});

test('started a second time, or asked for the same replay again, a finished replay changes nothing', async (t) => {
  const { dir } = await endedAt(t, 'after:0');
  const L1 = await startLedger(env, { dir });
  await settled(dir);
  const before = { db: dump(L1), notes: notesOf(dir), batch: batchOf(dir) };
  process.kill(L1.pid, 'SIGKILL');
  await gone(L1.pid);
  const L = await again(t, dir);
  assert.deepEqual({ db: dump(L), notes: notesOf(dir), batch: batchOf(dir) }, before, 'the second start found nothing to do');
  const r = await L.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body, before.batch.result, 'the same answer, given again');
  assert.deepEqual(purchases(L), expected);
  await L.call('POST', '/api/local/sent', { upto: Date.now() + 1000 });
  assert.equal(batchOf(dir), null, 'once iCloud has the changes, the finished replay is let go');
});

test('the replay mark never lingers past its batch and never arrives with a Ledger from elsewhere', async (t) => {
  const { sample, set, setting, backup, restore, undo } = await import('./overlaphelp.mjs');
  const L = await sample(t, env);
  // A real replay of one purchase: its mark is in the Ledger until the app says the change reached iCloud.
  const one = dbRun(L, (d) => ({ cat: d.prepare("SELECT id FROM categories WHERE kind = 'expense' ORDER BY id LIMIT 1").get().id, acct: d.prepare("SELECT id FROM accounts WHERE type = 'cash' ORDER BY id LIMIT 1").get().id }));
  fs.writeFileSync(path.join(L.dir, 'unsent.jsonl'), JSON.stringify(stamped(L.dir, [{ t: 5001, m: 'POST', p: '/transactions', b: { date: '2026-12-01', merchant: 'R6 Mark', amount: 3.21, category_id: one.cat, account_id: one.acct }, id: 990001 }])[0]) + '\n');
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200);
  const batch = batchOf(L.dir);
  assert.ok(batch?.done && setting(L, 'replay_batch') === batch.batch, 'marked while the answer is kept');
  assert.equal((await L.call('POST', '/api/local/sent', { upto: Date.now() })).status, 200);
  assert.equal(setting(L, 'replay_batch'), undefined, 'gone once the changes are in iCloud');
  assert.equal(batchOf(L.dir), null, 'and the batch with it');

  // A mark left in the Ledger (an engine ended part-way) is not saved in a file, not kept by a bring-in, and not
  // brought back by Undo.
  // (On a server copy: a Ledger kept in the app makes its files through the app's own backups.)
  const S = await sample(t);
  set(S, { replay_batch: 'aaaaaaaaaaaa' });
  // The saved files themselves, opened here: no mark in either kind, while the Ledger they came from still has its own.
  for (const connections of [true, false]) {
    const marks = settingsIn(await backup(S, connections)).filter((r) => r.key === 'replay_batch');
    assert.deepEqual(marks, [], `no mark in a saved file (connections ${connections})`);
  }
  assert.equal(setting(S, 'replay_batch'), 'aaaaaaaaaaaa', 'the Ledger itself keeps its mark');
  // A file that does carry one (made by an older Ledger), brought in while this copy holds another: neither stays.
  const older = withSetting(await backup(S, true), 'replay_batch', 'cccccccccccc');
  assert.deepEqual(settingsIn(older).filter((r) => r.key === 'replay_batch').map((r) => r.value), ['cccccccccccc'], 'the older file carries a mark');
  set(S, { replay_batch: 'bbbbbbbbbbbb' });
  await restore(S, older);
  assert.equal(setting(S, 'replay_batch'), undefined, 'a bring-in leaves no mark, the file\'s or this copy\'s');
  // The copy Undo goes back to was saved with this copy's mark in it; going back brings no mark.
  await undo(S);
  assert.equal(setting(S, 'replay_batch'), undefined, 'Undo brings no old mark back');
});

// A saved Ledger file, opened and written the way server/wholeledger.js does ("LEDGERBK1", salt, rounds, AES-256-GCM).
const PASSWORD = 'sample backup only';
function opened(file) {
  const crypto = require('node:crypto');
  const key = crypto.pbkdf2Sync(Buffer.from(PASSWORD), file.subarray(9, 25), file.readUInt32BE(25), 32, 'sha256');
  const d = crypto.createDecipheriv('aes-256-gcm', key, file.subarray(29, 41));
  d.setAuthTag(file.subarray(file.length - 16));
  return Buffer.concat([d.update(file.subarray(41, file.length - 16)), d.final()]);
}
function locked(plain, like) {
  const crypto = require('node:crypto');
  const salt = like.subarray(9, 25), rounds = like.readUInt32BE(25), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', crypto.pbkdf2Sync(Buffer.from(PASSWORD), salt, rounds, 32, 'sha256'), iv);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([like.subarray(0, 29), iv, body, c.getAuthTag()]);
}
function inDb(file, fn) {
  const at = path.join(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ledger-file-')), 'f.db');
  fs.writeFileSync(at, opened(file));
  const d = new (require('node:sqlite').DatabaseSync)(at);
  try { return fn(d, at); } finally { if (d.isOpen) d.close(); fs.rmSync(path.dirname(at), { recursive: true, force: true }); }
}
const settingsIn = (file) => inDb(file, (d) => d.prepare('SELECT key, value FROM settings').all().map((r) => ({ ...r })));
const withSetting = (file, key, value) => inDb(file, (d, at) => { d.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value); d.close(); return locked(fs.readFileSync(at), file); });
