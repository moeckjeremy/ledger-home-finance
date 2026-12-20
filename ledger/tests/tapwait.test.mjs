// Wrong tap keys are counted by the address they came from: ten from one address and that address waits, while a
// phone at another address still records its purchase. The count itself is tried directly (a Mac has one loopback
// address to send from), then the tap's door on a made-up Ledger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startLedger } from './helpers.mjs';
import { wrongKeys } from '../server/wrongkeys.js';

test('the count: each address by itself, a ceiling for all, and old tries forgotten', () => {
  const w = wrongKeys({ each: 10, all: 200, minutes: 15 });
  const t0 = 1_000_000_000;
  for (let i = 0; i < 9; i++) w.note('192.0.2.5', t0 + i);
  assert.equal(w.waits('192.0.2.5', t0 + 10), false, 'nine is not yet ten');
  w.note('192.0.2.5', t0 + 10);
  assert.equal(w.waits('192.0.2.5', t0 + 11), true, 'the tenth makes that address wait');
  assert.equal(w.waits('192.0.2.6', t0 + 11), false, 'another address does not');
  assert.equal(w.waits('192.0.2.5', t0 + 15 * 60000 + 11), false, 'after fifteen minutes it is forgotten');
  const many = wrongKeys({ each: 10, all: 200, minutes: 15 });
  for (let i = 0; i < 200; i++) many.note(`203.0.113.${i}`, t0);
  assert.equal(many.waits('192.0.2.99', t0 + 1), true, 'two hundred from everywhere and the whole copy waits');
});

const post = (L, path, body, { local, cookie } = {}) => new Promise((ok, no) => {
  const u = new URL(L.url + path), data = JSON.stringify(body || {});
  const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', ...(local ? { localAddress: local } : {}), headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...(cookie ? { cookie } : {}) } }, (res) => {
    let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch { /* text */ } ok({ status: res.statusCode, body: json }); });
  });
  req.on('error', no); req.write(data); req.end();
});

test('ten wrong tap keys make only the address that sent them wait', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  if (new URL(L.url).hostname !== '127.0.0.1') return t.skip('needs the copy on 127.0.0.1');
  // A second address on this machine, if it has one to send from.
  const other = '127.0.0.2';
  const can = await post(L, '/api/auth/status', {}, { local: other }).then(() => true, () => false);
  const acct = await post(L, '/api/setup/account', { name: 'Marigold Checking', type: 'checking', balance: 100 });
  assert.equal(acct.status, 200, JSON.stringify(acct.body));
  const accountId = (acct.body.account || acct.body).id ?? (await fetch(L.url + '/api/accounts').then((r) => r.json()).then((j) => (j.accounts || j)[0].id));
  const made = await post(L, '/api/taps', { name: 'Test phone', account_id: accountId, accountId, account: accountId });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const key = made.body.key;
  assert.ok(key, 'a tap key was made');

  for (let i = 0; i < 10; i++) assert.equal((await post(L, '/api/tap', { key: `wrong-${i}`, merchant: 'Corner Shop', amount: 1 })).status, 401);
  assert.equal((await post(L, '/api/tap', { key, merchant: 'Corner Shop', amount: 1 })).status, 429, 'the address that sent ten wrong keys waits, right key or not');
  if (!can) return t.diagnostic('this machine has no second loopback address; the other-address half was not run');
  const real = await post(L, '/api/tap', { key, merchant: 'Corner Shop', amount: 4.5 }, { local: other });
  assert.equal(real.status, 200, `a phone at another address still records: ${JSON.stringify(real.body)}`);
});
