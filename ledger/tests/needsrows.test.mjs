// What the amber dot is for, in words (src/needsRows.ts). On 2026-12-05 the dot showed for a held purchase and
// Settings opened at its top with nothing saying what to fix, so he "had to hunt it down". Each row names the thing
// and leads to it; banks are named when Settings knows which; never more than four rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsRows } from '../src/needsRows.ts';

test('nothing held and nothing to fix: no rows', () => {
  assert.deepEqual(needsRows([], []), []);
});

test('a held purchase with its shop needs its amount, and its link opens the pop-up', () => {
  const [r] = needsRows([{ merchant: 'Corner Cafe' }], []);
  assert.equal(r.text, 'A purchase needs its amount.'); assert.equal(r.link, 'Add it'); assert.equal(r.held, true);
});

test('one without a shop needs its details; two are counted', () => {
  assert.equal(needsRows([{ merchant: '' }], [])[0].text, 'A purchase needs its details.');
  assert.equal(needsRows([{ merchant: 'A' }, { merchant: 'B' }], [])[0].text, '2 purchases need their amount.');
  assert.equal(needsRows([{ merchant: 'A' }, { merchant: '' }], [])[0].text, '2 purchases need their details.');
});

test('a card to choose is its own row', () => {
  const rows = needsRows([{ merchant: 'A', choices: [{}, {}] }], []);
  assert.deepEqual(rows.map((r) => [r.text, r.link]), [['Choose the card for a purchase.', 'Choose it']]);
});

test('a bank is named when Settings knows which, and the link lands on the bank in Synced accounts', () => {
  const [r] = needsRows([], ['bank-again'], [{ institution: 'Harbor Bank', state: 'again' }, { institution: 'Zephyr', state: 'ok' }]);
  assert.equal(r.text, 'Harbor Bank needs you to sign in again.'); assert.equal(r.link, 'Show me');
  assert.deepEqual(r.go, { page: 'connections', fold: 'accounts', at: '[data-go="sync-bank-off"]' });
  assert.equal(needsRows([], ['bank-again'])[0].text, 'A bank needs you to sign in again.');
  assert.equal(needsRows([], ['bank-stale'], [{ institution: 'Zephyr', state: 'quiet' }])[0].text, 'Zephyr has stopped updating.');
});

test('checking running low lands on the forecast', () => {
  const [r] = needsRows([], ['low']);
  assert.equal(r.text, 'Checking may run low before payday.'); assert.deepEqual(r.go, { page: 'dashboard', at: '#outlook' });
});

test('one row per kind, and four at most', () => {
  const rows = needsRows([{ merchant: '' }, { merchant: 'A', choices: [1, 2] }], ['bank-again', 'bank-again', 'bank-failed', 'bank-stale', 'low']);
  assert.equal(rows.length, 4);
  assert.equal(new Set(rows.map((r) => r.key)).size, 4);
});

test('the landing spots exist: the off bank in Synced accounts, and the forecast card', async () => {
  const { readFileSync } = await import('node:fs');
  const settings = readFileSync(new URL('../src/pages/Connections.tsx', import.meta.url), 'utf8');
  assert.match(settings, /data-go=\{off \? 'sync-bank-off'/);
  assert.match(settings, /<Fold id="accounts"/);
  assert.match(readFileSync(new URL('../src/pages/Dashboard.tsx', import.meta.url), 'utf8'), /id="outlook"/);
});

test('a saved change inside the app asks it to count again, so the dot clears without a reload', async () => {
  const { readFileSync } = await import('node:fs');
  const lib = readFileSync(new URL('../src/lib.ts', import.meta.url), 'utf8');
  assert.match(lib, /askAppToCount\(\)/);
  assert.match(lib, /type: 'notify-refresh'/);
});
