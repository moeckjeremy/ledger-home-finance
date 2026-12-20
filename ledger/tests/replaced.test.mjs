// Work still waiting on an answer from outside when another whole Ledger replaces this one (brought in from a file, or
// put back by Undo) belongs to the Ledger it began in. Once the answer comes, nothing it learned is written (the new
// Ledger is exactly as it was right after the replacement, failures included) and no further request goes out.
// Every outside service here is a stand-in on this machine whose first answer is held until the test lets it go.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ok, set, dbRun, service, json, across } from './overlaphelp.mjs';

// ---- Home value (RentCast) ----
const property = (L) => dbRun(L, (d) => Number(d.prepare("INSERT INTO accounts (name, institution, type, balance, manual, value_auto) VALUES ('A home', '', 'property', 250000, 1, 0)").run().lastInsertRowid));
const homeValue = {
  standIn: (t) => service(t, (res, hold) => hold(() => json(res, { price: 456789, priceRangeLow: 400000, priceRangeHigh: 500000 }))),
  env: (s) => ({ LEDGER_RENTCAST_URL: s.url }),
  both: true,
  async prepare(L) { property(L); await ok(L, 'PUT', '/api/home-value/key', { key: 'made-up-key-for-testing' }); },
  start: (L) => L.call('PUT', `/api/accounts/${dbRun(L, (d) => d.prepare("SELECT max(id) id FROM accounts WHERE type = 'property'").get().id)}/value-auto`, { on: true, address: '1 Test Way, Sampletown, TX 75001' }),
};
test('home value: a lookup answered after another Ledger was brought in writes nothing into it', async (t) => {
  const r = await across(t, homeValue);
  assert.equal(r.status, 409, r.text);
});
test('home value: a lookup answered after Undo writes nothing into the Ledger put back', async (t) => {
  const r = await across(t, { ...homeValue, how: 'undo' });
  assert.equal(r.status, 409, r.text);
});
// The monthly look: two homes due, the first answer (a failure) held. Started by a restart, so the look runs at start-up.
const due = (L) => dbRun(L, (d) => {
  for (const name of ['First home', 'Second home']) d.prepare("INSERT INTO accounts (name, institution, type, balance, manual, value_auto, address) VALUES (?, '', 'property', 250000, 1, 1, '1 Test Way, Sampletown, TX 75001')").run(name);
});
test('home value: the monthly look, failing after another Ledger was brought in, notes no failure in it and asks about no other home', async (t) => {
  await across(t, {
    standIn: (t) => service(t, (res, hold, n) => (n === 1 ? hold(() => json(res, { message: 'not found' }, 404)) : json(res, { message: 'not found' }, 404))),
    env: (s) => ({ LEDGER_RENTCAST_URL: s.url, LEDGER_HOMEVALUE_FIRST: '300' }),
    both: true,
    async prepare(L, _s, own) { due(L); if (own) await ok(L, 'PUT', '/api/home-value/key', { key: 'made-up-key-for-testing' }); },
    start: (L) => L.restart(),
    restarts: true,
  });
});

// ---- Investment prices ----
test('prices: a round of look-ups stops at a bring-in, writing no price and asking about no further symbol', async (t) => {
  await across(t, {
    standIn: (t) => service(t, (res, hold, n) => { const answer = () => json(res, { chart: { result: [{ meta: { regularMarketPrice: 120, currency: 'USD' } }] } }); if (n === 1) hold(answer); else answer(); }),
    env: (s) => ({ LEDGER_PRICES_URL: s.url }),
    both: true,
    prepare: (L) => dbRun(L, (d) => {
      const id = d.prepare('SELECT id FROM accounts ORDER BY id LIMIT 1').get().id;
      for (const name of ['TESTA', 'TESTB']) d.prepare('INSERT INTO holdings (account_id, key, name, symbol, shares, value, cost, manual, updated) VALUES (?,?,?,?,1,10,10,1,0)').run(id, name, name, name);
    }),
    start: (L) => L.call('PUT', '/api/prices', { on: true }),
  });
});

