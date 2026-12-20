// The list of changes not made, second round (server/localmark.js): rows set aside from a Ledger no longer here drain
// in order however many there are, keep the names their replay gave them, top the list up as it is read; a note is
// written whole or not at all; erase takes only Ledger's own set-aside files; a list that can't be read is answered,
// never thrown into the error log. Throwaway Ledgers on this machine; the replay list is empty, so all is held.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startLedger } from './helpers.mjs';
import { dbRun, set, setting } from './overlaphelp.mjs';

const SECRET = 'h'.repeat(40);
const journal = (L) => path.join(L.dir, 'unsent.jsonl');
const held = async (L) => (await L.call('GET', '/api/replay/held')).body.items;
const read = (L, rows) => L.call('POST', '/api/replay/held/read', { keys: rows.map((x) => x.key) });
const name = (x) => x.text.match(/“([\w ]+)”/)?.[1];
const goalNote = (n, i, w = true) => ({ t: 1_700_000_000_000 + i, top: {}, m: 'POST', p: '/goals', b: { name: n, target: 10 }, ...(w ? { w: crypto.randomBytes(6).toString('hex') } : {}) });
const lefts = (L) => fs.readdirSync(L.dir).filter((n) => /^unsent\.(leftover-|elsewhere)/.test(n));
async function restartOver(L, env, opts = {}) { const { dir } = L; await L.stop({ keep: true }); fs.writeFileSync(path.join(dir, 'unsent.elsewhere'), ''); return startLedger(env, { dir, ...opts }); }

test('HL-2: more set aside than the read keys kept: every change listed exactly once, the file drains, catch-up goes on', async (t) => {
  const env = { LEDGER_LOCAL_SECRET: SECRET, LEDGER_HELD_MOST: '2', LEDGER_READ_KEPT: '4' };
  let L = await startLedger(env);
  t.after(() => L.stop());
  const names = Array.from({ length: 11 }, (_, i) => `Left ${String.fromCharCode(65 + i)}`);
  fs.writeFileSync(journal(L), names.map((n, i) => JSON.stringify(goalNote(n, i)) + '\n').join(''));
  L = await restartOver(L, env);
  const seen = [];
  for (let round = 0; round < 12; round++) {
    const rows = await held(L);
    if (!rows.length) break;
    seen.push(...rows.map(name));
    assert.equal((await read(L, rows)).status, 200);
    if (round % 3 === 2) { const { dir } = L; await L.stop({ keep: true }); L = await startLedger(env, { dir }); }
  }
  assert.deepEqual(seen, names, 'each once, in order');
  assert.deepEqual(lefts(L), [], 'the file is gone');
  assert.equal((await L.call('POST', '/api/goals', { name: 'After', target: 1 })).status, 200);
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200);
  assert.deepEqual((await held(L)).map(name), ['After'], 'a later change goes through as before');
});

test('HL-3: changes from before ids keep their names through a replay and a Ledger put in place, finished or part-way', async (t) => {
  for (const cap of ['10', '2']) {
    const env = { LEDGER_LOCAL_SECRET: SECRET, LEDGER_HELD_MOST: cap };
    let L = await startLedger(env);
    t.after(() => L.stop());
    fs.writeFileSync(journal(L), ['Old One', 'Old Two', 'Old Three'].map((n, i) => JSON.stringify(goalNote(n, i, false)) + '\n').join(''));
    await L.call('POST', '/api/local/replay', { since: 0 });
    const first = await held(L);
    assert.equal(first.length, cap === '2' ? 2 : 3);
    assert.equal((await read(L, first)).status, 200);
    const shown = first.map(name);
    L = await restartOver(L, env);
    const after = (await held(L)).map(name);
    assert.deepEqual(after, cap === '2' ? ['Old Three'] : [], `cap ${cap}: only what was never shown (${JSON.stringify(shown)} read)`);
    await L.stop();
  }
});

test('HL-3: two changes from before ids, word for word alike, are each listed once and keep apart when set aside', async (t) => {
  const env = { LEDGER_LOCAL_SECRET: SECRET, LEDGER_HELD_MOST: '1' };
  let L = await startLedger(env);
  t.after(() => L.stop());
  const twin = JSON.stringify(goalNote('Twin', 5, false)) + '\n';
  fs.writeFileSync(journal(L), twin + twin);
  await L.call('POST', '/api/local/replay', { since: 0 });
  const first = await held(L);
  assert.deepEqual(first.map(name), ['Twin']);
  assert.equal((await read(L, first)).status, 200);
  L = await restartOver(L, env);
  assert.deepEqual((await held(L)).map(name), ['Twin'], 'the other one, once');
  assert.notEqual((await held(L))[0].key, first[0].key);
});

test('HL-4: rows still set aside fill the list as soon as it is read, and the gate sees them while they wait', async (t) => {
  const env = { LEDGER_LOCAL_SECRET: SECRET, LEDGER_HELD_MOST: '2' };
  let L = await startLedger(env);
  t.after(() => L.stop());
  fs.writeFileSync(journal(L), ['First', 'Second', 'Third'].map((n, i) => JSON.stringify(goalNote(n, i)) + '\n').join(''));
  L = await restartOver(L, env);
  const rows = await held(L);
  assert.deepEqual(rows.map(name), ['First', 'Second']);
  assert.ok(lefts(L).some((n) => /\.rows\.json$/.test(n)), 'the rest waits in a file the app counts as unread');
  const r = await read(L, rows);
  assert.deepEqual(r.body.items.map(name), ['Third'], 'listed as the others are read');
  assert.deepEqual(lefts(L), []);
});

// A write to the notes that writes part of what it was given, then fails.
const faults = String.raw`
import fs from 'node:fs';
import path from 'node:path';
const dir = process.env.LEDGER_DATA_DIR, on = () => fs.existsSync(path.join(dir, 'fault-short'));
const open = fs.openSync, write = fs.writeSync, mine = new Set(), part = new Set();
fs.openSync = function (p, ...r) { const fd = open(p, ...r); if (String(p).endsWith('/unsent.jsonl')) mine.add(fd); else mine.delete(fd); return fd; };
fs.writeSync = function (fd, data, ...r) {
  if (on() && mine.has(fd) && Buffer.isBuffer(data)) {
    if (part.has(fd)) { part.delete(fd); throw Object.assign(new Error('made-up full disk'), { code: 'ENOSPC' }); }
    part.add(fd); const [at = 0, len = data.length - at] = r; return write(fd, data, at, Math.min(10, len));
  }
  return write(fd, data, ...r);
};`;

