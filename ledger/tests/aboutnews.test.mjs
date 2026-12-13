// About in the menu carried a "something new" dot, but opened on its list of topics with nothing pointing at
// What's new (2026-12-09). While the dot shows, About now opens What's new itself, which
// marks the items that were new on this device.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { aboutLink } from '../src/newsLink.ts';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('with something new, About opens What\'s new; without, the topics', () => {
  assert.equal(aboutLink(2), '#about/updates');
  assert.equal(aboutLink(0), '#about');
});

test('both menus (the side menu and the phone\'s round one) use it', () => {
  assert.equal((read('src/App.tsx').match(/aboutLink\(/g) || []).length, 2);
});

test('What\'s new marks what was new before it marks everything seen, and carries the dot until read', () => {
  const src = read('src/pages/About.tsx');
  assert.match(src, /useState\(\(\) => new Set\(unseenNews\(\)/);
  assert.match(src, /className="new-tag"/);
  assert.match(src, /id === 'updates'/);
  assert.match(src, /addEventListener\('hashchange', on\)/);
});
