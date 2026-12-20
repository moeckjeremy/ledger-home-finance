// A month of bills laid out by day, with paydays marked (the Recurring page's calendar view). It reads only: the same bills the list shows, each placed on
// the day it falls in the month asked for.
//
// Where a bill falls: one on its own rhythm (every few weeks or months) on each of its dates; a yearly one
// only in its month; a monthly one on its usual day, or the last day of a month too short for it. For the
// month that holds a bill's next known date, that date is used. Amounts are the list's own (an estimate
// where the list marks it so). Paydays are marked by name only: what a paycheck will be is the forecast's
// business, and the calendar is about what goes out.
import { db, iso, getSetting } from './db.js';
import { getRecurrings, occurrences } from './recurring.js';
import { payDates, outlook, onceFor } from './cashflow.js';
import { amountOn, billRef } from './changes.js';

const round = (n) => Math.round(n * 100) / 100;

const DAY = 86400000;
const addDays = (d, n) => iso(new Date(new Date(`${d}T12:00:00`).getTime() + n * DAY));

// The checking balance projected for each day ahead: the dashboard's own forecast, carried on to the end of the month shown or
// six weeks, whichever is later, and never more than about three months. It counts what the forecast
// counts: known bills, card payments and paychecks. Everyday spending is not in it; the page can take a
// usual day's worth off for each day if asked, and can try a purchase on top. It reads only.
function projection(last) {
  const today = iso(new Date());
  if (last < today) return null;
  const cap = addDays(today, 100), six = addDays(today, 42);
  const until = [last, six].sort().at(-1) > cap ? cap : [last, six].sort().at(-1);
  let o;
  try { o = outlook({ until }); } catch { return null; }
  if (!o.accounts.length) return null;
  const moves = new Map();   // date -> what the forecast moves that day
  for (const e of o.events) moves.set(e.date, [...(moves.get(e.date) || []), e]);
  const series = [];
  let balance = o.balance, lowest = { date: today, balance };
  for (let d = today; d <= until; d = addDays(d, 1)) {
    const list = moves.get(d) || [];
    if (list.length) balance = list.at(-1).balance;
    if (balance < lowest.balance) lowest = { date: d, balance };
    series.push({ date: d, balance, extra: list.filter((e) => e.kind !== 'bill').map((e) => ({ name: e.name, amount: e.amount, kind: e.kind, to: e.to, estimate: !!e.estimate, aside: !!e.aside, key: e.key, ...(e.usualDate ? { movedFrom: e.usualDate } : {}) })) });
  }
  return { from: today, until, start: o.balance, lowest, perDay: o.typicalSpendPerDay, low: Number(getSetting('alert_low', '100')) || 0, accounts: o.accounts, series };
}

export function billCalendar(month) {
  const [y, mo] = month.split('-').map(Number);
  const first = iso(new Date(y, mo - 1, 1)), lastDay = new Date(y, mo, 0).getDate(), last = iso(new Date(y, mo - 1, lastDay));
  const on = new Map();   // date -> items
  // A bill whose amount is set to change from a day (server/changes.js) shows the new amount from then on, and
  // one changed "just this time" (a new day, a new amount: the forecast's own one-time change) is drawn on the
  // day it was moved to with the amount typed. `key` is its usual date, which is what a change is saved under.
  const put = (date, item) => {
    if (date < first || date > last) return;
    // A price change goes by the bill's usual date (the bill it belongs to), as the forecast has it, even when that one
    // was moved across the day the change starts.
    const changed = item.set ? null : amountOn(item.ahead, 0, item.key || date);
    const { ahead, ...rest } = item;
    on.set(date, [...(on.get(date) || []), changed != null ? { ...rest, amount: round(changed), estimate: false, changed: true } : rest]);
  };
  // The month before and the month after are placed too, since a bill can be moved across the turn of a month.
  const spans = [-1, 0, 1].map((k) => { const d = new Date(y, mo - 1 + k, 1); return { yy: d.getFullYear(), mm: d.getMonth() + 1, days: new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() }; });
  const from3 = iso(new Date(spans[0].yy, spans[0].mm - 1, 1)), to3 = iso(new Date(spans[2].yy, spans[2].mm - 1, spans[2].days));
  for (const r of getRecurrings()) {
    const item = { name: r.name, id: r.source === 'manual' ? r.id : 0, source: r.source, amount: round(r.amount), estimate: !!r.variable || (!!r.seasonal && !r.known), seasonal: !!r.seasonal, rhythm: !!r.every_unit, yearly: !!r.month, day: Number(r.day) || 0, icon: r.icon || '', pay_url: r.pay_url || '', pay_from: r.pay_from || 0, ahead: new Map([['0', r.changes || []]]) };
    const dues = [];
    if (r.every_unit) dues.push(...occurrences(r, from3, to3));
    else for (const { yy, mm, days } of spans) {
      if (r.month && r.month !== mm) continue;
      const ym = `${yy}-${String(mm).padStart(2, '0')}`;
      dues.push(r.next && r.next.slice(0, 7) === ym ? r.next : iso(new Date(yy, mm - 1, Math.min(Number(r.day) || 1, days))));
    }
    for (const due of dues) {
      const once = onceFor('bill', r.name, due);
      put(once?.to || due, { ...item, key: due, ...(once?.to ? { movedFrom: due } : {}), ...(once?.amount != null ? { amount: round(once.amount), usual: item.amount, set: true, estimate: false } : {}) });
    }
  }
  let pays = [];
  try {
    pays = db.prepare('SELECT id, name, rule FROM pay_schedules ORDER BY id').all()
      .flatMap((p) => payDates(p.rule, first, last, p.id).map((date) => ({ date, name: p.name })));
  } catch { /* no paydays set up */ }
  const proj = projection(last);
  const ahead = new Map((proj?.series || []).map((s) => [s.date, s]));
  const days = [];
  for (let d = 1; d <= lastDay; d++) {
    const date = iso(new Date(y, mo - 1, d));
    const bills = (on.get(date) || []).sort((a, b) => b.amount - a.amount);
    days.push({ date, bills, balance: ahead.get(date)?.balance ?? null, extra: ahead.get(date)?.extra || [], total: round(bills.reduce((a, b) => a + b.amount, 0)), pay: pays.filter((p) => p.date === date).map((p) => p.name) });
  }
  return { month, proj, today: iso(new Date()), startsOn: new Date(y, mo - 1, 1).getDay(), days, total: round(days.reduce((a, d) => a + d.total, 0)), count: days.reduce((a, d) => a + d.bills.length, 0) };
}

export function installBillCalendar(app) {
  app.get('/api/bills/calendar', (req, res) => {
    const m = String(req.query.month || '');
    res.json(billCalendar(/^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : iso(new Date()).slice(0, 7)));
  });
}
