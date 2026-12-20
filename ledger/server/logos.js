// Merchant logos. The app asks for a logo by website domain (netflix.com); this
// fetches it once, keeps it in the database, and serves it from there afterward.
// Three sources, in order: Logo.dev, a logo database with proper company logos, when a key for it is
// saved (setting `logodev_key`, or LEDGER_LOGODEV_KEY for a family copy; a free account's
// publishable key, never printed); then Google's public icon service, then DuckDuckGo's; neither of those needs a key. Your browser never contacts the icon
// service itself, and only the domain name is ever sent, never a transaction.
import fs from 'node:fs';
import { allowedType, serveKept, LOGOS } from './filetypes.js';
import { db, getSetting, setSetting, forgetSettings, ledgerMark, stillSame, onNewLedger } from './db.js';

db.exec('CREATE TABLE IF NOT EXISTS logos (domain TEXT PRIMARY KEY, image BLOB, type TEXT, fetched INTEGER NOT NULL)');

const DAY = 86400000;
const inFlight = new Map();
// A look-up under way belongs to the Ledger it began in; one brought in afterwards asks for itself.
onNewLedger(() => inFlight.clear());

// Switched off, nothing new is asked of any logo service: every path that fetches checks this just before it asks, so
// switching off part-way through a long run stops the rest of it.
export const logosOff = () => getSetting('logos_off') === '1';
const logoDevKey = () => getSetting('logodev_key') || process.env.LEDGER_LOGODEV_KEY || '';
// Where Logo.dev's pictures come from; LEDGER_LOGODEV_URL stands in for it in tests and is ignored in a container.
const LOGODEV = (!fs.existsSync('/.dockerenv') && process.env.LEDGER_LOGODEV_URL) || 'https://img.logo.dev';
// Pages add this to every logo's address, so browsers fetch the pictures again after the source changes.
export const logoVersion = () => getSetting('logo_v', '');
const bumpVersion = () => setSetting('logo_v', String(Date.now()).slice(-7));

/** A company's logo from Logo.dev, or null when it has none (fallback=404 stops it sending a placeholder). */
async function fromLogoDev(domain) {
  const key = logoDevKey();
  if (!key || logosOff()) return null;
  try {
    const res = await fetch(`${LOGODEV}/${encodeURIComponent(domain)}?token=${encodeURIComponent(key)}&size=128&format=png&fallback=404`, { signal: AbortSignal.timeout(8000) });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !allowedType(type, LOGOS)) return null;
    const image = Buffer.from(await res.arrayBuffer());
    return image.length > 600 ? { image, type: allowedType(type, LOGOS) } : null;
  } catch { return null; }
}

/** A shop's logo from the services in turn. No further service is asked once another Ledger has replaced the one
 *  this began for (server/db.js, ledgerMark): it would be told a shop of a household no longer here. */
