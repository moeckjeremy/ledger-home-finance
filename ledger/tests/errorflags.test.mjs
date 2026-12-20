// A page decides what to do after a refusal by the answer's status or a flag the server sends beside its sentence,
// never by reading the sentence, which the server writes in the device's language (and may reword in English).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const files = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? (f === 'lang' ? [] : files(p)) : /\.tsx?$/.test(f) ? [p] : []; });

test('no page tests what an error says', () => {
  const reading = /\.(test|match)\(\s*(String\()?\w+\??\.message|\.message(\s*\|\|\s*'')?\)?\s*\.(includes|startsWith|endsWith|match)\(/;
  const found = [];
  for (const f of files('src')) readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    // A database's own English text (never translated) may still be read.
    if (reading.test(line) && !/FOREIGN KEY/.test(line)) found.push(`${f}:${i + 1}`);
  });
  assert.deepEqual(found, []);
});

test('the refusals the pages act on carry a flag, and api() passes them on', () => {
  const index = readFileSync('server/index.js', 'utf8');
  assert.match(index, /already lists a charge for this amount[^\n]*duplicate: true/);
  assert.match(index, /if \(e\.limit\) return res\.status\(429\)\.json\(\{[^\n]*limit: true/);
  const lib = readFileSync('src/lib.ts', 'utf8');
  assert.match(lib, /status: res\.status/);
  // An answer's own fields never overwrite the Error's message, name, stack or cause.
  assert.match(lib, /filter\(\(\[k\]\) => !\['message', 'name', 'stack', 'cause'\]\.includes\(k\)\)/);
  assert.match(readFileSync('src/pages/Transactions.tsx', 'utf8'), /setDup\(!!e\.duplicate\)/);
  assert.match(readFileSync('src/pages/Connections.tsx', 'utf8'), /if \(x\.status === 401\) \{ tellApp\(\{ type: 'forget-password' \}\)/);
  assert.match(readFileSync('src/App.tsx', 'utf8'), /if \(e\?\.limit\) setSaid/);
});
