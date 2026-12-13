// Settings' "Checking may run low before payday" kept the amber dot on after it had been looked at with "Show me"
// (reported 2026-12-10): the app counted it as something to fix until payday. "Show me" now tells the app it was
// seen (`low-seen`), and the app leaves it off the dot and the icon's number until the low day changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { needsRows } from '../src/needsRows.ts';

test('the low-checking line is keyed "low", which Show me reports to the app', () => {
  const row = needsRows([], ['low']).find((r) => r.key === 'low');
  assert.ok(row);
  assert.equal(row.link, 'Show me');
  const src = fs.readFileSync(new URL('../src/NeedsBox.tsx', import.meta.url), 'utf8');
  assert.match(src, /tellApp\(\{ type: 'low-seen' \}\)/); assert.match(src, /tellApp\(\{ type: 'low-worse' \}\)/);
});

test('bank faults are not reported as seen: they stay until fixed', () => {
  const src = fs.readFileSync(new URL('../src/NeedsBox.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /bank[^\n]*low-seen/);
});

import { lowWorse, lowOf } from '../src/lowSeen.ts';

const day = '2026-12-14';
test('the same day, crossing below zero brings the dot back', () => {
  assert.equal(lowWorse({ day, figure: 40 }, { day, figure: -200 }), true);
  assert.equal(lowWorse({ day, figure: 40 }, { day, figure: -1 }), true);
});

test('the same day, a drop of more than $50 or 10% brings it back; a small one does not', () => {
  assert.equal(lowWorse({ day, figure: 80 }, { day, figure: 25 }), true);      // down 55
  assert.equal(lowWorse({ day, figure: 80 }, { day, figure: 40 }), false);     // down 40
  assert.equal(lowWorse({ day, figure: 900 }, { day, figure: 780 }), true);    // down 120, over 10%
  assert.equal(lowWorse({ day, figure: 900 }, { day, figure: 830 }), false);   // down 70, under 10%
  assert.equal(lowWorse({ day, figure: -100 }, { day, figure: -160 }), true);  // already below zero, down 60
  assert.equal(lowWorse({ day, figure: 40 }, { day, figure: 90 }), false);     // better
});

test('another day is left to the app, which brings it back itself', () => {
  assert.equal(lowWorse({ day, figure: 40 }, { day: '2026-12-29', figure: -500 }), false);
});

test('the figure is the one the alert is about: before payday, or the lowest without a payday', () => {
  assert.deepEqual(lowOf({ nextPayday: { date: day }, beforePayday: 29.66, lowest: { date: '2026-12-20', balance: 5 } }), { day, figure: 29.66 });
  assert.deepEqual(lowOf({ nextPayday: null, beforePayday: 0, lowest: { date: '2026-12-20', balance: 5 } }), { day: '2026-12-20', figure: 5 });
});

test('once seen, Settings keeps the line without its dot', () => {
  const row = needsRows([], [], [], true).find((r) => r.key === 'low');
  assert.ok(row && row.seen);
  assert.equal(needsRows([], ['low'], [], true).find((r) => r.key === 'low').seen, undefined);
});
