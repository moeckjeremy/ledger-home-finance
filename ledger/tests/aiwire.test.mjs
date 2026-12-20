// What goes over the wire to an AI (2026-12-12): categories a household keeps private (Settings, AI; setting
// `ai_private_cats`) never reach any AI. Their names, their shops and their bills must be absent from every request
// body, whichever job sends it and whichever AI receives it: Claude through an Anthropic key, another AI on the
// household's own key (chat completions), and Home Assistant's AI Task. The jobs are read from the app's own list
// (GET /api/ai, models.jobs, from JOBS in server/ai.js), so a job added tomorrow fails here until it has a trigger.
// Stand-ins on this machine answer for every AI, and the Ledger runs with tests/no-internet.mjs. Made-up names only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');
const NO_NET = ['--import', './tests/no-internet.mjs'];
const TODAY = '2027-03-11';
const MONTH = TODAY.slice(0, 7);

// The private things: a category, a shop whose purchases are all in it, and a bill filed in it.
const PRIVATE_CAT = 'Zebra Privacy Sample';
const PRIVATE_SHOP = 'Quokka Clinic Sample';
const PRIVATE_BILL = 'Narwhal Bill Sample';
// A purchase typed in for a later day in the private category, which the forecast counts on its day.
const PRIVATE_AHEAD = 'Ibex Optician Sample';
// A side gig's name is the household's own and is swapped for a label before it leaves (server/hidenames.js).
const GIG = 'Gecko Tutoring Sample';
const SECRETS = [PRIVATE_CAT, PRIVATE_SHOP, PRIVATE_BILL, PRIVATE_AHEAD, GIG];
// Ordinary things beside them, so the check is seen to mean something (these do go out).
const OPEN_SHOP = 'Loud Bakery Sample';
const OTHER_SHOP = 'Open Hardware Sample';
const OPEN_BILL = 'Plain Gym Sample';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const PDF = `data:application/pdf;base64,${Buffer.from('%PDF-1.4\n% a made-up document for a test\n%%EOF\n').toString('base64')}`;

// The jobs that go to the household's chosen AI (server/plainai.js) when one is set up; the rest stay on Claude's key.
const PLAIN_JOBS = new Set(['recap', 'categories', 'cfo']);

// One trigger per job in JOBS (server/ai.js): the real route that makes that job send its request.
// `skip: 'reason'` for one that can't fire in a test (none at present).
const TRIGGERS = {
  // server/recap.js:268 (POST /api/recap/refresh)
  recap: async (L) => L.call('POST', `/api/recap/refresh?month=${MONTH}`),
  // server/scan.js:124 (POST /api/transactions/scan): a tiny made-up picture; Ledger adds the category names.
  scan: async (L, h) => L.call('POST', '/api/transactions/scan', { account_id: h.checking.id, image: PNG }),
  // server/catsuggest.js:89 (POST /api/categories/suggest): shops sitting in Other.
  categories: async (L) => L.call('POST', '/api/categories/suggest'),
  // server/setup.js:238 (POST /api/setup/budgets/suggest)
  budgets: async (L) => L.call('POST', '/api/setup/budgets/suggest'),
  // server/logofinder.js:173 (POST /api/logos/finder/run): shop names not yet looked up.
  logos: async (L) => L.call('POST', '/api/logos/finder/run'),
  // server/setup.js:226 (POST /api/setup/work)
  work: async (L) => L.call('POST', '/api/setup/work', { you: 'Teaches third grade', spouse: 'Repairs bicycles on the side' }),
  // server/team.js:186 (POST /api/team/read-name): a tiny made-up logo.
  team: async (L) => L.call('POST', '/api/team/read-name', { image: PNG }),
  // server/cfo.js:593 (POST /api/cfo/ask): on Claude the stand-in calls the data tools; elsewhere the plain bundle.
  cfo: async (L) => L.call('POST', '/api/cfo/ask', { question: 'How is the month going, and what is coming up?' }),
  // server/statements.js:104 (POST /api/statements/read)
  statements: async (L) => L.call('POST', '/api/statements/read', { file: PDF }),
  // server/paystub.js:348 (POST /api/paystub/read)
  paystub: async (L) => L.call('POST', '/api/paystub/read', { file: PDF }),
  // server/paydays.js:175 (POST /api/paydays/read-calendar)
  paydays: async (L) => L.call('POST', '/api/paydays/read-calendar', { file: PDF }),
  // server/logofinder.js:180 (POST /api/logos/draw): the household asks for an icon on one of its private purchases.
  // The page sends the purchase's name; Ledger knows that shop is private.
  icon: async (L) => L.call('POST', '/api/logos/draw', { merchant: PRIVATE_SHOP, request: 'a small blue house' }),
};

