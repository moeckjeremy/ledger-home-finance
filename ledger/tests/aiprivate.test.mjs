// Categories kept private never reach an AI: the checking forecast had once passed their bills'
// names, amounts and days to the CFO while get_bills left them out. Both CFO paths are checked (Claude's tools, and the
// plain route another AI uses), with the low point unchanged, and the CFO's proposals treat private things as unknown.
// Sample names only; pretend days so the bills fall inside the forecast.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');
const TODAY = '2027-03-11';
const SECRET_BILL = 'Quiet Clinic Sample', OPEN_BILL = 'Loud Gym Sample';
// Purchases typed in for a later day, which the forecast counts on their day: one private, one ordinary.
const SECRET_AHEAD = 'Quiet Optician Sample', OPEN_AHEAD = 'Loud Hardware Sample';

async function listen(t, handle) {
  const s = createServer((req, res) => { let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => handle(req, res, body)); });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => s.close(ok)));
  return s.address().port;
}

// A household with one private category holding a bill, and an ordinary bill beside it.
async function household(t, env) {
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: `${TODAY}T12:00:00`, NODE_OPTIONS: `--import ${pretend}`, ...env });
  t.after(() => L.stop());
  const cats = (await L.call('GET', '/api/categories')).body.filter((c) => c.kind === 'expense');
  assert.ok(cats.length >= 2, 'the sample has spending categories');
  const [hidden, open] = cats;
  for (const [name, cat, day, amount] of [[SECRET_BILL, hidden, 15, 180], [OPEN_BILL, open, 16, 45]]) {
    const r = await L.call('POST', '/api/recurrings', { name, amount, day, category_id: cat.id });
    assert.equal(r.status, 200, r.text);
  }
  const acct = ((await L.call('GET', '/api/accounts')).body.accounts || (await L.call('GET', '/api/accounts')).body).find((a) => a.type === 'checking');
  for (const [merchant, cat] of [[SECRET_AHEAD, hidden], [OPEN_AHEAD, open]]) {
    const r = await L.call('POST', '/api/transactions', { date: '2027-03-18', merchant, amount: 64.2, category_id: cat.id, account_id: acct.id, direction: 'out', force: true });
    assert.equal(r.status, 200, r.text);
  }
  const page = (await L.call('GET', '/api/cashflow')).body;
  assert.ok(page.events.some((e) => e.name === SECRET_BILL), 'the household\'s own forecast still shows the private bill');
  assert.ok(page.events.some((e) => e.name === SECRET_AHEAD), 'and the private purchase dated ahead');
  const set = await L.call('PUT', '/api/ai/private', { ids: [hidden.id] });
  assert.equal(set.status, 200, set.text);
  return { L, hidden, open, page };
}

