// The list of changes not made (server/localmark.js), when its files are damaged: a damaged list is copied as the
// bytes on disk, never as decoded text, and a copy already there is trusted only if it holds exactly those bytes; a cut
// line from a set-aside list, once read, is not listed again when its file couldn't be removed; and turning set-aside
// notes into rows holds the replay on any failure but "not there", an error with no code included.
// Throwaway Ledgers on this machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startLedger } from './helpers.mjs';

const SECRET = 'h'.repeat(40);
const env = { LEDGER_LOCAL_SECRET: SECRET };
const held = async (L) => (await L.call('GET', '/api/replay/held')).body.items;
const read = (L, rows) => L.call('POST', '/api/replay/held/read', { keys: rows.map((x) => x.key) });
const goalNote = (n, i) => ({ t: 1_700_000_000_000 + i, top: {}, m: 'POST', p: '/goals', b: { name: n, target: 10 }, w: crypto.randomBytes(6).toString('hex') });
const copies = (dir) => fs.readdirSync(dir).filter((n) => /^held\.damaged-[0-9a-f]{16}\.json$/.test(n)).sort();
const hashOf = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);

// A fault line: "<call> <path end> [let through first] [nocode]". "nocode" throws an error with no code at all.
const faults = 'data:text/javascript,' + encodeURIComponent(`
import fs from 'node:fs';
const exists = fs.existsSync, readf = fs.readFileSync, seen = new Map();
const hit = (op, p) => { if (!exists(process.env.LEDGER_TEST_FAULT)) return null; for (const l of readf(process.env.LEDGER_TEST_FAULT, 'utf8').split('\\n')) { const [o, end, skip, kind] = l.split(' '); if (!(o === op && end && String(p).endsWith(end))) continue; const n = (seen.get(l) || 0) + 1; seen.set(l, n); if (n > (Number(skip) || 0)) return kind || 'EIO'; } return null; };
for (const op of ['readFileSync', 'unlinkSync']) { const orig = fs[op]; fs[op] = function (p, ...r) { const k = hit(op, p); if (k) throw k === 'nocode' ? new Error('made-up fault with no code') : Object.assign(new Error('made-up fault'), { code: k }); return orig.call(this, p, ...r); }; }
`);

test('round 8: two damaged lists that differ only in bytes that are not text get their own copies, byte for byte, and their own rows', async (t) => {
  const L = await startLedger(env);
  t.after(() => L.stop());
  const one = Buffer.from([0x7b, 0x20, 0xff, 0xfe, 0x20, 0x7d]), two = Buffer.from([0x7b, 0x20, 0xfe, 0xff, 0x20, 0x7d]);
  assert.equal(one.toString('utf8'), two.toString('utf8'), 'the two decode to the same text');
  fs.writeFileSync(path.join(L.dir, 'held.json'), one);
  const first = await held(L);
  assert.equal(first.length, 1);
  assert.equal(first[0].key, `damaged:held-${hashOf(one)}`, 'named from the bytes');
  fs.writeFileSync(path.join(L.dir, 'held.json'), two);
  const second = await held(L);
  assert.equal(second.length, 1);
  assert.notEqual(second[0].key, first[0].key, 'a different name for different bytes');
  assert.deepEqual(copies(L.dir), [`held.damaged-${hashOf(one)}.json`, `held.damaged-${hashOf(two)}.json`].sort());
  assert.ok(fs.readFileSync(path.join(L.dir, `held.damaged-${hashOf(one)}.json`)).equals(one), 'the first copy is the bytes');
  assert.ok(fs.readFileSync(path.join(L.dir, `held.damaged-${hashOf(two)}.json`)).equals(two), 'the second copy is the bytes');
});

test('round 8: a list that parses but holds bytes that are not text is damage too, and its bytes are kept', async (t) => {
  const L = await startLedger(env);
  t.after(() => L.stop());
  const bytes = Buffer.concat([Buffer.from('[{"key":"a","t":1,"removed":false,"text":"x'), Buffer.from([0xff]), Buffer.from('"}]')]);
  fs.writeFileSync(path.join(L.dir, 'held.json'), bytes);
  const rows = await held(L);
  assert.ok(rows.some((x) => x.key === `damaged:held-${hashOf(bytes)}`), JSON.stringify(rows.map((x) => x.key)));
  assert.ok(fs.readFileSync(path.join(L.dir, `held.damaged-${hashOf(bytes)}.json`)).equals(bytes));
});

test('round 8: a copy already there but cut short is written again before the list is rewritten', async (t) => {
  const L = await startLedger(env);
  t.after(() => L.stop());
  const bytes = Buffer.from('{ not whole, and longer than its copy');
  const copy = path.join(L.dir, `held.damaged-${hashOf(bytes)}.json`);
  fs.writeFileSync(copy, bytes.subarray(0, 5));
  fs.writeFileSync(path.join(L.dir, 'held.json'), bytes);
  const rows = await held(L);
  assert.equal(rows.length, 1);
  assert.ok(fs.readFileSync(copy).equals(bytes), 'the copy is whole again');
  assert.equal((await read(L, rows)).status, 200, 'and reading it, which rewrites the list, goes ahead');
  assert.ok(fs.readFileSync(copy).equals(bytes), 'the copy stays whole');
});

