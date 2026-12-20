// Signing in, as a test of the doors that let someone in or take data away: the
// first password can't be set twice, a sign-in cookie is the only key and is kept from page scripts, signing out ends
// it, a changed password signs the other devices out and retires the old one, and guessing is slowed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

const ONE = 'a test password 1', TWO = 'another test password 2';
const send = (ledger, method, p, body, cookie) => fetch(ledger.url + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
const cookieOf = (res) => (res.headers.get('set-cookie') || '').split(';')[0];
const signIn = async (ledger, password) => { const res = await send(ledger, 'POST', '/api/auth/login', { password }); return { status: res.status, cookie: cookieOf(res), raw: res.headers.get('set-cookie') || '' }; };
const opens = async (ledger, cookie) => (await send(ledger, 'GET', '/api/accounts', null, cookie)).status;

test('signing in, signing out, and changing the password', async (t) => {
  const ledger = await startLedger();
  t.after(() => ledger.stop());

  assert.equal((await send(ledger, 'POST', '/api/auth/setup', { password: 'short' })).status, 400, 'a password under 8 characters');
  assert.equal((await send(ledger, 'POST', '/api/auth/setup', { password: ONE })).status, 200);
  assert.equal((await send(ledger, 'POST', '/api/auth/setup', { password: TWO })).status, 400, 'the first password cannot be set again by someone else');
  assert.equal(await opens(ledger), 401, 'nothing opens without a sign-in once a password is set');

  assert.equal((await signIn(ledger, 'not the password')).status, 401);
  const a = await signIn(ledger, ONE);
  assert.equal(a.status, 200);
  assert.match(a.raw, /HttpOnly/i, 'page scripts cannot read the sign-in');
  assert.match(a.raw, /SameSite=Lax/i, 'other sites cannot send it along');
  assert.equal(await opens(ledger, a.cookie), 200);
  assert.equal(await opens(ledger, a.cookie.replace(/=.*/, '=') + 'x'.repeat(48)), 401, 'a made-up sign-in');

  // Signing out ends that sign-in, on the server and not only in the browser.
  const b = await signIn(ledger, ONE);
  assert.equal((await send(ledger, 'POST', '/api/auth/logout', {}, b.cookie)).status, 200);
  assert.equal(await opens(ledger, b.cookie), 401, 'a signed-out cookie no longer opens anything');

  // Changing the password: the current one is asked for, other devices are signed out, the old one stops working.
  const c = await signIn(ledger, ONE);
  assert.equal((await send(ledger, 'POST', '/api/auth/password', { current: 'wrong', password: TWO }, a.cookie)).status, 401);
  assert.equal((await send(ledger, 'POST', '/api/auth/password', { current: ONE, password: 'short' }, a.cookie)).status, 400);
  const changed = await send(ledger, 'POST', '/api/auth/password', { current: ONE, password: TWO }, a.cookie);
  assert.equal(changed.status, 200);
  assert.equal((await changed.json()).signedOut, 2, 'the sign-in made when the password was first set, and the other device');
  assert.equal(await opens(ledger, c.cookie), 401, 'the other device is signed out');
  assert.equal(await opens(ledger, a.cookie), 200, 'the device that changed it stays in');
  assert.equal((await signIn(ledger, ONE)).status, 401, 'the old password is retired');
  assert.equal((await signIn(ledger, TWO)).status, 200);
});

test('guessing is slowed: after eight wrong tries from one address, even the right password waits', async (t) => {
  const ledger = await startLedger();
  t.after(() => ledger.stop());
  assert.equal((await send(ledger, 'POST', '/api/auth/setup', { password: ONE })).status, 200);
  for (let i = 0; i < 8; i++) assert.equal((await signIn(ledger, `guess number ${i}`)).status, 401);
  assert.equal((await signIn(ledger, ONE)).status, 429, 'locked for 15 minutes');
});

test('"choose a different password" can\'t be used to find another person\'s password: five tries, then wait', async (t) => {
  const ledger = await startLedger();
  t.after(() => ledger.stop());
  assert.equal((await send(ledger, 'POST', '/api/auth/setup', { password: ONE })).status, 200);
  const me = await signIn(ledger, ONE);
  const OTHER = 'a third test password 3';
  assert.equal((await send(ledger, 'POST', '/api/auth/people', { name: 'Sample Person', password: OTHER }, me.cookie)).status, 200);
  const other = await signIn(ledger, OTHER);
  assert.equal(other.status, 200);
  // The other person tries to change theirs to the first sign-in's password, again and again.
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await send(ledger, 'POST', '/api/auth/password', { current: OTHER, password: ONE }, other.cookie)).status);
  assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429], 'the sixth try is told to wait');
  assert.equal((await send(ledger, 'POST', '/api/auth/people', { name: 'Another Sample', password: OTHER }, me.cookie)).status, 429, 'adding people waits too: the copy has had its five');
});
