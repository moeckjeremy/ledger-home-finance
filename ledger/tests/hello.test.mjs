// Setup's greeting: one word of welcome per language, taking turns. The device's own language comes first, a
// chosen language stays put, and the words themselves are never run through the dictionaries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HELLO, HOLD, FADE, OUT, IN, helloOrder, helloAt } from '../src/helloCycle.ts';
import { LANGS } from '../src/i18n.ts';

test('there is a greeting for every language Ledger has, and no other', () => {
  assert.deepEqual(Object.keys(HELLO).sort(), LANGS.map((l) => l.id).sort());
  for (const w of Object.values(HELLO)) assert.match(w, /^\p{Lu}\p{Ll}+$/u, `${w} is one plain word`);
});

test('the device\'s own language is shown first, and every language gets its turn', () => {
  assert.deepEqual(helloOrder('en'), ['en', 'es', 'fr']);
  assert.deepEqual(helloOrder('es'), ['es', 'fr', 'en']);
  assert.deepEqual(helloOrder('fr'), ['fr', 'en', 'es']);
  assert.deepEqual(helloOrder('de'), ['en', 'es', 'fr'], 'a language Ledger lacks starts with English');
  const order = helloOrder('fr');
  assert.deepEqual([0, 1, 2, 3, 4].map((n) => helloAt(order, n)), ['fr', 'en', 'es', 'fr', 'en']);
});

test('once a language is chosen its word stays, however long the page has been open', () => {
  const order = helloOrder('en');
  for (const n of [0, 1, 2, 7, 1000]) assert.equal(helloAt(order, n, 'es'), 'es');
  assert.equal(helloAt(order, 1, null), 'es');
  assert.equal(helloAt(order, 1, 'xx'), 'es', 'a language Ledger lacks settles nothing');
});

test('a word holds for about two seconds, only opacity changes, and one word leaves before the next arrives', () => {
  assert.equal(HOLD, 2200);
  assert.deepEqual([OUT, IN, FADE], [200, 250, 450], 'out, then in a little more slowly');
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const rules = css.split('\n').filter((l) => /^\.hello|\.hello-words/.test(l.trim()) || /\{ \.hello-words/.test(l));
  assert.ok(rules.length >= 4, 'the greeting has its rules');
  for (const r of rules) for (const m of r.matchAll(/transition:\s*([^;}]+)/g)) assert.match(m[1], /^(opacity\b|none)/, `only opacity moves: ${m[1]}`);
  assert.ok(!rules.some((r) => /transform|animation|filter/.test(r)), 'no movement, no drawn-on stroke');
  assert.ok(rules.some((r) => r.includes('grid-area: 1 / 1')), 'the words share one cell, so the line never changes size');
  // The arriving word waits exactly as long as the leaving one takes, so the two are never both visible.
  assert.ok(css.includes('.hello-words > span { grid-area: 1 / 1; opacity: 0; transition: opacity var(--hello-out, 200ms) ease-in;'));
  assert.ok(css.includes('.hello-words > span.on { opacity: 1; transition: opacity var(--hello-in, 250ms) ease-out var(--hello-out, 200ms); }'));
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce) { .hello-words > span, .hello-words > span.on { transition: none; } }'));
});

test('the greeting is for the eye: a screen reader hears one word, and the turn-taking stops when the page is hidden or motion is reduced', () => {
  const src = readFileSync(new URL('../src/Hello.tsx', import.meta.url), 'utf8');
  assert.match(src, /className="hello-words" aria-hidden="true"/);
  assert.match(src, /className="sr-only"/);
  assert.match(src, /visibilitychange/);
  assert.match(src, /prefers-reduced-motion: reduce/);
  assert.ok(!/\bt\(/.test(src), 'the greetings are never looked up in a dictionary');
});
