// Notes left by a Ledger that is no longer here (server/localmark.js, takeLeftovers): a Ledger brought in from the
// first screen or restored over one with changes not yet sent, or a replay left part-way. The app leaves
// `unsent.elsewhere`; the engine then sets the notes and the replay aside, lists every change on them once, makes
// none, and counts none as the new Ledger's own. A server copy keeps no notes at all, so a list that can't be written
// never refuses anything there. Throwaway Ledgers on this machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startLedger } from './helpers.mjs';
import { dbRun } from './overlaphelp.mjs';

const SECRET = 'l'.repeat(40);
const env = { LEDGER_LOCAL_SECRET: SECRET, LEDGER_HELD_MOST: '2' };
const held = async (L) => (await L.call('GET', '/api/replay/held')).body.items;
const names = (rows) => rows.map((x) => x.text.match(/“(\w+)”/)?.[1]);
const goals = (L) => dbRun(L, (d) => d.prepare('SELECT name FROM goals ORDER BY id').all().map((r) => r.name));
const goal = async (L, name) => { const r = await L.call('POST', '/api/goals', { name, target: 10 }); assert.equal(r.status, 200, r.text); };

test('a Ledger brought in over notes and a replay left part-way: each change listed once, none made, none its own', async (t) => {
  let L = await startLedger(env);
  t.after(() => L.stop());
  for (const n of ['One', 'Two', 'Three']) await goal(L, n);
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 503, 'part-way: the list holds two');
  const first = await held(L);
  assert.deepEqual(names(first), ['One', 'Two']);
  assert.equal((await L.call('POST', '/api/replay/held/read', { keys: first.map((x) => x.key) })).status, 200);
  await goal(L, 'Four');
  assert.ok(fs.existsSync(path.join(L.dir, 'unsent.replaying.json')));
  // Another Ledger, made elsewhere, put in place as the app does from the first screen: the marker first.
  const other = await startLedger({});
  const otherFile = path.join(L.dir, '..', `left-other-${process.pid}.db`);
  dbRun(other, (d) => d.exec(`VACUUM INTO '${otherFile.replace(/'/g, "''")}'`));
  await other.stop();
  const changedBefore = fs.statSync(path.join(L.dir, 'changed-user')).mtimeMs;
  const { dir } = L; await L.stop({ keep: true });
  for (const x of ['', '-wal', '-shm']) fs.rmSync(path.join(dir, `ledger.db${x}`), { force: true });
  fs.renameSync(otherFile, path.join(dir, 'ledger.db'));
  fs.writeFileSync(path.join(dir, 'unsent.elsewhere'), '');
  L = await startLedger(env, { dir });
  assert.deepEqual(names(await held(L)), ['Three', 'Four'], 'the rest listed, each once');
  assert.equal(fs.existsSync(path.join(dir, 'unsent.replaying.json')), false, 'no replay left to finish on this Ledger');
  assert.equal(fs.readdirSync(dir).some((n) => /^unsent\.leftover-|^unsent\.elsewhere$/.test(n)), false, 'nothing left waiting');
  const notes = (() => { try { return fs.readFileSync(path.join(dir, 'unsent.jsonl'), 'utf8').trim(); } catch { return ''; } })();
  assert.equal(notes, '', 'no note counts as this Ledger\'s own');
  assert.equal(fs.statSync(path.join(dir, 'changed-user')).mtimeMs, changedBefore, 'nothing marked this Ledger changed');
  assert.equal(dbRun(L, (d) => d.prepare("SELECT value FROM settings WHERE key = 'replay_batch'").get()), undefined);
  assert.deepEqual(goals(L), [], 'none of them made');
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200);
  assert.deepEqual(goals(L), [], 'and a replay makes none');
  const { dir: d2 } = L; await L.stop({ keep: true }); L = await startLedger(env, { dir: d2 });
  assert.deepEqual(names(await held(L)), ['Three', 'Four'], 'started again: listed once, not twice');
});

test('a list too full for the notes left: they wait, and come once the list is read', async (t) => {
  let L = await startLedger(env);
  t.after(() => L.stop());
  for (const n of ['Five', 'Six']) await goal(L, n);
  await L.call('POST', '/api/local/replay', { since: 0 });
  for (const n of ['Seven']) await goal(L, n);
  const { dir } = L; await L.stop({ keep: true });
  fs.writeFileSync(path.join(dir, 'unsent.elsewhere'), '');
  L = await startLedger(env, { dir });
  const rows = await held(L);
  assert.deepEqual(names(rows), ['Five', 'Six'], 'the list is full');
  assert.ok(fs.readdirSync(dir).some((n) => /^unsent\.leftover-/.test(n)), 'the rest waits in its file');
  await L.call('POST', '/api/replay/held/read', { keys: rows.map((x) => x.key) });
  await L.call('POST', '/api/local/replay', { since: 0 });
  assert.deepEqual(names(await held(L)), ['Seven']);
  assert.equal(fs.readdirSync(dir).some((n) => /^unsent\.leftover-/.test(n)), false);
});

test('a server copy keeps no notes: a list beside it that can\'t be written refuses nothing', async (t) => {
  const CODE = 'left-over-setup-code', PASSWORD = 'left over test 1';
  const L = await startLedger({ LEDGER_SETUP_CODE: CODE });
  t.after(() => L.stop());
  const j = path.join(L.dir, 'unsent.jsonl');
  fs.writeFileSync(j, ''); fs.chmodSync(j, 0o444);
  t.after(() => { try { fs.chmodSync(j, 0o644); } catch { /* gone */ } });
  // A server copy behind its password, signed in as the household would be.
  assert.equal((await L.call('POST', '/api/auth/setup', { code: CODE, password: PASSWORD })).status, 200);
  const login = await fetch(L.url + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const r = await fetch(L.url + '/api/goals', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Server', target: 5 }) });
  assert.equal(r.status, 200, await r.text());
  assert.equal(fs.readFileSync(j, 'utf8'), '', 'nothing noted');
  assert.deepEqual(goals(L), ['Server']);
});
