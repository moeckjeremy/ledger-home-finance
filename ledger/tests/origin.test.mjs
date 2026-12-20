// Where a request came from (server/origin.js). A changing request from another site, or from another page of the
// same site, is refused whatever cookie rides on it; one from Ledger's own page, or from no page at all, goes on
// to the sign-in check as before; the doors with a key of their own are left alone. And a copy with no password yet
// answers only to a name from the home network, until it has one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startLedger } from './helpers.mjs';

// fetch won't set Host or Sec-Fetch-Site, so these go by hand.
const ask = (L, method, path, headers = {}, body = null) => new Promise((ok, no) => {
  const u = new URL(L.url + path);
  const data = body ? JSON.stringify(body) : null;
  const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method, headers: { ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}), ...headers } }, (res) => {
    let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch { /* text */ } ok({ status: res.statusCode, text, body: json }); });
  });
  req.on('error', no); if (data) req.write(data); req.end();
});

test('a changing request is taken only from Ledger\'s own page or from no page', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const host = new URL(L.url).host;
  const put = (headers) => ask(L, 'PUT', '/api/holidays', headers, { list: ['newyear'] });

  assert.equal((await put({})).status, 200, 'no page at all: a program, a shortcut, the app\'s own engine');
  assert.equal((await put({ 'sec-fetch-site': 'same-origin', origin: `http://${host}` })).status, 200, 'Ledger\'s own page');
  assert.equal((await put({ 'sec-fetch-site': 'none' })).status, 200, 'typed or opened by the app');
  assert.equal((await put({ origin: `http://${host}` })).status, 200, 'an older browser, same address');

  for (const [why, headers] of [
    ['another site', { 'sec-fetch-site': 'cross-site', origin: 'https://elsewhere.example' }],
    ['another page of the same site', { 'sec-fetch-site': 'same-site', origin: `http://${host.replace(/:\d+$/, ':9')}` }],
    ['an older browser, another address', { origin: 'https://elsewhere.example' }],
    ['a page with no address of its own', { origin: 'null' }],
    ['a forwarded name nobody here vouches for', { origin: 'https://elsewhere.example', 'x-forwarded-host': 'elsewhere.example' }],
  ]) {
    const r = await put(headers);
    assert.equal(r.status, 403, why);
    assert.equal(r.body.error, "This came from another website, so Ledger didn't act on it.");
  }
  // A body-less POST is the one a cookie alone used to carry.
  assert.equal((await ask(L, 'POST', '/api/zero/reset', { 'sec-fetch-site': 'same-site' })).status, 403);
  // Reading is not a change.
  assert.equal((await ask(L, 'GET', '/api/settings', { 'sec-fetch-site': 'cross-site' })).status, 200);
  // The doors with their own key answer by their key, not by this check.
  assert.equal((await ask(L, 'POST', '/api/tap', { 'sec-fetch-site': 'cross-site', origin: 'https://elsewhere.example' }, {})).status !== 403, true, 'tap keeps its own answer');
  assert.equal((await ask(L, 'GET', '/api/glance', { 'sec-fetch-site': 'cross-site', authorization: 'Bearer wrong' })).status, 401);
});

test('a copy with no password yet answers only to a name from the home network', async (t) => {
  const L = await startLedger({ LEDGER_HOSTS: 'ledger.household.example' });
  t.after(() => L.stop());
  const port = new URL(L.url).port;
  const at = (host) => ask(L, 'GET', '/api/settings', { host });

  for (const host of [`127.0.0.1:${port}`, `172.16.0.20:${port}`, `[::1]:${port}`, `localhost:${port}`, `homeserver:${port}`, `homeserver.local:${port}`, `nas.lan:${port}`, `box.tail1234.${['ts', 'net'].join('.')}:${port}`, 'ledger.household.example']) {
    assert.equal((await at(host)).status, 200, host);
  }
  for (const host of [`elsewhere.example:${port}`, 'rebind.attacker.example', `127.0.0.1.attacker.example:${port}`, 'local.attacker.example']) {
    const r = await at(host);
    assert.equal(r.status, 421, host);
    assert.equal(r.body.error, 'Set a password first: open Ledger by its number address on your home network. After that, your own web address works too.');
  }
  assert.equal((await ask(L, 'POST', '/api/auth/setup', { host: 'rebind.attacker.example' }, { password: 'a test password 1' })).status, 421, 'the first password can\'t be set through such a name');

  // With a password set the check stops: a name of the household's own choosing in front of Ledger still works.
  assert.equal((await L.call('POST', '/api/auth/setup', { password: 'a test password 1' })).status, 200);
  const login = await fetch(L.url + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'a test password 1' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await ask(L, 'GET', '/api/settings', { host: 'money.family-name.example', cookie })).status, 200);
  assert.equal((await ask(L, 'GET', '/api/settings', { host: 'money.family-name.example' })).status, 401, 'and without the cookie it is the sign-in that refuses');
});

// Routes are found whatever the letters' case, so a page elsewhere must not get past the check by spelling the path
// in capitals; and of the doors with a key of their own, only the tap and the app's own engine are left alone: the
// widget's keys are made and removed by a signed-in page, so another page can't make or remove them.
test('another page gets no further by spelling the path differently, and can\'t make or remove a widget key', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const host = new URL(L.url).host;
  const elsewhere = { 'sec-fetch-site': 'same-site', origin: 'http://127.0.0.1:9' };
  const own = { 'sec-fetch-site': 'same-origin', origin: `http://${host}` };
  const goals = async () => (await ask(L, 'GET', '/api/goals')).text;
  const before = await goals();
  for (const p of ['/api/goals', '/API/goals', '/Api/Goals', '/aPi/goals/', '/API/GOALS']) {
    const r = await ask(L, 'POST', p, elsewhere, { name: 'From elsewhere', target: 5 });
    assert.equal(r.status, 403, `${p} from another page`);
  }
  // Spellings that reach no route at all change nothing either.
  for (const p of ['//api/goals', '/%61pi/goals', '/api%2Fgoals']) {
    const r = await ask(L, 'POST', p, elsewhere, { name: 'From elsewhere', target: 5 });
    assert.notEqual(r.status, 200, `${p} reaches nothing`);
  }
  assert.equal(await goals(), before, 'nothing was added');
  assert.equal((await ask(L, 'POST', '/API/goals', own, { name: 'From here', target: 5 })).status, 200, 'Ledger\'s own page still can, however the path is spelled');

  for (const p of ['/api/glance/keys', '/API/glance/keys', '/api/Glance/Keys']) assert.equal((await ask(L, 'POST', p, elsewhere, { name: 'Sneaked' })).status, 403, `${p} from another page`);
  assert.equal((await ask(L, 'GET', '/api/glance/keys')).body.keys.length, 0, 'no key was made');
  const made = await ask(L, 'POST', '/api/glance/keys', own, { name: 'Kitchen phone' });
  assert.equal(made.status, 200, 'Ledger\'s own page makes one');
  const id = made.body.keys[0].id;
  assert.equal((await ask(L, 'DELETE', `/api/glance/keys/${id}`, elsewhere)).status, 403, 'and another page can\'t remove it');
  assert.equal((await ask(L, 'GET', '/api/glance/keys')).body.keys.length, 1);
  // The tap keeps its own key as its check, whatever page or program sends it, in either spelling.
  for (const p of ['/api/tap', '/API/tap']) assert.equal((await ask(L, 'POST', p, elsewhere, { key: 'not-a-key' })).status === 403, false, `${p} is judged by its key, not by where it came from`);
});
