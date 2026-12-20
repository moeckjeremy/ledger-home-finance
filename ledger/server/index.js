// First, so a view-only copy is made ready before anything else in the server is set up (server/viewonly.js).
import { translateErrors, say, sayError } from './i18n.js';
import { installViewOnly } from './viewonly.js';
import { installLocalMark, installLocalReplay, resumeReplay, withAddSavepoint } from './localmark.js';
// One process serves both the API and the app, on one port.
import { CURRENCIES, currency, validCurrency, validLocale } from './money.js';
import { installGigPay } from './gigpay.js';
import { installHaAi } from './haai.js';
import { installOtherAi } from './otherai.js';
import { installHaSensors } from './hasensors.js';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { db, iso, realDate, getSetting, setSetting, tzGiven, validZone, once, ledgerMark, stillSame } from './db.js';
import { WAITING_DAYS } from './waiting.js';
import { estimateTax, TAX_YEAR } from './tax.js';
import { stateChosen, stateList, stateOf, STATES } from './states.js';
import { installAuth, passwordSet, claimed, sessionOf } from './auth.js';
import * as simplefin from './simplefin.js';
import * as importer from './importer.js';
import { cleanPayLink, getRecurrings, installRecurring, nextDue, inMonth } from './recurring.js';
import { installUndo, keepForUndo } from './undo.js';
import { installRecap } from './recap.js';
import { installAi } from './ai.js';
import { installCfo } from './cfo.js';
import { installMail } from './mail.js';
import { installTap, installTapEndpoint, setStart, refreshBalances } from './tap.js';
import { installGlance, installGlanceEndpoint } from './glance.js';
import { installOrigin } from './origin.js';
import { nameLoanPayments } from './loans.js';
import { applyNames, installNames } from './names.js';
import { installScan } from './scan.js';
import { installPasskeys } from './passkeys.js';
import { installCashflow, setTaxHoldSource, setSetAsideSource, onceFor } from './cashflow.js';
import { installSetAside, setAsideTotal } from './setaside.js';
import { installCardCredits } from './cardcredits.js';
import { installVipkid } from './vipkid.js';
import { gig, extraGigs, installGig } from './gig.js';
import { installDeposits } from './deposits.js';
import { installRules } from './rules.js';
import { installWholeLedger } from './wholeledger.js';
import { sealAll } from './secrets.js';
import { installErrorLog, installErrorHandler, noteError } from './errorlog.js';
import { runMigrations, notItTrigger, keepIndexes, stepsOnTakeIn } from './migrations.js';
import { installMadeUp } from './madeup.js';
import { installTaxPack } from './taxpack.js';
import { installReceipts, dropReceipt } from './receipts.js';
import { installAlerts } from './alerts.js';
import { installPaydays } from './paydays.js';
import { installPaystub } from './paystub.js';
import { installTaxHints } from './taxhints.js';
import { installDebtGraph } from './debtgraph.js';
import { installStatements } from './statements.js';
import { installStatementRemind } from './statementremind.js';
import { installCatSuggest } from './catsuggest.js';
import { installOwners, ownerWhere } from './owners.js';
import { installOffBudget } from './offbudget.js';
import { installOrganize } from './organize.js';
import { applyDuePlans, forgetPlans, installBudgetPlan, plannedFor } from './budgetplan.js';
import { installUpdateCheck } from './updatecheck.js';
import { installCushion } from './cushion.js';
import { demoMode, installDemo } from './demo.js';
import { installBillCalendar } from './billcalendar.js';
import { installChanges } from './changes.js';
import { installTeam } from './team.js';
import { installHighlights } from './highlights.js';
import { installHomeValue, typedByHand } from './homevalue.js';
import { installDepreciation } from './depreciate.js';
import { installOdometer } from './odometer.js';
import { installVin } from './vin.js';
import { installPeriod, periodBounds, periodOf, periodSql, dayIndex, addDays, startDay } from './period.js';
import { installDemoCfo } from './democfo.js';
import { installHideNames } from './hidenames.js';
import { installPrices } from './prices.js';
import { installZero, zeroFor } from './zero.js';
import { installPaychecks } from './paychecks.js';
import { installGigReport, gigCosts } from './gigreport.js';
import { installAllowance } from './allowance.js';
import { installSetup } from './setup.js';
import { goals, installGoals, setTaxTarget } from './goals.js';
import { installSplits } from './splits.js';
import { carryInto, setRollover, settleBudgets } from './rollover.js';
import { installHoldings, investments } from './holdings.js';
import { installReconcile, lastChecks } from './reconcile.js';
import { installFamily } from './family.js';
import { installFeedback } from './feedback.js';
import { installLogos } from './logos.js';

// The bank connection is kept sealed with a key outside the database (server/secrets.js). Older copies hold it
// plain: sealed here, once, at start-up.
// Numbered database changes from now on (server/migrations.js), after every module's own start-up steps.
runMigrations();
notItTrigger();   // "That wasn't it" marks go with a removed transaction (change 5; made at every start)
keepIndexes();    // a transaction's category, for keeping categories private from the AI (change 6; made at every start)
stepsOnTakeIn();  // the same when the phone's engine takes in another device's Ledger while it runs
sealAll();
import { installLogoFinder } from './logofinder.js';
const { startAutoSync } = simplefin;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 4317;
// Only this Mac can reach the app by default. Set HOST=0.0.0.0 to let other
// devices on your network (such as your iPhone) open it.
const HOST = process.env.HOST || '127.0.0.1';
const app = express();
// The usual protective headers (added 2026-11-18 in a pre-beta check; the request page already sent them).
// No other site may put Ledger in a frame, browsers must not guess file types, and where a link was
// followed from isn't passed on. The content rules apply only to the built app: scripts and data only
// from Ledger itself, pictures also from data and blob addresses (receipts, drawn icons).
app.disable('x-powered-by');

// A Ledger kept inside the Mac app (no server elsewhere): the app starts this process on 127.0.0.1
// with a secret of its own in LEDGER_LOCAL_SECRET and shows the pages with that secret as a cookie.
// Any other program on the same computer that asks this address gets nothing, pages included.
// Only honored on 127.0.0.1, and only for a secret of 32 characters or more; unset everywhere else.
const LOCAL_SECRET = HOST === '127.0.0.1' && (process.env.LEDGER_LOCAL_SECRET || '').length >= 32 ? process.env.LEDGER_LOCAL_SECRET : '';
if (LOCAL_SECRET) {
  const want = Buffer.from(LOCAL_SECRET);
  app.use((req, res, next) => {
    const cookie = /(?:^|;\s*)ledger_local=([^;]+)/.exec(req.headers.cookie || '');
    const got = Buffer.from(String(req.headers['x-ledger-local'] || (cookie && cookie[1]) || ''));
    if (got.length === want.length && crypto.timingSafeEqual(got, want)) return next();
    res.status(401).type('text/plain').send('This Ledger can only be opened from its own app.');
  });
}
installLocalMark(app);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // As a Home Assistant add-on the pages are shown inside Home Assistant's own frame, which is served from the same
  // address as the page (Home Assistant passes it through), so a frame from that one address is allowed and no other.
  const framed = process.env.LEDGER_INGRESS === '1';
  res.setHeader('X-Frame-Options', framed ? 'SAMEORIGIN' : 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  // Sent however the copy was started: a copy run without NODE_ENV set is no less in need of it.
  res.setHeader('Content-Security-Policy', `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; ${framed ? "frame-ancestors 'self'; " : "frame-ancestors 'none'; "}base-uri 'self'; form-action 'self'`);
  next();
});
installOrigin(app);
app.use(express.json({ limit: '8mb' }));
app.use(translateErrors);
installLocalReplay(app, PORT);   // a Ledger kept in an app: its unsent changes can be made again on a newer copy (server/localmark.js)
// A public demo's limits come before every route (server/demo.js). Does nothing on any other copy.
installDemo(app);
// A device that follows another device's Ledger only shows it (server/viewonly.js). Nothing on any other copy.
installViewOnly(app);
// The holiday backdrop is also used by Home Assistant (the kitchen display loads it from here as a
// module), and a browser will only load a module from another address if that address says it may.
// The file holds drawing code only, nothing private.
app.use((req, res, next) => { if (req.path === '/seasonal-backdrop.js') res.setHeader('Access-Control-Allow-Origin', '*'); next(); });
// Apple Pay purchases posted by a phone: let in by that phone's key, not by a sign-in.
installTapEndpoint(app);
// The home-screen widget's few figures: let in by that phone's key, not by a sign-in.
installGlanceEndpoint(app);
installAuth(app);
installErrorLog(app);          // the private error log's own routes (behind the sign-in gate)
installTap(app);
installGlance(app);
installRecurring(app);
installBillCalendar(app);
installChanges(app);
installTeam(app);
installHomeValue(app);
installDepreciation(app);
installOdometer(app);
installVin(app);
installPeriod(app);
installUndo(app);

const round = (n) => Math.round(n * 100) / 100;
// A budget month: the calendar month unless the household moved its start day (server/period.js).
const monthBounds = periodBounds;
const validMonth = (m) => (/^\d{4}-\d{2}$/.test(m || '') ? m : periodOf());

// Transactions worth a second look: anything left in "Other", plus payment-app
// transfers (Venmo, Cash App), which are often really haircuts or groceries.
export const NEEDS_REVIEW = "(c.name = 'Other' OR (c.kind = 'transfer' AND (t.merchant LIKE '%Venmo%' OR t.merchant LIKE '%Cash App%')))";

const TX_SELECT = `
  SELECT t.id, t.date, t.merchant, t.amount, t.notes, t.category_id, t.account_id, t.manual, t.pending, t.waiting, t.settled_at, t.deduct_pct, t.deduct_kind, t.gig_id, t.cost_kind,
         -- A split purchase (server/splits.js): how many parts it has, and the whole amount the bank charged.
         t.split_of, (SELECT COUNT(*) FROM transactions k WHERE k.split_of = t.id) parts, t.left_out IS NOT NULL left_out, (t.acct_out IS NOT NULL AND t.acct_out != t.category_id) acct_out, a.off_budget acct_off,
         (SELECT 1 FROM receipts r WHERE r.transaction_id = COALESCE(t.split_of, t.id)) receipt,
         (SELECT ROUND(p.amount + COALESCE((SELECT SUM(k.amount) FROM transactions k WHERE k.split_of = p.id), 0), 2) FROM transactions p WHERE p.id = COALESCE(t.split_of, t.id)) whole,
         c.name category, c.icon, c.color, c.kind, c.key cat_key, a.name account
  FROM transactions t JOIN categories c ON c.id = t.category_id JOIN accounts a ON a.id = t.account_id`;

app.get('/api/months', (_req, res) => {
  // The current month is always offered, so a household with no purchases yet still sees its
  // dashboard (balances, forecast, budgets) and not an empty page.
  const seen = db.prepare(`SELECT DISTINCT ${periodSql('date')} m FROM transactions ORDER BY m DESC`).all().map((r) => r.m);
  res.json([...new Set([periodOf(), ...seen])].sort().reverse());
});

app.get('/api/categories', (_req, res) => {
  res.json(db.prepare('SELECT * FROM categories ORDER BY sort').all());
});

/** Everything the dashboard shows for one month. Also feeds the recap. */
function summaryFor(monthArg) {
  const month = validMonth(monthArg);
  applyDuePlans();   // budgets planned ahead for a month that has now begun (server/budgetplan.js)
  const { start, end, days, y, mo } = monthBounds(month);
  const today = iso(new Date());
  const isCurrent = periodOf(today) === month;
  // Days are counted from the month's own first day, which is the 1st unless the start day was moved.
  const lastDay = isCurrent ? dayIndex(today, start) : days;

  const categories = db.prepare(`
    SELECT c.id, c.name, c.icon, c.color, c.fixed, c.budget, c.hidden, c.group_id, COALESCE(-SUM(t.amount), 0) spent
    FROM categories c LEFT JOIN transactions t ON t.category_id = c.id AND t.date >= ? AND t.date < ?
    WHERE c.kind = 'expense' GROUP BY c.id ORDER BY c.sort`).all(start, end)
    .map((c) => ({ ...c, spent: round(c.spent) }));
  // A month that hasn't begun shows the amounts planned for it, where any were typed.
  const planned = plannedFor(month);
  if (planned) for (const c of categories) if (c.id in planned) { c.budget = planned[c.id]; c.planned = true; }
  // A category that carries over (server/rollover.js) has this month's budget raised by what was left in
  // earlier months, or lowered by what was overspent. `budget` is what the month really has to spend, so
  // every total, meter and pace line follows; `base` is the monthly amount as typed, and `carry` the difference.
  // In the zero-based mode (server/zero.js) a category's budget for the month is what it has been given:
  // what it carried in plus what was assigned this month. `base` is this month's assignment.
  const zero = zeroFor(month);
  const carried = zero ? {} : carryInto(month);
  for (const c of categories) {
    if (zero) {
      const z = zero.cats[c.id] || { assigned: 0, carryIn: 0 };
      c.zero = true; c.base = z.assigned; c.carry = z.carryIn; c.rollover = false;
      c.budget = Math.max(0, round(z.assigned + z.carryIn));
      continue;
    }
    c.base = c.budget;
    c.rollover = c.id in carried;
    c.carry = carried[c.id] || 0;
    if (c.rollover) c.budget = Math.max(0, round(c.base + c.carry));
  }

  // Categories left out of the budget (server/organize.js): what went out under each this month and what
  // came back. They are in none of the figures below.
  const aside = db.prepare(`
    SELECT c.id, c.name, c.icon, COALESCE(-SUM(CASE WHEN t.amount < 0 THEN t.amount END), 0) out,
           COALESCE(SUM(CASE WHEN t.amount > 0 THEN t.amount END), 0) back
    FROM categories c LEFT JOIN transactions t ON t.category_id = c.id AND t.date >= ? AND t.date < ?
    WHERE c.kind = 'aside' GROUP BY c.id ORDER BY c.sort, c.id`).all(start, end).map((c) => ({ ...c, out: round(c.out), back: round(c.back) }));

  const byDay = Object.fromEntries(db.prepare(`
    SELECT t.date, -SUM(t.amount) s FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE c.kind = 'expense' AND t.date >= ? AND t.date < ? GROUP BY t.date`).all(start, end)
    .map((r) => [dayIndex(r.date, start), r.s]));

  // Budget pace: flexible categories accrue evenly through the month; fixed
  // categories step up on the days their bills are due.
  const recurrings = getRecurrings();
  const flexBudget = categories.filter((c) => !c.fixed).reduce((a, c) => a + c.budget, 0);
  const fixedCats = categories.filter((c) => c.fixed);
  // A bill's days within this budget month. On the calendar that is the bill's own day; with a moved start
  // day the month spans two calendar months, so each is asked and the dates that fall inside are kept.
  const billsIn = (r) => {
    if (startDay() === 1) return inMonth(r, y, mo);
    const out = [];
    for (const [yy, mm] of [[y, mo], mo === 12 ? [y + 1, 1] : [y, mo + 1]]) {
      const last = new Date(yy, mm, 0).getDate();
      for (const b of inMonth(r, yy, mm)) {
        const date = `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(b.day, last)).padStart(2, '0')}`;
        if (date >= start && date < end) out.push({ day: dayIndex(date, start), amount: b.amount });
      }
    }
    return out;
  };
  const paceAt = (d) => {
    let p = (flexBudget * d) / days;
    for (const c of fixedCats) {
      // Yearly bills only count in the month they renew.
      const bills = recurrings.filter((r) => r.category_id === c.id).flatMap((r) => billsIn(r));
      const total = bills.reduce((a, r) => a + r.amount, 0);
      if (!total) p += (c.budget * d) / days;
      else p += (c.budget * bills.filter((r) => r.day <= d).reduce((a, r) => a + r.amount, 0)) / total;
    }
    return round(p);
  };
  const daily = [];
  let cum = 0;
  for (let d = 1; d <= days; d++) {
    cum += byDay[d] || 0;
    daily.push({ day: d, date: addDays(start, d - 1), spent: d <= lastDay ? round(cum) : null, pace: paceAt(d) });
  }

  const spent = round(categories.reduce((a, c) => a + c.spent, 0));
  const budget = round(categories.reduce((a, c) => a + c.budget, 0));
  const income = round(db.prepare(`
    SELECT COALESCE(SUM(t.amount), 0) s FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE c.kind = 'income' AND t.date >= ? AND t.date < ?`).get(start, end).s);

  // An insurance policy's figure is a premium or amount due, not money you have or owe on a loan, so it stays out of net worth.
  const netWorth = round(db.prepare("SELECT SUM(balance) s FROM accounts WHERE type != 'insurance'").get().s);
  const prior = db.prepare("SELECT SUM(balance) s FROM balance_history WHERE account_id NOT IN (SELECT id FROM accounts WHERE type = 'insurance') AND date = ?")
    .get(iso(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1))).s;

  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const upcoming = recurrings.map((r) => {
    const cat = categories.find((c) => c.id === r.category_id);
    // `usual` is the bill's own next date; `once` a change made to that one occurrence (a new day, a new amount).
    const usual = nextDue(r, iso(now)), once = onceFor('bill', r.name, usual);
    return { ...r, usual, next: once?.to || usual, ...(once ? { once } : {}), icon: cat?.icon, category: cat?.name };
  }).sort((a, b) => a.next.localeCompare(b.next));

  const cashflow = [];
  for (let i = 5; i >= 0; i--) {
    const m = iso(new Date(y, mo - 1 - i, 1)).slice(0, 7);
    const b = monthBounds(m);
    const row = db.prepare(`
      SELECT COALESCE(SUM(CASE WHEN c.kind = 'income' THEN t.amount END), 0) income,
             COALESCE(-SUM(CASE WHEN c.kind = 'expense' THEN t.amount END), 0) spending
      FROM transactions t JOIN categories c ON c.id = t.category_id WHERE t.date >= ? AND t.date < ?`).get(b.start, b.end);
    cashflow.push({ month: m, income: round(row.income), spending: round(row.spending) });
  }

  return { aside,
    month, isCurrent, lastDay, days, start, end, startDay: startDay(), spent, budget, income, netWorth,
    netWorthChange: prior ? round(netWorth - prior) : 0,
    paceToday: paceAt(lastDay), categories, daily, upcoming, cashflow,
    recent: db.prepare(`${TX_SELECT} WHERE t.date >= ? AND t.date < ? ORDER BY t.date DESC, t.id DESC LIMIT 7`).all(start, end),
  };
}
app.get('/api/summary', (req, res) => res.json(summaryFor(req.query.month)));

