// The logo is drawn in several places that must stay one drawing (CLAUDE.md: a logo change goes to every place
// together). On 2026-12-09 the designer's final logo replaced the first one; this checks the web copies agree with
// `Logo` in src/App.tsx: the same strokes, the same box, the bar color #4a93ea, and no leftover of the old drawing.
// The apps' copy (Wordmark.swift) lives in the other repository and is checked there by eye.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const paths = (text) => [...text.matchAll(/<path class(?:Name)?="(?:ell|ink)[^"]*"[^>]*?\sd="([^"]+)"/g)].map((m) => m[1]);
const bars = (text) => [...text.matchAll(/<rect class(?:Name)?="bar[^"]*" (x="[^"]+" y="[^"]+" width="[^"]+" height="[^"]+" rx="[^"]+")/g)].map((m) => m[1]);

const app = read('src/App.tsx');
const logo = app.slice(app.indexOf('function Logo('), app.indexOf('/** Shows the first notice'));

test('the app\'s Logo is the new drawing', () => {
  assert.match(logo, /viewBox="133 472 1014 375"/);
  assert.equal(paths(logo).length, 8, 'the upright, the foot in two parts, and e-d-g-e-r');
  assert.equal(bars(logo).length, 2);
  assert.doesNotMatch(logo, /mask/, 'the foot has its own gap now; no mask');
});

for (const f of ['public/join.html', 'public/join-about.html', 'public/join-privacy.html', 'docs/readme/logo.svg']) {
  test(`${f} draws the same logo`, () => {
    const text = read(f);
    assert.deepEqual(paths(text), paths(logo));
    assert.deepEqual(bars(text), bars(logo));
    assert.match(text, /\.bar \{ fill: #4a93ea;/);
    assert.doesNotMatch(text, /viewBox="0 0 216 100"|M53\.5 72\.5/, 'nothing of the old drawing is left');
  });
}

test('the favicon and icons are in place', () => {
  const svg = read('public/favicon.svg');
  assert.match(svg, /#4a93ea/);
  assert.doesNotMatch(svg, /<text|font-family|googleapis/);
  const html = read('index.html');
  assert.match(html, /rel="icon" href="\/favicon\.svg"/);
  assert.match(html, /rel="apple-touch-icon" href="\/icon-180\.png"/);
  for (const [f, size] of [['public/icon-180.png', 180], ['public/icon-512.png', 512]]) {
    const png = fs.readFileSync(new URL(`../${f}`, import.meta.url));
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
    assert.equal(png[25], 2, `${f} has no transparency (color type RGB), so a home screen never shows a black corner`);
  }
});
