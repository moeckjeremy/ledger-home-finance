// The wrong ways in through a passkey, each tried and refused: a sign-in answer used twice, one made for another
// number, one signed by a different device, one from another website, one without the device checking it's you, a
// counter that went backwards, a number meant for adding used to sign in (and the reverse), someone else's passkey
// re-added as one's own, and every passkey route without a sign-in. After eight wrong tries even the right passkey
// waits. The passkeys here are made in software (an EC P-256 key, as a phone's would be) with made-up names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { isoCBOR, isoBase64URL } from '@simplewebauthn/server/helpers';
import { startLedger } from './helpers.mjs';

const ORIGIN = 'https://ledger.example', RP = 'ledger.example';
const b64 = (buf) => isoBase64URL.fromBuffer(new Uint8Array(buf));
const sha = (b) => crypto.createHash('sha256').update(b).digest();
const send = (L, method, p, body, cookie) => fetch(L.url + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined })
  .then(async (r) => ({ status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0], body: await r.json().catch(() => null) }));

function device(id = crypto.randomBytes(16)) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  let count = 0;
  const cose = isoCBOR.encode(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]));
  const client = (type, challenge, origin) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    id: b64(id), raw: id,
    create(options) {
      const len = Buffer.alloc(2); len.writeUInt16BE(id.length);
      const auth = Buffer.concat([sha(RP), Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), len, id, Buffer.from(cose)]);
      const att = isoCBOR.encode(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', auth]]));
      return { id: b64(id), rawId: b64(id), type: 'public-key', clientExtensionResults: {},
        response: { clientDataJSON: b64(client('webauthn.create', options.challenge, ORIGIN)), attestationObject: b64(att), transports: ['internal'] } };
    },
    // `how`: origin (the website the answer says it was made on), flags (0x05 = present and checked it's you),
    // counter (a fixed one in place of the next), type.
    get(options, how = {}) {
      const n = Buffer.alloc(4); n.writeUInt32BE(how.counter ?? ++count);
      const auth = Buffer.concat([sha(how.rp || RP), Buffer.from([how.flags ?? 0x05]), n]);
      const data = client(how.type || 'webauthn.get', options.challenge, how.origin || ORIGIN);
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
const ask = async (L) => { const o = await send(L, 'POST', '/api/auth/passkey/options', { origin: ORIGIN }); assert.equal(o.status, 200, JSON.stringify(o.body)); return o.body; };
const verify = (L, ticket, response) => send(L, 'POST', '/api/auth/passkey/verify', { ticket, response });
const inWith = async (L, d, how) => { const o = await ask(L); return verify(L, o.ticket, d.get(o.options, how)); };

test('a passkey\'s wrong ways in are each refused, and none of them starts a sign-in', { timeout: 90000 }, async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const first = (await send(L, 'POST', '/api/auth/setup', { password: 'a test password 1' })).cookie;
  const mine = device();
  assert.equal((await add(L, first, mine, 'My phone')).status, 200);
  const refused = (r, why) => { assert.equal(r.status, 401, `${why}: ${JSON.stringify(r.body)}`); assert.equal(r.cookie, '', `${why}: no sign-in is started`); };

  // The right way works (so each refusal below is about the one thing that is wrong).
  const good = await inWith(L, mine);
  assert.equal(good.status, 200, JSON.stringify(good.body));

  // 1. One answer, used twice: the number it signed is spent.
  const o1 = await ask(L), r1 = mine.get(o1.options);
  assert.equal((await verify(L, o1.ticket, r1)).status, 200);
  refused(await verify(L, o1.ticket, r1), 'the same answer a second time');
  // 2. An answer made for an earlier number, sent with a fresh one.
  const o2 = await ask(L);
  refused(await verify(L, o2.ticket, r1), 'an old answer with a new number');
  // 3. Someone who knows the passkey's id but holds a different key.
  const thief = device(mine.raw);
  refused(await inWith(L, thief), 'another device\'s key under this passkey\'s id');
  // 4. An answer made on another website.
  refused(await inWith(L, mine, { origin: 'https://ledger.example.evil.test' }), 'an answer from another website');
  // 5. The device didn't check it was you (present only).
  refused(await inWith(L, mine, { flags: 0x01 }), 'no check that it is you');
  // 6. A counter that went backwards: a copy of the passkey.
  refused(await inWith(L, mine, { counter: 1 }), 'a counter that went backwards');
  // 7. A number given for adding a passkey, used to sign in.
  const forAdd = await send(L, 'POST', '/api/passkeys/options', { origin: ORIGIN }, first);
  refused(await verify(L, forAdd.body.ticket, mine.get(forAdd.body.options)), 'a number meant for adding, used to sign in');
  // And the reverse: a number given for signing in can't add a passkey.
  const forIn = await ask(L), extra = device();
  const added = await send(L, 'POST', '/api/passkeys', { ticket: forIn.ticket, response: extra.create(forIn.options), name: 'Sneaked' }, first);
  assert.equal(added.status, 400, 'a number meant for signing in can\'t add a passkey');
  assert.deepEqual((await send(L, 'GET', '/api/passkeys', null, first)).body.passkeys.map((k) => k.name), ['My phone']);

  // An address no passkey was added for says the same whether or not it exists, and offers nothing to sign.
  const other = await send(L, 'POST', '/api/auth/passkey/options', { origin: 'https://elsewhere.example' });
  assert.equal(other.status, 400);
  assert.equal(other.body.options, undefined);

  // Eight wrong tries from one address (seven above, one here): then even the right passkey waits.
  refused(await inWith(L, thief), 'an eighth');
  const locked = await inWith(L, mine);
  assert.equal(locked.status, 429, 'after eight wrong tries the right passkey waits too');
  assert.equal(locked.cookie, '');
});