/**
 * What's behind the four dashboard tiles: net worth by account, spending by
 * category and merchant, income by source, and how income less spending came out.
 */
app.get('/api/insight', (req, res) => {
  const s = summaryFor(req.query.month);
  const { start, end, y, mo } = monthBounds(s.month);
  const prevMonth = iso(new Date(y, mo - 2, 1)).slice(0, 7);
  const prev = monthBounds(prevMonth);
  // "By this point last month": the same number of days into the previous month.
  const cutDay = Math.min(s.lastDay, prev.days);
  const prevCut = s.isCurrent ? addDays(prev.start, cutDay) : prev.end;

  const lastByCat = Object.fromEntries(db.prepare(`
    SELECT t.category_id id, -SUM(t.amount) s FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE c.kind = 'expense' AND t.date >= ? AND t.date < ? GROUP BY t.category_id`).all(prev.start, prevCut).map((r) => [r.id, round(r.s)]));
  const categories = s.categories.filter((c) => c.spent || c.budget || lastByCat[c.id])
    .map((c) => ({ ...c, last: lastByCat[c.id] || 0 })).sort((a, b) => b.spent - a.spent);
  const merchants = db.prepare(`
    SELECT t.merchant, COUNT(*) n, -SUM(t.amount) total, MAX(c.icon) icon FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE c.kind = 'expense' AND t.date >= ? AND t.date < ? GROUP BY t.merchant HAVING total > 0 ORDER BY total DESC LIMIT 12`).all(start, end)
    .map((m) => ({ ...m, total: round(m.total) }));
  const largest = db.prepare(`${TX_SELECT} WHERE c.kind = 'expense' AND t.amount < 0 AND t.date >= ? AND t.date < ? ORDER BY t.amount LIMIT 10`).all(start, end);

  const sumKind = (kind, from, to) => round(db.prepare(`
    SELECT COALESCE(SUM(t.amount), 0) s FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE c.kind = ? AND t.date >= ? AND t.date < ?`).get(kind, from, to).s);
  const sources = db.prepare(`
    SELECT t.merchant, c.name category, c.icon, COUNT(*) n, SUM(t.amount) total FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE c.kind = 'income' AND t.date >= ? AND t.date < ? GROUP BY t.merchant, c.id ORDER BY total DESC`).all(start, end)
    .map((r) => ({ ...r, total: round(r.total) }));
  const deposits = db.prepare(`${TX_SELECT} WHERE c.kind = 'income' AND t.date >= ? AND t.date < ? ORDER BY t.date DESC, t.id DESC LIMIT 60`).all(start, end);

  const fixedSpent = round(s.categories.filter((c) => c.fixed).reduce((a, c) => a + c.spent, 0));
  const accounts = db.prepare(`
    SELECT a.id, a.name, a.institution, a.type, a.balance,
      (SELECT h.balance FROM balance_history h WHERE h.account_id = a.id AND h.date >= ? AND h.date < ? ORDER BY h.date LIMIT 1) first,
      (SELECT h.date FROM balance_history h WHERE h.account_id = a.id AND h.date >= ? AND h.date < ? ORDER BY h.date LIMIT 1) since
    FROM accounts a WHERE a.type != 'insurance' ORDER BY a.balance DESC`).all(start, end, start, end);

  res.json({
    month: s.month, isCurrent: s.isCurrent, lastDay: s.lastDay, prevMonth,
    spent: s.spent, budget: s.budget, income: s.income, paceToday: s.paceToday,
    spentLast: -sumKind('expense', prev.start, prevCut), spentLastFull: -sumKind('expense', prev.start, prev.end),
    incomeLast: sumKind('income', prev.start, prevCut), incomeLastFull: sumKind('income', prev.start, prev.end),
    categories, merchants, largest, sources, deposits,
    fixedSpent, flexSpent: round(s.spent - fixedSpent), cashflow: s.cashflow,
    netWorth: s.netWorth, accounts,
  });
});

app.get('/api/transactions', (req, res) => {
  const where = [];
  const args = [];
  if (req.query.month) {
    const b = monthBounds(validMonth(req.query.month));
    where.push('t.date >= ? AND t.date < ?');
    args.push(b.start, b.end);
  }
  if (req.query.category) { where.push('t.category_id = ?'); args.push(Number(req.query.category)); }
  if (req.query.account) { where.push('t.account_id = ?'); args.push(Number(req.query.account)); }
  const own = ownerWhere(String(req.query.who || ''));
  if (own.sql) { where.push(own.sql); args.push(...own.args); }
  if (req.query.claimed) where.push('t.deduct_pct > 0');
  if (req.query.review) where.push(NEEDS_REVIEW);
  if (req.query.q) {
    // A figure typed in the search box (58.20, $58, 1,200) also finds transactions of that amount.
    const figure = /^\$?[\d,]*\.?\d+$/.test(String(req.query.q).trim()) ? String(req.query.q).replace(/[$,]/g, '').trim() : '';
    where.push(`(t.merchant LIKE ? OR t.notes LIKE ?${figure ? " OR printf('%.2f', abs(t.amount)) LIKE ?" : ''})`);
    args.push(`%${req.query.q}%`, `%${req.query.q}%`, ...(figure ? [`${figure}%`] : []));
  }
  const sql = `${TX_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.date DESC, t.id DESC LIMIT 500`;
  res.json(db.prepare(sql).all(...args));
});

// A purchase split across categories keeps the categories it was given: changing every purchase from a merchant leaves it alone.
if (!db.prepare('PRAGMA table_info(transactions)').all().some((c) => c.name === 'left_out')) db.exec('ALTER TABLE transactions ADD COLUMN left_out INTEGER');
// Purchases a merchant-wide change may touch: not split ones, and not ones left out of spending on purpose.
const NOT_SPLIT = 'split_of IS NULL AND left_out IS NULL AND id NOT IN (SELECT split_of FROM transactions WHERE split_of IS NOT NULL)';
// A change made for every purchase from a shop doesn't reach into an account left out of the budget
// (server/offbudget.js): those purchases stay out unless one is filed by hand.
const IN_BUDGET = 'account_id NOT IN (SELECT id FROM accounts WHERE off_budget = 1)';

// Recategorize one or many transactions. With applyToMerchant, every
// transaction from that merchant changes and a rule remembers it for later.
// "It's a refund" on money that came in: file it under the category of the purchase it refunds, so
// it comes off that category's spending (every total nets money in against money out per category).
// The purchase is the most recent one in the last six months from the same merchant, or failing
// that from one whose name shares its first word.
app.post('/api/transactions/:id/refund', (req, res) => {
  const t = db.prepare('SELECT * FROM transactions WHERE id = ?').get(Number(req.params.id));
  if (!t || !(t.amount > 0)) return res.status(404).json({ error: 'That is not money coming in.' });
  const bought = (where, arg) => db.prepare(`SELECT t.merchant, t.date, t.category_id, c.name category FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE t.amount < 0 AND c.kind = 'expense' AND t.date <= ? AND t.date >= date(?, '-180 days') AND ${where} ORDER BY t.date DESC LIMIT 1`).get(t.date, t.date, arg);
  const first = (String(t.merchant).toLowerCase().match(/[a-z0-9]{4,}/) || [''])[0];
  const from = bought('t.merchant = ? COLLATE NOCASE', t.merchant) || (first ? bought('lower(t.merchant) LIKE ?', `${first}%`) : null);
  if (!from) return res.status(404).json({ error: "Ledger couldn't find the purchase this refunds. Choose its category from the menu on this line instead: any spending category works." });
  db.prepare('UPDATE transactions SET category_id = ? WHERE id = ?').run(from.category_id, t.id);
  res.json({ category: from.category, from: `${from.merchant} on ${from.date}` });
});

app.post('/api/transactions/categorize', (req, res) => {
  const { ids = [], category_id, applyToMerchant } = req.body || {};
  if (!db.prepare('SELECT 1 FROM categories WHERE id = ?').get(category_id)) return res.status(400).json({ error: 'Unknown category' });
  // Remember what each transaction was before, so the change can be undone.
  const before = new Map();
  const one = db.prepare('SELECT id, category_id FROM transactions WHERE id = ?');
  for (const id of ids) { const r = one.get(Number(id)); if (r) before.set(r.id, r.category_id); }
  let rule = null;
  if (applyToMerchant) {
    for (const r of db.prepare(`SELECT id, category_id FROM transactions WHERE merchant = ? AND ${NOT_SPLIT} AND ${IN_BUDGET}`).all(applyToMerchant)) if (!before.has(r.id)) before.set(r.id, r.category_id);
    rule = { merchant: applyToMerchant, previous: db.prepare('SELECT category_id FROM rules WHERE merchant = ?').get(applyToMerchant)?.category_id ?? null };
  }
  let changed = 0;
  // Choosing a category by hand for something left out puts it back in, under that category.
  const upd = db.prepare('UPDATE transactions SET category_id = ?, left_out = NULL WHERE id = ?');
  for (const id of ids) changed += upd.run(category_id, Number(id)).changes;
  // Filed as income by hand: that is the household's answer, so the deposit review doesn't ask about it.
  if (db.prepare("SELECT 1 FROM categories WHERE id = ? AND kind = 'income'").get(category_id)) for (const id of ids) db.prepare('UPDATE transactions SET income_ok = 1 WHERE id = ? AND amount > 0').run(Number(id));
  if (applyToMerchant) {
    changed = db.prepare(`UPDATE transactions SET category_id = ? WHERE merchant = ? AND ${NOT_SPLIT} AND ${IN_BUDGET}`).run(category_id, applyToMerchant).changes;
    db.prepare('INSERT INTO rules (merchant, category_id) VALUES (?, ?) ON CONFLICT(merchant) DO UPDATE SET category_id = excluded.category_id')
      .run(applyToMerchant, category_id);
  }
  res.json({ changed, undo: { items: [...before].map(([id, c]) => ({ id, category_id: c })), rule } });
});

// Undo a recategorization: put each transaction back, and the merchant rule with it.
app.post('/api/transactions/restore', (req, res) => {
  const { items = [], rule } = req.body || {};
  const valid = new Set(db.prepare('SELECT id FROM categories').all().map((c) => c.id));
  const upd = db.prepare('UPDATE transactions SET category_id = ? WHERE id = ?');
  let restored = 0;
  for (const it of items.slice(0, 5000)) if (valid.has(Number(it.category_id))) restored += upd.run(Number(it.category_id), Number(it.id)).changes;
  if (rule?.merchant) {
    if (rule.previous != null && valid.has(Number(rule.previous))) db.prepare('INSERT INTO rules (merchant, category_id) VALUES (?, ?) ON CONFLICT(merchant) DO UPDATE SET category_id = excluded.category_id').run(String(rule.merchant), Number(rule.previous));
    else db.prepare('DELETE FROM rules WHERE merchant = ?').run(String(rule.merchant));
  }
  res.json({ restored });
});

