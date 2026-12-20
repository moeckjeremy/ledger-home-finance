// Card credits: what is left of a card's statement credits before they run out (2026-12-12, after a post
// about another app's card-credit summary).
//
// The household types each credit once (name, amount, how often it renews, the month its year starts, and the word
// the bank's statement credit carries). Ledger keeps no list of card perks: such a list goes out of date every
// January. A credit is "used" by money coming IN on the same card whose description holds that word: a positive
// row, from the bank or typed by hand, in the credit's current period. Each row counts for one credit only, the
// first (in the household's order) whose word it holds, unless "That wasn't it" was said for that pairing
// (card_credit_not). Within a period the amount counted is capped at the credit's amount.
//
// The fee line is two figures and never a verdict: the credits used this year, and the card's annual fee. A fee the
// household typed on the card (accounts.annual_fee) wins: they typed it on purpose. Otherwise a charge on that card in
// the last 12 months that says "annual fee" or "annual membership fee"; never a shop's own "membership fee" (a
// warehouse club or a gym charged on the card), which is not the card's.
//
// Card payments and transfers are money in on the card too, and never a credit: a row whose words say it is a payment
// (PAYMENT below), or one half of a recorded transfer, is left out. The category is not asked: a bank connection files
// every unpaired money-in on a card under Transfer (simplefin.js), so leaving out the Transfer category left out every
// statement credit from the bank, the main case (audit packet G). PAYMENT is narrower than simplefin's Transfer
// words on purpose: those hold "credit card" and "transfer", which a statement credit's own text can carry; "THANKYOU"
// as one word (some banks' reward credits) is not a payment. The bank's pending rows are left out too: a purchase typed in and
// still waiting settles into one row with the bank's when it posts (simplefin.js, settle), keeping the typed row's id,
// and a pending charge paired with it is never added; leaving pending rows out means the two never both count.
//
// Nothing here reaches out: no AI, no network. Nothing is stored but what the household typed.
import { db, iso } from './db.js';
import { keepForUndo } from './undo.js';
import { say, sayError } from './i18n.js';

export const EVERY = { month: 1, quarter: 3, half: 6, year: 12 };
const NEAR_DAYS = 14;   // the dashboard line and the amber figure, within 14 days of an end
const MOST = 30;        // credits on one card: a real card has a handful; this keeps every dashboard load cheap
const round = (n) => Math.round(n * 100) / 100;
const FEE = /\bannual (membership )?fee\b/i;
const MIN_WORD = 3;   // a word of one or two letters would match nearly every row
const letters = (w) => String(w || '').replace(/[^\p{L}\p{N}]/gu, '').length;
// A Ledger whose file was brought in from an older shape has no card_credits table until its next start (change 4).
const ready = () => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'card_credits'").get();

const monthIndex = (day) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
const monthStart = (m) => `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-01`;
const dayBefore = (day) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() - 1); return iso(d); };
const daysBetween = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);

/**
 * The period of a credit that holds `day`: { start, end, next }, `end` its last day (inclusive), `next` the first
 * day of the one after. Periods line up with the month the credit's year starts (1 to 12).
 */
export function periodOf(every, yearStarts, day) {
  const len = Object.hasOwn(EVERY, every) ? EVERY[every] : 12;
  const offset = ((Number(yearStarts) || 1) - 1) % 12;
  const m = monthIndex(day);
  const first = Math.floor((m - offset) / len) * len + offset;
  const next = monthStart(first + len);
  return { start: monthStart(first), end: dayBefore(next), next };
}

/** The card's own year for the fee line: the calendar year, or the year every one of its credits shares. */
function cardYear(credits, today) {
  const starts = new Set(credits.map((c) => c.year_starts || 1));
  return periodOf('year', starts.size === 1 ? [...starts][0] : 1, today);
}

