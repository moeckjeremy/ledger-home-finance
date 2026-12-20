// Alert emails (2026-11-18): a short note between summaries when something needs attention.
//   - checking is forecast to fall below an amount you choose before the next payday
//     (or at its lowest point in the next five weeks, for a household with no regular payday);
//   - a bill comes out of checking tomorrow;
//   - a category has gone over its budget this month;
//   - a bank connection has dropped (2026-12-02): SimpleFIN says a bank wants signing in to again, the
//     bank update has been failing for half a day, or a bank has sent no new figures for days. Told
//     once per break: when the connection is well again its mark is forgotten, so the next break is told.
// Each thing is told once (setting `alerts_sent` remembers what, pruned after two months). They go
// to the summary email's addresses through its sender (server/mail.js), so they need that set up,
// and only between 7 AM and 9 PM by the server's clock. Off until switched on in Settings,
// Summary email. Settings: alerts_on, alert_low (dollars, 100 unless changed).
import { cents } from './money.js';
import { db, iso, getSetting, setSetting, ledgerMark } from './db.js';
import { periodOf, periodBounds } from './period.js';
import { outlook } from './cashflow.js';
import { carryInto } from './rollover.js';
import { canSendMail, sendNote, letterHtml } from './mail.js';
import { status as bankStatus } from './simplefin.js';

const money = cents;
const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const state = () => ({ on: getSetting('alerts_on') === '1', low: Number(getSetting('alert_low', '100')) || 0, canSend: canSendMail() });

/** What is worth telling the household right now, each with a key so it is told once. */
export function findAlerts(now = new Date()) {
  const out = [];
  const today = iso(now), tomorrow = iso(new Date(now.getTime() + 86400000));
  const low = Number(getSetting('alert_low', '100')) || 0;
  let o = null;
  try { o = outlook(); } catch { /* no accounts yet */ }
  if (o && o.accounts.length) {
    // Before payday, or on payday itself once that day's bills are out and before the paycheck is in: the lower.
    const onPayday = !!o.nextPayday && o.lowByPayday != null && o.lowByPayday < o.beforePayday;
    const figure = o.nextPayday ? (onPayday ? o.lowByPayday : o.beforePayday) : o.lowest.balance;
    const when = o.nextPayday ? o.nextPayday.date : o.lowest.date;
    if (figure < low) out.push({ key: `low:${when}`, warn: true, subject: 'checking is running low', text: onPayday
      ? `On payday, ${day(when)}, checking could drop to ${money(figure)} if that day's bills come out before your paycheck. It's ${money(o.balance)} now.`
      : o.nextPayday
      ? `Checking is forecast to be down to ${money(figure)} before the next payday on ${day(when)}. It is ${money(o.balance)} now.`
      : `Checking is forecast to reach ${money(figure)} on ${day(when)}. It is ${money(o.balance)} now.` });
    for (const e of o.events) {
      if (['bill', 'card', 'transfer'].includes(e.kind) && e.date === tomorrow && !e.onCard && !e.alreadyOut) out.push({ key: `due:${e.name}:${e.date}`, subject: `${e.name} is due tomorrow`, text: `${e.name} comes out of checking tomorrow: about ${money(Math.abs(e.amount))}.` });
    }
  }
  const month = periodOf(today), bounds = periodBounds(month);   // the budget month now running (server/period.js)
  // Against what the month really has to spend: a category that carries over counts what it brought with it.
  const carried = carryInto(month);
  const over = db.prepare(`SELECT c.id, c.name, c.budget, COALESCE(-SUM(t.amount), 0) spent FROM categories c
    LEFT JOIN transactions t ON t.category_id = c.id AND t.date >= ? AND t.date < ?
    WHERE c.kind = 'expense' AND c.budget > 0 GROUP BY c.id`).all(bounds.start, bounds.end)
    .map((c) => ({ ...c, budget: c.id in carried ? Math.max(0, Math.round((c.budget + carried[c.id]) * 100) / 100) : c.budget })).map((c) => ({ ...c, spent: Math.round(c.spent * 100) / 100 })).filter((c) => c.spent > c.budget + 0.004);
  for (const c of over) out.push({ key: `over:${c.id}:${month}`, subject: `${c.name} is over budget`, text: `${c.name} is over its budget this month: ${money(c.spent)} of ${money(c.budget)}.` });
  return out;
}

const names = (list) => (list.length <= 3 ? list.join(', ') : `${list.slice(0, 3).join(', ')} and ${list.length - 3} more`);
const FIX = 'Sign in at SimpleFIN and reconnect the bank there, then choose "Check again" on the notice at the top of Ledger. Nothing is lost: the missing days fill in once it is connected.';

/**
 * A bank connection that has dropped. Kept apart from findAlerts, which the Home Assistant sensors and
 * the phone's notices read for their own purposes. A failed update only counts once it has been failing
 * for twelve hours (setting `bank_failed_since`), so one bad try in the night sends nothing.
 */