test('the CFO\'s forecast leaves out private bills but keeps their money in the balances', async (t) => {
  // A stand-in for Claude: it asks for the forecast, then tries to reach the private things by proposals.
  // Each ask is made from what the household holds (x), filled in once it is set up.
  const asks = [
    () => ({ name: 'get_checking_forecast', input: {} }),
    () => ({ name: 'propose_change', input: { kind: 'rename_bill', bill: SECRET_BILL, new_name: 'Something else' } }),
    (x) => ({ name: 'propose_change', input: { kind: 'set_budget', category: x.hidden.name, amount: 10 } }),
    (x) => ({ name: 'propose_change', input: { kind: 'file_transaction', transaction_id: x.openBuy, category: x.hidden.name } }),
    (x) => ({ name: 'propose_change', input: { kind: 'new_category', category: x.hidden.name } }),
    (x) => ({ name: 'propose_change', input: { kind: 'recategorize', merchant: 'Quiet Pharmacy Sample', category: x.open.name, remember: true } }),
    // A search that would match a private purchase, one that matches nothing, and an unknown shop's rule: each reads alike.
    () => ({ name: 'search_transactions', input: { text: 'Quiet Pharmacy' } }),
    () => ({ name: 'search_transactions', input: { text: 'Nothing Like It Sample' } }),
    (x) => ({ name: 'propose_change', input: { kind: 'recategorize', merchant: 'Nowhere Shop Sample', category: x.open.name, remember: true } }),
  ];
  const results = [];
  const x = {};
  const port = await listen(t, (_req, res, body) => {
    const sent = JSON.parse(body || '{}');
    const got = (sent.messages || []).flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((c) => c.type === 'tool_result');
    results.length = 0;
    for (const r of got) results.push(typeof r.content === 'string' ? r.content : r.content.map((c) => c.text).join(''));
    res.setHeader('content-type', 'application/json');
    const reply = (content, stop) => res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: sent.model, content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
    // One ask a turn, then the last three together (the CFO allows only so many rounds of lookups).
    const batch = got.length < 6 ? asks.slice(got.length, got.length + 1) : asks.slice(got.length);
    if (!batch.length) return reply([{ type: 'text', text: 'Done.' }], 'end_turn');
    reply(batch.map((f, k) => { const { name, input } = f(x); return { type: 'tool_use', id: `tu_${got.length + k}`, name, input }; }), 'tool_use');
  });
  const { L, hidden, open } = await household(t, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}` });
  Object.assign(x, { hidden, open });
  // An ordinary purchase, and a shop the household files privately with a remembered rule.
  const all = (await L.call('GET', '/api/accounts')).body;
  const account = (all.accounts || all).find((a) => a.type === 'checking');
  const buy = async (merchant, category) => {
    const r = await L.call('POST', '/api/transactions', { date: TODAY, merchant, amount: 12.5, category_id: category.id, account_id: account.id, direction: 'out', force: true });
    assert.equal(r.status, 200, r.text);
    return r.body.id;
  };
  x.openBuy = await buy('Loud Bakery Sample', open);
  const quiet = await buy('Quiet Pharmacy Sample', hidden);
  assert.equal((await L.call('POST', '/api/transactions/categorize', { ids: [quiet], category_id: hidden.id, applyToMerchant: 'Quiet Pharmacy Sample' })).status, 200);
  assert.equal((await L.call('POST', '/api/recap/settings', { key: `sk-ant-made-up-test-key-${'x'.repeat(24)}` })).status, 200);
  const asked = await L.call('POST', '/api/cfo/ask', { question: 'Can I afford a weekend away?' });
  assert.equal(asked.status, 200, asked.text);
  assert.equal(results.length, asks.length, 'every tool answered');
  const [forecastText, rename, budget, fileInto, made, refile, matchPrivate, matchNothing, unknownShop] = results;
  const forecast = JSON.parse(forecastText);
  assert.ok(!forecastText.includes(SECRET_BILL), 'the private bill\'s name is not sent');
  assert.ok(!forecast.events.some((e) => e.amount === -180), 'nor its amount as an event');
  assert.ok(forecast.events.some((e) => e.name === OPEN_BILL), 'an ordinary bill is still there');
  assert.ok(!forecastText.includes(SECRET_AHEAD), 'a private purchase dated ahead is not sent');
  assert.ok(forecast.events.some((e) => e.name === OPEN_AHEAD), 'an ordinary one dated ahead is');
  assert.match(forecast.kept_private, /left out/);
  const page = (await L.call('GET', '/api/cashflow')).body;   // read again: the purchases above changed it
  assert.deepEqual(forecast.lowest_point, page.lowest, 'the low point still counts the private bill, as on the page');
  assert.equal(forecast.left_before_next_payday, page.beforePayday);
  assert.match(rename, /There is no bill called/, 'a private bill is unknown to a proposal');
  assert.match(budget, /There is no spending category called/, 'and a private category\'s budget is not read out');
  assert.ok(!budget.includes('it is'), 'its current budget is not given');
  assert.match(fileInto, /There is no category called/, 'a private category is unknown as a destination too');
  assert.match(made, /can't be used/, 'a guessed private name is neither made twice nor confirmed');
  assert.ok(!made.includes('already'), 'and not said to exist');
  assert.match(refile, /would change/, 'a remembered private rule is not offered for overwriting');
  assert.equal(unknownShop.replace('Nowhere Shop Sample', 'X'), refile.replace('Quiet Pharmacy Sample', 'X'), 'and reads exactly like a shop Ledger has never seen');
  const [a, b] = [JSON.parse(matchPrivate), JSON.parse(matchNothing)];
  assert.equal(a.matched, 0, 'the private purchase is not found');
  assert.ok(a.kept_private && a.kept_private === b.kept_private, 'the kept-private line is the same whether or not anything private matched');
  assert.deepEqual({ ...a, transactions: [] }, { ...b, transactions: [] }, 'and nothing else in the answer differs');
  const filing = (await L.call('GET', '/api/rules')).body.filing;
  assert.equal(filing.find((r) => r.merchant === 'Quiet Pharmacy Sample')?.category, hidden.name, 'the household\'s own rule stands');
});

test('another AI (the plain route) gets the same forecast without the private bill', async (t) => {
  const KEY = 'test-key-123';
  let facts = '';
  const port = await listen(t, (req, res, body) => {
    res.setHeader('content-type', 'application/json');
    if (req.headers.authorization !== `Bearer ${KEY}`) { res.statusCode = 401; return res.end('{"error":{"message":"no"}}'); }
    if (req.url === '/v1/models') return res.end(JSON.stringify({ object: 'list', data: [{ id: 'model-a' }] }));
    const asked = JSON.parse(body).messages[0].content;
    if (/Their question:/.test(asked)) facts = asked;
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: /single word: ready/.test(asked) ? 'ready' : 'Fine.' } }], usage: { prompt_tokens: 5, completion_tokens: 1 } }));
  });
  const { L } = await household(t, {});
  const on = await L.call('PUT', '/api/ai/other', { service: 'own', url: `http://127.0.0.1:${port}/v1`, key: KEY, model: 'model-a' });
  assert.equal(on.status, 200, on.text);
  const asked = await L.call('POST', '/api/cfo/ask', { question: 'What is coming out of checking?' });
  assert.equal(asked.status, 200, asked.text);
  assert.ok(facts.includes(OPEN_BILL), 'the ordinary bill is in the figures sent');
  assert.ok(!facts.includes(SECRET_BILL), 'the private bill is not');
  assert.ok(!facts.includes(SECRET_AHEAD), 'nor a private purchase dated ahead');
  // The same conversation store carries the mark on this path: a list changed outside Settings starts it afresh here too.
  const again = await L.call('POST', '/api/cfo/ask', { question: 'And after that?', id: asked.body.id });
  assert.equal(again.body.id, asked.body.id, 'it carries on while nothing changes');
  const d = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  try { d.prepare("UPDATE settings SET value = '[]' WHERE key = 'ai_private_cats'").run(); } finally { d.close(); }
  const fresh = await L.call('POST', '/api/cfo/ask', { question: 'And after that?', id: asked.body.id });
  assert.equal(fresh.status, 200, fresh.text);
  assert.notEqual(fresh.body.id, asked.body.id, 'and starts afresh after the change');
});

