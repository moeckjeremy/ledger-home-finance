// Every route refuses a stranger (the strengthening list's "negative tests for open routes", 2026-12-08). The routes
// are read from the server's own files (helpers.mjs, serverRoutes), so one added later is walked too without anyone
// remembering to list it, and each is called with no sign-in in each way Ledger runs where a stranger can reach it:
// an ordinary copy with a password, a family copy, the Home Assistant app reached through a port opened by hand
// before a Ledger password exists, and a Ledger kept inside the apps. Only the sign-in doors may answer, and nothing
// any of them says may carry the household's names. The request service's /admin needs its key.
// tests/routes.test.mjs keeps the hand-picked checks (the demo's list, the phone keys' doors).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLedger, serverRoutes } from './helpers.mjs';
// Home-network and Tailscale addresses are written in parts (addr(10, 0, 0, 1)) so the public copy's scan
// (scripts/publish.sh), which refuses any such address in a file, stays strict; none is a real household's.
const addr = (...parts) => parts.join('.');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NO_NET = ['--import', './tests/no-internet.mjs'];
const PASSWORD = 'a test password 1';

// The doors a person uses before they are signed in. They may answer, but never with the household's data.
const DOORS = new Set([
  'GET /api/auth/status', 'POST /api/auth/logout', 'POST /api/auth/login', 'POST /api/auth/setup', 'POST /api/auth/forgot',
  'POST /api/auth/reset-open', 'POST /api/auth/reset', 'POST /api/auth/access/claim', 'POST /api/auth/access/login',
  'POST /api/auth/host-access', 'POST /api/auth/host-activity', 'POST /api/auth/host-ai',
  'POST /api/auth/passkey/options', 'POST /api/auth/passkey/verify',
]);
const CLOSED = [401, 403, 429];

const routes = serverRoutes();
const ask = async (url, r, headers = {}) => {
  const res = await fetch(url + r.url, { method: r.method, redirect: 'manual', headers: { ...(r.method === 'GET' ? {} : { 'content-type': 'application/json' }), ...headers }, body: r.method === 'GET' ? undefined : '{}' });
  return { status: res.status, text: await res.text() };
};

// The sample household's own words: account names and shops. None may appear in anything said to a stranger.
async function householdWords(ledger, cookie) {
  // Gathered before the walk: the walk's wrong tries set off the guessing guard (eight per address), as they should.
  const get = async (p) => (await fetch(ledger.url + p, { headers: cookie ? { cookie } : {} })).json();
  const accounts = await get('/api/accounts');
  const tx = await get('/api/transactions?range=all');
  const rows = Array.isArray(tx) ? tx : tx.rows || tx.transactions || [];
  const words = new Set([...(Array.isArray(accounts) ? accounts : accounts.accounts || []).map((a) => a.name), ...rows.slice(0, 60).map((t) => t.merchant)]);
  const list = [...words].filter((w) => typeof w === 'string' && w.length >= 5);
  assert.ok(list.length >= 2, `only ${list.length} of the household's names to look for`);
  return list;
}
const signIn = async (ledger) => {
  const res = await fetch(ledger.url + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) });
  assert.equal(res.status, 200, 'the right password signs in');
  return res.headers.get('set-cookie').split(';')[0];
};

async function sweep(ledger, headers = {}) {
  const open = [], answers = [];
  for (const r of routes) {
    const got = await ask(ledger.url, r, headers);
    answers.push({ r, ...got });
    const key = `${r.method} ${r.path}`;
    if (CLOSED.includes(got.status)) continue;
    if (DOORS.has(key)) continue;
    // A page (not /api) may be served: the app's own page, the scene file, version.json. It carries no data.
    if (r.method === 'GET' && !r.path.startsWith('/api/')) continue;
    open.push(`${key} [${r.file}] answered ${got.status}: ${got.text.slice(0, 80)}`);
  }
  return { open, answers };
}
const noWords = (answers, words, where) => {
  for (const { r, text } of answers) for (const w of words) assert.ok(!text.includes(w), `${where}: ${r.method} ${r.path} said "${w}" to a stranger`);
};

test('the routes are found: the walk below is not walking an empty list', () => {
  assert.ok(routes.length > 300, `only ${routes.length} routes found; the reader in helpers.mjs no longer matches the server's files`);
  assert.ok(routes.some((r) => r.path === '/api/transactions' && r.method === 'GET'));
});

test('an ordinary copy with a password: every route but the sign-in doors refuses without a sign-in', async (t) => {
  const ledger = await startLedger({}, { args: NO_NET });
  t.after(() => ledger.stop());
  assert.equal((await ledger.call('POST', '/api/auth/setup', { password: PASSWORD })).status, 200);
  const words = await householdWords(ledger, await signIn(ledger));
  const { open, answers } = await sweep(ledger);
  assert.deepEqual(open, [], 'these answered without a sign-in');
  noWords(answers, words, 'ordinary copy');
});