test('HL-5: a note written only in part refuses its change, an edit and an add alike, and leaves the list whole', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET }, { args: ['--import', 'data:text/javascript,' + encodeURIComponent(faults)] });
  t.after(() => L.stop());
  const g = await L.call('POST', '/api/goals', { name: 'Kept', target: 5 });
  assert.equal(g.status, 200);
  const id = dbRun(L, (d) => d.prepare("SELECT id FROM goals WHERE name = 'Kept'").get().id);
  const ids = dbRun(L, (d) => ({ cat: d.prepare("SELECT min(id) n FROM categories WHERE kind = 'expense'").get().n, acct: d.prepare("SELECT min(id) n FROM accounts").get().n }));
  fs.writeFileSync(path.join(L.dir, 'fault-short'), '');
  const edit = await L.call('PATCH', `/api/goals/${id}`, { name: 'Renamed', target: 5 });
  const add = await L.call('POST', '/api/transactions', { merchant: 'Short Shop', date: '2026-12-01', amount: 2, category_id: ids.cat, account_id: ids.acct });
  fs.rmSync(path.join(L.dir, 'fault-short'));
  assert.deepEqual([edit.status, add.status], [503, 503], `${edit.text} / ${add.text}`);
  assert.deepEqual(dbRun(L, (d) => ({ goal: d.prepare('SELECT name FROM goals WHERE id = ?').get(id).name, adds: d.prepare("SELECT COUNT(*) n FROM transactions WHERE merchant = 'Short Shop'").get().n })), { goal: 'Kept', adds: 0 });
  const text = fs.readFileSync(journal(L), 'utf8');
  assert.ok(text.endsWith('\n') && text.trim().split('\n').every((l) => JSON.parse(l)), 'every line whole');
  assert.equal((await L.call('POST', '/api/goals', { name: 'Later', target: 1 })).status, 200);
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200, 'catch-up goes on');
});

test('HL-7: erase takes Ledger\'s own set-aside files and nothing named like them', async (t) => {
  const CODE = 'hl7-setup-code', PASSWORD = 'hl7 test password';
  const L = await startLedger({ LEDGER_SETUP_CODE: CODE });
  t.after(() => L.stop());
  assert.equal((await L.call('POST', '/api/auth/setup', { code: CODE, password: PASSWORD })).status, 200);
  const login = await fetch(L.url + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const ours = ['unsent.elsewhere', 'unsent.damaged.txt', 'unsent.leftover-1.jsonl', 'unsent.leftover-1.replaying.json', 'unsent.leftover-1-n.rows.json', 'unsent.leftover-1-b.rows.json', 'unsent.leftover-1-n.rows.json.tmp', 'unsent.leftover-1-b.rows.json.tmp'];
  // Names Ledger never makes: a letter on a list or a replay, none on rows, a copy of a file it only ever renames.
  const theirs = ['unsent.leftover-123.notes', 'unsent.leftover-1.jsonl.bak', 'unsent.leftover-x.jsonl', 'unsent.leftover-123-n.jsonl', 'unsent.leftover-123-b.replaying.json', 'unsent.leftover-123.rows.json', 'unsent.leftover-1.jsonl.tmp', 'unsent.leftover-1.replaying.json.tmp', 'unsent.leftover-1.rows.json.tmp'];
  for (const n of [...ours, ...theirs]) fs.writeFileSync(path.join(L.dir, n), 'x');
  const r = await fetch(L.url + '/api/auth/erase', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ confirm: 'delete everything', password: PASSWORD }) });
  assert.equal(r.status, 200, await r.text());
  // Erase runs once its answer has gone: wait until the Ledger itself is gone.
  // It removes one file after another, so wait until every one of Ledger's own is gone (up to 15 s on a busy machine).
  for (let i = 0; i < 300 && fs.readdirSync(L.dir).some((n) => ours.includes(n) || /\.db$/.test(n)); i++) await new Promise((ok) => setTimeout(ok, 50));
  const left = new Set(fs.readdirSync(L.dir));
  assert.deepEqual(ours.filter((n) => left.has(n)), [], 'Ledger\'s own are gone');
  assert.deepEqual(theirs.filter((n) => !left.has(n)), [], 'the others stay');
});

test('a list that doesn\'t parse is answered with a row saying so, its bytes kept aside, and nothing written to the Ledger', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
  t.after(() => L.stop());
  fs.writeFileSync(path.join(L.dir, 'held.json'), '{ not whole');
  const count = () => dbRun(L, (d) => d.prepare('SELECT COUNT(*) n FROM error_log').get().n);
  const before = count();
  const r = await L.call('GET', '/api/replay/held');
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.items.length, 1);
  assert.match(r.body.items[0].text, /couldn.t read part of its record of changes/);
  const copies = fs.readdirSync(L.dir).filter((n) => /^held\.damaged-[0-9a-f]{16}\.json$/.test(n));
  assert.equal(copies.length, 1);
  assert.equal(fs.readFileSync(path.join(L.dir, copies[0]), 'utf8'), '{ not whole', 'the bytes kept as they were');
  assert.equal(count(), before, 'no row written');
});

