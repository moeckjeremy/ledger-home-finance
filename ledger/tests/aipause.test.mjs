// After a bring-in from a file that had another AI on, every AI feature waits for the household (server/ai.js,
// aiPaused): the pause lasts across a restart, Undo goes back to what this copy had, a later bring-in decides afresh
// for the Ledger it brings, and only a deliberate choice in Settings ends it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const PASSWORD = 'a long test password';
const settingsOf = (dir) => { const d = new DatabaseSync(path.join(dir, 'ledger.db'), { readOnly: true }); try { return Object.fromEntries(d.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value])); } finally { d.close(); } };
const setIn = (dir, pairs) => { const d = new DatabaseSync(path.join(dir, 'ledger.db')); try { const put = d.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)'); for (const [k, v] of Object.entries(pairs)) put.run(k, v); } finally { d.close(); } };
// Another AI switched on, as a household's settings hold it (a model on its own computer, at a made-up address).
const otherOn = (model) => ({ ai_via: 'other', ai_other_service: 'own', ai_other_model: model, ai_other_url: 'http://127.0.0.1:9/v1' });

const post = (L, p, body, raw) => fetch(L.url + p, raw ? { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  .then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
async function fileOf(L) {
  const made = await L.call('POST', '/api/export/ledger', { password: PASSWORD, connections: false });
  assert.equal(made.status, 200, made.text);
  return Buffer.from(await (await fetch(`${L.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
}
async function bringIn(L, file) {
  const sent = await post(L, '/api/import/ledger', file, true);
  const opened = await post(L, '/api/import/ledger/unlock', { token: sent.body.token, password: PASSWORD });
  const applied = await post(L, '/api/import/ledger/apply', { token: opened.body.token, confirm: 'replace everything' });
  assert.equal(applied.status, 200, JSON.stringify(applied.body));
}
const undo = async (L) => assert.equal((await post(L, '/api/import/ledger/undo', {})).status, 200);
const ai = async (L) => { const s = (await L.call('GET', '/api/ai')).body; return { source: s.source, paused: s.paused }; };

// A file whose Ledger had another AI on, and a plain one whose Ledger had none.
async function files(t) {
  const withOther = await startLedger(), plain = await startLedger();
  t.after(async () => { await withOther.stop(); await plain.stop(); });
  setIn(withOther.dir, otherOn('their-model'));
  return { other: await fileOf(withOther), plain: await fileOf(plain) };
}

test('the pause lasts across a restart, and Undo goes back to the other AI this copy had on', { timeout: 120000 }, async (t) => {
  const f = await files(t);
  let B = await startLedger();
  t.after(async () => { await B.stop(); });
  setIn(B.dir, { anthropic_api_key: 'own-ai-key-not-real', ...otherOn('own-model') });
  await bringIn(B, f.other);
  assert.deepEqual(await ai(B), { source: '', paused: true });
  const dir = B.dir;
  await B.stop({ keep: true });
  B = await startLedger({}, { dir });
  assert.deepEqual(await ai(B), { source: '', paused: true }, 'still paused after a restart');
  await undo(B);
  const s = settingsOf(B.dir);
  assert.equal(s.ai_paused || '', '', 'Undo takes away a pause the bring-in set');
  assert.deepEqual([s.ai_via, s.ai_other_model], ['other', 'own-model'], 'and this copy\'s own other AI is on again');
});

test('a later bring-in decides afresh for the Ledger it brings; Undo puts back a pause that was there before', { timeout: 120000 }, async (t) => {
  const f = await files(t);
  const B = await startLedger();
  t.after(async () => { await B.stop(); });
  setIn(B.dir, { anthropic_api_key: 'own-ai-key-not-real' });
  await bringIn(B, f.other);
  assert.deepEqual(await ai(B), { source: '', paused: true });
  // A file whose Ledger had no other AI: nothing of the paused Ledger is left, so nothing is paused.
  await bringIn(B, f.plain);
  assert.deepEqual(await ai(B), { source: 'own', paused: false }, 'a plain file ends the pause');
  await undo(B);
  assert.deepEqual(await ai(B), { source: '', paused: true }, 'Undo goes back to the paused Ledger');
  await bringIn(B, f.plain);
  await bringIn(B, f.other);
  assert.deepEqual(await ai(B), { source: '', paused: true }, 'a file with another AI pauses again');
});

test('choosing another AI that answers ends the pause; one that doesn\'t answer leaves it', { timeout: 60000 }, async (t) => {
  const KEY = 'test-key-123';
  const s = createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.headers.authorization !== `Bearer ${KEY}`) { res.statusCode = 401; return res.end(JSON.stringify({ error: { message: 'Incorrect API key provided' } })); }
      if (req.url === '/v1/chat/completions') return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'ready' } }], usage: { prompt_tokens: 5, completion_tokens: 1 } }));
      res.statusCode = 404; res.end('{}');
    });
  });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => s.close(ok)));
  const url = `http://127.0.0.1:${s.address().port}/v1`;
  const L = await startLedger();
  t.after(async () => { await L.stop(); });
  setIn(L.dir, { anthropic_api_key: 'own-ai-key-not-real', ai_paused: '1' });
  assert.equal((await L.call('PUT', '/api/ai/other', { service: 'own', url, key: 'not-it', model: 'model-a' })).status, 502);
  assert.equal((await ai(L)).paused, true, 'a choice that fails its check changes nothing');
  assert.equal((await L.call('PUT', '/api/ai/other', { service: 'own', url, key: KEY, model: 'model-a' })).status, 200);
  assert.equal((await ai(L)).paused, false);
  assert.equal(settingsOf(L.dir).ai_via, 'other');
});

test('choosing Home Assistant\'s AI, or saving an Anthropic key, ends the pause; Home Assistant\'s AI that doesn\'t answer leaves it', { timeout: 60000 }, async (t) => {
  let answers = false;
  const s = createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.method === 'GET' && req.url === '/states') return res.end(JSON.stringify([{ entity_id: 'ai_task.sample_ai', state: 'unknown', attributes: { friendly_name: 'Sample AI' } }]));
      if (req.method === 'POST' && req.url.startsWith('/services/ai_task/generate_data')) {
        if (!answers) { res.statusCode = 500; return res.end(JSON.stringify({ message: 'The AI Task failed' })); }
        return res.end(JSON.stringify({ service_response: { data: 'ready' } }));
      }
      res.statusCode = 404; res.end('{}');
    });
  });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => s.close(ok)));
  const L = await startLedger({ LEDGER_HA_URL: `http://127.0.0.1:${s.address().port}`, LEDGER_HA_TOKEN: 'made-up-ha-token' });
  t.after(async () => { await L.stop(); });
  setIn(L.dir, { ai_paused: '1' });
  assert.equal((await L.call('PUT', '/api/ai/ha', { entity: 'ai_task.sample_ai' })).status, 502);
  assert.equal((await ai(L)).paused, true, 'Home Assistant\'s AI that fails its check changes nothing');
  answers = true;
  assert.equal((await L.call('PUT', '/api/ai/ha', { entity: 'ai_task.sample_ai' })).status, 200);
  assert.equal((await ai(L)).paused, false, 'Home Assistant\'s AI chosen');
  setIn(L.dir, { ai_paused: '1' });
  assert.equal((await L.call('POST', '/api/recap/settings', { key: `sk-ant-made-up-${'x'.repeat(24)}` })).status, 200);
  assert.deepEqual(await ai(L), { source: 'own', paused: false }, 'an Anthropic key saved');
});

