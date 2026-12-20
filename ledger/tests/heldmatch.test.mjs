// A tap that reached the iPhone app with no shop and no amount was asked about each time the app opened, though the
// purchase had already been typed in by hand (reported 2026-12-09): the pop-up only looked for a match when the tap
// had its shop. src/heldMatch.ts now offers what was typed in that day or the next.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heldMatches } from '../src/heldMatch.ts';

const at = new Date(2026, 11, 7, 22, 32).getTime();   // Dec 7, 10:32 PM, the phone's own time
const typed = { date: '2026-12-07', amount: -18.40, merchant: 'Corner Market', manual: 1 };
const bank = { date: '2026-12-07', amount: -9.5, merchant: 'Fuel Stop', manual: 0 };

test('a tap with no shop is offered the purchase typed in that day', () => {
  assert.deepEqual(heldMatches({ merchant: '', at }, [bank, typed]), [{ name: 'Corner Market', amount: 18.40, date: '2026-12-07' }]);
});

test('or the next day, since a purchase late in the evening may be typed in after midnight', () => {
  assert.equal(heldMatches({ merchant: '', at }, [{ ...typed, date: '2026-12-08' }]).length, 1);
});

test('without a shop, only what was typed in counts, and money in never does', () => {
  assert.deepEqual(heldMatches({ merchant: '', at }, [bank, { ...typed, amount: 18.40 }]), []);
});

test('another day is not offered', () => {
  assert.deepEqual(heldMatches({ merchant: '', at }, [{ ...typed, date: '2026-12-05' }]), []);
});

test('several typed in that day: up to three to choose from', () => {
  const rows = [1, 2, 3, 4].map((i) => ({ ...typed, merchant: `Shop ${i}` }));
  assert.equal(heldMatches({ merchant: '', at }, rows).length, 3);
});

test('a tap with its shop still takes the bank\'s entry, one only', () => {
  assert.deepEqual(heldMatches({ merchant: 'Fuel Stop', at }, [bank, typed]), [{ name: 'Fuel Stop', amount: 9.5, date: '2026-12-07' }]);
});

test('the pop-up uses it whether or not the tap has its shop', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../src/HeldAmount.tsx', import.meta.url), 'utf8');
  assert.match(src, /heldMatches\(one, rows\)/);
  assert.doesNotMatch(src, /if \(!one\?\.merchant\) return;/);
});

// "Ignore, my bank will add it": offered only when the bank's next download would bring the purchase in.
import { bankWillAdd } from '../src/heldMatch.ts';
import { startLedger } from './helpers.mjs';

test('leaving a waiting tap to the bank is offered only with a connected bank whose access opens', () => {
  assert.equal(bankWillAdd({ connected: true }), true);
  assert.equal(bankWillAdd({ connected: true, cantOpen: true }), false, 'its saved access can\'t be opened: no download comes');
  assert.equal(bankWillAdd({ connected: false }), false);
  assert.equal(bankWillAdd({ connected: true, refused: true }), false, 'access turned off at the bank: no download comes');
  assert.equal(bankWillAdd(null), false, 'no answer: not offered');
});

test('a Ledger with no bank connected says so, so the choice stays hidden there', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const r = await L.call('GET', '/api/simplefin');
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.connected, false);
  assert.equal(bankWillAdd(r.body), false);
});
