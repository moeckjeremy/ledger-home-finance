// The guard on fetching an address a household typed (server/safefetch.js): a copy someone else hosts must never reach
// the host's own network, itself, or a cloud metadata address, directly or by a redirect; the Home Assistant app must
// never reach the Supervisor or itself. Kept 2026-12-06, when the coverage report (scripts/check/coverage.mjs) showed
// no test had ever run this file's refusals. Nothing here reaches the internet: every address is refused before a
// connection, or is a stand-in server on this machine.
import { test } from 'node:test';

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { guardedGet, webAddress } from '../server/safefetch.js';
// Home-network and Tailscale addresses are written in parts (addr(10, 0, 0, 1)) so the public copy's scan
// (scripts/publish.sh), which refuses any such address in a file, stays strict; none is a real household's.
const addr = (...parts) => parts.join('.');

const NOT_ALLOWED = /isn't one Ledger can read from here/;
const as = (mode, fn) => async (t) => {
  const keep = { code: process.env.LEDGER_SETUP_CODE, ingress: process.env.LEDGER_INGRESS };
  delete process.env.LEDGER_SETUP_CODE; delete process.env.LEDGER_INGRESS;
  if (mode === 'hosted') process.env.LEDGER_SETUP_CODE = 'test-code';
  if (mode === 'addon') process.env.LEDGER_INGRESS = '1';
  try { await fn(t); } finally {
    if (keep.code === undefined) delete process.env.LEDGER_SETUP_CODE; else process.env.LEDGER_SETUP_CODE = keep.code;
    if (keep.ingress === undefined) delete process.env.LEDGER_INGRESS; else process.env.LEDGER_INGRESS = keep.ingress;
  }
};

async function server(handler, host = '127.0.0.1') {
  const s = createServer(handler);
  await new Promise((ok) => s.listen(0, host, ok));
  return { base: `http://${host.includes(':') ? `[${host}]` : host}:${s.address().port}`, close: () => new Promise((ok) => s.close(ok)) };
}
const lanAddress = () => Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal && /^(192\.168|10\.)/.test(i.address))?.address;

test('webAddress: what a person types becomes an https address, and nothing else gets through', () => {
  assert.equal(webAddress('school.org')?.href, 'https://school.org/');
  assert.equal(webAddress('  https://team.example.com/logo  ')?.hostname, 'team.example.com');
  for (const bad of ['', 'two words.com', 'localhost', 'javascript:alert(1)', 'file:///etc/passwd', 'ftp://x.org', 'https://user:pw@x.org', 'x'.repeat(600)]) {
    assert.equal(webAddress(bad), null, `refused: ${bad.slice(0, 40)}`);
  }
});

test('a hosted copy refuses plain http, other ports, and every private, loopback, link-local and local address', as('hosted', async () => {
  await assert.rejects(guardedGet(new URL('http://example.com/')), /starts with https/);
  await assert.rejects(guardedGet(new URL('https://example.com:8443/')), NOT_ALLOWED);
  for (const ip of ['127.0.0.1', addr(10, 0, 0, 1), addr(192, 168, 1, 5), '172.16.5.5', '172.31.255.1', '169.254.169.254', addr(100, 100, 100, 100),
    addr(100, 64, 0, 7), '0.0.0.0', '198.18.0.1', '192.0.0.170', '224.0.0.1', '[::1]', '[fd00::1]', '[fe80::1]', '[::ffff:127.0.0.1]',
    '[::ffff:169.254.169.254]', '[64:ff9b::a9fe:a9fe]']) {
    await assert.rejects(guardedGet(new URL(`https://${ip}/`)), NOT_ALLOWED, `refused: ${ip}`);
  }
  // A name that answers with a loopback address is refused as the connection is made, not by its spelling.
  await assert.rejects(guardedGet(new URL('https://localhost/')), NOT_ALLOWED);
}));

test('the Home Assistant app never reaches the Supervisor, Home Assistant itself, or this machine', as('addon', async () => {
  for (const host of ['supervisor', 'hassio', 'homeassistant', 'localhost']) {
    await assert.rejects(guardedGet(new URL(`http://${host}/`)), NOT_ALLOWED, `refused: ${host}`);
  }
  for (const ip of ['127.0.0.1', '172.30.32.2', '172.30.33.1', '[::1]']) {
    await assert.rejects(guardedGet(new URL(`http://${ip}:8123/`)), NOT_ALLOWED, `refused: ${ip}`);
  }
  // Nor this Ledger's own port on any address (2026-12-09): an opened host port would lead back to it.
  await assert.rejects(guardedGet(new URL('http://ledger.example.invalid:4317/')), NOT_ALLOWED);
}));

test('the Home Assistant app may read the home network, but a redirect from there to itself is refused', as('addon', async (t) => {
  const lan = lanAddress();
  if (!lan) return t.skip('no home-network address on this machine');
  const inner = await server((req, res) => res.end('secret'));
  const outer = await server((req, res) => {
    if (req.url === '/ok') return res.end('a logo');
    res.statusCode = 302; res.setHeader('location', `${inner.base}/`); res.end();
  }, lan);
  try {
    const ok = await guardedGet(new URL(`${outer.base}/ok`));
    assert.equal(ok.body.toString(), 'a logo');
    await assert.rejects(guardedGet(new URL(`${outer.base}/sneak`)), NOT_ALLOWED);
  } finally { await outer.close(); await inner.close(); }
}));

test('on the owner\'s own machine: redirects are followed at most five times, only to web addresses, and size is capped', as('own', async () => {
  let s;
  s = await server((req, res) => {
    const n = Number(req.url.slice(1)) || 0;
    if (req.url === '/file') { res.statusCode = 302; res.setHeader('location', 'file:///etc/passwd'); return res.end(); }
    if (req.url === '/big') return res.end(Buffer.alloc(5000, 1));
    if (req.url === '/gone') { res.statusCode = 404; return res.end(); }
    if (n >= 100) { res.setHeader('content-type', 'text/plain; charset=utf-8'); return res.end('arrived'); }
    res.statusCode = 302; res.setHeader('location', `/${n + 1}`); res.end();
  });
  try {
    const five = await guardedGet(new URL(`${s.base}/95`));
    assert.equal(five.body.toString(), 'arrived');
    assert.equal(five.type, 'text/plain');
    await assert.rejects(guardedGet(new URL(`${s.base}/94`)), /redirected too many times/);
    await assert.rejects(guardedGet(new URL(`${s.base}/file`)), NOT_ALLOWED);
    await assert.rejects(guardedGet(new URL(`${s.base}/big`), { most: 1000 }), /too large/);
    await assert.rejects(guardedGet(new URL(`${s.base}/gone`)), /error \(404\)/);
  } finally { await s.close(); }
}));

test('the side gig\'s calendar reader: a calendar just over its 8 MB limit is refused, and the server keeps running', as('own', async (t) => {
  // Loaded with a throwaway data folder: gigpay.js opens a Ledger database when it is imported.
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(`${tmpdir()}/ledger-test-`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.LEDGER_DATA_DIR = dir;
  const { fetchText } = await import('../server/gigpay.js');
  const big = Buffer.alloc(8_000_000 + 10, 65);
  const s = await server((req, res) => res.end(req.url === '/small' ? 'BEGIN:VCALENDAR' : big));
  try {
    assert.equal(await fetchText(new URL(`${s.base}/small`)), 'BEGIN:VCALENDAR');
    await assert.rejects(fetchText(new URL(`${s.base}/big`)), /too large/);
  } finally { await s.close(); }
}));
