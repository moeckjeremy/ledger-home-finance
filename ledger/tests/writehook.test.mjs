// A person's change is noted at its first write, before the route waits on anything (server/localmark.js, told by
// server/db.js): an engine stopped while a route waits on another site keeps the change and its note together.
// Connections to anything but this machine are held open and never answered here, so a route that reaches out waits
// until the engine is ended; nothing leaves the machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startLedger, serverRoutes } from './helpers.mjs';

const stall = 'data:text/javascript,' + encodeURIComponent(`
import net from 'node:net';
import dns from 'node:dns';
const local = (h) => h == null || h === 'localhost' || /^127\\./.test(h) || h === '::1';
const look = dns.lookup;
dns.lookup = function (host, ...rest) { const cb = rest[rest.length - 1]; if (local(host)) return look.call(this, host, ...rest); setTimeout(() => {}, 1 << 30); };
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const o = args[0] && typeof args[0] === 'object' ? args[0] : { port: args[0], host: typeof args[1] === 'string' ? args[1] : undefined };
  if (o.path || local(o.host)) return connect.apply(this, args);
  return this;
};`);
const secret = 'w'.repeat(40);
const notesOf = (dir) => { const f = path.join(dir, 'unsent.jsonl'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; };
const setting = (dir, key) => { const d = new DatabaseSync(path.join(dir, 'ledger.db'), { readOnly: true }); try { return d.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value; } finally { d.close(); } };
const until = async (fn, ms = 8000) => { for (let i = 0; i < ms / 50; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return null; };

test('price look-ups switched on, the engine ended while it waits on the price site: the change is noted', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: secret }, { args: ['--import', stall] });
  t.after(() => L.stop());
  const accts = (await L.call('GET', '/api/accounts')).body;
  let inv = (accts.accounts || accts).find((a) => a.type === 'investment');
  if (!inv) inv = { id: (await L.call('POST', '/api/accounts', { name: 'WH brokerage', institution: 'WH', type: 'investment', balance: 0 })).body.id };
  assert.equal((await L.call('POST', `/api/investments/${inv.id}/holdings`, { name: 'WH fund', symbol: 'WHX', value: 10 })).status, 200);
  await L.call('PUT', '/api/prices', { on: false });
  const before = notesOf(L.dir).length;
  L.call('PUT', '/api/prices', { on: true }).catch(() => null);
  assert.ok(await until(() => setting(L.dir, 'prices_on') === '1'), 'the setting is saved, and the route is now waiting');
  await new Promise((r) => setTimeout(r, 300));
  process.kill(L.pid, 'SIGKILL');
  const mine = notesOf(L.dir).slice(before).filter((n) => n.m === 'PUT' && n.p === '/prices');
  assert.equal(mine.length, 1, `noted once, before the wait: ${JSON.stringify(notesOf(L.dir).slice(before))}`);
  assert.equal(typeof mine[0].w, 'string', 'noted at the write');
  assert.deepEqual(mine[0].b, { on: true });
});

test('a route that writes, waits and answers is noted once, at the write', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: secret });
  t.after(() => L.stop());
  const before = notesOf(L.dir).length;
  const r = await L.call('PUT', '/api/prices', { on: false });
  assert.equal(r.status, 200);
  const mine = notesOf(L.dir).slice(before);
  assert.equal(mine.length, 1, JSON.stringify(mine));
  assert.equal(typeof mine[0].w, 'string');
  assert.ok(!('st' in mine[0]));
});

test('a change refused after its first write is noted, with its answer, and listed as perhaps not saved', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: secret });
  t.after(() => L.stop());
  assert.equal((await L.call('PUT', '/api/gig', { on: true, name: 'WH work' })).status, 200);
  const before = notesOf(L.dir).length;
  // The way of paying is saved, then the rate is refused.
  const r = await L.call('PUT', '/api/gig/pay', { gig: 0, mode: 'rough', rate: 'not a number' });
  assert.equal(r.status, 400);
  const lines = fs.readFileSync(path.join(L.dir, 'unsent.jsonl'), 'utf8').trim().split('\n').slice(before).map((l) => JSON.parse(l));
  assert.equal(lines.length, 2, JSON.stringify(lines));
  assert.equal(lines[0].p, '/gig/pay');
  assert.deepEqual({ of: lines[1].of, st: lines[1].st }, { of: lines[0].w, st: 400 });
  // Made again by nothing; listed, saying it may not have been saved.
  assert.equal((await L.call('POST', '/api/local/replay', { since: 0 })).status, 200);
  const held = (await L.call('GET', '/api/replay/held')).body.items;
  // Named on the list by its note's own id.
  const it = held.find((x) => x.key === lines[0].w);
  assert.ok(it && it.maybe === true && /check whether it was saved before entering it again/.test(it.text), JSON.stringify(held));
});

