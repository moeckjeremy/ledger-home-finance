// A sample of the fault sweep (scripts/check/fault-sweep.mjs): every eleventh file call the list of changes makes is
// failed in turn, and after each the things that must hold are checked: nothing to be listed is lost, nothing read is
// listed again, nothing is listed twice, a purchase answered as saved is there once. The whole sweep (every call,
// three kinds of fault) is run by hand before a release; this keeps the door itself from rotting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
test('a file call failed at a sample of places: the list of changes loses nothing, repeats nothing and keeps answering', { timeout: 240_000 }, () => {
  const r = spawnSync(process.execPath, ['scripts/check/fault-sweep.mjs', '--kind', 'eio', '--step', '11', '--jobs', '4'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout.slice(-2000) + r.stderr.slice(-800));
  assert.match(r.stdout, /\d+ runs: 0 broke something that must hold/);
});
