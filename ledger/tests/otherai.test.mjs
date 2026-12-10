// Any AI a household chooses, on a key of its own (server/otherai.js, 2026-12-06, the owner: "Not just grok, but any
// ai"). The service is a stand-in on this machine speaking the common chat-completions format, so nothing here
// reaches the internet. Checked: it is proven to answer before it is used, a refusal leaves everything as it was, the
// key never reaches the page, the CFO and the recap go through it and drop Claude's name, the key is never carried
// along a redirect, and an address of the household's own is refused on a copy someone else hosts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { startLedger } from './helpers.mjs';
// Home-network and Tailscale addresses are written in parts (addr(10, 0, 0, 1)) so the public copy's scan
// (scripts/publish.sh), which refuses any such address in a file, stays strict; none is a real household's.
const addr = (...parts) => parts.join('.');

const KEY = 'test-key-123';

async function standIn(t, { reply = 'ready' } = {}) {
  const seen = [];
  const s = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ path: req.url, auth: req.headers.authorization || '', body: body ? JSON.parse(body) : null });
      res.setHeader('content-type', 'application/json');
      if (req.url === '/v1/moved/chat/completions') { res.statusCode = 307; res.setHeader('location', `http://127.0.0.1:${s.address().port}/v1/chat/completions`); return res.end('{}'); }
      if (req.headers.authorization !== `Bearer ${KEY}`) { res.statusCode = 401; return res.end(JSON.stringify({ error: { message: 'Incorrect API key provided' } })); }
      if (req.url === '/v1/models') return res.end(JSON.stringify({ object: 'list', data: [{ id: 'model-b' }, { id: 'model-a' }] }));
      if (req.url === '/v1/chat/completions') {
        const asked = JSON.parse(body).messages[0].content;
        const text = /single word: ready/.test(asked) ? 'ready' : typeof reply === 'function' ? reply(asked) : reply;
        return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: `<think>hmm</think>${text}` } }], usage: { prompt_tokens: 50, completion_tokens: 5 } }));
      }
      res.statusCode = 404; res.end(JSON.stringify({ error: { message: 'no such thing' } }));
    });
  });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => s.close(ok)));
  return { url: `http://127.0.0.1:${s.address().port}/v1`, seen };
}

