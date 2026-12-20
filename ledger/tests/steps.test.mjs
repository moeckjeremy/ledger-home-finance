// Every database change is safe to run again: a file brought in has all of them run on its rows (server/migrations.js
// rerunSteps), so a step that changed anything the second or third time would change a household's data at every
// bring-in. A test Ledger with rows in every table the steps touch; then the steps again, once and twice more, in a
// separate process pointed at that test folder; every table's rows and the whole schema must stay exactly the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function dump(dir) {
  const d = new DatabaseSync(path.join(dir, 'ledger.db'), { readOnly: true });
  try {
    const out = { schema: d.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all() };
    for (const { name } of d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
      const rows = d.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all();
      out[name] = `${rows.length}:${crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex')}`;
    }
    return out;
  } finally { d.close(); }
}

// The steps again, `times` times, each inside its own transaction as a bring-in runs them. Only ever on the test folder.
function rerun(dir, times) {
  const code = `if (!process.env.LEDGER_DATA_DIR) process.exit(2);
    const { db } = await import('./server/db.js');
    const { rerunSteps } = await import('./server/migrations.js');
    for (let i = 0; i < ${times}; i++) { db.exec('BEGIN IMMEDIATE'); rerunSteps(); db.exec('COMMIT'); }
    db.close();`;
  execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: root, env: { ...process.env, LEDGER_DATA_DIR: dir }, stdio: 'pipe' });
}

test('every database change run a second and third time changes nothing', { timeout: 60000 }, async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  await L.stop({ keep: true });
  const d = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  try {
    const tx = d.prepare('SELECT id, account_id FROM transactions ORDER BY id LIMIT 2').all();
    assert.equal(tx.length, 2, 'the sample Ledger has purchases');
    d.prepare("INSERT INTO paycheck_moves (name, period, back) VALUES ('Rent', '2027-01', 1)").run();
    d.prepare("INSERT INTO paycheck_aside (name, period) VALUES ('Rent', '2027-01')").run();
    d.prepare("INSERT INTO gig_miles (gig_id, date, miles, note) VALUES (NULL, '2027-01-04', 12.5, 'to a client')").run();
    d.prepare('UPDATE transactions SET gig_id = 1, cost_kind = ? WHERE id = ?').run('supplies', tx[0].id);
    d.prepare("INSERT INTO bill_unpaired (tx_id, name) VALUES (?, 'Water')").run(tx[0].id);
    const credit = d.prepare("INSERT INTO card_credits (account_id, name, amount, matches) VALUES (?, 'Ride credit', 10, 'ride')").run(tx[1].account_id).lastInsertRowid;
    d.prepare('INSERT INTO card_credit_not (credit_id, transaction_id) VALUES (?, ?)').run(credit, tx[1].id);
    d.prepare('UPDATE accounts SET annual_fee = 95 WHERE id = ?').run(tx[1].account_id);
  } finally { d.close(); }

  const before = dump(L.dir);
  rerun(L.dir, 1);
  assert.deepEqual(dump(L.dir), before, 'the second run changes nothing');
  rerun(L.dir, 2);
  assert.deepEqual(dump(L.dir), before, 'nor the third and fourth');

  const again = await startLedger({}, { dir: L.dir });
  await again.stop({ keep: true });
  assert.deepEqual(dump(L.dir).bill_unpaired, before.bill_unpaired, 'and a start afterwards keeps the marks');
});
