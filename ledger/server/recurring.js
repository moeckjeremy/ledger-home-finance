// Recurring bills: ones you add by hand, plus ones found by looking for
// charges from the same merchant, about a month apart, for a similar amount.
import { db, iso, once, realDate } from './db.js';
import { keepForUndo } from './undo.js';
import { changesOf, billRef } from './changes.js';

// A bill with a month set is charged once a year, in that month.
if (!db.prepare('PRAGMA table_info(recurrings)').all().some((c) => c.name === 'month')) db.exec('ALTER TABLE recurrings ADD COLUMN month INTEGER');
// A bill added by hand can also come round every so many weeks or months, counted from one known due
// date (`anchor`): every_unit 'week' or 'month', every_n how many. Added 2026-11-23.
for (const [c, t] of [['every_n', 'INTEGER'], ['every_unit', 'TEXT'], ['anchor', 'TEXT']]) {
  if (!db.prepare('PRAGMA table_info(recurrings)').all().some((x) => x.name === c)) db.exec(`ALTER TABLE recurrings ADD COLUMN ${c} ${t}`);
}
db.exec('CREATE TABLE IF NOT EXISTS recurring_ignores (id INTEGER PRIMARY KEY, merchant TEXT NOT NULL, amount REAL NOT NULL)');

// Past bills entered from the utility's own billing history. With these, a
// bill's next amount is exact when it has been issued but not yet paid, and a
// seasonal estimate otherwise.
db.exec(`CREATE TABLE IF NOT EXISTS bill_history (
  id INTEGER PRIMARY KEY, merchant TEXT NOT NULL, bill_date TEXT NOT NULL, amount REAL NOT NULL, due_date TEXT,
  UNIQUE (merchant, bill_date))`);

const DAY = 86400000;
const EVERYDAY = new Set(['Groceries', 'Dining out', 'Gas and car', 'Shopping', 'Entertainment', 'Health', 'Pets', 'Travel']);
const days = (a, b) => Math.round((new Date(b) - new Date(a)) / DAY);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const addDays = (d, n) => iso(new Date(new Date(`${d}T12:00:00`).getTime() + n * DAY));
// A day of the month that month has (a code review, 2026-12-12): a bill on the 31st falls on the 30th in a 30-day month and
// on the 28th or 29th in February. new Date(2027, 1, 31) is March 3, so such a bill used to skip February and fall due on
// the 3rd of March, and the forecast missed it. m0 counts from 0 and may run past 11 (the next year).
export const onDay = (y, m0, day) => iso(new Date(y, m0, Math.min(Number(day) || 1, new Date(y, m0 + 1, 0).getDate())));
const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); return iso(new Date(y, m - 1 + n, 1)).slice(0, 7); };
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const cents = (n) => Math.round(n * 100) / 100;
const close = (a, b, tolerance) => Math.abs(a - b) <= Math.max(2, Math.abs(b) * tolerance);

/**
 * A bill with billing history: line each past bill up with the payment that
 * settled it, then work out what comes next.
 */
