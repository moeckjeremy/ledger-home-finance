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

test('the drawn check stands only beside a purchase just added, is done within 400 ms, and holds still when asked', () => {
  const tx = read('pages/Transactions.tsx');
  assert.match(tx, /setToast\(\{ \.\.\.addedToast\(a, paycheck, \{ cents, money \}\), added: true \}\)/);
  assert.match(tx, /\{toast\.added && <svg className="drawn-check"/);
  const b = block('/* The check drawn beside');
  quick(b, 2);
  const draw = b.match(/\.drawn-check path \{[^}]*animation: ico-draw ([0-9.]+)s ease-out ([0-9.]+)s/);
  assert.ok(draw && (Number(draw[1]) + Number(draw[2])) * 1000 <= 400);
  assert.match(b, /prefers-reduced-motion: reduce\) \{ \.drawn-check circle, \.drawn-check path \{ animation: none; \} \}/);
});