// Add a transaction by hand, such as a cash purchase. The amount arrives as a
// positive number; the category decides whether it counts as spending or income.
app.post('/api/transactions', withAddSavepoint((req, res) => {
  const { date, merchant, amount, category_id, account_id, notes } = req.body || {};
  const name = String(merchant || '').trim().slice(0, 120);
  // Rounded to cents once, before any check, so what is checked is what is kept: 0.004 is nothing, and half a
  // cent is a cent whichever way the money went.
  const amt = round(Number(amount));
  const cat = db.prepare('SELECT kind FROM categories WHERE id = ?').get(Number(category_id));
  if (!realDate(date)) return res.status(400).json({ error: 'Choose a date.' });
  if (!name) return res.status(400).json({ error: 'Enter where the money went.' });
  if (!Number.isFinite(amt) || amt <= 0) return res.status(400).json({ error: 'Enter an amount above 0.' });
  if (!cat) return res.status(400).json({ error: 'Choose a category.' });
  const account = db.prepare('SELECT type, manual FROM accounts WHERE id = ?').get(Number(account_id));
  if (!account) return res.status(400).json({ error: 'Choose an account.' });
  // A home or vehicle is a value typed by hand, not somewhere money is spent from.
  if (account.type === 'property' || account.type === 'insurance') return res.status(400).json({ error: "A purchase can't be recorded on that. Choose the account it was paid from." });
  // Entries read from a screenshot say which way the money went; otherwise the category decides.
  const signed = round(req.body.direction === 'in' ? amt : req.body.direction === 'out' ? -amt : cat.kind === 'income' ? amt : -amt);
  // On a bank or card account the bank will list this too, so the entry waits to be replaced by it.
  const waiting = account.type !== 'cash' && !account.manual ? 1 : 0;
  if (waiting && !req.body.force) {
    const dup = db.prepare(`SELECT merchant, date FROM transactions WHERE account_id = ? AND manual = 0 AND abs(amount - ?) < 0.005
      AND date >= date(?, '-1 day') AND date <= date(?, '+${WAITING_DAYS} days') ORDER BY date LIMIT 1`).get(Number(account_id), signed, date, date);
    if (dup) return res.status(409).json({ error: say(req, 'The bank already lists a charge for this amount: {shop} on {date}. Nothing was added.', { shop: dup.merchant, date: dup.date }), duplicate: true });
  }
  const rule = cat.kind === 'expense' && signed < 0 ? db.prepare('SELECT pct, kind, gig_id FROM deduct_rules WHERE ? LIKE merchant ORDER BY length(merchant) DESC LIMIT 1').get(name) : null;
  const r = db.prepare('INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes, manual, waiting, deduct_pct, deduct_kind, gig_id) VALUES (?,?,?,?,?,?,1,?,?,?,?)')
    .run(Number(account_id), date, name, signed, Number(category_id), String(notes || '').slice(0, 500), waiting, rule?.pct ?? 0, rule?.kind ?? 'vipkid', rule?.gig_id ?? null);
  if (cat.kind === 'income' && signed > 0) db.prepare('UPDATE transactions SET income_ok = 1 WHERE id = ?').run(Number(r.lastInsertRowid));
  // The account a purchase was last typed onto, for the whole household: a device that has never added one starts
  // its form there, not on Cash (a second person's first purchases on a shared Ledger landed on Cash, which the
  // forecast doesn't count, 2026-12-02).
  if (getSetting('add_account_last') !== String(account_id)) setSetting('add_account_last', String(account_id));
  res.json({ id: Number(r.lastInsertRowid), waiting: !!waiting, budget: budgetAfter(Number(r.lastInsertRowid)) });
}));

/** What the confirmation after + Add says about the budget:
 *  for spending this budget month in a category with a budget, what that category has left (negative: over), worked out
 *  by summaryFor, the same figures as the Budgets page. `other` marks a purchase filed in Other. Otherwise null: money
 *  in, a transfer or a category left out of the budget, an account left out (its trigger has made the row a transfer),
 *  a date in an earlier budget month, or a category with no budget. */
function budgetAfter(id) {
  // The purchase is already saved: a failure here must never turn the add into an error, or the person taps Add again
  // and has it twice. It goes to the error log and the confirmation says less.
  try { return budgetLeft(id); } catch (e) { noteError('server', 'POST /api/transactions (budget left)', e); return null; }
}

function budgetLeft(id) {
  const t = db.prepare('SELECT t.amount, t.date, t.category_id, c.kind, c.name, COALESCE(c.key, c.name) k FROM transactions t JOIN categories c ON c.id = t.category_id WHERE t.id = ?').get(id);
  if (!t || t.amount >= 0 || t.kind !== 'expense') return null;
  if (t.k === 'Other') return { other: true };
  const month = periodOf();
  if (periodOf(t.date) !== month) return null;
  const c = summaryFor(month).categories.find((x) => x.id === t.category_id);
  if (!c || !(c.budget > 0)) return null;
  return { category: c.name, left: round(c.budget - c.spent) };   // a number; the page writes it with money()
}

// Record a transfer you've made at the bank: money out of one account and into
// another, both waiting for the bank's own entries. Ledger can't move money itself.
app.post('/api/transfers', (req, res) => {
  const { date } = req.body || {};
  const amt = round(Number(req.body?.amount));
  const find = db.prepare("SELECT id, name, type, manual FROM accounts WHERE id = ? AND type NOT IN ('insurance', 'property')");
  const from = find.get(Number(req.body?.from)), to = find.get(Number(req.body?.to));
  if (!from || !to) return res.status(400).json({ error: 'Choose both accounts.' });
  if (from.id === to.id) return res.status(400).json({ error: 'Choose two different accounts.' });
  if (!Number.isFinite(amt) || amt <= 0) return res.status(400).json({ error: 'Enter an amount above 0.' });
  if (!realDate(date)) return res.status(400).json({ error: 'Choose a date.' });
  const cat = db.prepare("SELECT id FROM categories WHERE kind = 'transfer' ORDER BY (name = 'Transfer') DESC, id LIMIT 1").get();
  if (!cat) return res.status(400).json({ error: 'There is no transfer category to file this under.' });
  const ins = db.prepare('INSERT INTO transactions (account_id, date, merchant, amount, category_id, notes, manual, waiting) VALUES (?,?,?,?,?,?,1,?)');
  const waits = (a) => (a.type !== 'cash' && !a.manual ? 1 : 0);
  const out = Number(ins.run(from.id, date, `Transfer to ${to.name}`, -amt, cat.id, '', waits(from)).lastInsertRowid);
  const into = Number(ins.run(to.id, date, `Transfer from ${from.name}`, amt, cat.id, '', waits(to)).lastInsertRowid);
  // The two halves know each other, so removing one removes both and no half is left behind.
  db.prepare('UPDATE transactions SET pair = ? WHERE id IN (?, ?)').run(out, out, into);
  res.json({ ok: true, from: from.name, to: to.name, amount: amt });
});

// Claim a purchase (or a share of it) as a VIPKid business expense. With
// applyToMerchant, every purchase from that merchant is claimed the same way
// and a rule repeats it on future ones.
app.post('/api/transactions/deduct', (req, res) => {
  const { id, applyToMerchant } = req.body || {};
  const pct = Number(req.body?.pct);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return res.status(400).json({ error: 'Enter a share from 0 to 100.' });
  const kind = req.body?.kind === 'teaching' ? 'teaching' : 'vipkid';
  // Which side gig it is for (server/gigreport.js): none for the first gig, else an extra gig's id.
  const gigFor = kind === 'vipkid' && Number(req.body?.gig) > 0 && db.prepare('SELECT 1 FROM extra_gigs WHERE id = ?').get(Number(req.body.gig)) ? Number(req.body.gig) : null;
  let changed = 0;
  if (applyToMerchant) {
    changed = db.prepare('UPDATE transactions SET deduct_pct = ?, deduct_kind = ?, gig_id = ? WHERE merchant = ? AND amount < 0').run(pct, kind, gigFor, applyToMerchant).changes;
    if (pct > 0) db.prepare('INSERT INTO deduct_rules (merchant, pct, kind, gig_id) VALUES (?, ?, ?, ?) ON CONFLICT(merchant) DO UPDATE SET pct = excluded.pct, kind = excluded.kind, gig_id = excluded.gig_id').run(applyToMerchant, pct, kind, gigFor);
    else db.prepare('DELETE FROM deduct_rules WHERE merchant = ?').run(applyToMerchant);
  } else {
    changed = db.prepare('UPDATE transactions SET deduct_pct = ?, deduct_kind = ?, gig_id = ? WHERE id = ? AND amount < 0').run(pct, kind, gigFor, Number(id)).changes;
  }
  res.json({ changed });
});

app.delete('/api/transactions/:id',(req, res) => {
  const mine = db.prepare('SELECT * FROM transactions WHERE id = ? AND manual = 1').get(Number(req.params.id));
  const pair = mine?.pair;
  // Everything that goes with it is remembered for ten minutes, so "Undo" can put it all back.
  const going = mine ? [
    { table: 'transactions', row: mine },
    ...(pair != null ? db.prepare('SELECT * FROM transactions WHERE pair = ? AND manual = 1 AND id != ?').all(pair, mine.id) : []).map((row) => ({ table: 'transactions', row })),
    ...db.prepare('SELECT * FROM transactions WHERE split_of = ?').all(mine.id).map((row) => ({ table: 'transactions', row })),
    ...db.prepare('SELECT * FROM receipts WHERE transaction_id = ?').all(mine.id).map((row) => ({ table: 'receipts', row })),
  ] : [];
  // Its "That wasn't it" marks (card credits, Recurring) go with it by a trigger (change 5); Undo brings them back.
  const gone = going.filter((g) => g.table === 'transactions').map((g) => g.row.id);
  for (const id of gone) {
    going.push(...db.prepare('SELECT * FROM card_credit_not WHERE transaction_id = ?').all(id).map((row) => ({ table: 'card_credit_not', row })));
    going.push(...db.prepare('SELECT * FROM bill_unpaired WHERE tx_id = ?').all(id).map((row) => ({ table: 'bill_unpaired', row })));
  }
  const r = db.prepare('DELETE FROM transactions WHERE id = ? AND manual = 1').run(Number(req.params.id));
  if (!r.changes) return res.status(400).json({ error: 'Only transactions you added by hand can be removed.' });
  // The other half of a transfer you recorded goes with it (unless the bank has already taken that half over).
  const both = pair != null && db.prepare('DELETE FROM transactions WHERE pair = ? AND manual = 1').run(pair).changes > 0;
  // Its parts, if it had been split, go with it, and so does a receipt's picture.
  db.prepare('DELETE FROM transactions WHERE split_of = ?').run(Number(req.params.id));
  dropReceipt(req.params.id);
  res.json({ ok: true, both, undo: keepForUndo(mine.merchant, going), label: mine.merchant });
});

// "Leave out": a transaction that shouldn't count as spending or income, such as a charge the bank
// posted twice or one that was paid back another way. Nothing is deleted (the bank's feed would only
// bring it back): it is filed under Transfer, which every total in the app already leaves out, and
// the category it had is kept in `left_out` so "Put back" can restore it. Its account balance is not
// changed, because the bank's figure already includes whatever really happened.
app.post('/api/transactions/:id/leave-out', (req, res) => {
  const t = db.prepare('SELECT t.*, c.kind FROM transactions t JOIN categories c ON c.id = t.category_id WHERE t.id = ?').get(Number(req.params.id));
  if (!t) return res.status(404).json({ error: 'That transaction is gone.' });
  if (req.body?.on === false) {
    if (t.left_out == null) return res.status(400).json({ error: "That transaction isn't left out." });
    const back = db.prepare('SELECT id FROM categories WHERE id = ?').get(t.left_out)?.id
      ?? db.prepare("SELECT id FROM categories WHERE COALESCE(key, name) = ?").get(t.amount > 0 ? 'Income' : 'Other')?.id;
    db.prepare('UPDATE transactions SET category_id = ?, left_out = NULL WHERE id = ?').run(back, t.id);
    return res.json({ ok: true });
  }
  if (t.left_out != null) return res.json({ ok: true });
  if (t.kind === 'transfer') return res.status(400).json({ error: "Transfers already don't count as spending." });
  if (t.pending) return res.status(400).json({ error: 'Wait until the bank has posted it.' });
  if (t.split_of || db.prepare('SELECT 1 FROM transactions WHERE split_of = ?').get(t.id)) return res.status(400).json({ error: 'Undo the split first.' });
  const transfer = db.prepare("SELECT id FROM categories WHERE kind = 'transfer' ORDER BY COALESCE(key, name) = 'Transfer' DESC, id LIMIT 1").get()?.id;
  if (!transfer) return res.status(400).json({ error: 'There is no Transfer category to file it under.' });
  // A purchase left out shouldn't stay claimed for tax either.
  db.prepare('UPDATE transactions SET left_out = category_id, category_id = ?, deduct_pct = 0 WHERE id = ?').run(transfer, t.id);
  res.json({ ok: true });
});

app.get('/api/merchant-count',(req, res) => {
  res.json(db.prepare('SELECT COUNT(*) n FROM transactions WHERE merchant = ?').get(String(req.query.merchant || '')));
});

// Kinds of account a purchase is never paid from: a value typed by hand, or a loan.
const NOT_PAID_FROM = ['property', 'insurance', 'auto', 'mortgage', 'loan'];
/** Moves a typed entry to another account, keeping balances, "waiting for the bank" and "left out of the budget" true. */
function moveEntry(t, to) {
  const from = db.prepare('SELECT * FROM accounts WHERE id = ?').get(t.account_id) || {};
  // An account kept by hand counts typed entries newer than its starting balance (server/tap.js). One older than that
  // was already in the balance typed then, so it is taken out of that starting balance as it leaves.
  if (from.manual && from.base_date != null && (from.base_id != null ? t.seq != null && t.seq <= from.base_id : t.date <= from.base_date)) {
    db.prepare('UPDATE accounts SET base_balance = base_balance - ? WHERE id = ?').run(t.amount, from.id);
  }
  // On the new account it is the newest entry, so one kept by hand counts it once from here on.
  db.exec('UPDATE tx_seq SET n = n + 1');
  db.prepare('UPDATE transactions SET seq = (SELECT n FROM tx_seq) WHERE id = ?').run(t.id);
  if (to.manual && to.base_date != null && to.base_id == null && t.date <= to.base_date) {
    db.prepare('UPDATE accounts SET base_balance = base_balance + ? WHERE id = ?').run(t.amount, to.id);
  }
  // Waiting for the bank where the bank will list it, an ordinary entry elsewhere, as when it is typed (POST above).
  const waiting = to.type !== 'cash' && !to.manual ? 1 : 0;
  db.prepare('UPDATE transactions SET account_id = ?, waiting = ? WHERE id = ?').run(to.id, waiting, t.id);
  // Left out of the budget follows the account it is now on (server/offbudget.js).
  const TRANSFER = "(SELECT id FROM categories WHERE kind = 'transfer' ORDER BY COALESCE(key, name) = 'Transfer' DESC, id LIMIT 1)";
  if (!from.off_budget && to.off_budget) {
    db.prepare('UPDATE transactions SET acct_out = category_id WHERE id = ?').run(t.id);
    db.prepare(`UPDATE transactions SET category_id = ${TRANSFER} WHERE id = ? AND category_id IN (SELECT id FROM categories WHERE kind = 'expense')`).run(t.id);
  } else if (from.off_budget && !to.off_budget) {
    db.prepare(`UPDATE transactions SET category_id = acct_out WHERE id = ? AND acct_out IS NOT NULL AND category_id = ${TRANSFER} AND acct_out IN (SELECT id FROM categories)`).run(t.id);
    db.prepare('UPDATE transactions SET acct_out = NULL WHERE id = ?').run(t.id);
  }
}

