// The ordered list of database changes (2026-12-05, from the strengthening list). Every NEW change to the database's
// shape or to stored data at start-up goes here, numbered, and runs once: what ran is recorded in table `migrations`
// (number, name, when), so the order is known, a change never runs twice, and an upgrade is easy to reason about.
//
// The changes made before this list are still where they were written (`CREATE TABLE IF NOT EXISTS` and guarded
// `ALTER TABLE` at the top of each server file, and the one-time steps in db.js); they are listed in
// notes/database-changes.md and are safe to run again by construction. tests/upgrade.test.mjs proves a 0.2.8
// database comes up clean and that a second start changes nothing.
//
// Rules: never renumber or edit a step that has shipped; add the next number. A step that changes what an older
// Ledger can read raises server/data-version (see server/data-version.md) in the same commit.
// The `migrations` table travels with a restore or a file brought in (it is not in wholeledger.js's NOT_DATA): a file
// from an older Ledger brings back its shorter list, and the next start runs the missing steps again. So every step
// must be safe to run on a file that already has its change. Something that must always exist, such as a trigger,
// is made at every start instead (notItTrigger).
import { db } from './db.js';

db.exec('CREATE TABLE IF NOT EXISTS migrations (n INTEGER PRIMARY KEY, name TEXT NOT NULL, at TEXT NOT NULL)');

/** [number, name, function]. Append only. */
const STEPS = [
  // [1, 'what it does', () => { db.exec('...'); }],
  [1, 'plan by paycheck: the bills moved to an earlier paycheck, and the set-asides made', () => {
    db.exec(`CREATE TABLE IF NOT EXISTS paycheck_moves (name TEXT NOT NULL, period TEXT NOT NULL, back INTEGER NOT NULL, PRIMARY KEY (name, period));
      CREATE TABLE IF NOT EXISTS paycheck_aside (name TEXT NOT NULL, period TEXT NOT NULL, PRIMARY KEY (name, period))`);
  }],
  [2, 'a side gig\'s expense report: which gig a claim is for and its kind, a miles log, and the gig in a claim rule', () => {
    const has = (t, c) => db.prepare(`SELECT 1 FROM pragma_table_info('${t}') WHERE name = ?`).get(c);
    if (!has('transactions', 'gig_id')) db.exec('ALTER TABLE transactions ADD COLUMN gig_id INTEGER');
    if (!has('transactions', 'cost_kind')) db.exec('ALTER TABLE transactions ADD COLUMN cost_kind TEXT');
    if (!has('deduct_rules', 'gig_id')) db.exec('ALTER TABLE deduct_rules ADD COLUMN gig_id INTEGER');
    db.exec('CREATE TABLE IF NOT EXISTS gig_miles (id INTEGER PRIMARY KEY, gig_id INTEGER, date TEXT NOT NULL, miles REAL NOT NULL, note TEXT NOT NULL DEFAULT \'\')');
  }],
  [3, 'a charge the household said did not pay a bill ("That wasn\'t it" on Recurring)', () => {
    db.exec('CREATE TABLE IF NOT EXISTS bill_unpaired (tx_id INTEGER NOT NULL, name TEXT NOT NULL, PRIMARY KEY (tx_id, name))');
  }],
  // card_credits takes AUTOINCREMENT: Undo puts a credit back under its own number or not at all, so a number must never
  // be handed out twice (the main builder, 2026-12-12, before change 4 shipped).
  [4, 'card credits: each credit on a card, the rows said not to be one ("That wasn\'t it"), and a card\'s typed annual fee', () => {
    db.exec(`CREATE TABLE IF NOT EXISTS card_credits (id INTEGER PRIMARY KEY AUTOINCREMENT, account_id INTEGER NOT NULL, name TEXT NOT NULL, amount REAL NOT NULL,
        every TEXT NOT NULL DEFAULT 'year', year_starts INTEGER NOT NULL DEFAULT 1, matches TEXT NOT NULL DEFAULT '', quiet INTEGER NOT NULL DEFAULT 0, sort REAL NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS card_credit_not (credit_id INTEGER NOT NULL, transaction_id INTEGER NOT NULL, PRIMARY KEY (credit_id, transaction_id))`);
    if (!db.prepare("SELECT 1 FROM pragma_table_info('accounts') WHERE name = 'annual_fee'").get()) db.exec('ALTER TABLE accounts ADD COLUMN annual_fee REAL');
  }],
  // A "That wasn't it" mark names a transaction by number, and SQLite gives a removed row's number to the next one added.
  // Left behind, the mark would quietly refuse that new row (the 0.2.12 security review). A trigger covers every way a
  // row goes: removed by hand, by a bank update, by folding a twin account, or by another device's change.
  // The trigger itself is made at every start (notItTrigger, below), not here: this step runs once per file, and a file
  // can arrive with step 5 recorded but without the trigger (the main builder, 2026-12-12). Here only the one-time sweep.
  [5, 'a removed transaction takes its "That wasn\'t it" marks with it (card credits and Recurring)', () => {
    db.exec(`DELETE FROM card_credit_not WHERE transaction_id NOT IN (SELECT id FROM transactions);
      DELETE FROM bill_unpaired WHERE tx_id NOT IN (SELECT id FROM transactions)`);
  }],
];

/** Made at every start, after the list has run, like tap.js's and offbudget.js's triggers. Only when both tables are
 *  there: a trigger naming a missing table would make every transaction delete fail. */
export function notItTrigger() {
  const has = (t) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  if (!has('card_credit_not') || !has('bill_unpaired')) return false;
  db.exec(`CREATE TRIGGER IF NOT EXISTS tx_not_it_ad AFTER DELETE ON transactions BEGIN
    DELETE FROM card_credit_not WHERE transaction_id = OLD.id;
    DELETE FROM bill_unpaired WHERE tx_id = OLD.id;
  END`);
  return true;
}

export function runMigrations(steps = STEPS) {
  // The whole list is checked before anything runs: a mistake in it stops the start, not half way through.
  steps.forEach(([n], i) => { if (!Number.isInteger(n) || (i > 0 && n <= steps[i - 1][0])) throw new Error(`Database change ${n} is out of order.`); });
  const done = new Set(db.prepare('SELECT n FROM migrations').all().map((r) => r.n));
  for (const [n, name, fn] of steps) {
    if (done.has(n)) continue;
    db.exec('BEGIN');
    try { fn(); db.prepare('INSERT INTO migrations (n, name, at) VALUES (?, ?, ?)').run(n, name, new Date().toISOString()); db.exec('COMMIT'); }
    catch (e) { try { db.exec('ROLLBACK'); } catch { /* none open */ } throw new Error(`Database change ${n} (${name}) failed: ${e.message}`); }
  }
}
