// A copy of a Ledger that only shows, for a device that follows another one (stage 2 of iCloud, begun
// 2026-12-01). The iPhone, iPad and Mac apps can keep a Ledger on the device itself; one device is its
// home, and another signed in to the same Apple Account can follow it: the app there fetches the home
// device's newest backup, puts it in place and starts Ledger with LEDGER_VIEW_ONLY=1.
//
// In this mode the copy changes nothing and reaches nowhere:
// - every request that would change something is refused, with a sentence saying where changes are made;
// - before anything else starts, what would let it act for the household is taken out of THIS copy (the
//   bank connection, mail, AI and other keys, calendar addresses) and the switches for anything that
//   reaches the internet are put to off. Two copies syncing with the bank would use up the bank feed's
//   daily requests and drift apart, and a following device has no need to hold the bank's key at all;
// - as a second lock, this process's own way of fetching from the internet is closed.
// The copy is replaced whole at the next refresh, so nothing done here is ever sent back.
//
// It only applies to a Ledger kept inside one of the apps (listening on this device alone, opened by
// the app's secret). Any other copy ignores LEDGER_VIEW_ONLY.
import { db, forgetSettings } from './db.js';
import { say } from './i18n.js';

export const viewOnly = () => process.env.LEDGER_VIEW_ONLY === '1' && process.env.HOST === '127.0.0.1' && (process.env.LEDGER_LOCAL_SECRET || '').length >= 32;
export const viewOnlyInfo = () => (viewOnly() ? { from: String(process.env.LEDGER_VIEW_FROM || '').slice(0, 60), at: Number(process.env.LEDGER_VIEW_AT) || 0 } : undefined);

// ai_other_url too: an own model's address is a computer on the household's
// network, left out of a whole-Ledger file made without its connections (server/wholeledger.js) for the same reason.
const GONE = ['simplefin_access', 'anthropic_api_key', 'ai_other_key', 'ai_other_url', 'mail_password', 'logodev_key', 'rentcast_key', 'vk_password', 'vk_user', 'vk_server', 'gig_ics',
  'github_token', 'fly_token', 'cf_token', 'join_key', 'password_hash', 'reset_hash'];
const OFF = ['mail_on', 'alerts_on', 'logo_finder', 'prices_on', 'update_check', 'ai_via'];

/** Take out of THIS copy what would let it act for the household. Run at start-up, and again whenever the app
 *  puts a newer copy in place while Ledger is running (an iPhone's engine can't be restarted for it). */
function strip() {
  try {
    const del = db.prepare('DELETE FROM settings WHERE key = ?');
    for (const k of GONE) del.run(k);
    const off = db.prepare("INSERT INTO settings (key, value) VALUES (?, '0') ON CONFLICT(key) DO UPDATE SET value = '0'");
    for (const k of OFF) off.run(k);
    db.prepare("INSERT INTO settings (key, value) VALUES ('logos_off', '1') ON CONFLICT(key) DO UPDATE SET value = '1'").run();
    for (const sql of ['DELETE FROM sessions', "UPDATE gig_pay SET ics = NULL, ha_entity = NULL", 'UPDATE accounts SET value_auto = 0', 'DELETE FROM tap_keys', 'DELETE FROM glance_keys']) {
      try { db.exec(sql); } catch { /* a table this copy doesn't have yet */ }
    }
  } catch (e) { console.warn('A view-only copy could not be made ready:', e.message); }
  forgetSettings();
}

if (viewOnly()) {
  strip();
  process.on('ledger-data-replaced', strip);
  globalThis.fetch = () => Promise.reject(new Error('This copy only shows: it does not reach the internet.'));
  console.log('This Ledger is a view-only copy.');
}

/** After the JSON parser and before every route. Does nothing on any other copy. */
export function installViewOnly(app) {
  if (!viewOnly()) return;
  const from = viewOnlyInfo().from;
  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    res.status(403).json({ error: from ? say(req, 'This device shows a copy of your Ledger. Changes are made on {device}.', { device: from }) : say(req, 'This device shows a copy of your Ledger. Changes are made on the device it is kept on.'), viewOnly: true });
  });
}
