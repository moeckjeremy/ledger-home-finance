// Purchases entered by hand on a bank or card account are "waiting for the
// bank": they count toward spending straight away, and when the bank's own
// entry arrives it takes over the row (keeping the category, note and any tax
// claim) instead of being added a second time.
import { db, iso } from './db.js';

/** A waiting entry older than this is shown as "not found at the bank". */
export const WAITING_DAYS = 10;

// Filler, and the payment processors and card words banks put in front of a shop's name ("PAYPAL *", "TST*").
const FILLER = new Set(['the', 'and', 'inc', 'llc', 'store', 'pos', 'debit', 'card', 'purchase', 'payment', 'com', 'www',
  'paypal', 'venmo', 'zelle', 'square', 'stripe', 'toast', 'tst', 'checkcard', 'visa', 'mastercard', 'recurring', 'ach', 'online', 'web', 'pymt', 'sale']);
/** The words of a shop's name worth comparing (three letters or more, no filler). */
export const words = (s) => new Set((String(s).toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter((w) => !FILLER.has(w)));

/** How many of the household's shops (names over the past year, store numbers aside) carry each word: a word few
 *  carry names a shop; a town, a state or a processor that many carry doesn't. Worked out once and asked many times. */
export function distinctWords() {
  // The household's own calendar day, as the bill rules use, not UTC's (which is tomorrow on an American evening).
  const since = iso(new Date(Date.now() - 365 * 86400000));
  const count = new Map();
  const shops = new Set();
  for (const { merchant } of db.prepare('SELECT DISTINCT merchant FROM transactions WHERE date >= ?').all(since)) {
    const w = [...words(merchant)].filter((x) => !/^[0-9]+$/.test(x));
    const key = [...w].sort().join(' ');
    if (!key || shops.has(key)) continue;
    shops.add(key);
    for (const x of w) count.set(x, (count.get(x) || 0) + 1);
  }
  return (w) => !/^[0-9]+$/.test(w) && (count.get(w) || 0) <= 3;
}
/** Whether two shop names share a distinctive word. */
export const shareDistinct = (a, b, distinct) => { const x = words(a); return [...words(b)].some((w) => x.has(w) && distinct(w)); };

/**
 * The waiting entry a bank transaction most likely is, or null.
 * Same account, entered up to ten days before the bank's date (or a day after).
 * The same amount is enough. A different amount is accepted only when the names
 * share a word and the bank's figure is close (5% under to 30% over, which
 * covers a tip added after the card was run). A waiting entry that came from the bank itself (a pending purchase the
 * bank stopped listing, kept because the household added to it; manual = 0) needs a distinctive shared word whatever
 * the amount, so its note or receipt can't ride onto an unrelated purchase of the same amount.
 *
 * A typed entry whose name shares no word with the bank's ("lunch" against a restaurant's legal name) can only be
 * told by its amount, and two purchases can cost the same. So that pairing is taken only when nothing else could be
 * meant: within MATCH_DAYS of each other, the only waiting entry of that amount on the account, and the only entry from
 * the bank of that amount in those days (already here, or arriving in the same update: `opts.batch` counts those,
 * this one included). Otherwise both stay, and the typed one goes on to its "not found at the bank" question.
 * `opts.self` is the bank's id for the row being placed, so it is never counted against itself.
 */
const MATCH_DAYS = 3;
const dayGap = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
export function findWaiting(accountId, date, amount, merchant, skip = new Set(), distinct = null, opts = {}) {
  // A waiting purchase that was split (a receipt read into two or more categories) is matched by
  // its whole amount, and its parts are never matched by themselves.
  const rows = db.prepare(`SELECT id, date, amount + COALESCE((SELECT SUM(k.amount) FROM transactions k WHERE k.split_of = t.id), 0) amount, merchant, manual FROM transactions t
    WHERE waiting = 1 AND split_of IS NULL AND account_id = ? AND date >= date(?, '-${WAITING_DAYS} days') AND date <= date(?, '+1 day')`).all(accountId, date, date);
  const theirs = words(merchant);
  let best = null;
  for (const r of rows) {
    if (skip.has(r.id) || r.amount * amount <= 0) continue;
    if (!r.manual && !shareDistinct(r.merchant, merchant, distinct ??= distinctWords())) continue;
    const exact = Math.abs(r.amount - amount) < 0.005;
    const named = [...words(r.merchant)].some((w) => theirs.has(w));
    if (exact && r.manual && !named) {
      if (dayGap(date, r.date) > MATCH_DAYS + 0.01) continue;
      const alike = rows.filter((x) => !skip.has(x.id) && Math.abs(x.amount - amount) < 0.005);
      if (alike.length !== 1) continue;
      const here = db.prepare(`SELECT COUNT(*) n FROM transactions t WHERE t.account_id = ? AND t.manual = 0 AND t.waiting = 0 AND t.split_of IS NULL AND t.sfin_id IS NOT NULL AND t.sfin_id != ?
          AND ABS(t.amount + COALESCE((SELECT SUM(k.amount) FROM transactions k WHERE k.split_of = t.id), 0) - ?) < 0.005
          AND t.date >= date(?, '-${MATCH_DAYS} days') AND t.date <= date(?, '+${MATCH_DAYS} days')`).get(accountId, String(opts.self ?? ''), amount, date, date).n;
      if (here > 0 || (opts.batch ? opts.batch() : 1) > 1) continue;
    }
    if (!exact) {
      const ratio = amount / r.amount;
      if (ratio < 0.95 || ratio > 1.3 || !named) continue;
    }
    const score = (exact ? 0 : 100) + Math.abs(Date.parse(date) - Date.parse(r.date)) / 86400000;
    if (!best || score < best.score) best = { ...r, score };
  }
  return best;
}

/** Hand a waiting entry over to the bank's version of it. What you typed as the description stays in the note (added to one
 *  already there), so the name you knew the purchase by is still on the row and still found by search. */
export function settle(id, sfinId, date, amount, merchant) {
  // If it was split, the parts keep their amounts and the original takes what's left of the bank's
  // figure (so a tip added later lands on the original). Should the bank's amount be no more than
  // the parts, the split no longer makes sense and the purchase is put back together.
  const parts = db.prepare('SELECT COALESCE(SUM(amount), 0) s, COUNT(*) n FROM transactions WHERE split_of = ?').get(id);
  if (parts.n) {
    if (Math.abs(amount) - Math.abs(parts.s) > 0.005 && amount * parts.s > 0) {
      db.prepare('UPDATE transactions SET date = ?, merchant = ?, manual = 0, waiting = 0, pending = 0 WHERE split_of = ?').run(date, merchant, id);
      amount = Math.round((amount - parts.s) * 100) / 100;
    } else db.prepare('DELETE FROM transactions WHERE split_of = ?').run(id);
  }
  // The name typed goes into an empty note, as before. Beside a note already there it is added only when the bank's
  // name shares no word with it ("Lunch" taken over by a company's legal name): otherwise the bank's name says it.
  const typed = db.prepare('SELECT merchant, notes FROM transactions WHERE id = ?').get(id);
  const theirs = words(merchant);
  const unlike = !!typed && ![...words(typed.merchant)].some((w) => theirs.has(w));
  const beside = unlike && typed.notes !== '' && !typed.notes.toLowerCase().includes(typed.merchant.toLowerCase()) ? ` · ${typed.merchant}` : '';
  db.prepare(`UPDATE transactions SET sfin_id = ?, date = ?, amount = ?,
      notes = CASE WHEN notes = '' AND lower(merchant) != lower(?) THEN merchant ELSE substr(notes || ?, 1, 500) END,
      merchant = ?, manual = 0, waiting = 0, pending = 0, settled_at = ? WHERE id = ?`).run(sfinId, date, amount, merchant, beside, merchant, Date.now(), id);
}