async function listen(t, handle) {
  const seen = [];
  const s = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { seen.push({ path: req.url, text: body }); res.setHeader('content-type', 'application/json'); handle(req, res, body); });
  });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => s.close(ok)));
  return { port: s.address().port, seen };
}

// Claude's Messages API. A job with a record_* tool gets that tool called with an answer its route can take; the CFO
// gets every data tool called at once, so what the tools return is sent back in the next request and checked too.
const CFO_CALLS = () => [
  ['get_month_overview', {}], ['get_checking_forecast', {}], ['get_bills', {}], ['get_accounts', {}],
  ['search_transactions', { limit: 100 }], ['search_transactions', { text: 'sample', limit: 100 }],
  ['spending_breakdown', { from: '2026-03-01', to: TODAY, by: 'merchant' }], ['spending_breakdown', { from: '2026-03-01', to: TODAY, by: 'category' }],
  ['spending_breakdown', { from: '2026-03-01', to: TODAY, by: 'month' }], ['get_debt_plan', {}], ['get_savings_goals', {}], ['get_tax_estimate', {}], ['get_investments', {}],
];
const RECORD = {
  record_transactions: { transactions: [] },
  record_categories: { merchants: [] },
  record_budgets: { budgets: [], note: '' },
  record_websites: { merchants: [] },
  record_work: { educator_you: true, educator_spouse: false, retired: false, self_employed: true, ideas: [] },
  record_icon: { svg: '<svg viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#4a93ea"/></svg>' },
  record_statement: { institution: '', account_name: '', last4: '', kind: 'bank_account', period_start: '', period_end: '', previous_balance: -1, new_balance: 0, payments: -1, purchases: -1, fees: -1, interest_charged: -1, principal_paid: -1, minimum_payment: -1, apr: -1, promo_apr: -1, promo_expires: '', transactions: [], unsure: '' },
  record_pay_stub: { employer: '', pay_date: '', frequency: 'biweekly', gross_this: 1, gross_ytd: -1, pretax_this: -1, pretax_ytd: -1, federal_this: -1, federal_ytd: -1, state_this: -1, state_ytd: -1, unsure: '' },
  record_pay_dates: { pay_dates: [], unsure: '' },
};
async function claudeStandIn(t) {
  return listen(t, (_req, res, body) => {
    let sent = {};
    try { sent = JSON.parse(body || '{}'); } catch { /* answered anyway */ }
    const reply = (content, stop) => res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: sent.model || 'claude-haiku-5-5', content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
    const tools = (sent.tools || []).map((x) => x.name);
    const answered = (sent.messages || []).some((m) => Array.isArray(m.content) && m.content.some((c) => c.type === 'tool_result'));
    if (tools.includes('get_checking_forecast')) {
      if (answered) return reply([{ type: 'text', text: 'Here is how the month is going.' }], 'end_turn');
      return reply(CFO_CALLS().map(([name, input], i) => ({ type: 'tool_use', id: `tu_${i}`, name, input })), 'tool_use');
    }
    const rec = tools.find((n) => RECORD[n]);
    if (rec) return reply([{ type: 'tool_use', id: 'tu_r', name: rec, input: RECORD[rec] }], 'tool_use');
    reply([{ type: 'text', text: 'A calm month so far.' }], 'end_turn');
  });
}

// Another AI on the household's own key: the common chat-completions format.
const OTHER_KEY = 'made-up-other-key-123';
async function otherStandIn(t) {
  return listen(t, (req, res, body) => {
    if (req.url.endsWith('/models')) return res.end(JSON.stringify({ object: 'list', data: [{ id: 'model-a' }] }));
    let asked = '';
    try { asked = JSON.stringify(JSON.parse(body).messages || []); } catch { /* answered anyway */ }
    const text = /single word: ready/.test(asked) ? 'ready' : /JSON only/.test(asked) ? '[]' : 'A calm month so far.';
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: text } }], usage: { prompt_tokens: 5, completion_tokens: 5 } }));
  });
}