function fromHistory(merchant, payments, history, today) {
  const used = new Set();
  const events = history.map((h) => {
    const i = payments.findIndex((p, idx) => !used.has(idx) && Math.abs(p.amount - h.amount) < 0.015 && p.date >= h.bill_date && days(h.bill_date, p.date) <= 50);
    if (i >= 0) used.add(i);
    return { bill: h.bill_date, amount: h.amount, due: h.due_date, paid: i >= 0 ? payments[i].date : null };
  });
  // How long after the bill date the payment usually leaves the account.
  const lags = events.filter((e) => e.paid).map((e) => days(e.bill, e.paid));
  const lag = lags.length ? median(lags) : 24;
  // Payments with no matching bill (history not yet entered) still count as bills.
  payments.forEach((p, idx) => { if (!used.has(idx)) events.push({ bill: addDays(p.date, -lag), amount: p.amount, due: null, paid: p.date }); });
  events.sort((a, b) => a.bill.localeCompare(b.bill));
  const lastPaid = events.filter((e) => e.paid).at(-1);
  if (!lastPaid || days(lastPaid.paid, today) > 60) return null;

  const byMonth = {};
  for (const e of events) (byMonth[e.bill.slice(0, 7)] ??= []).push(e.amount);
  const monthAmount = (ym) => (byMonth[ym] ? byMonth[ym].reduce((a, x) => a + x, 0) / byMonth[ym].length : null);
  // Trend: how recent bills compare with the same months a year earlier.
  const ratios = events.slice(-6).map((e) => { const prev = monthAmount(shiftMonth(e.bill.slice(0, 7), -12)); return prev ? e.amount / prev : null; }).filter(Boolean);
  const trend = ratios.length >= 3 ? clamp(median(ratios), 0.85, 1.45) : 1;
  const estimate = (ym) => {
    const lastYear = monthAmount(shiftMonth(ym, -12));
    const years = [lastYear, monthAmount(shiftMonth(ym, -24))].filter((x) => x != null);
    if (!years.length) { const recent = events.slice(-3); return cents(recent.reduce((a, e) => a + e.amount, 0) / recent.length); }
    const average = years.reduce((a, x) => a + x, 0) / years.length;
    // Mostly last year's bill for the same month, steadied by the year before.
    return cents(trend * (lastYear != null ? 0.75 * lastYear + 0.25 * average : average));
  };

  // The next four payments: bills already issued but unpaid first (exact),
  // then one estimate per month after that.
  const schedule = events.filter((e) => !e.paid && e.bill > lastPaid.bill && days(e.bill, today) <= 60)
    .map((e) => ({ date: [e.due || addDays(e.bill, lag), today].sort().at(-1), amount: e.amount, known: true, billed: e.bill }));
  const latest = events.at(-1);
  // The bill's own day, on each month's last day when that month is shorter (a bill on the 31st stays at month's end).
  const billDay = Number(latest.bill.slice(8));
  for (let n = 1; schedule.length < 4 && n < 18; n++) {
    const ym = shiftMonth(latest.bill.slice(0, 7), n);
    const date = addDays(onDay(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, billDay), lag);
    if (date >= today) schedule.push({ date, amount: estimate(ym), known: false, billed: null });
  }
  const [first, ...later] = schedule;
  return {
    id: `found:${merchant}:history`, source: 'found', name: merchant, merchant, amount: first.amount, next: first.date,
    day: Number(first.date.slice(8)), category_id: lastPaid.category_id ?? payments.at(-1).category_id, count: events.length,
    account_type: payments.at(-1).account_type,
    last: lastPaid.paid, variable: !first.known, known: first.known, billed: first.billed, seasonal: true, forecast: later, previous: null,
  };
}

function isMonthly(items) {
  if (items.length < 2) return false;
  const gaps = items.slice(1).map((r, i) => days(items[i].date, r.date));
  return median(gaps) >= 26 && median(gaps) <= 34 && gaps.filter((d) => d >= 24 && d <= 38).length / gaps.length >= 0.8;
}

/**
 * Monthly series inside a merchant's charges: start from a charge, then keep
 * taking the charge closest to a month later for the same amount. Needs three
 * in a row, and skips everyday shopping, where monthly spacing is coincidence.
 */
function monthlyChains(items) {
  if (items.some((r) => EVERYDAY.has(r.category))) return [];
  const free = new Set(items.map((_, i) => i));
  const chains = [];
  for (let i = 0; i < items.length; i++) {
    if (!free.has(i)) continue;
    const chain = [i];
    for (;;) {
      const from = items[chain.at(-1)];
      let best = -1, bestMiss = Infinity;
      for (const k of free) {
        if (k <= chain.at(-1) || chain.includes(k)) continue;
        const gap = days(from.date, items[k].date);
        if (gap < 26 || gap > 35 || !close(items[k].amount, from.amount, 0.03)) continue;
        if (Math.abs(gap - 30.4) < bestMiss) { best = k; bestMiss = Math.abs(gap - 30.4); }
      }
      if (best < 0) break;
      chain.push(best);
    }
    if (chain.length >= 3) { for (const k of chain) free.delete(k); chains.push(chain.map((k) => items[k])); }
  }
  return chains;
}

/**
 * kind 'expense' finds bills. kind 'transfer' finds regular payments out of
 * checking that aren't spending, such as a card's automatic payment.
 */
