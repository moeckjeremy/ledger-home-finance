// No key in the code, the built pages, or anything the pages are told (2026-12-08, after a checklist that said AI
// likes to put keys where a browser can read them). Three looks:
//   - every file git keeps, against the shapes in tests/key-shapes.txt (the same list scripts/publish.sh uses);
//   - the pages as built for a browser (vite build into a throwaway folder), against the same shapes;
//   - a running Ledger holding a made-up value in every setting that keeps a key, password or token: signed in, every
//     GET route is asked, and no answer (body or headers) may carry one of those values. Nothing reaches the
//     internet: the test's Ledger runs with tests/no-internet.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startLedger, serverRoutes } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHAPES = readFileSync(path.join(root, 'tests/key-shapes.txt'), 'utf8').split('\n')
  .filter((l) => l.trim() && !l.startsWith('#')).map((l) => { const [what, re] = l.split('\t'); return { what, re: new RegExp(re) }; });
const shapesIn = (text) => SHAPES.filter((s) => s.re.test(text)).map((s) => s.what);
const isText = (buf) => !buf.subarray(0, 8000).includes(0);

test('the shapes list is read, and each shape finds what it describes', () => {
  assert.ok(SHAPES.length >= 10);
  // Made up here, in pieces, so this file itself holds no whole one.
  const made = { 'an Anthropic key': 'sk-ant-' + 'a1'.repeat(15), 'a GitHub token': 'ghp_' + 'Z9'.repeat(18), 'a private key': '-----BEGIN RSA ' + 'PRIVATE KEY-----', 'a SimpleFIN access address': 'https://u:p' + '@beta-bridge.simplefin.org/simplefin' };
  for (const [what, text] of Object.entries(made)) assert.ok(shapesIn(text).includes(what), `${what} is not found by its shape`);
  assert.deepEqual(shapesIn('A plain sentence about sk-ant and keys.'), []);
});

test('no file git keeps holds anything shaped like a key', () => {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean)
    .filter((f) => f !== 'tests/key-shapes.txt');
  assert.ok(files.length > 100, 'git listed the files');
  const found = [];
  for (const f of files) {
    let buf; try { buf = readFileSync(path.join(root, f)); } catch { continue; }   // deleted in this working copy
    if (!isText(buf)) continue;
    for (const what of shapesIn(buf.toString('utf8'))) found.push(`${f}: ${what}`);
  }
  assert.deepEqual(found, []);
});

test('the pages as built for a browser hold nothing shaped like a key', (t) => {
  const out = mkdtempSync(path.join(tmpdir(), 'ledger-build-'));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { cwd: root, stdio: ['ignore', 'ignore', 'pipe'] });
  const found = [];
  let seen = 0;
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      const buf = readFileSync(p);
      if (!isText(buf)) continue;
      seen++;
      for (const what of shapesIn(buf.toString('utf8'))) found.push(`${path.relative(out, p)}: ${what}`);
    }
  };
  walk(out);
  assert.ok(seen >= 3, 'the build made the pages');
  assert.deepEqual(found, []);
});

// Every setting that keeps something a browser must never be told. A new one goes here too.
const KEPT_SECRETS = ['anthropic_api_key', 'ai_other_key', 'simplefin_access', 'mail_password', 'logodev_key', 'rentcast_key', 'github_token', 'fly_token', 'cf_token', 'join_key', 'vk_password'];

test('a signed-in page is never told a key, a password or the bank connection', async (t) => {
  const NO_NET = ['--import', './tests/no-internet.mjs'];
  const first = await startLedger({}, { args: NO_NET });
  await first.stop({ keep: true });
  const made = Object.fromEntries(KEPT_SECRETS.map((k) => [k, `made-up-${k}-${Math.random().toString(36).slice(2, 12)}`]));
  made.simplefin_access = `https://madeup:${made.simplefin_access}@127.0.0.1:9/simplefin`;
  const d = new DatabaseSync(path.join(first.dir, 'ledger.db'));
  for (const [k, v] of Object.entries(made)) d.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(k, v);
  d.close();

  const ledger = await startLedger({}, { args: NO_NET, dir: first.dir });
  t.after(() => ledger.stop());
  assert.equal((await ledger.call('POST', '/api/auth/setup', { password: 'a test password 1' })).status, 200);
  const login = await fetch(ledger.url + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'a test password 1' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const db = new DatabaseSync(path.join(first.dir, 'ledger.db'), { readOnly: true });
  const hash = db.prepare("SELECT value FROM settings WHERE key = 'password_hash'").get()?.value || '';
  db.close();
  assert.ok(hash.length > 20, 'the password is kept as a hash');
  // The parts of each value a page could be told on its own: the whole, and for the bank connection the password part.
  const needles = { ...made, simplefin_password: made.simplefin_access.split(':')[2].split('@')[0], password_hash: hash.split(':').pop() };

  const asked = [], refused = [];
  for (const r of serverRoutes().filter((r) => r.method === 'GET')) {
    const res = await fetch(ledger.url + r.url, { headers: { cookie }, redirect: 'manual' });
    const text = (await res.text()) + JSON.stringify([...res.headers]);
    asked.push(r.path);
    if (res.status === 401) refused.push(r.path);
    for (const [k, v] of Object.entries(needles)) assert.ok(!text.includes(v), `GET ${r.path} [${r.file}] told the page ${k}`);
  }
  assert.ok(asked.length > 80, `asked ${asked.length} routes`);
  assert.ok(refused.length < 5, `the sign-in didn't hold: ${refused.length} refused, ${refused.slice(0, 5)}`);
  // What tried to reach another site while the routes were asked (refused by tests/no-internet.mjs), for the record.
  const tried = [...new Set((ledger.errors().match(/no-internet: \S+/g) || []))];
  t.diagnostic(`tried to reach: ${tried.join(', ') || 'nothing'}`);
  // And the plain settings call, which the page reads most: it may say a key is there, never what it is.
  const settings = await (await fetch(ledger.url + '/api/settings', { headers: { cookie } })).text();
  for (const [k, v] of Object.entries(needles)) assert.ok(!settings.includes(v), `/api/settings told the page ${k}`);
});