/** Money in on this card from `from` on, oldest first: the rows a credit can be matched with. */
const creditsIn = (accountId, from, today) => db.prepare(`
  SELECT t.id, t.date, t.merchant, t.notes, t.amount, t.manual FROM transactions t
  WHERE t.account_id = ? AND t.amount > 0 AND t.date >= ? AND t.date <= ?
    AND t.pair IS NULL AND COALESCE(t.pending, 0) = 0
  ORDER BY t.date, t.id`).all(accountId, from, today).filter((t) => !PAYMENT.test(`${t.merchant} ${t.notes || ''}`));
// Money moved in (a payment, or a transfer from another account) is never a statement credit, whatever else its words
// say: "Travel Transfer" is not the travel credit. Judged by its words, not its category: Ledger
// itself files some reward credits under Transfer.
const PAYMENT = /\b(payment|pymt|pmt|autopay|thank you|transfer|xfer)\b|e-?payment/i;

/** Which credit each row belongs to: the first, in the household's order, whose word it holds. */
function assign(credits, rows) {
  const notIt = new Set(db.prepare('SELECT credit_id, transaction_id FROM card_credit_not').all().map((x) => `${x.credit_id}|${x.transaction_id}`));
  const words = credits.map((c) => ({ c, word: String(c.matches || c.name).trim().toLowerCase() }));
  const out = new Map(credits.map((c) => [c.id, []]));
  for (const r of rows) {
    const text = `${r.merchant} ${r.notes || ''}`.toLowerCase();
    const hit = words.find(({ c, word }) => letters(word) >= MIN_WORD && text.includes(word) && !notIt.has(`${c.id}|${r.id}`));
    if (hit) out.get(hit.c.id).push(r);
  }
  return out;
}

/** What the household typed for a card's fee, or the bank's own annual fee row in the last 12 months. */
function feeOf(account, today) {
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  if (account.annual_fee > 0) return { amount: round(account.annual_fee), from: 'typed' };
  const charge = db.prepare('SELECT date, merchant, amount FROM transactions WHERE account_id = ? AND amount < 0 AND date > ? AND date <= ? ORDER BY date DESC')
    .all(account.id, yearAgo, today).find((r) => FEE.test(r.merchant));
  return charge ? { amount: round(-charge.amount), from: 'bank', date: charge.date } : null;
}

/** One card: its credits with what is used and left this period, what is used up, and the fee line. */
function cardFor(account, today) {
  const credits = db.prepare('SELECT * FROM card_credits WHERE account_id = ? ORDER BY sort, id').all(account.id);
  const year = cardYear(credits, today);
  // Far enough back for the year's fee line and the longest period (a year that started up to 12 months ago).
  const from = [year.start, ...credits.map((c) => periodOf(c.every, c.year_starts, today).start)].sort()[0];
  const mine = assign(credits, creditsIn(account.id, from, today));
  let usedThisYear = 0;
  const list = credits.map((c) => {
    const p = periodOf(c.every, c.year_starts, today);
    const rows = mine.get(c.id);
    // This year's total, each period capped at the credit's amount.
    const byPeriod = new Map();
    for (const r of rows) if (r.date >= year.start) { const k = periodOf(c.every, c.year_starts, r.date).start; byPeriod.set(k, (byPeriod.get(k) || 0) + r.amount); }
    for (const v of byPeriod.values()) usedThisYear += Math.min(v, c.amount);
    const now = rows.filter((r) => r.date >= p.start && r.date <= p.end);
    const used = round(Math.min(c.amount, now.reduce((a, r) => a + r.amount, 0)));
    const left = round(c.amount - used);
    const daysLeft = daysBetween(today, p.end);
    return {
      id: c.id, name: c.name, amount: c.amount, every: c.every, year_starts: c.year_starts, matches: c.matches || '', quiet: !!c.quiet,
      start: p.start, ends: p.end, renews: p.next, used, left, usedUp: left < 0.005, near: left >= 0.005 && daysLeft <= NEAR_DAYS, daysLeft,
      rows: now.map((r) => ({ id: r.id, date: r.date, merchant: r.merchant, amount: r.amount, typed: !!r.manual })),
    };
  });
  return {
    account_id: account.id, name: account.name, institution: account.institution,
    fee: feeOf(account, today), year: { start: year.start, end: year.end }, usedThisYear: round(usedThisYear), credits: list,
  };
}

