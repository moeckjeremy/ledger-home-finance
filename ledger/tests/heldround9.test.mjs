// The list of changes not made (server/localmark.js), round 9: a category is named as it was when the change was made,
// never looked up in the Ledger here now; a set-aside file whose entries don't read (a null among them) is kept byte
// for byte and listed once as damage while the entries that read go on, so it never holds the catch-up for good; and an
// edit that set what was saved in a goal to 0 says so. Throwaway Ledgers on this machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startLedger } from './helpers.mjs';
import { dbRun } from './overlaphelp.mjs';

const env = { LEDGER_LOCAL_SECRET: 'r'.repeat(40) };
const held = async (L) => (await L.call('GET', '/api/replay/held')).body.items;
const read = (L, rows) => L.call('POST', '/api/replay/held/read', { keys: rows.map((x) => x.key) });
const hashOf = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);
const note = (i, m, p, b, more = {}) => ({ t: 1_700_000_000_000 + i * 1000, top: {}, m, p, b, w: crypto.randomBytes(6).toString('hex'), ...more });
const row = (key, text) => ({ key, t: 5, removed: false, text, label: text });

test('round 9: a category is named as it was when the change was made, never by its number in the Ledger here now', async (t) => {
  let L = await startLedger(env);
  t.after(() => L.stop());
  const { dir } = L;
  const [a, b] = dbRun(L, (d) => d.prepare("SELECT id, name FROM categories WHERE kind = 'expense' ORDER BY id LIMIT 2").all());
  const acct = dbRun(L, (d) => d.prepare('SELECT id FROM accounts ORDER BY id LIMIT 1').get());
  // Noted as it is made: the note carries the category's name.
  fs.writeFileSync(path.join(dir, 'unsent.jsonl'), '');
  assert.equal((await L.call('POST', '/api/transactions', { date: '2026-12-01', merchant: 'Named shop', amount: 3, category_id: a.id, account_id: acct.id })).status < 300, true);
  let made;
  for (let i = 0; i < 50 && !made; i++) { await new Promise((go) => setTimeout(go, 40)); made = fs.readFileSync(path.join(dir, 'unsent.jsonl'), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x)).find((e) => e.p === '/transactions'); }
  assert.equal(made?.cn, a.name, 'the note names its category');
  await L.stop({ keep: true });
  // Set aside and met in a Ledger where that number is another category: the name from the note, not this Ledger's.
  const notes = [
    note(0, 'PATCH', '/transactions/5', { category_id: b.id }, { cn: 'A name from the old Ledger' }),
    note(1, 'POST', '/transactions', { merchant: 'Old shop', amount: 7, category_id: b.id }, { cn: 'Groceries then' }),
    note(2, 'PATCH', '/transactions/6', { category_id: b.id }),
  ];
  fs.writeFileSync(path.join(dir, 'unsent.jsonl'), notes.map((e) => JSON.stringify(e) + '\n').join(''));
  fs.writeFileSync(path.join(dir, 'unsent.elsewhere'), '');
  L = await startLedger(env, { dir });
  const rows = await held(L);
  const by = (i) => rows.find((x) => x.key === notes[i].w);
  assert.equal(by(0).cat, 'A name from the old Ledger');
  assert.equal(by(1).cat, 'Groceries then');
  assert.equal(by(1).amount, 7);
  assert.equal(by(2).cat, undefined, 'without its name the category is not guessed');
  for (const x of rows) assert.notEqual(x.cat, b.name, 'this Ledger\'s category is never shown as the person\'s choice');
});

test('round 9: a set-aside file whose entries don\'t read is kept byte for byte, listed once, and the entries that read go on', async (t) => {
  let L = await startLedger(env);
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  const good = note(0, 'POST', '/goals', { name: 'Kept goal', target: 10 });
  const cases = [
    ['rows, a null alone', 'unsent.leftover-1700000000051-n.rows.json', '[null]', [], null],
    ['rows, a good one beside a null', 'unsent.leftover-1700000000052-n.rows.json', JSON.stringify([row('r-ok', 'the savings goal “Row kept” you added'), null, 3]), ['r-ok'], null],
    ['a batch, a null alone', 'unsent.leftover-1700000000053.replaying.json', JSON.stringify({ since: 0, mine: [null], all: [null] }), [], null],
    ['a batch, a good note beside a null', 'unsent.leftover-1700000000054.replaying.json', JSON.stringify({ since: 0, mine: [good, null], all: [good, null] }), [good.w], null],
    ['a batch beside its journal', 'unsent.leftover-1700000000055.replaying.json', JSON.stringify({ since: 0, mine: [null], all: [null, 'x'] }), [], 'unsent.leftover-1700000000055.jsonl'],
  ];
  for (const [what, file, text, keys, journal] of cases) {
    const bytes = Buffer.from(text);
    fs.writeFileSync(path.join(dir, file), bytes);
    const beside = note(1, 'POST', '/goals', { name: 'Beside it', target: 5 });
    if (journal) fs.writeFileSync(path.join(dir, journal), JSON.stringify(beside) + '\n');
    L = await startLedger(env, { dir });
    assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200, `${what}: the replay goes on`);
    const rows = await held(L);
    const damage = `damaged:aside-${hashOf(bytes)}`;
    assert.equal(rows.filter((x) => x.key === damage).length, 1, `${what}: one damage row: ${JSON.stringify(rows.map((x) => x.key))}`);
    for (const k of keys) assert.equal(rows.filter((x) => x.key === k).length, 1, `${what}: ${k} is listed once`);
    if (journal) assert.ok(rows.some((x) => x.key === beside.w), `${what}: the journal's change is listed too`);
    assert.ok(fs.readFileSync(path.join(dir, `held.damaged-${hashOf(bytes)}.json`)).equals(bytes), `${what}: the copy is the bytes`);
    assert.ok(!fs.existsSync(path.join(dir, file)), `${what}: the file is gone`);
    assert.equal((await read(L, rows)).status, 200);
    await L.stop({ keep: true });
    L = await startLedger(env, { dir });
    assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200, `${what}: and after a restart`);
    assert.deepEqual((await held(L)).map((x) => x.key), [], `${what}: nothing listed again`);
    await L.stop({ keep: true });
  }
});

test('round 9: an edit that set a goal\'s savings to 0 says 0; a new goal starting at 0 says nothing', async (t) => {
  let L = await startLedger(env);
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  const notes = [
    note(0, 'PATCH', '/goals/3', { name: 'Trip', target: 500, saved: 0, target_date: '2027-12-20' }),
    note(1, 'POST', '/goals', { name: 'New', target: 300, saved: 0 }),
  ];
  fs.writeFileSync(path.join(dir, 'unsent.jsonl'), notes.map((e) => JSON.stringify(e) + '\n').join(''));
  fs.writeFileSync(path.join(dir, 'unsent.elsewhere'), '');
  L = await startLedger(env, { dir });
  const rows = await held(L);
  const by = (i) => rows.find((x) => x.key === notes[i].w);
  assert.equal(by(0).saved, 0);
  assert.equal(by(0).due, '2027-12-20');
  assert.equal(by(1).saved, undefined);
});
