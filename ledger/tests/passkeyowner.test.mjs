// A passkey belongs to the person who added it and signs that person in. Before this, every passkey signed in as the
// first sign-in, so a second adult who added one became the first sign-in: able to add and remove people, delete
// everything and take the whole Ledger. Each person now sees and removes only their own passkeys (the first sign-in sees
// and removes anyone's); removing a person removes their passkeys and signs them out in one step. Passkeys from before
// this, on a Ledger where other people can sign in, are removed (whose they were is not known); with only the first
// sign-in they stay, theirs. A device still on 0.2.13 keeps reading and writing the Ledger after the change.
// The passkey here is made in software (an EC P-256 key, as a phone's would be) with made-up names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { isoCBOR, isoBase64URL } from '@simplewebauthn/server/helpers';
import { startLedger } from './helpers.mjs';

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

test('a second adult\'s passkey signs in that adult, never the first sign-in', { timeout: 60000 }, async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const first = (await send(L, 'POST', '/api/auth/setup', { password: FIRST })).cookie;
  assert.equal((await send(L, 'POST', '/api/auth/people', { name: 'Zeta', password: SECOND }, first)).status, 200);
  const zeta = (await send(L, 'POST', '/api/auth/login', { password: SECOND })).cookie;

  const mine = device(), hers = device();
  assert.equal((await add(L, first, mine, 'First phone')).status, 200);
  assert.equal((await add(L, zeta, hers, 'Zeta phone')).status, 200);

  const asHer = await signInWith(L, hers);
  assert.equal(asHer.status, 200, JSON.stringify(asHer.body));
  assert.equal((await send(L, 'GET', '/api/auth/people', null, asHer.cookie)).body.you, 1, 'her passkey signs her in');
  assert.equal((await send(L, 'POST', '/api/auth/people', { name: 'Eta', password: 'a third test password' }, asHer.cookie)).status, 403, 'she cannot add people');
  assert.equal((await send(L, 'GET', '/api/export/ledger', null, asHer.cookie)).status === 200, false, 'nor take the whole Ledger');

  const seen = (await send(L, 'GET', '/api/passkeys', null, asHer.cookie)).body.passkeys;
  assert.deepEqual(seen.map((k) => k.name), ['Zeta phone'], 'she sees only her own');
  assert.equal((await send(L, 'DELETE', `/api/passkeys/${encodeURIComponent(mine.id)}`, null, asHer.cookie)).status, 403, 'and cannot remove the first sign-in\'s');

  const asFirst = await signInWith(L, mine);
  assert.equal((await send(L, 'GET', '/api/auth/people', null, asFirst.cookie)).body.you, 0, 'the first sign-in\'s passkey signs in the first sign-in');
  const all = (await send(L, 'GET', '/api/passkeys', null, asFirst.cookie)).body.passkeys;
  assert.deepEqual(all.map((k) => [k.name, k.owner, k.mine]), [['First phone', '', true], ['Zeta phone', 'Zeta', false]], 'the first sign-in sees everyone\'s, with whose each is');

  // Removing the second adult ends their sign-ins (the one made with the passkey included) and their passkeys, together.
  assert.equal((await send(L, 'DELETE', '/api/auth/people/1', null, first)).status, 200);
  assert.equal((await send(L, 'GET', '/api/accounts', null, asHer.cookie)).status, 401, 'her passkey sign-in is ended');
  assert.equal((await send(L, 'GET', '/api/passkeys', null, first)).body.passkeys.length, 1, 'her passkey is gone');
  assert.equal((await signInWith(L, hers)).status, 401, 'and no longer signs anyone in');
});