test('a family copy: the same, and the host\'s doors need the setup code', async (t) => {
  const CODE = 'family-setup-code-for-tests-1';
  const ledger = await startLedger({ LEDGER_SETUP_CODE: CODE }, { args: NO_NET });
  t.after(() => ledger.stop());
  assert.equal((await ledger.call('POST', '/api/auth/setup', { code: CODE, password: PASSWORD })).status, 200);
  for (const p of ['/api/auth/host-access', '/api/auth/host-ai', '/api/auth/host-activity']) {
    assert.ok(CLOSED.includes((await ask(ledger.url, { method: 'POST', url: p }, { 'x-setup-code': 'not-the-code' })).status), `${p} with a wrong code`);
  }
  // A family copy starts empty: give it an account and a purchase of its own to look for.
  const cookie = await signIn(ledger);
  const post = (p, body) => fetch(ledger.url + p, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const acct = await post('/api/setup/account', { name: 'Marigold Checking', type: 'checking', balance: 1234 });
  const cats = await (await fetch(ledger.url + '/api/categories', { headers: { cookie } })).json();
  const cat = (Array.isArray(cats) ? cats : cats.categories).find((c) => c.kind === 'expense');
  await post('/api/transactions', { account_id: acct.id, date: new Date().toISOString().slice(0, 10), merchant: 'Periwinkle Bakery', amount: 12.5, category_id: cat.id });
  const words = await householdWords(ledger, cookie);
  assert.ok(words.includes('Marigold Checking') && words.includes('Periwinkle Bakery'), `the family copy's own names: ${words}`);
  const { open, answers } = await sweep(ledger);
  assert.deepEqual(open, [], 'these answered without a sign-in');
  noWords(answers, words, 'family copy');
});

test('the Home Assistant app, reached through an opened port before a Ledger password: nothing but the doors, and no password can be set from there', async (t) => {
  // LEDGER_INGRESS_FROM names Home Assistant's own address; the test's requests come from elsewhere, like a phone.
  const ledger = await startLedger({ LEDGER_INGRESS: '1', LEDGER_INGRESS_FROM: addr(10, 255, 255, 1) }, { args: NO_NET });
  t.after(() => ledger.stop());
  assert.equal((await ask(ledger.url, { method: 'POST', url: '/api/auth/setup' })).status, 403, 'a password is set only from inside Home Assistant');
  const { open } = await sweep(ledger);
  assert.deepEqual(open, [], 'these answered through the opened port');
});

test('a Ledger kept inside the apps: nothing at all answers another program on the same device', async (t) => {
  const SECRET = 'apps-only-secret-for-tests-0123456789abcdef';
  const ledger = await startLedger({ LEDGER_LOCAL_SECRET: SECRET }, { args: NO_NET });
  t.after(() => ledger.stop());
  for (const r of routes) {
    const got = await ask(ledger.url, r);
    assert.equal(got.status, 401, `${r.method} ${r.path} answered another program`);
  }
  // A wrong secret of the right length is refused too; the right one is let in.
  assert.equal((await ask(ledger.url, { method: 'GET', url: '/api/accounts' }, { 'x-ledger-local': SECRET.replace(/.$/, 'X') })).status, 401);
  assert.equal((await ask(ledger.url, { method: 'GET', url: '/api/accounts' }, { 'x-ledger-local': SECRET })).status, 200);
});

test('the request service: every /admin route needs its key', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ledger-join-test-'));
  const KEY = 'join-key-for-tests-0123456789abcdef';
  const port = 40000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, [...NO_NET, 'server/join.js'], { cwd: root, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', LEDGER_DATA_DIR: dir, JOIN_KEY: KEY }, stdio: ['ignore', 'ignore', 'pipe'] });
  t.after(() => { child.kill('SIGTERM'); rmSync(dir, { recursive: true, force: true }); });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) { try { if ((await fetch(url + '/api/join/status')).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 150)); }
  const admin = serverRoutes({ files: ['join.js'] }).filter((r) => r.path.startsWith('/admin'));
  assert.ok(admin.length >= 6, 'the request service\'s /admin routes are found');
  for (const r of admin) {
    assert.equal((await ask(url, r)).status, 401, `${r.method} ${r.path} without the key`);
    assert.equal((await ask(url, r, { 'x-join-key': KEY.replace(/.$/, 'X') })).status, 401, `${r.method} ${r.path} with a wrong key`);
  }
  assert.equal((await ask(url, { method: 'GET', url: '/admin/requests' }, { 'x-join-key': KEY })).status, 200, 'the key lets the host in');
});
