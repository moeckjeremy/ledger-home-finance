// A database made by an older Ledger comes up clean on today's code, and starting twice changes nothing. The older Ledger is
// the real code of that version from git, run once on a throwaway folder to make its database; nothing here touches a real Ledger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';
import { OLD, oldDatabase } from './olddb.mjs';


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
