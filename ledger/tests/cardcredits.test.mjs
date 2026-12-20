// Card credits (2026-12-12): what is left of a card's statement credits, matched with money coming in on the card,
// and the fee line. Runs on pretend days so the periods are fixed. Sample names only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');

async function setup(t, today = '2027-03-11', env = {}) {
  const L = await startLedger({ TZ: 'America/Chicago', LEDGER_PRETEND_DATE: `${today}T12:00:00`, NODE_OPTIONS: `--import ${pretend}`, ...env });
  t.after(() => L.stop());
  const a = (await L.call('GET', '/api/accounts')).body;
  const accounts = a.accounts || a;
  const card = accounts.find((x) => x.type === 'credit');
  const checking = accounts.find((x) => x.type === 'checking');
  const c = (await L.call('GET', '/api/categories')).body;
  const cats = Array.isArray(c) ? c : c.categories;
  const other = cats.find((x) => x.kind === 'expense');
  const transfer = cats.find((x) => x.kind === 'transfer');
  const add = async (body) => { const r = await L.call('POST', '/api/card-credits', { account_id: card.id, ...body }); assert.equal(r.status, 200, r.text); return r.body.id; };
  const money = async (merchant, amount, date, direction = 'in', account = card, category = other) => {
    const r = await L.call('POST', '/api/transactions', { date, merchant, amount, category_id: category.id, account_id: account.id, direction, force: true });
    assert.equal(r.status, 200, r.text); return r.body.id;
  };
  const read = async () => { const r = await L.call('GET', `/api/card-credits?account=${card.id}`); assert.equal(r.status, 200, r.text); return r.body; };
  const credit = async (name) => (await read()).cards[0].credits.find((x) => x.name === name);
  // The sample file itself, for what no route makes (a pending bank row, a file from before change 4).
  const sql = (q, ...args) => { const d = new DatabaseSync(path.join(L.dir, 'ledger.db')); try { return d.prepare(q)[/^\s*select/i.test(q) ? 'all' : 'run'](...args); } finally { d.close(); } };
  return { L, card, checking, transfer, add, money, read, credit, sql };
}

test('periods end where they should: month, quarter, half, year, an anniversary year and Feb 29', async (t) => {
  const { add, credit } = await setup(t, '2028-02-29');
  await add({ name: 'Rides', amount: 15, every: 'month' });
  await add({ name: 'Streaming', amount: 20, every: 'quarter' });
  await add({ name: 'Tickets', amount: 150, every: 'half' });
  await add({ name: 'Travel', amount: 300, every: 'year' });
  await add({ name: 'Hotel', amount: 200, every: 'year', year_starts: 6 });
  assert.deepEqual([(await credit('Rides')).ends, (await credit('Rides')).renews], ['2028-02-29', '2028-03-01'], 'a leap-year February ends on the 29th');
  assert.equal((await credit('Streaming')).ends, '2028-03-31');
  assert.equal((await credit('Tickets')).ends, '2028-06-30');
  assert.equal((await credit('Travel')).ends, '2028-12-31');
  assert.deepEqual([(await credit('Hotel')).start, (await credit('Hotel')).ends], ['2027-06-01', '2028-05-31'], 'an anniversary year runs from its month');
});

test('money in on the card is matched by its word, pieces add up, and the cap holds', async (t) => {
  const { add, money, credit, checking } = await setup(t);
  await add({ name: 'Dining', amount: 100, every: 'half', matches: 'dining credit' });
  assert.equal((await credit('Dining')).left, 100, 'nothing used yet');
  await money('SAMPLE DINING CREDIT', 50, '2027-01-20');
  await money('Sample Dining Credit', 30, '2027-03-02');
  let d = await credit('Dining');
  assert.deepEqual([d.used, d.left, d.rows.length], [80, 20, 2], 'two pieces add up');
  await money('SAMPLE DINING CREDIT', 50, '2027-03-05');
  d = await credit('Dining');
  assert.deepEqual([d.used, d.left, d.usedUp], [100, 0, true], 'capped at the amount, and used up');
  await money('SAMPLE DINING CREDIT', 40, '2027-03-06', 'in', checking);
  assert.equal((await credit('Dining')).rows.length, 3, 'money into another account never counts');
  await money('SAMPLE DINING CREDIT', 25, '2026-12-30');
  assert.equal((await credit('Dining')).rows.length, 3, 'the last half-year does not count in this one');
});

