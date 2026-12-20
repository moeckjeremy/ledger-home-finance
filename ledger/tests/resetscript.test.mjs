// The password reset script for a self-hosted copy (server/reset-password.js). It used to remove the password, which
// left every route open to whoever could reach the copy until a new one was chosen. It now replaces the password with
// a new one of its own making, shown where the command was run, so the copy is never without a password.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { startLedger } from './helpers.mjs';

const root = new URL('..', import.meta.url).pathname;
const login = (L, password) => fetch(L.url + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) });

test('after the reset script the copy still asks for a password: the new one the script made', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  assert.equal((await L.call('POST', '/api/auth/setup', { password: 'the forgotten one 1' })).status, 200);
  const cookie = (await login(L, 'the forgotten one 1')).headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(L.url + '/api/settings', { headers: { cookie } })).status, 200);

  const env = { ...process.env, LEDGER_DATA_DIR: L.dir };
  assert.throws(() => execFileSync(process.execPath, ['server/reset-password.js'], { cwd: root, env, encoding: 'utf8', stdio: 'pipe' }), 'without --yes nothing is done');
  assert.equal((await fetch(L.url + '/api/settings', { headers: { cookie } })).status, 200, 'and the sign-in still stands');

  const said = execFileSync(process.execPath, ['server/reset-password.js', '--yes'], { cwd: root, env, encoding: 'utf8' });
  const once = /New password: ([A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4})\n/.exec(said)?.[1];
  assert.match(said, /^Ended \d+ sign-ins?\.$/m, "it counts sign-ins, never devices");
  assert.ok(once, 'the new password is shown once, in three groups of four');

  assert.equal((await fetch(L.url + '/api/settings', { headers: { cookie } })).status, 401, 'every device is signed out');
  assert.equal((await L.call('GET', '/api/settings')).status, 401, 'and nothing is open without a sign-in');
  const status = (await L.call('GET', '/api/auth/status')).body;
  assert.equal(status.passwordSet, true);
  assert.equal(status.signedIn, false);
  assert.equal((await L.call('POST', '/api/auth/setup', { password: 'a stranger chose this 1' })).status, 400, 'nobody can set a first password');
  assert.equal((await login(L, 'the forgotten one 1')).status, 401, 'the old password is gone');

  const again = await login(L, once);
  assert.equal(again.status, 200);
  const fresh = again.headers.get('set-cookie').split(';')[0];
  const changed = await fetch(L.url + '/api/auth/password', { method: 'POST', headers: { 'content-type': 'application/json', cookie: fresh }, body: JSON.stringify({ current: once, password: 'my own new one 22' }) });
  assert.equal(changed.status, 200, 'and it is changed in Settings like any password');
  assert.equal((await login(L, 'my own new one 22')).status, 200);
});
