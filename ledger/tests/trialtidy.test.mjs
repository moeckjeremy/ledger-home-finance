// Inside the App Store app before its trial starts or after it ends, the page refuses changes but never the ways a
// household takes its own data or connections out: the whole Ledger as one file, the bank's disconnect, saved keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('view-only by the trial still lets the whole Ledger be downloaded, and still refuses changes', () => {
  const src = fs.readFileSync(new URL('../src/lib.ts', import.meta.url), 'utf8');
  const expr = /const tidy = (.*);\n/.exec(src)?.[1];
  assert.ok(expr, 'the tidy list is found');
  const stopsOnly = () => false; // its own cases are in stopsonly.test.mjs
  const tidy = new Function('init', 'url', 'stopsOnly', `return ${expr.replace(/init\?\./g, '(init||{}).')};`);
  assert.equal(tidy({ method: 'POST' }, '/api/export/ledger', stopsOnly), true, 'Download my whole Ledger');
  assert.equal(tidy({ method: 'POST' }, '/api/transactions', stopsOnly), false, 'a purchase is still refused');
  assert.equal(tidy({ method: 'POST' }, '/api/import/ledger/apply', stopsOnly), false, 'bringing a Ledger in is a change');
  // The transactions download is a plain link (GET), never refused.
  assert.match(fs.readFileSync(new URL('../src/pages/Connections.tsx', import.meta.url), 'utf8'), /href=\{at\('\/api\/export\/transactions\.csv/);
});
