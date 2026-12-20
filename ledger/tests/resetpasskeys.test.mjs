// The reset script (server/reset-password.js) removes the first sign-in's passkeys: a reset is most often for a lost
// device, whose passkey would otherwise still sign in. Other people's passkeys stay. The passkeys here are made in
// software (an EC P-256 key, as a phone's would be) with made-up names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { isoCBOR, isoBase64URL } from '@simplewebauthn/server/helpers';
import { startLedger } from './helpers.mjs';

const root = new URL('..', import.meta.url).pathname;
const ORIGIN = 'https://ledger.example', RP = 'ledger.example';
const FIRST = 'a test password 1', SECOND = 'another test password 2';
const b64 = (buf) => isoBase64URL.fromBuffer(new Uint8Array(buf));
const sha = (b) => crypto.createHash('sha256').update(b).digest();
const send = (L, method, p, body, cookie) => fetch(L.url + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined })
  .then(async (r) => ({ status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0], body: await r.json().catch(() => null) }));

/** A passkey on a made-up device. */
function device() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const id = crypto.randomBytes(16);
  let count = 0;
  const cose = isoCBOR.encode(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]));
  const client = (type, challenge) => Buffer.from(JSON.stringify({ type, challenge, origin: ORIGIN, crossOrigin: false }));
  return {
    id: b64(id),
    create(options) {
      const len = Buffer.alloc(2); len.writeUInt16BE(id.length);
      const auth = Buffer.concat([sha(RP), Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), len, id, Buffer.from(cose)]);
      const att = isoCBOR.encode(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', auth]]));
      return { id: b64(id), rawId: b64(id), type: 'public-key', clientExtensionResults: {},
        response: { clientDataJSON: b64(client('webauthn.create', options.challenge)), attestationObject: b64(att), transports: ['internal'] } };
    },
    get(options) {
      const n = Buffer.alloc(4); n.writeUInt32BE(++count);
      const auth = Buffer.concat([sha(RP), Buffer.from([0x05]), n]);
      const data = client('webauthn.get', options.challenge);
      const signature = crypto.sign('sha256', Buffer.concat([auth, sha(data)]), privateKey);
      return { id: b64(id), rawId: b64(id), type: 'public-key', clientExtensionResults: {},
        response: { clientDataJSON: b64(data), authenticatorData: b64(auth), signature: b64(signature) } };
    },
  };
}
const add = async (L, cookie, d, name) => {
  const o = await send(L, 'POST', '/api/passkeys/options', { origin: ORIGIN }, cookie);
  assert.equal(o.status, 200, JSON.stringify(o.body));
  return send(L, 'POST', '/api/passkeys', { ticket: o.body.ticket, response: d.create(o.body.options), name }, cookie);
};
const signInWith = async (L, d) => {
  const o = await send(L, 'POST', '/api/auth/passkey/options', { origin: ORIGIN });
  if (o.status !== 200) return o;
  return send(L, 'POST', '/api/auth/passkey/verify', { ticket: o.body.ticket, response: d.get(o.body.options) });
};

test('the reset removes the first sign-in\'s passkeys and says how many; another adult\'s still signs in', { timeout: 60000 }, async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const first = (await send(L, 'POST', '/api/auth/setup', { password: FIRST })).cookie;
  assert.equal((await send(L, 'POST', '/api/auth/people', { name: 'Zeta', password: SECOND }, first)).status, 200);
  const zeta = (await send(L, 'POST', '/api/auth/login', { password: SECOND })).cookie;
  const lost = device(), other = device(), hers = device();
  assert.equal((await add(L, first, lost, 'Lost phone')).status, 200);
  assert.equal((await add(L, first, other, 'Old tablet')).status, 200);
  assert.equal((await add(L, zeta, hers, 'Zeta phone')).status, 200);
  assert.equal((await signInWith(L, lost)).status, 200, 'the lost phone\'s passkey signs in before the reset');

  const said = execFileSync(process.execPath, ['server/reset-password.js', '--yes'], { cwd: root, env: { ...process.env, LEDGER_DATA_DIR: L.dir }, encoding: 'utf8' });
  assert.match(said, /^Removed 2 passkeys from the first sign-in\. Add a new one in Settings once you've signed in\.$/m);
  assert.notEqual((await signInWith(L, lost)).status, 200, 'the lost phone\'s passkey no longer signs in');
  assert.notEqual((await signInWith(L, other)).status, 200);
  const asHer = await signInWith(L, hers);
  assert.equal(asHer.status, 200, 'another adult keeps their passkey');
  assert.equal((await send(L, 'GET', '/api/auth/people', null, asHer.cookie)).body.you, 1);

  // A second reset with none left says nothing about passkeys.
  const again = execFileSync(process.execPath, ['server/reset-password.js', '--yes'], { cwd: root, env: { ...process.env, LEDGER_DATA_DIR: L.dir }, encoding: 'utf8' });
  assert.doesNotMatch(again, /passkey/);
});

test('the reset on a Ledger that never had passkeys says nothing about them', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  assert.equal((await send(L, 'POST', '/api/auth/setup', { password: FIRST })).status, 200);
  const said = execFileSync(process.execPath, ['server/reset-password.js', '--yes'], { cwd: root, env: { ...process.env, LEDGER_DATA_DIR: L.dir }, encoding: 'utf8' });
  assert.doesNotMatch(said, /passkey/);
  assert.match(said, /New password: /);
});
