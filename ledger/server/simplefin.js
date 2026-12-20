// SimpleFIN Bridge sync: read-only balances and transactions from your banks.
// Protocol: https://www.simplefin.org/protocol.html
import { seal, secret, unopenable } from './secrets.js';
import { loanFor, paymentName, nameLoanPayments } from './loans.js';
import { applyNames } from './names.js';
import { db, iso, getSetting, setSetting, ledgerMark, stillSame } from './db.js';
import { saveHoldings } from './holdings.js';
import { markChanged, bankHeld } from './localmark.js';
import { findWaiting, settle, distinctWords, shareDistinct } from './waiting.js';
import { gigCategoryFor } from './gig.js';
import { depositCategoryId, looksLikePay } from './deposits.js';
import { guardedRequest } from './safefetch.js';
import { fail } from './i18n.js';


// Every time the bank's own time on an account's figures moves, it is written down here, so the app
// can learn how often the feed really goes back to the bank (SimpleFIN says about once a day).
db.exec('CREATE TABLE IF NOT EXISTS bank_reads (account_id INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (account_id, at))');
db.exec('INSERT OR IGNORE INTO bank_reads (account_id, at) SELECT id, balance_at FROM accounts WHERE balance_at IS NOT NULL');

const HOUR = 3600000;
/**
 * When the feed should next have newer figures from the bank for checking: the bank's time on the
 * current figures plus the usual gap between its updates (24 hours until four updates have been
 * seen, then the middle one of the recent gaps, kept between 6 and 48 hours). An estimate: the
 * service doesn't publish its timetable.
 */
export function bankUpdateExpected() {
  const acct = db.prepare("SELECT id, balance_at FROM accounts WHERE type = 'checking' AND balance_at IS NOT NULL ORDER BY manual, id LIMIT 1").get();
  if (!acct) return null;
  const seen = db.prepare('SELECT at FROM bank_reads WHERE account_id = ? ORDER BY at DESC LIMIT 9').all(acct.id).map((r) => r.at);
  const gaps = seen.slice(0, -1).map((at, i) => at - seen[i + 1]).sort((a, b) => a - b);
  const gap = gaps.length >= 3 ? Math.min(48 * HOUR, Math.max(6 * HOUR, gaps[Math.floor(gaps.length / 2)])) : 24 * HOUR;
  return { asOf: acct.balance_at, expected: acct.balance_at + gap, learned: gaps.length >= 3 };
}

/** When the app will next read the feed by itself: every four hours, and every three once new figures from the bank are due. */
export function nextReadAt() {
  const last = (Number(getSetting('simplefin_last_sync')) || 0) * 1000;
  if (!connected()) return null;
  // Nothing read yet, but a reading was tried and failed (a token taken while a bank still wanted signing in to,
  // 2026-12-06): the next is three hours after that try, not at every five-minute look, which used up the day's
  // automatic checks in about forty minutes.
  if (!last) { const tried = (Number(getSetting('simplefin_last_try')) || 0) * 1000; return tried ? tried + 3 * HOUR : null; }
  // While SimpleFIN says a bank wants signing in to again, look hourly: the household fixes that over at
  // SimpleFIN, and the notice here should clear soon after, not up to four hours later.
  let waiting = false;
  try { waiting = (JSON.parse(getSetting('simplefin_last_result', 'null'))?.messages || []).some((m) => /may need attention/i.test(m)); } catch { /* no result yet */ }
  // Every three hours, not hourly (2026-12-05): two Ledgers on one SimpleFIN access, each asking hourly once
  // figures looked late, can go past SimpleFIN's 24 requests a day, and late figures made them ask more.
  if (waiting) return last + 3 * HOUR;
  const due = bankUpdateExpected()?.expected;
  return due ? Math.min(last + 4 * HOUR, Math.max(last + 3 * HOUR, due + 10 * 60000)) : last + 4 * HOUR;
}

const DAY = 86400;
const WINDOW_DAYS = 44; // SimpleFIN recommends at most 45 days per request
const FIRST_SYNC_WINDOWS = 8; // about a year of history on the first sync

db.exec('CREATE TABLE IF NOT EXISTS file_rows (id TEXT PRIMARY KEY, tx_id INTEGER)');   // see server/importer.js

// Connected when anything is stored, even a value this Ledger can't open: the update then fails with a sentence that
// says so, rather than the copy looking as if it never had a bank.
export const connected = () => getSetting('simplefin_access') !== '';
export const CANT_OPEN = "This Ledger can't open its saved bank connection. Reconnect at SimpleFIN.";

// Both requests to SimpleFIN follow no redirect (what is sent carries the account's secret, and an answer sent
// elsewhere is refused), and read the answer in pieces, stopping past a size no bank's year of history reaches. On a
// copy someone else hosts, the address is also held to server/safefetch.js's rules, so a made-up setup token can't
// point the host at its own network. "manual" rather than "error": the phone's network bridge honors "manual" only.
const CLAIM_MOST = 64 * 1024, ACCOUNTS_MOST = 64 * 1024 * 1024;
const TOO_BIG = 'SimpleFIN sent more than Ledger can read. Try again later.';
async function ask(url, { method = 'GET', headers = {}, most }) {
  if (process.env.LEDGER_SETUP_CODE) {
    let r;
    try { r = await guardedRequest(new URL(url), { method, headers, most, timeout: 60000 }); } catch (e) {
      if (e.tooLarge) throw new Error(TOO_BIG);
      if (e.refused) throw new Error("That doesn't look like a SimpleFIN setup token. Copy the whole token and try again.");
      throw new Error("Ledger couldn't reach SimpleFIN. Try again later.");
    }
    if (r.location) throw new Error('SimpleFIN sent Ledger somewhere else. Try again later.');
    return { status: r.status, ok: r.status >= 200 && r.status < 300, text: r.body.toString('utf8') };
  }
  const res = await fetch(url, { method, headers, redirect: 'manual' });
  if (res.status >= 300 && res.status < 400) { try { await res.body?.cancel(); } catch { /* nothing to drop */ } throw new Error('SimpleFIN sent Ledger somewhere else. Try again later.'); }
  return { status: res.status, ok: res.ok, text: await readCapped(res, most) };
}
export async function readCapped(res, most) {   // exported for tests/simplefin.test.mjs
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > most) { try { await reader.cancel(); } catch { /* already closed */ } throw new Error(TOO_BIG); }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

/** Trade the one-time setup token for a private access link. */
export async function connect(setupToken, same = ledgerMark()) {
  let claimUrl;
  try {
    claimUrl = new URL(Buffer.from(String(setupToken).trim(), 'base64').toString('utf8'));
  } catch {
    throw new Error("That doesn't look like a SimpleFIN setup token. Copy the whole token and try again.");
  }
  if (claimUrl.protocol !== 'https:') throw new Error("That doesn't look like a SimpleFIN setup token. Copy the whole token and try again.");
  // Never follow a redirect here: the reply to this one request is the secret.
  const res = await ask(claimUrl.href, { method: 'POST', headers: { 'Content-Length': '0' }, most: CLAIM_MOST });
  // The access it hands back belongs to the Ledger it was asked for (server/db.js, ledgerMark).
  stillSame(same);
  if (res.status === 403) throw new Error('That token has already been used or has expired. Create a new one in SimpleFIN and paste it here.');
  if (!res.ok) throw fail("SimpleFIN didn't accept the token (status {status}). Create a new one and try again.", { status: res.status });
  const access = res.text.trim();
  let url;
  try { url = new URL(access); } catch { url = null; }
  if (!url || url.protocol !== 'https:' || !url.username) throw new Error('SimpleFIN returned an unexpected reply. Create a new token and try again.');
  setSetting('simplefin_access', seal('simplefin_access', access));
  setSetting('simplefin_last_sync', '');
  setSetting('simplefin_last_try', '');
}

