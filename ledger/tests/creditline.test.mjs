// The Needs a look line for a card credit near its end never says "credit" twice: the word is added only when the
// credit's own name doesn't hold it, and always after the dot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { creditEnds } = await import('../src/creditLine.ts');

test('a name that already says credit is left as it is; one that doesn\'t gets the word after the dot', () => {
  assert.equal(creditEnds('Dining credit', 'Dec 31'), 'Dining credit · ends Dec 31');
  assert.equal(creditEnds('Rides', 'Dec 31'), 'Rides · credit ends Dec 31');
  assert.equal(creditEnds('Travel CREDIT 2026', 'Jan 5'), 'Travel CREDIT 2026 · ends Jan 5', 'any case');
  assert.equal(creditEnds('Hotel Credits', 'Jan 5'), 'Hotel Credits · ends Jan 5');
});

test('the dashboard line is written by that helper and nowhere by hand', () => {
  const page = fs.readFileSync(new URL('../src/pages/CardCredits.tsx', import.meta.url), 'utf8');
  assert.match(page, /creditEnds\(c\.name, dayShort\(c\.ends\)\)/);
  assert.doesNotMatch(page, /\} credit ends \{/);
});