// Switching on the included AI ends a pause for the included AI only: a key of the household's own (perhaps one that
// came in with the file) stays waiting until they choose it, by "Use Claude with my key" or by saving a key.
test('the included AI switch starts only the included AI; the household\'s own key waits for its own choice', async (t) => {
  const L = await startLedger({ LEDGER_AI_KEY: 'included-key-not-real' });
  t.after(async () => { await L.stop(); });
  const full = async () => (await L.call('GET', '/api/ai')).body;
  setIn(L.dir, { anthropic_api_key: 'own-ai-key-not-real', ai_paused: '1', ai_included: '0' });
  assert.deepEqual(await ai(L), { source: '', paused: true });
  assert.equal((await L.call('PUT', '/api/ai/included', { on: true })).status, 200);
  assert.deepEqual(await ai(L), { source: 'included', paused: false }, 'the included AI runs, not the saved key');
  assert.equal((await full()).ownWaits, true, 'and the page is told the saved key is waiting');
  assert.equal((await L.call('PUT', '/api/ai/included', { on: false })).status, 200);
  assert.equal((await ai(L)).source, '', 'switched off again: no AI, the saved key still waiting');
  assert.equal((await L.call('POST', '/api/ai/resume', {})).status, 200);
  assert.deepEqual(await ai(L), { source: 'own', paused: false }, '"Use Claude with my key" starts it');
  assert.equal((await full()).ownWaits, false);
  // Saving a key is a choice too.
  setIn(L.dir, { ai_paused: '1' });
  assert.equal((await L.call('PUT', '/api/ai/included', { on: true })).status, 200);
  assert.equal((await ai(L)).source, 'included');
  assert.equal((await L.call('POST', '/api/recap/settings', { key: `sk-ant-made-up-${'y'.repeat(24)}` })).status, 200);
  assert.deepEqual(await ai(L), { source: 'own', paused: false }, 'a key saved starts it');
  // Without a pause, the included switch changes nothing about a key in use.
  assert.equal((await L.call('PUT', '/api/ai/included', { on: true })).status, 200);
  assert.equal((await ai(L)).source, 'own');
});