test('passkeys from before: removed where other people can sign in, kept as the first sign-in\'s where not', { timeout: 90000 }, async (t) => {
  const older = (dir, people) => {
    const d = new DatabaseSync(path.join(dir, 'ledger.db'));
    try {
      d.exec('DELETE FROM passkeys; ALTER TABLE passkeys DROP COLUMN person; DELETE FROM migrations WHERE n = 7');
      d.prepare("INSERT INTO passkeys (id, public_key, counter, transports, name, created_at) VALUES ('old-key', x'00', 0, '[]', 'Old phone', 1)").run();
      if (people) d.prepare("INSERT INTO people (name, hash, created) VALUES ('Zeta', 'x:y', 1)").run();
    } finally { d.close(); }
  };
  const after = (dir) => { const d = new DatabaseSync(path.join(dir, 'ledger.db'), { readOnly: true }); try {
    return { keys: d.prepare('SELECT id, person FROM passkeys').all().map((r) => ({ ...r })), reset: d.prepare("SELECT value FROM settings WHERE key = 'passkeys_reset'").get()?.value || '' };
  } finally { d.close(); } };

  for (const people of [true, false]) {
    const A = await startLedger();
    await A.stop({ keep: true });
    older(A.dir, people);
    const B = await startLedger({}, { dir: A.dir });
    await B.stop({ keep: true });
    assert.deepEqual(after(A.dir), people ? { keys: [], reset: '1' } : { keys: [{ id: 'old-key', person: 0 }], reset: '' });
    // A second start, as after a bring-in or a take-in, changes nothing more.
    const C = await startLedger({}, { dir: A.dir });
    const d = new DatabaseSync(path.join(A.dir, 'ledger.db'));
    d.prepare("INSERT INTO passkeys (id, public_key, counter, transports, name, created_at, person) VALUES ('new-key', x'00', 0, '[]', 'New phone', 2, 0)").run();
    d.close();
    await C.stop({ keep: true });
    const D = await startLedger({}, { dir: A.dir });
    t.after(() => D.stop());
    assert.ok(after(A.dir).keys.some((k) => k.id === 'new-key'), 'a passkey added after the change is never removed by it');
  }
});

// The step that gives each passkey its person runs again whenever a whole Ledger is brought in. Two adults each add a
// passkey after it, and a real bring-in runs the step twice more: each passkey must still be there, still that adult's.
test('two adults\' passkeys added after the change survive it being run again, twice, by a real bring-in', { timeout: 120000 }, async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const first = (await send(L, 'POST', '/api/auth/setup', { password: FIRST })).cookie;
  assert.equal((await send(L, 'POST', '/api/auth/people', { name: 'Zeta', password: SECOND }, first)).status, 200);
  const zeta = (await send(L, 'POST', '/api/auth/login', { password: SECOND })).cookie;
  const mine = device(), hers = device();
  assert.equal((await add(L, first, mine, 'First phone')).status, 200);
  assert.equal((await add(L, zeta, hers, 'Zeta phone')).status, 200);

  const post = (p, body, raw) => fetch(L.url + p, { method: 'POST', headers: { cookie: first, 'content-type': raw ? 'application/octet-stream' : 'application/json' }, body: raw ? body : JSON.stringify(body) }).then((r) => r.json());
  for (const round of [1, 2]) {
    const made = await send(L, 'POST', '/api/export/ledger', { password: 'a long test password', connections: false }, first);
    assert.equal(made.status, 200, JSON.stringify(made.body));
    const file = Buffer.from(await (await fetch(`${L.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`, { headers: { cookie: first } })).arrayBuffer());
    const sent = await post('/api/import/ledger', file, true);
    const opened = await post('/api/import/ledger/unlock', { token: sent.token, password: 'a long test password' });
    const applied = await post('/api/import/ledger/apply', { token: opened.token, confirm: 'replace everything' });
    assert.ok(applied.ok, `bring-in ${round}: ${JSON.stringify(applied)}`);

    const asHer = await signInWith(L, hers);
    assert.equal(asHer.status, 200, `after bring-in ${round} her passkey still signs in: ${JSON.stringify(asHer.body)}`);
    assert.equal((await send(L, 'GET', '/api/auth/people', null, asHer.cookie)).body.you, 1, 'as her');
    assert.deepEqual((await send(L, 'GET', '/api/passkeys', null, asHer.cookie)).body.passkeys.map((k) => k.name), ['Zeta phone'], 'and she still sees only her own');
    const asFirst = await signInWith(L, mine);
    assert.equal(asFirst.status, 200, JSON.stringify(asFirst.body));
    assert.equal((await send(L, 'GET', '/api/auth/people', null, asFirst.cookie)).body.you, 0, 'the first sign-in\'s still signs in the first sign-in');
    assert.deepEqual((await send(L, 'GET', '/api/passkeys', null, asFirst.cookie)).body.passkeys.map((k) => [k.name, k.owner]), [['First phone', ''], ['Zeta phone', 'Zeta']]);
    assert.equal((await send(L, 'GET', '/api/passkeys', null, asFirst.cookie)).body.reset, false, 'and nobody is told to add theirs again');
  }
});