function detect(kind = 'expense', skip = []) {
  const transfers = kind === 'transfer';
  const since = iso(new Date(Date.now() - 400 * DAY));
  const rows = db.prepare(`
    SELECT t.merchant, -t.amount amount, t.date, t.category_id, c.fixed, c.name category, a.type account_type
    FROM transactions t JOIN categories c ON c.id = t.category_id JOIN accounts a ON a.id = t.account_id
    WHERE c.kind = ? AND t.amount < 0 AND t.date >= ? ${transfers ? "AND a.type = 'checking' AND COALESCE(a.off_budget, 0) = 0" : ''}${skip.length ? ` AND t.category_id NOT IN (${skip.map(Number).join(',')})` : ''} ORDER BY t.date`).all(kind, since);
  const byMerchant = new Map();
  for (const r of rows) (byMerchant.get(r.merchant) ?? byMerchant.set(r.merchant, []).get(r.merchant)).push(r);

  const today = iso(new Date());
  const history = new Map();
  for (const h of db.prepare('SELECT merchant, bill_date, amount, due_date FROM bill_history ORDER BY bill_date').all()) (history.get(h.merchant) ?? history.set(h.merchant, []).get(h.merchant)).push(h);
  const found = [];
  for (const [merchant, list] of byMerchant) {
    if (!transfers && history.has(merchant)) {
      const bill = fromHistory(merchant, list, history.get(merchant), today);
      if (bill) found.push(bill);
      continue;
    }
    // One merchant can bill twice a month for different things (two phone
    // lines, say), so split its charges into groups of similar amounts first.
    const groups = [];
    for (const r of [...list].sort((a, b) => a.amount - b.amount)) {
      const g = groups.at(-1);
      if (g && close(r.amount, g.mean, 0.3)) { g.items.push(r); g.mean = g.items.reduce((a, x) => a + x.amount, 0) / g.items.length; }
      else groups.push({ items: [r], mean: r.amount });
    }
    for (const g of groups) {
      const sorted = g.items.sort((a, b) => a.date.localeCompare(b.date));
      // Usually the whole group is one monthly series. When it isn't, the
      // merchant may be charging more than once a month (two subscriptions at
      // the same price, or a subscription plus one-off purchases), so look for
      // monthly series hiding inside it.
      for (const items of isMonthly(sorted) ? [sorted] : transfers ? [] : monthlyChains(sorted)) {
      if (items.length < (transfers ? 3 : 2)) continue;
      const gaps = items.slice(1).map((r, i) => days(items[i].date, r.date));
      const monthly = gaps.filter((d) => d >= 24 && d <= 38).length;
      const last = items.at(-1), prev = items.at(-2);
      if (median(gaps) < 26 || median(gaps) > 34 || monthly / gaps.length < 0.8) continue;
      // Two charges is thin evidence: skip everyday shopping categories, and
      // require near-identical amounts unless it's a bill-type category.
      if (items.length === 2 && (EVERYDAY.has(last.category) || (!last.fixed && !close(last.amount, prev.amount, 0.1)))) continue;
      // A bill that hasn't come round in 45 days has probably been canceled.
      if (days(last.date, today) > 45) continue;
      const amounts = items.map((r) => r.amount);
      // A price change: every earlier charge matched, and only the latest differs.
      const stepped = items.length >= 3 && !close(last.amount, prev.amount, 0.05) && amounts.slice(0, -1).every((a) => close(a, prev.amount, 0.05));
      const variable = !stepped && !amounts.every((a) => close(a, last.amount, 0.05));
      const recent = amounts.slice(-3);
      found.push({
        id: `found:${merchant}:${Math.round(g.mean)}:${last.date.slice(8)}`, source: 'found', name: merchant, merchant,
        amount: Math.round((variable ? recent.reduce((a, x) => a + x, 0) / recent.length : last.amount) * 100) / 100,
        day: Number(last.date.slice(8)), category_id: last.category_id, count: items.length, last: last.date, variable,
        account_type: last.account_type,
        previous: stepped ? prev.amount : null,
      });
      }
    }
  }
  return found;
}

/** Every date a bill on its own rhythm falls due, from `from` to `to` inclusive. Empty for an ordinary bill. */
export function occurrences(r, from, to) {
  if (!r.every_unit || !/^\d{4}-\d{2}-\d{2}$/.test(r.anchor || '')) return [];
  const n = Math.max(1, Math.round(r.every_n) || 1), out = [];
  if (r.every_unit === 'week') {
    const step = 7 * n;
    for (let k = Math.ceil(days(r.anchor, from) / step); out.length < 60; k++) {
      const d = addDays(r.anchor, k * step);
      if (d > to) break;
      if (d >= from) out.push(d);
    }
    return out;
  }
  const [ay, am, ad] = r.anchor.split('-').map(Number);
  // The same day of the month each time; a 31st falls on the last day of a shorter month.
  const at = (k) => iso(new Date(ay, am - 1 + k * n, Math.min(ad, new Date(ay, am + k * n, 0).getDate())));
  const [fy, fm] = from.split('-').map(Number);
  for (let k = Math.floor(((fy - ay) * 12 + (fm - am)) / n) - 1; out.length < 60; k++) {
    const d = at(k);
    if (d > to) break;
    if (d >= from) out.push(d);
  }
  return out;
}
const rhythmText = (r) => { const n = Math.max(1, r.every_n || 1); return n === 1 ? `every ${r.every_unit}` : `every ${n} ${r.every_unit}s`; };
/** What a bill comes to in an average month, whatever its rhythm. */
export const perMonth = (r) => (r.every_unit === 'week' ? (r.amount * (365.25 / 7 / 12)) / Math.max(1, r.every_n || 1)
  : r.every_unit === 'month' ? r.amount / Math.max(1, r.every_n || 1) : r.month ? r.amount / 12 : r.amount);