test('side gig pay with a calendar, the engine ended while the calendar is fetched: the change is noted', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: secret }, { args: ['--import', stall] });
  t.after(() => L.stop());
  assert.equal((await L.call('PUT', '/api/gig', { on: true, name: 'WH work' })).status, 200);
  const before = notesOf(L.dir).length;
  L.call('PUT', '/api/gig/pay', { gig: 0, mode: 'sessions', calendar: 'https://calendar.example/classes.ics' }).catch(() => null);
  const d = () => { const x = new DatabaseSync(path.join(L.dir, 'ledger.db'), { readOnly: true }); try { return x.prepare('SELECT mode FROM gig_pay WHERE gig = 0').get()?.mode; } catch { return null; } finally { x.close(); } };
  assert.ok(await until(() => d() === 'sessions'), 'the way of paying is saved, and the calendar is being fetched');
  await new Promise((r) => setTimeout(r, 300));
  process.kill(L.pid, 'SIGKILL');
  const mine = notesOf(L.dir).slice(before).filter((n) => n.p === '/gig/pay');
  assert.equal(mine.length, 1, JSON.stringify(notesOf(L.dir).slice(before)));
  assert.equal(typeof mine[0].w, 'string');
});

test('the bank update, timers and start-up are never noted; reading changes nothing', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: secret });
  t.after(() => L.stop());
  const at = notesOf(L.dir).length;
  assert.equal(at, 0, 'nothing at start-up');
  for (const p of ['/api/accounts', '/api/transactions', '/api/goals', '/api/settings']) await L.call('GET', p);
  await L.call('POST', '/api/highlight/seen', { id: 'x' });
  assert.equal(notesOf(L.dir).length, 0, JSON.stringify(notesOf(L.dir)));
});

test('outside an app engine nothing is ever noted', async (t) => {
  const L = await startLedger({});
  t.after(() => L.stop());
  await L.call('PUT', '/api/prices', { on: false });
  assert.equal(fs.existsSync(path.join(L.dir, 'unsent.jsonl')), false);
});

// Every route that changes things, walked on a throwaway Ledger: where it changed the Ledger, its note was first written
// at the write, never only as it answered (the add and a replay's change are noted as they answer, as they must be).
test('every write route that changed the Ledger was noted at its write', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: secret }, { args: ['--import', stall] });
  t.after(() => L.stop());
  const src = fs.readFileSync(new URL('../server/localmark.js', import.meta.url), 'utf8');
  const quiet = new RegExp(src.match(/const QUIET = (\/.*\/);/)[1].slice(1, -1));
  const db = new DatabaseSync(path.join(L.dir, 'ledger.db'), { readOnly: true });
  t.after(() => db.close());
  const version = () => db.prepare('PRAGMA data_version').get().data_version;
  const missed = [], walked = [];
  for (const r of serverRoutes()) {
    if (r.method === 'GET') continue;
    const p = r.url.replace(/^\/api/, '');
    if (quiet.test(p) || /^\/(auth|local|replay|export|import|reset|erase|whole|backup)/.test(p)) continue;
    const before = notesOf(L.dir).length, v = version();
    const answer = await Promise.race([L.call(r.method, r.url, {}), new Promise((ok) => setTimeout(() => ok(null), 1500))]);
    if (version() === v) continue;
    walked.push(`${r.method} ${p}`);
    const mine = notesOf(L.dir).slice(before);
    const ok = (p === '/transactions' && r.method === 'POST') ? mine.length >= 1 : mine.some((n) => typeof n.w === 'string');
    if (!ok) missed.push(`${r.method} ${p} (${answer ? answer.status : 'waiting'}): ${JSON.stringify(mine.map((n) => Object.keys(n)))}`);
  }
  assert.ok(walked.length >= 5, `walked ${walked.length}: ${walked.join(', ')}`);
  assert.deepEqual(missed, []);
});