test('a model on the household\'s own computer: listed, proven, used by the CFO and the recap, and Claude\'s name dropped', async (t) => {
  const ai = await standIn(t, { reply: (asked) => (/Their question:/.test(asked) ? 'You have three bills due.' : 'A calm month so far.') });
  const L = await startLedger();
  t.after(() => L.stop());

  const before = (await L.call('GET', '/api/cfo')).body;
  assert.equal(before.ready, false); assert.equal(before.claude, true);

  const models = await L.call('POST', '/api/ai/other/models', { service: 'own', url: ai.url, key: KEY });
  assert.equal(models.status, 200, models.text);
  assert.deepEqual(models.body.models, ['model-a', 'model-b']);
  assert.equal(models.body.suggested, 'model-a', 'a model is chosen first, so Check and use works without a choice');

  const wrong = await L.call('PUT', '/api/ai/other', { service: 'own', url: ai.url, key: 'not-it', model: 'model-a' });
  assert.equal(wrong.status, 502);
  assert.match(wrong.body.error, /didn't accept that key/);
  assert.equal((await L.call('GET', '/api/ai/other')).body.on, false, 'a refused key leaves it off');

  const on = await L.call('PUT', '/api/ai/other', { service: 'own', url: `${ai.url}/`, key: KEY, model: 'model-a' });
  assert.equal(on.status, 200, on.text);
  assert.equal(on.body.on, true); assert.equal(on.body.hasKey, true); assert.equal(on.body.name, 'your AI');
  assert.equal(on.body.url, ai.url, 'the address is kept without its trailing slash');
  assert.ok(!JSON.stringify(on.body).includes(KEY), 'the key never goes back to the page');
  assert.ok(!(await L.call('GET', '/api/ai/other')).text.includes(KEY));
  assert.ok(!(await L.call('GET', '/api/settings')).text.includes(KEY));
  assert.equal(ai.seen.at(-1).auth, `Bearer ${KEY}`);
  assert.equal(ai.seen.at(-1).body.model, 'model-a');

  const cfo = (await L.call('GET', '/api/cfo')).body;
  assert.deepEqual([cfo.ready, cfo.plain, cfo.via, cfo.claude, cfo.aiName, cfo.to], [true, true, 'other', false, 'your AI', 'the AI on your own computer']);
  const asked = await L.call('POST', '/api/cfo/ask', { question: 'What bills are due?' });
  assert.equal(asked.status, 200, asked.text);
  assert.equal(asked.body.reply, 'You have three bills due.', 'thinking marks are taken out');
  assert.match(ai.seen.at(-1).body.messages[0].content, /What bills are due\?/);
  assert.match(ai.seen.at(-1).body.messages[0].content, /Do not tell them what to claim or deduct on their taxes/, 'the no-advice rule goes to every AI');

  const recap = await L.call('POST', `/api/recap/refresh?month=${new Date().toISOString().slice(0, 7)}`);
  assert.equal(recap.status, 200, recap.text);
  assert.equal(recap.body.source, 'other', recap.body.error);
  assert.equal(recap.body.by, 'your AI');
  assert.equal(recap.body.text, 'A calm month so far.');

  // Names are hidden from every AI: none of the household's real names went to the service.
  const real = (await L.call('GET', '/api/ai/names')).body.swaps.flatMap((s) => s.names).filter((n) => String(n).length > 2);
  assert.ok(real.length > 0, 'the sample household has names to hide');
  // Only the household's part of each request: the app's own help text (which mentions Apple's Wallet app) is not theirs.
  const theirs = ai.seen.map((r) => String(r.body?.messages?.[0]?.content || '')).map((c) => c.split(/The household's figures:|Today's figures:/)[1] || '');
  assert.ok(theirs.some((c) => c.length > 100), 'figures were sent, so the check means something');
  const sentText = theirs.join('\n');
  // A label can start with the kind of thing it replaced ("Car loan 6" stands for an account named "Car loan").
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const n of real) { const m = sentText.match(new RegExp(`${esc(n)}(?! \\d)`)); assert.ok(!m, `not sent: ${n} … ${m ? sentText.slice(Math.max(0, m.index - 120), m.index + 60) : ''}`); }
  const log = (await L.call('GET', '/api/ai/sent')).body.log;
  assert.ok(log.some((r) => r.to === 'your own AI' && /question/.test(r.sent)), 'each request is noted in What has been sent');

  const off = await L.call('PUT', '/api/ai/other', { on: false });
  assert.equal(off.body.on, false); assert.equal(off.body.hasKey, false, 'stopping forgets the key');
  assert.equal((await L.call('GET', '/api/cfo')).body.ready, false);
});

test('a known service is named on screen, and a key is never followed along a redirect', async (t) => {
  const ai = await standIn(t);
  const L = await startLedger();
  t.after(() => L.stop());
  // The known services' addresses are fixed in the code, so a redirect is tried through an own address instead.
  const moved = await L.call('PUT', '/api/ai/other', { service: 'own', url: `${ai.url}/moved`, key: KEY, model: 'model-a' });
  assert.equal(moved.status, 502);
  assert.equal(ai.seen.filter((r) => r.path === '/v1/chat/completions').length, 0, 'nothing arrived at the redirected address');
  for (const bad of [{ service: 'nobody' }, { service: 'own', url: 'ftp://x', model: 'm' }, { service: 'own', url: 'http://u:p@x', model: 'm' }, { service: 'xai', model: 'grok' }, { service: 'xai', key: 'has space', model: 'grok' }, { service: 'own', url: ai.url, key: KEY }]) {
    assert.equal((await L.call('PUT', '/api/ai/other', bad)).status, 400, JSON.stringify(bad));
  }
  const list = (await L.call('GET', '/api/ai/other')).body.services.map((s) => s.name);
  assert.ok(list.includes('Grok') && list.includes('ChatGPT') && list.includes('Gemini') && list.includes('A model on your own computer'));
});

