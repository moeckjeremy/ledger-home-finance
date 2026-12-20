// The tax pack sent by email goes only if it was made wholly in the Ledger it was asked from: when another Ledger is
// brought in while the pack is being made, nothing is sent. Making the pack has no network wait a test could hold, so
// this drives the route in this process at the seam: the estimate the pack is made from is read after the route took
// its mark, and the replacement is announced exactly there. A stand-in mail server on this machine receives what is sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sample } from './overlaphelp.mjs';

function mailServer(t) {
  const got = [];
  const s = net.createServer((sock) => {
    sock.write('220 stand-in\r\n');
    let buf = '', inData = false, msg = '';
    sock.on('data', (c) => {
      buf += c;
      for (let i = buf.indexOf('\r\n'); i >= 0; i = buf.indexOf('\r\n')) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (inData) { if (line === '.') { inData = false; got.push(msg); sock.write('250 kept\r\n'); } else msg += `${line}\n`; continue; }
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO') sock.write('250-stand-in\r\n250 AUTH PLAIN\r\n');
        else if (cmd === 'AUTH') sock.write('235 fine\r\n');
        else if (cmd === 'DATA') { inData = true; msg = ''; sock.write('354 go on\r\n'); }
        else if (cmd === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
        else sock.write('250 ok\r\n');
      }
    });
    sock.on('error', () => {});
  });
  t.after(() => s.close());
  return new Promise((resolve) => s.listen(0, '127.0.0.1', () => resolve({ got, url: `smtp://127.0.0.1:${s.address().port}` })));
}

test('tax pack by email: nothing is sent when another Ledger was brought in while it was made', async (t) => {
  // A real estimate to make the pack from, taken from a sample Ledger.
  const L = await sample(t);
  const estimate = JSON.parse((await L.call('GET', '/api/tax')).text);
  const mail = await mailServer(t);
  // This process opens its own copy of that Ledger (every table as the server made it), never the folder's data/.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-taxmail-'));
  fs.copyFileSync(path.join(L.dir, 'ledger.db'), path.join(dir, 'ledger.db'));
  for (const end of ['-wal', '-shm']) if (fs.existsSync(path.join(L.dir, `ledger.db${end}`))) fs.copyFileSync(path.join(L.dir, `ledger.db${end}`), path.join(dir, `ledger.db${end}`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  process.env.LEDGER_DATA_DIR = dir;
  process.env.LEDGER_SMTP_URL = mail.url;
  const { setSetting } = await import('../server/db.js');
  setSetting('mail_user', 'sample@example.com');
  setSetting('mail_password', 'made-up-password');
  const { installTaxPack } = await import('../server/taxpack.js');
  const routes = {};
  const app = new Proxy({}, { get: (_o, verb) => (p, ...h) => { routes[`${String(verb).toUpperCase()} ${p}`] = h.at(-1); } });
  let replaceNow = false;
  installTaxPack(app, { taxEstimate: () => { if (replaceNow) process.emit('ledger-data-replaced'); return structuredClone(estimate); } });
  const send = () => new Promise((resolve) => {
    const res = { code: 200, status(n) { this.code = n; return this; }, json(body) { resolve({ status: this.code, body }); return this; }, setHeader() {}, send() {} };
    routes['POST /api/tax/pack/email']({ body: { to: 'preparer@example.com' }, query: {} }, res);
  });

  const sent = await send();
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal(mail.got.length, 1, 'the stand-in receives a pack made in one Ledger');

  replaceNow = true;
  const held = await send();
  assert.equal(held.status, 409, JSON.stringify(held.body));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(mail.got.length, 1, 'nothing more was sent');
});