app.patch('/api/transactions/:id', (req, res) => {
  // Everything asked for is checked before anything is written: an edit that is turned down changes nothing, not
  // just the part after the field that was refused.
  const b = req.body || {}, id = Number(req.params.id);
  const manualOnly = (t, error) => {
    if (!t || !t.manual) return error;
    if (t.split_of || db.prepare('SELECT 1 FROM transactions WHERE split_of = ?').get(t.id)) return 'Undo the split first, then change it.';
    return null;
  };
  // Correcting something you typed in: its name, amount or date. Only entries added by hand, and not
  // ones that have been split (undo the split first), since the bank's own entries are the bank's record.
  let fields = null;
  if (b.merchant !== undefined || b.amount !== undefined || b.date !== undefined) {
    const t = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
    const no = manualOnly(t, 'Only transactions you added by hand can be changed. The bank decides the rest.');
    if (no) return res.status(400).json({ error: no });
    const name = b.merchant !== undefined ? String(b.merchant).trim().slice(0, 120) : t.merchant;
    const amt = b.amount !== undefined ? round(Number(b.amount)) : Math.abs(t.amount);
    const date = b.date !== undefined ? String(b.date) : t.date;
    if (!name) return res.status(400).json({ error: 'Enter a name.' });
    if (!Number.isFinite(amt) || amt <= 0) return res.status(400).json({ error: 'Enter an amount above 0.' });
    if (!realDate(date)) return res.status(400).json({ error: 'Choose a date.' });
    fields = { name, amount: round(t.amount < 0 ? -amt : amt), date };
  }
  // Another account: a typed purchase put on the wrong card (2026-12-05: Edit must be able to change
  // which account paid). It then behaves as if it had been typed there in the first place.
  let to = null;
  if (b.account_id !== undefined) {
    const t = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
    const no = manualOnly(t, 'Only purchases you added yourself can be moved. Your bank decides where its own entries go.');
    if (no) return res.status(400).json({ error: no });
    const kind = (cid) => db.prepare('SELECT kind FROM categories WHERE id = ?').get(cid)?.kind;
    if (t.pair != null || (kind(t.category_id) === 'transfer' && (t.acct_out == null || kind(t.acct_out) === 'transfer'))) return res.status(400).json({ error: "A transfer can't be moved to another account. Remove it and record it again." });
    to = db.prepare('SELECT * FROM accounts WHERE id = ?').get(Number(b.account_id));
    if (!to || NOT_PAID_FROM.includes(to.type)) return res.status(400).json({ error: "A purchase can't be recorded on that account. Choose the one it was paid from." });
  }
  if (b.notes !== undefined) db.prepare('UPDATE transactions SET notes = ? WHERE id = ?').run(String(b.notes ?? '').slice(0, 500), id);
  if (fields) db.prepare('UPDATE transactions SET merchant = ?, amount = ?, date = ? WHERE id = ?').run(fields.name, fields.amount, fields.date, id);
  if (to) {
    // Read again: the move works from the amount and date as they are now.
    const t = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
    if (to.id !== t.account_id) {
      db.exec('BEGIN');
      try { moveEntry(t, to); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
      refreshBalances();
    }
  }
  // "Keep" on an entry the bank never listed: it stays as an ordinary hand-added transaction.
  if (req.body?.waiting === false) {
    db.prepare('UPDATE transactions SET waiting = 0 WHERE id = ? AND manual = 1').run(Number(req.params.id));
    db.prepare('UPDATE transactions SET waiting = 0 WHERE split_of = ? AND manual = 1').run(Number(req.params.id));
  }
  res.json({ ok: true });
});

const CATEGORY_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948', '#4f8f9c', '#a0672b'];
app.post('/api/categories', (req, res) => {
  const name = String(req.body?.name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const icon = String(req.body?.icon || '').trim().slice(0, 8) || '🏷️';
  const budget = req.body?.budget === undefined || req.body.budget === '' ? 0 : Number(req.body.budget);
  if (!name) return res.status(400).json({ error: 'Enter a name for the category.' });
  if (!Number.isFinite(budget) || budget < 0) return res.status(400).json({ error: 'Enter a budget of 0 or more.' });
  const twin = db.prepare('SELECT hidden FROM categories WHERE lower(name) = lower(?)').get(name);
  if (twin) return res.status(400).json({ error: say(req, twin.hidden ? 'You already have a category called {name}, hidden. Show it again at the foot of the Budgets page.' : 'You already have a category called {name}.', { name }) });
  const count = db.prepare('SELECT COUNT(*) n FROM categories').get().n;
  // New categories sit just above "Other" in lists.
  const other = db.prepare("SELECT sort FROM categories WHERE COALESCE(key, name) = 'Other'").get()?.sort ?? 11;
  const id = Number(db.prepare("INSERT INTO categories (name, icon, color, kind, fixed, budget, sort) VALUES (?, ?, ?, 'expense', 0, ?, ?)")
    .run(name, icon, CATEGORY_COLORS[count % CATEGORY_COLORS.length], round(budget), other - 0.5 + count * 0.001).lastInsertRowid);
  res.json({ id, name, icon });
});

// Remove a category. Everything filed in it moves to Other (or Income, for an income category), so no
// transaction is left without one. The few categories the app itself relies on can't be removed.
app.delete('/api/categories/:id', (req, res) => {
  const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(req.params.id));
  if (!cat) return res.status(404).json({ error: 'That category is no longer there.' });
  if (['Other', 'Income', 'Transfer'].includes(cat.name) || cat.kind === 'transfer') return res.status(400).json({ error: say(req, "{name} can't be removed: Ledger uses it for things that don't fit anywhere else.", { name: cat.name }) });
  if (extraGigs().some((x) => x.categoryId === cat.id)) return res.status(400).json({ error: say(req, "{name} is a side gig's category. Remove that side gig in Settings first.", { name: cat.name }) });
  if (String(cat.id) === getSetting('vipkid_category_id') && gig().on) return res.status(400).json({ error: say(req, "{name} is your side gig's category. Switch the side gig off in Settings first.", { name: cat.name }) });
  const home = db.prepare('SELECT id, name FROM categories WHERE COALESCE(key, name) = ?').get(cat.kind === 'income' ? 'Income' : 'Other');
  if (!home) return res.status(400).json({ error: 'There is nowhere to move its transactions to.' });
  let undoToken = '';
  db.exec('BEGIN');
  try {
    // Kept for Undo: the category and its shop rules go back, and what was filed in it returns to it,
    // unless it has been filed somewhere else in the meantime. Amounts planned for coming months are not kept.
    const txIds = db.prepare('SELECT id FROM transactions WHERE category_id = ?').all(cat.id).map((r) => r.id);
    const billIds = db.prepare('SELECT id FROM recurrings WHERE category_id = ?').all(cat.id).map((r) => r.id);
    const going = [{ table: 'categories', row: cat }, ...db.prepare('SELECT * FROM rules WHERE category_id = ?').all(cat.id).map((row) => ({ table: 'rules', row }))];
    const back = [];
    for (let i = 0; i < txIds.length; i += 400) { const part = txIds.slice(i, i + 400); back.push([`UPDATE transactions SET category_id = ? WHERE category_id = ? AND id IN (${part.map(() => '?').join(',')})`, cat.id, home.id, ...part]); }
    if (billIds.length) back.push([`UPDATE recurrings SET category_id = ? WHERE category_id = ? AND id IN (${billIds.map(() => '?').join(',')})`, cat.id, home.id, ...billIds]);
    undoToken = keepForUndo(cat.name, going, { after: back });
    const moved = db.prepare('UPDATE transactions SET category_id = ? WHERE category_id = ?').run(home.id, cat.id).changes;
    db.prepare('UPDATE recurrings SET category_id = ? WHERE category_id = ?').run(home.id, cat.id);
    db.prepare('DELETE FROM rules WHERE category_id = ?').run(cat.id);
    db.prepare('DELETE FROM categories WHERE id = ?').run(cat.id);
    forgetPlans(cat.id);
    if (String(cat.id) === getSetting('vipkid_category_id')) setSetting('vipkid_category_id', '');
    db.exec('COMMIT');
    res.json({ ok: true, moved, to: home.name, undo: undoToken, label: cat.name });
  } catch (e) {
    db.exec('ROLLBACK');
    res.status(500).json({ error: say(req, "That category couldn't be removed: {why}", { why: sayError(req, e) }) });
  }
});

app.patch('/api/categories/:id', (req, res) => {
  // The name and icon (clicking a category's icon anywhere, or Rename on Budgets), or just the budget.
  if ((req.body?.icon !== undefined || req.body?.name !== undefined) && req.body?.budget === undefined) {
    const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(req.params.id));
    if (!cat) return res.status(404).json({ error: 'That category is gone.' });
    // The icon is checked before the name is written, so an edit that is turned down changes nothing.
    const icon = req.body.icon === undefined ? undefined : [...String(req.body.icon || '').trim()].slice(0, 4).join('');
    if (icon === '') return res.status(400).json({ error: 'Choose an icon.' });
    if (req.body.name !== undefined) {
      const name = String(req.body.name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      if (!name) return res.status(400).json({ error: 'Enter a name for the category.' });
      if (name !== cat.name) {
        // The app itself files things under these three by name, and a side gig's category is named from Settings.
        if (['Other', 'Income', 'Transfer', 'Deposit'].includes(cat.key || cat.name)) return res.status(400).json({ error: say(req, "{name} can't be renamed: Ledger files things there itself.", { name: cat.name }) });
        if ((String(cat.id) === getSetting('vipkid_category_id') && gig().on) || extraGigs().some((x) => x.categoryId === cat.id)) return res.status(400).json({ error: say(req, "{name} is a side gig's category. Rename the side gig in Settings and this follows.", { name: cat.name }) });
        if (db.prepare('SELECT 1 FROM categories WHERE lower(name) = lower(?) AND id != ?').get(name, cat.id)) return res.status(400).json({ error: say(req, 'You already have a category called {name}.', { name }) });
        // Its first name is kept as `key`, which is how automatic filing still finds a built-in category.
        db.prepare('UPDATE categories SET name = ?, key = COALESCE(key, ?) WHERE id = ?').run(name, cat.name, cat.id);
      }
    }
    if (icon !== undefined) db.prepare('UPDATE categories SET icon = ? WHERE id = ?').run(icon, cat.id);
    return res.json({ ok: true });
  }
  // Carry what's left into next month, or stop.
  if (req.body?.rollover !== undefined && req.body?.budget === undefined) {
    const r = setRollover(req.params.id, !!req.body.rollover);
    return r.error ? res.status(400).json(r) : res.json(r);
  }
  const budget = Number(req.body?.budget);
  if (!Number.isFinite(budget) || budget < 0) return res.status(400).json({ error: 'Enter a budget of 0 or more' });
  settleBudgets();   // earlier months keep the budget they had
  db.prepare('UPDATE categories SET budget = ? WHERE id = ?').run(round(budget), Number(req.params.id));
  res.json({ ok: true });
});

app.get('/api/accounts', (_req, res) => {
  const checks = lastChecks();
  const accounts = db.prepare('SELECT * FROM accounts ORDER BY COALESCE(sort, id), id').all().map((a) => ({ ...a, checked: checks[a.id] || null }));
  const history = db.prepare(`
    SELECT date, SUM(CASE WHEN balance > 0 THEN balance ELSE 0 END) assets,
           SUM(CASE WHEN balance < 0 THEN -balance ELSE 0 END) debts, SUM(balance) net
    FROM balance_history WHERE account_id NOT IN (SELECT id FROM accounts WHERE type = 'insurance') GROUP BY date ORDER BY date`).all();
  const counted = accounts.filter((a) => a.type !== 'insurance');
  const net = counted.reduce((a, x) => a + x.balance, 0);
  history.push({
    date: iso(new Date()), net,
    assets: counted.filter((a) => a.balance > 0).reduce((a, x) => a + x.balance, 0),
    debts: -counted.filter((a) => a.balance < 0).reduce((a, x) => a + x.balance, 0),
  });
  res.json({ accounts, history: history.map((h) => ({ ...h, net: round(h.net), assets: round(h.assets), debts: round(h.debts) })) });
});

// One month's money as a flow (the Reports page's "Where the money went"): what came in by income
// category, what went out by spending category (refunds netted, as everywhere), and what was left, or how
// much more went out than came in. Transfers and anything not counted in the budget are in neither side.
app.get('/api/reports/flow', (req, res) => {
  const month = validMonth(String(req.query.month || ''));
  const { start, end } = monthBounds(month);
  const own = ownerWhere(String(req.query.who || ''));
  const mine = own.sql ? ` AND ${own.sql}` : '';
  const sums = (kind, sign) => db.prepare(`
    SELECT c.name, c.color, c.icon, ${sign}SUM(t.amount) amount FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE c.kind = ? AND t.date >= ? AND t.date < ?${mine} GROUP BY c.id HAVING ${sign}SUM(t.amount) > 0.005 ORDER BY amount DESC`).all(kind, start, end, ...own.args)
    .map((r) => ({ name: r.name, color: r.color, icon: r.icon, amount: round(r.amount) }));
  const income = sums('income', ''), spending = sums('expense', '-');
  const inn = round(income.reduce((a, r) => a + r.amount, 0)), out = round(spending.reduce((a, r) => a + r.amount, 0));
  res.json({ month, income, spending, in: inn, out, left: round(Math.max(0, inn - out)), short: round(Math.max(0, out - inn)) });
});

// Each kind of spending as a share of the month's income, for the last several budget months side by side
// (2026-11-28; asked for in a comment on a post about Ledger as "vertical analysis": how income is distributed
// to each expense, and how that shifts from month to month). Figures only: the page works out the
// percentages and never says what a share ought to be.
app.get('/api/reports/shares', (req, res) => {
  const own = ownerWhere(String(req.query.who || ''));
  const mine = own.sql ? ` AND ${own.sql}` : '';
  const by = (kind, sign) => db.prepare(`
    SELECT ${periodSql('t.date')} month, t.category_id id, ${sign}SUM(t.amount) total
    FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE c.kind = ?${mine} GROUP BY month, t.category_id`).all(kind, ...own.args);
  const spent = by('expense', '-'), earned = by('income', '');
  const months = [...new Set([...spent, ...earned].map((r) => r.month))].sort().slice(-6);
  const keep = new Set(months);
  const income = Object.fromEntries(months.map((m) => [m, 0]));
  for (const r of earned) if (keep.has(r.month)) income[r.month] = round(income[r.month] + r.total);
  const cats = new Map(db.prepare("SELECT id, name, icon, color, COALESCE(fixed, 0) fixed FROM categories WHERE kind = 'expense'").all().map((c) => [c.id, c]));
  const rows = new Map();
  for (const r of spent) {
    if (!keep.has(r.month) || !cats.has(r.id)) continue;
    const c = cats.get(r.id);
    if (!rows.has(r.id)) rows.set(r.id, { id: c.id, name: c.name, icon: c.icon, color: c.color, fixed: !!c.fixed, amounts: {} });
    rows.get(r.id).amounts[r.month] = round(r.total);
  }
  const list = [...rows.values()].map((r) => ({ ...r, total: round(months.reduce((a, m) => a + (r.amounts[m] || 0), 0)) }))
    .filter((r) => Math.abs(r.total) > 0.005).sort((a, b) => b.total - a.total);
  res.json({ months, current: periodOf(iso(new Date())), income, rows: list });
});

app.get('/api/reports', (req, res) => {
  // ?who= limits the figures to one adult's accounts, or the shared ones (server/owners.js).
  const own = ownerWhere(String(req.query.who || ''));
  const mine = own.sql ? ` AND ${own.sql}` : '';
  const rows = db.prepare(`
    SELECT ${periodSql('t.date')} month, t.category_id, -SUM(t.amount) total
    FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE c.kind = 'expense'${mine} GROUP BY month, t.category_id ORDER BY month`).all(...own.args);
  const months = {};
  for (const r of rows) (months[r.month] ??= { month: r.month, total: 0, byCategory: {} }),
    (months[r.month].byCategory[r.category_id] = round(r.total)), (months[r.month].total = round(months[r.month].total + r.total));
  const since = iso(new Date(new Date().getFullYear(), new Date().getMonth() - 2, 1));
  const merchants = db.prepare(`
    SELECT t.merchant, -SUM(t.amount) total, COUNT(*) count, c.icon
    FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE c.kind = 'expense' AND t.date >= ?${mine} GROUP BY t.merchant ORDER BY total DESC LIMIT 10`).all(since, ...own.args)
    .map((m) => ({ ...m, total: round(m.total) }));
  res.json({ months: Object.values(months), merchants });
});

// ---- Settings -------------------------------------------------------------

const SETTING_DEFAULTS = {
  // What amounts are written in (server/money.js). Display only: nothing is converted.
  currency: 'USD',
  currency_locale: '',
  // How the household files: joint (married filing jointly), single, or hoh (head of household).
  filing_status: 'joint',
  // The state the household pays income tax to (two letters). Empty until chosen: none is assumed.
  tax_state: '',
  your_salary: '0', spouse_salary: '0', pretax_you: '0', pretax_spouse: '0', kids: '0',
  educators: '0', vipkid_expenses: '0', vipkid_override: '', extra_payment: '', mins_in_budget: '0', debt_order: 'smallest', debt_own: '',
  // Tax taken out of paychecks for the whole year, and estimated payments already sent. Blank until known.
  withheld_fed: '', withheld_ar: '', paid_fed: '', paid_ar: '',
  // '1' when someone in the household is retired: the tax page then says what its estimate leaves out.
  retired: '0',
  // The savings account where money for the VIPKid tax bill is kept (an account id).
  tax_account: '',
  // '1' stops Ledger asking icon services for shops' logos (server/logos.js).
  logos_off: '0',
};
const settings = () => Object.fromEntries(Object.entries(SETTING_DEFAULTS).map(([k, d]) => [k, getSetting(k, d)]));
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

app.get('/api/settings', (_req, res) => res.json(settings()));
// The holidays a household celebrates: the automatic scenes show only these (Settings, Appearance).
const HOLIDAYS = ['newyear', 'lunar', 'valentines', 'stpatricks', 'eid', 'easter', 'july4', 'halloween', 'muertos', 'diwali', 'thanksgiving', 'hanukkah', 'christmas', 'kwanzaa'];
app.put('/api/holidays', (req, res) => {
  const asked = Array.isArray(req.body?.list) ? req.body.list.map(String) : null;
  if (!asked || asked.some((h) => !HOLIDAYS.includes(h))) return res.status(400).json({ error: 'Choose from the holidays listed.' });
  setSetting('holidays', HOLIDAYS.filter((h) => asked.includes(h)).join(' '));
  res.json({ holidays: getSetting('holidays') });
});

app.put('/api/settings', (req, res) => {
  for (const [k, v] of Object.entries(req.body || {})) {
    if (!(k in SETTING_DEFAULTS)) continue;
    const s = String(v ?? '').trim();
    if (k === 'tax_state') { if (!stateChosen(s)) return res.status(400).json({ error: 'Choose a state.' }); setSetting(k, s.toUpperCase()); continue; }
    if (k === 'logos_off') { setSetting(k, s === '1' ? '1' : '0'); continue; }
    if (k === 'currency') { if (!validCurrency(s.toUpperCase())) return res.status(400).json({ error: 'Choose a currency from the list.' }); setSetting(k, s.toUpperCase()); continue; }
    if (k === 'currency_locale') { setSetting(k, validLocale(s) ? s : ''); continue; }
    if (k === 'filing_status') { if (!['joint', 'single', 'hoh', 'separate'].includes(s)) return res.status(400).json({ error: 'Choose how you file.' }); setSetting(k, s); continue; }
    const blankOk = ['vipkid_override', 'extra_payment', 'withheld_fed', 'withheld_ar', 'paid_fed', 'paid_ar', 'tax_account'].includes(k);
    if (s === '' && blankOk) { setSetting(k, ''); continue; }
    if (s === '' || !Number.isFinite(Number(s)) || Number(s) < 0) return res.status(400).json({ error: 'Enter a number of 0 or more.' });
    setSetting(k, s);
  }
  res.json(settings());
});

// ---- Taxes ----------------------------------------------------------------

// ---- More about the household, for the tax estimate (added 2026-11-18) ----
// Kept as one JSON setting, `tax_more`: birth years, dependents with their birth years, other jobs
// this year, retirement and other income, costs that lower tax, and marketplace insurance. All of
// it is optional; a household that fills none in gets the estimate it always had.
const MORE_SHAPE = {
  income: ['ss_you', 'ss_spouse', 'pension_you', 'pension_spouse', 'ira_you', 'ira_spouse', 'unemployment_you', 'unemployment_spouse', 'interest', 'dividends', 'gains', 'rental', 'other', 'support'],
  costs: ['student_loan', 'care', 'college_students', 'college', 'mortgage', 'property_tax', 'giving', 'medical'],
  market: ['benchmark_month', 'advance_month', 'months', 'people'],
};
const SIGNED = ['gains', 'rental'];
function cleanMore(b) {
  const year = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 1900 && n <= TAX_YEAR ? n : ''; };
  const amount = (v, signed) => { const n = Number(v); return Number.isFinite(n) && Math.abs(n) < 1e8 && (signed || n >= 0) ? Math.round(n * 100) / 100 : 0; };
  const out = { born_you: year(b?.born_you), born_spouse: year(b?.born_spouse), last_year_tax: b?.last_year_tax === '' || b?.last_year_tax == null ? '' : amount(b.last_year_tax) };
  out.dependents = (Array.isArray(b?.dependents) ? b.dependents : []).slice(0, 12).map((d) => ({ born: year(d?.born), kind: d?.kind === 'other' ? 'other' : 'child', student: !!d?.student })).filter((d) => d.born !== '');
  out.jobs = (Array.isArray(b?.jobs) ? b.jobs : []).slice(0, 8).map((j) => ({ who: j?.who === 'spouse' ? 'spouse' : 'you', name: String(j?.name || '').trim().slice(0, 40), wages: amount(j?.wages), pretax: amount(j?.pretax) })).filter((j) => j.wages > 0 || j.name);
  for (const [group, keys] of Object.entries(MORE_SHAPE)) out[group] = Object.fromEntries(keys.map((k) => [k, amount(b?.[group]?.[k], SIGNED.includes(k))]));
  out.market.months = Math.min(12, Math.round(out.market.months)); out.market.people = Math.min(15, Math.round(out.market.people));
  return out;
}
const taxMore = () => { try { return cleanMore(JSON.parse(getSetting('tax_more', '{}') || '{}')); } catch { return cleanMore({}); } };
app.get('/api/tax/more', (_req, res) => res.json(taxMore()));
app.put('/api/tax/more', (req, res) => { setSetting('tax_more', JSON.stringify(cleanMore({ ...taxMore(), ...(req.body || {}) }))); res.json(taxMore()); });