test('a row counts for one credit only, and "That wasn\'t it" passes it to the next', async (t) => {
  const { L, add, money, credit } = await setup(t);
  const first = await add({ name: 'Travel', amount: 300, every: 'year', matches: 'credit' });
  await add({ name: 'Hotel', amount: 200, every: 'year', matches: 'hotel' });
  const row = await money('SAMPLE HOTEL CREDIT', 200, '2027-02-10');
  assert.equal((await credit('Travel')).used, 200, 'the first credit whose word it holds takes it');
  assert.equal((await credit('Hotel')).used, 0, 'never counted twice');
  assert.equal((await L.call('POST', `/api/card-credits/${first}/not`, { transaction_id: row })).status, 200);
  assert.deepEqual([(await credit('Travel')).used, (await credit('Hotel')).used], [0, 200], 'said not to be Travel, it goes to Hotel');
  await L.call('POST', `/api/card-credits/${first}/not`, { transaction_id: row, undo: true });
  assert.equal((await credit('Travel')).used, 200, 'and it can be taken back');
});

test('a credit dated on the last day of its period counts in that period', async (t) => {
  const { add, money, credit } = await setup(t, '2027-03-31');
  await add({ name: 'Rides', amount: 15, every: 'month' });
  await money('Sample Rides credit', 15, '2027-03-31');
  const r = await credit('Rides');
  assert.deepEqual([r.used, r.usedUp, r.renews], [15, true, '2027-04-01']);
});

test('the fee line: a typed fee wins, the bank\'s own annual fee row otherwise, never a shop\'s membership fee', async (t) => {
  const { L, card, add, money, read } = await setup(t);
  // A warehouse club or gym charged on the card says "membership fee" too: never the card's fee.
  await money('SAMPLE WAREHOUSE CLUB MEMBERSHIP FEE', 65, '2026-11-01', 'out');
  assert.equal((await read()).cards[0].fee, null, 'a shop\'s membership fee is not the card\'s');
  await money('ANNUAL FEE', 550, '2026-05-01', 'out');
  await money('SAMPLE ANNUAL MEMBERSHIP FEE', 695, '2026-09-01', 'out');
  let c = (await read()).cards[0];
  assert.deepEqual([c.fee.amount, c.fee.from], [695, 'bank'], 'the most recent annual fee row in the last 12 months');
  assert.equal(c.credits.length, 0, 'a card with a fee alone still shows');
  assert.equal((await L.call('PUT', `/api/accounts/${card.id}/annual-fee`, { fee: 95 })).status, 200);
  assert.deepEqual((await read()).cards[0].fee, { amount: 95, from: 'typed' }, 'what the household typed wins: they typed it on purpose');
  assert.equal((await L.call('PUT', `/api/accounts/${card.id}/annual-fee`, { fee: '' })).status, 200);
  assert.equal((await read()).cards[0].fee.from, 'bank', 'cleared, the bank\'s row shows again');
  await add({ name: 'Travel', amount: 300, every: 'year' });
  await money('Sample travel credit', 120, '2027-02-01');
  await money('Sample travel credit', 400, '2027-02-20');
  assert.equal((await read()).cards[0].usedThisYear, 300, 'this year\'s total is capped per period');
  assert.equal((await L.call('PUT', `/api/accounts/${card.id}/annual-fee`, { fee: 'lots' })).status, 400);
});

