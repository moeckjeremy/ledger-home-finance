// A database made by an older Ledger comes up clean on today's code, and starting twice changes nothing
// (the main builder's ordered-database-changes item, 2026-12-05). The older Ledger is the real 0.2.8 code from git,
// run once on a throwaway folder to make its database; nothing here touches a real Ledger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The oldest public version a household could still be on (0.2.0, the first under Apache 2.0) and the last one before
// the strengthening work (0.2.8).
const OLD = { '0.2.0': '4ffcaf7', '0.2.8': 'e28883c' };

async function oldDatabase(commit) {
  const code = mkdtempSync(path.join(tmpdir(), 'ledger-old-'));
  const data = path.join(code, 'data');
  execFileSync('sh', ['-c', `git -C "${root}" archive ${commit} server package.json | tar -x -C "${code}"`]);
  symlinkSync(path.join(root, 'node_modules'), path.join(code, 'node_modules'));
  mkdirSync(data); mkdirSync(path.join(code, 'dist'));
  writeFileSync(path.join(code, 'dist', 'index.html'), '<!doctype html><title>old</title>');
  const port = 46000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['server/index.js'], { cwd: code, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', LEDGER_DATA_DIR: data, NODE_ENV: 'production', ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', LEDGER_TEST: '1' }, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 80 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${port}/api/summary`)).ok; } catch { /* not yet */ } if (!up) await new Promise((r) => setTimeout(r, 250)); }
  child.kill('SIGTERM'); await new Promise((r) => { child.once('exit', r); setTimeout(r, 4000); });
  return { code, data, up };
}

// Everything about a database that start-up could change: the schema, and every table's row count and contents' hash.
function shape(dir) {
  const d = new DatabaseSync(path.join(dir, 'ledger.db'));
  try {
    const schema = d.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all();
    const tables = schema.filter((s) => s.type === 'table').map((s) => s.name);
    const rows = {};
    for (const t of tables) {
      const all = d.prepare(`SELECT * FROM "${t}"`).all();
      rows[t] = { n: all.length, body: JSON.stringify(all) };
    }
    return { schema, rows, ok: d.prepare('PRAGMA integrity_check').get().integrity_check };
  } finally { d.close(); }
}

for (const [name, commit] of Object.entries(OLD)) test(`a ${name} database comes up clean on today's code, and a second start changes nothing`, async (t) => {
  const old = await oldDatabase(commit);
  try {
    if (!old.up) { t.skip(`the ${name} code did not start here (it may need an older Node); nothing to compare`); return; }
    const before = shape(old.data);
    let ledger = await startLedger({}, { dir: old.data });
    for (const p of ['/api/summary', '/api/accounts', '/api/transactions', '/api/cashflow', '/api/debts', '/api/tax', '/api/settings'])
      assert.equal((await ledger.call('GET', p)).status, 200, `GET ${p} after the upgrade`);
    await ledger.stop({ keep: true });
    const first = shape(old.data);
    assert.equal(first.ok, 'ok');
    assert.equal(first.rows.transactions.n, before.rows.transactions.n, 'no transaction lost in the upgrade');
    assert.equal(first.rows.accounts.n, before.rows.accounts.n, 'no account lost in the upgrade');
    ledger = await startLedger({}, { dir: old.data });
    await ledger.stop({ keep: true });
    const second = shape(old.data);
    assert.deepEqual(second.schema, first.schema, 'the schema is the same after a second start');
    const changed = Object.keys(first.rows).filter((t) => first.rows[t].body !== second.rows[t]?.body);
    assert.deepEqual(changed, [], 'no table changed on a second start');
  } finally { rmSync(old.code, { recursive: true, force: true }); }
});