test('one function names every note on the list: every row made from a note takes its name from noteKeys', () => {
  const src = fs.readFileSync(new URL('../server/localmark.js', import.meta.url), 'utf8');
  const calls = [...src.matchAll(/heldItem\((?!f\))([^\n]*)/g)].map((m) => m[1]);
  assert.ok(calls.length >= 3, calls.join('\n'));
  for (const c of calls) assert.match(c, /key: named\[/, c);
  assert.doesNotMatch(src, /`\$\{batchId\}:\$\{f\.k\}`/, 'no name from a batch and a place');
});

test('a line cut off by a stop: the next note starts on its own line, the cut line is listed, and once read the device catches up', async (t) => {
  let L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
  t.after(() => L.stop());
  assert.equal((await L.call('POST', '/api/goals', { name: 'Before', target: 5 })).status, 200);
  fs.appendFileSync(journal(L), '{"t":1,"m":"POST","p":"/go');
  assert.equal((await L.call('POST', '/api/goals', { name: 'After', target: 5 })).status, 200);
  const raw = fs.readFileSync(journal(L), 'utf8');
  assert.deepEqual(raw.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l).b?.name || 'top'; } catch { return 'cut'; } }), ['Before', 'cut', 'After'], 'the later note is whole');
  const first = await L.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(first.status, 503, 'reported');
  assert.equal(fs.readFileSync(journal(L), 'utf8'), raw, 'and the list of changes kept as it is');
  const { dir } = L; await L.stop({ keep: true }); L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET }, { dir });
  const rows = await held(L);
  assert.equal(rows.length, 1, JSON.stringify(rows));
  assert.match(rows[0].text, /couldn.t read part of its record of changes/);
  assert.equal(rows[0].label, 'A change that was cut off');
  assert.equal((await read(L, rows)).status, 200);
  assert.ok(fs.readFileSync(path.join(L.dir, 'unsent.damaged.txt'), 'utf8').includes('"p":"/go'), 'a copy kept beside it');
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200, 'the device catches up again');
  assert.deepEqual((await held(L)).map(name).sort(), ['After', 'Before']);
});

test('HL-3: a replay read in parts, then a Ledger put in place: only what it never listed comes back, and nothing from before its start', async (t) => {
  const env = { LEDGER_LOCAL_SECRET: SECRET, LEDGER_HELD_MOST: '2', LEDGER_READ_KEPT: '4' };
  let L = await startLedger(env);
  t.after(() => L.stop());
  // One change already in iCloud (at or before \`since\`), then eight the replay goes through.
  const names = ['Before', ...Array.from({ length: 8 }, (_, i) => `Part ${i + 1}`)];
  const notes = names.map((n, i) => goalNote(n, i));
  fs.writeFileSync(journal(L), notes.map((n) => JSON.stringify(n) + '\n').join(''));
  const since = notes[0].t;
  const seen = [];
  for (let round = 0; round < 3; round++) {
    await L.call('POST', '/api/local/replay', { since });
    const rows = await held(L);
    assert.equal(rows.length, 2, `round ${round + 1}: two listed`);
    seen.push(...rows.map(name));
    assert.equal((await read(L, rows)).status, 200);
  }
  assert.deepEqual(seen, names.slice(1, 7), 'six read, in order');
  assert.ok(fs.existsSync(path.join(L.dir, 'unsent.replaying.json')), 'the replay is not finished');
  L = await restartOver(L, env);
  const after = [];
  for (let round = 0; round < 4; round++) { const rows = await held(L); if (!rows.length) break; after.push(...rows.map(name)); await read(L, rows); }
  assert.deepEqual(after, ['Part 7', 'Part 8'], 'only the two never listed; none read before, and not the change from before the start');
  assert.deepEqual(lefts(L), []);
});

test('HL-4: a list set aside with a cut line in it: its changes and the cut line are listed, and once read nothing waits', async (t) => {
  const env = { LEDGER_LOCAL_SECRET: SECRET };
  let L = await startLedger(env);
  t.after(() => L.stop());
  const cut = JSON.stringify(goalNote('Cut', 5)).slice(0, 30);
  fs.writeFileSync(journal(L), JSON.stringify(goalNote('Kept One', 1)) + '\n' + cut + '\n' + JSON.stringify(goalNote('Kept Two', 2)) + '\n');
  fs.writeFileSync(path.join(L.dir, 'unsent.leftover-123.notes'), 'not Ledger\'s');
  L = await restartOver(L, env);
  const rows = await held(L);
  assert.deepEqual(rows.map((x) => x.label === 'A change that was cut off' ? 'cut' : name(x)).sort(), ['Kept One', 'Kept Two', 'cut'], JSON.stringify(rows.map((x) => x.label)));
  assert.equal((await read(L, rows)).status, 200);
  assert.deepEqual(await held(L), [], 'nothing left to read');
  assert.deepEqual(lefts(L), ['unsent.leftover-123.notes'], 'nothing of Ledger\'s waits; the other file is left alone');
  assert.ok(fs.readFileSync(path.join(L.dir, 'unsent.damaged.txt'), 'utf8').includes(cut), 'the cut line is kept beside the Ledger');
  assert.equal((await L.call('POST', '/api/goals', { name: 'After', target: 1 })).status, 200);
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200, 'and catching up goes on');
});

test('HL-3: a replay stopped after taking its batch but before emptying the list, then a Ledger put in place: only changes after its start come back, each once', async (t) => {
  const env = { LEDGER_LOCAL_SECRET: SECRET };
  let L = await startLedger(env);
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  // Before the replay's start (already in the Ledger the household has), after it, and one noted after the batch.
  const old = goalNote('Covered already', 0), newer = goalNote('Newer one', 2000), later = goalNote('Noted after the batch', 4000);
  const since = old.t + 1000;
  fs.writeFileSync(path.join(dir, 'unsent.replaying.json'), JSON.stringify({ batch: 'b1', since, all: [old, newer], mine: [newer], top: null, done: false }));
  fs.writeFileSync(path.join(dir, 'unsent.jsonl'), [old, newer, later].map((e) => JSON.stringify(e) + '\n').join(''));
  fs.writeFileSync(path.join(dir, 'unsent.elsewhere'), '');
  L = await startLedger(env, { dir });
  const rows = await held(L);
  assert.deepEqual(rows.map(name).sort(), ['Newer one', 'Noted after the batch'], JSON.stringify(rows.map((x) => x.text)));
  assert.equal((await read(L, rows)).status, 200);
  assert.deepEqual(await held(L), [], 'nothing comes back');
});

