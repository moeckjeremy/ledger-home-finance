// A row's "⋯" on a computer opens a small menu (Sheet with an anchor, src/ui.tsx). Its rows were a fixed 36 px in a
// fixed 228 px box, so a long choice such as "Pay from the Dec 12 paycheck, every time" (By paycheck, 2026-12-09)
// wrapped onto two lines that ran into the next row. The menu now widens to its longest choice (up to 340 px) and a
// row grows if a choice still wraps. This keeps those two rules from being put back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const rule = (sel) => { const m = css.match(new RegExp(`^${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`, 'm')); assert.ok(m, `${sel} rule`); return m[1]; };

test('a computer menu widens to its longest choice instead of wrapping in a fixed box', () => {
  const menu = rule('.menu');
  assert.match(menu, /width: max-content/);
  assert.match(menu, /min-width: 228px/);
  assert.match(menu, /max-width: min\(340px/);
});

test('a menu row grows when a choice wraps, instead of a fixed height', () => {
  const item = rule('.menu .sheet-item');
  assert.match(item, /min-height: 36px/);
  assert.doesNotMatch(item, /(^|;)\s*height: 36px/);
});