// ---- Shop logos: the AI finder, and Logo.dev ----
const aiWebsites = (res) => json(res, { type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'tool_use', id: 't', name: 'record_websites', input: { merchants: Array.from({ length: 40 }, (_, i) => ({ number: i + 1, domain: '' })) } }], usage: { input_tokens: 1, output_tokens: 1 } });
test('logo finder: a group answered after a bring-in records nothing and the next group is not sent', async (t) => {
  await across(t, {
    standIn: (t) => service(t, (res, hold, n) => (n === 1 ? hold(() => aiWebsites(res)) : aiWebsites(res))),
    env: (s) => ({ ANTHROPIC_BASE_URL: s.url, LEDGER_AI_KEY: 'sample-test-key' }),
    prepare: (L) => dbRun(L, (d) => {
      const acc = d.prepare('SELECT id FROM accounts ORDER BY id LIMIT 1').get().id;
      const cat = d.prepare("SELECT id FROM categories WHERE kind = 'expense' ORDER BY id LIMIT 1").get().id;
      const add = d.prepare("INSERT INTO transactions (account_id, date, merchant, amount, category_id, sfin_id) VALUES (?, '2026-01-02', ?, -5, ?, ?)");
      for (let i = 0; i < 40; i++) add.run(acc, `Sample Shop Number ${i}`, cat, `made-up-${i}`);
    }),
    start: (L) => L.call('POST', '/api/logos/finder/run'),
  });
});
const picture = (res) => { res.writeHead(200, { 'content-type': 'image/png' }); res.end(Buffer.alloc(900, 1)); };
test('Logo.dev: a refresh under way stops at a bring-in, keeping no picture in the new Ledger and asking for no more', async (t) => {
  await across(t, {
    // The first request checks the key; the second is the refresh's first picture, held.
    standIn: (t) => service(t, (res, hold, n) => (n === 2 ? hold(() => picture(res)) : picture(res))),
    env: (s) => ({ LEDGER_LOGODEV_URL: s.url }),
    prepare: (L) => dbRun(L, (d) => { for (const domain of ['one.example', 'two.example', 'three.example']) d.prepare('INSERT INTO logos (domain, image, type, fetched) VALUES (?, NULL, NULL, 0)').run(domain); }),
    start: (L) => ok(L, 'PUT', '/api/logos/key', { key: 'madeUpLogoKey123' }),
  });
});

// ---- The bank (SimpleFIN) ----
const bankAnswer = (res) => json(res, { errors: [], connections: [{ conn_id: 'c1', name: 'Sample Bank' }], accounts: [{ id: 'sample-acct', name: 'Sample Checking', conn_id: 'c1', currency: 'USD', balance: '1234.56', 'balance-date': Math.floor(Date.now() / 1000), transactions: [{ id: 'sample-tx', posted: Math.floor(Date.now() / 1000), amount: '-12.34', description: 'Sample Grocer' }] }] });
const bank = {
  standIn: (t) => service(t, (res, hold, n) => (n === 1 ? hold(() => bankAnswer(res)) : bankAnswer(res))),
  prepare: (L, s) => set(L, { simplefin_access: `http://u:p@127.0.0.1:${new URL(s.url).port}/simplefin` }),
  start: (L) => L.call('POST', '/api/simplefin/sync'),
};
test('bank: a reading answered after another Ledger was brought in writes no account or purchase into it and asks no more', async (t) => {
  const r = await across(t, bank);
  assert.equal(r.status, 409, r.text);
});
test('bank: a reading answered after Undo writes nothing into the Ledger put back', async (t) => {
  const r = await across(t, { ...bank, how: 'undo' });
  assert.equal(r.status, 409, r.text);
});
test('bank: a reading that fails after a bring-in notes no error in the new Ledger', async (t) => {
  await across(t, { ...bank, standIn: (t) => service(t, (res, hold) => hold(() => json(res, { message: 'busy' }, 500))) });
});

// ---- Saving an Anthropic key ----
test('Anthropic key: a check answered after Undo saves the key into neither Ledger', async (t) => {
  const r = await across(t, {
    standIn: (t) => service(t, (res, hold) => hold(() => json(res, { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'Hi' }], usage: { input_tokens: 1, output_tokens: 1 } }))),
    env: (s) => ({ ANTHROPIC_BASE_URL: s.url }),
    prepare: () => {},
    start: (L) => L.call('POST', '/api/recap/settings', { key: `sk-ant-made-up-${'x'.repeat(24)}`, check: true }),
    how: 'undo',
  });
  assert.equal(r.status, 409, r.text);
});

// ---- The dashboard recap ----
const recapText = (res) => json(res, { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'A sample recap.' }], usage: { input_tokens: 1, output_tokens: 1 } });
const recap = (answer) => ({
  standIn: (t) => service(t, (res, hold) => hold(() => answer(res))),
  env: (s) => ({ ANTHROPIC_BASE_URL: s.url }),
  prepare: (L) => set(L, { anthropic_api_key: `sk-ant-made-up-${'x'.repeat(24)}` }),
  start: (L) => L.call('POST', '/api/recap/refresh'),
});
test('recap: written after another Ledger was brought in, it is kept in neither cache nor usage of that Ledger', async (t) => {
  const r = await across(t, recap(recapText));
  assert.equal(r.status, 409, r.text);
});
test('recap: a failure arriving after another Ledger was brought in leaves no fallback text in its cache', async (t) => {
  const r = await across(t, recap((res) => json(res, { type: 'error', error: { type: 'api_error', message: 'busy' } }, 500)));
  assert.equal(r.status, 409, r.text);
});