export function bankAlerts(now = Date.now()) {
  let a = null;
  try { a = bankStatus().attention; } catch { /* no bank connected */ }
  const since = Number(getSetting('bank_failed_since', '0')) || 0;
  if (a?.failed && !since) setSetting('bank_failed_since', String(now));
  if (!a?.failed && since) setSetting('bank_failed_since', '');
  if (!a) return [];
  const out = [];
  if (a.again.length) out.push({ key: `bank-again:${[...a.again].sort().join('|')}`, warn: true, subject: a.again.length === 1 ? `${a.again[0]} needs you to sign in again` : `${a.again.length} banks need you to sign in again`,
    text: `${a.again.length === 1 ? `${a.again[0]} needs` : `${names(a.again)} need`} you to sign in again, so no new figures are arriving from ${a.again.length === 1 ? 'it' : 'them'}. ${FIX}` });
  else if (a.failed && since && now - since >= 12 * 3600000) out.push({ key: 'bank-failed', warn: true, subject: 'bank updates are not getting through',
    text: `Ledger has not been able to update from your banks since ${new Date(since).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}. It keeps trying. If this goes on, sign in at SimpleFIN and check your account there.` });
  else if (a.stale.length) out.push({ key: `bank-stale:${[...a.stale].sort().join('|')}`, warn: true, subject: 'no new figures from a bank',
    text: `No new figures from ${names(a.stale)} in ${a.days} days. SimpleFIN hasn't sent anything newer, even if its site shows the connection as OK. ${FIX}` });
  return out;
}
const everything = () => [...bankAlerts(), ...findAlerts()];

const FOOT = 'Change these alerts or switch them off in Ledger, under Settings, Email alerts.';
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/**
 * The email for a batch of alerts: the same dark card as the summary and welcome emails (2026-12-02:
 * the plain-text alert looked bare beside them), with the plain words sent alongside.
 * One alert is the card's headline; several are each a short titled section.
 */
export function alertLetter(list) {
  const one = list.length === 1;
  const subject = one ? `Ledger: ${list[0].subject}` : `Ledger: ${list.length} things to know`;
  const text = `${list.map((a) => `- ${a.text}`).join('\n')}\n\n${FOOT}`;
  // What warrants the amber edge: a dropped bank and a low balance. Over budget and a bill due stay plain, as in the app.
  const parts = one ? [{ sum: list[0].text }] : list.map((a) => ({ alert: { title: cap(a.subject), text: a.text, warn: !!a.warn } }));
  const html = letterHtml({ title: one ? 'An alert' : 'Alerts', greeting: one ? cap(list[0].subject) : `${list.length} things to know`, parts, foot: FOOT, edge: one && !!list[0].warn });
  return { subject, text, html };
}

async function tick() {
  const s = state();
  const hour = new Date().getHours();
  if (!s.on || !s.canSend || hour < 7 || hour >= 21) return;
  let sent = {};
  try { sent = JSON.parse(getSetting('alerts_sent', '{}')) || {}; } catch { sent = {}; }
  const cutoff = Date.now() - 62 * 86400000;
  for (const k of Object.keys(sent)) if (sent[k] < cutoff) delete sent[k];
  const all = everything();
  // A bank that is well again is forgotten, so the next time it drops is told.
  let cleared = false;
  for (const k of Object.keys(sent)) if (k.startsWith('bank-') && !all.some((a) => a.key === k)) { delete sent[k]; cleared = true; }
  if (cleared) setSetting('alerts_sent', JSON.stringify(sent));
  const fresh = all.filter((a) => !sent[a.key]);
  if (!fresh.length) return;
  // What was sent is noted only in the Ledger it was sent from (server/db.js, ledgerMark): another brought in
  // meanwhile has its own alerts still to send.
  const same = ledgerMark();
  try {
    const { subject, text, html } = alertLetter(fresh);
    await sendNote(getSetting('mail_to'), subject, text, html);
    if (!same()) return;
    for (const a of fresh) sent[a.key] = Date.now();
    setSetting('alerts_sent', JSON.stringify(sent));
    setSetting('alerts_error', '');
  } catch (e) { if (same()) setSetting('alerts_error', e.message); }
}

export function installAlerts(app) {
  const answer = () => ({ ...state(), error: getSetting('alerts_error'), now: everything().map((a) => a.text) });
  app.get('/api/alerts', (_req, res) => res.json(answer()));
  app.put('/api/alerts', (req, res) => {
    if (req.body?.on !== undefined) {
      setSetting('alerts_on', req.body.on ? '1' : '0');
      // Switching on doesn't send a backlog: what is true right now counts as already told.
      if (req.body.on) { const sent = {}; for (const a of everything()) sent[a.key] = Date.now(); setSetting('alerts_sent', JSON.stringify(sent)); }
    }
    if (req.body?.low !== undefined) {
      const n = Number(req.body.low);
      if (!Number.isFinite(n) || n < 0 || n > 1e6) return res.status(400).json({ error: 'Enter an amount of 0 or more.' });
      setSetting('alert_low', String(Math.round(n)));
    }
    res.json(answer());
  });
  setInterval(() => tick().catch(() => {}), 20 * 60_000).unref();
}