test('card payments, transfers and the bank\'s pending rows never count; a typed row waiting counts once', async (t) => {
  const { add, money, credit, transfer, sql } = await setup(t);
  await add({ name: 'Travel', amount: 300, every: 'year', matches: 'travel' });
  await money('PAYMENT THANK YOU - TRAVEL REWARDS CARD', 250, '2027-02-01', 'in', undefined, transfer);
  assert.equal((await credit('Travel')).used, 0, 'a card payment in a transfer category is not a credit');
  const paired = await money('Sample travel credit', 40, '2027-02-03');
  sql('UPDATE transactions SET pair = ? WHERE id = ?', paired, paired);
  assert.equal((await credit('Travel')).used, 0, 'one half of a recorded transfer is not a credit');
  sql('UPDATE transactions SET pair = NULL WHERE id = ?', paired);
  sql('DELETE FROM transactions WHERE id = ?', paired);
  // Typed in and waiting for the bank, and the bank's own pending row for the same credit: counted once.
  const typed = await money('Sample travel credit', 100, '2027-03-01');
  sql('UPDATE transactions SET waiting = 1 WHERE id = ?', typed);
  const pending = await money('SAMPLE TRAVEL CREDIT', 100, '2027-03-02');
  sql("UPDATE transactions SET pending = 1, manual = 0, sfin_id = 'p-1' WHERE id = ?", pending);
  let tr = await credit('Travel');
  assert.deepEqual([tr.used, tr.rows.map((r) => r.id)], [100, [typed]], 'the typed row counts; the pending one does not');
  // It posts: the waiting row settles into the bank's (simplefin.js keeps the typed row's id) and the pending one goes.
  sql("UPDATE transactions SET waiting = 0, manual = 0, sfin_id = 'b-1', merchant = 'SAMPLE TRAVEL CREDIT' WHERE id = ?", typed);
  sql('DELETE FROM transactions WHERE id = ?', pending);
  tr = await credit('Travel');
  assert.deepEqual([tr.used, tr.rows.map((r) => r.id)], [100, [typed]], 'still once, under the same row');
});

