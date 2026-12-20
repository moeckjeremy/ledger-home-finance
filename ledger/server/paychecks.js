// Plan by paycheck (2026-12-07). A second way to read the Budgets page, for a household paid every week or two
// that plans each paycheck: which bills each coming paycheck covers, and what's left after them. Asked for by a
// person in a public budgeting group whose monthly-only app put a January bill, covered from the last December
// paycheck, into January's budget.
//
// It is a reading of the checking forecast (server/cashflow.js, outlook()), not a second forecast: the paydays,
// the bills, their amounts and their "just this time" changes are all the forecast's own. A bill belongs, unless
// moved, to the last paycheck on or before its due day. "Pay from an earlier paycheck" moves it to the one or two
// before, for that one time (its due month) or every time; it changes this plan only. The bill's due date, the
// forecast and the bills calendar are untouched, because the money still leaves when the bank takes it.
//
// With "give every dollar a job" on, a bill moved onto a paycheck in an earlier budget month offers to set its
// amount aside in that month (server/zero.js), so the later charge is already covered. Only when tapped.
//
// Everyday spending isn't split across paychecks: "left after these bills" is the pay less the bills on it.
//
//   table paycheck_moves  (name, period: the due month 'YYYY-MM' or '*' for every time, back: 1 or 2)
//   table paycheck_aside  (name, period): set-asides already made, so the offer isn't repeated
import { db, iso, getSetting } from './db.js';
import { outlook, billPeriod } from './cashflow.js';
import './zero.js';
import { getRecurrings } from './recurring.js';
import { periodOf } from './period.js';
import { noteError } from './errorlog.js';

// Its two tables are made by database change 1 (server/migrations.js).

const round = (n) => Math.round(n * 100) / 100;
const addDays = (d, n) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return iso(x); };
/** How far ahead the plan looks: far enough that monthly pay still shows two paychecks whole. */
const REACH = 75;
/** At most this many paychecks are shown. */
const CARDS = 6;

/** Whether any payday is set up, so the page knows whether to offer this view at all. */
export const hasPaydays = () => !!db.prepare('SELECT 1 FROM pay_schedules LIMIT 1').get();

export function paycheckPlan() {
  const today = iso(new Date());
  if (!hasPaydays()) return { has: false, cards: [] };
  const o = outlook({ until: addDays(today, REACH) });
  // Gig pay held back for taxes isn't there to spend, so it isn't a paycheck here.
  const pays = o.events.filter((e) => e.kind === 'pay' && !e.aside);
  const days = [...new Set(pays.map((p) => p.date))].sort();
  // A bill on a credit card is paid with the card's payment, which is in the list itself.
  const bills = o.events.filter((e) => (e.kind === 'bill' || e.kind === 'card' || e.kind === 'transfer') && !e.onCard);
  const moves = new Map(db.prepare('SELECT name, period, back FROM paycheck_moves').all().map((r) => [`${r.name}|${r.period}`, r.back]));
  const asides = new Set(db.prepare('SELECT name, period FROM paycheck_aside').all().map((r) => `${r.name}|${r.period}`));
  const cats = new Map(getRecurrings().map((r) => [r.name, r.category_id]));
  const zeroOn = getSetting('zero_on') === '1', zeroFrom = getSetting('zero_from');

  // Only paychecks whose stretch is known in full: the last payday in reach has no "next" to end it.
  const shown = Math.min(CARDS, Math.max(0, days.length - 1));
  const cards = [{ before: true, date: today, until: days[0] || null, names: [], amount: round(o.balance), estimate: false, bills: [] },
    ...days.slice(0, shown).map((date, i) => {
      const here = pays.filter((p) => p.date === date);
      return { date, until: days[i + 1], names: here.map((p) => p.name), amount: round(here.reduce((a, p) => a + p.amount, 0)), estimate: here.some((p) => p.estimate), bills: [] };
    })];
  const lastDay = shown ? days[shown] : days[0] || addDays(today, 21);

  // One bill's stored move can never take the whole plan down (2026-12-12): if placing it fails, it
  // goes on its own paycheck as if never moved, the error is noted, and the page can still offer "Put back".
  const place = (b, plain) => {
    let natural = -1;
    for (let i = 0; i < shown; i++) if (days[i] <= b.date) natural = i;
    const period = billPeriod(b.name, b.key);
    const once = moves.get(`${b.name}|${period}`), every = moves.get(`${b.name}|*`);
    // Never further back than the next paycheck (audit packet C): "2 earlier, every time" on an occurrence whose
    // own paycheck is only the second one reached before today, so the card was missing and the whole plan answered 500
    // until the move was undone, which the page could no longer offer. It is paid from as far back as it can go.
    const back = natural < 0 || plain ? 0 : Math.min(once ?? every ?? 0, natural);
    const at = natural - back;   // -1: a paycheck already in, so it's paid from what's in checking now
    const card = cards[at + 1];
    const row = {
      name: b.name, key: b.key, date: b.date, amount: round(-b.amount), icon: b.icon, kind: b.kind, estimate: !!b.estimate, alreadyOut: !!b.alreadyOut,
      ...(back ? { moved: { back, every: once == null, from: at >= 0 ? days[at] : null } } : {}),
      // The paychecks before its own that it could be paid from instead (never one already in).
      earlier: natural > 0 ? [1, 2].filter((n) => natural - n >= 0).map((n) => ({ back: n, date: days[natural - n] })) : [],
    };
    const cat = cats.get(b.name);
    if (zeroOn && back && at >= 0 && cat) {
      const from = periodOf(days[at]), to = periodOf(b.date);
      if (from < to && from >= zeroFrom) row.aside = { month: from, amount: row.amount, done: asides.has(`${b.name}|${b.key.slice(0, 7)}`) };
    }
    card.bills.push(row);
  };
  for (const b of bills) {
    if (b.date >= lastDay) continue;
    try { place(b, false); } catch (e) {
      noteError('server', '/api/paychecks', e);
      place(b, true);
    }
  }
  for (const c of cards) {
    // A bill already on its way out has left checking: it stays listed, but no paycheck pays it again.
    const out = round(c.bills.filter((b) => !b.alreadyOut).reduce((a, b) => a + b.amount, 0));
    Object.assign(c, { billsTotal: out, left: round(c.amount - out) });
  }
  // The "until the next paycheck" card is only worth a place when something is due before then.
  return { has: true, today, cards: cards.filter((c) => !c.before || c.bills.length), basis: o.basis };
}

