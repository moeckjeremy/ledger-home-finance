// The tour's card on a phone never covers what it points at (the designer, 2026-12-12: on the Recurring stop the taller
// stacked card covered "Add a bill"). src/tourPlace.ts, by the numbers; the stop pictures are in the previews.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeOnPhone } from '../src/tourPlace.ts';

const H = 700, pad = 7;
const lightTop = (b) => b.top - pad, lightBottom = (b) => b.top + b.height + pad;
const clear = (b, at, h) => at.top + h <= lightTop(b) - 12 + 0.5 || at.top >= lightBottom(b) + 12 - 0.5;

test('lower half: above it, 12px from the light; upper half: below it', () => {
  const low = { top: 450, height: 40 }, at = placeOnPhone(low, H, 300);
  assert.equal(at.top + 300, lightTop(low) - 12);
  assert.equal(at.cap, undefined);
  const high = { top: 80, height: 40 }, at2 = placeOnPhone(high, H, 300);
  assert.equal(at2.top, lightBottom(high) + 12);
});

test('the Recurring case: lower half and too tall for the room above, so above, held short, never over the light', () => {
  const b = { top: 360, height: 44 }, at = placeOnPhone(b, H, 400);
  assert.ok(at.top < b.top, 'above, the larger side');
  assert.equal(at.cap, b.top - pad - 12 - 12);
  assert.ok(clear(b, at, at.cap));
});

test('the other side when only it fits: upper half, too little room below', () => {
  const b = { top: 420, height: 10 }, H2 = 1000, at = placeOnPhone(b, H2, 450);   // upper half of a tall screen
  assert.ok(at.top > b.top, 'below first');
  const c = { top: 420, height: 10 }, at2 = placeOnPhone(c, 700, 380);              // lower half: above has 389
  assert.ok(at2.top + 380 <= lightTop(c) - 12 + 0.5);
});

test('neither side tall enough: the larger side, the card held to it, and still clear of the light', () => {
  const b = { top: 300, height: 80 }, at = placeOnPhone(b, H, 600);
  assert.ok(at.cap > 0 && at.cap < 600);
  assert.ok(clear(b, at, at.cap));
  assert.ok(at.top >= 12 && at.top + at.cap <= H - 12 + 0.5, 'on the screen');
});

test('a tall light such as the open + menu: the card goes above it', () => {
  const b = { top: 400, height: 280 }, at = placeOnPhone(b, H, 330);
  assert.ok(clear(b, at, at.cap ?? 330));
  assert.ok(at.top < b.top);
});

test('a tall light in the middle that fits with the whole card: scroll once so the card goes under it, whole', () => {
  const b = { top: 250, height: 280 }, at = placeOnPhone(b, H, 320, pad, 12, true);
  assert.equal(at.shift, b.top - pad - 12, 'the light to the top edge');
  assert.equal(at.cap, undefined);
  // After the scroll the light is at the top, and the card fits under it.
  const moved = { top: b.top - at.shift, height: b.height }, again = placeOnPhone(moved, H, 320, pad, 12, false);
  assert.equal(again.cap, undefined);
  assert.equal(again.top, moved.top + moved.height + pad + 12);
  // Not when the light and the card can't both fit, and never twice for a stop.
  assert.equal(placeOnPhone({ top: 150, height: 500 }, H, 320, pad, 12, true).shift, undefined);
  assert.equal(placeOnPhone(b, H, 320, pad, 12, false).shift, undefined);
});

test('a light taller than either side can share ("Make it yours"): the whole card at the bottom edge, Next in reach', () => {
  const b = { top: 49, height: 682 }, at = placeOnPhone(b, H, 330, pad, 12, false, 230);
  assert.equal(at.over, true);
  assert.equal(at.cap, undefined, 'whole');
  assert.equal(at.top, H - 12 - 330, 'on the screen, at the bottom edge');
  // A card taller than the screen is held to it.
  const tall = placeOnPhone(b, H, 900, pad, 12, false, 230);
  assert.equal(tall.cap, H - 24);
  assert.equal(tall.top, 12);
  // Room on a side for the card's buttons and a few lines: it stays clear of the light, held short.
  const some = placeOnPhone({ top: 300, height: 80 }, H, 600, pad, 12, false, 230);
  assert.equal(some.over, undefined);
  assert.ok(some.cap >= 230);
});

test('"Show me everything" on the closing card arrives at the next stop: the arrival waits on `full` as well as the number', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/Tour.tsx', import.meta.url), 'utf8');
  assert.match(src, /setFull\(true\); setReady\(false\); setN\(first\.length\)/, 'the button keeps the closing card\'s number');
  assert.match(src, /\}, \[n, full, measure\]\);/, 'so the arrival must run again when the tour becomes the full one');
});

test('the card stays on the screen even when what it points at is still out of view', () => {
  const H = 780, below = placeOnPhone({ top: 2499, height: 695 }, H, 361), aboveIt = placeOnPhone({ top: -900, height: 40 }, H, 361);
  for (const at of [below, aboveIt]) {
    assert.ok(at.top >= 12, `top ${at.top}`);
    assert.ok(at.top + (at.cap ?? 361) <= H - 12, `bottom ${at.top + (at.cap ?? 361)}`);
  }
});

test('a touch, wheel, click or key on a stop ends its scrolling to make room (never under someone\'s finger)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/Tour.tsx', import.meta.url), 'utf8');
  assert.match(src, /const hands = \(\) => \{ shifts\.current = \{ n, count: 3 \}; \};/);
  assert.match(src, /const HANDS = \['touchstart', 'wheel', 'mousedown', 'keydown'\];/);
  assert.match(src, /inPage && shifts\.current\.count < 3/, 'the shift is allowed only below that count');
  assert.match(src, /if \(shifts\.current\.n !== n\) shifts\.current = \{ n, count: 0 \};/, 'and a new stop starts its own count');
});
