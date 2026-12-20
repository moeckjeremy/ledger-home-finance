// Small motions on the page: each must stay still for someone who asked their device for less motion,
// stay still under the tour, never hold back the result of a tap, and never say more than is true.
// These read the page's source, since the motions are styles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const css = read('styles.css');
const ui = read('ui.tsx');
const block = (start) => css.slice(css.indexOf(start), css.indexOf('\n\n', css.indexOf(start)));
const quick = (b, n) => {
  const times = [...b.matchAll(/animation: [a-z-]+ ([0-9.]+)s/g)].map((m) => Number(m[1]) * 1000);
  assert.ok(times.length >= n, `${times.length} animations`);
  for (const ms of times) assert.ok(ms <= 400, `${ms} ms`);
};

test('only a box the person checks bounces, once, quickly, and never for reduced motion or under the tour', () => {
  const main = read('main.tsx');
  const at = main.indexOf('// A checkbox the person has just checked');
  assert.match(main.slice(at, at + 500), /box\?\.type !== 'checkbox' \|\| !box\.checked\) return/);
  assert.doesNotMatch(css, /input\[type="checkbox"\]:checked \{ animation/);
  quick(block('/* A checkbox the person has just checked'), 1);
  assert.match(css, /body:has\(\.tour-layer\) input\[type="checkbox"\]\.popped \{ animation: none; \}/);
});

test('a box checked under the tour or with less motion never gets the class, so it cannot bounce late', () => {
  const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
  const on = main.slice(main.indexOf('// A checkbox the person has just checked'));
  const guard = on.indexOf(".tour-layer')) return");
  assert.ok(guard > 0 && guard < on.indexOf("classList.add('popped')"));
  assert.match(on.slice(0, guard), /prefers-reduced-motion: reduce/);
});
