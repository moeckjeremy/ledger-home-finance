// Random and broken input for the code that reads what comes from outside (2026-12-08, from "Building Secure and
// Reliable Systems", chapter 13): a bank's CSV, VIPKid's pages and emails, a side gig's calendar, and a whole-Ledger
// file brought in. Each starts from a good sample and is mangled thousands of times, the same way every run (a fixed
// seed), so a failure can be reproduced. A reader may turn input down with a plain error; it must not trip over its
// own code (TypeError, RangeError), hang, or hand back nonsense such as a date that isn't a date or an amount that
// isn't a number. The whole-Ledger file is sent to a running Ledger, which must answer 400 and keep running.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startLedger } from './helpers.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'ledger-random-'));
process.env.LEDGER_DATA_DIR = dir;
const { readFile } = await import('../server/importer.js');
const { parseSchedule, parsePayments } = await import('../server/vipkid.js');
const { eventsIn } = await import('../server/gigpay.js');

// mulberry32: small, fast, and the same numbers for the same seed.
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const BITS = [',', '"', '\n', '\r\n', ';', ':', '\t', ' ', '-', '.', '0', '9', '$', '€', '(', ')', 'é', ' ', '\u0000', '🙂', '=', 'T', 'Z', '/', '\\', '1e309', '-0', '99999999999999999999', 'NaN', 'Infinity', '﻿'];
function mangle(text, r) {
  let s = text;
  const times = 1 + Math.floor(r() * 6);
  for (let i = 0; i < times; i++) {
    const at = Math.floor(r() * (s.length + 1));
    const kind = Math.floor(r() * 6);
    if (kind === 0) s = s.slice(0, at) + BITS[Math.floor(r() * BITS.length)] + s.slice(at);                        // insert
    else if (kind === 1) s = s.slice(0, at) + s.slice(at + 1 + Math.floor(r() * 12));                             // delete
    else if (kind === 2) { const n = Math.floor(r() * 30); s = s.slice(0, at) + s.slice(at, at + n).repeat(2) + s.slice(at + n); }   // repeat a piece
    else if (kind === 3) s = s.slice(0, at);                                                                       // cut short
    else if (kind === 4) s = s.replace(/\d+(\.\d+)?/, BITS[25 + Math.floor(r() * 6)] || '0');                    // a strange number
    else s = s.slice(0, at) + s.slice(at).replace(/[a-z]/i, (c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()));
  }
  return s;
}
// A reader's own mistake shows as a TypeError, RangeError and the like; a refusal is a plain Error with words for people.
function plainOrNothing(fn, input, what) {
  const started = Date.now();
  let out;
  try { out = fn(input); } catch (e) {
    assert.ok(e && e.constructor === Error && typeof e.message === 'string' && e.message.length > 5, `${what} tripped over input ${JSON.stringify(input).slice(0, 300)}: ${e?.stack || e}`);
    out = undefined;
  }
  assert.ok(Date.now() - started < 1000, `${what} took ${Date.now() - started} ms on ${JSON.stringify(input).slice(0, 300)}`);
  return out;
}
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`));

const CSV = 'Date,Description,Amount\n2026-11-02,Coffee Shop,-4.50\n11/03/2026,"Grocer, Inc",-82.10\n2026-11-04,Paycheck,1500.00\n"2026-11-05","Gas ""Station""","(40.00)"\n';
const ICS = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:a1', 'SUMMARY:Class', 'DTSTART;TZID=America/Chicago:20261102T183000', 'DTEND;TZID=America/Chicago:20261102T190000',
  'RRULE:FREQ=WEEKLY;INTERVAL=1;COUNT=10;BYDAY=MO,WE', 'EXDATE;TZID=America/Chicago:20261104T183000', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:a2', 'SUMMARY:Once', 'DTSTART:20261110T010000Z', 'DTEND:20261110T013000Z', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
const PAID = '2026-11-02 18:30\nTrial\n$10.00\n2026-11-03 19:00\nShort Notice\n$12.50\n';
const SCHEDULE = 'Mon 11/02\n6:30 PM\nBJT Tue\nBooked\nMon 11/02\n7:00 PM\nBooked\n';

const N = 3000;

test('a bank\'s CSV: read, or turned down in plain words; every row read has a real date and a real amount', { timeout: 60000 }, () => {
  const r = rng(20261208);
  let read = 0;
  for (let i = 0; i < N; i++) {
    const out = plainOrNothing((t) => readFile(t, false), mangle(CSV, r), 'readFile');
    if (!out) continue;
    read++;
    for (const row of out.rows) {
      assert.ok(isDay(row.date), `a date that isn't one: ${JSON.stringify(row)}`);
      assert.ok(Number.isFinite(row.amount), `an amount that isn't a number: ${JSON.stringify(row)}`);
    }
  }
  assert.ok(read > N / 10, `only ${read} of ${N} read at all; the mangling is too rough to test anything`);
});

test('VIPKid\'s pages and emails: read or turned down, never tripped over', { timeout: 60000 }, () => {
  const r = rng(7);
  for (let i = 0; i < N; i++) {
    const p = plainOrNothing((t) => parsePayments(t), mangle(PAID, r), 'parsePayments');
    if (Array.isArray(p)) for (const x of p) assert.ok(!('paid' in x) || Number.isFinite(x.paid), `a payment that isn't a number: ${JSON.stringify(x)}`);
    plainOrNothing((t) => parseSchedule(t), mangle(SCHEDULE, r), 'parseSchedule');
  }
});

