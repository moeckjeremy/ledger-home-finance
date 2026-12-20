// The shown parts of "Where the money went" add up to the shown total (src/wholeParts.ts; an outside visual review: eight
// categories rounded one by one came to a dollar short of the total). Made-up amounts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wholeParts } from '../src/wholeParts.ts';

const sum = (a) => a.reduce((s, x) => s + x, 0);

test('whole-dollar parts always add up to the rounded total', () => {
  // Each one rounds down on its own (x.4), so one by one they come to a dollar under the total.
  const parts = [621.4, 412.4, 380.4, 300.3, 250.3, 199.3, 150.3, 392.3];
  assert.equal(Math.round(sum(parts)), 2707);
  assert.equal(sum(parts.map(Math.round)), 2704, 'rounding each alone loses dollars');
  const shown = wholeParts(parts);
  assert.equal(sum(shown), 2707);
  for (const [i, x] of parts.entries()) assert.ok(Math.abs(shown[i] - x) < 1, 'every part stays within a dollar of itself');
});

test('the dollar goes to the part that lost the most, and a given total is met', () => {
  assert.deepEqual(wholeParts([10.2, 10.7, 10.4]), [10, 11, 10]);
  assert.deepEqual(wholeParts([0.5, 0.5]), [1, 0], 'ties go to the first');
  assert.equal(sum(wholeParts([33.33, 33.33, 33.34])), 100);
  assert.equal(sum(wholeParts([5.6, 5.6], 10.8)), 11, 'a total within rounding is met');
  const far = wholeParts([10.4, 20.4], 40);
  assert.equal(sum(far), 31, 'a total beyond rounding is ignored, never spread across the parts');
  assert.ok(Math.abs(far[0] - 10.4) < 1 && Math.abs(far[1] - 20.4) < 1);
  // A category that is net refunds: Math.floor rounds a negative away from zero, and the parts must still add up.
  const mixed = [120.6, -15.3, 44.2, -0.6];
  assert.equal(sum(wholeParts(mixed)), Math.round(sum(mixed)));
  for (const [i, x] of wholeParts(mixed).entries()) assert.ok(Math.abs(x - mixed[i]) < 1);
  assert.deepEqual(wholeParts([]), []);
  assert.deepEqual(wholeParts([12, 30]), [12, 30], 'whole amounts are left alone');
});
