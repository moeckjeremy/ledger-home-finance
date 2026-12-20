// The server's own sentences in Spanish and French (server/i18n.js): both languages hold the same sentences with the
// same {blanks}, an error answer follows the asker's language, and anything that doesn't say gets English.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { say, langOf, books, translateErrors } from '../server/i18n.js';
import one from '../server/lang/one.js';
import two from '../server/lang/two.js';

const blanks = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('each part holds the same sentences in Spanish and French, with the English blanks', () => {
  for (const part of [one, two]) {
    assert.deepEqual(Object.keys(part.es).sort(), Object.keys(part.fr).sort());
    for (const lang of ['es', 'fr']) for (const [en, said] of Object.entries(part[lang])) {
      assert.ok(said.trim(), `${lang}: "${en}" is empty`);
      assert.equal(blanks(said), blanks(en), `${lang}: "${en}"`);
    }
  }
});

test('a sentence in both parts reads the same in each', () => {
  for (const lang of ['es', 'fr']) for (const [en, said] of Object.entries(one[lang])) {
    if (Object.hasOwn(two[lang], en)) assert.equal(two[lang][en], said, `${lang}: "${en}"`);
  }
});

test('an asker without a language, or with one Ledger lacks, gets English', () => {
  assert.equal(langOf({ headers: {} }), 'en');
  assert.equal(langOf({ headers: { 'x-ledger-lang': 'de' } }), 'en');
  assert.equal(langOf({ headers: { 'x-ledger-lang': '__proto__' } }), 'en');
  assert.equal(say({ headers: {} }, '{n} left', { n: 3 }), '3 left');
});

test('an error answer is put in the asker\'s language on its way out', () => {
  const [en] = Object.entries(books().es)[0] || [];
  if (!en) return;
  let sent;
  const res = { json: (b) => { sent = b; return b; } };
  translateErrors({ headers: { 'x-ledger-lang': 'es' } }, res, () => {});
  res.json({ error: en, other: 1 });
  assert.equal(sent.error, books().es[en]);
  assert.equal(sent.other, 1);
});

test('the server\'s Spanish and French keep the words the page adds its Settings and "See it" links by', () => {
  for (const lang of ['es', 'fr']) for (const part of [one, two]) for (const [en, said] of Object.entries(part[lang])) {
    if (/AI features switched on in Settings/.test(en)) assert.match(said, lang === 'es' ? /activar las funciones de IA en Configuración/ : /activer les fonctions d’IA dans Réglages/, en);
    if (/Ledger noted it\.$/.test(en)) assert.match(said, lang === 'es' ? /Ledger lo anotó\.$/ : /Ledger l’a noté\.$/, en);
  }
});
