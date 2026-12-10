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
];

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