// The set-aside journal's conversion refused once: its rows file can't be opened.
const failRowsOnce = 'data:text/javascript,' + encodeURIComponent(`
import fs from 'node:fs';
let done = false;
const open = fs.openSync;
fs.openSync = function (p, ...r) { if (!done && /-n\\.rows\\.json\\.tmp$/.test(String(p))) { done = true; throw Object.assign(new Error('made-up full disk'), { code: 'ENOSPC' }); } return open.call(this, p, ...r); };
`);

test("HL-3: the set-aside journal's conversion fails once: its batch waits for it, and after restarts only the change after the start comes back, once", async (t) => {
  const env = { LEDGER_LOCAL_SECRET: SECRET };
  let L = await startLedger(env);
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  const old = goalNote('Covered already', 0), newer = goalNote('Newer one', 2000);
  fs.writeFileSync(path.join(dir, 'unsent.replaying.json'), JSON.stringify({ batch: 'b2', since: old.t + 1000, all: [old, newer], mine: [newer], top: null, done: false }));
  fs.writeFileSync(path.join(dir, 'unsent.jsonl'), [old, newer].map((e) => JSON.stringify(e) + '\n').join(''));
  fs.writeFileSync(path.join(dir, 'unsent.elsewhere'), '');
  L = await startLedger(env, { dir, args: ['--import', failRowsOnce] });
  await held(L);
  assert.ok(lefts(L).some((n) => n.endsWith('.replaying.json')), 'the batch waits while its journal is here: ' + lefts(L));
  await L.stop({ keep: true });
  L = await startLedger(env, { dir });
  const rows = await held(L);
  assert.deepEqual(rows.map(name), ['Newer one'], JSON.stringify(rows.map((x) => x.text)));
  assert.equal((await read(L, rows)).status, 200);
  await L.stop({ keep: true });
  L = await startLedger(env, { dir });
  assert.deepEqual(await held(L), [], 'nothing comes back');
  assert.deepEqual(lefts(L), [], 'nothing left set aside');
});

// Set aside part-way: the stamp written down and the journal moved, then the app ended (or the batch's move failed)
// before the batch moved. Before, the next try chose a new stamp for the batch, and the journal, finding no batch of its
// own, listed every note it held, the ones from before the replay's start included.
const batchMoveFailsOnce = 'data:text/javascript,' + encodeURIComponent(`
import fs from 'node:fs';
let done = false;
const rename = fs.renameSync;
fs.renameSync = function (from, to) { if (!done && String(from).endsWith('/unsent.replaying.json')) { done = true; throw Object.assign(new Error('made-up busy file'), { code: 'EBUSY' }); } return rename.call(this, from, to); };
`);
for (const how of ['ended between the two moves', 'the batch\'s move fails once']) {
  test(`HL-3: set aside part-way (${how}): the batch keeps its journal's stamp, and only the change after the start comes back, once`, async (t) => {
    const env = { LEDGER_LOCAL_SECRET: SECRET };
    let L = await startLedger(env);
    t.after(() => L.stop());
    const { dir } = L;
    await L.stop({ keep: true });
    const old = goalNote('Covered already', 0), newer = goalNote('Newer one', 2000);
    const batch = JSON.stringify({ batch: 'b3', since: old.t + 1000, all: [old, newer], mine: [newer], top: null, done: false });
    const journalText = [old, newer].map((e) => JSON.stringify(e) + '\n').join('');
    fs.writeFileSync(path.join(dir, 'unsent.replaying.json'), batch);
    fs.writeFileSync(path.join(dir, 'unsent.elsewhere'), '');
    if (how.startsWith('ended')) {
      // The state an app ended between the moves leaves: the stamp kept, the journal moved, the batch not.
      fs.writeFileSync(path.join(dir, 'unsent.elsewhere.stamp'), '1700000000001');
      fs.writeFileSync(path.join(dir, 'unsent.leftover-1700000000001.jsonl'), journalText);
      L = await startLedger(env, { dir });
    } else {
      fs.writeFileSync(path.join(dir, 'unsent.jsonl'), journalText);
      L = await startLedger(env, { dir, args: ['--import', batchMoveFailsOnce] });
      await held(L);
      await L.stop({ keep: true });
      await new Promise((ok) => setTimeout(ok, 20));   // the clock moves on before the next try
      L = await startLedger(env, { dir });
    }
    const rows = await held(L);
    assert.deepEqual(rows.map(name), ['Newer one'], JSON.stringify(rows.map((x) => x.text)));
    assert.equal((await read(L, rows)).status, 200);
    await L.stop({ keep: true });
    L = await startLedger(env, { dir });
    assert.deepEqual(await held(L), [], 'nothing comes back');
    assert.deepEqual(lefts(L), [], 'nothing left set aside');
    assert.ok(!fs.existsSync(path.join(dir, 'unsent.elsewhere.stamp')), 'the stamp is gone');
  });
}

