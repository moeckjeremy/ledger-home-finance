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

test('changing button words fade in quickly, only when they change, and hold still for reduced motion and the tour', () => {
  assert.match(ui, /className=\{moved\.current \? 'swap' : undefined\}/);
  quick(block('/* Words that change in place'), 1);
  assert.match(css, /\.swap-box \{[^}]*max-width: 100%/, 'never wider than its button');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.swap \{ animation: none; \} \}/);
  assert.match(css, /body:has\(\.tour-layer\) \.swap \{ animation: none; \}/);
});
