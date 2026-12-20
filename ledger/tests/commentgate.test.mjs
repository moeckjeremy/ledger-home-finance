// The upload refuses a new comment that says who asked or speaks of a person, and lets one through that says why.
// The gate lives with the release scripts, which are not in the published repository: skipped there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const gate = path.resolve(import.meta.dirname, '../scripts/check/comment-gate.mjs');

test('the comment gate refuses a line about a person and accepts one that says why', (t) => {
  if (!fs.existsSync(gate)) return t.skip('the release scripts are not here');
  const run = (line) => {
    const top = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-gate-'));
    try {
      for (const d of ['new', 'old']) fs.mkdirSync(path.join(top, d));
      fs.writeFileSync(path.join(top, 'new', 'sample.js'), `${line}\nexport const x = 1;\n`);
      fs.writeFileSync(path.join(top, 'old', 'sample.js'), 'export const x = 1;\n');
      return spawnSync(process.execPath, [gate, path.join(top, 'new'), path.join(top, 'old'), '--counts'], { encoding: 'utf8' }).status;
    } finally { fs.rmSync(top, { recursive: true, force: true }); }
  };
  assert.equal(run('// Added because his wife asked for it on Tuesday.'), 1, 'a line about who asked is refused');
  assert.equal(run('// Kept in cents so totals add up exactly.'), 0, 'a line saying why passes');
});

test('the comment gate refuses, rather than reporting, when the last upload folder holds none of the files', (t) => {
  if (!fs.existsSync(gate)) return t.skip('the release scripts are not here');
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-gate-'));
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  fs.mkdirSync(path.join(top, 'new')); fs.mkdirSync(path.join(top, 'old', 'ledger'), { recursive: true });
  fs.writeFileSync(path.join(top, 'new', 'sample.js'), '// Kept in cents so totals add up exactly.\nexport const x = 1;\n');
  fs.writeFileSync(path.join(top, 'old', 'ledger', 'sample.js'), 'export const x = 1;\n');
  const wrong = spawnSync(process.execPath, [gate, path.join(top, 'new'), path.join(top, 'old')], { encoding: 'utf8' });
  assert.equal(wrong.status, 2, 'one level too high: nothing compared, so no result');
  assert.match(wrong.stderr, /holds none of the 1 files/);
  const right = spawnSync(process.execPath, [gate, path.join(top, 'new'), path.join(top, 'old', 'ledger')], { encoding: 'utf8' });
  assert.equal(right.status, 0, 'the right folder compares as before');
});
