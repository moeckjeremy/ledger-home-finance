// The private error log (server/errorlog.js): a route's error is noted with figures and emails blanked, answered
// plainly; page errors are taken, at most twenty a minute; the log needs a sign-in once a password is set.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

test('page errors are noted with figures and emails blanked, limited, and readable only when signed in', async () => {
  const ledger = await startLedger();
  try {
    const r = await ledger.call('POST', '/api/errors', { kind: 'page', where: '#transactions/412', message: 'Could not show $1,234.56 for sam@example.com on account 98765' });
    assert.equal(r.status, 200);
    const list = (await ledger.call('GET', '/api/errors')).body.errors;
    assert.equal(list.length, 1);
    assert.equal(list[0].kind, 'page');
    assert.ok(!/1,234|sam@example|98765/.test(list[0].message), list[0].message);
    for (let i = 0; i < 30; i++) await ledger.call('POST', '/api/errors', { message: 'loop ' + i });
    assert.ok((await ledger.call('GET', '/api/errors')).body.errors.length <= 20, 'twenty in any 60 seconds at most, even across the turn of a minute');
    assert.equal((await ledger.call('POST', '/api/auth/setup', { password: 'a test password 1' })).status, 200);
    assert.equal((await fetch(ledger.url + '/api/errors')).status, 401);
    assert.equal((await fetch(ledger.url + '/api/errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"message":"x"}' })).status, 401);
  } finally { await ledger.stop(); }
});

test('a body that isn\'t JSON gets a plain answer, not a page of technical detail', async () => {
  const ledger = await startLedger();
  try {
    const r = await fetch(ledger.url + '/api/transactions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not json' });
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { error: "That request couldn't be read." });
  } finally { await ledger.stop(); }
});

test('a name in quotes or backticks is blanked before it is kept', async () => {
  const ledger = await startLedger();
  try {
    await ledger.call('POST', '/api/errors', { kind: 'page', where: 'categories', message: "Category 'Whole Foods Market' already exists for \"Sam Smith\" in `Chase Checking`; we couldn't add it" });
    const [row] = (await ledger.call('GET', '/api/errors')).body.errors;
    assert.ok(!/Whole Foods|Sam Smith|Chase/.test(row.message), row.message);
    assert.match(row.message, /couldn't add it/, 'an apostrophe alone is not a quote');
  } finally { await ledger.stop(); }
});

test('the demo neither shows nor takes problem notes', async () => {
  const ledger = await startLedger({ LEDGER_DEMO: '1' });
  try {
    const read = await fetch(ledger.url + '/api/errors');
    assert.equal(read.status, 403, 'one visitor\'s notes are not shown to the next');
    const write = await fetch(ledger.url + '/api/errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"message":"x"}' });
    assert.equal(write.status, 403, 'the POST is off the demo\'s allow-list');
  } finally { await ledger.stop(); }
});

test('the last handler answers a plain sentence, lets nothing of the error out, and keeps one blanked note', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const dir = mkdtempSync(path.join(tmpdir(), 'ledger-errorlog-'));
  process.env.LEDGER_DATA_DIR = dir;
  try {
    const { errorHandler } = await import('../server/errorlog.js');
    const { db } = await import('../server/db.js');
    const before = db.prepare('SELECT COUNT(*) n FROM error_log').get().n;
    let status = 0, body = null;
    const res = { headersSent: false, status(s) { status = s; return this; }, json(b) { body = b; return this; } };
    const quiet = console.error; console.error = () => {};
    try { errorHandler(new Error("Could not move $4,321.09 to 'Emergency fund' for sam@example.com"), { method: 'POST', path: '/api/accounts/17/move' }, res, () => {}); }
    finally { console.error = quiet; }
    assert.equal(status, 500);
    assert.deepEqual(body, { error: 'Something went wrong. Ledger noted it.' });
    const rows = db.prepare('SELECT where_, message FROM error_log').all();
    assert.equal(rows.length, before + 1, 'one note kept');
    const last = rows.at(-1);
    assert.ok(!/4,321|Emergency|sam@example/.test(last.message), last.message);
    assert.equal(last.where_, 'POST /api/accounts/:id/move');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