/** Every credit card with credits or a known fee. `onlyAccount` narrows it to one. */
export function cardCredits(today = iso(new Date()), onlyAccount = null) {
  if (!ready()) return [];
  const accounts = db.prepare(`SELECT * FROM accounts WHERE type = 'credit' ${onlyAccount ? 'AND id = ?' : ''} ORDER BY COALESCE(sort, id), id`).all(...(onlyAccount ? [onlyAccount] : []));
  return accounts.map((a) => cardFor(a, today)).filter((c) => c.credits.length || c.fee || onlyAccount);
}

/** The dashboard's one line: the soonest credit to end within 14 days with money left, and how many more. */
export function soonest(today = iso(new Date())) {
  if (!ready()) return null;
  const near = cardCredits(today).flatMap((card) => card.credits.filter((c) => c.near && !c.quiet).map((c) => ({ ...c, card: card.name, account_id: card.account_id })));
  if (!near.length) return null;
  near.sort((a, b) => a.ends.localeCompare(b.ends) || b.left - a.left);
  const { rows, ...first } = near[0];
  return { first, more: near.length - 1 };
}

// What the household types, checked.
function fields(body, old = {}) {
  const b = body || {};
  const name = String(b.name ?? old.name ?? '').trim().slice(0, 60);
  if (!name) throw new Error('Give the credit a name, such as "Dining".');
  const amount = round(Number(b.amount ?? old.amount));
  if (!(amount > 0) || amount > 100000) throw new Error('Type the credit\'s amount, such as 150.');
  const every = String(b.every ?? old.every ?? 'year');
  // Object.hasOwn: "constructor" or "__proto__" would pass a plain lookup (security review, 2026-12-12).
  if (!Object.hasOwn(EVERY, every)) throw new Error('Choose how often the credit renews.');
  const yearStarts = Number(b.year_starts ?? old.year_starts ?? 1);
  if (!Number.isInteger(yearStarts) || yearStarts < 1 || yearStarts > 12) throw new Error('Choose the month its year starts.');
  const matches = String(b.matches ?? old.matches ?? '').trim().slice(0, 40);
  if (letters(matches || name) < MIN_WORD) throw new Error(matches ? 'Use a word of three letters or more, so it doesn\'t match every credit on the card.' : 'Type the word on the bank\'s credit, three letters or more: a name this short would match every credit on the card.');
  return { name, amount, every, year_starts: yearStarts, matches: matches && matches.toLowerCase() !== name.toLowerCase() ? matches : '' };
}

const card = (id) => db.prepare("SELECT * FROM accounts WHERE id = ? AND type = 'credit'").get(Number(id));
const credit = (id) => db.prepare('SELECT * FROM card_credits WHERE id = ?').get(Number(id));
const fail = (res, e) => res.status(400).json({ error: sayError(res.req, e) });