// Estimated tax is due in four parts for income nobody withholds from.
const QUARTERS = [[`${TAX_YEAR}-04-15`, 'April 15'], [`${TAX_YEAR}-06-15`, 'June 15'], [`${TAX_YEAR}-09-15`, 'September 15'], [`${TAX_YEAR + 1}-01-15`, 'January 15']];

function taxEstimate() {
  // Asked for by the tax page, the month summary, savings goals and the forecast's tax hold: once per change, per minute.
  return structuredClone(once('taxEstimate', taxEstimateNow, String(Math.floor(Date.now() / 60000))));
}
function taxEstimateNow() {
  const s = settings();
  const m = taxMore();
  const g = gig();
  const now = new Date();
  const yearStart = `${TAX_YEAR}-01-01`, yearEnd = `${TAX_YEAR + 1}-01-01`;
  // Project the full year from the pace so far.
  const elapsed = now.getFullYear() > TAX_YEAR ? 1 : Math.max(1 / 365, (now - new Date(TAX_YEAR, 0, 1)) / (365 * 86400000));
  const received = (catId) => db.prepare('SELECT COALESCE(SUM(amount), 0) total, COUNT(*) n FROM transactions WHERE category_id = ? AND date >= ? AND date < ?').get(catId || -1, yearStart, yearEnd);
  // The first side gig's income category; -1 (no such category) when the household has no side gig.
  const catId = g.categoryId || -1;
  const ytd = received(catId);
  const byMonth = db.prepare('SELECT substr(date,1,7) month, SUM(amount) total FROM transactions WHERE category_id = ? AND date >= ? AND date < ? GROUP BY month ORDER BY month').all(catId, yearStart, yearEnd)
    .map((x) => ({ month: x.month, total: round(x.total) }));
  const projected = round(ytd.total / Math.min(1, elapsed));
  // The first gig: its deposits (or the figure typed over them), plus income that never reached the bank.
  const vipkidIncome = !g.on ? 0 : round((s.vipkid_override !== '' ? num(s.vipkid_override) : projected) + g.cash);
  const deductions = db.prepare('SELECT * FROM deductions ORDER BY id').all();
  const sum = (kind) => round(deductions.filter((d) => d.kind === kind).reduce((a, d) => a + d.amount, 0));
  // Purchases claimed in Transactions count toward business expenses too.
  const claimedFor = (kind) => {
    const r = db.prepare('SELECT COALESCE(SUM(-amount * deduct_pct / 100), 0) total, COUNT(*) n FROM transactions WHERE deduct_pct > 0 AND deduct_kind = ? AND amount < 0 AND date >= ? AND date < ?').get(kind, yearStart, yearEnd);
    return { total: round(r.total), count: r.n };
  };
  const claimedPurchases = { business: claimedFor('vipkid'), teaching: claimedFor('teaching') };
  // Each gig's claimed purchases (and its miles, if the household chose to count them) come off that gig (server/gigreport.js).
  const costsByGig = gigCosts(TAX_YEAR);
  const deductionTotals = {
    business: round(sum('business') + (costsByGig.get(null) || 0)), teaching: round(sum('teaching') + claimedPurchases.teaching.total),
    adjustment: sum('adjustment'), itemized: sum('itemized'),
  };
  // Every gig, with whose it is. Business expenses claimed on purchases come off the gig they were claimed for.
  const first = Math.max(0, vipkidIncome - deductionTotals.business);
  const gigs = !g.on ? [] : [
    { name: g.name, who: g.who, income: vipkidIncome, costs: deductionTotals.business, profit: round(first), received: round(ytd.total) },
    ...extraGigs().map((x) => { const r = received(x.categoryId); const income = round(r.total / Math.min(1, elapsed) + x.cash); const costs = round(x.costs + (costsByGig.get(x.id) || 0)); return { id: x.id, name: x.name, who: x.who, income, costs, profit: round(Math.max(0, income - costs)), received: round(r.total) }; }),
  ];
  const two = s.filing_status === 'joint' || s.filing_status === 'separate';
  const profitOf = (who) => gigs.filter((x, i) => (two ? x.who : 'you') === who).reduce((a, x) => a + x.profit, 0);
  // seYou is on top of the first gig's own figures, which estimateTax takes as yours.
  const firstMine = !g.on || !two || g.who === 'you';
  const seYou = profitOf('you') - (firstMine ? first : 0), seSpouse = two ? profitOf('spouse') : 0;
  const seGross = gigs.slice(1).reduce((a, x) => a + x.income, 0);

  const educators = Math.min(2, Math.max(0, Math.round(num(s.educators))));
  const age = (born) => (born === '' ? null : TAX_YEAR - born);
  // Dependents by age at the end of the year. With none listed, "Children under 17" stands.
  const deps = m.dependents.length ? {
    under17: m.dependents.filter((d) => d.kind === 'child' && age(d.born) < 17).length,
    other: m.dependents.filter((d) => !(d.kind === 'child' && age(d.born) < 17)).length,
    eitc: m.dependents.filter((d) => d.kind === 'child' && (age(d.born) < 19 || (d.student && age(d.born) < 24))).length,
    under13: m.dependents.filter((d) => d.kind === 'child' && age(d.born) < 13).length,
  } : null;
  const jobs = (who, key) => m.jobs.filter((j) => j.who === who).reduce((a, j) => a + j[key], 0);
  const I = m.income, C = m.costs, months = m.market.months || 12;
  const input = (stateTax) => ({
    status: s.filing_status, state: stateOf(s.tax_state),
    yourWages: num(s.your_salary) + jobs('you', 'wages'), spouseWages: num(s.spouse_salary) + jobs('spouse', 'wages'),
    pretaxYou: num(s.pretax_you) + jobs('you', 'pretax'), pretaxSpouse: num(s.pretax_spouse) + jobs('spouse', 'pretax'),
    kids: Math.round(num(s.kids)), vipkidIncome: firstMine ? vipkidIncome : 0, vipkidExpenses: firstMine ? deductionTotals.business : 0,
    adjustments: deductionTotals.adjustment, itemized: deductionTotals.itemized, teaching: deductionTotals.teaching, educators,
    more: {
      seYou, seSpouse, seGross: seGross + (firstMine ? 0 : vipkidIncome), ages: { you: age(m.born_you), spouse: age(m.born_spouse) }, dependents: deps,
      income: { ssYou: I.ss_you, ssSpouse: I.ss_spouse, pensionYou: I.pension_you, pensionSpouse: I.pension_spouse, iraYou: I.ira_you, iraSpouse: I.ira_spouse, unemploymentYou: I.unemployment_you, unemploymentSpouse: I.unemployment_spouse, interest: I.interest, dividends: I.dividends, gains: I.gains, rental: I.rental, other: I.other },
      costs: { studentLoan: C.student_loan, care: C.care, collegeStudents: C.college_students, college: C.college, mortgage: C.mortgage, propertyTax: C.property_tax, stateTax, giving: C.giving, medical: C.medical },
      market: { benchmark: m.market.benchmark_month * months, advance: m.market.advance_month * months, people: m.market.people },
    },
  });
  // State income tax is itself an itemized deduction, so the estimate is run once to find it.
  let estimate = estimateTax(input(0));
  if (C.mortgage + C.property_tax + C.giving + C.medical + deductionTotals.itemized > 0) estimate = estimateTax(input(estimate.with.arTax));
  // Owe or refund at filing, once the year's withholding has been entered.
  const w = estimate.with;
  const filing = {
    // A state with no income tax has no withholding to wait for.
    known: s.withheld_fed !== '' && (s.withheld_ar !== '' || !!STATES[stateOf(s.tax_state)].none),
    federal: round(w.fedIncomeTax + w.seTax - num(s.withheld_fed) - num(s.paid_fed)),
    arkansas: round(w.arTax - num(s.withheld_ar) - num(s.paid_ar)),
  };
  // Quarterly payments: what is left to pay after withholding, spread over the dates still to come.
  // The IRS asks for them when $1,000 or more would be owed at filing; paying 90% of this year's tax
  // (or all of last year's) in time avoids its penalty.
  const today = iso(now);
  const upcoming = QUARTERS.filter(([date]) => date >= today);
  const fedTotal = Math.max(0, w.fedIncomeTax + w.seTax), fedLeft = fedTotal - num(s.withheld_fed) - num(s.paid_fed);
  const arLeft = w.arTax - num(s.withheld_ar) - num(s.paid_ar);
  const lastYear = m.last_year_tax === '' ? null : m.last_year_tax;
  const safe = Math.max(0, Math.min(0.9 * fedTotal, lastYear ?? Infinity) - num(s.withheld_fed) - num(s.paid_fed));
  const quarterly = {
    needed: fedLeft >= 1000, federalLeft: round(Math.max(0, fedLeft)), arkansasLeft: round(Math.max(0, arLeft)), arkansasNeeded: arLeft > 1000,
    toAvoidPenalty: round(safe), basis: lastYear != null && lastYear < 0.9 * fedTotal ? 'last year' : 'this year',
    dates: upcoming.map(([date, label]) => ({ date, label, federal: round(Math.max(0, fedLeft) / upcoming.length), arkansas: round(Math.max(0, arLeft) / upcoming.length) })),
    next: upcoming[0] ? { date: upcoming[0][0], label: upcoming[0][1] } : null,
  };
  // Money put away for the tax bill, against what this year's side income has built up so far.
  const cashAccounts = db.prepare("SELECT id, name, balance, available FROM accounts WHERE type IN ('checking', 'savings') ORDER BY name").all();
  const taxAccount = cashAccounts.find((a) => String(a.id) === s.tax_account);
  const lastDeposit = db.prepare('SELECT date, amount FROM transactions WHERE category_id = ? AND amount > 0 ORDER BY date DESC LIMIT 1').get(catId);
  const receivedAll = gigs.reduce((a, x) => a + x.received, 0);
  const taxSavings = {
    accounts: cashAccounts.map((a) => ({ id: a.id, name: a.name })),
    account: taxAccount ? { id: taxAccount.id, name: taxAccount.name, balance: round(taxAccount.available ?? taxAccount.balance) } : null,
    owedSoFar: round(receivedAll * estimate.setAsideRate),
    lastDeposit: lastDeposit ? { ...lastDeposit, setAside: round(lastDeposit.amount * estimate.setAsideRate) } : null,
  };
  return { gig: { on: g.on, name: g.name }, gigs, more: m, dependents: deps, quarterly, filing, taxSavings, deductions, deductionTotals, claimedPurchases, settings: s, ytd: round(ytd.total), deposits: ytd.n, projected, vipkidIncome, usingOverride: s.vipkid_override !== '', byMonth, ...estimate };
}
app.get('/api/tax', (_req, res) => res.json(taxEstimate()));
app.get('/api/tax/states', (_req, res) => res.json(stateList()));
installTaxPack(app, { taxEstimate });
// Whether VIPKid pay is still being kept for taxes. The target is what's owed at
// filing once the year's withholding has been entered; until then, the tax built
// up on VIPKid income so far.
// The whole tax section can be switched off (2026-11-24: for people outside the United States,
// whose taxes Ledger knows nothing about). Setting `taxes_off` '1': the Taxes page leaves the menus, and
// nothing else in the app leans on the estimate: no pay held back in the forecast, no tax goal figure, no
// tax set aside in the debt plan, no pay stub reminder, no January tax pack.
const taxesOff = () => getSetting('taxes_off') === '1';
app.get('/api/tax/on', (_req, res) => res.json({ on: !taxesOff() }));
app.put('/api/tax/on', (req, res) => { setSetting('taxes_off', req.body?.on ? '0' : '1'); res.json({ on: !taxesOff() }); });

