// A kept picture or document is sent back only as one of a few plain kinds. A stored type that says "text/html" or
// "image/svg+xml" (from a logo service, or planted in a Ledger file brought in from elsewhere) could otherwise run as
// Ledger's own page. Such rows are dropped when a Ledger is opened or brought in, and never sent as what they claim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';
import { allowedType, PICTURES, DOCUMENTS, LOGOS } from '../server/filetypes.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const SCRIPT = Buffer.from('<html><script>alert(1)</script></html>');

test('the kinds a kept file may be sent as', () => {
  assert.equal(allowedType('image/png'), 'image/png');
  assert.equal(allowedType('IMAGE/JPEG; charset=x'), 'image/jpeg');
  for (const bad of ['text/html', 'image/svg+xml', 'application/xhtml+xml', 'text/javascript', '', null]) {
    assert.equal(allowedType(bad, PICTURES), null, `${bad} as a picture`);
    assert.equal(allowedType(bad, DOCUMENTS), null, `${bad} as a document`);
    assert.equal(allowedType(bad, LOGOS), null, `${bad} as a logo`);
  }
  assert.equal(allowedType('application/pdf', PICTURES), null, 'a receipt is a picture, never a PDF');
  assert.equal(allowedType('application/pdf', DOCUMENTS), 'application/pdf');
});

function plant(dir) {
  const d = new DatabaseSync(path.join(dir, 'ledger.db'));
  try {
    const [a, b] = d.prepare('SELECT id FROM transactions ORDER BY id LIMIT 2').all().map((r) => r.id);
    d.prepare('INSERT OR REPLACE INTO receipts (transaction_id, image, type, at) VALUES (?,?,?,?)').run(a, PNG, 'image/png', Date.now());
    d.prepare('INSERT OR REPLACE INTO receipts (transaction_id, image, type, at) VALUES (?,?,?,?)').run(b, SCRIPT, 'text/html', Date.now());
    d.prepare('INSERT OR REPLACE INTO logos (domain, image, type, fetched) VALUES (?,?,?,?)').run('planted.example', SCRIPT, 'image/svg+xml', Date.now());
    return { good: a, bad: b };
  } finally { d.close(); }
}
const count = (dir, sql) => { const d = new DatabaseSync(path.join(dir, 'ledger.db'), { readOnly: true }); try { return d.prepare(sql).get().n; } finally { d.close(); } };

test('a planted file of another kind is dropped when the Ledger opens, and never sent as what it claims', async (t) => {
  const A = await startLedger();
  await A.stop({ keep: true });
  const ids = plant(A.dir);
  const again = await startLedger({}, { dir: A.dir });
  t.after(() => again.stop());
  const good = await fetch(`${again.url}/api/transactions/${ids.good}/receipt`);
  assert.equal(good.headers.get('content-type'), 'image/png');
  assert.equal((await fetch(`${again.url}/api/transactions/${ids.bad}/receipt`)).status, 404, 'the page of script is gone');
  assert.equal(count(again.dir, "SELECT COUNT(*) n FROM logos WHERE type = 'image/svg+xml'"), 0, 'the drawing that could run script is gone');
});

test('a Ledger brought in from a file keeps no planted file of another kind', { timeout: 90000 }, async (t) => {
  const A = await startLedger();
  const B = await startLedger();
  t.after(async () => { await A.stop(); await B.stop(); });
  plant(A.dir);   // while A runs: as if A's file had been made by something other than Ledger
  const made = await A.call('POST', '/api/export/ledger', { password: 'a long test password', connections: false });
  assert.equal(made.status, 200, made.text);
  const file = Buffer.from(await (await fetch(`${A.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
  const post = (p, body, raw) => fetch(B.url + p, raw ? { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const sent = await post('/api/import/ledger', file, true);
  const opened = await post('/api/import/ledger/unlock', { token: sent.body.token, password: 'a long test password' });
  const applied = await post('/api/import/ledger/apply', { token: opened.body.token, confirm: 'replace everything' });
  assert.equal(applied.status, 200, JSON.stringify(applied.body));
  assert.equal(count(B.dir, "SELECT COUNT(*) n FROM receipts WHERE type = 'text/html'"), 0, 'no page of script came in');
  assert.equal(count(B.dir, "SELECT COUNT(*) n FROM receipts WHERE type = 'image/png'"), 1, 'the real picture did');
  assert.equal(count(B.dir, "SELECT COUNT(*) n FROM logos WHERE type = 'image/svg+xml'"), 0);
});