export function disconnect() {
  setSetting('simplefin_access', '');
}

// How often SimpleFIN is asked (added 2026-12-05). Its developer guide asks apps to make "24 requests or fewer per
// day", warns past that, and then disables the access token. Two Ledgers can share one access (a household's
// server copy and the Ledger kept in its apps), so each holds itself to half: at most 8 automatic requests a day,
// and 12 in all once "Sync now" or "Check again" are counted. The day is this copy's own. In a Ledger shared
// between devices the count travels with the data, so the devices share one allowance. Connecting a bank is
// never refused (its first sync reads a year, several requests) but it counts.
export const AUTO_A_DAY = 8, ALL_A_DAY = 12;
export function asks() {
  let a = null;
  try { a = JSON.parse(getSetting('simplefin_asks', 'null')); } catch { /* none yet */ }
  const day = iso(new Date());
  return a && a.day === day ? { day, auto: Number(a.auto) || 0, all: Number(a.all) || 0 } : { day, auto: 0, all: 0 };
}
export const mayAsk = (by) => { const a = asks(); return by === 'connect' || (a.all < ALL_A_DAY && (by !== 'auto' || a.auto < AUTO_A_DAY)); };
function noteAsk(by) {
  const a = asks();
  a.all++;
  if (by === 'auto') a.auto++;
  setSetting('simplefin_asks', JSON.stringify(a));
}
// What SimpleFIN says about requests, kept so a warning is seen rather than guessed at. Only sentences about
// limits are kept (a message naming a bank stays in the last result, as before), and never account data.
const LIMIT = /\b(limit|limits|limited|quota|too many|exceed|exceeded|throttl\w*|rate.limit\w*)\b/i;
function noteLimit(texts) {
  const said = [...new Set(texts.map((t) => String(t || '').trim()).filter((t) => t && LIMIT.test(t)))].join(' ').slice(0, 400);
  if (said) setSetting('simplefin_limit_note', JSON.stringify({ at: Date.now(), text: said }));
}
export function limitNote() {
  try { return JSON.parse(getSetting('simplefin_limit_note', 'null')); } catch { return null; }
}

async function fetchAccounts(startSec, endSec, by = 'hand', same = ledgerMark()) {
  // Never another request, nor a note of one, once another Ledger has replaced the one this reading began for.
  stillSame(same);
  noteAsk(by);
  const stored = secret('simplefin_access');
  if (!stored) throw new Error(unopenable('simplefin_access') ? CANT_OPEN : 'Not connected to SimpleFIN.');
  const access = new URL(stored);
  const auth = Buffer.from(`${decodeURIComponent(access.username)}:${decodeURIComponent(access.password)}`).toString('base64');
  const url = `${access.origin}${access.pathname.replace(/\/$/, '')}/accounts?version=2&pending=1&start-date=${startSec}&end-date=${endSec}`;
  const res = await ask(url, { headers: { Authorization: `Basic ${auth}` }, most: ACCOUNTS_MOST });
  stillSame(same);
  if (res.status === 403) throw new Error(REFUSED);
  if (res.status === 402) throw new Error('Your SimpleFIN subscription needs attention. Check your account at SimpleFIN.');
  if (!res.ok) {
    if (res.status === 429) noteLimit([`SimpleFIN answered "too many requests" (status 429). ${res.text.slice(0, 400)}`]);
    throw fail('SimpleFIN returned an error (status {status}). Try again later.', { status: res.status });
  }
  try { return JSON.parse(res.text); } catch { throw new Error('SimpleFIN returned an unexpected reply. Try again later.'); }
}

// ---- Turning bank data into our rows ---------------------------------------

export function guessType(name, balance, institution = '') {
  const n = name.toLowerCase();
  // "Auto Policy" at an insurer is a policy, not a car loan.
  if (/polic(y|ies)|insurance|premium/.test(n) || /insurance|state farm|allstate|geico|progressive|farm bureau|shelter insurance/.test(String(institution).toLowerCase())) return 'insurance';
  // A health savings account is its own type: savings set aside for medical costs, not everyday cash.
  if (/\bhsa\b|health savings|health spending/.test(n) || /\bhsa\b|healthequity|health equity|optum bank|wex health|further/.test(String(institution).toLowerCase())) return 'hsa';
  if (/mortgage|home loan/.test(n)) return 'mortgage';
  if (/auto|car loan|vehicle/.test(n)) return 'auto';
  if (/loan|student|line of credit/.test(n)) return 'loan';
  // "Rewards Checking" is a checking account: a word for where money is kept wins over "rewards" alone.
  if (/rewards/.test(n) && /check|saving|share draft|money market/.test(n) && !/card|credit|visa|mastercard|amex|discover/.test(n)) return /saving|money market/.test(n) ? 'savings' : 'checking';
  if (/card|credit|visa|mastercard|amex|discover|rewards/.test(n)) return 'credit';
  if (/401|403|ira\b|roth|brokerage|invest|retire|pension/.test(n)) return 'investment';
  if (/saving|money market|\bcd\b|certificate/.test(n)) return 'savings';
  if (/check|share draft|spending/.test(n)) return 'checking';
  return balance < 0 ? 'credit' : 'checking';
}