/** The days of one month a bill falls on, with its amount each time: none for a yearly bill out of its month. */
export function inMonth(r, y, mo) {
  if (r.every_unit) return occurrences(r, iso(new Date(y, mo - 1, 1)), iso(new Date(y, mo, 0))).map((d) => ({ day: Number(d.slice(8)), amount: r.amount }));
  // A day past the month's end (the 31st in February) falls on its last day, as the forecast puts it.
  return !r.month || r.month === mo ? [{ day: Math.min(r.day, new Date(y, mo, 0).getDate()), amount: r.amount }] : [];
}

// How many days before its usual day a payment can come and still be that month's (2026-12-08: the mortgage left the
// bank on the 7th, ahead of its day, and the forecast still took it out again on the day).
const EARLY = 20;
// How many days after its day a payment still counts as that day's, and how long an unpaid bill shows as due today.
const LATE = 7;

/** The next date a monthly item falls due: its own date if known, else its usual day. */
export function nextDue(r, today = iso(new Date())) {
  if (r.next) return r.next;
  const [y, m] = today.split('-').map(Number);
  // Each occurrence owns the days from EARLY before its day to LATE after it (2026-12-12).
  // The windows never overlap (20 + 7 is less than the shortest month), so a payment belongs to exactly one occurrence
  // and placing it never needs to know whether the one before was paid. A day-1 bill paid on Mar 25 is April's: before,
  // only this month's day was asked about, so April's was taken out again on Apr 1 (audit packet B).
  const paid = (due) => !!r.last && r.last <= today && r.last >= addDays(due, -EARLY) && r.last <= addDays(due, LATE);
  if (r.month) {
    const thisYear = onDay(y, r.month - 1, r.day), nextYear = onDay(y + 1, r.month - 1, r.day);
    if (thisYear >= today && !paid(thisYear)) return thisYear;
    return paid(nextYear) ? onDay(y + 2, r.month - 1, r.day) : nextYear;
  }
  const thisMonth = onDay(y, m - 1, r.day), nextMonth = onDay(y, m, r.day);
  if (thisMonth >= today) return paid(thisMonth) ? nextMonth : thisMonth;
  // Its day passed within the last LATE days and this month's payment hasn't shown up (weekends and bank delays):
  // it is still on its way, so it's due now, not next month. Only for a bill whose payments Ledger has seen.
  const daysLate = Math.round((Date.parse(`${today}T12:00:00`) - Date.parse(`${thisMonth}T12:00:00`)) / DAY);
  if (r.last && !paid(thisMonth) && daysLate <= LATE) return today;
  return paid(nextMonth) ? onDay(y, m + 1, r.day) : nextMonth;
}

/** Regular payments out of checking that aren't bills, such as card autopay. */
export function getRegularTransfers() {
  return detect('transfer');
}

