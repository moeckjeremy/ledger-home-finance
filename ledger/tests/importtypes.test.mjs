// Which accounts a file can be imported into. The rule is one sentence: any account that holds transactions takes a
// file (a bank account, a card, an investment or health account, a vehicle loan, a mortgage, a loan), and a home or
// an insurance policy, which hold a value and no transactions, never does. Every type is gone through, as a new
// account made for the file and as one already there, and a refused file leaves no account and no transaction.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const TAKES = ['checking', 'savings', 'credit', 'investment', 'hsa', 'auto', 'mortgage', 'loan'];
const NEVER = ['insurance', 'property'];

test('every account type: a file goes into one that holds transactions and no other', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const sql = (q, ...a) => { const d = new DatabaseSync(path.join(L.dir, 'ledger.db')); try { return /^\s*select/i.test(q) ? d.prepare(q).all(...a) : d.prepare(q).run(...a); } finally { d.close(); } };
  const csv = (shop, amount = '-12.50', day = '2027-03-01') => `Date,Description,Amount\n${day},${shop},${amount}\n`;
  const kept = (id) => sql('SELECT COUNT(*) n FROM transactions WHERE account_id = ?', id)[0].n;

  for (const type of TAKES) {
    const made = await L.call('POST', '/api/import', { csv: csv(`Zeta New ${type}`), new_account: { name: `Filed ${type}`, type } });
    assert.equal(made.status, 200, `a new ${type} account for a file: ${made.text}`);
    const id = sql('SELECT id FROM accounts WHERE name = ?', `Filed ${type}`)[0]?.id;
    assert.ok(id, `the ${type} account was made`);
    assert.equal(kept(id), 1);
    const again = await L.call('POST', '/api/import', { csv: csv(`Zeta There ${type}`, '-31.75', '2027-03-09'), account_id: id });
    assert.equal(again.status, 200, `a file into the ${type} account already there: ${again.text}`);
    assert.equal(kept(id), 2);
  }
  const accounts = sql('SELECT COUNT(*) n FROM accounts')[0].n, rows = sql('SELECT COUNT(*) n FROM transactions')[0].n;
  for (const type of NEVER) {
    const id = Number(sql('INSERT INTO accounts (name, institution, type, balance, manual) VALUES (?,?,?,0,1)', `Held ${type}`, 'Sample', type).lastInsertRowid);
    const no = await L.call('POST', '/api/import', { csv: csv(`Zeta No ${type}`), account_id: id });
    assert.equal(no.status, 400, `a file into ${type}`);
    // The words name no kind of account as the only right one: a loan or an investment account takes a file too.
    assert.equal(no.body.error, "A file can't be imported into that. Choose the account it came from.");
    assert.equal((await L.call('POST', '/api/import', { csv: csv(`Zeta No ${type}`), new_account: { name: `Filed ${type}`, type } })).status, 400, `a new ${type} account for a file`);
    sql('DELETE FROM accounts WHERE id = ?', id);
  }
  assert.equal((await L.call('POST', '/api/import', { csv: csv('Zeta No type'), new_account: { name: 'Filed nothing', type: 'yacht' } })).status, 400, 'a type Ledger does not have');
  assert.equal(sql('SELECT COUNT(*) n FROM accounts')[0].n, accounts, 'a refused file leaves no account');
  assert.equal(sql('SELECT COUNT(*) n FROM transactions')[0].n, rows, 'and no transaction');
});
