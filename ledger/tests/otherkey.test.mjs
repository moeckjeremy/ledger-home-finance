// The other AI's key (server/otherai.js, ai_other_key) is kept like the Anthropic key in every way (2026-12-09, the
// main builder's review of 0.2.11). Saved through the page's own route with a made-up key a stand-in AI on this
// machine accepts, then: no GET answer carries it (every route the server declares, the error log among them, after a
// failed request has been noted); a whole-Ledger file made without its connections holds neither the key nor the
// own model's address anywhere in it; and a view-only copy (as on a second device) drops both at start-up. Nothing
// here reaches the internet: the Ledger runs with tests/no-internet.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startLedger, serverRoutes } from './helpers.mjs';

const KEY = `other-ai-made-up-key-${crypto.randomBytes(6).toString('hex')}`;
const NO_NET = ['--import', './tests/no-internet.mjs'];

test('the other AI\'s key is never in an answer, in a file made without connections, or in a view-only copy', async (t) => {
  let failing = false;
  const ai = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.headers.authorization !== `Bearer ${KEY}`) { res.statusCode = 401; return res.end('{"error":{"message":"bad key"}}'); }
      if (req.url === '/v1/models') return res.end('{"data":[{"id":"m"}]}');
      if (failing) { res.statusCode = 500; return res.end('{"error":{"message":"down for a moment"}}'); }
      res.end(JSON.stringify({ choices: [{ message: { content: /single word: ready/.test(body) ? 'ready' : 'A calm month.' } }] }));
    });
  });
  await new Promise((ok) => ai.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => ai.close(ok)));
  const url = `http://127.0.0.1:${ai.address().port}/v1`;

  const L = await startLedger({}, { args: NO_NET });
  let stopped = false;
  t.after(() => (stopped ? undefined : L.stop()));
  const on = await L.call('PUT', '/api/ai/other', { service: 'own', url, key: KEY, model: 'm' });
  assert.equal(on.status, 200, on.text);
  assert.equal(on.body.hasKey, true);
  // A request that fails, so the error log has something from the AI in it.
  failing = true;
  await L.call('POST', '/api/cfo/ask', { question: 'How is the month going?' });
  await L.call('POST', '/api/recap/refresh', {});
  failing = false;

  const walk = async (who, call) => {
    let asked = 0;
    for (const r of serverRoutes().filter((x) => x.method === 'GET')) {
      const res = await call(r.url);
      asked++;
      assert.ok(!res.includes(KEY), `${who}: GET ${r.path} [${r.file}] told the page the other AI's key`);
    }
    assert.ok(asked > 80, `${who}: asked ${asked} routes`);
  };
  await walk('own copy', async (p) => { const r = await fetch(L.url + p, { redirect: 'manual' }); return (await r.text()) + JSON.stringify([...r.headers]); });
  const errors = await L.call('GET', '/api/errors');
  assert.equal(errors.status, 200);
  assert.ok(!errors.text.includes(KEY));

  // A whole-Ledger file made without its connections: the key and the address are nowhere in it.
  const made = await L.call('POST', '/api/export/ledger', { password: 'a long test password', connections: false });
  assert.equal(made.status, 200, made.text);
  const file = Buffer.from(await (await fetch(`${L.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
  const k = crypto.pbkdf2Sync('a long test password', file.subarray(9, 25), file.readUInt32BE(25), 32, 'sha256');
  const d = crypto.createDecipheriv('aes-256-gcm', k, file.subarray(29, 41));
  d.setAuthTag(file.subarray(file.length - 16));
  const inside = Buffer.concat([d.update(file.subarray(41, file.length - 16)), d.final()]);
  assert.ok(inside.length > 10_000, 'the file opened');
  assert.ok(!inside.includes(KEY), 'the key is not in the file');
  assert.ok(!inside.includes(url), 'nor the own model\'s address');

  // The same Ledger opened as a view-only copy, as on a device that shows a copy kept on another.
  await L.stop({ keep: true }); stopped = true;
  const secret = crypto.randomBytes(24).toString('hex');
  const V = await startLedger({ LEDGER_VIEW_ONLY: '1', LEDGER_LOCAL_SECRET: secret }, { args: NO_NET, dir: L.dir });
  t.after(() => V.stop());
  assert.equal((await V.call('PUT', '/api/ai/other', { on: false })).status, 403, 'it is a view-only copy');
  await walk('view-only copy', async (p) => { const r = await fetch(V.url + p, { headers: { 'x-ledger-local': secret }, redirect: 'manual' }); return (await r.text()) + JSON.stringify([...r.headers]); });
  const db = new DatabaseSync(path.join(L.dir, 'ledger.db'), { readOnly: true });
  try {
    const left = db.prepare("SELECT key FROM settings WHERE key IN ('ai_other_key', 'ai_other_url', 'anthropic_api_key') AND value != ''").all().map((r) => r.key);
    assert.deepEqual(left, [], 'a view-only copy keeps neither the key nor the address');
  } finally { db.close(); }
});