// Home Assistant's AI Task, through the stand-in address and token server/haai.js honors for tests.
const HA_TOKEN = 'made-up-ha-token';
async function haStandIn(t) {
  return listen(t, (req, res, body) => {
    if (req.method === 'GET' && req.url === '/states') return res.end(JSON.stringify([{ entity_id: 'ai_task.sample_ai', state: 'unknown', attributes: { friendly_name: 'Sample AI' } }]));
    if (req.method === 'POST' && req.url.startsWith('/services/ai_task/generate_data')) {
      let asked = '';
      try { asked = String(JSON.parse(body).instructions || ''); } catch { /* answered anyway */ }
      const data = /single word: ready/.test(asked) ? 'ready' : /JSON only/.test(asked) ? '[]' : 'A calm month so far.';
      return res.end(JSON.stringify({ service_response: { data } }));
    }
    res.statusCode = 404; res.end('{}');
  });
}

// A sample household with one private category holding a shop's purchases and a bill, and ordinary things beside it.
async function household(t, env) {
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: `${TODAY}T12:00:00`, NODE_OPTIONS: `--import ${pretend}`, ...env }, { args: NO_NET });
  t.after(() => L.stop());
  const sql = (q, ...args) => { const d = new DatabaseSync(path.join(L.dir, 'ledger.db')); try { return d.prepare(q).run(...args); } finally { d.close(); } };
  const made =await L.call('POST', '/api/categories', { name: PRIVATE_CAT, icon: '🦓' });
  assert.equal(made.status, 200, made.text);
  const cats = (await L.call('GET', '/api/categories')).body;
  const hidden = cats.find((c) => c.name === PRIVATE_CAT);
  const other = cats.find((c) => c.name === 'Other' || c.key === 'Other');
  const open = cats.find((c) => c.kind === 'expense' && c.id !== hidden.id && c.id !== other?.id);
  assert.ok(hidden && other && open, 'the sample has an Other category and an ordinary one');
  const all = (await L.call('GET', '/api/accounts')).body;
  const checking = (all.accounts || all).find((a) => a.type === 'checking');
  assert.ok(checking, 'the sample has a checking account');
  const buy = async (date, merchant, amount, category) => {
    const r = await L.call('POST', '/api/transactions', { date, merchant, amount, category_id: category.id, account_id: checking.id, direction: 'out', force: true });
    assert.equal(r.status, 200, r.text);
  };
  // Large enough to be among the month's largest purchases, and spread over months the budget suggestions read.
  for (const date of [TODAY, '2027-03-02', '2027-02-14', '2027-01-20', '2026-12-18']) await buy(date, PRIVATE_SHOP, 2950, hidden);
  for (const date of [TODAY, '2027-02-15']) await buy(date, OPEN_SHOP, 2900, open);
  await buy('2027-03-09', OTHER_SHOP, 42, other);
  // Typed-in purchases wait for the bank; all but today's are made the bank's own rows, as most purchases are,
  // so both kinds are offered to every job (category suggestions read only the bank's).
  sql(`UPDATE transactions SET manual = 0, waiting = 0 WHERE merchant IN (?, ?, ?) AND date < ?`, PRIVATE_SHOP, OPEN_SHOP, OTHER_SHOP, TODAY);
  await buy('2027-03-18', PRIVATE_AHEAD, 64.2, hidden);
  for (const [name, cat, day, amount] of [[PRIVATE_BILL, hidden, 15, 180], [OPEN_BILL, open, 16, 45]]) {
    const r = await L.call('POST', '/api/recurrings', { name, amount, day, category_id: cat.id });
    assert.equal(r.status, 200, r.text);
  }
  assert.equal((await L.call('PUT', '/api/gig', { name: GIG })).status, 200);
  const set = await L.call('PUT', '/api/ai/private', { ids: [hidden.id] });
  assert.equal(set.status, 200, set.text);
  assert.deepEqual(set.body.private, [hidden.id], 'the category is kept private');
  assert.equal((await L.call('POST', '/api/recap/settings', { key: `sk-ant-made-up-test-key-${'x'.repeat(24)}` })).status, 200);
  return { L, checking };
}

const excerpt = (text, at, len) => text.slice(Math.max(0, at - 140), at + len + 60).replace(/\s+/g, ' ');

