// The restore drill, kept (2026-12-08, from "Building Secure and Reliable Systems", chapter 9: a backup is only proven
// by restoring it). One Ledger, changed a little, makes its whole-Ledger file; a second, different Ledger brings it in
// through the same steps a person takes (send, password, "replace everything"); then every table of household data is
// compared row for row with the first. Undo must then give the second Ledger back exactly as it was. What is meant
// to differ is left out of the comparison and said so: sign-ins and this copy's own keys (they stay with the copy),
// and the bank connection (it never moves to another copy, so two copies can't share one).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const NOT_DATA = ['sessions', 'people', 'passkeys', 'glance_keys', 'tap_keys', 'tap_log', 'family', 'family_emails', 'active_days', 'fly_days', 'repo_days', 'feedback'];
const SETTINGS_STAY = /^(password_hash|reset_hash|reset_until|passkey_origins|copy_id|start_look|access_\w+|ai_host_off|cf_\w+|join_\w+|github_\w+|fly_\w+|export_\w+|simplefin_access|moved_to_app|restore_token)$/;

const OFF_AFTER_KEYS = new Set(['ai_via', 'ai_other_service', 'ai_other_model', 'ai_other_url', 'mail_on', 'vk_server', 'logos_off', 'update_check', 'alerts_on', 'prices_on']);
// Each table as one fingerprint: its rows in rowid order, every column, hashed. Settings without the ones that stay.
function fingerprint(dir) {
  const d = new DatabaseSync(path.join(dir, 'ledger.db'), { readOnly: true });
  try {
    const out = {};
    for (const { name } of d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
      // The list of database changes is this Ledger's own: a file brought in has every change run again on its rows.
      if (NOT_DATA.includes(name) || name === 'migrations') continue;
      let rows = d.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all();
      // What reaches out comes in switched off (server/wholeledger.js, OFF_AFTER): checked in tests/bringoff.test.mjs.
      if (name === 'settings') rows = rows.filter((r) => !SETTINGS_STAY.test(r.key) && !OFF_AFTER_KEYS.has(r.key)).sort((a, b) => (a.key < b.key ? -1 : 1));
      out[name] = `${rows.length}:${crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex').slice(0, 16)}`;
    }
    return out;
  } finally { d.close(); }
}

