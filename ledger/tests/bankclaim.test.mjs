// Connecting a bank trades a one-time setup token for the bank's access (server/simplefin.js, connect). If another
// whole Ledger is brought in while that answer is on its way, the access belongs to the Ledger it was asked for, which
// is gone: it must not be kept in the one now in place, and nothing may be read from the bank with it.
// A throwaway Ledger and a stand-in bank on this machine, with a certificate made for the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sample, backup, restore, setting } from './overlaphelp.mjs';

function certificate() {
  const dir = mkdtempSync(path.join(tmpdir(), 'ledger-cert-'));
  const key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1',
    '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1'], { stdio: 'ignore' });
  return { dir, key: readFileSync(key), cert: readFileSync(cert), certPath: cert };
}

test('a bank claim answered after another Ledger was brought in is not kept, and the bank is not read', async (t) => {
  const tls = certificate();
  t.after(() => rmSync(tls.dir, { recursive: true, force: true }));
  const seen = [];
  let release, claimed;
  const held = new Promise((r) => { release = r; });
  const arrived = new Promise((r) => { claimed = r; });
  const bank = createServer({ key: tls.key, cert: tls.cert }, async (req, res) => {
    seen.push(`${req.method} ${req.url.split('?')[0]}`);
    req.resume();
    if (req.method === 'POST' && req.url === '/claim/one') {
      claimed();
      await held;
      return res.end(`https://bank-user:bank-pass@127.0.0.1:${bank.address().port}/simplefin`);
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"errors":[],"accounts":[]}');
  });
  await new Promise((r) => bank.listen(0, '127.0.0.1', r));
  t.after(() => { bank.closeAllConnections(); bank.close(); });

  const L = await sample(t, { NODE_EXTRA_CA_CERTS: tls.certPath });
  const file = await backup(L);
  const token = Buffer.from(`https://127.0.0.1:${bank.address().port}/claim/one`).toString('base64');
  const connecting = L.call('POST', '/api/simplefin/connect', { token });
  await Promise.race([arrived, new Promise((_, no) => setTimeout(() => no(new Error('the claim never reached the bank')), 8000).unref())]);
  await restore(L, file);
  release();
  const r = await connecting;
  assert.equal(r.status, 409, `the connection answers that the Ledger changed: ${r.text}`);
  assert.ok(!setting(L, 'simplefin_access'), 'the access is not kept in the Ledger now in place');
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(seen, ['POST /claim/one'], 'nothing was read from the bank with it');
});
