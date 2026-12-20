// What is sent to SimpleFIN carries the account's secret, so neither request follows a redirect; the answer is read in
// pieces and dropped past a size limit; and a copy someone else hosts never lets a setup token point it at its own
// network. Nothing reaches the internet: SimpleFIN is a stand-in on this machine with a certificate made for the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startLedger } from './helpers.mjs';

function certificate() {
  const dir = mkdtempSync(path.join(tmpdir(), 'ledger-cert-'));
  const key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1',
    '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' });
  return { dir, key: readFileSync(key), cert: readFileSync(cert), certPath: cert };
}
async function listen(tls, handler) {
  const seen = [];
  const server = createServer({ key: tls.key, cert: tls.cert }, (req, res) => { seen.push({ method: req.method, url: req.url, auth: req.headers.authorization || '' }); handler(req, res, server.address().port); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { seen, port: server.address().port, close: () => new Promise((ok) => server.close(ok)) };
}

test('the bank reading follows no redirect: the account\'s secret never reaches another server', async (t) => {
  const tls = certificate();
  t.after(() => rmSync(tls.dir, { recursive: true, force: true }));
  const other = await listen(tls, (_q, r) => r.end('{"accounts":[],"errors":[]}'));
  const bank = await listen(tls, (q, r, port) => {
    if (q.method === 'POST' && q.url === '/claim/one') return r.end(`https://bank-user:bank-pass@127.0.0.1:${port}/simplefin`);
    r.writeHead(302, { location: `https://127.0.0.1:${other.port}/simplefin/accounts` }); r.end();
  });
  t.after(() => { other.close(); bank.close(); });
  const L = await startLedger({ NODE_EXTRA_CA_CERTS: tls.certPath });
  t.after(() => L.stop());
  const r = await L.call('POST', '/api/simplefin/connect', { token: Buffer.from(`https://127.0.0.1:${bank.port}/claim/one`).toString('base64') });
  assert.equal(r.body.connected, true, r.text);
  assert.ok(bank.seen.some((x) => x.url.startsWith('/simplefin/accounts') && x.auth), 'the reading was asked of the bank\'s own server');
  assert.deepEqual(other.seen, [], 'nothing reached the server the redirect named');
  assert.match((await L.call('GET', '/api/simplefin')).body.lastError || '', /somewhere else/);
});

test('an answer past the limit is dropped while it is read, not after', async () => {
  // Imported here, so the database it opens must be a throwaway one, never the folder's own data/.
  process.env.LEDGER_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'ledger-bank-'));
  const { readCapped } = await import('../server/simplefin.js');
  let pulled = 0;
  const body = new ReadableStream({ pull(c) { pulled++; if (pulled > 50) return c.close(); c.enqueue(new Uint8Array(1024)); } });
  await assert.rejects(readCapped(new Response(body), 4096), /more than Ledger can read/);
  assert.ok(pulled < 20, `stopped early (${pulled} pieces)`);
  assert.equal(await readCapped(new Response('{"ok":1}'), 4096), '{"ok":1}');
});

test('a copy someone else hosts refuses a setup token that points inside a private network', async (t) => {
  const tls = certificate();
  t.after(() => rmSync(tls.dir, { recursive: true, force: true }));
  const inside = await listen(tls, (_q, r) => r.end('https://u:p@127.0.0.1/simplefin'));
  t.after(() => inside.close());
  const L = await startLedger({ NODE_EXTRA_CA_CERTS: tls.certPath, LEDGER_SETUP_CODE: 'made-up-setup-code-1234' });
  t.after(() => L.stop());
  const CODE = 'made-up-setup-code-1234', PASSWORD = 'a test password 1';
  assert.equal((await L.call('POST', '/api/auth/setup', { code: CODE, password: PASSWORD })).status, 200);
  const login = await fetch(L.url + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const r = await fetch(L.url + '/api/simplefin/connect', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ token: Buffer.from(`https://127.0.0.1:${inside.port}/claim/one`).toString('base64') }) });
  assert.equal(r.status, 400, 'refused');
  assert.deepEqual(inside.seen, [], 'nothing was sent to the host\'s own network');
});