export function installPaychecks(app) {
  app.get('/api/paychecks', (_req, res) => res.json(paycheckPlan()));

  // "Pay from an earlier paycheck": back 1 or 2 paychecks, this time (the due month) or every time; back 0 puts it back.
  app.put('/api/paychecks/move', (req, res) => {
    const name = String(req.body?.name || '').slice(0, 200), key = String(req.body?.key || ''), back = Number(req.body?.back), every = !!req.body?.every;
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(key) || ![0, 1, 2].includes(back)) return res.status(400).json({ error: 'That bill or paycheck could not be found.' });
    const period = billPeriod(name, key);
    db.prepare('DELETE FROM paycheck_moves WHERE name = ? AND period = ?').run(name, period);
    if (back === 0) db.prepare("DELETE FROM paycheck_moves WHERE name = ? AND period = '*'").run(name);
    else db.prepare('INSERT INTO paycheck_moves (name, period, back) VALUES (?, ?, ?) ON CONFLICT(name, period) DO UPDATE SET back = excluded.back').run(name, every ? '*' : period, back);
    // Old one-time moves are no use once their month has gone.
    db.prepare("DELETE FROM paycheck_moves WHERE period <> '*' AND period < ?").run(addDays(iso(new Date()), -62).slice(0, 7));
    res.json(paycheckPlan());
  });

  // "Set aside $X for Rent in December": adds the bill's amount to what its category is given in that month.
  app.post('/api/paychecks/aside', (req, res) => {
    const name = String(req.body?.name || ''), key = String(req.body?.key || '');
    const row = paycheckPlan().cards.flatMap((c) => c.bills).find((b) => b.name === name && b.key === key);
    if (!row?.aside) return res.status(400).json({ error: 'There is nothing to set aside for that bill.' });
    if (row.aside.done) return res.json(paycheckPlan());
    const cat = getRecurrings().find((r) => r.name === name)?.category_id;
    db.prepare('INSERT INTO zero_assign (month, category_id, amount) VALUES (?, ?, ?) ON CONFLICT(month, category_id) DO UPDATE SET amount = round(amount + excluded.amount, 2)').run(row.aside.month, cat, row.aside.amount);
    db.prepare('INSERT OR IGNORE INTO paycheck_aside (name, period) VALUES (?, ?)').run(name, key.slice(0, 7));
    res.json(paycheckPlan());
  });
}
