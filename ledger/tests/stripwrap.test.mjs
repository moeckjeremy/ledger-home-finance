// The trial strip and the made-up-figures strip sit at the top of every page on a phone. In Spanish and French
// their words run longer than in English, so each must wrap inside the screen rather than push its button off it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const rule = (sel) => {
  const i = css.indexOf(sel + ' {');
  assert.ok(i >= 0, `no rule starting "${sel} {"`);
  return css.slice(i, css.indexOf('}', i));
};

test('the trial and made-up strips wrap within the screen', () => {
  const box = rule('.access-note, .view-only-note.made-up-note');
  assert.match(box, /max-width:\s*100%/);
  assert.match(box, /flex-wrap:\s*wrap/);
  assert.match(rule('.access-note > span, .view-only-note.made-up-note > span'), /white-space:\s*normal/);
  assert.match(rule('.access-note .share-what, .view-only-note.made-up-note .share-what'), /white-space:\s*nowrap/);
});

test('a sharing note button longer than the note wraps inside it', () => {
  const r = rule('.view-only-note.share-note .share-what');
  assert.match(r, /max-width:\s*100%/);
  assert.match(r, /white-space:\s*normal/);
  assert.match(r, /height:\s*auto/, 'buttons are 34px tall everywhere; a wrapped one needs room for its second line');
});

test('the strips are still the ones the page draws', () => {
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /className="view-only-note access-note"/);
  assert.match(app, /className="view-only-note made-up-note"/);
});