test('inside Home Assistant (no sign-in of its own), a passkey is the first sign-in\'s, as before', { timeout: 60000 }, async (t) => {
  const L = await startLedger({ LEDGER_INGRESS: '1', LEDGER_INGRESS_FROM: '127.0.0.1' });
  t.after(() => L.stop());
  assert.equal((await add(L, '', device(), 'Tablet')).status, 200);
  assert.deepEqual((await send(L, 'GET', '/api/passkeys')).body.passkeys.map((k) => [k.name, k.person]), [['Tablet', 0]]);
});

// A device still on 0.2.13 opens the Ledger after this change and adds a purchase, and today's code reads it back. That
// much is the older code really running. The passkey row at the end is put in by hand, without the new column: it checks
// the column's default only, not an older device adding a passkey (which the older code would file under nobody, a
// known limit while two versions share one Ledger). The older code is taken from this repository's history, so this
// test is skipped where there is none (a copy of the source without its history).
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const V0213 = '0fa6471';   // 0.2.13 as released
const hasHistory = (() => { try { execFileSync('git', ['-C', root, 'cat-file', '-e', `${V0213}^{commit}`], { stdio: 'ignore' }); return true; } catch { return false; } })();
test('a device on 0.2.13 keeps reading and writing the Ledger after the change', { timeout: 90000, skip: hasHistory ? false : 'needs the repository history for 0.2.13' }, async (t) => {
  const A = await startLedger();
  await A.stop({ keep: true });
  const code = mkdtempSync(path.join(tmpdir(), 'ledger-0213-'));
  execFileSync('sh', ['-c', `git -C "${root}" archive ${V0213} server package.json | tar -x -C "${code}"`]);
  symlinkSync(path.join(root, 'node_modules'), path.join(code, 'node_modules'));
  mkdirSync(path.join(code, 'dist'));
  writeFileSync(path.join(code, 'dist', 'index.html'), '<!doctype html><title>old</title>');
  const port = 47000 + Math.floor(Math.random() * 1000), url = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server/index.js'], { cwd: code, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', LEDGER_DATA_DIR: A.dir, NODE_ENV: 'production', ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', LEDGER_TEST: '1' }, stdio: 'ignore' });
  t.after(() => { child.kill('SIGTERM'); rmSync(code, { recursive: true, force: true }); });
  let up = false;
  for (let i = 0; i < 80 && !up; i++) { try { up = (await fetch(`${url}/api/summary`)).ok; } catch { /* not yet */ } if (!up) await new Promise((r) => setTimeout(r, 250)); }
  assert.ok(up, '0.2.13 starts on the changed Ledger');
  const acctList = await (await fetch(`${url}/api/accounts`)).json();
  const acct = (acctList.accounts || acctList).find((a) => a.type === 'checking');
  const catList = await (await fetch(`${url}/api/categories`)).json();
  const cat = (catList.categories || catList)[0];
  const r = await fetch(`${url}/api/transactions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account_id: acct.id, category_id: cat.id, date: '2027-03-01', amount: 12.34, merchant: 'Older Device Sample' }) });
  assert.equal(r.status, 200, await r.text());
  child.kill('SIGTERM');
  await new Promise((res) => { child.once('exit', res); setTimeout(res, 4000); });
  const d = new DatabaseSync(path.join(A.dir, 'ledger.db'));
  d.prepare("INSERT INTO passkeys (id, public_key, counter, transports, name, created_at) VALUES ('older-row', x'00', 0, '[]', 'Older', 1)").run();
  d.close();
  const B = await startLedger({}, { dir: A.dir });
  t.after(() => B.stop());
  const back = (await B.call('GET', '/api/transactions?q=Older%20Device%20Sample')).body;
  assert.ok(JSON.stringify(back).includes('Older Device Sample'), 'today\'s code reads the older device\'s purchase');
  const k = new DatabaseSync(path.join(A.dir, 'ledger.db'), { readOnly: true });
  try { assert.equal(k.prepare("SELECT person FROM passkeys WHERE id = 'older-row'").get().person, 0, 'the column\'s default: a row written without it takes person 0'); } finally { k.close(); }
});
