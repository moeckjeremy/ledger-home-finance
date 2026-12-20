// Inside the apps, each change is noted beside the Ledger so it can be made again after another device's newer Ledger
// arrives (server/localmark.js). Those notes must never hold a secret: a key, token, password, setup code or a
// calendar's private link is taken out before the note is written, a change that was only a secret is not made again,
// and notes written before this are cleaned at start. Every route is read, so one added tomorrow with a secret-looking
// field that the rule misses fails here. Only a body's top-level fields are read, by the rule and by this walk: a route
// that one day takes a secret inside a nested object would pass here unseen, so give such a field its own check.
// Made-up values only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOOKS_SECRET = /(key|token|password|passcode|secret|code|access|calendar|ics)/i;

test('every route field named like a secret is taken out of the notes (or is known not to be one)', async () => {
  // Imported here, so the database it opens must be a throwaway one, never the folder's own data/.
  process.env.LEDGER_DATA_DIR = fs.mkdtempSync(path.join((await import('node:os')).tmpdir(), 'ledger-unsent-'));
  const { SECRET_FIELD, NOT_SECRET } = await import(path.join(root, 'server', 'localmark.js'));
  const misses = [];
  const dir = path.join(root, 'server');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const routes = [...src.matchAll(/app\.(post|put|patch|delete)\(\s*['"`]\/api([^'"`]+)['"`]/g)];
    routes.forEach((m, i) => {
      const body = src.slice(m.index, i + 1 < routes.length ? routes[i + 1].index : src.length).slice(0, 6000);
      const fields = new Set();
      for (const x of body.matchAll(/(?:req\.body|\bb)\??\.([A-Za-z_]+)/g)) fields.add(x[1]);
      for (const x of body.matchAll(/const\s*\{([^}]*)\}\s*=\s*req\.body/g)) x[1].split(',').map((s) => s.trim().split(/[:=\s]/)[0]).filter(Boolean).forEach((n) => fields.add(n));
      for (const name of fields) {
        if (!LOOKS_SECRET.test(name) || SECRET_FIELD.test(name)) continue;
        if ((NOT_SECRET[m[2]] || []).includes(name)) continue;
        misses.push(`${m[1].toUpperCase()} /api${m[2]} (${f}): "${name}"`);
      }
    });
  }
  assert.deepEqual(misses, [], 'fields that look like secrets but would be kept in the notes: add them to SECRET_FIELD, or to NOT_SECRET with a reason');
});

test('inside the apps, a saved key never reaches the notes; the rest of a change does; old notes are cleaned', async (t) => {
  const secret = 's'.repeat(40);
  const L = await startLedger({ LEDGER_LOCAL_SECRET: secret, LEDGER_REPLAY_NEXT: '1' });
  const file = path.join(L.dir, 'unsent.jsonl');
  const KEY = 'qrst uvwx yzab cdef';
  assert.equal((await L.call('PUT', '/api/mail', { password: KEY })).status, 200);
  assert.equal((await L.call('PUT', '/api/mail', { user: 'sample@example.com', password: 'abcd efgh ijkl mnop' })).status, 200);
  const notes = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  assert.ok(notes.length > 0, 'changes were noted');
  assert.ok(!notes.includes(KEY) && !notes.includes('abcd efgh'), 'no secret in the notes');
  assert.ok(notes.includes('sample@example.com'), 'the rest of the change is kept');
  assert.match(notes, /"secret":true/, 'a change that was only a key is marked, not kept');
  await L.stop({ keep: true });
  // A note from before: written with its secret.
  fs.appendFileSync(file, JSON.stringify({ t: Date.now(), m: 'POST', p: '/simplefin/connect', b: { token: 'made-up-setup-token-xyz' } }) + '\n');
  const again = await startLedger({ LEDGER_LOCAL_SECRET: secret, LEDGER_REPLAY_NEXT: '1' }, { dir: L.dir });
  t.after(() => again.stop());
  const after = fs.readFileSync(file, 'utf8');
  assert.ok(!after.includes('made-up-setup-token-xyz'), 'an older note is cleaned at start');
  const replay = await again.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(replay.status, 200, replay.text);
  assert.ok(replay.body.what.some((w) => /connection you set up/.test(w)), `the household is told to set it up again: ${JSON.stringify(replay.body.what)}`);
});

test('an email set-up is not made again on another copy: the household is told to set it up there', async (t) => {
  const secret = 't'.repeat(40);
  const L = await startLedger({ LEDGER_LOCAL_SECRET: secret, LEDGER_REPLAY_NEXT: '1' });
  t.after(() => L.stop());
  // The ordinary save: the address and a new app password together, and nothing else.
  assert.equal((await L.call('PUT', '/api/mail', { user: 'sample@example.com', password: 'abcd efgh ijkl mnop' })).status, 200);
  const at = path.join(L.dir, 'unsent.jsonl');
  for (let i = 0; i < 50 && !fs.existsSync(at); i++) await new Promise((r) => setTimeout(r, 20));   // noted as the answer finishes
  const notes = fs.readFileSync(at, 'utf8');
  assert.ok(!notes.includes('abcd efgh'), 'no password in the notes');
  // The copy this change is made again on: the shared one, which never had it.
  const d = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  d.exec("DELETE FROM settings WHERE key IN ('mail_user', 'mail_password')");
  d.close();
  const replay = await L.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(replay.status, 200, replay.text);
  const kept = new DatabaseSync(path.join(L.dir, 'ledger.db'), { readOnly: true });
  // Mail is not made again by itself (server/replayroutes.js, REPLAY): nothing of it is written, and it is listed.
  try { assert.equal(kept.prepare("SELECT value FROM settings WHERE key = 'mail_user'").get()?.value, undefined, 'the address is not made again'); } finally { kept.close(); }
  assert.deepEqual([replay.body.done, replay.body.failed], [0, 1], 'counted, so the app says so');
  assert.equal(replay.body.what.length, 1, `the household is told: ${JSON.stringify(replay.body.what)}`);
});

// A replay that another Ledger interrupts: what it made went with the Ledger it replaced, so the list goes back to
// what it was, in order; a change under way at that moment is not made in the new one; and the replay that follows
// makes each change once. The second change waits (tests/replaywait.mjs) while a newer Ledger is set in place the way the phone's engine does it (tests/replacehook.mjs): the purchase the replay
// had made is taken out of the file first, since the newer Ledger never had it.
test('a replay interrupted by another Ledger puts the list back as it was, and the next replay makes each change once', async (t) => {
  const { dbRun, stamped } = await import('./overlaphelp.mjs');
  const secret = 'r'.repeat(40);
  const L = await startLedger({ LEDGER_LOCAL_SECRET: secret, LEDGER_REPLAY_NEXT: '1', NODE_OPTIONS: `--import=${path.join(root, 'tests', 'replaywait.mjs')}`, REPLAY_WAIT_AT: '1' }, { args: ['--import', path.join(root, 'tests', 'replacehook.mjs')] });
  t.after(() => L.stop());
  const { from, cat } = dbRun(L, (d) => ({
    from: d.prepare("SELECT id FROM accounts WHERE type = 'checking' ORDER BY id LIMIT 1").get().id,
    cat: d.prepare("SELECT id FROM categories WHERE kind = 'expense' ORDER BY id LIMIT 1").get().id,
  }));
  const notesFile = path.join(L.dir, 'unsent.jsonl');
  const before = [
    { t: 1001, m: 'POST', p: '/transactions', b: { date: '2026-12-01', merchant: 'Replay first', amount: 12.34, category_id: cat, account_id: from } },
    { t: 1002, m: 'POST', p: '/transactions', b: { date: '2026-12-01', merchant: 'Replay second', amount: 23.45, category_id: cat, account_id: from } },
    { t: 1003, m: 'POST', p: '/transactions', b: { date: '2026-12-01', merchant: 'Replay third', amount: 56.78, category_id: cat, account_id: from } },
  ];
  fs.writeFileSync(notesFile, stamped(L.dir, before).map((e) => JSON.stringify(e)).join('\n') + '\n');
  const count = (name) => dbRun(L, (d) => d.prepare('SELECT COUNT(*) n FROM transactions WHERE merchant = ?').get(name).n);

  const replaying = L.call('POST', '/api/local/replay', { since: 0 });
  const waiting = path.join(L.dir, 'replay-waiting');
  for (let i = 0; i < 400 && !fs.existsSync(waiting); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(fs.existsSync(waiting), 'the second change is waiting');
  const answer = () => fs.writeFileSync(path.join(L.dir, 'replay-go'), '');
  assert.equal(count('Replay first'), 1, 'the first change was made before the second began');
  dbRun(L, (d) => d.prepare("DELETE FROM transactions WHERE merchant = 'Replay first'").run());
  process.kill(L.pid, 'SIGUSR2');
  const done = path.join(L.dir, 'replaced-by-test');
  for (let i = 0; i < 100 && !fs.existsSync(done); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(fs.existsSync(done), 'the newer Ledger was set in place');
  answer();
  const r = await replaying;
  assert.equal(r.status, 409, r.text);
  const after = fs.readFileSync(notesFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(after, before, 'the list is back as it was, in order, with nothing the interrupted replay made');
  assert.equal(count('Replay third'), 0, 'nothing after the interruption was made in the newer Ledger');
  assert.equal(count('Replay second'), 0, 'the change under way was not kept in it');

  const again = await L.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(again.status, 200, again.text);
  assert.equal(again.body.done, 3, again.text);
  assert.equal(count('Replay first'), 1, 'made once');
  assert.equal(count('Replay second'), 1, 'made once');
  assert.equal(count('Replay third'), 1, 'made once');
});
