// A money axis (src/chartTicks.ts, evenTicks; src/lib.ts, compact). Net worth's chart once let the chart library pick
// its own marks inside a forced range and showed uneven ones, with the minus after the currency symbol. The marks
// are now round and evenly spaced, zero among them, and a negative puts its sign first, as money() writes it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { buildSync } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

registerHooks({ resolve: (spec, ctx, next) => { try { return next(spec, ctx); } catch (e) { if (spec.startsWith('.')) return next(`${spec}.ts`, ctx); throw e; } } });
const { evenTicks, changeSign, changeTone } = await import('../src/chartTicks.ts');

const even = (t) => t.slice(1).every((v, i) => Math.abs(v - t[i] - (t[1] - t[0])) < 1e-9);

test('the marks are evenly spaced, round, cover the range and include zero when it is crossed', () => {
  for (const [lo, hi] of [[-1150, 1150], [0, 0], [-1000, 1000], [12_340, 18_900], [-52_000, -48_500], [-300, 86_000], [0.4, 3.2]]) {
    const t = evenTicks(lo, hi);
    assert.ok(t.length >= 3 && t.length <= 7, `${lo}..${hi}: ${t}`);
    assert.ok(even(t), `${lo}..${hi} evenly spaced: ${t}`);
    assert.ok(t[0] <= Math.min(lo, hi) && t.at(-1) >= Math.max(lo, hi), `${lo}..${hi} covered: ${t}`);
    const step = t[1] - t[0], mag = 10 ** Math.floor(Math.log10(step));
    assert.ok([1, 2, 2.5, 5, 10].some((m) => Math.abs(step - m * mag) < 1e-9), `round step ${step}`);
    if (Math.min(...t) < 0 && Math.max(...t) > 0) assert.ok(t.includes(0), `zero is a mark: ${t}`);
  }
  assert.deepEqual(evenTicks(-1000, 1000), [-1000, -500, 0, 500, 1000], 'an empty net worth\'s range (nothing, padded by 1,000)');
  assert.ok(!evenTicks(-1000, 1000).some((v) => Object.is(v, -0)), 'no negative zero');
});

test('a negative compact amount puts its sign before the currency symbol', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-axis-'));
  try {
    const lib = path.join(dir, 'lib.mjs');
    buildSync({ entryPoints: [new URL('../src/lib.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', outfile: lib, logLevel: 'silent' });
    globalThis.localStorage = { getItem: () => null, setItem() {} };
    globalThis.location = { pathname: '/', origin: 'http://localhost', hash: '', href: 'http://localhost/' };
    globalThis.window = globalThis; globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
    globalThis.document = { documentElement: {}, addEventListener() {} };
    return import(lib).then(({ compact, money }) => {
      assert.equal(compact(-300), '-$300');
      assert.equal(compact(-1000), '-$1.0k');
      assert.equal(compact(-25_000), '-$25k');
      assert.equal(compact(1500), '$1.5k');
      assert.equal(compact(0), '$0');
      assert.equal(compact(-0.2), '$0', 'what rounds to nothing has no sign');
      assert.ok(money(-300).startsWith('-'), 'the same order as money()');
    });
  } finally { setTimeout(() => fs.rmSync(dir, { recursive: true, force: true }), 2000); }
});

test('a change of nothing is plain ink with no sign; green and a plus only above zero, red and a minus only below', () => {
  assert.deepEqual([changeTone(0), changeSign(0)], ['', '']);
  assert.deepEqual([changeTone(0.3), changeSign(-0.4)], ['', '']);
  assert.deepEqual([changeTone(-0.5), changeSign(-0.5)], ['bad', '-'], 'rounded as money() rounds: half a unit away from zero');
  assert.deepEqual([changeTone(0.5), changeSign(0.5)], ['good', '+']);
  assert.deepEqual([changeTone(250), changeSign(250)], ['good', '+']);
  assert.deepEqual([changeTone(-250), changeSign(-250)], ['bad', '-']);
});

test('no two marks read the same once written as compact amounts, over a spread of ranges', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-axis2-'));
  try {
    const lib = path.join(dir, 'lib.mjs');
    buildSync({ entryPoints: [new URL('../src/lib.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', outfile: lib, logLevel: 'silent' });
    globalThis.localStorage = { getItem: () => null, setItem() {} };
    globalThis.location = { pathname: '/', origin: 'http://localhost', hash: '', href: 'http://localhost/' };
    globalThis.window = globalThis; globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
    globalThis.document = { documentElement: {}, addEventListener() {} };
    const { compact } = await import(lib);
    const ranges = [[1200.10, 1201.90], [0.4, 3.2], [-2, 2], [9990, 10010], [9000, 12000], [99_950, 100_050], [-1500.5, -1499.5], [512.3, 518.9], [-250, 86_000], [1_000_000, 1_000_400]];
    for (let i = 0; i < 200; i++) { const a = (i * 7919) % 250_000 - 50_000, w = ((i * 104729) % 9000) / (1 + (i % 7)); ranges.push([a, a + w]); }
    for (const [lo, hi] of ranges) {
      const t = evenTicks(lo, hi), labels = t.map(compact);
      assert.equal(new Set(labels).size, labels.length, `${lo}..${hi}: ${labels.join(' ')}`);
      assert.ok(even(t), `${lo}..${hi} evenly spaced: ${t}`);
      assert.ok(t[0] <= lo && t.at(-1) >= hi, `${lo}..${hi} covered: ${t}`);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