test('the word is three letters or more, the name included', async (t) => {
  const { L, card, add, money, credit } = await setup(t);
  for (const bad of [{ name: 'TV', amount: 10 }, { name: 'Dining', amount: 10, matches: 'di' }, { name: 'Dining', amount: 10, matches: ' - ' }]) {
    const r = await L.call('POST', '/api/card-credits', { account_id: card.id, ...bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.match(r.body.error, /three letters/);
  }
  await add({ name: 'TV', amount: 10, matches: 'streaming' });
  await money('Sample streaming credit', 10, '2027-03-01');
  assert.equal((await credit('TV')).used, 10, 'a short name is fine with a longer word');
});

test('the dashboard line: the soonest within 14 days with money left, quiet ones skipped', async (t) => {
  const { L, add, read } = await setup(t, '2027-03-20');
  await add({ name: 'Rides', amount: 15, every: 'month' });
  const streaming = await add({ name: 'Streaming', amount: 20, every: 'quarter' });
  await add({ name: 'Travel', amount: 300, every: 'year' });
  let s = (await read()).soon;
  assert.deepEqual([s.first.name, s.first.ends, s.more], ['Streaming', '2027-03-31', 1], 'two end within 14 days (the larger first on the same day); the year one does not');
  assert.equal((await read()).cards[0].credits.find((c) => c.name === 'Travel').near, false);
  await L.call('POST', `/api/card-credits/${streaming}/quiet`, {});
  s = (await read()).soon;
  assert.deepEqual([s.first.name, s.more], ['Rides', 0], '"Don\'t remind me about this one" leaves it off the line');
});

test('what is typed is checked, and removing a credit can be undone', async (t) => {
  const { L, card, checking, add, read } = await setup(t);
  for (const bad of [{ name: '', amount: 10 }, { name: 'Xyz', amount: 0 }, { name: 'Xyz', amount: 10, every: 'weekly' }, { name: 'Xyz', amount: 10, year_starts: 13 }]) {
    assert.equal((await L.call('POST', '/api/card-credits', { account_id: card.id, ...bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal((await L.call('POST', '/api/card-credits', { account_id: checking.id, name: 'Xyz', amount: 10 })).status, 400, 'only on a credit card');
  const id = await add({ name: 'Dining', amount: 100, every: 'half' });
  const gone = await L.call('DELETE', `/api/card-credits/${id}`);
  assert.equal(gone.status, 200);
  assert.equal((await read()).cards[0].credits.length, 0);
  assert.equal((await L.call('POST', '/api/undo', { token: gone.body.undo })).status, 200, 'Undo');
  assert.equal((await read()).cards[0].credits[0]?.name, 'Dining', 'back under its own number');
});

test('Undo brings a credit back with its "That wasn\'t it" rows, never in another credit\'s place', async (t) => {
  const { L, add, money, credit, read, sql } = await setup(t);
  await add({ name: 'Travel', amount: 300, every: 'year', matches: 'credit' });
  const hotel = await add({ name: 'Hotel', amount: 200, every: 'year', matches: 'credit' });
  const row = await money('SAMPLE HOTEL CREDIT', 200, '2027-02-10');
  const travel = (await credit('Travel')).id;
  await L.call('POST', `/api/card-credits/${travel}/not`, { transaction_id: row });
  assert.equal((await credit('Hotel')).used, 200);
  // Remove the newest, add another, then Undo: the new one must not have taken the old one's number (AUTOINCREMENT).
  const goneHotel = await L.call('DELETE', `/api/card-credits/${hotel}`);
  const goneTravel = await L.call('DELETE', `/api/card-credits/${travel}`);
  assert.equal(sql('SELECT COUNT(*) n FROM card_credit_not')[0].n, 0, 'its "not it" rows go with it');
  const dining = await add({ name: 'Dining', amount: 50, every: 'year' });
  assert.ok(dining > hotel, 'a removed credit\'s number is never handed out again');
  assert.equal((await L.call('POST', '/api/undo', { token: goneTravel.body.undo })).status, 200);
  assert.equal((await L.call('POST', '/api/undo', { token: goneHotel.body.undo })).status, 200);
  const names = (await read()).cards[0].credits.map((c) => c.name).sort();
  assert.deepEqual(names, ['Dining', 'Hotel', 'Travel'], 'all three, none lost');
  assert.deepEqual([(await credit('Travel')).used, (await credit('Hotel')).used], [0, 200], '"That wasn\'t it" remembered after Undo');
});

test('removing an account takes its credits\' "not it" rows too, and Undo brings them back', async (t) => {
  const { L, sql } = await setup(t);
  const made = await L.call('POST', '/api/setup/account', { name: 'Sample spare card', type: 'credit', balance: 0 });
  assert.equal(made.status, 200, made.text);
  const id = made.body.id;
  const credit = (await L.call('POST', '/api/card-credits', { account_id: id, name: 'Dining', amount: 50 })).body.id;
  // A real purchase (since 0.2.13 Undo puts back only a mark whose purchase is still there).
  sql('INSERT INTO card_credit_not (credit_id, transaction_id) VALUES (?, ?)', credit, sql('SELECT id FROM transactions ORDER BY id LIMIT 1')[0].id);
  const gone = await L.call('DELETE', `/api/accounts/${id}`);
  assert.equal(gone.status, 200, gone.text);
  assert.deepEqual([sql('SELECT COUNT(*) n FROM card_credits WHERE account_id = ?', id)[0].n, sql('SELECT COUNT(*) n FROM card_credit_not')[0].n], [0, 0], 'nothing left behind');
  assert.equal((await L.call('POST', '/api/undo', { token: gone.body.undo })).status, 200);
  assert.deepEqual([sql('SELECT COUNT(*) n FROM card_credits WHERE account_id = ?', id)[0].n, sql('SELECT COUNT(*) n FROM card_credit_not')[0].n], [1, 1], 'all back');
});

test('a file from before change 4 (no card_credits table yet): the routes answer empty, never an error', async (t) => {
  const { L, sql } = await setup(t);
  sql('DROP TABLE card_credit_not');
  sql('DROP TABLE card_credits');
  const all = await L.call('GET', '/api/card-credits');
  assert.equal(all.status, 200, all.text);
  assert.deepEqual(all.body, { cards: [], soon: null });
  const soon = await L.call('GET', '/api/card-credits/soon');
  assert.deepEqual([soon.status, soon.body], [200, {}]);
});

test('the CFO is given each card\'s own credits, even for two cards with the same name', async (t) => {
  // A stand-in for Claude: it asks for the accounts once, and keeps what Ledger answers.
  let answer = null;
  const ai = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      const sent = JSON.parse(body || '{}');
      const result = (sent.messages || []).flatMap((m) => (Array.isArray(m.content) ? m.content : [])).find((c) => c.type === 'tool_result');
      const reply = (content, stop) => res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: sent.model, content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
      if (!result) return reply([{ type: 'tool_use', id: 'tu_1', name: 'get_accounts', input: {} }], 'tool_use');
      answer = JSON.parse(typeof result.content === 'string' ? result.content : result.content.map((c) => c.text).join(''));
      reply([{ type: 'text', text: 'Here are the figures.' }], 'end_turn');
    });
  });
  await new Promise((ok) => ai.listen(0, '127.0.0.1', ok));
  t.after(() => new Promise((ok) => ai.close(ok)));
  const { L } = await setup(t, '2027-03-11', { ANTHROPIC_BASE_URL: `http://127.0.0.1:${ai.address().port}` });
  assert.equal((await L.call('POST', '/api/recap/settings', { key: `sk-ant-made-up-test-key-${'x'.repeat(24)}` })).status, 200);
  const ids = [];
  for (const name of ['Twin card', 'Twin card']) ids.push((await L.call('POST', '/api/setup/account', { name, type: 'credit', balance: 0 })).body.id);
  await L.call('POST', '/api/card-credits', { account_id: ids[0], name: 'Dining', amount: 100 });
  await L.call('POST', '/api/card-credits', { account_id: ids[1], name: 'Rides', amount: 15, every: 'month' });
  const asked = await L.call('POST', '/api/cfo/ask', { question: 'What is left on my card credits?' });
  assert.equal(asked.status, 200, asked.text);
  assert.ok(answer, 'the stand-in was asked for the accounts');
  const twins = answer.accounts.filter((a) => (a.card_credits || []).length);
  assert.deepEqual(twins.map((a) => a.card_credits.map((c) => c.name)).sort(), [['Dining'], ['Rides']], 'each card its own credits');
  assert.ok(answer.accounts.every((a) => !('id' in a)), 'the card\'s number is not sent');
});

test('card credits sit behind the sign-in, and the widget\'s key does not open them', async (t) => {
  const { L, card } = await setup(t);
  const plain = (method, p, body, headers = {}) => fetch(L.url + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const key = (await L.call('POST', '/api/glance/keys', { name: 'Test phone' })).body.key;
  assert.equal((await plain('POST', '/api/auth/setup', { password: 'a test password 1' })).status, 200);
  for (const [m, p, b] of [['GET', '/api/card-credits'], ['GET', '/api/card-credits/soon'], ['POST', '/api/card-credits', { account_id: card.id, name: 'Dining', amount: 50 }],
    ['PATCH', '/api/card-credits/1', { amount: 1 }], ['DELETE', '/api/card-credits/1'], ['POST', '/api/card-credits/1/quiet', {}], ['POST', '/api/card-credits/1/not', { transaction_id: 1 }],
    ['PUT', `/api/accounts/${card.id}/annual-fee`, { fee: 1 }]]) {
    assert.equal((await plain(m, p, b)).status, 401, `${m} ${p} without a sign-in`);
    assert.equal((await plain(m, p, b, { authorization: `Bearer ${key}` })).status, 401, `${m} ${p} with the widget's key`);
  }
});

test('the security review: "constructor" is no renewal, a card holds 30 credits at most, and Undo never brings a credit back onto a removed card', async (t) => {
  const { L, card, sql } = await setup(t);
  for (const every of ['constructor', '__proto__', 'toString']) {
    assert.equal((await L.call('POST', '/api/card-credits', { account_id: card.id, name: 'Dining', amount: 10, every })).status, 400, every);
  }
  for (let i = 0; i < 30; i++) assert.equal((await L.call('POST', '/api/card-credits', { account_id: card.id, name: `Credit ${i}`, amount: 10 })).status, 200);
  const over = await L.call('POST', '/api/card-credits', { account_id: card.id, name: 'One more', amount: 10 });
  assert.equal(over.status, 400);
  assert.match(over.body.error, /up to 30/);
  const spare = (await L.call('POST', '/api/setup/account', { name: 'Sample spare card', type: 'credit', balance: 0 })).body.id;
  const id = (await L.call('POST', '/api/card-credits', { account_id: spare, name: 'Dining', amount: 50 })).body.id;
  sql('INSERT INTO card_credit_not (credit_id, transaction_id) VALUES (?, 999999)', id);
  const gone = await L.call('DELETE', `/api/card-credits/${id}`);
  assert.equal((await L.call('DELETE', `/api/accounts/${spare}`)).status, 200);
  const back = await L.call('POST', '/api/undo', { token: gone.body.undo });
  assert.notEqual(back.status, 200, 'refused');
  assert.match(back.body.error, /card has been removed/);
  // Undo is one step (undo.js putBack, BEGIN/ROLLBACK): the credit's "not it" row does not come back alone.
  assert.deepEqual([sql('SELECT COUNT(*) n FROM card_credits WHERE id = ?', id)[0].n, sql('SELECT COUNT(*) n FROM card_credit_not WHERE credit_id = ?', id)[0].n], [0, 0], 'nothing half put back');
});

test('a removed transaction takes its "That wasn\'t it" marks with it, so a new row given its number still counts (change 5)', async (t) => {
  const { L, add, money, credit, sql } = await setup(t);
  const id = await add({ name: 'Dining', amount: 100 });
  const first = await money('SAMPLE DINING CREDIT', 40, '2027-03-01');
  assert.equal((await L.call('POST', `/api/card-credits/${id}/not`, { transaction_id: first })).status, 200);
  sql('INSERT INTO bill_unpaired (tx_id, name) VALUES (?, ?)', first, 'Sample bill');
  assert.equal((await credit('Dining')).used, 0, 'not it');
  assert.equal((await L.call('DELETE', `/api/transactions/${first}`)).status, 200);
  assert.deepEqual([sql('SELECT COUNT(*) n FROM card_credit_not')[0].n, sql('SELECT COUNT(*) n FROM bill_unpaired')[0].n], [0, 0], 'both marks went with the row');
  const next = await money('SAMPLE DINING CREDIT', 25, '2027-03-02');
  assert.equal(next, first, 'SQLite handed the number out again');
  assert.equal((await credit('Dining')).used, 25, 'the new row counts');
  assert.equal(sql("SELECT n FROM migrations WHERE n = 5").length, 1, 'change 5 is recorded');
});

test('change 5\'s trigger is made at every start, so a file that arrives with step 5 recorded but no trigger gets it back', async (t) => {
  const env = { TZ: 'America/Chicago', LEDGER_PRETEND_DATE: '2027-03-11T12:00:00', NODE_OPTIONS: `--import ${pretend}` };
  const first = await startLedger(env);
  await first.stop({ keep: true });
  const file = path.join(first.dir, 'ledger.db');
  const d = new DatabaseSync(file);
  d.exec('DROP TRIGGER tx_not_it_ad');
  assert.equal(d.prepare("SELECT COUNT(*) n FROM migrations WHERE n = 5").get().n, 1, 'step 5 is recorded as done');
  d.close();
  const again = await startLedger(env, { dir: first.dir });
  t.after(() => again.stop());
  const check = new DatabaseSync(file);
  try { assert.ok(check.prepare("SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = 'tx_not_it_ad'").get(), 'made again at start'); }
  finally { check.close(); }
});

test('Undo after removing a transaction brings its "That wasn\'t it" marks back, under its own number or a new one', async (t) => {
  const { L, add, money, credit, sql } = await setup(t);
  const id = await add({ name: 'Dining', amount: 100 });
  const mark = async (tx) => {
    assert.equal((await L.call('POST', `/api/card-credits/${id}/not`, { transaction_id: tx })).status, 200);
    sql('INSERT INTO bill_unpaired (tx_id, name) VALUES (?, ?)', tx, 'Sample bill');
  };
  const marks = (tx) => [sql('SELECT COUNT(*) n FROM card_credit_not WHERE transaction_id = ?', tx)[0].n, sql('SELECT COUNT(*) n FROM bill_unpaired WHERE tx_id = ?', tx)[0].n];
  // Back under its own number.
  const a = await money('SAMPLE DINING CREDIT', 40, '2027-03-01');
  await mark(a);
  const gone = await L.call('DELETE', `/api/transactions/${a}`);
  assert.deepEqual(marks(a), [0, 0], 'the trigger took them');
  assert.equal((await L.call('POST', '/api/undo', { token: gone.body.undo })).status, 200);
  assert.deepEqual(marks(a), [1, 1], 'both back');
  assert.equal((await credit('Dining')).used, 0, 'still not it');
  // Back under a new number: its own was handed to a row added in between.
  const b = await money('SAMPLE DINING CREDIT', 30, '2027-03-02');
  await mark(b);
  const gone2 = await L.call('DELETE', `/api/transactions/${b}`);
  const taken = await money('Sample Shop', 5, '2027-03-03');
  assert.equal(taken, b, 'its number was handed out again');
  assert.equal((await L.call('POST', '/api/undo', { token: gone2.body.undo })).status, 200);
  const back = sql("SELECT id FROM transactions WHERE amount = 30 AND merchant = 'SAMPLE DINING CREDIT'")[0].id;
  assert.notEqual(back, b);
  assert.deepEqual(marks(back), [1, 1], 'the marks followed it to its new number');
  assert.deepEqual(marks(b), [0, 0], 'and are not on the row that took its old one');
});

test('Undo of a removed credit never puts a "not it" mark onto another purchase that has since taken its number', async (t) => {
  const { L, add, money, sql } = await setup(t);
  const id = await add({ name: 'Dining', amount: 100 });
  const kept = await money('SAMPLE DINING CREDIT', 10, '2027-03-01');
  const gone = await money('SAMPLE DINING CREDIT', 40, '2027-03-02');
  for (const tx of [kept, gone]) assert.equal((await L.call('POST', `/api/card-credits/${id}/not`, { transaction_id: tx })).status, 200);
  const removed = await L.call('DELETE', `/api/card-credits/${id}`);
  assert.equal((await L.call('DELETE', `/api/transactions/${gone}`)).status, 200);
  const taken = await money('Sample Shop', 5, '2027-03-03');
  assert.equal(taken, gone, 'its number was handed out again');
  assert.equal((await L.call('POST', '/api/undo', { token: removed.body.undo })).status, 200, 'the credit comes back');
  assert.equal(sql('SELECT COUNT(*) n FROM card_credits WHERE id = ?', id)[0].n, 1);
  assert.equal(sql('SELECT COUNT(*) n FROM card_credit_not WHERE transaction_id = ?', kept)[0].n, 1, 'the mark on a purchase still there comes back');
  assert.equal(sql('SELECT COUNT(*) n FROM card_credit_not WHERE transaction_id = ?', taken)[0].n, 0, 'none on the purchase that took the old number');
});

// Audit packet G: a bank connection files every unpaired money-in on a card under Transfer (simplefin.js), so a
// statement credit from the bank sits there. It counts; a payment in the same category still never does.
test('a statement credit from the bank counts though the bank filed it under Transfer; a payment there does not', async (t) => {
  const { L, card, add, credit, transfer, sql } = await setup(t);
  await add({ name: 'Ride credit', amount: 15, every: 'month', matches: 'ride credit' });
  const bankRow = (merchant, amount, date, id) => sql("INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes, sfin_id, manual) VALUES (?, ?, ?, ?, ?, '', ?, 0)", card.id, date, merchant, amount, transfer.id, id);
  bankRow('SAMPLE RIDE CREDIT', 15, '2027-03-04', 'sfin:c-1');
  bankRow('AUTOPAY PAYMENT - THANK YOU RIDE CREDIT CARD', 200, '2027-03-05', 'sfin:p-1');
  await L.call('PUT', '/api/settings', { currency: 'USD' });   // a write, so answers worked out before are worked out again
  const c = await credit('Ride credit');
  assert.equal(c.used, 15, 'the bank\'s credit counts');
  assert.equal(c.rows.length, 1, 'the payment does not');
});

// More of packet G: the payment test is by words, so a merchant's refund holding the credit's
// word counts as before (and "That wasn't it" takes it out), and a reward credit spelled "THANKYOU" still counts.
test('a refund holding the credit\'s word counts until "That wasn\'t it"; "THANKYOU" as one word is not a payment', async (t) => {
  const { L, card, add, credit, sql } = await setup(t);
  await add({ name: 'Ride credit', amount: 50, every: 'month', matches: 'ride credit' });
  const shop = sql("SELECT id FROM categories WHERE kind = 'expense' ORDER BY id LIMIT 1")[0].id;
  const row = (merchant, amount, date, id, cat = null) => { sql("INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes, sfin_id, manual) VALUES (?, ?, ?, ?, ?, '', ?, 0)", card.id, date, merchant, amount, cat ?? sql("SELECT id FROM categories WHERE kind = 'transfer' ORDER BY id LIMIT 1")[0].id, id); return sql('SELECT id FROM transactions WHERE sfin_id = ?', id)[0].id; };
  const refund = row('RIDE CREDIT CO REFUND', 12, '2027-03-04', 'sfin:r-1', shop);
  row('THANKYOU REWARDS RIDE CREDIT', 10, '2027-03-06', 'sfin:t-1');
  await L.call('PUT', '/api/settings', { currency: 'USD' });
  let c = await credit('Ride credit');
  assert.equal(c.used, 22, 'both count');
  assert.equal((await L.call('POST', `/api/card-credits/${c.id}/not`, { transaction_id: refund })).status, 200, 'the refund\'s row offers "That wasn\'t it"');
  c = await credit('Ride credit');
  assert.equal(c.used, 10, 'the reward credit still counts; the refund no longer does');
});

test('money in that says transfer is never a credit used, even holding the credit\'s word', async (t) => {
  const { add, money, credit, transfer, card } = await setup(t);
  await add({ name: 'Travel', amount: 120, every: 'year', matches: 'travel' });
  await money('Travel Transfer', 120, '2027-03-02', 'in', card, transfer);
  assert.equal((await credit('Travel')).used, 0, 'a transfer filed as one does not use the credit');
});
