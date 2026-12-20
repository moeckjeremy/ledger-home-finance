// A Ledger brought in from a file arrives with everything that reaches out switched off, and without the household's
// own addresses: a file is only data, and a made-up one could otherwise send this copy's figures to an AI or address
// of its choosing, or point it at a machine on the network this copy runs in. The answer names what was turned off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const settingsOf = (dir) => { const d = new DatabaseSync(path.join(dir, 'ledger.db'), { readOnly: true }); try { return Object.fromEntries(d.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value])); } finally { d.close(); } };

test('what reaches out comes in off, and the household is told which', { timeout: 90000 }, async (t) => {
  const A = await startLedger();
  const B = await startLedger();
  t.after(async () => { await A.stop(); await B.stop(); });
  const d = new DatabaseSync(path.join(A.dir, 'ledger.db'));
  const put = d.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries({ ai_via: 'other', ai_other_service: 'ollama', ai_other_model: 'made-up-model', ai_other_url: 'http://192.0.2.7:11434', mail_on: '1', mail_user: 'sample@example.com', vk_server: 'https://dav.example.com', logos_off: '0', update_check: '1' })) put.run(k, v);
  d.exec("INSERT OR REPLACE INTO gig_pay (gig, mode, cal, ics) VALUES (0, 'sessions', 'ics', 'https://calendar.example.com/private-made-up.ics')");
  // Alerts have a switch of their own, and their address is the file's; prices and a home's monthly value send too.
  for (const [k, v] of Object.entries({ alerts_on: '1', mail_to: 'someone-else@example.com', prices_on: '1' })) put.run(k, v);
  d.exec("INSERT INTO accounts (name, institution, type, balance, address, value_auto) VALUES ('Sample House', '', 'property', 250000, '1 Example Street, Sampletown', 1)");
  d.close();
  // This copy's own: where its email goes, and a Claude key the features would otherwise fall back to.
  const b0 = new DatabaseSync(path.join(B.dir, 'ledger.db'));
  for (const [k, v] of Object.entries({ mail_to: 'own@example.com', anthropic_api_key: 'own-ai-key-not-real' })) b0.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(k, v);
  b0.close();
  // With its connections, so the model's address and the calendar's private link are in the file and the bring-in
  // itself must leave them out.
  const made = await A.call('POST', '/api/export/ledger', { password: 'a long test password', connections: true });
  assert.equal(made.status, 200, made.text);
  const file = Buffer.from(await (await fetch(`${A.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
  const post = (p, body, raw) => fetch(B.url + p, raw ? { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const sent = await post('/api/import/ledger', file, true);
  const opened = await post('/api/import/ledger/unlock', { token: sent.body.token, password: 'a long test password' });
  const applied = await post('/api/import/ledger/apply', { token: opened.body.token, confirm: 'replace everything' });
  assert.equal(applied.status, 200, JSON.stringify(applied.body));
  const s = settingsOf(B.dir);
  assert.deepEqual([s.ai_via, s.ai_other_service, s.ai_other_url, s.mail_on, s.vk_server, s.logos_off, s.update_check, s.alerts_on, s.prices_on], ['', '', '', '', '', '1', '0', '0', '0']);
  assert.equal(s.mail_user, undefined, 'the address email is sent from stays with this copy\'s password, never the file\'s');
  assert.equal(s.mail_to, 'own@example.com', 'another Ledger\'s file never sets where this copy\'s email goes');
  // The file had another AI on: with it off, the features must not move to this copy's Claude key unasked.
  assert.equal(s.ai_paused, '1');
  const ai = (await B.call('GET', '/api/ai')).body;
  assert.deepEqual([ai.source, ai.paused, ai.resumes], ['', true, 'own'], 'no AI runs while paused, though this copy holds a key, and the button can name that key');
  const back = (await B.call('POST', '/api/ai/resume', {})).body;
  assert.deepEqual([back.source, back.paused], ['own', false], '"Turn AI back on" brings this copy\'s own AI back');
  const g = new DatabaseSync(path.join(B.dir, 'ledger.db'), { readOnly: true });
  try {
    assert.deepEqual({ ...g.prepare('SELECT cal, ics FROM gig_pay WHERE gig = 0').get() }, { cal: '', ics: '' }, 'a calendar\'s private link never comes in');
    assert.equal(g.prepare("SELECT value_auto FROM accounts WHERE name = 'Sample House'").get().value_auto, 0, 'a home\'s monthly value is off');
  } finally { g.close(); }
  const off = JSON.stringify(applied.body);
  for (const what of ['another AI', 'the email summary', 'the class calendar', 'logos', 'the update check', 'side gig calendars', 'email alerts', 'price look-ups on Investments', 'monthly home values on Accounts']) assert.ok(off.includes(what), `told: ${what}`);
});

test('saved keys come in only from a file of this same Ledger; a file from elsewhere leaves this one\'s own keys as they were', { timeout: 120000 }, async (t) => {
  const A = await startLedger();
  const B = await startLedger();
  t.after(async () => { await A.stop(); await B.stop(); });
  const setIn = (dir, pairs) => { const d = new DatabaseSync(path.join(dir, 'ledger.db')); try { const put = d.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)'); for (const [k, v] of Object.entries(pairs)) put.run(k, v); } finally { d.close(); } };
  setIn(A.dir, { anthropic_api_key: 'file-ai-key-not-real', logodev_key: 'file-logo-key-not-real', rentcast_key: 'file-rent-key-not-real', mail_password: 'file-mail-not-real' });
  setIn(B.dir, { anthropic_api_key: 'own-ai-key-not-real', logodev_key: 'own-logo-key-not-real', rentcast_key: 'own-rent-key-not-real', mail_password: 'own-mail-not-real', mail_to: 'own-b@example.com' });
  setIn(A.dir, { mail_to: 'file@example.com' });
  const exported = async (connections) => {
    const made = await A.call('POST', '/api/export/ledger', { password: 'a long test password', connections });
    assert.equal(made.status, 200, made.text);
    return Buffer.from(await (await fetch(`${A.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
  };
  const withKeys = await exported(true), withoutKeys = await exported(false);
  // After the backups were made, this Ledger's keys change.
  const later = { anthropic_api_key: 'later-ai-key-not-real', logodev_key: 'later-logo-key-not-real', rentcast_key: 'later-rent-key-not-real', mail_password: 'later-mail-not-real', mail_to: 'later@example.com' };
  setIn(A.dir, later);
  const bringTo = async (L, file) => {
    const post = (p, body, raw) => fetch(L.url + p, raw ? { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
    const sent = await post('/api/import/ledger', file, true);
    const opened = await post('/api/import/ledger/unlock', { token: sent.body.token, password: 'a long test password' });
    const applied = await post('/api/import/ledger/apply', { token: opened.body.token, confirm: 'replace everything' });
    assert.equal(applied.status, 200, JSON.stringify(applied.body));
    return settingsOf(L.dir);
  };
  const keys = (x) => [x.anthropic_api_key, x.logodev_key, x.rentcast_key, x.mail_password];
  const b = await bringTo(B, withKeys);
  assert.deepEqual(keys(b), ['own-ai-key-not-real', 'own-logo-key-not-real', 'own-rent-key-not-real', 'own-mail-not-real'],
    'another Ledger\'s file brings no keys; this copy\'s own keys all stay');
  assert.equal(b.mail_to, 'own-b@example.com', 'nor where this copy\'s email goes');
  assert.deepEqual(keys(await bringTo(A, withoutKeys)), keys(later),
    'a backup of this same Ledger made without its connections leaves this copy\'s keys as they are');
  const a = await bringTo(A, withKeys);
  assert.deepEqual(keys(a), ['file-ai-key-not-real', 'file-logo-key-not-real', 'file-rent-key-not-real', 'file-mail-not-real'],
    'a backup of this same Ledger made with its connections brings back the keys it held');
  assert.equal(a.mail_to, 'file@example.com', 'and a backup of this same Ledger brings back where its email went');
});

// A file from another Ledger leaves this copy's email sign-in whole: the address it sends from stays with its password
// (never this copy's password with the file's address), and Undo puts back the pair it had.
test('another Ledger\'s file keeps this copy\'s email address and password together; Undo puts the pair back', { timeout: 120000 }, async (t) => {
  const A = await startLedger(), B = await startLedger();
  t.after(async () => { await A.stop(); await B.stop(); });
  const setIn = (dir, pairs) => { const d = new DatabaseSync(path.join(dir, 'ledger.db')); try { const put = d.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)'); for (const [k, v] of Object.entries(pairs)) put.run(k, v); } finally { d.close(); } };
  setIn(A.dir, { mail_user: 'file-sender@example.com', mail_password: 'file-mail-not-real', mail_your_name: 'File Name' });
  setIn(B.dir, { mail_user: 'own-sender@example.com', mail_password: 'own-mail-not-real', mail_your_name: 'Own Name' });
  const made = await A.call('POST', '/api/export/ledger', { password: 'a long test password', connections: true });
  const file = Buffer.from(await (await fetch(`${A.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
  const post = (p, body, raw) => fetch(B.url + p, raw ? { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const sent = await post('/api/import/ledger', file, true);
  const opened = await post('/api/import/ledger/unlock', { token: sent.body.token, password: 'a long test password' });
  assert.equal((await post('/api/import/ledger/apply', { token: opened.body.token, confirm: 'replace everything' })).status, 200);
  const pair = (s) => [s.mail_user, s.mail_password, s.mail_your_name];
  assert.deepEqual(pair(settingsOf(B.dir)), ['own-sender@example.com', 'own-mail-not-real', 'Own Name'], 'this copy\'s sign-in stays whole');
  // Changed after the bring-in, then undone: back to the pair this copy had before the bring-in.
  setIn(B.dir, { mail_user: 'changed-sender@example.com', mail_password: 'changed-mail-not-real', mail_your_name: 'Changed Name' });
  assert.equal((await post('/api/import/ledger/undo', {})).status, 200);
  assert.deepEqual(pair(settingsOf(B.dir)), ['own-sender@example.com', 'own-mail-not-real', 'Own Name'], 'Undo puts back the pair it had');
});
