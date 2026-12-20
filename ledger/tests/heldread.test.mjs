// The list of changes that weren't kept shows every row, drawn in parts as it scrolls; "Got it" marks read only the
// rows that were drawn, so a row never on screen is never marked read and gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIST_PART, rowsShown, readKeys, byDay, countLine, allRows } from '../src/listShown.ts';

const held = (n) => Array.from({ length: n }, (_, i) => ({ key: `k${i + 1}` }));

test('a short list: every row is drawn and every one is marked read', () => {
  assert.equal(rowsShown(7, LIST_PART), 7);
  assert.deepEqual(readKeys(held(7), allRows(7)), held(7).map((x) => x.key));
});

test('2000 held, one part drawn: only that part is marked read, the rest stays listed in order', () => {
  const all = held(2000);
  const read = readKeys(all, allRows(LIST_PART));
  assert.equal(read.length, LIST_PART);
  assert.deepEqual(read, all.slice(0, LIST_PART).map((x) => x.key));
  assert.equal(readKeys(all, allRows(2000)).length, 2000, 'every row seen: all of them');
  assert.deepEqual(readKeys(all, []), []);
  assert.deepEqual(readKeys(all, [5, 1, 1, 3000]), ['k2', 'k6'], 'in list order, once each, nothing past the end');
});

test('rows are grouped by day, oldest first, each day once', () => {
  const rows = [{ day: 'Dec 2', n: 1 }, { day: 'Dec 2', n: 2 }, { day: 'Dec 13', n: 3 }];
  assert.deepEqual(byDay(rows), [{ day: 'Dec 2', rows: [rows[0], rows[1]] }, { day: 'Dec 13', rows: [rows[2]] }]);
  assert.deepEqual(byDay([{ n: 1 }]), [{ day: '', rows: [{ n: 1 }] }], 'rows with no day have no header');
});

test('the count line says how many and the days they span', () => {
  assert.equal(countLine(312, 'Dec 2', 'Dec 13'), '312 changes · Dec 2 to Dec 13');
  assert.equal(countLine(2000, 'Dec 2', 'Dec 13'), '2,000 changes · Dec 2 to Dec 13');
  assert.equal(countLine(6, 'Dec 13', 'Dec 13'), '6 changes · Dec 13');
  assert.equal(countLine(2, '', ''), '2 changes');
  assert.equal(countLine(1, 'Dec 13', 'Dec 13'), '1 change · Dec 13');
});

// LS-1: after "Got it" the bar can't open the same rows again while the answer is on its way, and if marking them read
// fails they come back to it.
import fs from 'node:fs';
import { withoutKeys } from '../src/listShown.ts';

test('rows read leave the bar at once; a list fetched meanwhile leaves them out; nothing else is touched', () => {
  const rows = held(8);
  assert.deepEqual(withoutKeys(rows, ['k1', 'k2']).map((x) => x.key), ['k3', 'k4', 'k5', 'k6', 'k7', 'k8']);
  assert.equal(withoutKeys(rows, null), rows, 'nothing being read: the same list');
  assert.equal(withoutKeys(rows, new Set()), rows);
});