// Checked in order, so more specific names come first (fuel before groceries).
const KEYWORDS = [
  ['Transfer', /transfer|xfer |payment thank you|autopay|automatic payment|online payment|epayment|e-payment|credit card|store card|card payment|zelle|ach pmt|^payment$/],
  ['Income', /payroll|direct dep|salary|dir dep/],
  ['Fees and interest', /interest charge|late fee|service fee|overdraft|annual fee|finance charge/],
  ['Housing', /mortgage|\brent\b|hoa\b/],
  ['Loan payments', /capital one auto|aidvantage|nelnet|navient|mohela|student loan|loan payment|auto loan/],
  ['Gas and car', /fuel|gasoline|love'?s (?:travel|country|outs|#)|huck'?s|ntta|parkmobile|shell|exxon|chevron|casey|kum & go|murphy|uber(?! ?eats)|lyft|gas station|parking|valero|phillips 66|buc-ee|circle ?k|car ?wash|oil shop|autozone|o'reilly/],
  ['Groceries', /kroger|walmart|wal[- ]mart|huel|aldi|whole foods|trader joe|safeway|costco|sam's club|sams club|grocer|food lion|publix/],
  ['Subscriptions', /malwarebytes|netflix|spotify|hulu|disney\+|disney plus|apple\.com\/bill|^apple$|apple services|youtube|icloud|prime video|max\.com|paramount|anthropic|openai|runway|oculus|adobe|microsoft|google/],
  ['Dining out', /krispy kreme|restaurant|cafe|coffee|starbucks|mcdonald|chick-fil|doordash|grubhub|uber eats|pizza|taco|sonic|chipotle|wendy|burger|grill|diner|bakery|donut|dunkin|whataburger|papa john|wingstop|hardee|freddy|dairy queen|panda express|olive garden|roadhouse|mcalister|arby|sushi|hibachi|smoothie|deli\b|chicken|7 brew|bundt|tequila|lounge|bbq|wing|subway|kfc|popeyes|ihop|waffle/],
  ['Bills and utilities', /electric|energy|water|internet|at&t|verizon|t-mobile|cox|xfinity|entergy|utility|utilities|terminix|trash|municipal|waste/],
  ['Insurance', /insurance|geico|state farm|progressive|allstate/],
  ['Health', /pharm|\bphar\b|cvs|walgreens|clinic|dental|medical|hospital|doctor|pediatric|urgent care|vision/],
  ['Pets', /petsmart|petco|veterinar|\bvet\b|chewy/],
  ['Travel', /airline|delta air|united air|american air|southwest|hotel|airbnb|marriott|hilton/],
  ['Entertainment', /cinema|theatre|theater|amc|ticketmaster|seatgeek|steam|playstation|xbox|nintendo|roblox/],
  ['Shopping', /nike|under ?armou?r|(?:^|[^a-z])ua(?:[^a-z]|$)|amazon|target|best buy|ikea|apple store|ebay|etsy|home depot|lowe's|lowes|ulta|maurices|kohl|tj maxx|hobby lobby|five below|dollar general|dollar tree|kirkland|rack room|j crew|academy sports|harbor freight|bath & body|aliexpress|old navy|ross|marshalls/],
];

export function makeCategorizer() {
  // Built-in categories are found by the name they started with (`key`), so one that has been renamed still gets its purchases.
  const cats = db.prepare('SELECT id, name, key, kind FROM categories').all();
  const byName = Object.fromEntries(cats.map((c) => [c.key || c.name, c.id]));
  const rule = db.prepare('SELECT category_id FROM rules WHERE merchant = ?');
  return (merchant, amount, accountType) => {
    const learned = rule.get(merchant);
    if (learned) return learned.category_id;
    // Money moving in and out of investments and loans isn't spending.
    if (['investment', 'hsa', 'loan', 'auto', 'mortgage', 'insurance'].includes(accountType)) return byName.Transfer;
    // A deposit that carries one of the side gig's words is its pay (server/gig.js).
    const gigPay = gigCategoryFor(merchant, amount);
    if (gigPay) return gigPay;
    const m = merchant.toLowerCase();
    for (const [name, pattern] of KEYWORDS) {
      if (!pattern.test(m) || !byName[name]) continue;
      if (name === 'Income' && amount < 0) continue;
      return byName[name];
    }
    // Money in that nothing marks as pay is a plain deposit, not income (server/deposits.js): a gift,
    // rewards, a balance transfer, cash paid in. A deposit matching one of the household's paydays is pay.
    if (amount > 0) return accountType === 'credit' ? byName.Transfer : looksLikePay(merchant) ? byName.Income : depositCategoryId();
    return byName.Other;
  };
}

const cleanName = (s) => String(s || 'Unknown').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Unknown';

// Which connected accounts each update lists (2026-12-02: accounts removed at SimpleFIN
// stayed in Ledger for good, and a bank that came back under new ids made twins). STEP ONE ONLY: this
// records, and nothing acts on it yet. An account the feed lists has `feed_seen` set and its count of
// misses cleared; one it does not list has `feed_missed` raised and `feed_missed_since` kept from the
// first miss. A bank that only needs signing in to again is still LISTED (with old figures and a "may need
// attention" message), so it never counts as missed; and to be safe a miss is not counted for a bank
// that any message names, nor at all when the update listed no accounts.
for (const [c, t] of [['feed_seen', 'INTEGER'], ['feed_missed', 'INTEGER NOT NULL DEFAULT 0'], ['feed_missed_since', 'INTEGER']]) {
  if (!db.prepare('PRAGMA table_info(accounts)').all().some((x) => x.name === c)) db.exec(`ALTER TABLE accounts ADD COLUMN ${c} ${t}`);
}
function noteFeed(seen, messages) {
  if (!seen.size) return;
  const at = Date.now();
  const squeeze = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const said = [...messages].map(squeeze).join(' ');
  for (const a of db.prepare('SELECT id, sfin_id, institution FROM accounts WHERE sfin_id IS NOT NULL').all()) {
    if (seen.has(a.sfin_id)) db.prepare('UPDATE accounts SET feed_seen = ?, feed_missed = 0, feed_missed_since = NULL WHERE id = ?').run(at, a.id);
    else if (squeeze(a.institution) && said.includes(squeeze(a.institution))) continue;
    else db.prepare('UPDATE accounts SET feed_missed = feed_missed + 1, feed_missed_since = COALESCE(feed_missed_since, ?) WHERE id = ?').run(at, a.id);
  }
}

// What happens to an account the connection has stopped listing (2026-12-03; when connections were
// deleted at SimpleFIN their accounts stayed in Ledger, and one came back under new ids as twins).
// A bank that only needs signing in to again is still listed, so it never gets here. After LEFT_AFTER healthy
// updates in a row without it, spread over LEFT_DAYS or more:
//   - an account with nothing in it (no transactions, goals, holdings, statements or history) is removed;
//   - any other is kept, by hand, at its last balance, with everything it holds.
// Either way a line is kept for Settings, "Synced accounts". If the bank later lists an account of the same
// name at the same bank under a new id, it carries on in the account kept by hand (see `comeBack`).
const LEFT_AFTER = 4;
const LEFT_DAYS = 2;
for (const [c, t] of [['feed_left', 'INTEGER'], ['feed_back', 'INTEGER']]) {
  if (!db.prepare('PRAGMA table_info(accounts)').all().some((x) => x.name === c)) db.exec(`ALTER TABLE accounts ADD COLUMN ${c} ${t}`);
}
const HANGS_ON = ['transactions', 'goals', 'holdings', 'debt_history', 'statement_checks', 'odometer', 'bill_pay_from'];
const holdsAnything = (id) => HANGS_ON.some((t) => { try { return !!db.prepare(`SELECT 1 FROM ${t} WHERE account_id = ? LIMIT 1`).get(id); } catch { return false; /* no such table on this copy */ } });
const leftNotes = () => { try { const a = JSON.parse(getSetting('feed_left_notes', '[]')); return Array.isArray(a) ? a : []; } catch { return []; } };
function retireLeft(now = Date.now()) {
  const gone = db.prepare('SELECT id, name, institution, type, balance FROM accounts WHERE sfin_id IS NOT NULL AND feed_missed >= ? AND feed_missed_since IS NOT NULL AND feed_missed_since <= ?').all(LEFT_AFTER, now - LEFT_DAYS * DAY * 1000);
  if (!gone.length) return 0;
  const notes = leftNotes();
  for (const a of gone) {
    if (!holdsAnything(a.id)) {
      for (const t of ['balance_history', 'bank_reads', 'pending_tx']) { try { db.prepare(`DELETE FROM ${t} WHERE account_id = ?`).run(a.id); } catch { /* no such table */ } }
      db.prepare('DELETE FROM accounts WHERE id = ?').run(a.id);
      notes.unshift({ name: a.name, institution: a.institution, at: now, how: 'removed' });
      continue;
    }
    db.prepare('UPDATE accounts SET sfin_id = NULL, manual = 1, available = NULL, feed_missed = 0, feed_missed_since = NULL, feed_left = ? WHERE id = ?').run(now, a.id);
    // Money accounts then follow what is entered from here on, as any account kept by hand does; a loan keeps its balance.
    if (['checking', 'savings', 'credit'].includes(a.type)) {
      try { db.prepare('UPDATE accounts SET base_balance = ?, base_date = ?, base_id = (SELECT n FROM tx_seq) WHERE id = ?').run(a.balance, iso(new Date(now)), a.id); } catch { /* an older copy without a starting point */ }
    }
    notes.unshift({ id: a.id, name: a.name, institution: a.institution, at: now, how: 'hand' });
  }
  setSetting('feed_left_notes', JSON.stringify(notes.slice(0, 12)));
  return gone.length;
}
/** An account the bank lists for the first time: the one kept by hand since its connection went, if exactly one fits. */
function comeBack(name, institution, sfinId, now = Date.now()) {
  const fits = db.prepare(`SELECT id, type FROM accounts WHERE sfin_id IS NULL AND feed_left IS NOT NULL AND institution = ? AND COALESCE(NULLIF(bank_name, ''), name) = ?`).all(institution, name);
  if (fits.length !== 1) return null;
  db.prepare('UPDATE accounts SET sfin_id = ?, manual = 0, base_balance = NULL, base_date = NULL, base_id = NULL, feed_left = NULL, feed_back = ? WHERE id = ?').run(sfinId, now, fits[0].id);
  setSetting('feed_left_notes', JSON.stringify(leftNotes().filter((n) => n.id !== fits[0].id)));
  return fits[0];
}

// A bank disconnected and connected again at SimpleFIN (2026-12-05: a household's Ledger moved to a phone, then its bank
// was reconnected the same day, and every account came back under a new id as a twin, with its history again). Unlike
// `comeBack`, the old account here is still connected: it has only just stopped being listed. Two parts:
//   - `sameUnderNewId`: at first sight, an account under a new id carries on in the one connected account of the same
//     name at the same bank that this update no longer lists. Anything less certain (two of them, or the old id still
//     listed, or two new ones of that name) makes a new account, as before: never a guess.
//   - `foldTwins`: a Ledger already doubled by the old code is repaired by itself on its next update (see below).
// Either way the account keeps its OLDER row, whose id everything else hangs on, and is marked `feed_back` so the
// re-sent days take over the rows already there instead of being added twice (`sameAgain` in `sync`).
const BANK_KEY = "COALESCE(NULLIF(bank_name, ''), name)";
// The older account must have been listed within this many days of the new one appearing: an account kept by hand
// for months is never folded with a genuinely new account of the same name.
const OLD_WITHIN_DAYS = 30;
/** The day an account was last listed by the bank, or, for one kept by hand without that record, the day it left. */
const lastListed = (o) => (o.feed_seen ? iso(new Date(o.feed_seen)) : o.feed_left ? iso(new Date(o.feed_left)) : null);
const daysBefore = (day, n) => iso(new Date(new Date(`${day}T12:00:00`).getTime() - n * DAY * 1000));
function sameUnderNewId(name, institution, sfinId, listed, now = Date.now()) {
  const newOfName = [...listed.values()].filter((a) => cleanName(a.name) === name && cleanName(a.institution) === institution
    && !db.prepare('SELECT 1 FROM accounts WHERE sfin_id = ?').get(a.id)).length;
  if (newOfName !== 1) return null;
  const fits = db.prepare(`SELECT id, sfin_id, feed_seen, feed_left FROM accounts WHERE sfin_id IS NOT NULL AND institution = ? AND ${BANK_KEY} = ?`).all(institution, name);
  if (fits.length !== 1 || listed.has(fits[0].sfin_id)) return null;
  const today = iso(new Date(now)), last = lastListed(fits[0]);
  if (last && last < daysBefore(today, OLD_WITHIN_DAYS)) return null;
  db.prepare('UPDATE accounts SET sfin_id = ?, feed_back = ?, feed_missed = 0, feed_missed_since = NULL WHERE id = ?').run(sfinId, now, fits[0].id);
  return fits[0];
}

/** Every table with a column holding an account's id (looked up, so a table added later is never missed). */
function accountColumns() {
  const out = [];
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
    if (name === 'accounts' || name === 'transactions') continue;
    if (db.prepare(`SELECT 1 FROM pragma_table_info('${name}') WHERE name = 'account_id'`).get()) out.push(name);
  }
  return out;
}
/** Every column elsewhere that holds a transaction's id. */
function transactionColumns() {
  const out = [['transactions', 'pair']];
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
    for (const c of ['tx_id', 'transaction_id']) if (db.prepare(`SELECT 1 FROM pragma_table_info('${name}') WHERE name = ?`).get(c)) out.push([name, c]);
  }
  return out;
}
const TWIN_DAYS = 14;
/** Twin accounts made by a reconnect, folded into the older one. Only exact one-to-one pairs, each in one step that is
 *  undone if anything in it fails or the database's check isn't clean afterwards. Returns how many were folded. */
export function foldTwins(listed, now = Date.now()) {
  const since = iso(new Date(now - TWIN_DAYS * DAY * 1000));
  const fresh = db.prepare(`SELECT a.id, a.sfin_id, a.institution, ${BANK_KEY} k, (SELECT MIN(date) FROM balance_history h WHERE h.account_id = a.id) first
    FROM accounts a WHERE a.sfin_id IS NOT NULL`).all().filter((a) => listed.has(a.sfin_id) && a.first && a.first >= since);
  let folded = 0;
  for (const twin of fresh) {
    const same = db.prepare(`SELECT id, sfin_id, feed_seen, feed_left, name, institution FROM accounts WHERE id != ? AND institution = ? AND ${BANK_KEY} = ?`).all(twin.id, twin.institution, twin.k);
    // The older one: no longer listed (or already kept by hand), and not listed on any day after the twin first appeared.
    // Its last listing (or, without that record, the day it was kept by hand) within OLD_WITHIN_DAYS before the twin appeared.
    const old = same.filter((o) => {
      if (o.id > twin.id || (o.sfin_id ? listed.has(o.sfin_id) : o.feed_left == null)) return false;
      const last = lastListed(o);
      return !!last && (!o.feed_seen || last <= twin.first) && last >= daysBefore(twin.first, OLD_WITHIN_DAYS);
    });
    const otherFresh = fresh.filter((f) => f.id !== twin.id && f.institution === twin.institution && f.k === twin.k);
    if (old.length !== 1 || otherFresh.length) continue;
    db.exec('SAVEPOINT fold_twin');
    try {
      foldOne(old[0].id, twin.id, now);
      if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok' || db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('the check after folding was not clean');
      db.exec('RELEASE fold_twin');
      const notes = leftNotes().filter((n) => n.id !== old[0].id);
      notes.unshift({ id: old[0].id, name: old[0].name, institution: old[0].institution, at: now, how: 'combined' });
      setSetting('feed_left_notes', JSON.stringify(notes.slice(0, 12)));
      folded++;
    } catch (e) {
      db.exec('ROLLBACK TO fold_twin'); db.exec('RELEASE fold_twin');
      console.error(`Ledger: two listings of one account were left as they are (${e.message})`);
    }
  }
  return folded;
}
function foldOne(keep, twin, now) {
  const t = db.prepare('SELECT * FROM accounts WHERE id = ?').get(twin);
  const k = db.prepare('SELECT * FROM accounts WHERE id = ?').get(keep);
  const total = (id) => db.prepare('SELECT amount + COALESCE((SELECT SUM(p.amount) FROM transactions p WHERE p.split_of = t.id), 0) s FROM transactions t WHERE t.id = ?').get(id).s;
  const findSame = db.prepare(`SELECT t.id, t.sfin_id FROM transactions t WHERE t.account_id = ? AND t.date = ? AND t.split_of IS NULL AND t.pending = 0 AND t.waiting = 0
    AND ABS(t.amount + COALESCE((SELECT SUM(p.amount) FROM transactions p WHERE p.split_of = t.id), 0) - ?) < 0.005 ORDER BY t.id`);
  const txCols = transactionColumns();
  const used = new Set(), moved = [], movedBank = [];
  for (const r of db.prepare('SELECT id, date, sfin_id, pending, waiting FROM transactions WHERE account_id = ? AND split_of IS NULL ORDER BY id').all(twin)) {
    const parts = db.prepare('SELECT id FROM transactions WHERE split_of = ?').all(r.id).map((p) => p.id);
    if (r.pending) { for (const id of [...parts, r.id]) db.prepare('DELETE FROM transactions WHERE id = ?').run(id); continue; }   // the next update lists it again
    // A copy the bank sent again: the older account's own row for that day and amount stands, and takes its new id.
    const fromBank = r.sfin_id && !/^(csv|pdf):/.test(r.sfin_id) && !r.waiting;
    const same = fromBank ? findSame.all(keep, r.date, total(r.id)).find((x) => !used.has(x.id)) : null;
    if (same) {
      used.add(same.id);
      for (const [table, col] of txCols) {
        db.prepare(`UPDATE OR IGNORE ${table} SET ${col} = ? WHERE ${col} = ?`).run(same.id, r.id);
        if (table !== 'transactions') db.prepare(`DELETE FROM ${table} WHERE ${col} = ?`).run(r.id);   // a receipt or note the kept row already has
      }
      for (const id of [...parts, r.id]) db.prepare('DELETE FROM transactions WHERE id = ?').run(id);
      if (!same.sfin_id || !/^(csv|pdf):/.test(same.sfin_id)) db.prepare('UPDATE transactions SET sfin_id = ? WHERE id = ?').run(r.sfin_id, same.id);
      continue;
    }
    // Anything else (a purchase typed on the twin, a day the older one never had) moves across with all it carries.
    db.prepare('UPDATE transactions SET account_id = ? WHERE id = ? OR split_of = ?').run(keep, r.id, r.id);
    moved.push(r.id, ...parts);
    if (fromBank && !parts.length) movedBank.push(r.id);
  }
  // A bank row moved across settles a typed or tap-to-pay entry still waiting on the kept account for that purchase,
  // as an update would have (server/waiting.js): one row, the entry's category and note kept, the bank's figures.
  const settled = new Set();
  for (const id of movedBank) {
    const r = db.prepare('SELECT id, date, amount, merchant, sfin_id FROM transactions WHERE id = ?').get(id);
    const w = findWaiting(keep, r.date, r.amount, r.merchant, settled);
    if (!w) continue;
    settled.add(w.id);
    db.prepare('UPDATE transactions SET sfin_id = NULL WHERE id = ?').run(r.id);
    settle(w.id, r.sfin_id, r.date, r.amount, r.merchant);
    for (const [table, col] of txCols) {
      db.prepare(`UPDATE OR IGNORE ${table} SET ${col} = ? WHERE ${col} = ?`).run(w.id, r.id);
      if (table !== 'transactions') db.prepare(`DELETE FROM ${table} WHERE ${col} = ?`).run(r.id);
    }
    db.prepare('DELETE FROM transactions WHERE id = ?').run(r.id);
    moved.splice(moved.indexOf(r.id), 1);
  }
  // Left out of the budget follows the account it now sits on (server/offbudget.js).
  if (moved.length && !!k.off_budget !== !!t.off_budget) {
    const ids = moved.join(',');
    const TRANSFER = "(SELECT id FROM categories WHERE kind = 'transfer' ORDER BY COALESCE(key, name) = 'Transfer' DESC, id LIMIT 1)";
    if (k.off_budget) {
      db.exec(`UPDATE transactions SET acct_out = category_id WHERE id IN (${ids}) AND acct_out IS NULL`);
      db.exec(`UPDATE transactions SET category_id = ${TRANSFER} WHERE id IN (${ids}) AND category_id = acct_out AND category_id IN (SELECT id FROM categories WHERE kind = 'expense')`);
    } else {
      db.exec(`UPDATE transactions SET category_id = acct_out WHERE id IN (${ids}) AND acct_out IS NOT NULL AND category_id = ${TRANSFER} AND acct_out != category_id AND acct_out IN (SELECT id FROM categories)`);
      db.exec(`UPDATE transactions SET acct_out = NULL WHERE id IN (${ids})`);
    }
  }
  // Balance history: the newer reading wins on a day both have.
  db.prepare(`INSERT INTO balance_history (account_id, date, balance) SELECT ?, date, balance FROM balance_history WHERE account_id = ? AND true
    ON CONFLICT(account_id, date) DO UPDATE SET balance = excluded.balance`).run(keep, twin);
  db.prepare('DELETE FROM balance_history WHERE account_id = ?').run(twin);
  // What the bank lists now (holdings) is the twin's; everything else the twin gathered moves where it doesn't clash.
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'holdings'").get() && db.prepare('SELECT 1 FROM holdings WHERE account_id = ?').get(twin)) db.prepare('DELETE FROM holdings WHERE account_id = ?').run(keep);
  for (const table of accountColumns().filter((x) => x !== 'balance_history')) {
    db.prepare(`UPDATE OR IGNORE ${table} SET account_id = ? WHERE account_id = ?`).run(keep, twin);
    db.prepare(`DELETE FROM ${table} WHERE account_id = ?`).run(twin);
  }
  for (const key of ['add_account_last', 'tax_account']) if (getSetting(key) === String(twin)) setSetting(key, String(keep));
  db.prepare('UPDATE accounts SET sfin_id = NULL WHERE id = ?').run(twin);
  db.prepare(`UPDATE accounts SET sfin_id = ?, balance = ?, available = ?, balance_at = COALESCE(?, balance_at), manual = 0, base_balance = NULL, base_date = NULL, base_id = NULL,
    feed_left = NULL, feed_back = ?, feed_seen = ?, feed_missed = 0, feed_missed_since = NULL WHERE id = ?`).run(t.sfin_id, t.balance, t.available, t.balance_at ?? null, now, t.feed_seen ?? now, keep);
  db.prepare('DELETE FROM accounts WHERE id = ?').run(twin);
}

/** Remove the sample data the app shipped with, once real accounts arrive. */
export function removeSampleData() {
  if (getSetting('sample_removed') === '1') return;
  const sample = "SELECT id FROM accounts WHERE sfin_id IS NULL AND manual = 0 AND type != 'cash'";
  db.exec(`DELETE FROM transactions WHERE account_id IN (${sample});
           DELETE FROM balance_history WHERE account_id IN (${sample});
           DELETE FROM accounts WHERE sfin_id IS NULL AND manual = 0 AND type != 'cash';
           DELETE FROM recurrings;`);
  setSetting('sample_removed', '1');
}

/** `by`: 'auto' (the timer), 'hand' (Sync now, Check again) or 'connect' (the first sync after a token). */
/** Said when the copy was moved to the Ledger app (setting `moved_to_app`): it never asks the bank until it is used
 *  here again, by hand or by itself, or both copies would use the same bank connection. */
export const MOVED_NOTE = 'This copy moved to the Ledger app and no longer updates from the bank. Choose \u201cUse it here again\u201d first.';
// Checked on the way in and again around every request and before anything is written: a copy moved while a reading
// is under way stops at once, asks nothing more and keeps nothing from an answer that arrives after.
function notMoved() { if (getSetting('moved_to_app')) { const e = new Error(MOVED_NOTE); e.moved = true; throw e; } }
export async function sync(by = 'hand', same = ledgerMark()) {
  notMoved();
  if (!connected()) throw new Error('Connect SimpleFIN first.');
  if (!mayAsk(by)) {
    const e = fail("Ledger has used today's {n} checks with SimpleFIN. It will check again tomorrow.", { n: ALL_A_DAY });
    e.limit = true;
    throw e;
  }
  const now = Math.floor(Date.now() / 1000);
  setSetting('simplefin_last_try', now);   // when a reading was last tried, whether or not it worked (nextReadAt)
  const last = Number(getSetting('simplefin_last_sync')) || 0;
  // After the first sync, re-read the last week as well: banks post late.
  const windows = [];
  if (!last) for (let i = FIRST_SYNC_WINDOWS; i > 0; i--) windows.push([now - i * WINDOW_DAYS * DAY, now - (i - 1) * WINDOW_DAYS * DAY + DAY]);
  else windows.push([Math.max(last - 7 * DAY, now - WINDOW_DAYS * DAY), now + DAY]);

  const messages = new Set();
  const seenAccounts = new Map();
  const txs = [];
  for (const [start, end] of windows) {
    notMoved();
    const data = await fetchAccounts(start, end, by, same);
    // What the bank sent belongs to the household whose access asked for it: never written into a Ledger brought in meanwhile.
    stillSame(same);
    notMoved();
    for (const e of data.errlist || []) messages.add(cleanName(e.msg));
    for (const e of data.errors || []) messages.add(cleanName(e));
    noteLimit([...(data.errlist || []).map((e) => e.msg), ...(data.errors || [])]);
    const conns = Object.fromEntries((data.connections || []).map((c) => [c.conn_id, c.name]));
    for (const a of data.accounts || []) {
      seenAccounts.set(a.id, { ...a, institution: conns[a.conn_id] || a.conn_name || a.org?.name || 'Bank' });
      for (const t of a.transactions || []) txs.push({ ...t, account: a.id });
    }
  }

  let added = 0, updated = 0, newAccounts = 0, matched = 0;
  db.exec('BEGIN');
  try {
    if (seenAccounts.size) removeSampleData();
    const findAcc = db.prepare('SELECT id, type FROM accounts WHERE sfin_id = ?');
    const local = new Map();
    for (const a of seenAccounts.values()) {
      const balance = Number(a.balance) || 0;
      let row = findAcc.get(a.id);
      if (!row && comeBack(cleanName(a.name), cleanName(a.institution), a.id)) row = findAcc.get(a.id);   // back under a new id: the same account carries on
      if (!row && sameUnderNewId(cleanName(a.name), cleanName(a.institution), a.id, seenAccounts)) row = findAcc.get(a.id);   // reconnected at SimpleFIN: no twin
      if (!row) {
        const type = guessType(a.name, balance, a.institution);
        db.prepare('INSERT INTO accounts (name, institution, type, balance, sfin_id) VALUES (?,?,?,?,?)').run(cleanName(a.name), cleanName(a.institution), type, balance, a.id);
        row = findAcc.get(a.id);
        newAccounts++;
      } else {
        db.prepare('UPDATE accounts SET balance = ? WHERE id = ?').run(balance, row.id);
      }
      // Banks also report what's available once pending purchases are taken
      // out. Only meaningful for accounts that hold money.
      const available = Number(a['available-balance']);
      db.prepare('UPDATE accounts SET available = ? WHERE id = ?')
        .run(['checking', 'savings'].includes(row.type) && a['available-balance'] != null && Number.isFinite(available) ? available : null, row.id);
      if (Number(a['balance-date']) > 0) {
        db.prepare('UPDATE accounts SET balance_at = ? WHERE id = ?').run(Number(a['balance-date']) * 1000, row.id);
        db.prepare('INSERT OR IGNORE INTO bank_reads (account_id, at) VALUES (?, ?)').run(row.id, Number(a['balance-date']) * 1000);
      }
      local.set(a.id, row);
      // What an investment account holds, where the bank lists it (server/holdings.js).
      if (Array.isArray(a.holdings) && ['investment', 'hsa'].includes(row.type)) saveHoldings(row.id, a.holdings);
      db.prepare('INSERT INTO balance_history (account_id, date, balance) VALUES (?,?,?) ON CONFLICT(account_id, date) DO UPDATE SET balance = excluded.balance')
        .run(row.id, iso(new Date()), balance);
    }

    noteFeed(seenAccounts, messages);
    // A Ledger the old code doubled is repaired here; the update's transactions then go to the account that stays.
    if (foldTwins(seenAccounts)) for (const a of seenAccounts.values()) { const r = findAcc.get(a.id); if (r) local.set(a.id, r); }
    retireLeft();

    const pending = [];
    const pendingIds = new Set();
    const held = new Set(); // waiting entries a pending charge has been paired with in this sync
    const heldPids = new Set();
    const categorize = makeCategorizer();
    const findTx = db.prepare('SELECT id FROM transactions WHERE sfin_id = ?');
    const claimRule = db.prepare('SELECT pct, kind, gig_id FROM deduct_rules WHERE ? LIKE merchant ORDER BY length(merchant) DESC LIMIT 1');
    // A row that came from a file, on this account, for the same amount (its parts included) within three days.
    const fromFile = db.prepare(`SELECT t.id, t.category_id, t.sfin_id FROM transactions t WHERE t.account_id = ? AND t.sfin_id LIKE 'csv:%' AND t.split_of IS NULL AND t.waiting = 0 AND t.pending = 0
      AND ABS(t.amount + COALESCE((SELECT SUM(k.amount) FROM transactions k WHERE k.split_of = t.id), 0) - ?) < 0.005
      AND t.date >= date(?, '-3 days') AND t.date <= date(?, '+3 days') ORDER BY ABS(julianday(t.date) - julianday(?)), t.id LIMIT 1`);
    const otherId = db.prepare("SELECT id FROM categories WHERE COALESCE(key, name) = 'Other'").get()?.id ?? -1;
    const backLately = new Set(db.prepare('SELECT id FROM accounts WHERE feed_back IS NOT NULL AND feed_back > ?').all(Date.now() - 10 * DAY * 1000).map((r) => r.id));
    const reclaimed = new Set();
    // A pending row the bank has stopped listing, near this posted one: the same purchase posted under a new id. It
    // becomes the posted row, keeping its id and so whatever was done to it while pending: its category, note, split
    // parts, receipt, tax claim, "That wasn't it" marks and the bills it was matched with (audit packet H: a
    // correction made while pending was lost when it posted, which teaches people their corrections don't stick).
    // The best candidate wins, never merely the first: a distinctive shared word of the name (one few of the household's
    // shops carry, so not a town or a processor; store numbers aside) and the same amount, then a shared word within 30 % (a tip added), the nearest date first. A shared word is
    // required: by amount alone a hold that was dropped could hand its category, note or receipt to an unrelated
    // purchase of the same amount. Amounts are whole purchases (a split pending row counts its parts too).
    const stillPending = new Set(txs.filter((x) => x.pending).map((x) => `${x.account}:${x.id}`));
    const carried = new Set();
    const wasPending = db.prepare(`SELECT id, date, merchant, amount + COALESCE((SELECT SUM(k.amount) FROM transactions k WHERE k.split_of = t.id), 0) amount, category_id, notes, sfin_id
      FROM transactions t WHERE account_id = ? AND pending = 1 AND split_of IS NULL
      AND date >= date(?, '-7 days') AND date <= date(?, '+1 day') ORDER BY ABS(julianday(date) - julianday(?)), id`);
    const addedTo = db.prepare(`SELECT (t.notes != '') OR COALESCE(t.deduct_pct, 0) > 0 OR EXISTS (SELECT 1 FROM transactions k WHERE k.split_of = t.id)
      OR EXISTS (SELECT 1 FROM receipts r WHERE r.transaction_id = t.id) OR EXISTS (SELECT 1 FROM card_credit_not n WHERE n.transaction_id = t.id)
      OR EXISTS (SELECT 1 FROM bill_unpaired u WHERE u.tx_id = t.id) c FROM transactions t WHERE t.id = ?`);
    const distinct = distinctWords();
    const shareWord = (a, b) => shareDistinct(a, b, distinct);
    function pendingFor(accId, date, amount, merchant) {
      const list = wasPending.all(accId, date, date, date).filter((p) => !stillPending.has(p.sfin_id) && !carried.has(p.id) && p.amount * amount > 0);
      const exact = (p) => Math.abs(p.amount - amount) < 0.005;
      const near = (p) => Math.abs(Math.abs(p.amount) - Math.abs(amount)) <= Math.abs(p.amount) * 0.3;
      const named = list.filter((p) => shareWord(p.merchant, merchant));
      return named.find(exact) || named.find(near) || null;
    }
    const sameAgain = db.prepare(`SELECT t.id FROM transactions t WHERE t.account_id = ? AND t.date = ? AND ABS(t.amount + COALESCE((SELECT SUM(k.amount) FROM transactions k WHERE k.split_of = t.id), 0) - ?) < 0.005 AND t.pending = 0 AND t.waiting = 0 AND t.split_of IS NULL
      AND t.sfin_id IS NOT NULL AND t.sfin_id NOT LIKE 'csv:%' AND t.sfin_id NOT LIKE 'pdf:%' AND t.sfin_id NOT LIKE ? ORDER BY t.id`);
    // How many entries in this update are for that account and amount within a few days of that date (this one included):
    // a typed purchase matched by its amount alone is only taken when the answer is one (server/waiting.js).
    const alikeHere = (accId, date, amount) => txs.filter((x) => local.get(x.account)?.id === accId && Math.abs(Number(x.amount) - amount) < 0.005
      && Math.abs((x.transacted_at || x.posted || now) * 1000 - Date.parse(`${date}T12:00:00`)) <= 3.5 * 86400000).length;
    for (const t of txs) {
      const acc = local.get(t.account);
      const when = t.posted || t.transacted_at;
      if (acc && t.pending) {
        // Pending purchases aren't final, so they're kept apart and replaced on each sync.
        const amt = Number(t.amount);
        if (!Number.isFinite(amt)) continue;
        const pDate = iso(new Date((t.transacted_at || t.posted || now) * 1000));
        const pName = cleanName(t.payee || t.description);
        pending.push([acc.id, pDate, pName, amt]);
        // Also listed with your transactions, flagged as pending, so spending is up to date.
        // The row goes away when the bank stops listing it (the posted charge takes its place).
        const pid = `${t.account}:${t.id}`;
        pendingIds.add(pid);
        const had = findTx.get(pid);
        // If you already typed this purchase in, your entry stands in for it until it posts.
        const mine = heldPids.has(pid) ? null : findWaiting(acc.id, pDate, amt, pName, held, distinct, { self: pid, batch: () => alikeHere(acc.id, pDate, amt) });
        if (mine || heldPids.has(pid)) {
          if (mine) { held.add(mine.id); heldPids.add(pid); }
          if (had) db.prepare('DELETE FROM transactions WHERE id = ? AND pending = 1').run(had.id);
          continue;
        }
        if (had) db.prepare('UPDATE transactions SET amount = ?, date = ? WHERE id = ? AND pending = 1').run(amt, pDate, had.id);
        else db.prepare('INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes, sfin_id, pending) VALUES (?,?,?,?,?,?,?,1)')
          .run(acc.id, pDate, pName, amt, categorize(pName, amt, acc.type), '', pid);
        continue;
      }
      if (!acc || !when) continue;
      const sfinId = `${t.account}:${t.id}`;
      const amount = Number(t.amount);
      if (!Number.isFinite(amount)) continue;
      const date = iso(new Date(when * 1000));
      const existing = findTx.get(sfinId);
      if (existing) {
        // Keep your category and claims; only the bank's own facts are refreshed.
        // A purchase you split keeps its parts: its own row holds the bank's amount less theirs.
        const parts = db.prepare('SELECT COALESCE(SUM(amount), 0) s FROM transactions WHERE split_of = ?').get(existing.id).s;
        const own = Math.round((amount - parts) * 100) / 100;
        updated += db.prepare('UPDATE transactions SET amount = ?, date = ? WHERE id = ? AND (ABS(amount - ?) > 0.004 OR date != ?)').run(own, date, existing.id, own, date).changes;
        if (parts) db.prepare('UPDATE transactions SET date = ? WHERE split_of = ?').run(date, existing.id);
        db.prepare('UPDATE transactions SET pending = 0 WHERE id = ? AND pending = 1').run(existing.id);
        continue;
      }
      // An account that came back under a new id sends its last week again under new ids too: the row already
      // here (same account, day and amount, from the bank, not yet claimed in this update) takes the new id.
      if (backLately.has(acc.id)) {
        const twin = sameAgain.all(acc.id, date, amount, `${t.account}:%`).find((r) => !reclaimed.has(r.id));
        if (twin) { reclaimed.add(twin.id); db.prepare('UPDATE transactions SET sfin_id = ? WHERE id = ?').run(sfinId, twin.id); matched++; continue; }
      }
      const merchant = cleanName(t.payee || t.description);
      // A purchase you typed in while it was on its way: the bank's entry takes over your row.
      const mine = findWaiting(acc.id, date, amount, merchant, new Set(), distinct, { self: sfinId, batch: () => alikeHere(acc.id, date, amount) });
      if (mine) { settle(mine.id, sfinId, date, amount, merchant); matched++; continue; }
      const was = pendingFor(acc.id, date, amount, merchant);
      if (was) {
        carried.add(was.id);
        // Its category stays, whether chosen by hand or by Ledger for the pending name; only "Other" (nothing knew it) is
        // asked again for the posted name, which is often clearer.
        settle(was.id, sfinId, date, amount, merchant);
        db.prepare('UPDATE transactions SET notes = ?, category_id = ? WHERE id = ?').run(was.notes, was.category_id === otherId || was.category_id == null ? categorize(merchant, amount, acc.type) : was.category_id, was.id);
        matched++;
        continue;
      }
      // The same transaction, brought in earlier from the bank's own export file (Import a file, or the CFO's
      // paperclip) because the connection was running behind: the bank's entry takes that row over, so it is
      // not there twice. It takes the connection's name for it, which the rest of the app knows; the category
      // stays unless it was only ever "Other". (Found 2026-11-24, when a file was imported on a connected account.)
      const filed = fromFile.get(acc.id, amount, date, date, date);
      if (filed) {
        db.prepare('INSERT OR IGNORE INTO file_rows (id, tx_id) VALUES (?, ?)').run(filed.sfin_id, filed.id);
        const loanName = ['checking', 'savings'].includes(acc.type) ? loanFor(merchant, amount) : null;
        const cat = filed.category_id === otherId ? categorize(merchant, amount, acc.type) : filed.category_id;
        db.prepare("UPDATE transactions SET sfin_id = ?, date = ?, merchant = ?, category_id = ?, notes = CASE WHEN notes = '' AND ? != '' THEN ? ELSE notes END WHERE id = ?")
          .run(sfinId, date, loanName ? paymentName(loanName) : merchant, cat, loanName ? merchant : '', loanName ? merchant : '', filed.id);
        db.prepare('UPDATE transactions SET date = ?, merchant = ? WHERE split_of = ?').run(date, loanName ? paymentName(loanName) : merchant, filed.id);
        matched++;
        continue;
      }
      const claim = amount < 0 ? claimRule.get(merchant) : null;
      // A regular loan payment is shown under the loan's own name; the bank's wording becomes the note.
      const loan = ['checking', 'savings'].includes(acc.type) ? loanFor(merchant, amount) : null;
      if (loan) db.prepare('INSERT OR IGNORE INTO rules (merchant, category_id) VALUES (?, ?)').run(paymentName(loan), categorize(merchant, amount, acc.type));
      db.prepare('INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes, sfin_id, deduct_pct, deduct_kind, gig_id) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(acc.id, date, loan ? paymentName(loan) : merchant, amount, categorize(merchant, amount, acc.type), loan ? merchant : '', sfinId, claim?.pct ?? 0, claim?.kind ?? 'vipkid', claim?.gig_id ?? null);
      added++;
    }
    // Pending rows the bank no longer lists, for the accounts this sync heard from, that no posted row took over. One
    // the household added something to (a note, split, receipt, claim or mark) is never dropped silently: it becomes a
    // purchase waiting for the bank, as if typed in, so the bank's entry still takes it over when it comes under another
    // name, and it can be removed by hand if the purchase was called off. Any other goes, with its split parts and
    // receipt (before 2026-12-13 only the row itself went, leaving its parts counted in spending).
    for (const acc of local.values()) {
      for (const r of db.prepare('SELECT id, sfin_id FROM transactions WHERE pending = 1 AND split_of IS NULL AND account_id = ?').all(acc.id)) {
        if (pendingIds.has(r.sfin_id)) continue;
        if (addedTo.get(r.id).c) {
          db.prepare('UPDATE transactions SET pending = 0, waiting = 1, sfin_id = NULL WHERE id = ?').run(r.id);
          db.prepare('UPDATE transactions SET pending = 0, waiting = 1 WHERE split_of = ?').run(r.id);
        } else {
          db.prepare('DELETE FROM receipts WHERE transaction_id IN (SELECT id FROM transactions WHERE id = ? OR split_of = ?)').run(r.id, r.id);
          db.prepare('DELETE FROM transactions WHERE split_of = ? OR id = ?').run(r.id, r.id);
        }
      }
    }
    db.exec('DELETE FROM pending_tx');
    const insPending = db.prepare('INSERT INTO pending_tx (account_id, date, merchant, amount) VALUES (?,?,?,?)');
    for (const p of pending) insPending.run(...p);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  // New payments take their friendly bill names and loan names.
  applyNames();
  nameLoanPayments();

  const result = { at: Date.now(), added, updated, matched, accounts: seenAccounts.size, newAccounts, messages: [...messages] };
  setSetting('simplefin_last_sync', now);
  markChanged('auto');   // a Ledger kept in one of the apps: worth saving to iCloud, never worth asking about
  setSetting('simplefin_last_result', JSON.stringify(result));
  return result;
}

// SimpleFIN answering 403 to a reading means access was turned off: nothing more will come in until a new token, so a
// purchase can't be left for the bank to add (src/heldMatch.ts, bankWillAdd).
export const REFUSED = 'SimpleFIN refused the connection. Access may have been turned off; reconnect with a new token.';

export function status() {
  let lastResult = null;
  try { lastResult = JSON.parse(getSetting('simplefin_last_result', 'null')); } catch { /* ignore */ }
  // What needs the household's attention (added 2026-11-18, from comparing with other budget apps, whose
  // commonest complaint is a bank connection breaking without anyone noticing): banks that want signing
  // in to again at SimpleFIN, a sync that failed, and accounts whose figures haven't moved in days.
  const again = [...new Set((lastResult?.messages || []).map((m) => /^Connection to (.+?) may need attention/i.exec(m)?.[1]).filter(Boolean))];
  // An account counts as stale only when nothing at its bank has moved for a while: three days where the
  // bank holds a checking account or a card (those are restated daily, so three quiet days means the
  // connection has dropped; shortened from five on 2026-12-02 after a household sat on old figures without
  // being told), five days anywhere else. One quiet account beside a sibling that updates (an HSA's empty
  // investment side, say) is the bank not restating a figure, not a broken connection.
  const DAY = 86400000, now = Date.now();
  const rows = connected() ? db.prepare(`SELECT a.name, a.balance_at,
      (SELECT MAX(b.balance_at) FROM accounts b WHERE b.sfin_id IS NOT NULL AND b.institution = a.institution) newest,
      EXISTS (SELECT 1 FROM accounts b WHERE b.sfin_id IS NOT NULL AND b.institution = a.institution AND b.type IN ('checking', 'credit')) daily
    FROM accounts a WHERE a.sfin_id IS NOT NULL AND a.type != 'insurance' AND a.balance_at IS NOT NULL ORDER BY a.name`).all() : [];
  const quiet = rows.filter((a) => a.newest < now - (a.daily ? 3 : 5) * DAY);
  const stale = quiet.map((a) => a.name);
  // How long the quietest of them has gone, in whole days, for the notice's wording.
  const days = quiet.length ? Math.max(1, Math.floor((now - Math.max(...quiet.map((a) => a.newest))) / DAY)) : 0;
  const failed = getSetting('simplefin_last_error');
  // The same story bank by bank, for Settings, "Synced accounts" (2026-12-02): each bank is `ok`, wants
  // signing in to `again`, `failed` (the last update did not go through, which is every bank's), or has
  // gone `quiet`. An account that is quiet while its bank is fine is `alone`: normal, not a fault.
  const accounts = db.prepare('SELECT id, name, institution, type, balance, balance_at, feed_seen, feed_missed, feed_missed_since FROM accounts WHERE sfin_id IS NOT NULL ORDER BY institution, name').all();
  const squeeze = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const banks = [...new Set(accounts.map((x) => x.institution))].map((institution) => {
    const mine = accounts.filter((x) => x.institution === institution);
    const newest = Math.max(0, ...mine.map((x) => x.balance_at || 0));
    const daily = mine.some((x) => x.type === 'checking' || x.type === 'credit');
    const wants = again.some((n) => { const x = squeeze(n), y = squeeze(institution); return x && y && (x.includes(y) || y.includes(x)); });
    const gone = newest && mine.some((x) => x.type !== 'insurance') && newest < now - (daily ? 3 : 5) * DAY;
    return { institution, state: wants ? 'again' : failed ? 'failed' : gone ? 'quiet' : 'ok', days: newest ? Math.floor((now - newest) / DAY) : 0 };
  });
  for (const x of accounts) {
    const bank = banks.find((b) => b.institution === x.institution);
    x.state = bank.state;
    x.alone = bank.state === 'ok' && !!x.balance_at && x.balance_at < now - 5 * DAY;
  }
  return {
    banks,
    attention: connected() && (again.length || stale.length || failed) ? { again, stale, failed, days } : null,
    left: leftNotes().filter((n) => n.at > now - 45 * DAY),
    connected: connected(), cantOpen: unopenable('simplefin_access') || undefined, lastResult, lastError: getSetting('simplefin_last_error'), refused: getSetting('simplefin_last_error') === REFUSED || undefined,
    asks: { ...asks(), most: ALL_A_DAY }, limitNote: limitNote(),
    sampleData: getSetting('sample_removed') !== '1',
    accounts,
  };
}

/**
 * One-time tidy-up after the categorizer improves: adds the newer categories
 * and re-files synced transactions that were left in "Other". Anything you
 * categorized yourself with a merchant rule is respected.
 */
export function upgradeCategories() {
  if (getSetting('categories_v2') === '1') return;
  db.prepare("UPDATE categories SET name = 'Housing' WHERE name = 'Rent'").run();
  const add = db.prepare("INSERT INTO categories (name, icon, color, kind, fixed, budget, sort) SELECT ?, ?, ?, 'expense', ?, 0, ? WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = ?)");
  add.run('Loan payments', '🏦', '#5b6b8c', 1, 11.2, 'Loan payments');
  add.run('Fees and interest', '💸', '#b0413e', 0, 11.4, 'Fees and interest');
  add.run('Pets', '🐾', '#8a6d3b', 0, 7.5, 'Pets');
  const other = db.prepare("SELECT id FROM categories WHERE name = 'Other'").get()?.id;
  const categorize = makeCategorizer();
  const rows = db.prepare(`SELECT t.id, t.merchant, t.amount, a.type FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE t.sfin_id IS NOT NULL AND (t.category_id = ? OR t.merchant LIKE '%fuel%')`).all(other);
  const set = db.prepare('UPDATE transactions SET category_id = ? WHERE id = ?');
  for (const r of rows) set.run(categorize(r.merchant, r.amount, r.type), r.id);
  setSetting('categories_v2', '1');
}

/** Sync every four hours while the app is running, and hourly while new figures from the bank are due (the bank feed allows 24 requests a day). */
export function startAutoSync() {
  const tick = async () => {
    const next = nextReadAt();
    // A Ledger that was moved into one of the apps no longer updates here: the app's copy holds the connection now.
    if (!connected() || bankHeld() || getSetting('moved_to_app') || (next && Date.now() < next) || !mayAsk('auto')) return;
    const same = ledgerMark();
    try {
      await sync('auto', same);
      stillSame(same);
      setSetting('simplefin_last_error', '');
    } catch (e) {
      // A failure that comes back after another Ledger was brought in is not that Ledger's to keep.
      stillSame(same);
      setSetting('simplefin_last_error', e.message);
    }
  };
  setTimeout(tick, 20000);
  // Looked at every five minutes, so a reading happens close to the time `nextReadAt` gives.
  setInterval(tick, 5 * 60000);
}