// While a set-aside is owed (the marker is there, a move failed) the list of changes is the other Ledger's: a change is
// refused before anything is written, and each refusal tries the set-aside again.
const failMovesOf = (end, times) => 'data:text/javascript,' + encodeURIComponent(`
import fs from 'node:fs';
let left = ${times};
const rename = fs.renameSync;
fs.renameSync = function (from, to) { if (left > 0 && String(from).endsWith(${JSON.stringify(end)})) { left--; throw Object.assign(new Error('made-up busy file'), { code: 'EBUSY' }); } return rename.call(this, from, to); };
`);
const purchase = async (L, merchant) => {
  const accts = (await L.call('GET', '/api/accounts')).body; const acc = (accts.accounts || accts).find((a) => a.type === 'checking') || (accts.accounts || accts)[0];
  const cats = (await L.call('GET', '/api/categories')).body; const cat = (cats.categories || cats).find((c) => c.kind === 'expense');
  return L.call('POST', '/api/transactions', { merchant, amount: 4, date: '2026-12-01', category_id: cat.id, account_id: acc.id });
};
const madeCount = async (L, merchant) => { const b = (await L.call('GET', `/api/transactions?q=${encodeURIComponent(merchant)}`)).body; return (Array.isArray(b) ? b : b.transactions || []).filter((t) => t.merchant === merchant).length; };
for (const which of ['journal', 'batch']) {
  test(`HL-3: while the set-aside is owed (the ${which}'s move fails), a change is refused and not noted; once it is done, the change made again is there once and not listed`, async (t) => {
    const env = { LEDGER_LOCAL_SECRET: SECRET };
    let L = await startLedger(env);
    t.after(() => L.stop());
    const { dir } = L;
    await L.stop({ keep: true });
    const old = goalNote('Covered already', 0), newer = goalNote('Newer one', 2000);
    fs.writeFileSync(path.join(dir, 'unsent.jsonl'), [old, newer].map((e) => JSON.stringify(e) + '\n').join(''));
    if (which === 'batch') fs.writeFileSync(path.join(dir, 'unsent.replaying.json'), JSON.stringify({ batch: 'b4', since: old.t + 1000, all: [old, newer], mine: [newer], top: null, done: false }));
    fs.writeFileSync(path.join(dir, 'unsent.elsewhere'), '');
    // Fails at the start, at the refused change's own try and at the refused forget's; the next change's try goes through.
    L = await startLedger(env, { dir, args: ['--import', failMovesOf(which === 'journal' ? '/unsent.jsonl' : '/unsent.replaying.json', 3)] });
    const journalBefore = fs.existsSync(path.join(dir, 'unsent.jsonl')) ? fs.readFileSync(path.join(dir, 'unsent.jsonl'), 'utf8') : '';
    const first = await purchase(L, 'Made while owed');
    assert.equal(first.status, 503, first.text);
    assert.match(first.body.error, /^This wasn't saved: /, 'says it is on the person to try again');
    assert.equal(await madeCount(L, 'Made while owed'), 0, 'nothing kept');
    const journalAfter = fs.existsSync(path.join(dir, 'unsent.jsonl')) ? fs.readFileSync(path.join(dir, 'unsent.jsonl'), 'utf8') : '';
    assert.equal(journalAfter, journalBefore, 'nothing noted in the other Ledger\'s list');
    assert.equal((await L.call('POST', '/api/local/sent', {})).status, 503, 'the list is not forgotten while owed');
    const again = await purchase(L, 'Made while owed');
    assert.equal(again.status, 200, again.text);
    assert.equal(await madeCount(L, 'Made while owed'), 1);
    const rows = await held(L);
    assert.ok(!rows.some((x) => /Made while owed/.test(x.text)), JSON.stringify(rows.map((x) => x.text)));
    assert.deepEqual(rows.map(name).filter(Boolean), which === 'journal' ? ['Covered already', 'Newer one'] : ['Newer one']);
    assert.equal((await read(L, rows)).status, 200);
    await L.stop({ keep: true });
    L = await startLedger(env, { dir });
    assert.deepEqual(await held(L), []);
    assert.deepEqual(lefts(L), [], 'nothing left set aside');
  });
}

// A stamp that is there but can't be read (a passing I/O fault) is never taken for a missing one: a new stamp would
// part the batch from the journal already moved under the old.
const stampReadFails = (times) => 'data:text/javascript,' + encodeURIComponent(`
import fs from 'node:fs';
let left = ${times};
const read = fs.readFileSync;
fs.readFileSync = function (p, ...r) { if (left > 0 && String(p).endsWith('/unsent.elsewhere.stamp')) { left--; throw Object.assign(new Error('made-up read fault'), { code: 'EIO' }); } return read.call(this, p, ...r); };
`);
test('HL-3: a stamp that can\'t be read keeps the set-aside waiting with its stamp; changes and a replay are refused; once it reads, only the change after the start comes back, once', async (t) => {
  const env = { LEDGER_LOCAL_SECRET: SECRET };
  let L = await startLedger(env);
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  const old = goalNote('Covered already', 0), newer = goalNote('Newer one', 2000);
  fs.writeFileSync(path.join(dir, 'unsent.replaying.json'), JSON.stringify({ batch: 'b5', since: old.t + 1000, all: [old, newer], mine: [newer], top: null, done: false }));
  fs.writeFileSync(path.join(dir, 'unsent.elsewhere'), '');
  fs.writeFileSync(path.join(dir, 'unsent.elsewhere.stamp'), '1700000000002');
  fs.writeFileSync(path.join(dir, 'unsent.leftover-1700000000002.jsonl'), [old, newer].map((e) => JSON.stringify(e) + '\n').join(''));
  // Fails at the start, at the purchase's try and at the replay's try.
  L = await startLedger(env, { dir, args: ['--import', stampReadFails(3)] });
  assert.equal((await purchase(L, 'While unreadable')).status, 503);
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 503);
  assert.equal(fs.readFileSync(path.join(dir, 'unsent.elsewhere.stamp'), 'utf8'), '1700000000002', 'the stamp is kept');
  assert.ok(fs.existsSync(path.join(dir, 'unsent.elsewhere')) && fs.existsSync(path.join(dir, 'unsent.replaying.json')), 'the marker and the batch wait');
  assert.equal(await madeCount(L, 'While unreadable'), 0);
  assert.equal((await purchase(L, 'After it reads')).status, 200);
  const rows = await held(L);
  assert.deepEqual(rows.map(name).filter(Boolean), ['Newer one'], JSON.stringify(rows.map((x) => x.text)));
  assert.equal((await read(L, rows)).status, 200);
  await L.stop({ keep: true });
  L = await startLedger(env, { dir });
  assert.deepEqual(await held(L), []);
  assert.deepEqual(lefts(L), []);
});

