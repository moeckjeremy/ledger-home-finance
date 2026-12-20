// The ordered list of database changes. Every NEW change to the database's
// shape or to stored data at start-up goes here, numbered, and runs once: what ran is recorded in table `migrations`
// (number, name, when), so the order is known, a change never runs twice, and an upgrade is easy to reason about.
//
// The changes made before this list are still where they were written (`CREATE TABLE IF NOT EXISTS` and guarded
// `ALTER TABLE` at the top of each server file, and the one-time steps in db.js); they are safe to run again by
// construction. tests/upgrade.test.mjs proves a 0.2.8
// database comes up clean and that a second start changes nothing.
//
// Rules: never renumber or edit a step that has shipped; add the next number. A step that changes what an older
// Ledger can read raises server/data-version (see server/data-version.md) in the same commit.
// A file brought in (wholeledger.js bringIn) keeps this Ledger's own `migrations` list: every step runs again on the
// file's rows inside the bring-in's own transaction (rerunSteps), so an older file's rows are brought up to date before
// anything reads them, and a step that fails takes the bring-in back with it. A whole file restored at start-up brings
// its own list, and the start runs the missing steps. So every step must be safe to run again on a file that already
// has its change (tests/steps.test.mjs runs each one three times). Something that must always exist, such as a
// trigger, is made at every start instead (notItTrigger). A file whose list goes past this Ledger's last step was made
// by a newer Ledger and is refused.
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
  // be handed out twice.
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
  // can arrive with step 5 recorded but without the trigger. Here only the one-time sweep.
  [5, 'a removed transaction takes its "That wasn\'t it" marks with it (card credits and Recurring)', () => {
    db.exec(`DELETE FROM card_credit_not WHERE transaction_id NOT IN (SELECT id FROM transactions);
      DELETE FROM bill_unpaired WHERE tx_id NOT IN (SELECT id FROM transactions)`);
  }],
  // Keeping categories private from the AI asks "which rows are in these categories" on every CFO question and recap
  // (server/ai.js privateMark and privateShops): about 200 ms on a phone's engine with 20,000 rows, 17 ms with this.
  // Also made at every start (keepIndexes), like the trigger above; a restore or bring-in empties and refills tables,
  // which keeps an index, but a file can arrive with the step recorded and no index.
  [6, "an index on a transaction's category, for keeping categories private from the AI", () => {
    db.exec('CREATE INDEX IF NOT EXISTS tx_cat ON transactions(category_id)');
  }],
  // A passkey now belongs to the person who added it, and signs that person in. Passkeys added before this belonged to
  // nobody and signed in as the first sign-in, whoever added them. On a Ledger where other people can sign in, who
  // added each is not known, so they are removed and each person adds theirs again (Settings says so). Where only the
  // first sign-in exists, they were all theirs and stay. Only when the column is first added: run again (a bring-in,
  // a take-in) it changes nothing, so passkeys added since are never touched.
  [7, 'each passkey belongs to the person who added it', () => {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'passkeys'").get()) return;
    if (db.prepare("SELECT 1 FROM pragma_table_info('passkeys') WHERE name = 'person'").get()) return;
    db.exec('ALTER TABLE passkeys ADD COLUMN person INTEGER NOT NULL DEFAULT 0');
    const people = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'people'").get() && db.prepare('SELECT 1 FROM people LIMIT 1').get();
    if (people && db.prepare('DELETE FROM passkeys').run().changes) {
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('passkeys_reset', '1')").run();
    }
  }],
  // A sign-in is kept as a fingerprint of its cookie (server/auth.js keyOfToken), so a copy of the database gives no
  // working sign-in. Sign-ins from before held the cookie itself, and any older backup still holds them: they are ended
  // here rather than rewritten, so none of them works again from any copy. Each device signs in once more (only copies
  // on a server: the apps don't use sign-ins). Rows made since are marked, and only unmarked rows are ended, so running
  // this again (a bring-in, a take-in) signs nobody out.
  [8, 'sign-ins are kept as a fingerprint of the cookie, never the cookie; older sign-ins end', () => {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sessions'").get()) return;
    if (!db.prepare("SELECT 1 FROM pragma_table_info('sessions') WHERE name = 'hashed'").get()) db.exec('ALTER TABLE sessions ADD COLUMN hashed INTEGER NOT NULL DEFAULT 0');
    db.exec('DELETE FROM sessions WHERE hashed = 0');
  }],
];

/** The highest change this Ledger knows. A file whose list goes further was made by a newer Ledger. */
export const highestStep = () => STEPS.at(-1)[0];

/** Every change again, inside a transaction the caller holds, recording nothing: a file brought in may carry rows an
 *  older Ledger wrote (a "not it" mark for a row it no longer has), and every step is safe to run again
 *  (tests/steps.test.mjs). Its own `migrations` list stays this Ledger's. */
export function rerunSteps() {
  for (const [, , fn] of STEPS) fn();
  keepIndexes();
  notItTrigger();
}

/** The phone's engine can take in another device's Ledger while it runs (the app sets the copy down and raises SIGHUP;
 *  phone-shim/sqlite-phone.js swaps it in and emits 'ledger-data-replaced'). That copy may have been last shaped by an
 *  older build, and nothing else would bring it up to this build until the next start: so the missing changes run and
 *  are recorded, then every change runs again on its rows in one transaction, the same as a bring-in. A take-in
 *  happens whenever another device's Ledger arrives while the app is open, so a copy already at this build's list
 *  costs only the index and the trigger (IF NOT EXISTS). A failure is logged and the Ledger carries on as it came;
 *  the next start tries again. 'ledger-data-reopened' is left alone: it
 *  is the same data, reopened after a save. Nothing emits either event outside the phone's engine. */
export function stepsOnTakeIn() {
  process.on('ledger-data-replaced', () => {
    try {
      const started = Date.now();
      const ran = runMigrations();
      if (!ran) { keepIndexes(); notItTrigger(); return; }
      db.exec('BEGIN');
      try { rerunSteps(); db.exec('COMMIT'); } catch (e) { try { db.exec('ROLLBACK'); } catch { /* none open */ } throw e; }
      console.log(`The Ledger taken in was brought up to this version: ${ran} database change${ran === 1 ? '' : 's'}, ${Date.now() - started} ms.`);
    } catch (e) { console.error('Bringing the Ledger taken in up to this version failed; the next start tries again:', e.message); }
  });
}

/** Indexes that must always exist, made at every start after the list has run (change 6). */
export function keepIndexes() {
  db.exec('CREATE INDEX IF NOT EXISTS tx_cat ON transactions(category_id)');
}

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

/** Runs the changes not yet recorded, each in its own transaction, and says how many ran. */
export function runMigrations(steps = STEPS) {
  // The whole list is checked before anything runs: a mistake in it stops the start, not half way through.
  steps.forEach(([n], i) => { if (!Number.isInteger(n) || (i > 0 && n <= steps[i - 1][0])) throw new Error(`Database change ${n} is out of order.`); });
  const done = new Set(db.prepare('SELECT n FROM migrations').all().map((r) => r.n));
  let ran = 0;
  for (const [n, name, fn] of steps) {
    if (done.has(n)) continue;
    ran++;
    db.exec('BEGIN');
    try { fn(); db.prepare('INSERT INTO migrations (n, name, at) VALUES (?, ?, ?)').run(n, name, new Date().toISOString()); db.exec('COMMIT'); }
    catch (e) { try { db.exec('ROLLBACK'); } catch { /* none open */ } throw new Error(`Database change ${n} (${name}) failed: ${e.message}`); }
  }
  return ran;
}