// A pay link for a bill (2026-11-27: a way to get to the right website without hunting for it).
// Ledger never pays anything: this is only the address of the company's own payment page, typed in by the
// household, opened in a new tab. Kept by the bill's name (as shown), so it works for bills found in
// transactions and bills added by hand alike. https only.
db.exec('CREATE TABLE IF NOT EXISTS bill_links (name TEXT PRIMARY KEY, url TEXT NOT NULL)');
// The account a bill is usually paid from, when it isn't checking (2026-11-29: checking stays the
// standard, and paying from another account can be made the standard for that bill). Keyed like the pay link.
db.exec('CREATE TABLE IF NOT EXISTS bill_pay_from (name TEXT PRIMARY KEY, account_id INTEGER NOT NULL)');
/** An account a bill can be recorded as paid from: checking, savings or a credit card. */
export const payFromAccount = (id) => db.prepare("SELECT id, name, type, manual FROM accounts WHERE id = ? AND type IN ('checking', 'savings', 'credit')").get(Number(id) || 0);
const linkKey = (name) => String(name || '').trim().toLowerCase();
export function cleanPayLink(text) {
  let t = String(text || '').trim();
  if (!t) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = `https://${t}`;
  let u; try { u = new URL(t); } catch { return null; }
  if (u.protocol !== 'https:' || !u.hostname.includes('.') || u.username || u.password || t.length > 400) return null;
  return u.href;
}
/** Carries a bill's pay link to its new name when the bill is renamed. */
export function movePayLink(from, to) {
  const a = linkKey(from), b = linkKey(to);
  if (!a || !b || a === b) return;
  const row = db.prepare('SELECT url FROM bill_links WHERE name = ?').get(a);
  if (!row) return;
  db.prepare('DELETE FROM bill_links WHERE name = ?').run(a);
  db.prepare('INSERT OR REPLACE INTO bill_links (name, url) VALUES (?, ?)').run(b, row.url);
  const paidFrom = db.prepare('SELECT account_id FROM bill_pay_from WHERE name = ?').get(a);
  if (paidFrom) { db.prepare('DELETE FROM bill_pay_from WHERE name = ?').run(a); db.prepare('INSERT OR REPLACE INTO bill_pay_from (name, account_id) VALUES (?, ?)').run(b, paidFrom.account_id); }
}

/** The bills as an AI may see them: found bills worked out from purchases outside `skip` (the private categories) only,
 *  so a found bill's amount and earlier price never come from a private purchase (server/ai.js billsForAI). */
export function getRecurringsWithout(skip) {
  const ids = [...skip].map(Number).sort((a, b) => a - b);
  return structuredClone(once('recurrings-without', () => findRecurrings(ids), `${iso(new Date())}|${ids.join(',')}`));
}

export function getRecurrings() {
  // Finding bills in the transactions is the slow part and depends only on the data and the day: once per change.
  return structuredClone(once('recurrings', findRecurrings, iso(new Date())));
}
// Until 2026-12-08 the forecast could miss that a bill had been paid: an auto-drafted mortgage cleared the bank
// days before its usual day and was still taken out of the forecast on the day, putting checking below zero (a bill
// should leave the forecast once it clears the bank, even if the household doesn't mark it). A bill added by
// hand had no link to the bank at all, and a bill found in the transactions lost track of a payment that came early (too
// soon after the last to look monthly) or under a slightly different name. So every bill's latest payment is looked for
// here, among charges in the last 45 days:
//   - the shop shares a word with the bill's name that is DISTINCTIVE in this household's data (it is in the names of
//     at most three different shops over the past year, so a town or a word like "first" doesn't count), within a
//     quarter of the bill's amount with two such words, a tenth with one;
//   - or it is in the bill's own category (not everyday shopping, where that would be chance) within 2 % of it;
//   - or, for a bill of $100 or more whose amount isn't a round multiple of $5, the exact amount to the cent under any
//     name (spending, not a transfer): a round-figure withdrawal or gift card can't pay a bill of the same figure this way.
// Wrongly taking a bill as paid makes "Left before payday" too high, the one way the forecast must never be wrong
// so each match is shown on the bill ("Paid Dec 3, Shop" and its amount) with "That
// wasn't it", which keeps that charge from paying that bill for good (table bill_unpaired).
// Each charge pays one bill at most. nextDue reads `last`: a payment in the EARLY days before the usual day is that day's.
const PLAIN = new Set(['bill', 'bills', 'payment', 'payments', 'pay', 'monthly', 'the', 'and', 'for', 'auto', 'autopay', 'account', 'service', 'services', 'company', 'inc', 'llc', 'online', 'ach', 'debit', 'pos', 'purchase']);
const wordsOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w.length >= 3 && !PLAIN.has(w));
const DISTINCT_SHOPS = 3;
/** How many different shops' names each word is in, over the past year. */
function shopsPerWord(today) {
  const count = new Map();
  for (const { m } of db.prepare('SELECT DISTINCT lower(trim(merchant)) m FROM transactions WHERE date >= ? AND date <= ?').all(addDays(today, -365), today)) {
    for (const w of new Set(wordsOf(m))) count.set(w, (count.get(w) || 0) + 1);
  }
  return count;
}
/** A round amount ($200.00, $1,250.00) is too common to identify a payment by itself. */
const roundAmount = (n) => Math.round(n * 100) % 500 === 0;
/** Whether a charge ({ id, merchant, amount as a positive number, category_id, kind }) can be a payment of a bill
 *  ({ name, amount, category_id }), by the rules above; worked out once for many questions. The forecast asks the same
 *  of a purchase still pending at the bank (server/cashflow.js), so a bill is taken as already gone by name, its own
 *  category or an exact unusual amount, never by a similar amount alone (audit packet A, point 3). */