// The rule for the set-aside path: only "not there" (ENOENT) counts as not there. Each check in turn is made to fail with
// an I/O error while a switch file is there: nothing is moved, converted or listed, every set-aside file is kept, and
// what the stage guards is refused; once the switch goes, the next try is clean and only the change after the start
// is listed, once.
const unsureWhile = (end, kind) => 'data:text/javascript,' + encodeURIComponent(`
import fs from 'node:fs';
const exists = fs.existsSync, stat = fs.statSync, readdir = fs.readdirSync, readf = fs.readFileSync;
const on = (p) => String(p).endsWith(${JSON.stringify(end)}) && exists(process.env.LEDGER_TEST_FAULT);
const fault = () => Object.assign(new Error('made-up read fault'), { code: 'EIO' });
// What an I/O fault does to each way of asking: existsSync answers false, the others throw.
fs.existsSync = function (p) { if (on(p)) return false; return exists.call(this, p); };
if (${JSON.stringify(kind)} === 'stat') fs.statSync = function (p, ...r) { if (on(p)) throw fault(); return stat.call(this, p, ...r); };
else if (${JSON.stringify(kind)} === 'read') fs.readFileSync = function (p, ...r) { if (on(p)) throw fault(); return readf.call(this, p, ...r); };
else fs.readdirSync = function (p, ...r) { if (on(p)) throw fault(); return readdir.call(this, p, ...r); };
`);
const STAMP = '1700000000002';
const UNSURE = [
  // While the set-aside is owed: the journal moved under the stamp; the batch, the stamp and the marker are left.
  { stage: 'owed', what: 'the marker', end: '/unsent.elsewhere', kind: 'stat' },
  { stage: 'owed', what: 'the batch to move', end: '/unsent.replaying.json', kind: 'stat' },
  { stage: 'owed', what: 'the batch\'s place', end: `/unsent.leftover-${STAMP}.replaying.json`, kind: 'stat' },
  // Both moved, the marker gone: the conversion.
  { stage: 'moved', what: 'the batch beside the journal', end: `/unsent.leftover-${STAMP}.replaying.json`, kind: 'stat' },
  // The journal is converted (its batch is there to cut it), then the batch can't tell whether it is gone and waits.
  { stage: 'moved', what: 'the journal beside the batch', end: `/unsent.leftover-${STAMP}.jsonl`, kind: 'stat', kept: [`unsent.leftover-${STAMP}.replaying.json`] },
  { stage: 'moved', what: 'the folder', end: '', kind: 'readdir' },
  { stage: 'moved', what: 'the journal\'s contents', end: `/unsent.leftover-${STAMP}.jsonl`, kind: 'read' },
  { stage: 'moved', what: 'the batch\'s contents', end: `/unsent.leftover-${STAMP}.replaying.json`, kind: 'read' },
];
for (const c of UNSURE) {
  test(`HL-3: ${c.what} can't be looked at (${c.stage}): nothing moved, converted or listed, all kept, refused; then clean`, async (t) => {
    let L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
    t.after(() => L.stop());
    const { dir } = L;
    await L.stop({ keep: true });
    const fault = path.join(path.dirname(dir), `fault-${path.basename(dir)}`);
    const old = goalNote('Covered already', 0), newer = goalNote('Newer one', 2000);
    const batch = JSON.stringify({ batch: 'b6', since: old.t + 1000, all: [old, newer], mine: [newer], top: null, done: false });
    fs.writeFileSync(path.join(dir, `unsent.leftover-${STAMP}.jsonl`), [old, newer].map((e) => JSON.stringify(e) + '\n').join(''));
    if (c.stage === 'owed') {
      fs.writeFileSync(path.join(dir, 'unsent.replaying.json'), batch);
      fs.writeFileSync(path.join(dir, 'unsent.elsewhere'), '');
      fs.writeFileSync(path.join(dir, 'unsent.elsewhere.stamp'), STAMP);
    } else fs.writeFileSync(path.join(dir, `unsent.leftover-${STAMP}.replaying.json`), batch);
    const before = lefts(L).sort();
    fs.writeFileSync(fault, '');
    t.after(() => fs.rmSync(fault, { force: true }));
    const end = c.end || path.basename(dir);
    L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET, LEDGER_TEST_FAULT: fault }, { dir, args: ['--import', unsureWhile(end, c.kind)] });
    if (c.stage === 'owed') {
      assert.equal((await purchase(L, 'While unsure')).status, 503, 'a change is refused');
      assert.equal(await madeCount(L, 'While unsure'), 0);
      assert.equal((await L.call('POST', '/api/local/sent', {})).status, 503, 'forgetting the list is refused');
    }
    assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 503, 'a replay is refused');
    assert.deepEqual(await held(L), [], 'nothing listed');
    assert.deepEqual(lefts(L).sort(), c.kept || before, 'every set-aside file kept as it was');
    if (c.stage === 'owed') assert.equal(fs.readFileSync(path.join(dir, 'unsent.elsewhere.stamp'), 'utf8'), STAMP);
    fs.rmSync(fault);
    if (c.stage === 'owed') assert.equal((await purchase(L, 'After it clears')).status, 200);
    else await L.call('POST', '/api/local/replay', { since: 0 });
    const rows = await held(L);
    assert.deepEqual(rows.map(name).filter(Boolean), ['Newer one'], JSON.stringify(rows.map((x) => x.text)));
    assert.equal((await read(L, rows)).status, 200);
    await L.stop({ keep: true });
    L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET }, { dir });
    assert.deepEqual(await held(L), []);
    assert.deepEqual(lefts(L), []);
  });
}