setTaxHoldSource(() => {
  if (taxesOff()) return null;
  const t = taxEstimate();
  const account = t.taxSavings.account;
  if (!account || !gig().on) return null;
  const target = round(Math.max(0, t.filing.known ? t.filing.federal + t.filing.arkansas : t.taxSavings.owedSoFar));
  return { active: account.balance < target, account: account.name, saved: account.balance, target, basis: t.filing.known ? 'filing' : 'vipkid' };
});

// The tax bill a savings goal can follow: what's owed at filing once the year's withholding is known;
// until then, the tax built up so far on side-gig income (which has none taken out). The same figure
// the forecast holds side-gig pay back for.
setTaxTarget(() => {
  if (taxesOff()) return { target: 0, basis: 'none' };
  const t = taxEstimate();
  if (t.filing.known) return { target: round(Math.max(0, t.filing.federal + t.filing.arkansas)), basis: 'filing' };
  if (gig().on) return { target: round(Math.max(0, t.taxSavings.owedSoFar)), basis: 'gig' };
  return { target: 0, basis: 'none' };
});

app.post('/api/deductions', (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 80);
  const amount = Number(req.body?.amount);
  const kind = req.body?.kind;
  if (!name) return res.status(400).json({ error: 'Enter what the deduction is for.' });
  if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Enter an amount above 0.' });
  if (!['business', 'teaching', 'adjustment', 'itemized'].includes(kind)) return res.status(400).json({ error: 'Choose a type.' });
  res.json({ id: Number(db.prepare('INSERT INTO deductions (name, amount, kind) VALUES (?,?,?)').run(name, amount, kind).lastInsertRowid) });
});
app.delete('/api/deductions/:id', (req, res) => {
  db.prepare('DELETE FROM deductions WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// ---- Debt -----------------------------------------------------------------

const DEBT_TYPES = ['credit', 'auto', 'mortgage', 'loan'];
// An amount paid on top of a debt's regular payment every month, come what may (an extra principal payment set up
// with the lender, say; 2026-11-23). It is part of that debt's payment in the plan, and the page says
// what it saves against the regular payment alone.
if (!db.prepare('PRAGMA table_info(accounts)').all().some((c) => c.name === 'extra_monthly')) db.exec('ALTER TABLE accounts ADD COLUMN extra_monthly REAL NOT NULL DEFAULT 0');
// Federal student loans and loan forgiveness (2026-11-23, for a household on a forgiveness plan):
// `min_only` keeps a loan out of the snowball, so the plan pays only its regular payment and never sends
// spare money to it (paying down a balance that will be forgiven is money wasted); `forgive_count` is the
// number of qualifying payments the household read off studentaid.gov, with `forgive_at` the day they typed
// it, so the page can say how far along they are. Ledger never works the count out or says who qualifies.
if (!db.prepare('PRAGMA table_info(accounts)').all().some((c) => c.name === 'min_only')) db.exec('ALTER TABLE accounts ADD COLUMN min_only INTEGER NOT NULL DEFAULT 0; ALTER TABLE accounts ADD COLUMN forgive_count INTEGER; ALTER TABLE accounts ADD COLUMN forgive_at TEXT;');
// A loan that looks like a federal student loan, by its servicer or its name.
const studentLoan = (a) => a.type === 'loan' && /aidvantage|nelnet|mohela|edfinancial|great ?lakes|navient|fedloan|ecsi|dept\.? of ed|department of ed|student/i.test(`${a.institution} ${a.name}`);

/** Pays debts in the given order: minimums on all, everything spare on the first unpaid. */
function snowball(debts, extra, lump = 0) {
  const bal = debts.map((d) => d.balance);
  const paid = debts.map(() => null);
  let interest = 0;
  for (let m = 1; m <= 720 && paid.some((p) => p == null); m++) {
    let pool = extra + (m === 1 ? lump : 0);   // a one-time amount goes in with the first month's payments
    debts.forEach((d, i) => {
      if (bal[i] <= 0) return void (pool += d.min_payment);
      const int = (bal[i] * d.apr) / 1200;
      interest += int;
      bal[i] += int;
      bal[i] -= Math.min(bal[i], d.min_payment);
    });
    for (let i = 0; i < debts.length && pool > 0.005; i++) {
      if (bal[i] <= 0) continue;
      const pay = Math.min(bal[i], pool);
      bal[i] -= pay;
      pool -= pay;
    }
    debts.forEach((_d, i) => { if (paid[i] == null && bal[i] <= 0.005) { paid[i] = m; bal[i] = 0; } });
  }
  return { paid, interest: round(interest) };
}

/** One debt on its own, with extra money arriving from a given month onward. */
function payoffAlone(d, extra = 0, extraFromMonth = 1) {
  let bal = d.balance, interest = 0;
  for (let m = 1; m <= 720; m++) {
    const int = (bal * d.apr) / 1200;
    interest += int;
    bal += int - Math.min(bal + int, d.min_payment + (m >= extraFromMonth ? extra : 0));
    if (bal <= 0.005) return { months: m, interest: round(interest) };
  }
  return { months: null, interest: round(interest) };
}

// What has gone toward a debt so far this month, in however many payments (2026-11-23: some households pay cards in
// parts as money arrives). A card: money in on the card that is filed as a transfer. A loan: money in
// on the loan's own account, or else payments out of checking or savings under the loan's name. A mortgage is
// left out, because its payment from checking includes escrow and would look like an overpayment.
function paidThisMonth(d) {
  if (d.type === 'mortgage') return null;
  const start = `${iso(new Date()).slice(0, 7)}-01`;
  let rows;
  if (d.type === 'credit') {
    rows = db.prepare(`SELECT t.amount, t.date FROM transactions t JOIN categories c ON c.id = t.category_id
      WHERE t.account_id = ? AND t.amount > 0 AND c.kind = 'transfer' AND COALESCE(c.key, c.name) != 'Deposit' AND t.date >= ?`).all(d.id, start);
  } else {
    rows = db.prepare('SELECT amount, date FROM transactions WHERE account_id = ? AND amount > 0 AND date >= ?').all(d.id, start);
    if (!rows.length) rows = db.prepare(`SELECT -t.amount amount, t.date FROM transactions t JOIN accounts a ON a.id = t.account_id
      WHERE a.type IN ('checking', 'savings', 'cash') AND t.amount < 0 AND t.date >= ? AND lower(t.merchant) IN (?, ?)`).all(start, d.name.toLowerCase(), `${d.name.toLowerCase()} payment`);
  }
  if (!rows.length) return { total: 0, count: 0 };
  const total = round(rows.reduce((a, r) => a + r.amount, 0));
  const planned = round((d.min_payment || 0) + (d.extra_monthly || 0));
  return { total, count: rows.length, last: rows.map((r) => r.date).sort().at(-1), planned, over: planned > 0 ? round(Math.max(0, total - planned)) : 0, short: planned > 0 ? round(Math.max(0, planned - total)) : 0 };
}

// A card paid in full every month (2026-11-24: a store card on autopay for the
// whole statement, yet the plan put it first). `paid_full` takes a card out of the payoff order, the
// minimums and the interest sums: its balance is this month's shopping, not a debt being paid down.
if (!db.prepare('PRAGMA table_info(accounts)').all().some((c) => c.name === 'paid_full')) db.exec('ALTER TABLE accounts ADD COLUMN paid_full INTEGER NOT NULL DEFAULT 0');

function debtPlan(tryOut = null) {
  const s = settings();
  const all = db.prepare(`SELECT * FROM accounts WHERE type IN (${DEBT_TYPES.map(() => '?').join(',')}) ORDER BY id`).all(...DEBT_TYPES)
    .map((a) => ({ ...a, balance: round(Math.max(0, -a.balance)) }));
  const full = (d) => d.type === 'credit' && !!d.paid_full;
  const ready = (d) => d.balance > 0 && d.apr != null && d.min_payment > 0 && !full(d);

  // Excess money: typical income, less the budget, taxes to set aside, and debt minimums.
  const since = iso(new Date(new Date().getFullYear(), new Date().getMonth() - 3, 1));
  const until = iso(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const income = round(db.prepare(`SELECT COALESCE(SUM(t.amount), 0) s FROM transactions t JOIN categories c ON c.id = t.category_id
    WHERE c.kind = 'income' AND t.date >= ? AND t.date < ?`).get(since, until).s / 3);
  const budget = round(db.prepare("SELECT COALESCE(SUM(budget), 0) s FROM categories WHERE kind = 'expense'").get().s);
  const taxSetAside = getSetting('taxes_off') === '1' ? 0 : round(taxEstimate().extra / 12);
  const minimums = round(all.filter(ready).reduce((a, d) => a + d.min_payment, 0));
  // Mortgage and loan payments show up as spending in budget categories (Housing,
  // Loan payments). Card payments are transfers, so their minimums are extra.
  const cardMinimums = round(all.filter((d) => ready(d) && d.type === 'credit').reduce((a, d) => a + d.min_payment, 0));
  const minsInBudget = s.mins_in_budget === '1';
  const excessAmount = round(income - budget - taxSetAside - (minsInBudget ? 0 : cardMinimums));
  const usual = s.extra_payment !== '' ? num(s.extra_payment) : Math.max(0, excessAmount);
  // `tryOut` is a what-if (the Debt page's "Try a different plan"): another extra amount, or a one-time sum.
  const extra = tryOut && tryOut.extra != null ? tryOut.extra : usual;
  const lump = tryOut?.lump || 0;

  // Dave Ramsey's debt snowball: smallest balance first, whatever the interest
  // rate. The mortgage waits until everything else is gone.
  // Each debt as it is really paid: its regular payment plus any standing extra.
  const paidAs = (d) => ({ ...d, min_payment: d.min_payment + (d.extra_monthly || 0) });
  const smallest = all.filter((d) => ready(d) && d.type !== 'mortgage' && !d.min_only).sort((a, b) => a.balance - b.balance).map(paidAs);
  // Which order the household follows (the Debt page's "Pay off" choice): smallest balance first unless they
  // chose highest rate first, or an order of their own (a list of account ids; any debt not on it goes last,
  // smallest first). `tryOut.mode` asks for another order without saving it.
  const mode = ['smallest', 'rate', 'own'].includes(tryOut?.mode || s.debt_order) ? (tryOut?.mode || s.debt_order) : 'smallest';
  let mine = [];
  try { mine = JSON.parse(s.debt_own || '[]').map(Number); } catch { mine = []; }
  const place = (d) => { const i = mine.indexOf(d.id); return i < 0 ? 1e6 : i; };
  const ownList = [...smallest].sort((a, b) => place(a) - place(b) || a.balance - b.balance);
  const rateList = [...smallest].sort((a, b) => b.apr - a.apr || a.balance - b.balance);
  const order = mode === 'rate' ? rateList : mode === 'own' ? ownList : smallest;
  const plan = snowball(order, extra, lump);
  const noExtra = snowball(order, 0);
  // The same debts and the same money, paid highest rate first (the "avalanche"), to set beside the plan.
  // Shown as two sets of figures and nothing more: which order to follow is the household's choice.
  const byRate = rateList;
  const rate = snowball(byRate, extra, lump);
  const small = mode === 'smallest' ? plan : snowball(smallest, extra, lump);
  const sumUp = (list, r) => ({ months: r.paid.every((p) => p != null) ? Math.max(0, ...r.paid) : null, interest: r.interest, first: list[0]?.name || '', order: list.map((d) => d.name) });
  const compare = { count: order.length, extra, lump, usual, mode, same: smallest.every((d, i) => d.id === byRate[i].id), smallest: sumUp(smallest, small), rate: sumUp(byRate, rate), chosen: sumUp(order, plan) };
  const done = plan.paid.every((p) => p != null) ? Math.max(0, ...plan.paid) : null;
  const freed = extra + order.reduce((a, d) => a + d.min_payment, 0);

  let neverEnds = false, interestMin = 0, interestPlan = plan.interest;
  const debts = all.map((d) => {
    const base = { id: d.id, name: d.name, institution: d.institution, type: d.type, balance: d.balance, apr: d.apr, min_payment: d.min_payment, manual: d.manual, extra_monthly: d.extra_monthly || 0,
      student: studentLoan(d), paid_full: full(d), min_only: !!d.min_only, forgive_count: d.forgive_count, forgive_at: d.forgive_at, paid: paidThisMonth(d) };
    if (d.balance <= 0) return { ...base, status: 'paid' };
    if (full(d)) return { ...base, status: 'full' };
    if (!ready(d)) return { ...base, status: 'missing' };
    const alone = payoffAlone(d);
    // What the standing extra does by itself: against the regular payment alone, nothing else changing.
    const withExtra = d.extra_monthly > 0 ? payoffAlone(paidAs(d)) : null;
    if (withExtra) base.standing = { extra: d.extra_monthly, months: withExtra.months, sooner: alone.months != null && withExtra.months != null ? alone.months - withExtra.months : null, interestSaved: withExtra.months != null && alone.months != null ? Math.max(0, round(alone.interest - withExtra.interest)) : null };
    // Kept at its regular payment on purpose: no place in the payoff order, and nothing rolled into it.
    if (d.min_only) {
      const mine = withExtra || alone;
      interestMin += alone.interest; interestPlan += mine.interest;
      return { ...base, status: 'ok', minMonths: alone.months, planMonths: mine.months };
    }
    if (d.type === 'mortgage') {
      const mine = withExtra || alone;
      const after = done == null ? mine : payoffAlone(paidAs(d), freed, done + 1);
      interestMin += alone.interest;
      interestPlan += after.interest;
      return { ...base, status: 'ok', minMonths: alone.months, planMonths: after.months, rollover: done == null ? 0 : round(freed) };
    }
    // A payment that doesn't cover the interest never ends, so its interest has no total. Count only what the
    // balance as it stands today would cost until the plan's debt-free month, and say the saving is "at least".
    if (alone.months == null) { neverEnds = true; interestMin += round((d.balance * d.apr) / 1200 * (done || 0)); }
    else interestMin += alone.interest;
    const i = order.findIndex((o) => o.id === d.id);
    return { ...base, status: 'ok', order: i + 1, minMonths: alone.months, planMonths: plan.paid[i], noExtraMonths: noExtra.paid[i] };
  });

  return {
    debts, extra, compare, mode, usingExcess: s.extra_payment === '',
    excess: { income, budget, taxSetAside, minimums: cardMinimums, minsInBudget, amount: excessAmount },
    totals: {
      balance: round(all.reduce((a, d) => a + d.balance, 0)), minimums,
      paidFull: round(all.filter(full).reduce((a, d) => a + d.balance, 0)),
      debtFreeMonths: done, debtFreeNoExtraMonths: noExtra.paid.every((p) => p != null) ? Math.max(0, ...noExtra.paid) : null,
      interestSaved: Math.max(0, round(interestMin - interestPlan)),
      interestSavedAtLeast: neverEnds,
    },
  };
}
// Registered before the plain route so '/api/debts/graph' is not taken for a debt's id.
installDebtGraph(app, { debtPlan });
// "Try a different plan": the payoff figures with another extra amount or a one-time sum. Reads only.
app.get('/api/debts/try', (req, res) => {
  const amount = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 10_000_000 ? Math.round(n * 100) / 100 : null; };
  const extra = req.query.extra === undefined || req.query.extra === '' ? null : amount(req.query.extra);
  const lump = req.query.lump === undefined || req.query.lump === '' ? 0 : amount(req.query.lump);
  if ((req.query.extra !== undefined && req.query.extra !== '' && extra == null) || lump == null) return res.status(400).json({ error: 'Enter amounts of 0 or more.' });
  res.json({ now: debtPlan().compare, tried: debtPlan({ extra, lump }).compare });
});

// The order the household pays its debts in: smallest balance first, highest rate first, or an order of
// their own. A choice only: it changes which debt the plan puts spare money on first, and moves no money.
app.put('/api/debts/order', (req, res) => {
  const mode = String(req.body?.mode || '');
  if (!['smallest', 'rate', 'own'].includes(mode)) return res.status(400).json({ error: 'Choose smallest balance first, highest rate first, or your own order.' });
  // A whole order at once (dragging on the Debt page): it must be the debts in the order now, rearranged.
  if (mode === 'own' && Array.isArray(req.body?.ids)) {
    const now = debtPlan().debts.filter((d) => d.order).map((d) => d.id);
    const ids = req.body.ids.map(Number);
    if (ids.length !== now.length || new Set(ids).size !== ids.length || ids.some((i) => !now.includes(i))) return res.status(400).json({ error: 'That order has changed since. Try again.' });
    setSetting('debt_own', JSON.stringify(ids));
  } else
  if (mode === 'own' && !getSetting('debt_own', '')) setSetting('debt_own', JSON.stringify(debtPlan().debts.filter((d) => d.order).sort((a, b) => a.order - b.order).map((d) => d.id)));
  setSetting('debt_order', mode);
  res.json(debtPlan());
});
app.post('/api/debts/:id/move', (req, res) => {
  const id = Number(req.params.id), up = req.body?.dir === 'up';
  if (!['up', 'down'].includes(req.body?.dir)) return res.status(400).json({ error: 'Say up or down.' });
  // Start from the order on screen now, whichever way it was being worked out.
  const now = debtPlan().debts.filter((d) => d.order).sort((a, b) => a.order - b.order).map((d) => d.id);
  const i = now.indexOf(id);
  if (i < 0) return res.status(404).json({ error: "That debt isn't in the payoff order." });
  const to = up ? i - 1 : i + 1;
  if (to >= 0 && to < now.length) [now[i], now[to]] = [now[to], now[i]];
  setSetting('debt_own', JSON.stringify(now));
  setSetting('debt_order', 'own');
  res.json(debtPlan());
});
app.get('/api/debts', (_req, res) => res.json(debtPlan()));

// Add a debt by hand (a mortgage, or a lender the bank feed doesn't cover).
app.post('/api/accounts', (req, res) => {
  const { name, institution, type, balance, apr, min_payment } = req.body || {};
  const n = String(name || '').trim().slice(0, 80);
  if (!n) return res.status(400).json({ error: 'Enter a name for the debt.' });
  if (!DEBT_TYPES.includes(type)) return res.status(400).json({ error: 'Choose a type.' });
  if (!(Number(balance) > 0)) return res.status(400).json({ error: 'Enter the balance you owe.' });
  if (!(Number(apr) >= 0) || apr === '' || apr == null) return res.status(400).json({ error: 'Enter the interest rate.' });
  if (!(Number(min_payment) > 0)) return res.status(400).json({ error: 'Enter the monthly payment.' });
  const id = Number(db.prepare('INSERT INTO accounts (name, institution, type, balance, apr, min_payment, manual) VALUES (?,?,?,?,?,?,1)')
    .run(n, String(institution || '').trim().slice(0, 80) || 'Added by you', type, -Number(balance), Number(apr), Number(min_payment)).lastInsertRowid);
  // Carry the balance back through the net worth history, so the chart
  // doesn't show the debt appearing overnight.
  const ins = db.prepare('INSERT OR IGNORE INTO balance_history (account_id, date, balance) VALUES (?,?,?)');
  for (const { date } of db.prepare('SELECT DISTINCT date FROM balance_history').all()) ins.run(id, date, -Number(balance));
  res.json({ id });
});

app.patch('/api/accounts/:id', (req, res) => {
  const acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(Number(req.params.id));
  if (!acc || !DEBT_TYPES.includes(acc.type)) return res.status(400).json({ error: "That account isn't a debt." });
  const { apr, min_payment, balance, extra_monthly } = req.body || {};
  const bad = (v) => v !== undefined && (v === '' || !Number.isFinite(Number(v)) || Number(v) < 0);
  if (bad(apr) || bad(min_payment) || bad(balance) || (extra_monthly !== undefined && extra_monthly !== '' && bad(extra_monthly))) return res.status(400).json({ error: 'Enter a number of 0 or more.' });
  // Every part is checked before any is written: an edit that is turned down changes nothing.
  if (req.body?.paid_full !== undefined && acc.type !== 'credit') return res.status(400).json({ error: 'Only a credit card can be marked as paid in full each month.' });
  const forgive = req.body?.forgive_count === undefined ? undefined : req.body.forgive_count === '' || req.body.forgive_count == null ? null : Math.round(Number(req.body.forgive_count));
  if (forgive != null && !(forgive >= 0 && forgive <= 600)) return res.status(400).json({ error: 'Enter the number of qualifying payments, 0 or more.' });
  if (extra_monthly !== undefined) db.prepare('UPDATE accounts SET extra_monthly = ? WHERE id = ?').run(Number(extra_monthly) || 0, acc.id);
  if (req.body?.paid_full !== undefined) db.prepare('UPDATE accounts SET paid_full = ? WHERE id = ?').run(req.body.paid_full ? 1 : 0, acc.id);
  if (req.body?.min_only !== undefined) db.prepare('UPDATE accounts SET min_only = ? WHERE id = ?').run(req.body.min_only ? 1 : 0, acc.id);
  if (forgive !== undefined) db.prepare('UPDATE accounts SET forgive_count = ?, forgive_at = ? WHERE id = ?').run(forgive, forgive == null ? null : iso(new Date()), acc.id);
  if (apr !== undefined) db.prepare('UPDATE accounts SET apr = ? WHERE id = ?').run(Number(apr), acc.id);
  if (min_payment !== undefined) db.prepare('UPDATE accounts SET min_payment = ? WHERE id = ?').run(Number(min_payment), acc.id);
  if (balance !== undefined && acc.manual) {
    // If Ledger keeps this balance itself, the figure you typed becomes the new starting point.
    if (acc.base_id != null) setStart(acc.id, -round(Number(balance)));   // a card made by hand: only what's entered from now on counts
    else {
      db.prepare('UPDATE accounts SET balance = ? WHERE id = ?').run(-Number(balance), acc.id);
      db.prepare('UPDATE accounts SET base_balance = ?, base_date = ? WHERE id = ? AND base_date IS NOT NULL').run(-Number(balance), iso(new Date()), acc.id);
    }
  }
  res.json({ ok: true });
});

// The balance of an account kept by hand, typed in to correct it (Accounts page). What you type becomes
// its new starting point; entries made after that move it.
app.put('/api/accounts/:id/balance', (req, res) => {
  const acc = db.prepare("SELECT * FROM accounts WHERE id = ? AND manual = 1 AND type NOT IN ('cash', 'insurance')").get(Number(req.params.id));
  if (!acc) return res.status(400).json({ error: "Only an account you keep by hand can have its balance typed in. A connected account's balance comes from the bank." });
  const b = Number(req.body?.balance);
  if (req.body?.balance === '' || req.body?.balance == null || !Number.isFinite(b) || b < 0) return res.status(400).json({ error: 'Enter an amount of 0 or more.' });
  setStart(acc.id, [...DEBT_TYPES, 'credit'].includes(acc.type) ? -round(b) : round(b));
  // A home on the monthly lookup that is given a typed value goes back to being kept by hand.
  res.json({ ok: true, autoOff: typedByHand(acc.id) });
});

// Where a property's value is checked (2026-11-27): a link the household saves, to Zillow, their lender's
// home-value report or anywhere else, opened in a new tab when they press it. **Ledger never looks a value
// up itself**: that would mean sending the household's address to another company, and none of them offers
// a way to do it that a self-hosted app may use. The address is never asked for or stored.
if (!db.prepare('PRAGMA table_info(accounts)').all().some((c) => c.name === 'value_link')) db.exec('ALTER TABLE accounts ADD COLUMN value_link TEXT');
app.put('/api/accounts/:id/value-link', (req, res) => {
  const acc = db.prepare("SELECT id FROM accounts WHERE id = ? AND type = 'property'").get(Number(req.params.id));
  if (!acc) return res.status(400).json({ error: 'Only a home, vehicle or other property can have a link like this.' });
  const url = cleanPayLink(req.body?.url);
  if (url === null) return res.status(400).json({ error: 'Enter a web address starting with https://.' });
  db.prepare('UPDATE accounts SET value_link = ? WHERE id = ?').run(url || null, acc.id);
  res.json({ ok: true, url });
});

app.delete('/api/accounts/:id', (req, res) => {
  const acc = db.prepare('SELECT * FROM accounts WHERE id = ? AND manual = 1').get(Number(req.params.id));
  if (!acc || acc.type === 'cash') return res.status(400).json({ error: 'Only accounts you added by hand can be removed.' });
  if (db.prepare('SELECT 1 FROM transactions WHERE account_id = ? LIMIT 1').get(acc.id)) return res.status(400).json({ error: "This account has transactions, so it can't be removed." });
  // Kept for Undo: the account first, then what hangs off it.
  const going = [{ table: 'accounts', row: acc },
    ...['balance_history', 'holdings', 'statement_checks', 'card_credits'].flatMap((t) => db.prepare(`SELECT * FROM ${t} WHERE account_id = ?`).all(acc.id).map((row) => ({ table: t, row }))),
    ...db.prepare('SELECT n.* FROM card_credit_not n JOIN card_credits c ON c.id = n.credit_id WHERE c.account_id = ?').all(acc.id).map((row) => ({ table: 'card_credit_not', row }))];
  // One step: nothing half removed if any of it fails.
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM balance_history WHERE account_id = ?').run(acc.id);
    db.prepare('DELETE FROM holdings WHERE account_id = ?').run(acc.id);
    db.prepare('DELETE FROM statement_checks WHERE account_id = ?').run(acc.id);
    db.prepare('DELETE FROM card_credit_not WHERE credit_id IN (SELECT id FROM card_credits WHERE account_id = ?)').run(acc.id);
    db.prepare('DELETE FROM card_credits WHERE account_id = ?').run(acc.id);
    db.prepare('DELETE FROM accounts WHERE id = ?').run(acc.id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); return res.status(500).json({ error: say(req, "It couldn't be removed: {why}", { why: sayError(req, e) }) }); }
  res.json({ ok: true, undo: keepForUndo(acc.name, going), label: acc.name });
});

installRecap(app, { summaryFor, debtPlan, taxEstimate });
installAi(app);
installHideNames(app);
installCushion(app);
installHaAi(app);
installOtherAi(app);
installHoldings(app);
installReconcile(app);
installDemoCfo(app, { summaryFor, debtPlan });   // a public demo's example answers; nothing on any other copy
installCfo(app, { summaryFor, debtPlan, taxEstimate, goals, investments });
installHighlights(app);   // the side menu's "Feature of the week"
// Loan payments already saved take their loan's name (does nothing once they have it).
nameLoanPayments();
applyNames();
installNames(app, { getRecurrings });
installMail(app, { summaryFor });
installScan(app);
installPasskeys(app, { sessionOf });
installCashflow(app);
installVipkid(app);
installGig(app);
installGigPay(app);
installRules(app);
installMadeUp(app);   // a look around with made-up figures, inside the apps only
installWholeLedger(app, { firstSignIn: (req) => (sessionOf(req)?.person || 0) === 0 });   // the whole Ledger as one file, and bringing one in
installDeposits(app);
installReceipts(app);
installAlerts(app);
installHaSensors(app, { summaryFor });
installPaydays(app);
installPaystub(app);
installStatements(app);
installStatementRemind(app);
installCatSuggest(app);
installOwners(app);
installOffBudget(app);
installOrganize(app);
installBudgetPlan(app);
app.get('/api/currencies', (_req, res) => res.json({ currency: currency(), list: CURRENCIES.map(([code, name]) => ({ code, name })) }));
installUpdateCheck(app);
installPrices(app);
installZero(app);
installPaychecks(app);
installGigReport(app);
installAllowance(app);
installTaxHints(app, {
  kids: () => Math.max(Number(getSetting('kids', '0')) || 0, taxMore().dependents.filter((d) => d.kind === 'child').length),
  costs: () => taxMore().costs,
  // Who a question to the tax preparer is signed by: the adults' first names, where they were given.
  names: () => [getSetting('mail_your_name'), getSetting('spouse_name')].filter(Boolean).join(' and '),
  setCost: (kind, amount) => { const m = taxMore(); m.costs[kind] = amount; setSetting('tax_more', JSON.stringify(cleanMore(m))); },
});
installSetup(app);
installGoals(app);
installSetAside(app);   // "Set aside" beside checking, on Budgets (2026-12-09)
installCardCredits(app);   // what is left of a card's statement credits, on Accounts (2026-12-12)
setSetAsideSource(setAsideTotal);
installSplits(app);
installFamily(app);
// The publisher's own look at the project on GitHub (server/repostats.js) is not part of the public copy.
// Where the file is absent the page is told there is nothing to offer, and Settings shows no such section.
try { (await import('./repostats.js')).installRepoStats(app); }
catch (e) { if (e?.code !== 'ERR_MODULE_NOT_FOUND') throw e; app.get('/api/repo', (_req, res) => res.json({ offered: false })); }
// The same for the publisher's look at the public demo's traffic and likely cost (server/flystats.js).
try { (await import('./flystats.js')).installFlyStats(app); }
catch (e) { if (e?.code !== 'ERR_MODULE_NOT_FOUND') throw e; app.get('/api/fly', (_req, res) => res.json({ offered: false })); }
installFeedback(app);
installLogos(app);
installLogoFinder(app);

// ---- Bank connection (SimpleFIN) --------------------------------------------

const ACCOUNT_TYPES = ['checking', 'savings', 'credit', 'investment', 'hsa', 'auto', 'mortgage', 'loan', 'insurance', 'property'];
// The clock Ledger is working by. "Today", paydays and the email's hour all follow the server's time zone
// (the TZ setting of its container), so this is the way to see which one it really has.
// `needs`: nobody gave this copy a time zone and it has not taken one from a browser yet (server/db.js).
const clock = () => { const now = new Date(); return { zone: Intl.DateTimeFormat().resolvedOptions().timeZone, tz: process.env.TZ || null, today: iso(now), now: now.toString(), given: tzGiven, needs: !tzGiven && !getSetting('time_zone') }; };
app.get('/api/clock', (_req, res) => res.json(clock()));
// The page offers its own zone when `needs` is true. A zone given at start-up always stands; one already
// taken from a browser is only replaced when asked for outright (`change`), so a visitor in another zone
// doesn't move the household's clock.
app.put('/api/clock', (req, res) => {
  const zone = req.body?.zone;
  if (tzGiven) return res.status(409).json({ error: 'This copy was started with a time zone, which is set where Ledger is run.' });
  if (!validZone(zone)) return res.status(400).json({ error: 'That is not a time zone Ledger knows.' });
  if (getSetting('time_zone') && !req.body?.change) return res.json({ ...clock(), changed: false });
  setSetting('time_zone', zone);
  process.env.TZ = zone;
  res.json({ ...clock(), changed: true });
});

// Whether anyone on the network could open this copy with no password. As a Home Assistant add-on nobody
// can: Home Assistant signs people in, and any other address is refused until a Ledger password is set
// (server/auth.js). So no password is asked for there before the bank connection and the rest of Settings.
const openToNetwork = () => HOST !== '127.0.0.1' && process.env.LEDGER_INGRESS !== '1' && !demoMode();   // a demo has no password by design
// `locked`: something already stands between the network and this copy, a Ledger password or, on a family
// copy, the web address's own sign-in (Cloudflare) with no Ledger password. Until 2026-11-24 only a password
// counted, so a household signed in the second way was told to "set a password first" and could not reach
// the token box or most of Settings (found when a household could not connect its bank).
app.get('/api/simplefin', (_req, res) => res.json({ ...simplefin.status(), passwordSet: passwordSet(), locked: claimed(), networkOpen: openToNetwork(), demo: demoMode() || undefined }));

app.post('/api/simplefin/connect', async (req, res) => {
  // Real bank data shouldn't sit on an app anyone on the Wi-Fi can open.
  if (!claimed() && openToNetwork()) return res.status(400).json({ error: 'Set a password first, since other devices on your network can open this app.' });
  if (getSetting('moved_to_app')) return res.status(400).json({ error: simplefin.MOVED_NOTE, moved: true });
  // Each write below, failures included, goes only into the Ledger this began in (server/db.js, ledgerMark); a
  // replacement part-way is answered 409 by the error handler.
  const same = ledgerMark();
  try {
    await simplefin.connect(req.body?.token, same);
  } catch (e) {
    stillSame(same);
    return res.status(400).json({ error: sayError(req, e) });   // nothing was kept: the token box stays as it was
  }
  // The token is traded and kept from here on. If the first reading fails (a bank still to sign in to at SimpleFIN,
  // say), the failure is kept like any other update's, so setup and Settings can say so and offer another token.
  try {
    const result = await simplefin.sync('connect', same);
    stillSame(same);
    setSetting('simplefin_last_error', '');
    res.json({ ok: true, result });
  } catch (e) {
    stillSame(same);
    setSetting('simplefin_last_error', e.message);
    res.status(400).json({ error: sayError(req, e), connected: true });
  }
});
app.post('/api/simplefin/sync', async (req, res) => {
  // Moved to the Ledger app: refused before anything is asked or noted as a failed update.
  if (getSetting('moved_to_app')) return res.status(400).json({ error: simplefin.MOVED_NOTE, moved: true });
  const same = ledgerMark();
  try {
    const result = await simplefin.sync('hand', same);
    stillSame(same);
    setSetting('simplefin_last_error', '');
    res.json({ ok: true, result });
  } catch (e) {
    stillSame(same);
    // Today's allowance used up is not a failed update: the bank's figures are as good as they were.
    if (e.limit) return res.status(429).json({ error: sayError(req, e), limit: true });
    setSetting('simplefin_last_error', e.message);
    res.status(400).json({ error: sayError(req, e) });
  }
});
app.post('/api/simplefin/disconnect', (_req, res) => {
  simplefin.disconnect();
  setSetting('simplefin_last_error', '');   // a failure belonged to the connection just removed
  res.json({ ok: true });
});
// ---- File import ------------------------------------------------------------

app.get('/api/import/accounts', (_req, res) => {
  res.json(db.prepare("SELECT id, name, institution, type, balance FROM accounts WHERE type NOT IN ('cash', 'insurance', 'property') ORDER BY name").all());
});
app.post('/api/import/preview', (req, res) => {
  try { res.json(importer.preview(req.body?.csv, req.body?.flip)); } catch (e) { res.status(400).json({ error: sayError(req, e) }); }
});
app.post('/api/import', (req, res) => {
  try {
    let accountId = req.body?.account_id;
    const fresh = req.body?.new_account;
    if (fresh) {
      const name = String(fresh.name || '').trim().slice(0, 80);
      if (!name) return res.status(400).json({ error: 'Enter a name for the new account.' });
      if (!ACCOUNT_TYPES.includes(fresh.type) || fresh.type === 'property' || fresh.type === 'insurance') return res.status(400).json({ error: 'Choose an account type.' });
      importer.readFile(req.body?.csv, req.body?.flip); // fail before creating the account if the file is unreadable
      accountId = Number(db.prepare('INSERT INTO accounts (name, institution, type, balance, manual) VALUES (?,?,?,0,1)').run(name, 'Imported from a file', fresh.type).lastInsertRowid);
    }
    res.json(importer.importFile(req.body?.csv, req.body?.flip, accountId));
  } catch (e) {
    res.status(400).json({ error: sayError(req, e) });
  }
});

// Rename an account. A blank name puts the bank's own name back.
app.patch('/api/accounts/:id/name', (req, res) => {
  const acc = db.prepare('SELECT id, name, bank_name FROM accounts WHERE id = ?').get(Number(req.params.id));
  if (!acc) return res.status(404).json({ error: 'No such account.' });
  const name = String(req.body?.name ?? '').trim().slice(0, 80);
  const original = acc.bank_name ?? acc.name;
  if (!name || name === original) db.prepare('UPDATE accounts SET name = ?, bank_name = NULL WHERE id = ?').run(original, acc.id);
  else db.prepare('UPDATE accounts SET name = ?, bank_name = ? WHERE id = ?').run(name, original, acc.id);
  res.json({ ok: true });
});

app.patch('/api/accounts/:id/type', (req, res) => {
  if (!ACCOUNT_TYPES.includes(req.body?.type)) return res.status(400).json({ error: 'Choose an account type.' });
  db.prepare('UPDATE accounts SET type = ? WHERE id = ?').run(req.body.type, Number(req.params.id));
  res.json({ ok: true });
});

if (process.env.NODE_ENV === 'production') {
  // Which build this is: a fingerprint of the built page, which changes with every deploy. An open
  // copy of the app asks for it now and then and reloads itself when it has changed (src/main.tsx).
  // It says nothing about the household, so it needs no sign-in.
  const page = path.join(root, 'dist', 'index.html');
  const build = crypto.createHash('sha1').update(fs.readFileSync(page)).digest('hex').slice(0, 12);
  // `app` says how far this Ledger goes for the iPhone, iPad and Mac apps (1: the widget's figures; 2: device
  // notifications and held Apple Pay purchases). Raise it when the apps come to need something new from a server.
  const appLevel = Number.isInteger(Number(process.env.LEDGER_APP_LEVEL)) && process.env.LEDGER_APP_LEVEL !== undefined ? Number(process.env.LEDGER_APP_LEVEL) : 2;
  // For the apps sharing one Ledger (server/data-version.md): which Ledger release's start-up has shaped this data, and
  // the data version this code reads. The marker only ever rises, so a copy saved by an older app on a device that
  // took a newer copy still says it has the newer shape, and a newer device takes it in without restarting.
  const release = ['version', '../version'].map((f) => { try { return fs.readFileSync(path.join(root, f), 'utf8').trim(); } catch { return ''; } }).find(Boolean) || '';
  const dataVersion = (() => { try { return Number(fs.readFileSync(path.join(root, 'server', 'data-version'), 'utf8').trim()) || 1; } catch { return 1; } })();
  const later = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; } return false; };
  if (/^\d+(\.\d+)*$/.test(release)) { const was = getSetting('shaped_by', ''); if (!was || later(release, was)) setSetting('shaped_by', release); }
  app.get('/version.json', (_req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json({ build, app: appLevel, shape: getSetting('shaped_by', '') || release, data: dataVersion }); });
  // The page itself is always checked with the server, so a reload really gets the new one;
  // its scripts and styles have the build in their names and can be kept.
  const fresh = (res) => res.setHeader('Cache-Control', 'no-cache');
  app.use(express.static(path.join(root, 'dist'), { setHeaders: (res, file) => { if (file.endsWith('.html')) fresh(res); } }));
  // An address under /api that no route answers is a mistake, not a page: say so, so a wrong call in the
  // page shows up as an error and is not handed the app's front page (found in a test of the add-on).
  app.use('/api', (_req, res) => res.status(404).json({ error: "Ledger has nothing at that address." }));
  // A script or style file that no longer exists (its name changes with every build) must say so. Until
  // 2026-11-24 it was answered with the page itself, so a phone holding the page from before an update got
  // the page in place of its script and its styles and showed a blank white screen (found on a phone that evening).
  app.use('/assets', (_req, res) => { fresh(res); res.status(404).type('text/plain').send('Not here any more.'); });
  app.use((_req, res) => { fresh(res); res.sendFile(page); });
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ root, server: { middlewareMode: true, allowedHosts: ['.local'] }, appType: 'spa' });
  app.use(vite.middlewares);
}