export async function fetchLogo(domain, same = ledgerMark()) {
  if (logosOff()) return null;
  const first = await fromLogoDev(domain);
  stillSame(same);
  if (first) return first;
  if (logosOff()) return null;
  const res = await fetch(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`, { signal: AbortSignal.timeout(8000) });
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !allowedType(type, LOGOS)) return null;
  const image = Buffer.from(await res.arrayBuffer());
  // The service answers unknown sites with a tiny placeholder globe.
  if (image.length > 600) return { image, type: allowedType(type, LOGOS) };
  stillSame(same);
  return logosOff() ? null : fromDuckDuckGo(domain);
}

/** The last resort: DuckDuckGo's icon service. Its icons are small, but it knows some sites the others don't, and it says plainly (404) when it has nothing. */
async function fromDuckDuckGo(domain) {
  try {
    const res = await fetch(`https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`, { signal: AbortSignal.timeout(8000) });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !allowedType(type, LOGOS)) return null;
    const image = Buffer.from(await res.arrayBuffer());
    return image.length > 300 ? { image, type: allowedType(type, LOGOS) } : null;
  } catch { return null; }
}

/** Remembers a fetched logo, or that there wasn't one. */
export function saveLogo(domain, logo) {
  db.prepare('INSERT INTO logos (domain, image, type, fetched) VALUES (?,?,?,?) ON CONFLICT(domain) DO UPDATE SET image = excluded.image, type = excluded.type, fetched = excluded.fetched')
    .run(domain, logo?.image ?? null, logo?.type ?? null, Date.now());
}

// "Sharper logos" (2026-11-27: a path to sharper logos than the default ones). A household
// can paste its own free Logo.dev publishable key in Settings; with one, logos come from Logo.dev's
// database of proper company logos first, and from the free icon services only when it has none. The key is
// the household's own: it is checked against Logo.dev before it is kept, never sent back to a page and never
// written to a log, and the app ships with nobody's key. What Logo.dev is told is each shop's website name
// and that key, nothing about the household's money. Logo.dev's free plan asks for a credit, which the
// Settings section and About show while a key is in use.
const refresh = { running: false, tried: 0, better: 0, total: 0 };
async function refreshAll() {
  if (refresh.running) return;
  const same = ledgerMark();
  const rows = db.prepare("SELECT domain FROM logos WHERE domain NOT LIKE '%.upload'").all();
  Object.assign(refresh, { running: true, tried: 0, better: 0, total: rows.length });
  try {
    for (const { domain } of rows) {
      // The list, and the key, are the Ledger's this began in: once another is here, its sites are not asked about.
      if (!same()) break;
      if (!getSetting('logodev_key') || logosOff()) break;   // the key was removed, or logos switched off, while this ran
      const logo = await fromLogoDev(domain);
      if (!same()) break;
      refresh.tried++;
      if (logo) { saveLogo(domain, logo); refresh.better++; }
      // Logo.dev turns away bursts, so go gently.
      await new Promise((r) => setTimeout(r, LOGODEV.startsWith('https://img.logo.dev') ? 700 : 5));
    }
  } finally { refresh.running = false; if (same()) bumpVersion(); }
}

/** Asks Logo.dev for one well-known logo with a key: 'ok', 'refused' (not a working key) or 'unreachable'. */
async function tryKey(key) {
  try {
    const res = await fetch(`${LOGODEV}/apple.com?token=${encodeURIComponent(key)}&size=64&format=png&fallback=404`, { signal: AbortSignal.timeout(10000) });
    if (res.ok && (res.headers.get('content-type') || '').startsWith('image/')) return 'ok';
    return res.status === 429 || res.status >= 500 ? 'unreachable' : 'refused';
  } catch { return 'unreachable'; }
}

export function installLogos(app) {
  const view = () => ({ hasKey: !!getSetting('logodev_key'), fromHost: !getSetting('logodev_key') && !!process.env.LEDGER_LOGODEV_KEY, refresh: { ...refresh } });
  app.get('/api/logos/source', (_req, res) => res.json(view()));
  app.put('/api/logos/key', async (req, res) => {
    const key = String(req.body?.key || '').trim();
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(key)) return res.status(400).json({ error: 'That doesn\u2019t look like a Logo.dev key. Copy the publishable key from your Logo.dev dashboard: it usually starts with pk_.' });
    const same = ledgerMark();
    const answer = await tryKey(key);
    // A key typed for one Ledger is never kept in another brought in while it was checked.
    stillSame(same);
    if (answer === 'refused') return res.status(400).json({ error: 'Logo.dev didn\u2019t accept that key. Copy the publishable key again (not the secret one) and paste the whole of it.' });
    if (answer === 'unreachable') return res.status(502).json({ error: 'Logo.dev couldn\u2019t be reached just now, so the key wasn\u2019t checked or saved. Try again in a minute.' });
    setSetting('logodev_key', key);
    bumpVersion();
    refreshAll().catch(() => {});   // the logos already kept are replaced in the background, a few a second
    res.json(view());
  });
  app.delete('/api/logos/key', (_req, res) => {
    db.prepare("DELETE FROM settings WHERE key = 'logodev_key'").run();
    forgetSettings();
    res.json(view());
  });

  app.get('/api/logo/:domain', async (req, res) => {
    const domain = String(req.params.domain).toLowerCase();
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(domain) || domain.length > 80) return res.status(400).end();
    let row = db.prepare('SELECT image, type, fetched FROM logos WHERE domain = ?').get(domain);
    // Fetching can be switched off (setting `logos_off`): logos already kept still show, and nothing new is
    // asked of the icon services, which would otherwise be told the websites of the shops a household uses.
    if (logosOff() && !row?.image) return res.status(404).end();
    // Found logos are kept for good; a miss is retried after a month.
    if (!row || (!row.image && Date.now() - row.fetched > 30 * DAY)) {
      if (!inFlight.has(domain)) {
        const same = ledgerMark();
        const job = fetchLogo(domain, same).catch(() => null).then((logo) => {
          // Kept, found or missed, only in the Ledger it was asked for. Nothing found because logos were switched off
          // part-way is not a miss: kept as one, the shop would stay blank for a month after they're switched back on.
          if (same() && (logo || !logosOff())) saveLogo(domain, logo);
          if (inFlight.get(domain) === job) inFlight.delete(domain);
        });
        inFlight.set(domain, job);
      }
      await inFlight.get(domain);
      row = db.prepare('SELECT image, type FROM logos WHERE domain = ?').get(domain);
    }
    if (!row?.image) return res.status(404).end();
    serveKept(res, row.type, LOGOS);
    res.setHeader('Cache-Control', 'private, max-age=2592000');
    res.end(Buffer.from(row.image));
  });
}
