// The database keeps a fingerprint of each sign-in, never the cookie, so a copy of it (a backup, the copy set aside by a
// bring-in) holds no working sign-in. Sign-ins from before the change held the cookie itself, and older backups still
// do, so the change ends them: each device signs in once more. Running the change again (as a bring-in does) signs
// nobody out. Signing other devices out and changing the password still end the other sign-ins. Made-up passwords only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const ONE = 'a test password 1', TWO = 'another test password 2';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const send = (L, method, p, body, cookie) => fetch(L.url + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined })
  .then(async (r) => ({ status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0], body: await r.json().catch(() => null) }));
const opens = async (L, cookie) => (await send(L, 'GET', '/api/accounts', null, cookie)).status;
const rows = (dir) => { const d = new DatabaseSync(path.join(dir, 'ledger.db'), { readOnly: true }); try { return d.prepare('SELECT token, hashed FROM sessions').all().map((r) => ({ ...r })); } finally { d.close(); } };

test('the database holds a fingerprint of each sign-in, and a copied fingerprint signs nobody in', { timeout: 60000 }, async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const first = (await send(L, 'POST', '/api/auth/setup', { password: ONE })).cookie;
  const value = first.split('=')[1];
  const kept = rows(L.dir);
  assert.equal(kept.length, 1);
  assert.notEqual(kept[0].token, value, 'the cookie itself is not in the database');
  assert.equal(kept[0].token, sha(value));
  assert.equal(await opens(L, first), 200);
  assert.equal(await opens(L, `${first.split('=')[0]}=${kept[0].token}`), 401, 'what the database holds does not work as a cookie');
});

test('sign-ins from before the change end; the ones made after survive a bring-in, and still end when they should', { timeout: 120000 }, async (t) => {
  const A = await startLedger();
  const first = (await send(A, 'POST', '/api/auth/setup', { password: ONE })).cookie;
  const name = first.split('=')[0];
  await A.stop({ keep: true });
  // As a Ledger before the change left them: the cookie itself in the table, and the change not yet run.
  const old = ['a'.repeat(64), 'b'.repeat(64)];
  const d = new DatabaseSync(path.join(A.dir, 'ledger.db'));
  d.exec("DELETE FROM sessions; ALTER TABLE sessions DROP COLUMN hashed; DELETE FROM migrations WHERE n = 8");
  for (const v of old) d.prepare('INSERT INTO sessions (token, expires, person, who) VALUES (?, ?, 0, \'\')').run(v, Date.now() + 86400000);
  d.close();

  const B = await startLedger({}, { dir: A.dir });
  t.after(() => B.stop());
  assert.deepEqual(rows(B.dir), [], 'every sign-in from before is ended');
  for (const v of old) assert.equal(await opens(B, `${name}=${v}`), 401, 'and none of them opens anything, from this copy or any older backup');

  const me = (await send(B, 'POST', '/api/auth/login', { password: ONE })).cookie;
  const two = (await send(B, 'POST', '/api/auth/login', { password: ONE })).cookie;
  const three = (await send(B, 'POST', '/api/auth/login', { password: ONE })).cookie;
  for (const c of [me, two, three]) assert.equal(await opens(B, c), 200);

  // A bring-in runs every change again: sign-ins made since are left alone.
  const made = await send(B, 'POST', '/api/export/ledger', { password: 'a long test password', connections: false }, me);
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const file = Buffer.from(await (await fetch(`${B.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`, { headers: { cookie: me } })).arrayBuffer());
  const post = (p, body, raw) => fetch(B.url + p, { method: 'POST', headers: { cookie: me, 'content-type': raw ? 'application/octet-stream' : 'application/json' }, body: raw ? body : JSON.stringify(body) }).then((r) => r.json());
  const sent = await post('/api/import/ledger', file, true);
  const opened = await post('/api/import/ledger/unlock', { token: sent.token, password: 'a long test password' });
  const applied = await post('/api/import/ledger/apply', { token: opened.token, confirm: 'replace everything' });
  assert.ok(applied.ok, JSON.stringify(applied));
  for (const c of [me, two, three]) assert.equal(await opens(B, c), 200, 'running the change again signs nobody out');

  // "Sign out my other devices" ends the others and keeps this one.
  const out = await send(B, 'POST', '/api/auth/signout-others', {}, me);
  assert.equal(out.body.signedOut, 2);
  assert.equal(await opens(B, two), 401);
  assert.equal(await opens(B, me), 200);

  // Changing the password ends the other sign-ins too.
  const other = (await send(B, 'POST', '/api/auth/login', { password: ONE })).cookie;
  const changed = await send(B, 'POST', '/api/auth/password', { current: ONE, password: TWO }, me);
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.signedOut, 1);
  assert.equal(await opens(B, other), 401);
  assert.equal(await opens(B, me), 200);

  // Signing out ends it on the server.
  assert.equal((await send(B, 'POST', '/api/auth/logout', {}, me)).status, 200);
  assert.equal(await opens(B, me), 401);
});
