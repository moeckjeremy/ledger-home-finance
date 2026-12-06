// A reminder to upload statements (The owner, 2026-11-23: "so I can remember to add the statements going
// forward ... you can get a rough idea of when statements have been posted from all of that data").
//
// Each debt's graph draws its past from `debt_history`, which only grows when someone uploads a statement.
// From the dates already there Ledger learns the day of the month a debt's statement usually closes, and a
// few days after the next one should be out, with nothing loaded for it, that debt is "due". The dashboard
// shows one quiet line naming them and the summary email carries a line about once a month.
//
// Reworked 2026-12-05 at the owner's request: the reminder names each debt's missing MONTHS, with the calendar
// year as the benchmark ("it should reset after the new year"), so the upload pop-up can say what is wanted:
//   * the months counted are this year's, from the debt's first statement loaded this year (or January, if it has
//     earlier ones); months before anything was ever loaded are not asked for (Ledger can't know the debt existed);
//   * in January and February last year's December is asked for too ("a reminder in January, and one more final
//     reminder in February"); after that only this year's months;
//   * one loaded statement is enough to start (it was three);
//   * a debt that is paid off is skipped;
//   * setting `stmt_remind` = '0' switches it off for the whole household (Settings, Notifications, "Statement
//     reminders", or "Don't remind me" on the dashboard's notice). The old 75-day give-up is gone: that switch
//     is the way to stop.
import { db, iso, getSetting, setSetting } from './db.js';
import './debtgraph.js';

const DEBTS = ['credit', 'auto', 'mortgage', 'loan'];
const WAIT_DAYS = 4;      // statements take a few days to appear online
const NEAR_DAYS = 8;      // a loaded point this close to the expected day counts as that statement

const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();
const day = (d) => new Date(`${d}T12:00:00`);
const between = (a, b) => Math.round((b - a) / 86400000);

/** The usual closing day from a debt's recent statement dates: a day of the month, or 'end' for the last few days. */
function usualDay(dates) {
  const recent = dates.slice(-6).map(day);
  const late = recent.filter((d) => daysIn(d.getFullYear(), d.getMonth()) - d.getDate() <= 2).length;
  if (late > recent.length / 2) return 'end';
  const days = recent.map((d) => d.getDate()).sort((a, b) => a - b);
  return days[Math.floor(days.length / 2)];
}

/** The most recent day, not after `now`, on which a statement would have closed. */
function lastExpected(usual, now) {
  for (let back = 0; back < 3; back++) {
    const y = now.getFullYear(), m = now.getMonth() - back;
    const first = new Date(y, m, 1, 12);
    const dim = daysIn(first.getFullYear(), first.getMonth());
    const d = new Date(first.getFullYear(), first.getMonth(), usual === 'end' ? dim : Math.min(usual, dim), 12);
    if (d <= now) return d;
  }
  return null;
}

export const stmtRemindOn = () => getSetting('stmt_remind', '1') !== '0';

/** The day a statement for month `m` (0-11) of year `y` would close, given the usual closing day. */
function closeIn(usual, y, m) {
  const dim = daysIn(y, m);
  return new Date(y, m, usual === 'end' ? dim : Math.min(usual, dim), 12);
}
/** Debts with statements still to upload: each with `missing`, the months ('YYYY-MM') whose statement should be out. */
export function statementsDue(now = new Date()) {
  if (!stmtRemindOn()) return [];
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const year = today.getFullYear();
  const accounts = db.prepare(`SELECT id, name, balance FROM accounts WHERE type IN (${DEBTS.map(() => '?').join(',')}) ORDER BY name`).all(...DEBTS);
  const out = [];
  for (const a of accounts) {
    if (!(a.balance < -0.005)) continue; // nothing owed
    const dates = db.prepare('SELECT date FROM debt_history WHERE account_id = ? AND extra = 0 ORDER BY date').all(a.id).map((r) => r.date);
    if (!dates.length) continue;
    const usual = usualDay(dates);
    const loaded = dates.map(day);
    const first = loaded[0];
    // The months to look at: last December while it is January or February, then this year's from January,
    // or from the month of the first statement ever loaded if that came later.
    const months = [];
    if (today.getMonth() <= 1) months.push([year - 1, 11]);
    const from = first.getFullYear() < year ? 0 : first.getMonth();
    for (let m = from; m <= today.getMonth(); m++) months.push([year, m]);
    const missing = [], closes = [];
    for (const [y, m] of months) {
      const close = closeIn(usual, y, m);
      if (close < new Date(first.getFullYear(), first.getMonth(), 1, 12)) continue;   // before anything was loaded
      if (between(close, today) < WAIT_DAYS) continue;                              // not out yet, or too soon to tell
      if (loaded.some((d) => Math.abs(between(d, close)) <= NEAR_DAYS)) continue;    // that statement is in
      // A close less than 20 days after the newest statement can't be a new one (statements are monthly): with one
      // statement to learn from, the usual day may be a little off, and the reminder must not fire straight away.
      const newest = loaded[loaded.length - 1];
      if (close > newest && between(newest, close) < 20) continue;
      missing.push(`${y}-${String(m + 1).padStart(2, '0')}`);
      closes.push(iso(close));
    }
    if (!missing.length) continue;
    out.push({ id: a.id, name: a.name, missing, closes, expected: iso(closeIn(usual, ...missing[missing.length - 1].split('-').map((x, i) => (i ? Number(x) - 1 : Number(x))))), last: dates[dates.length - 1] });
  }
  return out;
}

