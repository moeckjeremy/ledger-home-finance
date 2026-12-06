// The bank connection, sealed inside the database with a key kept beside it (server/secrets.js). Step one of the
// roll-out ships with sealing off; LEDGER_SEAL_ON=1 turns it on here to test step two before it ships.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const setting = (dir, key) => { const d = new DatabaseSync(path.join(dir, 'ledger.db')); try { return d.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? ''; } finally { d.close(); } };
const put = (dir, key, value) => { const d = new DatabaseSync(path.join(dir, 'ledger.db')); try { d.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, value); } finally { d.close(); } };
const SEAL = { LEDGER_SEAL_ON: '1' };

// A stand-in for SimpleFIN that notes the sign-in it was given.
async function standIn() {
  const seen = [];
  const server = createServer((req, res) => { seen.push(req.headers.authorization || ''); res.setHeader('content-type', 'application/json'); res.end('{"errors":[],"accounts":[]}'); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://bank-user:bank-pass@127.0.0.1:${server.address().port}/simplefin`, seen, close: () => new Promise((ok) => server.close(ok)) };
}
const basic = 'Basic ' + Buffer.from('bank-user:bank-pass').toString('base64');

// Start a Ledger, stop it, store a plain connection, and start it again on the same folder with `env`.
async function withPlain(value, env = {}) {
  const first = await startLedger(env);
  await first.stop({ keep: true });
  put(first.dir, 'simplefin_access', value);
  return startLedger(env, { dir: first.dir });
}

test('step one: a plain connection stays plain and works (so going back a version is safe), and no key is made', async () => {
  const bank = await standIn();
  const ledger = await withPlain(bank.url);
  try {
    assert.equal(setting(ledger.dir, 'simplefin_access'), bank.url);
    assert.equal(existsSync(path.join(ledger.dir, 'ledger.key')), false);
    await ledger.call('POST', '/api/simplefin/sync');
    assert.equal(bank.seen.at(-1), basic);
  } finally { await ledger.stop(); await bank.close(); }
});

test('step two: sealed at start with the right key file, read for a sync, unchanged by another start', async () => {
  const bank = await standIn();
  let ledger = await withPlain(bank.url, SEAL);
  const dir = ledger.dir;
  try {
    const stored = setting(dir, 'simplefin_access');
    assert.ok(stored.startsWith('enc:v1:') && !stored.includes('bank-pass'));
    const keyFile = path.join(dir, 'ledger.key');
    assert.equal(readFileSync(keyFile).length, 32);
    assert.equal(statSync(keyFile).mode & 0o777, 0o600);
    await ledger.call('POST', '/api/simplefin/sync');
    assert.equal(bank.seen.at(-1), basic);
    await ledger.stop({ keep: true });
    ledger = await startLedger(SEAL, { dir });
    assert.equal(setting(dir, 'simplefin_access'), stored);
  } finally { await ledger.stop(); await bank.close(); }
});

test('a wrong key or a tampered value: kept byte for byte, reported as can\'t open, never as not connected', async () => {
  let ledger = await withPlain('https://u:p@bank.example/simplefin', SEAL);
  const dir = ledger.dir;
  try {
    const stored = setting(dir, 'simplefin_access');
    await ledger.stop({ keep: true });
    writeFileSync(path.join(dir, 'ledger.key'), crypto.randomBytes(32));            // a different key
    ledger = await startLedger(SEAL, { dir });
    assert.equal(setting(dir, 'simplefin_access'), stored, 'left exactly as it was');
    let s = (await ledger.call('GET', '/api/simplefin')).body;
    assert.equal(s.connected, true); assert.equal(s.cantOpen, true);
    await ledger.call('POST', '/api/simplefin/sync');
    assert.match((await ledger.call('GET', '/api/simplefin')).body.lastError || '', /can't open its saved bank connection/);
    assert.equal((await ledger.call('GET', '/api/summary')).status, 200);
    await ledger.stop({ keep: true });
    assert.equal(setting(dir, 'simplefin_access'), stored, 'still the same after a failed update');
    // Tampered: one character of the sealed text changed, under a key that would otherwise open it.
    rmSync(path.join(dir, 'ledger.key'));
    ledger = await withPlain('https://u:p@bank.example/simplefin', SEAL);
    const good = setting(ledger.dir, 'simplefin_access');
    await ledger.stop({ keep: true });
    const flipped = good.slice(0, -6) + (good.at(-6) === 'A' ? 'B' : 'A') + good.slice(-5);
    put(ledger.dir, 'simplefin_access', flipped);
    ledger = await startLedger(SEAL, { dir: ledger.dir });
    s = (await ledger.call('GET', '/api/simplefin')).body;
    assert.equal(s.cantOpen, true);
    assert.equal(setting(ledger.dir, 'simplefin_access'), flipped);
  } finally { await ledger.stop(); rmSync(dir, { recursive: true, force: true }); }
});

test('a value sealed for one setting does not open under another name', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ledger-seal-'));
  try {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
      const s = await import(${JSON.stringify(path.join(root, 'server/secrets.js'))});
      const sealed = s.seal('simplefin_access', 'https://u:p@bank.example/');
      console.log(JSON.stringify([s.open('simplefin_access', sealed).state, s.open('anthropic_api_key', sealed).state, s.reveal('simplefin_access', sealed)]));
    `], { env: { ...process.env, LEDGER_DATA_DIR: dir, LEDGER_SEAL_ON: '1', HOST: '' }, cwd: root }).toString().trim().split('\n').at(-1);
    assert.deepEqual(JSON.parse(out), ['open', 'unopenable', 'https://u:p@bank.example/']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a key file of the wrong size: the copy starts, the value stays plain, the file is left alone', async () => {
  const first = await startLedger(SEAL);
  await first.stop({ keep: true });
  put(first.dir, 'simplefin_access', 'https://u:p@bank.example/simplefin');
  writeFileSync(path.join(first.dir, 'ledger.key'), Buffer.alloc(0));
  const ledger = await startLedger(SEAL, { dir: first.dir });
  try {
    assert.equal((await ledger.call('GET', '/api/summary')).status, 200);
    assert.equal(setting(ledger.dir, 'simplefin_access'), 'https://u:p@bank.example/simplefin');
    assert.equal(readFileSync(path.join(ledger.dir, 'ledger.key')).length, 0);
  } finally { await ledger.stop(); }
});

test('the whole-Ledger file carries the connection plain, inside its own lock', async () => {
  const ledger = await withPlain('https://u:secret-pass@bank.example/simplefin', SEAL);
  try {
    assert.ok(setting(ledger.dir, 'simplefin_access').startsWith('enc:v1:'));
    const made = await ledger.call('POST', '/api/export/ledger', { password: 'a long test password', connections: true });
    assert.equal(made.status, 200, made.text);
    const file = Buffer.from(await (await fetch(`${ledger.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
    const key = crypto.pbkdf2Sync('a long test password', file.subarray(9, 25), file.readUInt32BE(25), 32, 'sha256');
    const d = crypto.createDecipheriv('aes-256-gcm', key, file.subarray(29, 41));
    d.setAuthTag(file.subarray(file.length - 16));
    const out = path.join(ledger.dir, 'out.db');
    writeFileSync(out, Buffer.concat([d.update(file.subarray(41, file.length - 16)), d.final()]));
    const o = new DatabaseSync(out);
    try { assert.equal(o.prepare("SELECT value FROM settings WHERE key = 'simplefin_access'").get().value, 'https://u:secret-pass@bank.example/simplefin'); } finally { o.close(); }
  } finally { await ledger.stop(); }
});

// A Ledger kept inside the apps never seals, on purpose (see server/secrets.js): its copies to iCloud and folders are
// sealed whole already, and a key file would not travel to the other devices that share it. Don't change this test.
test('a Ledger kept inside the apps is not sealed and makes no key file', async () => {
  const env = { ...SEAL, LEDGER_LOCAL_SECRET: 'x'.repeat(40) };
  const ledger = await withPlain('https://u:p@bank.example/simplefin', env);
  try {
    assert.equal(setting(ledger.dir, 'simplefin_access'), 'https://u:p@bank.example/simplefin');
    assert.equal(existsSync(path.join(ledger.dir, 'ledger.key')), false);
  } finally { await ledger.stop(); }
});
