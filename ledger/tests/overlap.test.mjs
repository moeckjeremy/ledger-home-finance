// Work that is still running when the household changes what Ledger may do (switches logos off, brings in another
// Ledger) must not carry on as if nothing happened: no further request goes out, and nothing it learns is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample, ok, set, setting, backup, restore, service, json } from './overlaphelp.mjs';

const fakeKey = 'sample-test-key';
const answerAi = (res, merchants = []) => json(res, { type: 'message', role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'record_websites', input: { merchants } }], usage: { input_tokens: 5, output_tokens: 1 } });

test('logos switched off while the finder waits on an answer that then fails: the same group is not sent again', async (t) => {
  const s = await service(t, (res, hold, n) => { if (n === 1) hold(() => json(res, { error: { message: 'temporary' } }, 500)); else answerAi(res); });
  const L = await sample(t, { ANTHROPIC_BASE_URL: s.url, LEDGER_AI_KEY: fakeKey });
  const pending = L.call('POST', '/api/logos/finder/run');
  const finish = await s.wait();
  await ok(L, 'PUT', '/api/settings', { logos_off: '1' });
  finish();
  await pending;
  assert.equal(s.hits(), 1);
});

// Choosing an AI: the choice is checked before anything is saved, and saved only if this is still the same Ledger.
const otherOn = { ai_via: 'other', ai_other_service: 'own', ai_other_model: 'sample', ai_other_url: 'http://127.0.0.1:9/v1' };
const ready = (res) => json(res, { choices: [{ message: { role: 'assistant', content: 'ready' } }], usage: { prompt_tokens: 5, completion_tokens: 1 } });
const refused = (res) => json(res, { error: { message: 'Not configured' } }, 401);
const chooseOther = (L, s) => L.call('PUT', '/api/ai/other', { service: 'own', url: `${s.url}/v1`, key: fakeKey, model: 'model-a' });
const haEnv = (s) => ({ LEDGER_HA_URL: s.url, LEDGER_HA_TOKEN: 'made-up-ha-token' });
// Home Assistant's stand-in: its AI Task is listed at once; its answer to the check is held, then given by `answer`.
const haStandIn = (t, answer) => service(t, (res, hold, n) => {
  if (n === 1) return json(res, [{ entity_id: 'ai_task.sample_ai', state: 'unknown', attributes: { friendly_name: 'Sample AI' } }]);
  hold(() => answer(res));
});
const haDone = (res) => json(res, { service_response: { data: 'ready' } });
const haFailed = (res) => json(res, { message: 'The AI Task failed' }, 500);
const chooseHa = (L) => L.call('PUT', '/api/ai/ha', { entity: 'ai_task.sample_ai' });
const aiNow = async (L) => { const { source, paused } = await ok(L, 'GET', '/api/ai'); return { source, paused, via: setting(L, 'ai_via') || '' }; };

for (const [name, standIn, choose, env] of [
  ['another AI', (t, answer) => service(t, (res, hold) => hold(() => answer(res))), (L, s) => chooseOther(L, s), () => ({})],
  ["Home Assistant's AI", (t, answer) => haStandIn(t, answer === refused ? haFailed : haDone), (L) => chooseHa(L), haEnv],
]) {
  test(`${name}: Ledger stopped while its check waits starts again still paused`, async (t) => {
    const s = await standIn(t, refused);
    const L = await sample(t, env(s));
    set(L, { ai_paused: '1', anthropic_api_key: fakeKey });
    const pending = choose(L, s).catch(() => null);
    await s.wait();
    await L.restart();
    await pending;
    assert.deepEqual(await aiNow(L), { source: '', paused: true, via: '' });
  });
  for (const [how, answer] of [['fails', refused], ['answers', ready]]) {
    test(`${name}: a check that ${how} after another Ledger was brought in leaves that Ledger as it came in`, async (t) => {
      const s = await standIn(t, answer);
      const A = await sample(t), B = await sample(t, env(s));
      set(A, otherOn);
      set(B, { anthropic_api_key: fakeKey });
      const file = await backup(A);
      const pending = choose(B, s);
      const release = await s.wait();
      await restore(B, file);
      const after = await aiNow(B);
      assert.equal(after.paused, true);
      release();
      const r = await pending;
      assert.equal(r.status, how === 'fails' ? 502 : 409, r.text);
      assert.deepEqual(await aiNow(B), after);
    });
  }
}

test('an Anthropic key whose check finishes after another Ledger was brought in is not saved into it', async (t) => {
  const s = await service(t, (res, hold) => hold(() => json(res, { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'Hi' }], usage: { input_tokens: 1, output_tokens: 1 } })));
  const A = await sample(t), B = await sample(t, { ANTHROPIC_BASE_URL: s.url });
  set(A, otherOn);
  const file = await backup(A);
  const pending = B.call('POST', '/api/recap/settings', { key: `sk-ant-made-up-${'x'.repeat(24)}`, check: true });
  const release = await s.wait();
  await restore(B, file);
  release();
  assert.equal((await pending).status, 409);
  assert.equal(setting(B, 'anthropic_api_key') || '', '');
  assert.deepEqual(await aiNow(B), { source: '', paused: true, via: '' });
});

test('a copy that restarts itself after a bring-in stops as soon as its answer has gone, not half a second later', async (t) => {
  const A = await sample(t), B = await sample(t, { LEDGER_RELEASE: '0.0.0-test' });
  const file = await backup(A);
  const done = await restore(B, file);
  assert.equal(done.restarting, true);
  const at = Date.now();
  let gone = false;
  while (Date.now() - at < 2000) {
    try { await fetch(`${B.url}/api/auth/status`); } catch { gone = true; break; }
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.ok(gone, 'it stopped');
  assert.ok(Date.now() - at < 350, `it stopped ${Date.now() - at} ms after answering`);
});

test('logos switched off while the finder fetches one shop\'s logo: neither that shop nor the rest of its group is marked as checked', async (t) => {
  const images = await service(t, (res, hold) => hold(() => { res.writeHead(200, { 'content-type': 'image/png' }); res.end(Buffer.alloc(950, 1)); }));
  const ai = await service(t, (res) => answerAi(res, [{ number: 1, domain: 'one.example' }, { number: 2, domain: 'two.example' }]));
  const L = await sample(t, { ANTHROPIC_BASE_URL: ai.url, LEDGER_AI_KEY: fakeKey, LEDGER_LOGODEV_URL: images.url, LEDGER_LOGODEV_KEY: fakeKey });
  const before = (await ok(L, 'GET', '/api/logos/finder')).waiting;
  const pending = L.call('POST', '/api/logos/finder/run');
  const finish = await images.wait();
  await ok(L, 'PUT', '/api/settings', { logos_off: '1' });
  finish();
  await pending;
  await ok(L, 'PUT', '/api/settings', { logos_off: '0' });
  assert.equal(images.hits(), 1, 'no second logo was asked for');
  assert.equal((await ok(L, 'GET', '/api/logos/finder')).waiting, before, 'every shop of the group is still waiting');
});