// Which shops an AI is never told about (server/ai.js privateShops, kept only when mostly private): one the household's
// rule files into a private category, or one with at least half of its purchases in private categories. A general store with
// one private purchase stays visible, with that purchase and its amount left out; its found bill is worked out from the open
// purchases. A tax hint from a private purchase has no "Ask your CFO", and a change to what is private, by any route, ends an
// open CFO conversation; Settings also empties the recap's saved text.
test('shops are kept from the AI only when mostly private, and what changes ends a conversation', async (t) => {
  const STORE = 'General Store Sample', HALF = 'Half Clinic Sample', RULED = 'Ruled Only Sample', PLAIN = 'Plain Other Sample';
  const bodies = [];
  let step = 0;
  const port = await listen(t, (_req, res, body) => {
    bodies.push(body);
    const sent = JSON.parse(body || '{}');
    res.setHeader('content-type', 'application/json');
    const reply = (content, stop) => res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: sent.model, content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
    const names = (sent.tools || []).map((x) => x.name);
    if (names.includes('record_categories')) return reply([{ type: 'tool_use', id: 'tu_c', name: 'record_categories', input: { merchants: [] } }], 'tool_use');
    if (names.includes('draw_icon') || names.some((n) => /draw/.test(n))) return reply([{ type: 'tool_use', id: 'tu_d', name: names.find((n) => /draw/.test(n)), input: { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>' } }], 'tool_use');
    if (names.includes('get_bills') && step++ % 2 === 0) {
      return reply([
        { type: 'tool_use', id: 'tu_b', name: 'get_bills', input: {} },
        { type: 'tool_use', id: 'tu_s', name: 'search_transactions', input: { merchant: STORE } },
      ], 'tool_use');
    }
    reply([{ type: 'text', text: 'Fine.' }], 'end_turn');
  });
  const { L, hidden, open } = await household(t, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}` });
  const all = (await L.call('GET', '/api/accounts')).body;
  const account = (all.accounts || all).find((a) => a.type === 'checking');
  const other = (await L.call('GET', '/api/categories')).body.find((c) => c.name === 'Other');
  const buy = async (date, merchant, category, amount) => {
    const r = await L.call('POST', '/api/transactions', { date, merchant, amount, category_id: category.id, account_id: account.id, direction: 'out', force: true });
    assert.equal(r.status, 200, r.text);
    return r.body.id;
  };
  // The general store: one private purchase at a distinctive amount, then monthly in Other, the last at a new price.
  await buy('2026-11-20', STORE, hidden, 77.77);
  for (const d of ['2026-12-05', '2027-01-05', '2027-02-05']) await buy(d, STORE, other, 31.25);
  await buy('2027-03-05', STORE, other, 34.5);
  // Exactly half private: hidden. A rule into a private category with no purchases yet (as a sync brings it): hidden.
  await buy('2027-02-11', HALF, hidden, 12);
  await buy('2027-03-01', HALF, other, 12);
  await buy('2027-03-02', PLAIN, other, 19);
  for (const [m, c] of [['Hidden Church Sample', hidden], ['Open Church Sample', open]]) await buy('2026-10-04', m, c, 50);
  const sql = (q, ...args) => { const d = new DatabaseSync(path.join(L.dir, 'ledger.db')); try { return d.prepare(q).run(...args); } finally { d.close(); } };
  sql('UPDATE transactions SET manual = 0, waiting = 0 WHERE date < ?', TODAY);
  sql('INSERT INTO rules (merchant, category_id) VALUES (?, ?)', RULED, hidden.id);
  assert.equal((await L.call('POST', '/api/recap/settings', { key: `sk-ant-made-up-test-key-${'x'.repeat(24)}` })).status, 200);
  // A mostly-private shop is never named where the shop is what's sent (suggestions, icons, found bills). Search and totals go
  // by category alone: its purchases in open categories are open there.
  const never = (label, shopRule = false) => {
    for (const b of bodies) {
      assert.ok(!b.includes('77.77'), `${label}: the private purchase's amount is never sent`);
      if (shopRule) assert.ok(!b.includes(HALF), `${label}: a shop half in private categories is never named`);
      // Tool descriptions are fixed text (one gives "Groceries" as an example): only what was added from the data counts.
      const data = (() => { try { const o = JSON.parse(b); delete o.tools; return JSON.stringify(o); } catch { return b; } })();
      assert.ok(!data.includes(hidden.name), `${label}: nor the private category`);
    }
  };

  bodies.length = 0;
  assert.equal((await L.call('POST', '/api/categories/suggest')).status, 200);
  assert.ok(bodies.some((b) => b.includes(PLAIN)) && bodies.some((b) => b.includes(STORE)), 'the general store is asked about, like any shop in Other');
  never('suggestions', true);

  bodies.length = 0;
  const asked = await L.call('POST', '/api/cfo/ask', { question: 'Which bills do I have?' });
  assert.equal(asked.status, 200, asked.text);
  const sent = bodies.join('\n');
  assert.ok(sent.includes(OPEN_BILL), 'the bills list was sent');
  assert.ok(sent.includes(STORE) && sent.includes('34.5'), 'the general store, its bill and its open purchases are there');
  never('the CFO');

  bodies.length = 0;
  assert.equal((await L.call('POST', '/api/recap/refresh')).status, 200);
  assert.ok(bodies.some((b) => b.includes(STORE) && b.includes('31.25')), 'the recap gives the store bill\'s earlier price from its open purchases');
  never('the recap');

  bodies.length = 0;
  await L.call('POST', '/api/logos/draw', { merchant: RULED, request: 'a green leaf' });   // what was sent is what counts
  assert.ok(bodies.length && !bodies.some((b) => b.includes(RULED)), 'a shop ruled into a private category is not named for an icon');
  bodies.length = 0;
  await L.call('POST', '/api/logos/draw', { merchant: STORE, request: 'a basket' });
  assert.ok(bodies.some((b) => b.includes(STORE)), 'the general store is');

  const hints = (await L.call('GET', '/api/tax/hints')).body;
  const items = hints.groups.flatMap((g) => g.items);
  assert.equal(items.find((i) => i.merchant === 'Hidden Church Sample')?.aiPrivate, true, 'a private purchase gets no "Ask your CFO"');
  const plainHint = items.find((i) => i.merchant === 'Open Church Sample');
  assert.ok(plainHint && !plainHint.aiPrivate, 'an ordinary one keeps it');

  // A conversation ends when what is private changes, by any route (server/ai.js privateMark), not only Settings.
  const ask = (id) => L.call('POST', '/api/cfo/ask', { question: 'And next month?', id });
  const again = await ask(asked.body.id);
  assert.equal(again.body.id, asked.body.id, 'a conversation carries on while nothing changes');
  sql("UPDATE settings SET value = ? WHERE key = 'ai_private_cats'", JSON.stringify([hidden.id, open.id]));   // as a sync or restore writes it
  const afterSync = await ask(asked.body.id);
  assert.equal(afterSync.status, 200, afterSync.text);
  assert.notEqual(afterSync.body.id, asked.body.id, 'a list changed outside Settings starts it afresh');
  const carry = await ask(afterSync.body.id);
  assert.equal(carry.body.id, afterSync.body.id);
  const list = (await L.call('GET', `/api/transactions?search=${encodeURIComponent(PLAIN)}`)).body;
  const plainId = (list.transactions || list).find((r) => r.merchant === PLAIN).id;
  assert.equal((await L.call('POST', '/api/transactions/categorize', { ids: [plainId], category_id: hidden.id })).status, 200);
  const afterMove = await ask(afterSync.body.id);
  assert.notEqual(afterMove.body.id, afterSync.body.id, 'a purchase moved into a private category starts it afresh');
  sql("INSERT OR REPLACE INTO settings (key, value) VALUES ('recap_cache', ?)", JSON.stringify({ old: { text: 'made up' } }));
  assert.equal((await L.call('PUT', '/api/ai/private', { ids: [hidden.id] })).status, 200);
  const d = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  try { assert.equal(d.prepare("SELECT value FROM settings WHERE key = 'recap_cache'").get().value, '{}', 'the recap\'s saved text is gone'); } finally { d.close(); }
});