export function billMatcher(today = iso(new Date())) {
  const everyday = new Set(db.prepare('SELECT id, name FROM categories').all().filter((c) => EVERYDAY.has(c.name)).map((c) => c.id));
  const shops = shopsPerWord(today);
  const distinctive = (w) => (shops.get(w) || 0) <= DISTINCT_SHOPS;
  const notIt = new Set(db.prepare('SELECT tx_id, name FROM bill_unpaired').all().map((u) => `${u.tx_id}|${u.name}`));
  const billWords = new Map();
  /** The number of distinctive words shared, or -1 when this charge can't pay this bill. */
  return (r, t) => {
    if (!(r.amount > 0) || notIt.has(`${t.id}|${linkKey(r.name)}`)) return -1;
    if (!billWords.has(r.name)) billWords.set(r.name, wordsOf(r.name).filter(distinctive));
    const tw = t.words || wordsOf(t.merchant);
    const shared = billWords.get(r.name).filter((w) => tw.includes(w)).length;
    if ((shared >= 2 && close(t.amount, r.amount, 0.25)) || (shared === 1 && close(t.amount, r.amount, 0.1))
      || (t.category_id === r.category_id && !everyday.has(r.category_id) && Math.abs(t.amount - r.amount) <= Math.max(1, r.amount * 0.02))
      // An exact unusual amount, but never a charge filed under everyday spending: a dinner that happens to cost what
      // the power bill does is a dinner. An auto-draft under another name, filed under bills
      // or not yet filed, is still matched.
      || (r.amount >= 100 && !roundAmount(r.amount) && Math.abs(t.amount - r.amount) < 0.005 && t.kind === 'expense' && !everyday.has(t.category_id))) return shared;
    return -1;
  };
}
function latestPayments(bills, today) {
  const charges = db.prepare(`
    SELECT t.id, t.date, t.merchant, -t.amount amount, t.category_id, c.kind FROM transactions t JOIN accounts a ON a.id = t.account_id
    LEFT JOIN categories c ON c.id = t.category_id
    WHERE t.amount < 0 AND t.date >= ? AND t.date <= ? AND a.type IN ('checking', 'savings', 'credit') ORDER BY t.date DESC, t.id DESC`)
    .all(addDays(today, -45), today).map((t) => ({ ...t, words: wordsOf(t.merchant) }));
  const pays = billMatcher(today);
  // Every possible pairing, best first: the later charge (a bill's latest payment is the one that says whether it's
  // paid), then more of the bill's words in the shop's name, then the closer amount. Taken in that order, each bill and each charge once, so "Streaming one" gets the charge that names it
  // and a bill isn't paid by another bill's payment.
  const pairs = [];
  bills.forEach((r, bi) => {
    if (r.every_unit || r.next || !(r.amount > 0)) return;
    for (const t of charges) {
      const shared = pays(r, t);
      if (shared >= 0) pairs.push({ bi, t, shared, off: Math.abs(t.amount - r.amount) / r.amount });
    }
  });
  pairs.sort((a, b) => b.t.date.localeCompare(a.t.date) || b.shared - a.shared || a.off - b.off || b.t.id - a.t.id);
  const paid = new Set(), used = new Set();
  for (const { bi, t } of pairs) {
    if (paid.has(bi) || used.has(t.id)) continue;
    paid.add(bi); used.add(t.id);
    // The charge that paid it, so the forecast doesn't take the same charge as a payment of the next occurrence too.
    bills[bi].paid_tx = t.id;
    const was = bills[bi].last;
    if (!was || t.date > was) {
      bills[bi].last = t.date;
      // Shown on the bill (with "That wasn't it") only when this match changes when the forecast takes the bill out:
      // last month's payment on its usual day changes nothing and would only invite a wrong click.
      if (nextDue(bills[bi], today) !== nextDue({ ...bills[bi], last: was }, today)) {
        bills[bi].paid_by = { id: t.id, date: t.date, merchant: t.merchant, amount: Math.round(t.amount * 100) / 100 };
      }
    }
  }
  return bills;
}
/** "That wasn't it": this charge never pays this bill again. */
export function notPaidBy(name, txId) {
  const key = linkKey(name), id = Number(txId);
  if (!key || key.length > 120 || !Number.isInteger(id) || id <= 0) return { error: "That can't be changed." };
  if (!db.prepare('SELECT 1 FROM transactions WHERE id = ?').get(id)) return { error: 'That charge is no longer in Ledger.' };
  db.prepare('INSERT OR IGNORE INTO bill_unpaired (tx_id, name) VALUES (?, ?)').run(id, key);
  return { ok: true };
}
function findRecurrings(skip = []) {
  const today = iso(new Date());
  const manual = db.prepare('SELECT * FROM recurrings').all().map((r) => {
    if (!r.every_unit) return { ...r, source: 'manual', monthly: perMonth(r) };
    const next = occurrences(r, today, addDays(today, 800))[0] || r.anchor;
    return { ...r, source: 'manual', next, day: Number(next.slice(8)), rhythm: rhythmText(r), monthly: perMonth(r) };
  });
  const ignores = db.prepare('SELECT merchant, amount FROM recurring_ignores').all();
  const names = new Set(manual.map((r) => r.name.toLowerCase()));
  const found = detect('expense', skip).filter((r) => !names.has(r.name.toLowerCase()) && !ignores.some((i) => i.merchant === r.merchant && close(r.amount, i.amount, 0.3)));
  const links = new Map(db.prepare('SELECT name, url FROM bill_links').all().map((l) => [l.name, l.url]));
  // Amounts the household said will change from a day (server/changes.js), shown on the bill and used by the forecast.
  const ahead = changesOf('bill');
  const froms = new Map(db.prepare('SELECT f.name, f.account_id FROM bill_pay_from f JOIN accounts a ON a.id = f.account_id').all().map((f) => [f.name, f.account_id]));
  return latestPayments([...manual, ...found], today).map((r) => (links.has(linkKey(r.name)) ? { ...r, pay_url: links.get(linkKey(r.name)) } : r))
    .map((r) => (froms.has(linkKey(r.name)) ? { ...r, pay_from: froms.get(linkKey(r.name)) } : r))
    .map((r) => (ahead.has(billRef(r.name)) ? { ...r, changes: ahead.get(billRef(r.name)) } : r));
}

