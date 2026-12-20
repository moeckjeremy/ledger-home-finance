// Three doors that face someone who hasn't signed in. The content rule is sent however the copy was started; the
// sign-in screen's own answer tells a stranger what that screen needs and no more; and the widget's count of wrong
// keys goes by the connection's own address, which a header can't change, and is never emptied all at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

const get = (L, p, headers = {}) => fetch(L.url + p, { headers });

test('the content rule is sent on a copy started without NODE_ENV', async (t) => {
  const L = await startLedger({ NODE_ENV: '' });
  t.after(() => L.stop());
  const rule = (await get(L, '/api/auth/status')).headers.get('content-security-policy') || '';
  assert.match(rule, /default-src 'self'/);
  assert.match(rule, /frame-ancestors 'none'/);
  assert.match(rule, /connect-src 'self'/);
});

test('someone not signed in is told what the sign-in screen needs and no more', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const holidays = (await L.call('GET', '/api/auth/status')).body.holidays;
  assert.equal(typeof holidays, 'string', 'an open copy with no password yet answers in full');

  assert.equal((await L.call('POST', '/api/auth/setup', { password: 'a test password 1' })).status, 200);
  const out = (await L.call('GET', '/api/auth/status')).body;
  assert.equal(out.signedIn, false);
  assert.equal(out.passwordSet, true, 'the screen still learns there is a password to ask for');
  for (const k of ['holidays', 'budgetDay']) assert.equal(out[k], undefined, `${k} is not given to a stranger`);
  assert.equal(out.addAccount, 0);
  assert.deepEqual(out.passkeyOrigins, [], 'no passkey addresses but the one being asked');

  const login = await fetch(L.url + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'a test password 1' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const inside = await (await get(L, '/api/auth/status', { cookie })).json();
  assert.equal(inside.signedIn, true);
  assert.equal(typeof inside.holidays, 'string', 'signed in, the household\'s holidays are there again');
  assert.equal(typeof inside.budgetDay, 'number');
});

test('the widget\'s wrong-key count goes by the connection, not by a header', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const tries = [];
  for (let i = 0; i < 14; i++) tries.push((await get(L, '/api/glance', { authorization: `Bearer wrong-key-${i}`, 'cf-connecting-ip': `203.0.113.${i + 1}` })).status);
  assert.deepEqual(tries.slice(0, 12), Array(12).fill(401), 'twelve wrong keys are each refused');
  assert.deepEqual(tries.slice(12), [429, 429], 'then that connection waits, whatever address its header names');
});
