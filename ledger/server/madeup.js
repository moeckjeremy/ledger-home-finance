// "Look around with made-up figures" (2026-12-03, the owner's idea for the App Store app: a new person can try
// Ledger before starting anything of their own).
//
// Only for a Ledger kept inside one of the apps, and only while it is still untouched. The app asks
// (`POST /api/local/made-up`, opened by the app's own secret on 127.0.0.1), and this fills the fresh Ledger
// with the sample household: accounts, bills, a year of purchases. The setting `made_up` then says so, which
// the pages show as a slim line with "Start my own Ledger", and which lets Ask your CFO show its
// written-ahead example answers without an AI key.
//
// Nothing here undoes it. The app kept a copy of the untouched Ledger before asking, and puts that copy
// back when the person starts their own, so nothing from the look-around is kept.
import { fillWithSample, getSetting, setSetting, db } from './db.js';

const inApp = process.env.HOST === '127.0.0.1' && (process.env.LEDGER_LOCAL_SECRET || '').length >= 32;
export const madeUp = () => inApp && getSetting('made_up') === '1';

export function installMadeUp(app) {
  if (!inApp) return;
  app.post('/api/local/made-up', (_req, res) => {
    if (madeUp()) return res.json({ ok: true, already: true });
    let filled = false;
    try { filled = fillWithSample(); }   // it wraps its own rows in one transaction
    catch (e) { try { db.exec('ROLLBACK'); } catch { /* nothing open */ } console.error('Made-up figures could not be added:', e.message); return res.status(500).json({ error: "The made-up figures couldn't be added." }); }
    if (!filled) return res.status(409).json({ error: 'This Ledger already has something in it.' });
    setSetting('made_up', '1');
    setSetting('setup_done', '1');          // no setup guide in a look-around
    setSetting('sample_removed', '');       // the pages treat it as sample data
    // Nothing is fetched while someone is only looking: shops show Ledger's own drawn icons, never a company's logo.
    setSetting('logos_off', '1');
    setSetting('logo_finder', '0');
    res.json({ ok: true });
  });
}