// The marks of rows already read: one that can't be read (an I/O fault, not "not there") is unknown, never "no marks".
// The fault is named in a switch file: "<readFileSync|unlinkSync> <path ending>", one per line, while the file is there.
const faultsFrom = 'data:text/javascript,' + encodeURIComponent(`
import fs from 'node:fs';
const exists = fs.existsSync, readf = fs.readFileSync;
// A third word on a line lets that many matching calls through first (counted while the switch is there).
const seen = new Map();
const on = (op, p) => exists(process.env.LEDGER_TEST_FAULT) && readf(process.env.LEDGER_TEST_FAULT, 'utf8').split('\\n').some((l) => { const [o, end, skip] = l.split(' '); if (!(o === op && end && String(p).endsWith(end))) return false; const n = (seen.get(l) || 0) + 1; seen.set(l, n); return n > (Number(skip) || 0); });
const fault = () => Object.assign(new Error('made-up read fault'), { code: 'EIO' });
for (const op of ['readFileSync', 'unlinkSync', 'statSync']) { const orig = fs[op]; fs[op] = function (p, ...r) { if (on(op, p)) throw fault(); return orig.call(this, p, ...r); }; }
// What a stat fault does to existsSync: it answers false.
fs.existsSync = function (p) { if (on('statSync', p)) return false; return exists.call(this, p); };
`);
test('HL-3: a row read is never listed again when the marks of rows read can\'t be read while its set-aside file is converted again', async (t) => {
  let L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  const fault = path.join(path.dirname(dir), `fault-${path.basename(dir)}`);
  t.after(() => fs.rmSync(fault, { force: true }));
  const src = `unsent.leftover-${STAMP}.jsonl`;
  fs.writeFileSync(path.join(dir, src), JSON.stringify(goalNote('Read once', 2000)) + '\n');
  // The rows are written but the source can't be removed: it stays for the next try.
  fs.writeFileSync(fault, `unlinkSync /${src}`);
  const env = { LEDGER_LOCAL_SECRET: SECRET, LEDGER_TEST_FAULT: fault };
  L = await startLedger(env, { dir, args: ['--import', faultsFrom] });
  const rows = await held(L);
  assert.deepEqual(rows.map(name), ['Read once']);
  assert.equal((await read(L, rows)).status, 200);
  assert.ok(fs.existsSync(path.join(dir, src)), 'the source is still there');
  await L.stop({ keep: true });
  // Converted again while the marks can't be read: nothing listed, the replay refused, the marks kept.
  const marks = fs.readFileSync(path.join(dir, 'held-read.json'), 'utf8');
  fs.writeFileSync(fault, 'readFileSync /held-read.json');
  L = await startLedger(env, { dir, args: ['--import', faultsFrom] });
  assert.deepEqual(await held(L), [], 'nothing listed while the marks are unknown');
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 503, 'a replay is refused');
  assert.equal(fs.readFileSync(path.join(dir, 'held-read.json'), 'utf8'), marks, 'the marks are kept');
  fs.rmSync(fault);
  await L.call('POST', '/api/local/replay', { since: 0 });
  assert.deepEqual(await held(L), [], 'the row read is not listed again');
  await L.stop({ keep: true });
  L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET }, { dir });
  assert.deepEqual(await held(L), []);
  assert.deepEqual(lefts(L), []);
});
test('HL-3: marking a row read while the marks can\'t be read is refused and keeps the marks already there', async (t) => {
  let L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  const fault = path.join(path.dirname(dir), `fault-${path.basename(dir)}`);
  t.after(() => fs.rmSync(fault, { force: true }));
  fs.writeFileSync(path.join(dir, `unsent.leftover-${STAMP}.jsonl`), ['First read', 'Second read'].map((n, i) => JSON.stringify(goalNote(n, 2000 + i)) + '\n').join(''));
  L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET, LEDGER_TEST_FAULT: fault }, { dir, args: ['--import', faultsFrom] });
  const rows = await held(L);
  assert.deepEqual(rows.map(name), ['First read', 'Second read']);
  assert.equal((await read(L, [rows[0]])).status, 200);
  fs.writeFileSync(fault, 'readFileSync /held-read.json');
  assert.equal((await read(L, [rows[1]])).status, 503, 'refused while the marks are unknown');
  fs.rmSync(fault);
  assert.deepEqual((await held(L)).map(name), ['Second read'], 'still listed');
  assert.equal((await read(L, [rows[1]])).status, 200);
  const kept = Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'held-read.json'), 'utf8')));
  assert.ok(kept.includes(rows[0].key) && kept.includes(rows[1].key), 'both marks kept');
});

// The rest of the held list and the replay's batch under the same rule.
test('HL-3: a replay\'s mark is kept while its batch can\'t be looked at, and forgotten only once it is known to be gone', async (t) => {
  let L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
  t.after(() => L.stop());
  const { dir } = L;
  set(L, { replay_batch: 'b7' });
  await L.stop({ keep: true });
  const fault = path.join(path.dirname(dir), `fault-${path.basename(dir)}`);
  t.after(() => fs.rmSync(fault, { force: true }));
  fs.writeFileSync(fault, 'statSync /unsent.replaying.json');
  L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET, LEDGER_TEST_FAULT: fault }, { dir, args: ['--import', faultsFrom] });
  await L.stop({ keep: true });
  assert.equal(setting(L, 'replay_batch'), 'b7', 'kept while unknown');
  L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET }, { dir });
  await L.stop({ keep: true });
  assert.equal(setting(L, 'replay_batch'), undefined, 'forgotten once known to be gone');
  L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET }, { dir });
});
test('HL-3: a finished replay\'s batch that can\'t be removed keeps its mark, and the list is answered 503; then both go', async (t) => {
  let L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
  t.after(() => L.stop());
  const { dir } = L;
  set(L, { replay_batch: 'b8' });
  await L.stop({ keep: true });
  fs.writeFileSync(path.join(dir, 'unsent.replaying.json'), JSON.stringify({ batch: 'b8', since: 0, all: [], mine: [], top: null, done: true, result: { ok: true } }));
  const fault = path.join(path.dirname(dir), `fault-${path.basename(dir)}`);
  t.after(() => fs.rmSync(fault, { force: true }));
  fs.writeFileSync(fault, 'unlinkSync /unsent.replaying.json');
  L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET, LEDGER_TEST_FAULT: fault }, { dir, args: ['--import', faultsFrom] });
  assert.equal((await L.call('POST', '/api/local/sent', { upto: 0 })).status, 503);
  assert.ok(fs.existsSync(path.join(dir, 'unsent.replaying.json')));
  assert.equal(setting(L, 'replay_batch'), 'b8', 'the mark stays with its batch');
  fs.rmSync(fault);
  assert.equal((await L.call('POST', '/api/local/sent', { upto: 0 })).status, 200);
  assert.ok(!fs.existsSync(path.join(dir, 'unsent.replaying.json')));
  assert.equal(setting(L, 'replay_batch'), undefined);
});
test('HL-3: reading a cut line while the list of changes can\'t be looked at is refused, and the row stays listed; then it goes aside', async (t) => {
  let L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  fs.writeFileSync(path.join(dir, 'unsent.jsonl'), '{"t":1,"m":"POST","p":"/go\n');
  const fault = path.join(path.dirname(dir), `fault-${path.basename(dir)}`);
  t.after(() => fs.rmSync(fault, { force: true }));
  L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET, LEDGER_TEST_FAULT: fault }, { dir, args: ['--import', faultsFrom] });
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 503);
  const rows = await held(L);
  assert.equal(rows.length, 1);
  fs.writeFileSync(fault, 'statSync /unsent.jsonl');
  assert.equal((await read(L, rows)).status, 503, 'refused while unknown');
  fs.rmSync(fault);
  assert.equal((await held(L)).length, 1, 'still listed');
  assert.equal((await read(L, rows)).status, 200);
  assert.ok(fs.readFileSync(path.join(dir, 'unsent.damaged.txt'), 'utf8').includes('"p":"/go'));
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200);
  assert.deepEqual(await held(L), []);
});