test('passkeys can\'t be listed, added or removed without a sign-in, and nobody takes over another person\'s', { timeout: 60000 }, async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const first = (await send(L, 'POST', '/api/auth/setup', { password: 'a test password 1' })).cookie;
  assert.equal((await send(L, 'POST', '/api/auth/people', { name: 'Zeta', password: 'another test password 2' }, first)).status, 200);
  const zeta = (await send(L, 'POST', '/api/auth/login', { password: 'another test password 2' })).cookie;
  const mine = device();
  assert.equal((await add(L, first, mine, 'First phone')).status, 200);

  for (const [m, p, b] of [['GET', '/api/passkeys'], ['POST', '/api/passkeys/options', { origin: ORIGIN }], ['POST', '/api/passkeys', { ticket: 'x', response: {} }], ['DELETE', `/api/passkeys/${encodeURIComponent(mine.id)}`]]) {
    assert.equal((await send(L, m, p, b)).status, 401, `${m} ${p} without a sign-in`);
    assert.equal((await send(L, m, p, b, 'ledger_session=made-up')).status, 401, `${m} ${p} with a made-up sign-in`);
  }
  assert.equal((await send(L, 'GET', '/api/passkeys', null, first)).body.passkeys.length, 1, 'nothing was removed');

  // The second adult registers a new key under the first sign-in's passkey id: refused, and the first's still works.
  const forged = device(mine.raw);
  assert.equal((await add(L, zeta, forged, 'Mine now')).status, 400, 'someone else\'s passkey can\'t be re-added as one\'s own');
  const stillFirst = await inWith(L, mine);
  assert.equal(stillFirst.status, 200, JSON.stringify(stillFirst.body));
  assert.equal((await send(L, 'GET', '/api/auth/people', null, stillFirst.cookie)).body.you, 0, 'it still signs in the first sign-in');
  assert.equal((await inWith(L, forged)).status, 401, 'and the forged key signs nobody in');
  // A number given to one person for adding can't be spent twice.
  const o = await send(L, 'POST', '/api/passkeys/options', { origin: ORIGIN }, zeta), hers = device();
  assert.equal((await send(L, 'POST', '/api/passkeys', { ticket: o.body.ticket, response: hers.create(o.body.options), name: 'Hers' }, zeta)).status, 200);
  assert.equal((await send(L, 'POST', '/api/passkeys', { ticket: o.body.ticket, response: device().create(o.body.options), name: 'Again' }, zeta)).status, 400, 'the number is spent');
});
