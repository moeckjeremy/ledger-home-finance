// A private log of what went wrong (2026-12-05, from the strengthening list): server errors, page errors and, from
// the apps, the engine's last start-up failure, kept on this copy only, the last 300, and shown in Settings with
// "Copy for a report". Nothing is sent anywhere.
//
// What is kept: when, where (the route, with numbers in it replaced), a short message with long numbers and email
// addresses masked, and the version. Never a request's body, a figure, a name, a key or a stack.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, LedgerReplaced, replacedAnswer } from './db.js';

db.exec(`CREATE TABLE IF NOT EXISTS error_log (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, where_ TEXT NOT NULL, message TEXT NOT NULL, version TEXT NOT NULL DEFAULT '')`);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const version = process.env.LEDGER_RELEASE || ['version', '../version'].map((f) => { try { return fs.readFileSync(path.join(root, f), 'utf8').trim(); } catch { return ''; } }).find(Boolean)
  || (() => { try { return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version || ''; } catch { return ''; } })();

/**
 * Long numbers (figures, ids, account numbers) and email addresses masked, and anything in quotes or backticks blanked
 * (SQLite and the routes' own checks quote the name of a shop, category, account or person: 'Groceries' exists); one
 * line, 300 characters at most. A single quote counts only as a pair around a word or phrase, so "couldn't" stays.
 */
export const scrub = (s) => String(s ?? '')
  .replace(/\S+@\S+\.\S+/g, '[email]')
  .replace(/"[^"]*"|`[^`]*`|“[^”]*”|‘[^’]*’/g, '…')
  .replace(/(^|[\s(:=,[])'[^']*'(?=$|[\s).,:;\]])/g, '$1…')
  .replace(/\d[\d,.]{2,}/g, '#').replace(/\s+/g, ' ').trim().slice(0, 300);
const place = (s) => scrub(String(s ?? '').replace(/\/\d+(?=\/|$)/g, '/:id')).slice(0, 120);

export function noteError(kind, where, error) {
  try {
    const message = scrub(error?.message ?? error) || 'An error with no message';
    db.prepare('INSERT INTO error_log (at, kind, where_, message, version) VALUES (?, ?, ?, ?, ?)').run(new Date().toISOString(), kind, place(where), message, version);
    db.exec('DELETE FROM error_log WHERE id NOT IN (SELECT id FROM error_log ORDER BY id DESC LIMIT 300)');
  } catch { /* the log must never be the thing that fails */ }
}

// A page that throws in a loop must not fill the log: twenty in any 60 seconds at most from the pages. Counted over the
// last 60 seconds, not per clock minute: a burst across the turn of a minute let forty through (2026-12-09, a test that
// failed only when it ran across one).
const recent = [];

/** After every route: the routes to read and clear the log, and the last error handler. Behind the sign-in gate. */
export function installErrorLog(app) {
  app.post('/api/errors', (req, res) => {
    const now = Date.now();
    while (recent.length && recent[0] <= now - 60000) recent.shift();
    if (recent.length >= 20) return res.json({ ok: true, kept: false });
    recent.push(now);
    const kind = req.body?.kind === 'engine' ? 'engine' : 'page';
    noteError(kind, req.body?.where || '', req.body?.message || '');
    res.json({ ok: true, kept: true });
  });
  app.get('/api/errors', (_req, res) => {
    res.json({ version, errors: db.prepare('SELECT id, at, kind, where_ AS "where", message, version FROM error_log ORDER BY id DESC LIMIT 100').all() });
  });
  app.delete('/api/errors', (_req, res) => { db.exec('DELETE FROM error_log'); res.json({ ok: true }); });
}

/** The last handler: anything a route threw is noted, and the person gets a plain sentence, never the details. */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'That was too large to send.' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: "That request couldn't be read." });
  // Work that found another Ledger in place part-way stopped on purpose (server/db.js, ledgerMark): not a fault.
  if (err instanceof LedgerReplaced) return res.headersSent ? undefined : replacedAnswer(res, err);
  // A change whose note couldn't be written (server/localmark.js) was refused before it was made: said plainly, and not
  // logged, since writing the log is a change refused the same way.
  if (err?.name === 'NotNoted') return res.headersSent ? undefined : res.status(503).json({ error: err.message });
  // The phone's engine refused the change and says what to do (try again, or close Ledger and open it again when what
  // was saved is uncertain): its own words, never the general error; not logged, since the log is refused the same way.
  if (err?.code === 'LEDGER_JOURNAL') return res.headersSent ? undefined : res.status(503).json({ error: err.message });
  noteError('server', `${req.method} ${req.path}`, err);
  console.error('Ledger error:', req.method, req.path, scrub(err?.message));
  if (res.headersSent) return;
  res.status(500).json({ error: 'Something went wrong. Ledger noted it.' });     // src/GoLinks.tsx adds "See it"
}
export function installErrorHandler(app) {
  app.use(errorHandler);
  process.on('uncaughtException', (e) => { noteError('server', 'process', e); console.error(e); process.exit(1); });
  process.on('unhandledRejection', (e) => {
    // Background work that found another Ledger in place stopped on purpose, having written nothing.
    if (e instanceof LedgerReplaced) return;
    noteError('server', 'process', e); console.error(e); process.exit(1);
  });
}