// "How often" from the form: '' for monthly or yearly, or 'week:2', 'month:3' with the next due date.
function rhythmOf(body, was) {
  if (body?.every === undefined) return was ? { n: was.every_n, unit: was.every_unit, anchor: was.anchor } : { n: null, unit: null, anchor: null };
  const m = /^(week|month):(\d{1,2})$/.exec(String(body.every || ''));
  if (!m) return { n: null, unit: null, anchor: null };
  const anchor = String(body.anchor || '');
  if (!realDate(anchor)) return { error: 'Choose the next date it is due.' };
  const n = Number(m[2]);
  if (!(n >= 1 && n <= 26)) return { error: 'Choose how often it comes round.' };
  return { n, unit: m[1], anchor };
}

/** Adds a bill by hand: the checks and the insert behind "Add a bill" (and the CFO's proposal to add one).
 *  Returns { error } with a plain message, or { ok: true }. `check: true` only checks. */
export function addBill(body, { check = false } = {}) {
  const name = String(body?.name || '').trim().slice(0, 80);
  const amount = Number(body?.amount);
  const every = rhythmOf(body);
  if (every.error) return { error: every.error };
  const day = every.unit ? Number(every.anchor.slice(8)) : Math.round(Number(body?.day));
  if (!name) return { error: 'Enter a name for the bill.' };
  if (!(amount > 0)) return { error: 'Enter an amount above 0.' };
  if (!(day >= 1 && day <= 31)) return { error: 'Enter the day of the month it is due, from 1 to 31.' };
  if (!db.prepare("SELECT 1 FROM categories WHERE id = ? AND kind = 'expense'").get(Number(body?.category_id))) return { error: 'Choose a category.' };
  const month = !every.unit && body?.month ? Math.round(Number(body.month)) : null;
  if (month != null && !(month >= 1 && month <= 12)) return { error: 'Choose the month it renews.' };
  if (!check) db.prepare('INSERT INTO recurrings (name, amount, day, category_id, month, every_n, every_unit, anchor) VALUES (?,?,?,?,?,?,?,?)').run(name, amount, day, Number(body.category_id), month, every.n, every.unit, every.anchor);
  return { ok: true };
}