export function installStatementRemind(app) {
  // A statement typed in by hand (2026-12-05, the owner: a way in for people without AI). It writes the same point a
  // read statement does (server/statements.js), so the graph and this reminder both count it. Rate and minimum are
  // left alone. No AI and nothing sent anywhere.
  app.post('/api/debts/:id/statement', (req, res) => {
    const acc = db.prepare('SELECT id, type FROM accounts WHERE id = ?').get(Number(req.params.id));
    if (!acc || !DEBTS.includes(acc.type)) return res.status(404).json({ error: "That isn't a debt Ledger knows." });
    const b = req.body || {};
    const date = String(b.date || '');
    const when = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00`) : null;
    if (!when || Number.isNaN(when.getTime()) || iso(when) !== date) return res.status(400).json({ error: 'Enter the statement date.' });
    if (when > new Date() || when.getFullYear() < 2000) return res.status(400).json({ error: "That date can't be right for a statement." });
    const money = (v, need) => {
      if (v === undefined || v === null || v === '') return need ? NaN : null;
      const n = typeof v === 'number' ? v : Number(String(v).replace(/[$,\s]/g, ''));
      return Number.isFinite(n) && n >= 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : NaN;
    };
    const balance = money(b.balance, true), payment = money(b.payment), interest = money(b.interest);
    if (Number.isNaN(balance)) return res.status(400).json({ error: 'Enter the closing balance from the statement.' });
    if (Number.isNaN(payment)) return res.status(400).json({ error: 'Enter the payment as an amount, or leave it blank.' });
    if (Number.isNaN(interest)) return res.status(400).json({ error: 'Enter the interest as an amount, or leave it blank.' });
    const paid = payment ?? 0, charged = interest ?? 0;
    if (charged > balance + paid) return res.status(400).json({ error: 'The interest is more than the balance and payment together. Check the figures.' });
    const firstRec = db.prepare('SELECT MIN(date) d FROM debt_history WHERE account_id = ? AND extra = 0').get(acc.id)?.d;
    if (firstRec && when < new Date(new Date(`${firstRec}T12:00:00`).setFullYear(new Date(`${firstRec}T12:00:00`).getFullYear() - 3))) return res.status(400).json({ error: "That date is years before this debt's other statements. Check the year." });
    // Typing a month again replaces what is there for it (a statement within NEAR_DAYS), so a typo is fixed by retyping.
    const near = db.prepare('SELECT date FROM debt_history WHERE account_id = ? AND extra = 0').all(acc.id).map((r) => r.date)
      // Only the one statement for the same month: the nearest point within NEAR_DAYS whose month is the typed one,
      // so a date typed a week off never swallows the neighbouring month's statement (the main builder, 2026-12-05).
      .filter((x) => x.slice(0, 7) === date.slice(0, 7) && Math.abs(between(day(x), when)) <= NEAR_DAYS)
      .sort((a, b) => Math.abs(between(day(a), when)) - Math.abs(between(day(b), when)))
      .slice(0, 1);
    const replaced = near.length > 0;
    // On a card the payment is what came off the balance; on a loan, what went to principal is the payment less interest.
    const principal = acc.type === 'credit' ? paid : Math.max(0, Math.round((paid - charged) * 100) / 100);
    db.exec('BEGIN');
    try {
      for (const x of near) db.prepare('DELETE FROM debt_history WHERE account_id = ? AND extra = 0 AND date = ?').run(acc.id, x);
      db.prepare('INSERT INTO debt_history (account_id, date, extra, principal, interest, balance) VALUES (?,?,0,?,?,?) ON CONFLICT(account_id, date, extra) DO UPDATE SET principal = excluded.principal, interest = excluded.interest, balance = excluded.balance')
        .run(acc.id, date, principal, charged, balance);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    res.json({ ok: true, replaced, due: statementsDue() });
  });
  app.get('/api/statements/remind', (_req, res) => res.json({ on: stmtRemindOn(), due: statementsDue() }));
  app.put('/api/statements/remind', (req, res) => {
    setSetting('stmt_remind', req.body?.on === false ? '0' : '1');
    res.json({ on: stmtRemindOn(), due: statementsDue() });
  });
}