test('the bar takes the read rows off before asking, opens nothing while asking, and puts them back if it fails', () => {
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const fn = app.slice(app.indexOf('const explain = async () => {'), app.indexOf("sessionStorage.removeItem('ledger-share-dropped')", app.indexOf('const explain = async () => {')));
  assert.match(fn, /^const explain = async \(\) => \{\s*if \(acking\.current\) return;/, 'opening while the answer is on its way does nothing');
  const off = fn.indexOf('setHeld(withoutKeys(held, keys))'), ask = fn.indexOf("'/api/replay/held/read'"), back = fn.indexOf('catch { setHeld(before); return; }');
  assert.ok(off > 0 && ask > off, 'taken off the bar before the request goes');
  assert.ok(back > ask, 'put back when it fails');
  assert.match(fn, /finally \{ acking\.current = null; \}/);
  assert.match(app, /setHeld\(withoutKeys\(Array\.isArray\(r\?\.items\) \? r\.items : \[\], acking\.current\)\)/, 'a list fetched meanwhile leaves them out');
});

// HL-1: only rows that have been wholly in view count as read; closing the list any way but Got it marks none read.
// HL-6: a list asked for before rows were marked read, answering after, never brings them back.
import { seenRows } from '../src/listShown.ts';

test('only rows wholly seen count: 200 drawn with 6 in view is 6, a part drawn below is not seen, scrolling adds', () => {
  const rows = Array.from({ length: 200 }, (_, i) => ({ i, top: 100 + i * 40, bottom: 140 + i * 40 }));
  const n = (set) => [...set].sort((a, b) => a - b);
  assert.deepEqual(n(seenRows(rows, 100, 340)), [0, 1, 2, 3, 4, 5], 'six rows fit the visible area');
  assert.deepEqual(n(seenRows(rows, 100, 360)), [0, 1, 2, 3, 4, 5], 'a row half in view is not seen');
  const seen = seenRows(rows, 100, 340);
  // A jump from rows 1-6 straight to rows 101-106: the 94 between were never on screen and stay unseen.
  const jumped = rows.map((r) => ({ ...r, top: r.top - 4000, bottom: r.bottom - 4000 }));
  seenRows(jumped, 100, 340, seen);
  assert.deepEqual(n(seen), [0, 1, 2, 3, 4, 5, 100, 101, 102, 103, 104, 105], 'a jump marks only the rows landed on');
  const keys = readKeys(held(200), seen);
  assert.equal(keys.length, 12);
  assert.ok(!keys.includes('k7') && !keys.includes('k100'), 'rows 7 to 100 stay listed');
  seenRows(rows, 100, 340, seen);
  assert.equal(seen.size, 12, 'scrolling back up adds nothing new and keeps what was seen');
  assert.equal(seenRows([], 100, 340).size, 0);
});

test('a row taller than the list is seen once its top and its bottom have each been in view, or when it fills it', () => {
  // A 240-high list; row 1 is 400 high (large text, a long shop name, the figures on its sub-line).
  const at = (shift) => [{ i: 0, top: 100 - shift, bottom: 140 - shift }, { i: 1, top: 140 - shift, bottom: 540 - shift }, { i: 2, top: 540 - shift, bottom: 580 - shift }];
  const n = (set) => [...set].sort((a, b) => a - b);
  const seen = new Set(), ends = new Map();
  seenRows(at(0), 100, 340, seen, ends);
  assert.deepEqual(n(seen), [0], 'its top alone in view: not seen');
  seenRows(at(240), 100, 340, seen, ends);
  assert.deepEqual(n(seen), [0, 1, 2], 'scrolled until its bottom is in view: seen');
  // Jumped straight to its bottom, its top never in view: not seen.
  const s2 = new Set(), e2 = new Map();
  seenRows(at(240), 100, 340, s2, e2);
  assert.deepEqual(n(s2), [2], 'only its bottom seen');
  // Filling the area top to bottom, neither end in view: seen.
  assert.deepEqual(n(seenRows(at(100), 100, 340)), [1], 'a row filling the list from top to bottom is seen');
  // An ordinary row glimpsed at the foot, then at the head after a jump: its middle never showed, so it is not seen.
  const s4 = new Set(), e4 = new Map();
  seenRows([{ i: 7, top: 335, bottom: 375 }], 100, 340, s4, e4);
  seenRows([{ i: 7, top: 65, bottom: 105 }], 100, 340, s4, e4);
  assert.deepEqual(n(s4), [], 'two partial views of an ordinary row are not a reading');
});

test('the dialog reports rows seen, never rows drawn; Got it alone marks read; a late list answer is dropped', () => {
  const ui = fs.readFileSync(new URL('../src/ui.tsx', import.meta.url), 'utf8');
  assert.match(ui, /const answer = \(v: any\) => \{ if \(a\.list\) \{ const n = a\.list\.length; a\.shown\?\.\(\[\.\.\.seen\.current\]\.filter\(\(i\) => i < n\)/, 'the rows given are those seen');
  assert.doesNotMatch(ui, /rowsShown\(a\.list\.length, drawn\)/, 'never the rows drawn');
  assert.match(ui, /seen\.current = new Set\(\); ends\.current = new Map\(\); setA\(next\)/, 'a new list starts with none seen, no row half seen');
  assert.match(ui, /box\.top, box\.bottom, seen\.current, ends\.current\)/, 'a tall row\'s ends are kept between scrolls');
  assert.match(ui, /data-i=\{x\.n\}/);
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const fn = app.slice(app.indexOf('const explain = async () => {'), app.indexOf("sessionStorage.removeItem('ledger-share-dropped')", app.indexOf('const explain = async () => {')));
  const stop = fn.indexOf('if (ok !== true) return;'), ask = fn.indexOf("'/api/replay/held/read'");
  assert.ok(stop > 0 && stop < ask, 'closed with Escape: nothing marked read');
  assert.match(fn, /readGen\.current\+\+; setHeld/, 'a read counts the generation up');
  assert.match(app, /const gen = readGen\.current; api<\{ items: Held\[\] \}>\('\/api\/replay\/held'\)\.then\(\(r\) => \{ if \(gen === readGen\.current\) setHeld/, 'an answer from before the read is dropped');
});
