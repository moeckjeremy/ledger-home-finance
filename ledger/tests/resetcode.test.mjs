// A forgotten password on a copy hosted for another household: the reset code's wrong ways in. A code is opened only
// with the copy's setup code; a wrong, spent, run-out or never-opened code changes nothing and signs nobody in; the
// right one works once, signs every device out and can't be used again; guessing is slowed per address.
// Made-up Ledgers on this machine only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';
import { dbRun } from './overlaphelp.mjs';

const SETUP = 'family-setup-code-for-tests-7', OLD = 'a test password 1', NEW = 'a newer test password 2';
// On such a copy the visitor's address is the one the tunnel reports, so each part of the test comes "from" its own.
const send = (L, p, body, { cookie, from = '203.0.113.1', setup } = {}) => fetch(L.url + p, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': from, ...(cookie ? { cookie } : {}), ...(setup ? { 'x-setup-code': setup } : {}) }, body: JSON.stringify(body || {}) })
  .then(async (r) => ({ status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0], body: await r.json().catch(() => null) }));
const open = (L, cookie) => fetch(L.url + '/api/accounts', { headers: cookie ? { cookie } : {} }).then((r) => r.status);

test('a reset code: opened only with the setup code, right once, and never a way in when wrong, spent or run out', { timeout: 60000 }, async (t) => {
  const L = await startLedger({ LEDGER_SETUP_CODE: SETUP });
  t.after(() => L.stop());
  assert.equal((await send(L, '/api/auth/setup', { code: SETUP, password: OLD })).status, 200);
  const phone = (await send(L, '/api/auth/login', { password: OLD })).cookie, laptop = (await send(L, '/api/auth/login', { password: OLD })).cookie;
  assert.equal(await open(L, phone), 200);

  // Before any code is opened, nothing resets: not an empty code, not a guess.
  for (const code of ['', 'AAAA-AAAA-AAAA']) {
    const r = await send(L, '/api/auth/reset', { code, password: NEW }, { from: '203.0.113.10' });
    assert.equal(r.status, 401, `no code is open: "${code}"`); assert.equal(r.cookie, '');
  }
  // Opening one needs the setup code, in its header; a signed-in household can't open one for itself.
  assert.equal((await send(L, '/api/auth/reset-open', {}, { from: '203.0.113.11' })).status, 401);
  assert.equal((await send(L, '/api/auth/reset-open', {}, { from: '203.0.113.11', setup: 'not-the-code' })).status, 401);
  assert.equal((await send(L, '/api/auth/reset-open', { code: SETUP }, { from: '203.0.113.11', cookie: phone })).status, 401, 'the setup code in the body, or a sign-in, opens nothing');
  const opened = await send(L, '/api/auth/reset-open', {}, { from: '203.0.113.12', setup: SETUP });
  assert.equal(opened.status, 200);
  const code = opened.body.code;
  assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  // The code is not kept as it is: only something made from it.
  const kept = dbRun(L, (d) => d.prepare("SELECT value FROM settings WHERE key = 'reset_hash'").get().value);
  assert.ok(kept && !kept.includes(code) && !kept.includes(code.replaceAll('-', '')), 'the code itself is not stored');

  // A near miss is refused and changes nothing.
  const near = code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A');
  const miss = await send(L, '/api/auth/reset', { code: near, password: NEW }, { from: '203.0.113.13' });
  assert.equal(miss.status, 401); assert.equal(miss.cookie, '');
  assert.equal((await send(L, '/api/auth/login', { password: NEW }, { from: '203.0.113.13' })).status, 401, 'the password is unchanged');
  assert.equal(await open(L, phone), 200, 'and nobody was signed out');
  // Too short a new password: refused, and the code is still good afterwards.
  assert.equal((await send(L, '/api/auth/reset', { code, password: 'short' }, { from: '203.0.113.14' })).status, 400);

  // The right code, typed in small letters with spaces: the password changes, every device is signed out, this one in.
  const done = await send(L, '/api/auth/reset', { code: ` ${code.toLowerCase()} `, password: NEW }, { from: '203.0.113.14' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(await open(L, done.cookie), 200, 'this device is signed in');
  assert.equal(await open(L, phone), 401, 'the phone is signed out');
  assert.equal(await open(L, laptop), 401, 'and the laptop');
  assert.equal((await send(L, '/api/auth/login', { password: OLD }, { from: '203.0.113.15' })).status, 401, 'the old password no longer works');
  assert.equal((await send(L, '/api/auth/login', { password: NEW }, { from: '203.0.113.15' })).status, 200);

  // Spent: the same code a second time is refused and changes nothing.
  const again = await send(L, '/api/auth/reset', { code, password: 'a third test password 3' }, { from: '203.0.113.16' });
  assert.equal(again.status, 401, 'a code works once'); assert.equal(again.cookie, '');
  assert.equal(await open(L, done.cookie), 200, 'and nobody was signed out by the try');

  // Run out: a code past its day is refused though it is the right one.
  const second = (await send(L, '/api/auth/reset-open', {}, { from: '203.0.113.12', setup: SETUP })).body.code;
  await L.stop({ keep: true });
  dbRun(L, (d) => d.prepare("UPDATE settings SET value = ? WHERE key = 'reset_until'").run(String(Date.now() - 1000)));
  const M = await startLedger({ LEDGER_SETUP_CODE: SETUP }, { dir: L.dir });
  t.after(() => M.stop());
  const late = await send(M, '/api/auth/reset', { code: second, password: 'a third test password 3' }, { from: '203.0.113.17' });
  assert.equal(late.status, 401, 'a code that has run out'); assert.equal(late.cookie, '');
  assert.equal((await send(M, '/api/auth/login', { password: NEW }, { from: '203.0.113.17' })).status, 200, 'the password is unchanged');

  // Guessing is slowed: eight wrong codes from one address, then even the right one waits; another address is not held up.
  const third = (await send(M, '/api/auth/reset-open', {}, { from: '203.0.113.12', setup: SETUP })).body.code;
  for (let i = 0; i < 8; i++) assert.equal((await send(M, '/api/auth/reset', { code: `AAAA-AAAA-AA${String(i).padStart(2, '2')}`, password: NEW }, { from: '203.0.113.50' })).status, 401);
  assert.equal((await send(M, '/api/auth/reset', { code: third, password: 'a fourth test password 4' }, { from: '203.0.113.50' })).status, 429, 'the guesser waits, right code or not');
  assert.equal((await send(M, '/api/auth/reset', { code: third, password: 'a fourth test password 4' }, { from: '203.0.113.51' })).status, 200, 'the household, from its own address, is not held up');
});

test('a copy that is not hosted for another household has no reset code to open or use', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const cookie = (await send(L, '/api/auth/setup', { password: OLD })).cookie;
  assert.equal((await send(L, '/api/auth/reset-open', {}, { setup: '' })).status, 400);
  assert.equal((await send(L, '/api/auth/reset-open', {}, { setup: 'anything' })).status, 400);
  assert.equal((await send(L, '/api/auth/forgot', {})).status, 400);
  const r = await send(L, '/api/auth/reset', { code: '', password: NEW });
  assert.equal(r.status, 401); assert.equal(r.cookie, '');
  assert.equal(await open(L, cookie), 200, 'and nothing changed');
});
