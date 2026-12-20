// Every route that changes something and is noted for a device's replay is declared in server/replayroutes.js, with
// where its record numbers are: walked from the routes the running server registers, so a new one can't be forgotten.
// Throwaway Ledger only.
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { startLedger, serverRoutes } from './helpers.mjs';
import { ROUTES, REPLAY, REPLAY_NEXT, findRoute } from '../server/replayroutes.js';

test('every noted route is declared for the replay', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: 'w'.repeat(40) });
  t.after(() => L.stop());
  await new Promise((go) => setTimeout(go, 300));
  assert.doesNotMatch(L.errors(), /not declared for the replay/, L.errors().slice(-2000));
  // The walk itself sees the routes: a few that must be there.
  for (const k of ['PATCH /transactions/:id', 'POST /transactions/categorize', 'PUT /settings']) assert.ok(ROUTES[k], k);
});

test('every declared route is one the server has, and each address finds its own entry', () => {
  const have = new Set(serverRoutes({ files: fs.readdirSync(new URL('../server/', import.meta.url)).filter((f) => f.endsWith('.js')) }).map((r) => `${r.method} ${r.path.replace(/^\/api/, '')}`));
  for (const k of Object.keys(ROUTES)) {
    assert.ok(have.has(k), `declared but not registered: ${k}`);
    const [m, p] = k.split(' ');
    assert.equal(findRoute(m, p.replace(/:[A-Za-z_]+/g, '7'))?.key, k, k);
  }
});

test('every route made again says whether it takes something away (removes), so none is a removal by default', () => {
  const none = Object.entries(ROUTES).filter(([, d]) => !d.hold && !(d.removes === true || d.removes === false || typeof d.removes === 'function')).map(([k]) => k);
  assert.deepEqual(none, [], `routes without removes: ${none.join(', ')}`);
});

// What is made again by itself is short, and each entry is proven by a test that compares every table of a diverged
// copy before and after (tests/replayallow.test.mjs): named here, so an entry can't join without one.
test('every route made again by itself is a declared route, not a held one, and has its whole-Ledger test by name', () => {
  const proofs = fs.readFileSync(new URL('./replayallow.test.mjs', import.meta.url), 'utf8');
  const keys = Object.keys(REPLAY_NEXT);
  assert.ok(keys.length <= 10, 'the list stays short');
  for (const key of keys) {
    assert.ok(ROUTES[key] && !ROUTES[key].hold, `${key} is a declared route that isn't held`);
    const { test: name, ok, side } = REPLAY_NEXT[key];
    assert.equal(typeof ok, 'function', key);
    assert.ok(Array.isArray(side), `${key} lists what else it writes`);
    assert.ok(typeof name === 'string' && proofs.includes(`test('${name.replace(/'/g, "\\'")}'`), `${key}'s test "${name}" is in tests/replayallow.test.mjs`);
  }
});

test('the switch that empties the list only ever narrows it, and nothing in Ledger sets it', async () => {
  const { replayable, findRoute: route } = await import('../server/replayroutes.js');
  const was = process.env.LEDGER_REPLAY_NONE, before = { t: process.env.LEDGER_TEST, n: process.env.LEDGER_REPLAY_NEXT };
  process.env.LEDGER_TEST = '1'; process.env.LEDGER_REPLAY_NEXT = '1';
  const listed = [route('POST', '/transactions'), { date: '2026-12-01', merchant: 'x', amount: 1, category_id: 1, account_id: 1 }];
  const other = [route('POST', '/goals'), { name: 'x', target: 1 }];
  try {
    for (const v of [undefined, '', '0', 'no', 'false', 'yes', 'true', '2', ' 1', '1 ', 'ALL', '*']) {
      if (v === undefined) delete process.env.LEDGER_REPLAY_NONE; else process.env.LEDGER_REPLAY_NONE = v;
      assert.equal(replayable(...listed), true, `listed route with the switch at ${JSON.stringify(v)}`);
      assert.equal(replayable(...other), false, `a route not on the list stays held with the switch at ${JSON.stringify(v)}`);
    }
    process.env.LEDGER_REPLAY_NONE = '1';
    assert.equal(replayable(...listed), false, 'with the switch at 1, nothing is made again');
  } finally {
    if (was === undefined) delete process.env.LEDGER_REPLAY_NONE; else process.env.LEDGER_REPLAY_NONE = was;
    for (const [k, v] of [['LEDGER_TEST', before.t], ['LEDGER_REPLAY_NEXT', before.n]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  // Only the list's own file reads it; no page, server file or script sets it.
  const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (['node_modules', 'dist', '.git', '.claude', 'data', 'tests'].includes(e.name) ? [] : files(path.join(dir, e.name))) : [path.join(dir, e.name)]);
  const naming = files(root).filter((f) => /\.(js|mjs|ts|tsx|sh|swift|json|yaml|yml)$/.test(f) && fs.readFileSync(f, 'utf8').includes('LEDGER_REPLAY_NONE')).map((f) => path.relative(root, f));
  assert.deepEqual(naming, ['server/replayroutes.js']);
});

// 0.2.14 makes nothing again by itself: the list in force is empty, and the next release's three changes are made only
// on a test Ledger that asks for them with both switches at exactly "1"; nothing outside the tests sets either.
test('0.2.14 makes nothing again: the list is empty, and only a test Ledger asking exactly can use the next one', async () => {
  const { replayable, replayList, findRoute: route } = await import('../server/replayroutes.js');
  assert.deepEqual(Object.keys(REPLAY), [], 'the released list is empty');
  const add = [route('POST', '/transactions'), { date: '2026-12-01', merchant: 'x', amount: 1, category_id: 1, account_id: 1 }];
  const keep = { t: process.env.LEDGER_TEST, n: process.env.LEDGER_REPLAY_NEXT };
  try {
    for (const [t, n] of [[undefined, undefined], [undefined, '1'], ['1', undefined], ['', '1'], ['true', '1'], ['1', 'true'], ['1', ' 1'], ['1', 'yes'], ['0', '1']]) {
      for (const [k, v] of [['LEDGER_TEST', t], ['LEDGER_REPLAY_NEXT', n]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
      assert.equal(replayable(...add), false, `nothing made with LEDGER_TEST=${JSON.stringify(t)} LEDGER_REPLAY_NEXT=${JSON.stringify(n)}`);
      assert.deepEqual(Object.keys(replayList()), []);
    }
    process.env.LEDGER_TEST = '1'; process.env.LEDGER_REPLAY_NEXT = '1';
    assert.equal(replayable(...add), true, 'a test Ledger asking for the next list gets it');
  } finally { for (const [k, v] of [['LEDGER_TEST', keep.t], ['LEDGER_REPLAY_NEXT', keep.n]]) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, '..');
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (['node_modules', 'dist', '.git', '.claude', 'data', 'tests'].includes(e.name) ? [] : files(path.join(dir, e.name))) : [path.join(dir, e.name)]);
  const naming = files(root).filter((f) => /\.(js|mjs|ts|tsx|sh|swift|json|yaml|yml)$/.test(f) && fs.readFileSync(f, 'utf8').includes('LEDGER_REPLAY_NEXT')).map((f) => path.relative(root, f));
  assert.deepEqual(naming, ['server/replayroutes.js'], 'nothing in Ledger sets the next list');
});