test('on a copy someone else hosts, an address of the household\'s own is refused', async (t) => {
  const dir = mkdtempSync(`${tmpdir()}/ledger-test-`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.LEDGER_DATA_DIR = dir;
  const { otherModels, otherStatus, ownAddress } = await import('../server/otherai.js');
  assert.equal(ownAddress('localhost:11434/v1/'), 'http://localhost:11434/v1');
  assert.equal(ownAddress('file:///etc/passwd'), null);
  process.env.LEDGER_SETUP_CODE = 'test-code';
  try {
    await assert.rejects(otherModels({ service: 'own', url: `http://${addr(192, 168, 0, 5)}:11434/v1` }), /someone else runs for you/);
    assert.ok(!otherStatus().services.some((s) => s.id === 'own'), 'not offered there');
  } finally { delete process.env.LEDGER_SETUP_CODE; }
});

test('each service\'s everyday model is suggested first, and models that can\'t chat are left out', async (t) => {
  const dir = mkdtempSync(`${tmpdir()}/ledger-test-`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.LEDGER_DATA_DIR = dir;
  const { suggestModel } = await import('../server/otherai.js');
  assert.equal(suggestModel('xai', ['grok-2-image', 'grok-3', 'grok-4']), 'grok-4');
  assert.equal(suggestModel('openai', ['gpt-4o', 'gpt-4o-mini', 'o3']), 'gpt-4o-mini');
  assert.equal(suggestModel('gemini', ['gemini-2.5-pro', 'gemini-2.5-flash']), 'gemini-2.5-flash');
  assert.equal(suggestModel('mistral', ['codestral-latest', 'mistral-small-latest']), 'mistral-small-latest');
  assert.equal(suggestModel('own', ['qwen3', 'llama3.2']), 'qwen3');
  assert.equal(suggestModel('xai', []), '');
});

// The second model's security review of 0.2.11 (2026-12-08): each finding fixed has its check here.
async function plainServer(t, handle) {
  const seen = [];
  const s = createServer((req, res) => { let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => { seen.push({ path: req.url, auth: req.headers.authorization || '' }); handle(req, res, body); }); });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => s.close(ok)));
  return { url: `http://127.0.0.1:${s.address().port}/v1`, seen };
}

test('the saved key goes only to the address it was saved for; an address with a query is refused', async (t) => {
  const ai = await standIn(t);
  const elsewhere = await plainServer(t, (_req, res) => { res.setHeader('content-type', 'application/json'); res.end('{"data":[{"id":"m"}]}'); });
  const L = await startLedger();
  t.after(() => L.stop());
  assert.equal((await L.call('PUT', '/api/ai/other', { service: 'own', url: ai.url, key: KEY, model: 'model-a' })).status, 200);
  // Same address, no key typed: the saved one is used (the stand-in accepts only it).
  assert.equal((await L.call('POST', '/api/ai/other/models', { service: 'own', url: ai.url })).status, 200);
  // Another address, no key typed: it gets no key.
  await L.call('POST', '/api/ai/other/models', { service: 'own', url: elsewhere.url });
  await L.call('PUT', '/api/ai/other', { service: 'own', url: elsewhere.url, model: 'm' });
  assert.ok(elsewhere.seen.length >= 1, 'the other address was asked');
  assert.ok(elsewhere.seen.every((r) => !r.auth.includes(KEY)), 'and was never sent the saved key');
  for (const url of [`${ai.url}?x=`, `${ai.url}#x`, `${ai.url}?`]) {
    assert.equal((await L.call('PUT', '/api/ai/other', { service: 'own', url, key: KEY, model: 'model-a' })).status, 400, url);
  }
});

test('an answer far too big is refused, whether or not it says its size', async (t) => {
  const big = 'x'.repeat(5 * 1024 * 1024);
  const sized = await plainServer(t, (_req, res) => { res.setHeader('content-type', 'application/json'); res.end(`{"data":[],"pad":"${big}"}`); });
  const unsized = await plainServer(t, (_req, res) => { res.setHeader('content-type', 'application/json'); res.write('{"data":[],"pad":"'); res.write(big); res.end('"}'); });
  const L = await startLedger();
  t.after(() => L.stop());
  for (const s of [sized, unsized]) {
    const r = await L.call('POST', '/api/ai/other/models', { service: 'own', url: s.url });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /far more than an answer/);
  }
});