test('a whole-Ledger file brought into another Ledger gives back every row, and Undo gives back what was there', { timeout: 60000 }, async (t) => {
  const A = await startLedger();
  const B = await startLedger();
  t.after(async () => { await A.stop(); await B.stop(); });

  // Make A its own: a purchase typed in, a category's budget changed, a goal, the currency.
  const tx = (await A.call('GET', '/api/transactions?range=all')).body;
  const rows = Array.isArray(tx) ? tx : tx.rows || tx.transactions;
  const cats = (await A.call('GET', '/api/categories')).body;
  const cat = (Array.isArray(cats) ? cats : cats.categories).find((c) => c.kind === 'expense');
  assert.ok((await A.call('POST', '/api/transactions', { account_id: rows[0].account_id, date: rows[0].date, merchant: 'Restore Drill Bakery', amount: 7.25, category_id: cat.id })).status < 300);
  assert.equal((await A.call('PATCH', `/api/categories/${cat.id}`, { budget: 321 })).status, 200);
  assert.ok((await A.call('POST', '/api/goals', { name: 'Restore drill fund', target: 900 })).status < 300);
  assert.equal((await A.call('PUT', '/api/settings', { currency: 'CAD' })).status, 200);

  const made = await A.call('POST', '/api/export/ledger', { password: 'a long test password', connections: true });
  assert.equal(made.status, 200, made.text);
  const file = Buffer.from(await (await fetch(`${A.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
  await A.stop({ keep: true });
  const want = fingerprint(A.dir);
  assert.ok(Object.keys(want).length > 20, 'the household tables are compared');

  await B.call('POST', '/api/goals', { name: 'Only in B', target: 5 });
  const beforeB = fingerprint(B.dir);
  assert.notDeepEqual(beforeB, want, 'the two Ledgers differ before the drill');

  const post = (p, body, raw) => fetch(B.url + p, raw ? { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const sent = await post('/api/import/ledger', file, true);
  assert.equal(sent.status, 200); assert.equal(sent.body.locked, true);
  assert.equal((await post('/api/import/ledger/unlock', { token: sent.body.token, password: 'not it' })).status, 400, 'the wrong password opens nothing');
  const opened = await post('/api/import/ledger/unlock', { token: sent.body.token, password: 'a long test password' });
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  const applied = await post('/api/import/ledger/apply', { token: opened.body.token, confirm: 'replace everything' });
  assert.equal(applied.status, 200, JSON.stringify(applied.body));

  assert.deepEqual(fingerprint(B.dir), want, 'every table of household data matches the Ledger the file came from');
  const hasIndex = (dir) => { const d = new DatabaseSync(path.join(dir, 'ledger.db')); try { return !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'tx_cat'").get(); } finally { d.close(); } };
  assert.ok(hasIndex(B.dir), 'the category index (database change 6) is still there after a file is brought in');
  const names = ((await B.call('GET', '/api/goals')).body.goals || []).map((g) => g.name);
  assert.ok(names.includes('Restore drill fund') && !names.includes('Only in B'));

  assert.equal((await post('/api/import/ledger/undo', {})).status, 200);
  assert.deepEqual(fingerprint(B.dir), beforeB, 'Undo gives back exactly what was there');
  assert.ok(hasIndex(B.dir), 'and after Undo');
  assert.equal(B.errors().includes('Error'), false, B.errors().slice(-800));
});

// Audit packet I, point 8: a bring-in that fails partway must leave the file Undo goes back to exactly as it
// was. The copy of what is here is written beside it and put in its place only after the bring-in has committed.
test('a bring-in that fails keeps the file Undo goes back to', { timeout: 60000 }, async (t) => {
  const fs = await import('node:fs');
  const A = await startLedger();
  const B = await startLedger();
  t.after(async () => { await A.stop(); await B.stop(); });
  const post = (p, body, raw) => fetch(B.url + p, raw ? { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const fileOf = async () => {
    const made = await A.call('POST', '/api/export/ledger', {});
    assert.equal(made.status, 200, made.text);
    return Buffer.from(await (await fetch(`${A.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
  };
  const bring = async (buf) => {
    const sent = await post('/api/import/ledger', buf, true);
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    return post('/api/import/ledger/apply', { token: sent.body.token, confirm: 'replace everything' });
  };
  const aside = path.join(B.dir, 'ledger-before-restore.db');
  const hashOf = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

  await B.call('POST', '/api/goals', { name: 'Only in B', target: 5 });
  assert.equal((await bring(await fileOf())).status, 200, 'the first bring-in');
  const kept = hashOf(aside);

  // A file whose goals table lets a goal with no name in: this Ledger's own table refuses it, so the bring-in fails
  // after the copy of what is here has been made.
  const bad = await fileOf();
  const dir = fs.mkdtempSync(path.join((await import('node:os')).tmpdir(), 'ledger-bad-'));
  try {
    const f = path.join(dir, 'bad.db');
    fs.writeFileSync(f, bad);
    const d = new DatabaseSync(f);
    try {
      d.exec('DROP TABLE goals; CREATE TABLE goals (id INTEGER PRIMARY KEY, name TEXT, icon TEXT, target REAL, target_date TEXT, account_id INTEGER, saved REAL, created TEXT)');
      d.exec("INSERT INTO goals (id, name, target, created) VALUES (1, NULL, 10, '2026-01-01')");
    } finally { d.close(); }
    const failed = await bring(fs.readFileSync(f));
    assert.equal(failed.status, 400, 'the broken file is refused');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }

  assert.equal(hashOf(aside), kept, 'Undo still goes back to what was here before the first bring-in');
  assert.deepEqual(fs.readdirSync(B.dir).filter((n) => n.includes('before-restore') && n !== 'ledger-before-restore.db'), [], 'nothing half-written is left beside it');
  assert.equal((await post('/api/import/ledger/undo', {})).status, 200);
  const goals = (await B.call('GET', '/api/goals')).body;
  assert.ok(JSON.stringify(goals).includes('Only in B'), 'Undo gives back B as it was');
});

// Audit packet I, point d: a file unlocked with its password and never brought in doesn't outlive the Ledger
// that unlocked it. The next start clears what an earlier run of the same Ledger left in its temporary folders.
test('an unlocked file left waiting is cleared at the next start', { timeout: 60000 }, async (t) => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-tmpdir-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const A = await startLedger();
  let B = await startLedger({ TMPDIR: tmp });
  t.after(async () => { await A.stop(); await B.stop(); });
  const made = await A.call('POST', '/api/export/ledger', { password: 'a long test password' });
  const file = Buffer.from(await (await fetch(`${A.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
  const sent = await (await fetch(`${B.url}/api/import/ledger`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file })).json();
  const opened = await B.call('POST', '/api/import/ledger/unlock', { token: sent.token, password: 'a long test password' });
  assert.equal(opened.status, 200);
  const held = () => fs.readdirSync(tmp).filter((n) => n.startsWith('ledger-'));
  assert.equal(held().length, 1, 'the unlocked file waits in its own folder');
  await B.stop({ keep: true });
  B = await startLedger({ TMPDIR: tmp }, { dir: B.dir });
  assert.deepEqual(held(), [], 'gone at the next start');
});

// A gap in packet I's fix, closed: killed after a bring-in's COMMIT but before its Undo copy took its place,
// the next start must know which copy is the right one. The state is built by hand: the Ledger holds the new contents
// and the bring-in's token, the old Undo copy is still under the real name, and the right one waits as `.new-<token>`.
// At the next start that copy takes its place, and Undo goes back exactly one step. A copy whose token the Ledger
// doesn't hold (a bring-in that never committed) is removed and the Undo copy is left as it was.
test('killed between a bring-in\'s COMMIT and its rename, Undo still goes back exactly one step', { timeout: 60000 }, async (t) => {
  const fs = await import('node:fs');
  const A = await startLedger();
  let B = await startLedger();
  t.after(async () => { await A.stop(); await B.stop(); });
  const post = (L, p, body, raw) => fetch(L.url + p, raw ? { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
  const made = await A.call('POST', '/api/export/ledger', {});
  const file = Buffer.from(await (await fetch(`${A.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
  await B.call('POST', '/api/goals', { name: 'Only in B', target: 5 });
  const sent = await post(B, '/api/import/ledger', file, true);
  assert.equal((await post(B, '/api/import/ledger/apply', { token: sent.body.token, confirm: 'replace everything' })).status, 200, 'the first bring-in');
  await B.stop({ keep: true });

  const dbFile = path.join(B.dir, 'ledger.db'), aside = path.join(B.dir, 'ledger-before-restore.db');
  const hashOf = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const older = hashOf(aside);
  const d = new DatabaseSync(dbFile);
  try {
    // The second bring-in "committed": the right Undo copy is today's Ledger (A's contents), then the Ledger changes.
    d.exec(`VACUUM INTO '${aside}.new-a1b2c3d4e5f6a1b2c3d4e5f6'`);
    fs.writeFileSync(`${aside}.new-0f0e0d0c0b0a09080706050f`, 'left by a bring-in that never committed');
    d.exec("INSERT INTO goals (name, target, created) VALUES ('After the second bring-in', 7, '2027-01-01')");
    d.exec("INSERT OR REPLACE INTO settings (key, value) VALUES ('restore_token', 'a1b2c3d4e5f6a1b2c3d4e5f6')");
  } finally { d.close(); }
  const right = hashOf(`${aside}.new-a1b2c3d4e5f6a1b2c3d4e5f6`);

  B = await startLedger({}, { dir: B.dir });
  assert.deepEqual(fs.readdirSync(B.dir).filter((n) => n.includes('before-restore.db.new')), [], 'both waiting copies are settled at the start');
  assert.equal(hashOf(aside), right, 'the committed bring-in\'s copy took its place');
  assert.notEqual(right, older);
  assert.equal((await post(B, '/api/import/ledger/undo', {})).status, 200);
  const goals = JSON.stringify((await B.call('GET', '/api/goals')).body);
  assert.ok(!goals.includes('After the second bring-in'), 'Undo leaves the second bring-in');
  assert.ok(!goals.includes('Only in B'), 'and goes back one step, not two');
});

test('a start removes only waiting Undo copies by their exact name, never a note kept beside them', async (t) => {
  const fs = await import('node:fs');
  let L = await startLedger();
  await L.stop({ keep: true });
  const note = path.join(L.dir, 'ledger-before-restore.db.new-notes.txt');
  const stray = path.join(L.dir, 'ledger-before-restore.db.new-0123456789abcdef01234567');
  fs.writeFileSync(note, 'kept by hand');
  fs.writeFileSync(stray, 'left by a bring-in that never committed');
  L = await startLedger({}, { dir: L.dir });
  t.after(() => L.stop());
  assert.equal(fs.readFileSync(note, 'utf8'), 'kept by hand', 'the note stays');
  assert.equal(fs.existsSync(stray), false, 'a waiting copy whose bring-in never committed goes');
});
