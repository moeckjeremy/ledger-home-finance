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

test('choosing from a menu runs at once; only dismissing it waits for the fade, and never under reduced motion', () => {
  assert.match(ui, /onClick=\{\(\) => \{ onClose\(\); i\.run\(\); \}\}/);
  assert.match(ui, /className="menu-layer" onClick=\{dismiss\}/);
  const at = ui.indexOf('const dismiss = () => {');
  assert.match(ui.slice(at, at + 200), /reducedMotion\(\)\) return onClose\(\)/);
  quick(block('.menu { position: fixed;'), 2);
  assert.match(css, /body:has\(\.tour-layer\) :is\(\.menu, \.menu\.leaving\) \{ animation: none; \}/);
});

test('a menu fading back closes once, however many times it is dismissed meanwhile', () => {
  const ui = readFileSync(new URL('../src/ui.tsx', import.meta.url), 'utf8');
  const dismiss = ui.slice(ui.indexOf('const dismiss = () => {'), ui.indexOf('const dismiss = () => {') + 260);
  assert.match(dismiss, /if \(going\.current\) return;/);
  assert.match(dismiss, /going\.current = true;\s*setLeaving\(true\)/);
});
