// A few figures for a phone's home-screen widget.
//
// The widget can't sign in the way a browser does, so each phone holds a key of its own, made while
// signed in (Settings, "iPhone app") and handed straight to the app. Only a hash of it is kept here.
// The one address a key opens, GET /api/glance, returns these and nothing else: what is left before payday
// (or the lowest point ahead), what is in checking now, the bills still to come out before payday, and the day
// those are for.
// No transactions, no account names, no way to change anything. A key can be removed at any time.
//
// The same key also opens GET /api/glance/alerts (see `phoneAlerts`): the names of bills about to come
// out and a few plain notices, with no amounts, for the app's notifications.
//
// It sits before the sign-in gate, like the Apple Pay address, and is let in by the key alone.
import crypto from 'node:crypto';
import { db, iso, getSetting } from './db.js';
import { outlook } from './cashflow.js';
import { findAlerts } from './alerts.js';
import { status as bankStatus } from './simplefin.js';

db.exec(`CREATE TABLE IF NOT EXISTS glance_keys (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL, last_used INTEGER, uses INTEGER NOT NULL DEFAULT 0)`);

const hashOf = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');
const MAX_KEYS = 12;

// Wrong keys are counted by address: twelve in ten minutes and that address waits.
const misses = new Map();
const WINDOW = 10 * 60000, LIMIT = 12;
// The address is the connection's own. A header naming another one is believed only on a copy that sits behind
// the host's tunnel (one with a setup code), since anyone else can type whatever header they like.
const tunneled = () => String(process.env.LEDGER_SETUP_CODE || '').trim() !== '';
const from = (req) => String((tunneled() && req.headers['cf-connecting-ip']) || req.socket?.remoteAddress || '').replace(/^::ffff:/, '').slice(0, 60);
function tooMany(req) {
  const now = Date.now(), list = (misses.get(from(req)) || []).filter((t) => now - t < WINDOW);
  misses.set(from(req), list);
  // Kept small by letting the oldest addresses go, never by forgetting everyone at once: emptying the list
  // would hand a fresh count to whoever filled it.
  while (misses.size > 2000) misses.delete(misses.keys().next().value);
  return list.length >= LIMIT;
}
const noteMiss = (req) => misses.set(from(req), [...(misses.get(from(req)) || []), Date.now()]);

const BILL_KINDS = new Set(['bill', 'card', 'transfer']);
export function billsBefore(o, payday) {
  const out = (o.events || []).filter((e) => BILL_KINDS.has(e.kind) && e.amount < 0 && e.date < payday && !e.onCard && !e.alreadyOut && !e.aside);
  return Math.round(-out.reduce((a, e) => a + e.amount, 0) * 100) / 100;
}

/** What the widget shows. Figures only. */
export function glance() {
  const o = outlook();
  const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const payday = o.nextPayday?.date || null;
  const noChecking = !o.accounts?.length;
  return {
    asOf: o.today, at: Date.now(), currency: getSetting('currency', 'USD') || 'USD',
    title: noChecking ? 'No checking account yet' : payday ? 'Left before payday' : `Lowest through ${day(o.horizon)}`,
    amount: noChecking ? null : Math.round((payday ? o.beforePayday : o.lowest.balance) * 100) / 100,
    note: noChecking ? '' : payday ? (payday === o.today ? 'Payday today' : `Payday ${day(payday)}`) : o.lowest.date === o.today ? 'Nothing ahead brings it lower' : `On ${day(o.lowest.date)}`,
    checking: noChecking ? null : Math.round(o.balance * 100) / 100,
    // Bills, card payments and regular transfers still to come out of checking before payday, counted as the
    // forecast counts them (not a bill paid on a card, not one already out, not money set aside), so the widget
    // shows them beside checking. Only with a payday, and not on payday itself: without one there is no "before".
    bills: noChecking || !payday || payday === o.today ? null : billsBefore(o, payday),
  };
}

/**
 * What the iPhone app turns into notifications, once that is switched on in App Preferences. The same key opens it. Names of bills and categories, dates, and no amounts:
 * a notification shows on a lock screen. `now` is what is true at this moment; `ahead` is a bill
 * coming out, to be shown at 9 in the morning the day before. `go` names the page a tap opens.
 * Nothing here can change anything.
 */
