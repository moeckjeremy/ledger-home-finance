// Spanish and French on screen: a sentence is looked up by its English text, so a missing or mistyped entry
// quietly shows English. These checks keep the two dictionaries complete for every sentence the pages ask for,
// in step with each other, and with the same {blanks} as the English.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { t, plural, setLang, books, locale, PARTS, englishOf, pick } from '../src/i18n.ts';

const root = new URL('../src/', import.meta.url);
const files = (dir) => readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? (d.name === 'lang' ? [] : files(`${dir}${d.name}/`)) : /\.tsx?$/.test(d.name) ? [`${dir}${d.name}`] : []);
const asked = new Set();
for (const f of files('')) {
  const s = readFileSync(new URL(f, root), 'utf8');
  if (!/from '\.\.?\/(?:\.\.\/)?i18n(?:\.ts)?'/.test(s)) continue;
  for (const m of s.matchAll(/\b(?:t|plural)\(\s*(?:[^,'"()]+,\s*)?(['"])((?:\\.|(?!\1).)*)\1(?:\s*,\s*(['"])((?:\\.|(?!\3).)*)\3)?/g)) {
    asked.add(m[2].replace(/\\(['"])/g, '$1'));
    if (m[4]) asked.add(m[4].replace(/\\(['"])/g, '$1'));
  }
  // t(choice ? 'one sentence' : 'another'): both are asked for.
  for (const m of s.matchAll(/\bt\(\s*[^,'"()?]+\?\s*(['"])((?:\\.|(?!\1).)*)\1\s*:\s*(['"])((?:\\.|(?!\3).)*)\3/g)) {
    asked.add(m[2].replace(/\\(['"])/g, '$1'));
    asked.add(m[4].replace(/\\(['"])/g, '$1'));
  }
}
const blanks = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('every sentence the pages ask for is in Spanish and in French', () => {
  assert.ok(asked.size > 50, `only ${asked.size} sentences found: the search for t() broke`);
  for (const [name, book] of Object.entries(books())) {
    const missing = [...asked].filter((k) => !(k in book));
    assert.deepEqual(missing, [], `${name} is missing these`);
  }
});

test('the two dictionaries hold the same sentences', () => {
  const { es, fr } = books();
  assert.deepEqual(Object.keys(es).sort(), Object.keys(fr).sort());
});

test('each translation keeps the English sentence\'s blanks, and none is left empty', () => {
  for (const [name, book] of Object.entries(books())) {
    for (const [en, said] of Object.entries(book)) {
      assert.ok(said.trim(), `${name}: "${en}" is empty`);
      assert.equal(blanks(said), blanks(en), `${name}: "${en}"`);
    }
  }
});

test('English is drawn as written; a sentence not yet translated falls back to English', () => {
  setLang('en', false);
  assert.equal(t('Menu. You are on {page}', { page: 'Budgets' }), 'Menu. You are on Budgets');
  assert.equal(locale(), 'en-US');
  setLang('es', false);
  assert.equal(t('Menu. You are on {page}', { page: 'Presupuestos' }), 'Menú. Estás en Presupuestos');
  assert.equal(t('A sentence nobody has translated'), 'A sentence nobody has translated');
  assert.equal(plural(1, '{n} month', '{n} months'), '1 mes');
  assert.equal(plural(3, '{n} month', '{n} months'), '3 meses');
  assert.equal(locale(), 'es-MX');
  setLang('fr', false);
  assert.equal(t('Settings'), 'Réglages');
  assert.equal(t('Your upcoming bills are covered through {day}.', { day: '19 janv.' }).endsWith('19 janv.'), true);
  assert.equal(t('An untranslated pause... {x}', { x: 'y' }), 'An untranslated pause... y');
  // The household's own text keeps every period it was typed with; only a blank's end meeting the sentence's own is merged.
  assert.equal(t('Paid {shop} today. {n}.', { shop: 'Co.. Ltd', n: 'x.' }), 'Paid Co.. Ltd today. x.');
  assert.equal(locale(), 'fr-CA');
  setLang('en', false);
});

test('a sentence kept in two areas is translated the same way in both', () => {
  for (const lang of ['es', 'fr']) {
    const seen = new Map();
    for (const [area, part] of Object.entries(PARTS)) {
      for (const [en, said] of Object.entries(part[lang])) {
        if (seen.has(en)) assert.equal(said, seen.get(en).said, `${lang}: "${en}" differs between ${seen.get(en).area} and ${area}`);
        else seen.set(en, { said, area });
      }
    }
  }
});

test('no lookbehind in the page code (older Safari cannot read the whole bundle with one)', async () => {
  const { readFileSync, readdirSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const files = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []; });
  assert.deepEqual(files('src').filter((f) => /\(\?<[!=]/.test(readFileSync(f, 'utf8'))), []);
});

test('a translated question finds its own English, the longest fitting sentence first', () => {
  for (const l of ['es', 'fr']) {
    setLang(l, false);
    const q = "Remove {name}'s sign-in? Their devices are signed out straight away. Nothing in Ledger is deleted.";
    assert.equal(englishOf(t(q, { name: 'Ana y Luis' })), q);
    assert.equal(englishOf('Nothing like any sentence'), 'Nothing like any sentence');
  }
  setLang('en', false);
});

test('the device language is followed until a choice is made, and a choice wins either way', () => {
  assert.equal(pick(null, 'es-MX'), 'es');
  assert.equal(pick(null, 'es-ES'), 'es');
  assert.equal(pick(null, 'fr-CA'), 'fr');
  assert.equal(pick(null, 'fr-FR'), 'fr');
  assert.equal(pick(null, 'en-GB'), 'en');
  assert.equal(pick(null, 'de-DE'), 'en');
  assert.equal(pick(null, 'pt-BR'), 'en');
  assert.equal(pick(null, ''), 'en');
  assert.equal(pick('en', 'es-MX'), 'en');
  assert.equal(pick('fr', 'es-MX'), 'fr');
  assert.equal(pick('es', 'en-US'), 'es');
  assert.equal(pick('de', 'fr-CA'), 'fr');
});

test('outside a page the machine language is not followed, so the kept tests read English on any machine', () => {
  const r = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', '-e', "import('./src/i18n.ts').then((m) => console.log(m.lang()))"], { env: { ...process.env, LANG: 'fr_FR.UTF-8', LC_ALL: 'fr_FR.UTF-8' }, encoding: 'utf8' });
  assert.equal(r.stdout.trim(), 'en', r.stderr);
});

test("a language changed without a reload changes the page's language attribute too", () => {
  const src = readFileSync(new URL('i18n.ts', root), 'utf8');
  const body = src.slice(src.indexOf('export function setLang'), src.indexOf('\n}', src.indexOf('export function setLang')));
  assert.match(body, /document\.documentElement\.lang = locale\(\)/);
});
