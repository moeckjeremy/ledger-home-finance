// A page left open must show figures the server changed by itself (a bank reading at start or on its timer): it asks
// again on coming back into view and now and then while in view, and never while something is being typed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { redrawNow, watchComeBack, RETURN_GAP, IDLE_EVERY } from '../src/comeBack.ts';

const base = { now: 1_000_000, hidden: false, busy: false };

test('coming back asks again, but not twice within a few seconds', () => {
  assert.equal(redrawNow({ ...base, why: 'return', last: base.now - RETURN_GAP }), true);
  assert.equal(redrawNow({ ...base, why: 'return', last: base.now - RETURN_GAP + 1 }), false);
});

test('a page that stays in view asks again every couple of minutes, not sooner', () => {
  assert.equal(redrawNow({ ...base, why: 'timer', last: base.now - IDLE_EVERY }), true);
  assert.equal(redrawNow({ ...base, why: 'timer', last: base.now - IDLE_EVERY + 1 }), false);
  assert.ok(IDLE_EVERY >= 60_000, 'never a busy loop of requests');
});

test('never while hidden, and never while something is being typed or a window is open', () => {
  for (const why of ['return', 'timer']) {
    assert.equal(redrawNow({ ...base, why, last: 0, hidden: true }), false);
    assert.equal(redrawNow({ ...base, why, last: 0, busy: true }), false);
  }
});

test('wired to the page: focus sends one ledger-refresh, a busy page sends none, and stopping stops it', (t) => {
  const sent = [], on = {}, docOn = {};
  let clock = 5_000_000, busy = false;
  t.mock.method(Date, 'now', () => clock);
  const g = globalThis, had = { a: g.addEventListener, r: g.removeEventListener, d: g.dispatchEvent, doc: g.document, si: g.setInterval, ci: g.clearInterval };
  let tick = () => {};
  g.addEventListener = (n, f) => { on[n] = f; }; g.removeEventListener = (n) => { delete on[n]; };
  g.dispatchEvent = (e) => { sent.push(e.type); return true; };
  g.document = { hidden: false, addEventListener: (n, f) => { docOn[n] = f; }, removeEventListener: (n) => { delete docOn[n]; } };
  g.setInterval = (f) => { tick = f; return 1; }; g.clearInterval = () => { tick = () => {}; };
  try {
    const stop = watchComeBack(() => busy);
    on.focus(); assert.deepEqual(sent, [], 'a page just loaded is not asked again at once');
    clock += RETURN_GAP; on.focus(); assert.deepEqual(sent, ['ledger-refresh']);
    on.focus(); assert.equal(sent.length, 1, 'not twice in a row');
    clock += RETURN_GAP; busy = true; on.focus(); docOn.visibilitychange(); assert.equal(sent.length, 1, 'nothing mid-task');
    busy = false; g.document.hidden = true; docOn.visibilitychange(); tick(); assert.equal(sent.length, 1, 'nothing while hidden');
    g.document.hidden = false; docOn.visibilitychange(); assert.equal(sent.length, 2);
    clock += IDLE_EVERY - 1; tick(); assert.equal(sent.length, 2);
    clock += 1; tick(); assert.equal(sent.length, 3, 'the timer asks while in view');
    stop(); clock += IDLE_EVERY; tick(); assert.equal(on.focus, undefined); assert.equal(sent.length, 3);
  } finally { g.addEventListener = had.a; g.removeEventListener = had.r; g.dispatchEvent = had.d; g.document = had.doc; g.setInterval = had.si; g.clearInterval = had.ci; }
});

test('the page turns it on with the same "mid-task" check that holds back an update reload', () => {
  const main = fs.readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
  assert.ok(main.includes('watchComeBack(midTask);'));
});