export function phoneAlerts(now = new Date()) {
  const out = { at: Date.now(), now: [], ahead: [] };
  const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  try {
    const a = bankStatus()?.attention;
    if (a?.failed) out.now.push({ key: `bank-failed:${iso(now)}`, title: 'Bank sync failed', go: 'connections', body: 'Ledger could not get new figures from your bank. Open Ledger to see why.' });
    else if (a?.again?.length) out.now.push({ key: `bank-again:${a.again.length}:${iso(now).slice(0, 7)}`, title: 'A bank needs signing in to again', go: 'connections', body: 'SimpleFIN says one of your banks needs attention. Open Ledger for which one.' });
    if (!a?.failed && a?.stale?.length) out.now.push({ key: `bank-stale:${a.stale.length}:${iso(now).slice(0, 7)}`, title: 'A bank has stopped updating', go: 'connections', body: 'No new figures have come from one of your banks for a few days. Open Ledger to see which.' });
  } catch { /* no bank connection */ }
  try {
    for (const x of findAlerts(now)) {
      if (x.key.startsWith('low:')) out.now.push({ key: x.key, title: 'Checking is running low', go: 'dashboard', body: `Your checking forecast drops below your low-balance line by ${day(x.key.slice(4))}.` });
      else if (x.key.startsWith('over:')) out.now.push({ key: x.key, title: x.subject.replace(/^./, (c) => c.toUpperCase()), go: 'budgets', body: 'It has gone past its budget for this month.' });
    }
  } catch { /* nothing to say */ }
  try {
    const o = outlook(), today = iso(now), seen = new Set();
    for (const e of o.events || []) {
      if (!['bill', 'card', 'transfer'].includes(e.kind) || e.onCard || e.alreadyOut || !(e.date > today)) continue;
      const key = `due:${e.name}:${e.date}`;
      if (seen.has(key)) continue; seen.add(key);
      const before = iso(new Date(new Date(`${e.date}T12:00:00`).getTime() - 86400000));
      out.ahead.push({ key, at: `${before}T09:00`, title: `${e.name} is due tomorrow`, go: 'recurring', body: `It comes out on ${day(e.date)}.` });
      if (out.ahead.length >= 40) break;
    }
  } catch { /* no accounts yet */ }
  // A try-out (2026-12-02): setting `notify_test_at` ("2026-12-02T09:55", the copy's own clock) adds one made-up
  // notice at that minute, so the whole chain can be seen on a device without waiting for a bill. Gone once the minute has passed.
  const test = getSetting('notify_test_at');
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(test) && new Date(test).getTime() > now.getTime()) out.ahead.push({ key: `test:${test}`, at: test, title: 'Test notice from Ledger', go: 'dashboard', body: 'If you can read this, notices are working on this device.' });
  return out;
}

/** Before the sign-in gate: opened by a phone's key. */
export function installGlanceEndpoint(app) {
  // One check for both addresses: the key, with wrong tries counted by address.
  const keyed = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (tooMany(req)) { res.status(429).json({ error: 'Too many tries. Wait ten minutes.' }); return false; }
    const key = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const row = key.length >= 20 ? db.prepare('SELECT id FROM glance_keys WHERE hash = ?').get(hashOf(key)) : null;
    if (!row) { noteMiss(req); res.status(401).json({ error: 'This phone is not connected to the widget. Switch it on in Ledger, Settings, "iPhone app".' }); return false; }
    db.prepare('UPDATE glance_keys SET last_used = ?, uses = uses + 1 WHERE id = ?').run(Date.now(), row.id);
    return true;
  };
  app.get('/api/glance', (req, res) => {
    if (!keyed(req, res)) return;
    try { res.json(glance()); } catch (e) { console.warn('The widget figures could not be worked out:', e.message); res.status(500).json({ error: 'Ledger could not work the figures out.' }); }
  });
  app.get('/api/glance/alerts', (req, res) => {
    if (!keyed(req, res)) return;
    try { res.json(phoneAlerts()); } catch (e) { console.warn('The phone alerts could not be worked out:', e.message); res.status(500).json({ error: 'Ledger could not work the alerts out.' }); }
  });
}

/** Behind the sign-in: making, listing and removing the keys. */
export function installGlance(app) {
  const list = () => ({ keys: db.prepare('SELECT id, name, created_at, last_used, uses FROM glance_keys ORDER BY created_at').all(), sample: (() => { try { return glance(); } catch { return null; } })() });
  app.get('/api/glance/keys', (_req, res) => res.json(list()));
  app.post('/api/glance/keys', (req, res) => {
    const name = String(req.body?.name || '').replace(/[^\p{L}\p{N} '’.,()-]/gu, '').trim().slice(0, 40) || 'iPhone';
    if (db.prepare('SELECT COUNT(*) n FROM glance_keys').get().n >= MAX_KEYS) return res.status(400).json({ error: 'That is the most phones Ledger keeps. Remove one that is no longer used first.' });
    const key = crypto.randomBytes(32).toString('base64url');
    const id = Number(db.prepare('INSERT INTO glance_keys (name, hash, created_at) VALUES (?,?,?)').run(name, hashOf(key), Date.now()).lastInsertRowid);
    // The key is shown this once, to be handed to the phone. It can't be read back later.
    res.json({ ...list(), key, id });
  });
  app.delete('/api/glance/keys/:id', (req, res) => { db.prepare('DELETE FROM glance_keys WHERE id = ?').run(Number(req.params.id)); res.json(list()); });
}
