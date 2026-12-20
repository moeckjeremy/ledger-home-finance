// On a phone the Menu button and the + float over the bottom of the page. An add form opening part way down rested with
// its Add and Cancel buttons under the Menu button (the R4 walk at 393). src/floatClear.ts moves the page just enough.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { clearScroll, FLOATING, GAP } from '../src/floatClear.ts';

test('a form ending under the floating controls is moved clear of them, its top kept on screen', () => {
  // 852 high screen (after the bottom inset), form from 175 to 780: its end must be at 852 - 90 = 762 or above.
  assert.equal(clearScroll(175, 780, 852), 780 + FLOATING + GAP - 852);
  assert.equal(clearScroll(175, 700, 852), 0, 'already clear: not moved');
  // A form taller than the room: moved only until its top reaches the top.
  assert.equal(clearScroll(100, 1400, 852), 100 - 12);
  assert.equal(clearScroll(12, 1400, 852), 0);
});

test('the floating controls are where floatClear says, and the page ends clear of them', () => {
  const css = fs.readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const phone = css.slice(css.indexOf("/* The phone's Menu button"));
  const menu = phone.match(/\.pmenu-btn \{[^}]*bottom: calc\((\d+)px[^}]*height: (\d+)px/);
  assert.ok(menu, 'the Menu button rule is found');
  assert.equal(Number(menu[1]) + Number(menu[2]), FLOATING, 'the Menu button\'s top edge');
  const fab = phone.match(/\.fab-wrap \{[^}]*bottom: calc\((\d+)px/);
  assert.ok(Number(fab[1]) + 56 <= FLOATING, 'the + is no taller');
  const pad = phone.match(/\.main \{ padding-bottom: calc\((\d+)px/);
  assert.ok(Number(pad[1]) >= FLOATING + GAP, `the page's end is ${pad[1]}px up, at least ${FLOATING + GAP}`);
});