test('round 8: a copy already there that can\'t be read stops before the list is rewritten', async (t) => {
  let L = await startLedger(env);
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  const fault = path.join(path.dirname(dir), `fault-${path.basename(dir)}`);
  t.after(() => fs.rmSync(fault, { force: true }));
  const bytes = Buffer.from('{ not whole');
  fs.writeFileSync(path.join(dir, 'held.json'), bytes);
  fs.writeFileSync(path.join(dir, `held.damaged-${hashOf(bytes)}.json`), 'something else');
  fs.writeFileSync(fault, `readFileSync /held.damaged-${hashOf(bytes)}.json`);
  L = await startLedger({ ...env, LEDGER_TEST_FAULT: fault }, { dir, args: ['--import', faults] });
  const r = await L.call('GET', '/api/replay/held');
  assert.equal(r.status, 503, 'answered as unknown, not listed');
  assert.ok(fs.readFileSync(path.join(dir, 'held.json')).equals(bytes), 'the list is untouched');
  fs.rmSync(fault);
  const rows = await held(L);
  assert.equal(rows.length, 1, 'once the copy reads, it is listed');
  assert.ok(fs.readFileSync(path.join(dir, `held.damaged-${hashOf(bytes)}.json`)).equals(bytes), 'and the copy holds the bytes');
});

test('round 8: a cut line from a set-aside list, read at once while its file can\'t be removed, is not listed again: not in the answer, not after, not after a restart', async (t) => {
  let L = await startLedger(env);
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  const fault = path.join(path.dirname(dir), `fault-${path.basename(dir)}`);
  t.after(() => fs.rmSync(fault, { force: true }));
  const src = 'unsent.leftover-1700000000009.jsonl';
  const cut = JSON.stringify(goalNote('Cut', 5)).slice(0, 30);
  fs.writeFileSync(path.join(dir, src), JSON.stringify(goalNote('Kept', 1)) + '\n' + cut + '\n');
  // Its rows are written, but the file itself can never be removed.
  fs.writeFileSync(fault, `unlinkSync /${src}`);
  const faulty = { ...env, LEDGER_TEST_FAULT: fault };
  L = await startLedger(faulty, { dir, args: ['--import', faults] });
  const rows = await held(L);
  const cutRow = rows.find((x) => x.label === 'A change that was cut off');
  assert.ok(cutRow, JSON.stringify(rows.map((x) => x.label)));
  const r = await read(L, rows);
  assert.equal(r.status, 200, r.text);
  assert.ok(!r.body.items.some((x) => x.key === cutRow.key), 'not in the answer to reading it');
  assert.ok(!(await held(L)).some((x) => x.key === cutRow.key), 'not on the next look');
  assert.ok(fs.existsSync(path.join(dir, src)), 'the file is still there, as the fault keeps it');
  await L.stop({ keep: true });
  L = await startLedger(faulty, { dir, args: ['--import', faults] });
  assert.deepEqual((await held(L)).map((x) => x.key), [], 'nor after a restart that turns the file into rows again');
});

test('round 8: an error with no code while set-aside notes are turned into rows holds the replay and keeps the notes; once it reads, each is listed once', async (t) => {
  let L = await startLedger(env);
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  const fault = path.join(path.dirname(dir), `fault-${path.basename(dir)}`);
  t.after(() => fs.rmSync(fault, { force: true }));
  const cases = [
    ['the journal set aside', 'unsent.leftover-1700000000011.jsonl', (f) => fs.writeFileSync(f, JSON.stringify(goalNote('From the journal', 1)) + '\n')],
    ['its rows', 'unsent.leftover-1700000000012-n.rows.json', (f) => fs.writeFileSync(f, JSON.stringify([{ key: 'r1', t: 1, removed: false, text: 'A goal “From the rows”' }]))],
  ];
  for (const [what, file, make] of cases) {
    make(path.join(dir, file));
    fs.writeFileSync(fault, `readFileSync /${file} 0 nocode`);
    L = await startLedger({ ...env, LEDGER_TEST_FAULT: fault }, { dir, args: ['--import', faults] });
    assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 503, `${what}: the replay waits`);
    assert.ok(fs.existsSync(path.join(dir, file)), `${what}: kept`);
    fs.rmSync(fault);
    await L.stop({ keep: true });
    L = await startLedger(env, { dir });
    const rows = await held(L);
    assert.equal(rows.length, 1, `${what}: listed once: ${JSON.stringify(rows.map((x) => x.text))}`);
    assert.equal((await read(L, rows)).status, 200);
    assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200, `${what}: and the replay goes on`);
    await L.stop({ keep: true });
  }
});