installErrorHandler(app);      // last: anything a route threw is noted, and answered plainly
simplefin.upgradeCategories();
startAutoSync();
const server = app.listen(PORT, HOST, () => { console.log(`Ledger is running at http://localhost:${PORT}`); resumeReplay(); });

// Asked to stop (a deploy, a Home Assistant backup or update): finish up and leave cleanly. Node running as
// the container's first process takes no notice of the request by default, so it was killed ten seconds
// later, which Home Assistant showed as the add-on being in "error" during every backup (found in a
// backup test, 2026-11-24). The database is closed first, which folds its journal into the file.
let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    console.log('Ledger is stopping.');
    server.close();
    server.closeAllConnections?.();
    try { db.close(); } catch { /* already closed */ }
    process.exit(0);
  });
}

// A Ledger run by the Mac app: if the app that started it goes away without stopping it (it crashed or was
// killed), this server would live on holding the app's port, and the app's next opening would find that old
// server answering in place of its own (seen in testing, 2026-12-02). Asked for by the Mac app alone; never on
// an iPhone or iPad, where the engine runs inside the app itself, nor on any server.
if (process.env.LEDGER_DIE_WITH_PARENT === '1' && HOST === '127.0.0.1') {
  const parent = process.ppid;
  setInterval(() => { if (process.ppid !== parent) process.kill(process.pid, 'SIGTERM'); }, 2000).unref();
}
