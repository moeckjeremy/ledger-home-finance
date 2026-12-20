// The iPhone's engine keeps its own count of transactions and savepoints, read from each statement the server runs.
// Two transaction words in one exec ("ROLLBACK TO x; RELEASE x") are each followed by it only because the phone checks
// test that exact string (phone-shim/tests/journalcut.test.mjs in the app's repository). A new one must get such a test
// before it is listed here: without it, one taken for only its first word left every later change waiting in memory,
// lost when the app was ended.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const server = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server');
const CONTROL = /^(begin|commit|end|rollback|savepoint|release)\b/i;
// Each one tested on the phone's engine.
const TESTED = new Set(['ROLLBACK TO note_add; RELEASE note_add', 'ROLLBACK TO replay_add; RELEASE replay_add']);

test('every exec with more than one transaction word in it is one the phone checks test', () => {
  const found = [];
  for (const f of fs.readdirSync(server).filter((n) => n.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(server, f), 'utf8');
    for (const m of src.matchAll(/\.exec\(\s*(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g)) {
      const parts = m[2].split(';').map((p) => p.trim()).filter(Boolean);
      if (parts.filter((p) => CONTROL.test(p)).length > 1) found.push({ f, sql: m[2] });
    }
  }
  assert.ok(found.length >= 4, `the check finds the ones there are (${found.length})`);
  const untested = found.filter((x) => !TESTED.has(x.sql.trim()));
  assert.deepEqual(untested, [], 'add a phone engine test for this exact string, then list it here');
});

test('no exec starts with a transaction word and goes on with other statements', () => {
  const mixed = [];
  for (const f of fs.readdirSync(server).filter((n) => n.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(server, f), 'utf8');
    for (const m of src.matchAll(/\.exec\(\s*(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g)) {
      const parts = m[2].split(';').map((p) => p.trim()).filter(Boolean);
      if (parts.length > 1 && CONTROL.test(parts[0]) && !parts.every((p) => CONTROL.test(p))) mixed.push(`${f}: ${m[2].slice(0, 80)}`);
    }
  }
  assert.deepEqual(mixed, [], 'the phone engine would take it as only its first word and never journal the rest (one that starts with another statement, a trigger, is journaled whole and is fine)');
});
