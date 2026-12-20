// Under the test runner, Ledger opens a database only inside the system's temporary folder: a test that imports a server
// file without a throwaway LEDGER_DATA_DIR is refused before anything is opened or made, never handed this folder's data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const open = (env) => spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./server/db.js'); console.log('opened');"], { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8' });

test('under test, a database outside the temporary folder is refused before anything is opened', () => {
  const own = path.join(root, 'data', 'ledger.db');
  const before = fs.existsSync(own) ? fs.statSync(own).mtimeMs : null;
  const env = { ...process.env }; delete env.LEDGER_DATA_DIR;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./server/db.js'); console.log('opened');"], { cwd: root, env: { ...env, NODE_TEST_CONTEXT: 'child-v8' }, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /only in a temporary folder/);
  assert.equal(fs.existsSync(own) ? fs.statSync(own).mtimeMs : null, before, "this folder's data/ledger.db was not made or changed");
  const elsewhere = fs.mkdtempSync(path.join(os.homedir(), '.ledger-test-not-temp-'));
  try {
    const r2 = open({ NODE_TEST_CONTEXT: 'child-v8', LEDGER_DATA_DIR: elsewhere });
    assert.notEqual(r2.status, 0, 'a folder outside the temporary one is refused too');
    assert.deepEqual(fs.readdirSync(elsewhere), [], 'nothing was made in it');
  } finally { fs.rmSync(elsewhere, { recursive: true, force: true }); }
});

test('under test, a throwaway folder opens as usual', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-testdata-'));
  try {
    const r = open({ NODE_TEST_CONTEXT: 'child-v8', LEDGER_DATA_DIR: dir });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /opened/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
