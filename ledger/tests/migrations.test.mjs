// The numbered database changes (server/migrations.js): each runs once, in order, and is recorded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (dir, code) => execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: root, env: { ...process.env, LEDGER_DATA_DIR: dir, HOST: '' } }).toString().trim().split('\n').at(-1);

test('numbered changes run once, in order, recorded; an out-of-order list is refused', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ledger-mig-'));
  try {
    const body = `
      const { runMigrations } = await import(${JSON.stringify(path.join(root, 'server/migrations.js'))});
      const { db } = await import(${JSON.stringify(path.join(root, 'server/db.js'))});
      db.exec('CREATE TABLE IF NOT EXISTS t_count (n INTEGER)');
      const steps = [[1, 'add one', () => db.exec('INSERT INTO t_count VALUES (1)')], [2, 'add two', () => db.exec('INSERT INTO t_count VALUES (2)')]];
      runMigrations(steps); runMigrations(steps);
      let refused = false; try { runMigrations([[3, 'x', () => {}], [2, 'y', () => {}]]); } catch { refused = true; }
      console.log(JSON.stringify({ rows: db.prepare('SELECT COUNT(*) c FROM t_count').get().c, recorded: db.prepare('SELECT n FROM migrations ORDER BY n').all().map((r) => r.n), refused }));`;
    assert.deepEqual(JSON.parse(run(dir, body)), { rows: 2, recorded: [1, 2], refused: true });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