test('a side gig\'s calendar: never stuck, and every session found has a real time and length', { timeout: 60000 }, () => {
  const r = rng(42);
  const from = Date.UTC(2026, 9, 1), to = Date.UTC(2027, 0, 1);
  let found = 0;
  for (let i = 0; i < N; i++) {
    const out = plainOrNothing((t) => eventsIn(t, from, to), mangle(ICS, r), 'eventsIn');
    if (!Array.isArray(out)) continue;
    for (const e of out) {
      found++;
      const at = Date.parse(e.start);
      assert.ok(Number.isFinite(at) && at >= from && at < to, `a session outside the window: ${JSON.stringify(e)}`);
      assert.ok(Number.isFinite(e.minutes) && e.minutes > 0, `a session of no length: ${JSON.stringify(e)}`);
    }
  }
  assert.ok(found > 0, 'the good parts of the calendars were still read');
});

test('a whole-Ledger file that is broken or isn\'t one: turned down, and Ledger keeps running', { timeout: 60000 }, async (t) => {
  const L = await startLedger();
  t.after(async () => { await L.stop(); rmSync(dir, { recursive: true, force: true }); });
  const made = await L.call('POST', '/api/export/ledger', { password: 'a long test password', connections: false });
  assert.equal(made.status, 200, made.text);
  const good = Buffer.from(await (await fetch(`${L.url}/api/export/ledger?token=${encodeURIComponent(made.body.token)}`)).arrayBuffer());
  const PASSWORD = 'a long test password';
  const post = (p, body, raw) => fetch(L.url + p, raw ? { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  // The file's own form (server/wholeledger.js, lock): "LEDGERBK1", salt, rounds, IV, the data, the tag.
  const salt = good.subarray(9, 25), rounds = good.readUInt32BE(25);
  const key = crypto.pbkdf2Sync(PASSWORD, salt, rounds, 32, 'sha256');
  const d = crypto.createDecipheriv('aes-256-gcm', key, good.subarray(29, 41));
  d.setAuthTag(good.subarray(good.length - 16));
  const plain = Buffer.concat([d.update(good.subarray(41, good.length - 16)), d.final()]);
  const relock = (data) => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key, iv); const body = Buffer.concat([c.update(data), c.final()]); return Buffer.concat([good.subarray(0, 29), iv, body, c.getAuthTag()]); };
  const r = rng(99);
  // Files that are not a locked Ledger, or one whose lock was tampered with: turned down at once or at the password.
  const broken = [Buffer.alloc(200), Buffer.from('LEDGERBK1'.padEnd(300, 'x')), good.subarray(0, good.length - 40), good.subarray(0, 60)];
  for (let i = 0; i < 20; i++) { const b = Buffer.from(good); for (let k = 0; k < 1 + Math.floor(r() * 4); k++) b[Math.floor(r() * b.length)] ^= 1 + Math.floor(r() * 255); broken.push(b); }
  // Files that open with the password but hold a damaged database, or none.
  const damaged = [relock(Buffer.from('not a database at all, just words'.repeat(20))), relock(plain.subarray(0, 4096))];
  for (let i = 0; i < 12; i++) { const b = Buffer.from(plain); for (let k = 0; k < 1 + Math.floor(r() * 30); k++) b[100 + Math.floor(r() * (b.length - 100))] ^= 1 + Math.floor(r() * 255); damaged.push(relock(b)); }
  let opened = 0;
  for (const body of [...broken, ...damaged]) {
    const sent = await post('/api/import/ledger', body, true);
    const first = await sent.json().catch(() => ({}));
    if (sent.status !== 200) { assert.equal(sent.status, 400, `a broken file got ${sent.status}: ${JSON.stringify(first)}`); continue; }
    assert.equal(first.locked, true, `a file that isn't locked was taken: ${JSON.stringify(first)}`);
    const unlocked = await post('/api/import/ledger/unlock', { token: first.token, password: PASSWORD });
    const seen = await unlocked.json().catch(() => ({}));
    if (unlocked.status !== 200) { assert.equal(unlocked.status, 400, `unlocking got ${unlocked.status}: ${JSON.stringify(seen)}`); continue; }
    // It opened and was looked at: bringing it in must still refuse anything SQLite calls damaged.
    opened++;
    const applied = await post('/api/import/ledger/apply', { token: seen.token, confirm: 'replace everything' });
    if (applied.status === 200) {
      // A change SQLite can't see (inside a value) may pass; the Ledger must still open, and Undo goes back.
      assert.equal((await L.call('GET', '/api/accounts')).status, 200, 'a file brought in left a Ledger that opens');
      assert.equal((await post('/api/import/ledger/undo', {})).status, 200);
    } else assert.equal(applied.status, 400, `bringing in got ${applied.status}`);
  }
  t.diagnostic(`${broken.length} broken files and ${damaged.length} damaged ones; ${opened} opened with the password and went as far as bringing in`);
  assert.equal((await L.call('GET', '/api/accounts')).status, 200, 'still running, and nothing was replaced');
  assert.equal(L.errors().includes('TypeError') || L.errors().includes('RangeError'), false, L.errors().slice(-800));
});