test('a service\'s own words are kept out of the recap that is saved and shown on the dashboard', async (t) => {
  let checked = false;
  const ai = await plainServer(t, (req, res, body) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/v1/chat/completions' && !checked && /single word: ready/.test(body)) { checked = true; return res.end(JSON.stringify({ choices: [{ message: { content: 'ready' } }] })); }
    res.statusCode = 401; res.end(JSON.stringify({ error: { message: 'Incorrect API key provided: test-ke***123' } }));
  });
  const L = await startLedger();
  t.after(() => L.stop());
  assert.equal((await L.call('PUT', '/api/ai/other', { service: 'own', url: ai.url, key: KEY, model: 'm' })).status, 200);
  const recap = await L.call('POST', '/api/recap/refresh', {});
  assert.equal(recap.status, 200);
  assert.ok(!recap.text.includes('Incorrect API key'), recap.text.slice(0, 300));
  assert.match(recap.text, /didn't accept that key/, 'the plain reason is still there');
});

test('not on the public demo, and a known service with no key is not in use', async (t) => {
  const dir = mkdtempSync(`${tmpdir()}/ledger-test-`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.LEDGER_DATA_DIR = dir;
  const { otherModels, viaOther, ownAllowed } = await import('../server/otherai.js');
  const { setSetting } = await import('../server/db.js');
  process.env.LEDGER_DEMO = '1';
  try {
    assert.equal(ownAllowed(), false);
    await assert.rejects(otherModels({ service: 'own', url: `http://${addr(10, 0, 0, 5)}:11434/v1` }));
  } finally { delete process.env.LEDGER_DEMO; }
  // As after bringing in a file made without its connections: the choice is there, the key isn't.
  for (const [k, v] of [['ai_via', 'other'], ['ai_other_service', 'xai'], ['ai_other_model', 'grok-3'], ['ai_other_key', '']]) setSetting(k, v);
  assert.equal(viaOther(), false, 'nothing is sent without a key');
  setSetting('ai_other_key', 'a-key');
  assert.equal(viaOther(), true);
  for (const k of ['ai_via', 'ai_other_service', 'ai_other_model', 'ai_other_key']) setSetting(k, '');
});

test('a whole-Ledger file made without its connections leaves out the AI\'s key and an own model\'s address', async (t) => {
  const ai = await standIn(t);
  const L = await startLedger();
  t.after(() => L.stop());
  assert.equal((await L.call('PUT', '/api/ai/other', { service: 'own', url: ai.url, key: KEY, model: 'model-a' })).status, 200);
  const settingsIn = async (connections) => {
    const made = await L.call('POST', '/api/export/ledger', { password: 'a long test password', connections });
    assert.equal(made.status, 200, made.text);
    const file = Buffer.from(await (await fetch(`${L.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
    const key = crypto.pbkdf2Sync('a long test password', file.subarray(9, 25), file.readUInt32BE(25), 32, 'sha256');
    const d = crypto.createDecipheriv('aes-256-gcm', key, file.subarray(29, 41));
    d.setAuthTag(file.subarray(file.length - 16));
    const out = `${L.dir}/out-${connections}.db`;
    writeFileSync(out, Buffer.concat([d.update(file.subarray(41, file.length - 16)), d.final()]));
    const o = new DatabaseSync(out);
    try { return Object.fromEntries(o.prepare("SELECT key, value FROM settings WHERE key LIKE 'ai_other_%'").all().map((r) => [r.key, r.value])); } finally { o.close(); }
  };
  const without = await settingsIn(false);
  assert.equal(without.ai_other_key, undefined);
  assert.equal(without.ai_other_url, undefined, 'the address of a computer on this household\'s network stays behind');
  const withThem = await settingsIn(true);
  assert.equal(withThem.ai_other_key, KEY);
  assert.equal(withThem.ai_other_url, ai.url);
});