export function installCardCredits(app) {
  app.get('/api/card-credits', (req, res) => {
    const one = Number(req.query.account) || null;
    if (!ready()) return res.json({ cards: [], soon: null });
    res.json({ cards: cardCredits(undefined, one), soon: soonest() });
  });
  app.get('/api/card-credits/soon', (_req, res) => res.json(soonest() ?? {}));

  app.post('/api/card-credits', (req, res) => {
    const a = card(req.body?.account_id);
    if (!a) return res.status(400).json({ error: 'Card credits go on a credit card.' });
    if (db.prepare('SELECT COUNT(*) n FROM card_credits WHERE account_id = ?').get(a.id).n >= MOST) return res.status(400).json({ error: say(req, 'A card can have up to {n} credits.', { n: MOST }) });
    try {
      const f = fields(req.body);
      const sort = (db.prepare('SELECT MAX(sort) m FROM card_credits WHERE account_id = ?').get(a.id).m ?? 0) + 1;
      const r = db.prepare('INSERT INTO card_credits (account_id, name, amount, every, year_starts, matches, sort) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(a.id, f.name, f.amount, f.every, f.year_starts, f.matches, sort);
      res.json({ ok: true, id: Number(r.lastInsertRowid) });
    } catch (e) { fail(res, e); }
  });

  app.patch('/api/card-credits/:id', (req, res) => {
    const old = credit(req.params.id);
    if (!old) return res.status(404).json({ error: 'That credit is no longer there.' });
    try {
      const f = fields(req.body, old);
      db.prepare('UPDATE card_credits SET name = ?, amount = ?, every = ?, year_starts = ?, matches = ? WHERE id = ?').run(f.name, f.amount, f.every, f.year_starts, f.matches, old.id);
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  app.delete('/api/card-credits/:id', (req, res) => {
    const old = credit(req.params.id);
    if (!old) return res.status(404).json({ error: 'That credit is no longer there.' });
    // Its "That wasn't it" rows go with it and come back with Undo.
    const going = [{ table: 'card_credits', row: old },
      ...db.prepare('SELECT * FROM card_credit_not WHERE credit_id = ?').all(old.id).map((row) => ({ table: 'card_credit_not', row }))];
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM card_credit_not WHERE credit_id = ?').run(old.id);
      db.prepare('DELETE FROM card_credits WHERE id = ?').run(old.id);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); return res.status(500).json({ error: say(req, "It couldn't be removed: {why}", { why: sayError(req, e) }) }); }
    res.json({ ok: true, undo: keepForUndo(old.name, going), label: old.name });
  });

  // "Don't remind me about this one": the dashboard line leaves this credit alone; it still shows on the card.
  app.post('/api/card-credits/:id/quiet', (req, res) => {
    const old = credit(req.params.id);
    if (!old) return res.status(404).json({ error: 'That credit is no longer there.' });
    db.prepare('UPDATE card_credits SET quiet = ? WHERE id = ?').run(req.body?.quiet === false ? 0 : 1, old.id);
    res.json({ ok: true });
  });

  // "That wasn't it": this money in no longer counts for this credit (it may then count for the next one).
  app.post('/api/card-credits/:id/not', (req, res) => {
    const old = credit(req.params.id);
    const tx = db.prepare('SELECT id FROM transactions WHERE id = ? AND account_id = ?').get(Number(req.body?.transaction_id), old?.account_id ?? -1);
    if (!old || !tx) return res.status(404).json({ error: 'That credit or that row is no longer there.' });
    db.prepare(req.body?.undo ? 'DELETE FROM card_credit_not WHERE credit_id = ? AND transaction_id = ?' : 'INSERT OR IGNORE INTO card_credit_not (credit_id, transaction_id) VALUES (?, ?)').run(old.id, tx.id);
    res.json({ ok: true });
  });

  // The fee typed on the card (empty clears it). It wins over the bank's row: the household typed it on purpose.
  app.put('/api/accounts/:id/annual-fee', (req, res) => {
    const a = card(req.params.id);
    if (!a) return res.status(400).json({ error: 'An annual fee goes on a credit card.' });
    const v = req.body?.fee;
    const fee = v === '' || v == null ? null : round(Number(v));
    if (fee != null && !(fee >= 0 && fee <= 100000)) return res.status(400).json({ error: 'Type the fee as a number, such as 95.' });
    db.prepare('UPDATE accounts SET annual_fee = ? WHERE id = ?').run(fee || null, a.id);
    res.json({ ok: true });
  });
}
