// What must stay closed: a copy with a password answers nothing about the
// household without a sign-in; the demo refuses what isn't on its list; the apps-only routes refuse everyone else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

const raw = (url, method, path, body, headers = {}) =>
  fetch(url + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });

test('with a password set, the household\'s data needs a sign-in; the few open routes say nothing about it', async () => {
  const ledger = await startLedger();
  try {
    assert.equal((await ledger.call('POST', '/api/auth/setup', { password: 'a test password 1' })).status, 200);
    for (const p of ['/api/summary', '/api/transactions', '/api/accounts', '/api/settings', '/api/simplefin', '/api/debts', '/api/cashflow', '/api/goals', '/api/export/transactions.csv', '/api/cfo', '/api/tax']) {
      assert.equal((await raw(ledger.url, 'GET', p)).status, 401, `GET ${p} without a sign-in`);
    }
    for (const [m, p, b] of [['POST', '/api/transactions', { name: 'x', amount: 1 }], ['POST', '/api/simplefin/sync'], ['PUT', '/api/settings', { a: 1 }], ['POST', '/api/export/ledger', { password: 'x'.repeat(12) }]]) {
      assert.equal((await raw(ledger.url, m, p, b)).status, 401, `${m} ${p} without a sign-in`);
    }
    // The open ones: sign-in status (and /version.json in a built copy) and the phone keys' own doors, which refuse without a key.
    assert.equal((await raw(ledger.url, 'GET', '/api/auth/status')).status, 200);
    assert.ok([401, 403].includes((await raw(ledger.url, 'GET', '/api/glance')).status));
    assert.ok([400, 401, 403].includes((await raw(ledger.url, 'POST', '/api/tap', { merchant: 'x', amount: 1 })).status));
    // A wrong password doesn't sign in.
    assert.equal((await raw(ledger.url, 'POST', '/api/auth/login', { password: 'not it at all' })).status, 401);
  } finally { await ledger.stop(); }
});

test('the demo refuses anything not on its list, and allows everyday changes', async () => {
  const ledger = await startLedger({ LEDGER_DEMO: '1' });
  try {
    for (const [m, p, b] of [['POST', '/api/auth/setup', { password: 'a test password 1' }], ['POST', '/api/simplefin/connect', { token: 'x' }], ['POST', '/api/recap/settings', { key: 'x' }], ['POST', '/api/made-up-route-nobody-listed', {}], ['POST', '/api/export/ledger', { password: 'x'.repeat(12) }]]) {
      assert.equal((await raw(ledger.url, m, p, b)).status, 403, `demo ${m} ${p}`);
    }
    const added = await raw(ledger.url, 'POST', '/api/transactions', { name: 'Demo test', amount: -1, date: new Date().toISOString().slice(0, 10) });
    assert.notEqual(added.status, 403, 'an everyday change is allowed');
  } finally { await ledger.stop(); }
});

test('the demo\'s lists hold whatever the address\'s capitals: routes are matched without case', async () => {
  const ledger = await startLedger({ LEDGER_DEMO: '1' });
  try {
    const flip = (p) => p.replace(/[a-z]/g, (c, i) => (i % 2 ? c.toUpperCase() : c));
    for (const p of ['/api/errors', '/api/team/site', '/api/gig/pay', '/api/repo', '/api/fly', '/api/tax/docs', '/api/export/ledger']) {
      for (const shape of [p, p.toUpperCase(), flip(p)]) assert.equal((await raw(ledger.url, 'GET', shape)).status, 403, `demo GET ${shape}`);
    }
    assert.equal((await raw(ledger.url, 'POST', '/api/SimpleFIN/Connect', { token: 'x' })).status, 403, 'a refused change stays refused in capitals');
    const added = await raw(ledger.url, 'POST', '/api/Transactions', { name: 'Demo test', amount: -1, date: new Date().toISOString().slice(0, 10) });
    assert.notEqual(added.status, 403, 'an allowed change in capitals is still allowed');
  } finally { await ledger.stop(); }
});

test('the apps-only routes: absent on an ordinary copy, and a Ledger kept in the apps answers nothing without its word', async () => {
  const plain = await startLedger();
  try {
    for (const p of ['/api/local/replay', '/api/local/sent', '/api/local/hold', '/api/local/made-up']) {
      assert.equal((await raw(plain.url, 'POST', p, {})).status, 404, `${p} on an ordinary copy`);
    }
  } finally { await plain.stop(); }
  const secret = 'y'.repeat(40);
  const app = await startLedger({ LEDGER_LOCAL_SECRET: secret });
  try {
    for (const [m, p] of [['GET', '/'], ['GET', '/version.json'], ['GET', '/api/summary'], ['POST', '/api/local/replay']]) {
      assert.equal((await raw(app.url, m, p, m === 'POST' ? {} : undefined)).status, 401, `${m} ${p} without the word`);
      assert.equal((await raw(app.url, m, p, m === 'POST' ? {} : undefined, { 'x-ledger-local': 'z'.repeat(40) })).status, 401, `${m} ${p} with a wrong word`);
    }
    assert.equal((await app.call('GET', '/api/summary')).status, 200);
  } finally { await app.stop(); }
});
