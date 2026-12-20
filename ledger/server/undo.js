// Undo after Remove.
// A route that removes something hands the rows it removed to keepForUndo() first and sends the token
// back; the page shows "Removed … Undo" for a few seconds, and POST /api/undo puts the rows back.
// Kept in memory only: ten minutes, the last eight removals, gone on a restart. Nothing here can bring
// back something the bank reported, because those are never removed in the first place.
import crypto from 'node:crypto';
import { db, ledgerNow, onNewLedger } from './db.js';
import { say } from './i18n.js';

const KEEP_MS = 10 * 60 * 1000;
const kept = new Map();   // token -> { at, label, rows: [{ table, row }], ledger }
// What was removed belongs to the Ledger it was removed from: once another is brought in, erased or taken in from
// another device, nothing here may be put into it.
onNewLedger(() => kept.clear());

const tidy = () => {
  const cutoff = Date.now() - KEEP_MS;
  for (const [k, v] of kept) if (v.at < cutoff) kept.delete(k);
  while (kept.size > 8) kept.delete(kept.keys().next().value);
};

/** Remembers rows about to be removed. `rows` is a list of { table, row }; transactions first, then what hangs off them. */
/**
 * `more` (2026-11-30, when Undo took the place of "Are you sure?" for goals, holdings, accounts and categories):
 * `after` is a list of [sql, ...args] run once the rows are back (a removed category's purchases returning to it),
 * and `then` a function called at the end (a holding's account working its balance out again).
 */
export function keepForUndo(label, rows, more = {}) {
  tidy();
  const token = crypto.randomBytes(12).toString('hex');
  // A "That wasn't it" mark remembers which purchase it was about (its day, amount and shop), so Undo never puts it onto
  // another row that has since been given the same number.
  for (const r of rows) {
    const tx = r?.row && MARK_TX[r.table] && db.prepare('SELECT date, amount, merchant FROM transactions WHERE id = ?').get(r.row[MARK_TX[r.table]]);
    if (tx) r.tx = { ...tx };
  }
  kept.set(token, { at: Date.now(), label: String(label || '').slice(0, 80), rows: rows.filter((r) => r && r.row), after: more.after || [], then: more.then || null, ledger: ledgerNow() });
  return token;
}

const samePurchase = (id, was) => {
  const t = db.prepare('SELECT date, amount, merchant FROM transactions WHERE id = ?').get(id);
  return !!t && (!was || (t.date === was.date && t.amount === was.amount && t.merchant === was.merchant));
};

const MARK_TX = { card_credit_not: 'transaction_id', bill_unpaired: 'tx_id' };   // a mark and the column naming its purchase
const TABLES = new Set(['transactions', 'recurrings', 'receipts', 'goals', 'holdings', 'accounts', 'balance_history', 'statement_checks', 'categories', 'rules', 'card_credits', 'card_credit_not', 'bill_unpaired']);
// These go back under the number they had, or not at all: other rows point at them by it.
const SAME_ID = new Set(['accounts', 'categories', 'card_credits']);
// These take a new number if theirs has been handed out since.
const ANY_ID = new Set(['goals', 'holdings', 'rules', 'balance_history', 'statement_checks']);
const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);

function putBack(entry) {
  const ids = new Map();   // a transaction's old id -> the id it has now
  db.exec('BEGIN');
  try {
    for (const { table, row, tx } of entry.rows) {
      if (!TABLES.has(table)) continue;
      const cols = columns(table).filter((c) => c in row);
      const r = { ...row };
      if (table === 'transactions') {
        // Its number may have been handed to something added since: then it takes a new one.
        if (db.prepare('SELECT 1 FROM transactions WHERE id = ?').get(row.id)) delete r.id;
        if (r.split_of != null && ids.has(r.split_of)) r.split_of = ids.get(r.split_of);
      }
      if (table === 'recurrings' && db.prepare('SELECT 1 FROM recurrings WHERE id = ?').get(row.id)) delete r.id;
      if (SAME_ID.has(table) && db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(row.id)) throw new Error('something else has taken its place since');
      // A credit comes back only onto its card: if the card was removed since, it would be left pointing at nothing.
      if (table === 'card_credits' && !db.prepare('SELECT 1 FROM accounts WHERE id = ?').get(row.account_id)) throw new Error('its card has been removed since');
      if (ANY_ID.has(table) && 'id' in r && db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(row.id)) delete r.id;
      if (table === 'receipts') {
        delete r.id;
        if (ids.has(r.transaction_id)) r.transaction_id = ids.get(r.transaction_id);
      }
      // A "That wasn't it" mark follows its transaction to the number it came back under.
      // A mark whose purchase came back with this Undo follows it to its number; any other mark goes back only if its
      // purchase is still there and is the same one, or it is skipped (the rest of the Undo still happens).
      if (MARK_TX[table]) {
        const col = MARK_TX[table];
        if (ids.has(r[col])) r[col] = ids.get(r[col]);
        else if (!samePurchase(r[col], tx)) continue;
      }
      const mark = table === 'card_credit_not' || table === 'bill_unpaired';   // a mark already there is left as it is
      const use = cols.filter((c) => c in r);
      const made = Number(db.prepare(`INSERT ${mark ? 'OR IGNORE ' : ''}INTO ${table} (${use.join(',')}) VALUES (${use.map(() => '?').join(',')})`).run(...use.map((c) => r[c])).lastInsertRowid);
      if (table === 'transactions') {
        ids.set(row.id, made);
        // Adding a row gives it the newest place in line; it gets its old place back, so a balance kept by
        // hand counts it exactly as it did before it was removed.
        if (row.seq != null) db.prepare('UPDATE transactions SET seq = ? WHERE id = ?').run(row.seq, made);
      }
    }
    // The two halves of a recorded transfer find each other again.
    for (const { table, row } of entry.rows) {
      if (table === 'transactions' && row.pair != null && ids.has(row.pair)) db.prepare('UPDATE transactions SET pair = ? WHERE id = ?').run(ids.get(row.pair), ids.get(row.id));
    }
    for (const [sql, ...args] of entry.after || []) db.prepare(sql).run(...args);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  if (entry.then) { try { entry.then(); } catch { /* the rows are back; a figure may lag until the next refresh */ } }
}

export function installUndo(app) {
  app.post('/api/undo', (req, res) => {
    tidy();
    const token = String(req.body?.token || '');
    const entry = kept.get(token);
    if (!entry || entry.ledger !== ledgerNow()) return res.status(400).json({ error: "That can no longer be undone. Undo is offered for ten minutes after something is removed." });
    try { putBack(entry); } catch (e) { return res.status(500).json({ error: say(req, "It couldn't be put back: {why}", { why: say(req, e.message) }) }); }
    kept.delete(token);
    res.json({ ok: true, label: entry.label });
  });
}
