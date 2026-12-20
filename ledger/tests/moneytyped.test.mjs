// An amount typed in French reads a dot as the decimal mark too (a US keypad shows "." whatever Ledger's language),
// so 12.50 is never saved as 1250; an amount written the English or another way is read as it was meant, so a pasted
// 1,500.00 is never saved as 1.50; English and Spanish read exactly as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readTyped, showExample } from '../src/moneyTyped.ts';

test('French reads a comma or a dot as the decimal mark', () => {
  for (const keyed of [false, true]) {
    assert.equal(readTyped('12,50', ',', keyed), '12.50');
    assert.equal(readTyped('12.50', ',', keyed), '12.50');
    assert.equal(readTyped('1 234,56', ',', keyed), '1234.56');
    assert.equal(readTyped('1\u202f234,56', ',', keyed), '1234.56');
    assert.equal(readTyped('1234.5', ',', keyed), '1234.5');
  }
});

test('one key at a time, the first mark counts and a third decimal is left off, as the box shows at once', () => {
  assert.equal(readTyped('12,505', ',', true), '12.50');
  assert.equal(readTyped('12,5.', ',', true), '12.5', 'a stray dot after the comma never moves the decimal');
  assert.equal(readTyped('1,234', ',', true), '1.23');
  assert.equal(readTyped('1,50', ',', true), '1.50');
});

test('pasted or otherwise put in whole, an amount written another way is read as it was meant, never shrinking it', () => {
  for (const [typed, want] of [
    ['1,500.00', '1500.00'], ['1.500,00', '1500.00'], ['1 500,00', '1500.00'], ['1,234.56', '1234.56'],
    ['1,500,000', '1500000'], ['1.500.000', '1500000'], ['1,500,000.25', '1500000.25'], ['12,5,', '12.5'],
    ['1,234', '1234'], ['1.500', '1500'], ['12,50', '12.50'], ['12,505', '12505'],
    // Grouping needs a first group that could start a grouped number: one to three digits, not 0.
    ['0,123', '0.12'], ['0.125', '0.12'], ['1234,567', '1234.56'], ['000,500', '0.50'],
  ]) assert.equal(readTyped(typed, ','), want, typed);
  // Nothing but marks and letters reads as empty, so the box saves nothing.
  for (const junk of ['abc', '', '..', ',']) assert.ok(!Number(readTyped(junk, ',')), junk);
});

test('English and Spanish (a dot for the decimal mark) read as before', () => {
  for (const [typed, want] of [['12.50', '12.50'], ['1,234.56', '1234.56'], ['12,500', '12500'], ['007', '7'], ['0.5', '0.5'], ['', '']]) {
    assert.equal(readTyped(typed, '.'), want);
    assert.equal(readTyped(typed, '.', true), want);
    assert.equal(readTyped(typed, '.', false), want);
  }
});

test("the boxes' example amounts are written the chosen language's way", () => {
  assert.equal(showExample('1,500.00', 'en-US'), '1,500.00');
  assert.equal(showExample('1,500.00', 'fr-CA').replace(/\s/g, ' '), '1 500,00');
  assert.equal(showExample('0.00', 'fr-CA'), '0,00');
  assert.equal(showExample('600', 'fr-CA'), '600');
  assert.equal(showExample('3,000', 'es-MX'), '3,000');
  assert.equal(showExample('Amount', 'fr-CA'), 'Amount');
});
