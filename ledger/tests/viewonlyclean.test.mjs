// A view-only copy (a device that shows a Ledger kept on another) holds nothing that would let it act for the household.
// Every setting that keeps a key, a password, a token or a private address is given a marked made-up value, a gig gets
// a private calendar link, a phone's tap key and a widget key are made; the Ledger is then opened view-only, and no
// table in its database may still hold a marked value, nor a sign-in, a tap key or a widget key. The settings come
// from the lists the code itself keeps (what a whole-Ledger file leaves out as "connections", what the key-leak test
// marks), so a secret added to one of them and forgotten in the view-only copy fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { startLedger } from './helpers.mjs';
import { sample, dbRun, dump } from './overlaphelp.mjs';

const listIn = (file, name) => {
  const m = new RegExp(`const ${name} = \\[([^\\]]+)\\]`).exec(fs.readFileSync(new URL(file, import.meta.url), 'utf8'));
  assert.ok(m, `${name} in ${file}`);
  return [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
};

test('a view-only copy keeps no key, password, token or private address anywhere in its database', { timeout: 90000 }, async (t) => {
  const MARK = 'zq-marked-secret-';
  const keys = [...new Set([...listIn('../server/wholeledger.js', 'CONNECTIONS'), ...listIn('./keyleak.test.mjs', 'KEPT_SECRETS'), 'gig_ics', 'vk_user', 'vk_server', 'password_hash', 'reset_hash'])];
  assert.ok(keys.length >= 12, 'the lists were read');
  const L = await sample(t);
  let dir;
  await L.restart((d) => {
    dir = d;
    dbRun({ dir: d }, (db) => {
      const put = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
      for (const k of keys) put.run(k, MARK + k);
      try { db.prepare("INSERT OR REPLACE INTO gig_pay (gig, mode, cal, ics) VALUES (0, 'calendar', 'ics', ?)").run(`https://example.com/${MARK}calendar.ics`); } catch { /* a sample without that table */ }
    });
  });
  // A phone's tap key and a widget key, made the ordinary way.
  await L.call('POST', '/api/taps', { name: 'A phone' });
  await L.call('POST', '/api/glance/keys', { name: 'A widget' });
  const before = JSON.stringify(dump({ dir }));
  assert.ok(before.includes(MARK), 'the marked values are in the Ledger before');

  // The same Ledger opened as a view-only copy, while the sample is stopped.
  let V;
  await L.restart(async (d) => {
    V = await startLedger({ LEDGER_VIEW_ONLY: '1', LEDGER_LOCAL_SECRET: crypto.randomBytes(24).toString('hex') }, { dir: d });
    await V.stop({ keep: true });
  });
  const after = dump({ dir });
  for (const [table, rows] of Object.entries(after)) {
    const text = JSON.stringify(rows);
    assert.ok(!text.includes(MARK), `nothing marked is left in ${table}: ${(text.match(new RegExp(MARK + '[a-z_.]+', 'g')) || []).join(', ')}`);
  }
  assert.equal((after.tap_keys || []).length, 0, 'no tap key');
  assert.equal((after.glance_keys || []).length, 0, 'no widget key');
  assert.equal(dbRun({ dir }, (db) => db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n), 0, 'no sign-in');
});
