// Signing in to a family copy with Cloudflare's note alone (server/access.js). Anyone who can reach a copy can type the
// header Cloudflare adds, so every note is checked: its signature against the team's published keys, that it was issued
// for this copy's address by this team, that it is in date, and that its email is one the host approved for this copy.
// These were 35 checks run by hand on 2026-11-18 and never kept; kept 2026-12-06, when the coverage report
// (scripts/check/coverage.mjs) showed access.js at 25%. Cloudflare is a stand-in on this machine with a key made here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createServer } from 'node:http';
import { startLedger } from './helpers.mjs';

const TEAM = 'testteam', AUD = 'ab'.repeat(16), CODE = 'test-setup-code-1', KID = 'key-one';
const b64u = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
const real = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });

function note(body = {}, { key = real.privateKey, head = {}, alg = 'RS256' } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64u({ alg, kid: KID, typ: 'JWT', ...head });
  const b = b64u({ aud: [AUD], iss: `https://${TEAM}.cloudflareaccess.com`, email: 'parent@example.org', iat: now, exp: now + 3600, ...body });
  const signed = `${h}.${b}`;
  const sig = alg === 'RS256' ? crypto.sign('RSA-SHA256', Buffer.from(signed), key) : alg === 'HS256' ? crypto.createHmac('sha256', key).update(signed).digest() : Buffer.alloc(0);
  return `${signed}.${sig.toString('base64url')}`;
}

async function setup(t) {
  const jwk = { ...real.publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256' };
  const certs = createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ keys: [jwk] })); });
  await new Promise((ok) => certs.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => certs.close(ok)));
  const L = await startLedger({ LEDGER_SETUP_CODE: CODE, LEDGER_ACCESS_CERTS_URL: `http://127.0.0.1:${certs.address().port}/certs` });
  t.after(() => L.stop());
  const tell = (body, code = CODE) => fetch(`${L.url}/api/auth/host-access`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-setup-code': code }, body: JSON.stringify(body) });
  const who = async (token) => (await (await fetch(`${L.url}/api/auth/status`, { headers: { 'cf-access-jwt-assertion': token } })).json()).access?.email ?? null;
  const post = (p, token) => fetch(`${L.url}${p}`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': token }, body: '{}' });
  return { L, tell, who, post };
}

test('only the host, with the setup code, can tell a copy which Cloudflare address it sits behind', async (t) => {
  const { tell, who } = await setup(t);
  assert.equal((await tell({ team: TEAM, aud: AUD, emails: ['parent@example.org'] }, 'wrong-code')).status, 401);
  assert.equal(await who(note()), null, 'nothing is offered before the host has told it');
  assert.equal((await tell({ team: 'Bad Team!', aud: AUD })).status, 400, 'unusable details are refused');
  const ok = await tell({ team: TEAM, aud: AUD, emails: ['Parent@Example.org'] });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).configured, true);
  assert.equal(await who(note()), 'parent@example.org', 'a real note for an approved email is believed');
});

test('a forged, misdirected, stale or wrong-person note counts for nothing', async (t) => {
  const { tell, who } = await setup(t);
  assert.equal((await tell({ team: TEAM, aud: AUD, emails: ['parent@example.org'] })).status, 200);
  const now = Math.floor(Date.now() / 1000);
  const good = note();
  const [h, , s] = good.split('.');
  const pem = real.publicKey.export({ format: 'pem', type: 'spki' });
  const cases = {
    'signed with another key': note({}, { key: other.privateKey }),
    'no signature (alg none)': note({}, { alg: 'none' }),
    'signed with the public key as a shared secret (HS256)': note({}, { alg: 'HS256', key: pem }),
    'a key id the team never published': note({}, { head: { kid: 'someone-elses' } }),
    'issued for another address': note({ aud: ['cd'.repeat(16)] }),
    'issued by another team': note({ iss: 'https://otherteam.cloudflareaccess.com' }),
    'run out': note({ exp: now - 5 }),
    'not good until tomorrow': note({ nbf: now + 86400 }),
    'an email the host never approved': note({ email: 'stranger@example.org' }),
    'no email': note({ email: '' }),
    'its email changed after signing': `${h}.${b64u({ aud: [AUD], iss: `https://${TEAM}.cloudflareaccess.com`, email: 'stranger@example.org', exp: now + 3600 })}.${s}`,
    'two parts': good.split('.').slice(0, 2).join('.'),
    'not a note at all': 'hello.there.friend',
    'far too long': `${good}${'A'.repeat(5000)}`,
    'empty': '',
  };
  for (const [what, token] of Object.entries(cases)) assert.equal(await who(token), null, what);
  // An address listed among several audiences still counts; an email in capitals is the same person.
  assert.equal(await who(note({ aud: ['cd'.repeat(16), AUD], email: 'PARENT@example.org' })), 'parent@example.org');
});

test('claiming and signing in by the note, and a person taken off the list is refused at once', async (t) => {
  const { tell, post, who } = await setup(t);
  assert.equal((await tell({ team: TEAM, aud: AUD, emails: ['parent@example.org'] })).status, 200);
  assert.equal((await post('/api/auth/access/claim', note({ email: 'stranger@example.org' }))).status, 401, 'a stranger cannot claim it');
  assert.equal((await post('/api/auth/access/login', note())).status, 400, 'nobody signs in this way before it is claimed');
  const claim = await post('/api/auth/access/claim', note());
  assert.equal(claim.status, 200);
  assert.ok(claim.headers.get('set-cookie'), 'claiming starts a session');
  assert.equal((await post('/api/auth/access/claim', note())).status, 400, 'it can only be claimed once');
  assert.equal((await post('/api/auth/access/login', note())).status, 200);
  assert.equal((await post('/api/auth/access/login', note({}, { key: other.privateKey }))).status, 401);
  // The copy is given to someone else: the old note is still in date at Cloudflare, but the copy no longer believes it.
  assert.equal((await tell({ team: TEAM, aud: AUD, emails: [] })).status, 200);
  assert.equal(await who(note()), null);
  assert.equal((await post('/api/auth/access/login', note())).status, 401);
});
