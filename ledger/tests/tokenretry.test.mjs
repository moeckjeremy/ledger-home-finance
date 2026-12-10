// A SimpleFIN token that is taken but whose first reading fails must not lock setup in (2026-12-06, a tester:
// "if you mess up the simplefin token it still locks it in. You have to wait until you finish setup to disconnect
// and reconnect"). The failure is kept, so setup can say so, and disconnecting brings the token box back clean.
// Nothing reaches the internet: SimpleFIN is a stand-in on this Mac with a certificate made for the test.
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

// Takes a claim once (as SimpleFIN does), then answers every reading with a failure.
async function standIn(tls) {
  let claimed = 0;
  const server = createServer({ key: tls.key, cert: tls.cert }, (req, res) => {
    const port = server.address().port;
    if (req.method === 'POST' && req.url === '/claim/one') {
      if (claimed++) { res.statusCode = 403; return res.end('used'); }
      return res.end(`https://bank-user:bank-pass@127.0.0.1:${port}/simplefin`);
    }
    res.statusCode = 500; res.end('stand-in: the bank could not be read');
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const port = server.address().port;
  return { token: Buffer.from(`https://127.0.0.1:${port}/claim/one`).toString('base64'), close: () => new Promise((ok) => server.close(ok)) };
}

test('a taken token whose first reading fails: kept with its failure, and removed cleanly for another token', async (t) => {
  const tls = certificate();
  t.after(() => rmSync(tls.dir, { recursive: true, force: true }));
  const bank = await standIn(tls);
  t.after(() => bank.close());
  const L = await startLedger({ NODE_EXTRA_CA_CERTS: tls.certPath });
  t.after(() => L.stop());

  // Not a token at all: refused, nothing kept.
  const bad = await L.call('POST', '/api/simplefin/connect', { token: 'not a token' });
  assert.equal(bad.status, 400);
  assert.equal((await L.call('GET', '/api/setup')).body.bankConnected, false);

  // Taken, but the first reading fails: the answer says so and that the connection was kept.
  const r = await L.call('POST', '/api/simplefin/connect', { token: bank.token });
  assert.equal(r.status, 400, r.text);
  assert.equal(r.body.connected, true, 'the reply says the token was kept');
  assert.equal((await L.call('GET', '/api/setup')).body.bankConnected, true);
  const st = (await L.call('GET', '/api/simplefin')).body;
  assert.ok(st.lastError, 'the failure is kept for setup and Settings to show');
  assert.ok(st.attention?.failed, 'and counts as needing attention');
  // The failed first reading made one request, counted once, and the automatic check waits three hours before the
  // next (it used to try again at every five-minute look until the day's automatic checks were gone).
  assert.equal(st.asks?.all, 1, 'one request counted');
  const next = (await L.call('GET', '/api/cashflow')).body.nextSyncAt;
  assert.ok(next && next - Date.now() > 2.9 * 3600000 && next - Date.now() <= 3 * 3600000, `next reading in about three hours: ${next}`);

  // Removing it brings setup's token box back with no leftover failure.
  assert.equal((await L.call('POST', '/api/simplefin/disconnect')).status, 200);
  assert.equal((await L.call('GET', '/api/setup')).body.bankConnected, false);
  const after = (await L.call('GET', '/api/simplefin')).body;
  assert.equal(after.lastError, '', 'the old connection\'s failure went with it');
  assert.equal(after.attention, null);
});