export function installRecurring(app) {
  app.post('/api/bills/not-paid', (req, res) => {
    const r = notPaidBy(req.body?.name, req.body?.tx_id);
    res.status(r.error ? 400 : 200).json(r);
  });
  app.put('/api/bills/link', (req, res) => {
    const name = linkKey(req.body?.name);
    if (!name || name.length > 120) return res.status(400).json({ error: "That bill can't be given a link." });
    const url = cleanPayLink(req.body?.url);
    if (url === null) return res.status(400).json({ error: 'Enter the web address of the page where you pay it, starting with https://.' });
    if (!url) db.prepare('DELETE FROM bill_links WHERE name = ?').run(name);
    else db.prepare('INSERT OR REPLACE INTO bill_links (name, url) VALUES (?, ?)').run(name, url);
    res.json({ ok: true, url });
  });
  // The account a bill is usually paid from. Nothing (or 0) puts it back to checking.
  app.put('/api/bills/pay-from', (req, res) => {
    const name = linkKey(req.body?.name);
    if (!name || name.length > 120) return res.status(400).json({ error: "That bill can't be given an account." });
    if (!Number(req.body?.account_id)) { db.prepare('DELETE FROM bill_pay_from WHERE name = ?').run(name); return res.json({ ok: true, account_id: null }); }
    const account = payFromAccount(req.body.account_id);
    if (!account) return res.status(400).json({ error: 'Choose a checking, savings or card account.' });
    db.prepare('INSERT OR REPLACE INTO bill_pay_from (name, account_id) VALUES (?, ?)').run(name, account.id);
    res.json({ ok: true, account_id: account.id });
  });
  app.post('/api/recurrings', (req, res) => {
    const r = addBill(req.body);
    if (r.error) return res.status(400).json({ error: r.error });
    res.json({ ok: true });
  });
  // Change a bill you added by hand: its name, amount, day, how often and category.
  app.patch('/api/recurrings/:id', (req, res) => {
    const r = db.prepare('SELECT * FROM recurrings WHERE id = ?').get(Number(req.params.id));
    if (!r) return res.status(404).json({ error: "That bill isn't one you added by hand." });
    const name = String(req.body?.name ?? r.name).trim().slice(0, 80);
    const amount = Number(req.body?.amount ?? r.amount);
    const every = rhythmOf(req.body, r);
    if (every.error) return res.status(400).json({ error: every.error });
    const day = every.unit ? Number(every.anchor.slice(8)) : Math.round(Number(req.body?.day ?? r.day));
    const category = Number(req.body?.category_id ?? r.category_id);
    const month = every.unit ? null : req.body?.month === undefined ? r.month : req.body.month ? Math.round(Number(req.body.month)) : null;
    if (!name) return res.status(400).json({ error: 'Enter a name for the bill.' });
    if (!(amount > 0)) return res.status(400).json({ error: 'Enter an amount above 0.' });
    if (!(day >= 1 && day <= 31)) return res.status(400).json({ error: 'Enter the day of the month it is due, from 1 to 31.' });
    if (!db.prepare("SELECT 1 FROM categories WHERE id = ? AND kind = 'expense'").get(category)) return res.status(400).json({ error: 'Choose a category.' });
    if (month != null && !(month >= 1 && month <= 12)) return res.status(400).json({ error: 'Choose the month it renews.' });
    db.prepare('UPDATE recurrings SET name = ?, amount = ?, day = ?, category_id = ?, month = ?, every_n = ?, every_unit = ?, anchor = ? WHERE id = ?').run(name, amount, day, category, month, every.n, every.unit, every.anchor, r.id);
    res.json({ ok: true });
  });

  app.delete('/api/recurrings/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM recurrings WHERE id = ?').get(Number(req.params.id));
    db.prepare('DELETE FROM recurrings WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true, ...(row ? { undo: keepForUndo(row.name, [{ table: 'recurrings', row }]), label: row.name } : {}) });
  });
  // "Not a bill": hide a detected charge from the list.
  app.post('/api/recurrings/ignore', (req, res) => {
    const merchant = String(req.body?.merchant || ''), amount = Number(req.body?.amount);
    if (!merchant || !(amount > 0)) return res.status(400).json({ error: 'Nothing to hide.' });
    db.prepare('INSERT INTO recurring_ignores (merchant, amount) VALUES (?, ?)').run(merchant, amount);
    res.json({ ok: true });
  });
  app.get('/api/recurrings/ignored', (_req, res) => res.json(db.prepare('SELECT * FROM recurring_ignores ORDER BY merchant').all()));
  app.delete('/api/recurrings/ignore/:id', (req, res) => {
    db.prepare('DELETE FROM recurring_ignores WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });
}
