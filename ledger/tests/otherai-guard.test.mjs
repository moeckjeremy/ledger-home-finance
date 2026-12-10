// The main builder's review of 0.2.11 (2026-12-09), two checks on an AI at an address of the household's own
// (server/otherai.js):
//   - in the Home Assistant app it goes under the calendar and team-website readers' rules (server/safefetch.js): never
//     the Supervisor, its network, Home Assistant, this machine, or this Ledger's own port, checked as the connection is
//     made; elsewhere an own copy still reaches its own computer as before;
//   - an answer that keeps coming is stopped as soon as it passes 4 MB, not read whole first.
// Nothing here reaches the internet: every address is refused before a connection, or is a stand-in on this machine.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { startLedger } from './helpers.mjs';

const NOT_ALLOWED = /isn't one Ledger can read from here/;
const lanAddress = () => Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal && /^(192\.168|10\.)/.test(i.address))?.address;

async function standIn(host, handle) {
  const seen = [];
  const s = createServer((req, res) => { let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => { seen.push(req.url); handle(req, res, body); }); });
  await new Promise((ok) => s.listen(0, host, ok));
  return { url: `http://${host}:${s.address().port}/v1`, seen, close: () => new Promise((ok) => { s.closeAllConnections?.(); s.close(ok); }) };
}
const answers = (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/v1/models') return res.end('{"data":[{"id":"m"}]}');
  if (req.url === '/v1/chat/completions') return res.end('{"choices":[{"message":{"content":"ready"}}]}');
  res.statusCode = 404; res.end('{}');
};

const dir = mkdtempSync(`${tmpdir()}/ledger-test-`);
process.env.LEDGER_DATA_DIR = dir;
after(() => rmSync(dir, { recursive: true, force: true }));
const { otherModels, otherAsk } = await import('../server/otherai.js');
const { setSetting } = await import('../server/db.js');
const asAddon = async (fn) => { process.env.LEDGER_INGRESS = '1'; try { await fn(); } finally { delete process.env.LEDGER_INGRESS; } };

test('in the Home Assistant app an own AI address never reaches the Supervisor, its network, this machine or this Ledger', async (t) => {
  const here = await standIn('127.0.0.1', answers);
  t.after(here.close);
  // On a household's own copy (not the Home Assistant app) the same address works as before.
  assert.deepEqual(await otherModels({ service: 'own', url: here.url }), ['m']);
  const before = here.seen.length;
  await asAddon(async () => {
    for (const url of ['http://supervisor/core/api', 'http://hassio/v1', 'http://homeassistant:8123/v1', 'http://localhost:11434/v1', 'http://172.30.32.2:8123/v1',
      'http://172.30.33.7:11434/v1', 'http://[::1]:11434/v1', here.url, 'http://ai.example.invalid:4317/v1']) {
      await assert.rejects(otherModels({ service: 'own', url }), NOT_ALLOWED, `refused: ${url}`);
    }
  });
  assert.equal(here.seen.length, before, 'nothing reached this machine from the Home Assistant app');
});

test('in the Home Assistant app a computer on the home network is still reached, and its answer is capped', async (t) => {
  const lan = lanAddress();
  if (!lan) return t.skip('no home-network address on this machine');
  const ok = await standIn(lan, answers);
  const huge = await standIn(lan, (_req, res) => { res.setHeader('content-type', 'application/json'); res.write('{"data":[],"pad":"'); res.write('x'.repeat(5 * 1024 * 1024)); res.end('"}'); });
  const moved = await standIn(lan, (_req, res) => { res.statusCode = 307; res.setHeader('location', 'http://127.0.0.1:9/v1/models'); res.end(); });
  t.after(() => Promise.all([ok.close(), huge.close(), moved.close()]));
  await asAddon(async () => {
    assert.deepEqual(await otherModels({ service: 'own', url: ok.url }), ['m']);
    // A request with a body (the chat itself) goes the same guarded way.
    for (const [k, v] of [['ai_via', 'other'], ['ai_other_service', 'own'], ['ai_other_url', ok.url], ['ai_other_model', 'm'], ['ai_other_key', '']]) setSetting(k, v);
    assert.equal(await otherAsk('a check', 'Reply with the single word: ready', 'check', 'a test'), 'ready');
    assert.ok(ok.seen.includes('/v1/chat/completions'));
    await assert.rejects(otherModels({ service: 'own', url: huge.url }), /far more than an answer/);
    await assert.rejects(otherModels({ service: 'own', url: moved.url }), /sent Ledger to another address/);
  });
  for (const k of ['ai_via', 'ai_other_service', 'ai_other_url', 'ai_other_model']) setSetting(k, '');
});

test('an answer that never ends is stopped at 4 MB, not read until the wait runs out', async (t) => {
  let closed = false;
  const endless = await standIn('127.0.0.1', (req, res) => {
    res.setHeader('content-type', 'application/json');
    res.write('{"data":[],"pad":"');
    const piece = 'x'.repeat(64 * 1024);
    const more = () => { if (!res.destroyed) res.write(piece, () => setImmediate(more)); };
    req.socket.on('close', () => { closed = true; });
    more();
  });
  t.after(endless.close);
  const L = await startLedger();
  t.after(() => L.stop());
  const began = Date.now();
  const r = await L.call('POST', '/api/ai/other/models', { service: 'own', url: endless.url });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /far more than an answer/, 'refused for its size, not for taking too long');
  assert.ok(Date.now() - began < 10_000, `stopped in ${Date.now() - began} ms, well before the 20-second wait`);
  for (let i = 0; i < 40 && !closed; i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.ok(closed, 'the connection was dropped');
});
