// What Settings' Apple Pay box says about a phone's automation (src/tapState.ts). After his debit-card tap of 2026-12-05
// the box read "needs a fix" though the automation was right: the card's bank had given Wallet no details. Once the
// phone has handed over a whole purchase, a tap without details is the bank's, and the box stays "On".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tapState } from '../src/tapState.ts';

const at = 'Dec 5, 2026 at 3:07 PM: ';

test('a whole purchase reads On, and the year is left out of the time', () => {
  const s = tapState(`${at}merchant received, amount received, card received, no digits`, 0, false);
  assert.equal(s.label, 'On'); assert.equal(s.ok, true); assert.equal(s.when, 'Dec 5 at 3:07 PM');
});

test('before the automation is proven, a purchase without its shop needs a fix', () => {
  const s = tapState(`${at}merchant missing, amount received, card received, no digits`, 0, false);
  assert.equal(s.label, 'On, needs a fix'); assert.equal(s.leftOut, 'shop');
});

test('once proven, the same purchase reads On: the bank left it out', () => {
  const s = tapState(`${at}merchant missing, amount received, card received, no digits`, 0, true);
  assert.equal(s.label, 'On'); assert.equal(s.ok, true); assert.equal(s.leftOut, 'shop');
});

test('once proven, an empty tap held for its amount is On and waiting, never a fix', () => {
  const s = tapState(`${at}merchant missing, amount waiting, card missing`, 1, true);
  assert.equal(s.label, 'On'); assert.equal(s.keptNow, true); assert.equal(s.ok, false, 'amber while it waits');
});

test('a run with nothing in it on an unproven phone is the play button: not finished, not a fix', () => {
  const s = tapState(`${at}merchant missing, amount missing, card missing`, 0, false);
  assert.equal(s.test, true); assert.equal(s.label, 'On, not finished');
});

test('two runs for one tap are noted without upsetting what came', () => {
  const s = tapState(`${at}merchant received, amount received, card received, no digits, 2 runs within 2 minutes`, 0, false);
  assert.equal(s.label, 'On'); assert.deepEqual(s.missing, []);
});

test('no report yet: not finished', () => {
  assert.equal(tapState('', 0, true).label, 'On, not finished');
});

test('the Shortcuts card opens on the first "Turn this on" only, and never once an automation is proven', async () => {
  const { tapIntroDue, tapIntroSeen } = await import('../src/tapState.ts');
  const store = { m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = String(v); } };
  assert.equal(tapIntroDue(true, store), false, 'a phone whose automation already works is not told to make one');
  assert.equal(tapIntroDue(false, store), true);
  tapIntroSeen(store);
  assert.equal(tapIntroDue(false, store), false, 'once seen on this device, not again');
  const broken = { getItem() { throw new Error('private'); }, setItem() { throw new Error('private'); } };
  assert.equal(tapIntroDue(false, broken), false, 'a storage that refuses never traps someone in the card');
  tapIntroSeen(broken);
});
