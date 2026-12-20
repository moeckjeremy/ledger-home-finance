// With English (the default), every sentence in the dictionaries comes back exactly as written, blanks filled the way
// they always were, on the page and on the server; and the page tells the server nothing about language.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { t, plural, setLang, books, deviceLocale } from '../src/i18n.ts';
import { say, books as serverBooks } from '../server/i18n.js';

const filled = (s) => s.replace(/\{(\w+)\}/g, (m, k) => `<${k}.>`);
const vars = (s) => Object.fromEntries([...s.matchAll(/\{(\w+)\}/g)].map((m) => [m[1], `<${m[1]}.>`]));

test('every page sentence is unchanged in English, with and without its blanks', () => {
  setLang('en', false);
  const keys = new Set([...Object.keys(books().es), ...Object.keys(books().fr)]);
  assert.ok(keys.size > 1000);
  for (const en of keys) {
    assert.equal(t(en), en);
    assert.equal(t(en, vars(en)), filled(en));
  }
  assert.equal(plural(1, '{n} day', '{n} days'), '1 day');
  assert.equal(plural(2, '{n} day', '{n} days'), '2 days');
  assert.equal(deviceLocale(), undefined);
});

test('every server sentence is unchanged for an asker that names no language', () => {
  const keys = new Set([...Object.keys(serverBooks().es), ...Object.keys(serverBooks().fr)]);
  assert.ok(keys.size > 300);
  for (const en of keys) {
    assert.equal(say({ headers: {} }, en), en);
    assert.equal(say({ headers: {} }, en, vars(en)), filled(en));
  }
});

test('in English the page sends no language header', () => {
  const lib = readFileSync('src/lib.ts', 'utf8');
  assert.match(lib, /\.\.\.\(lang\(\) !== 'en' \? \{ 'X-Ledger-Lang': lang\(\) \} : \{\}\)/);
  assert.equal((lib.match(/X-Ledger-Lang/g) || []).length, 1);
});
