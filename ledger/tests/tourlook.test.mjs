// Two things seen on an iPhone in a team look (2026-12-09). The tour's light shrank to the middle of the screen
// and sprang back on a Next that changed page, because the element it was on had left the page before the next
// stop's was found (src/tourLight.ts). And Settings' Look box was lighter and see-through beside the other boxes,
// with an empty strip and a line above its first row (src/styles.css).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { nextLight } from '../src/tourLight.ts';

const box = { left: 10, top: 20, width: 100, height: 50 };
const moved = { left: 40, top: 60, width: 120, height: 70 };

test('the light keeps its place while the page is swapped, instead of shrinking to nothing', () => {
  assert.deepEqual(nextLight({ isConnected: false }, box, () => { throw new Error('measured a gone element'); }), box);
});

test('an element still on the page is measured', () => {
  assert.deepEqual(nextLight({ isConnected: true }, box, () => moved), moved);
});

test('a stop with nothing to light has no light', () => {
  assert.equal(nextLight(null, box, () => moved), null);
});

test('the tour uses it, and opens a stop\'s menu before measuring', () => {
  const tour = fs.readFileSync(new URL('../src/Tour.tsx', import.meta.url), 'utf8');
  assert.match(tour, /nextLight\(el, prev,/);
  assert.doesNotMatch(tour, /isConnected \? boxOf\(target\.current\) : null/);
  assert.match(tour, /if \(stop\.open && !opened\)/);
});

const css = fs.readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

test('in a themed look the Look box takes the same two coats as the rows around it', () => {
  const m = css.match(/((?:html\[data-season\][^{]*,\s*(?:\/\*[\s\S]*?\*\/\s*)?)+html\[data-season\][^{]*)\{([^}]*)\}/g) || [];
  const rule = m.find((r) => r.includes('.stack > .card[data-go="appearance"]'));
  assert.ok(rule, 'the Look box is in the rows\' rule');
  assert.ok(rule.includes('.stack > .fold:not(.plain)'));
  assert.match(rule, /background: linear-gradient\(var\(--glass\), var\(--glass\)\), var\(--glass\)/);
});

test('the first plain row of a card has no line above it', () => {
  assert.match(css, /^\.card > \.fold\.plain:first-child \{ border-top: 0; \}/m);
});

test('the Look box\'s titles and dividers line up with the boxes around it (the designer, 2026-12-09)', () => {
  assert.match(css, /^\.card:has\(> \.fold\.plain:first-child\) \{ padding-left: 0; padding-right: 0; \}/m);
  assert.match(css, /^html \.card:has\(> \.fold\.plain:first-child\) > \.fold\.plain > button\.fold-head:not\(\.primary\):not\(\.link\) \{[^}]*padding-left: 18px; padding-right: 18px;/m);
  assert.match(css, /^\.card:has\(> \.fold\.plain:first-child\) > \.fold\.plain > \.fold-body \{ padding-left: 18px; padding-right: 18px; \}/m);
});