// A key that arrives inside a brought-in file, even one of this same Ledger, is never the household choosing it.
test('a key brought in with a file does not end the wait for the household\'s own key', { timeout: 90000 }, async (t) => {
  const L = await startLedger({ LEDGER_AI_KEY: 'included-key-not-real' });
  t.after(async () => { await L.stop(); });
  setIn(L.dir, { anthropic_api_key: 'own-ai-key-not-real', ai_paused: '1', ai_included: '0' });
  assert.equal((await L.call('PUT', '/api/ai/included', { on: true })).status, 200);
  assert.equal((await ai(L)).source, 'included');
  setIn(L.dir, { anthropic_api_key: 'key-in-the-file-not-real' });
  const made = await L.call('POST', '/api/export/ledger', { password: PASSWORD, connections: true });
  const file = Buffer.from(await (await fetch(`${L.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
  setIn(L.dir, { anthropic_api_key: 'own-ai-key-not-real' });
  await bringIn(L, file);
  assert.equal(settingsOf(L.dir).anthropic_api_key, 'key-in-the-file-not-real', 'this same Ledger\'s file brings its key');
  assert.equal((await ai(L)).source, 'included', 'and the key still waits for the household');
  await undo(L);
  assert.equal((await ai(L)).source, 'included', 'Undo does not end the wait either');
});

// After a bring-in, choosing the included AI never starts the household's own key: not then, not after a restart.
// Choosing the key itself still starts it (the control).
test('a pause from a bring-in, the included AI chosen: the own key still waits after a restart', { timeout: 120000 }, async (t) => {
  const f = await files(t);
  let B = await startLedger({ LEDGER_AI_KEY: 'included-key-not-real' });
  t.after(async () => { await B.stop(); });
  setIn(B.dir, { anthropic_api_key: 'own-ai-key-not-real', ai_included: '0' });
  await bringIn(B, f.other);
  setIn(B.dir, { anthropic_api_key: 'own-ai-key-not-real' });
  assert.deepEqual(await ai(B), { source: '', paused: true }, 'paused by the bring-in, with both available');
  assert.equal((await B.call('PUT', '/api/ai/included', { on: true })).status, 200);
  assert.deepEqual(await ai(B), { source: 'included', paused: false }, 'the included AI chosen');
  const dir = B.dir;
  await B.stop({ keep: true });
  B = await startLedger({ LEDGER_AI_KEY: 'included-key-not-real' }, { dir });
  assert.equal((await ai(B)).source, 'included', 'after a restart: still the included AI, not the own key');
  assert.equal((await B.call('GET', '/api/ai')).body.ownWaits, true, 'and the own key is still waiting');
  assert.equal((await B.call('POST', '/api/ai/resume', {})).status, 200);
  assert.equal((await ai(B)).source, 'own', 'the own key starts when it is chosen');
});