// Runs every job once and returns, per job, what each stand-in received; fails on a job with no trigger.
async function runAll(t, L, h, standIns) {
  const jobs = (await L.call('GET', '/api/ai')).body?.models?.jobs?.map((j) => j.id) || [];
  assert.ok(jobs.length >= 12, `the app lists its AI jobs (GET /api/ai, models.jobs): got ${jobs.length}`);
  const missing = jobs.filter((id) => !TRIGGERS[id]);
  assert.deepEqual(missing, [], `every AI job in JOBS (server/ai.js) needs a trigger in TRIGGERS here: ${missing.join(', ')}`);
  const out = [];
  for (const id of jobs) {
    const trigger = TRIGGERS[id];
    if (trigger.skip) { t.diagnostic(`skipped ${id}: ${trigger.skip}`); continue; }
    for (const s of Object.values(standIns)) s.seen.length = 0;
    const r = await trigger(L, h);
    const got = Object.fromEntries(Object.entries(standIns).map(([name, s]) => [name, s.seen.map((x) => x.text)]));
    out.push({ id, status: r.status, reply: r.text.slice(0, 200), got });
  }
  return out;
}

function leaksIn(runs, pathName) {
  const leaks = [];
  for (const run of runs) {
    for (const [to, bodies] of Object.entries(run.got)) {
      bodies.forEach((text, n) => {
        const low = text.toLowerCase();
        for (const s of SECRETS) {
          const at = low.indexOf(s.toLowerCase());
          if (at >= 0) leaks.push(`${pathName} · ${run.id} → ${to} (request ${n + 1}): "${s}" … ${excerpt(text, at, s.length)}`);
        }
      });
    }
  }
  return leaks;
}

async function check(t, pathName, L, h, standIns, plainTo) {
  const runs = await runAll(t, L, h, standIns);
  // Each job reached an AI, so a trigger that silently does nothing is caught.
  const silent = runs.filter((r) => !Object.values(r.got).some((b) => b.length)).map((r) => `${r.id} (answered ${r.status}: ${r.reply})`);
  // On another AI, the basic jobs must have gone there and not to Claude, or that path wasn't tested.
  const wrongWay = plainTo ? runs.filter((r) => PLAIN_JOBS.has(r.id) && !r.got[plainTo].length).map((r) => r.id) : [];
  const all = runs.flatMap((r) => Object.values(r.got).flat()).join('\n').toLowerCase();
  const leaks = leaksIn(runs, pathName);
  for (const l of leaks) t.diagnostic(l);
  assert.deepEqual(silent, [], `${pathName}: every job sent at least one request`);
  assert.deepEqual(wrongWay, [], `${pathName}: the basic jobs went to ${plainTo}`);
  assert.ok(all.includes(OPEN_SHOP.toLowerCase()), `${pathName}: an ordinary shop does reach the AI, so the check means something`);
  assert.ok(all.includes(OTHER_SHOP.toLowerCase()), `${pathName}: a shop in Other does reach the AI`);
  assert.deepEqual(leaks, [], `${pathName}: nothing private reached an AI`);
}

test('Claude: no job sends a private category, its shops or its bills', async (t) => {
  const claude = await claudeStandIn(t);
  const { L, checking } = await household(t, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${claude.port}` });
  await check(t, 'Claude', L, { checking }, { claude }, null);
});

test('another AI on the household\'s own key: the basic jobs go there, and nothing private goes anywhere', async (t) => {
  const claude = await claudeStandIn(t);
  const other = await otherStandIn(t);
  const { L, checking } = await household(t, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${claude.port}` });
  const on = await L.call('PUT', '/api/ai/other', { service: 'own', url: `http://127.0.0.1:${other.port}/v1`, key: OTHER_KEY, model: 'model-a' });
  assert.equal(on.status, 200, on.text);
  assert.equal(on.body.on, true);
  await check(t, 'Other AI', L, { checking }, { claude, other }, 'other');
});

test('Home Assistant\'s AI: the basic jobs go there, and nothing private goes anywhere', async (t) => {
  const claude = await claudeStandIn(t);
  const ha = await haStandIn(t);
  const { L, checking } = await household(t, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${claude.port}`, LEDGER_HA_URL: `http://127.0.0.1:${ha.port}`, LEDGER_HA_TOKEN: HA_TOKEN });
  const on = await L.call('PUT', '/api/ai/ha', { entity: 'ai_task.sample_ai' });
  assert.equal(on.status, 200, on.text);
  assert.equal(on.body.on, true);
  await check(t, 'Home Assistant', L, { checking }, { claude, ha }, 'ha');
});