// A damaged list of changes (round 7): a wrong shape, or a row without its words, is never filtered in silence.
for (const c of [
  { what: 'a list of the wrong shape', bytes: () => JSON.stringify({ items: [{ key: 'k1', text: 'the purchase at Corner Market you added' }] }), good: [] },
  { what: 'a row without its words', bytes: () => JSON.stringify([{ key: 'ok1', t: 1, removed: false, text: 'the savings goal “Kept” you added', label: 'Goal added · Kept' }, { key: 'bad1', t: 2, removed: false, label: 'Purchase added · Corner Market' }]), good: ['Kept'] },
]) {
  test(`HL-3: ${c.what}: the good rows stay, one row says part couldn't be read, the bytes are kept aside and never removed by reading; the same damage is listed once`, async (t) => {
    let L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
    t.after(() => L.stop());
    const { dir } = L;
    const bytes = c.bytes();
    fs.writeFileSync(path.join(dir, 'held.json'), bytes);
    const rows = await held(L);
    assert.deepEqual(rows.filter((x) => !x.key.startsWith('damaged:')).map(name), c.good);
    const bad = rows.filter((x) => x.key.startsWith('damaged:held-'));
    assert.equal(bad.length, 1, JSON.stringify(rows));
    const copy = () => fs.readdirSync(dir).filter((n) => /^held\.damaged-[0-9a-f]{16}\.json$/.test(n));
    assert.equal(copy().length, 1);
    assert.equal((await read(L, bad)).status, 200);
    assert.deepEqual((await held(L)).map(name), c.good, 'read, and the good rows still there');
    assert.equal(copy().length, 1, 'reading never removes the copy');
    assert.equal(fs.readFileSync(path.join(dir, copy()[0]), 'utf8'), bytes);
    // The same damage again: not listed twice. A different damage: listed.
    fs.writeFileSync(path.join(dir, 'held.json'), bytes);
    assert.deepEqual((await held(L)).filter((x) => x.key.startsWith('damaged:')), [], 'the same damage is listed once');
    fs.writeFileSync(path.join(dir, 'held.json'), bytes + ' ');
    assert.equal((await held(L)).filter((x) => x.key.startsWith('damaged:held-')).length, 1, 'a different damage is listed');
    await L.stop({ keep: true });
    L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET }, { dir });
    assert.equal(copy().length, 2);
  });
}
test('HL-3: a damaged list whose copy can\'t be made is refused, and nothing is rewritten', async (t) => {
  let L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  const bytes = JSON.stringify([{ key: 'ok1', t: 1, removed: false, text: 'the savings goal “Kept” you added' }, { key: 'bad1' }]);
  fs.writeFileSync(path.join(dir, 'held.json'), bytes);
  const fault = path.join(path.dirname(dir), `fault-${path.basename(dir)}`);
  t.after(() => fs.rmSync(fault, { force: true }));
  fs.writeFileSync(fault, 'readFileSync .json.tmp');
  L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET, LEDGER_TEST_FAULT: fault }, { dir, args: ['--import', faultsFrom] });
  assert.equal((await L.call('GET', '/api/replay/held')).status, 503);
  assert.equal((await L.call('POST', '/api/replay/held/read', { keys: ['ok1'] })).status, 503);
  assert.equal(fs.readFileSync(path.join(dir, 'held.json'), 'utf8'), bytes, 'nothing rewritten');
  fs.rmSync(fault);
  assert.equal((await held(L)).length, 2);
});
test('HL-3: a new batch whose last read-back fails is answered 503; at the next start it is put back, and the changes come back once', async (t) => {
  let L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET });
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  const notes = ['Back once', 'And this'].map((n, i) => goalNote(n, 2000 + i));
  const raw = notes.map((e) => JSON.stringify(e) + '\n').join('');
  fs.writeFileSync(path.join(dir, 'unsent.jsonl'), raw);
  const fault = path.join(path.dirname(dir), `fault-${path.basename(dir)}`);
  t.after(() => fs.rmSync(fault, { force: true }));
  L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET, LEDGER_TEST_FAULT: fault }, { dir, args: ['--import', faultsFrom] });
  // The replay's own read of the batch (none yet) goes through; the read-back after the batch is put in place fails.
  fs.writeFileSync(fault, 'readFileSync /unsent.replaying.json 1');
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 503);
  fs.rmSync(fault);
  const installed = fs.existsSync(path.join(dir, 'unsent.replaying.json'));
  assert.ok(installed, 'the batch was put in place before its read-back failed');
  await L.stop({ keep: true });
  assert.equal(setting(L, 'replay_batch') ?? null, null, 'the mark is forgotten');
  L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET }, { dir });
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!fs.existsSync(path.join(dir, 'unsent.replaying.json')), `put back at the start (installed: ${installed})`);
  const back = fs.readFileSync(path.join(dir, 'unsent.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).w);
  assert.deepEqual(back, notes.map((e) => e.w), 'the original list of changes, each note once');
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200);
  assert.deepEqual((await held(L)).map(name).sort(), ['And this', 'Back once']);
  assert.equal(dbRun(L, (d) => d.prepare("SELECT COUNT(*) n FROM goals WHERE name IN ('Back once', 'And this')").get().n), 0, 'nothing made');
});