test('round 8: a set-aside file whose content is damaged at rest is kept byte for byte, listed once, and never holds the replay: rows, a batch alone, a batch beside its journal', async (t) => {
  let L = await startLedger(env);
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  const cases = [
    ['a rows file', 'unsent.leftover-1700000000021-n.rows.json', Buffer.from('[{"key":"r1","t":1,"remo'), null],
    ['a rows file that is not a list', 'unsent.leftover-1700000000022-b.rows.json', Buffer.from('{"key":"r1"}'), null],
    ['a batch alone', 'unsent.leftover-1700000000023.replaying.json', Buffer.from('{"mine":[{"t":1,'), null],
    ['a batch beside its journal', 'unsent.leftover-1700000000024.replaying.json', Buffer.from('{"since":0,"mine":[], "all"'), 'unsent.leftover-1700000000024.jsonl'],
  ];
  for (const [what, file, bytes, journal] of cases) {
    fs.writeFileSync(path.join(dir, file), bytes);
    if (journal) fs.writeFileSync(path.join(dir, journal), JSON.stringify(goalNote('Beside it', 1)) + '\n');
    L = await startLedger(env, { dir });
    assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200, `${what}: the replay goes on`);
    const rows = await held(L);
    const key = `damaged:aside-${hashOf(bytes)}`;
    assert.equal(rows.filter((x) => x.key === key).length, 1, `${what}: one damage row: ${JSON.stringify(rows.map((x) => x.key))}`);
    if (journal) assert.ok(rows.some((x) => /Beside it/.test(x.text)), `${what}: the journal's change is listed too`);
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

test('round 8: a set-aside file whose content is damaged but whose copy can\'t be removed is listed once and, read, not again', async (t) => {
  let L = await startLedger(env);
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  const fault = path.join(path.dirname(dir), `fault-${path.basename(dir)}`);
  t.after(() => fs.rmSync(fault, { force: true }));
  const file = 'unsent.leftover-1700000000031-n.rows.json', bytes = Buffer.from('[{"cut');
  fs.writeFileSync(path.join(dir, file), bytes);
  fs.writeFileSync(fault, `unlinkSync /${file}`);
  const faulty = { ...env, LEDGER_TEST_FAULT: fault };
  L = await startLedger(faulty, { dir, args: ['--import', faults] });
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 503, 'the file that can\'t be removed holds the replay, as any failed removal does');
  const rows = await held(L);
  assert.equal(rows.filter((x) => x.key === `damaged:aside-${hashOf(bytes)}`).length, 1);
  assert.equal((await read(L, rows)).status, 200);
  assert.deepEqual((await held(L)).map((x) => x.key), [], 'read, it is not listed again');
  fs.rmSync(fault);
  await L.stop({ keep: true });
  L = await startLedger(env, { dir });
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200, 'once it can be removed, the replay goes on');
  assert.deepEqual((await held(L)).map((x) => x.key), [], 'and nothing comes back');
});

test('round 8: two changes cut to the same few bytes in the device\'s own list: the first read, the second is still listed', async (t) => {
  const L = await startLedger(env);
  t.after(() => L.stop());
  const journal = path.join(L.dir, 'unsent.jsonl'), short = '{"t":17';
  fs.writeFileSync(journal, short + '\n');
  await L.call('POST', '/api/local/replay', { since: 0 });
  const first = await held(L);
  assert.equal(first.filter((x) => x.label === 'A change that was cut off').length, 1, JSON.stringify(first.map((x) => x.label)));
  assert.equal((await read(L, first)).status, 200);
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200, 'read, the device catches up');
  assert.deepEqual((await held(L)).map((x) => x.key), []);
  // iCloud's word, as the app sends it, so the next replay is a new one and not the same answer again.
  assert.equal((await L.call('POST', '/api/local/sent', { upto: Date.now() })).status, 200);
  fs.appendFileSync(journal, short + '\n');
  await L.call('POST', '/api/local/replay', { since: 0 });
  const second = await held(L);
  assert.equal(second.filter((x) => x.label === 'A change that was cut off').length, 1, 'the second, same bytes, is listed too');
  assert.equal((await read(L, second)).status, 200);
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200);
  const kept = fs.readFileSync(path.join(L.dir, 'unsent.damaged.txt'), 'utf8').split('\n').filter((l) => l === short).length;
  assert.equal(kept, 2, 'both lines are kept beside the Ledger');
});

test('round 8: an empty set-aside file goes quietly: no row, the replay goes on', async (t) => {
  let L = await startLedger(env);
  t.after(() => L.stop());
  const { dir } = L;
  await L.stop({ keep: true });
  for (const f of ['unsent.leftover-1700000000041-n.rows.json', 'unsent.leftover-1700000000042.replaying.json']) fs.writeFileSync(path.join(dir, f), '');
  L = await startLedger(env, { dir });
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200);
  assert.deepEqual((await held(L)).map((x) => x.key), []);
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.startsWith('unsent.leftover-') || n.startsWith('held.damaged-')), []);
});
