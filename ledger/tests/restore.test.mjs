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
const SETTINGS_STAY = /^(password_hash|reset_hash|reset_until|passkey_origins|copy_id|start_look|access_\w+|ai_host_off|cf_\w+|join_\w+|github_\w+|fly_\w+|export_\w+|simplefin_access|moved_to_app)$/;

// Each table as one fingerprint: its rows in rowid order, every column, hashed. Settings without the ones that stay.
function fingerprint(dir) {
  const d = new DatabaseSync(path.join(dir, 'ledger.db'), { readOnly: true });
  try {
    const out = {};
    for (const { name } of d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
      if (NOT_DATA.includes(name)) continue;
      let rows = d.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all();
      if (name === 'settings') rows = rows.filter((r) => !SETTINGS_STAY.test(r.key)).sort((a, b) => (a.key < b.key ? -1 : 1));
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
  const names = ((await B.call('GET', '/api/goals')).body.goals || []).map((g) => g.name);
  assert.ok(names.includes('Restore drill fund') && !names.includes('Only in B'));

  assert.equal((await post('/api/import/ledger/undo', {})).status, 200);
  assert.deepEqual(fingerprint(B.dir), beforeB, 'Undo gives back exactly what was there');
  assert.equal(B.errors().includes('Error'), false, B.errors().slice(-800));
});
