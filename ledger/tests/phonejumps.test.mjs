// A jump (goTo's `at`, in What's new, Settings search, the Feature of the week, the CFO's places) lands on the first
// control that is on screen. A control inside a `wide-only` part of a page is never on screen on a phone, so a jump that
// names only such a control leaves a phone at the top of the page: "Show me" for Card credits did. Every jump that names
// one must also name something a phone shows (a row's ⋯ button), found by reading the source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const files = (dir, ext) => fs.readdirSync(path.join(root, dir), { recursive: true }).map(String).filter((f) => ext.test(f)).map((f) => path.join(dir, f));

function wideOnly() {
  const names = new Set();
  for (const f of files('src', /\.tsx$/)) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of s.matchAll(/className="wide-only"/g)) {
      const i = s.lastIndexOf('<', m.index), tag = /^<(\w+)/.exec(s.slice(i))[1];
      const re = new RegExp(`<(/?)${tag}\\b[^>]*?(/?)>`, 'g'); re.lastIndex = i;
      let depth = 0, j = s.length, t;
      while ((t = re.exec(s))) { if (t[1]) depth--; else if (!t[2]) depth++; if (depth === 0) { j = re.lastIndex; break; } }
      for (const g of s.slice(i, j).matchAll(/data-go="([^"]+)"/g)) names.add(g[1]);
    }
  }
  return names;
}

test('the wide-only controls are found: the check below is not checking an empty list', () => {
  const w = wideOnly();
  assert.ok(w.has('card-credits-link') && w.has('set-balance'), [...w].join(' '));
});

test('every jump to a control hidden on a phone also names one a phone shows', () => {
  const w = wideOnly();
  const bad = [];
  for (const f of [...files('src', /\.tsx?$/), ...files('server', /\.js$/)]) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of s.matchAll(/\bat:\s*'([^']+)'/g)) {
      const parts = m[1].split(',').map((p) => p.trim());
      const hidden = (p) => [...p.matchAll(/data-go="([^"]+)"/g)].some((g) => w.has(g[1]));
      if (parts.some(hidden) && parts.every(hidden)) bad.push(`${f}: ${m[1]}`);
    }
  }
  assert.deepEqual(bad, []);
});
