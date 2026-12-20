// What a kept picture or document is sent back as. Its stored type came from somewhere Ledger doesn't control: a
// logo service's answer, or a Ledger file brought in from elsewhere, which could say "text/html" or "image/svg+xml"
// over a page of script, and the page would then run it as Ledger's own. So a stored type is sent only when it is
// one of the plain kinds below; anything else goes out as a download of unknown bytes, never shown in the page.
export const PICTURES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic']);
export const DOCUMENTS = new Set([...PICTURES, 'application/pdf']);

const clean = (type) => String(type || '').split(';')[0].trim().toLowerCase();
/** The type as stored, if it is one of `allowed`; otherwise null. */
export const allowedType = (type, allowed = PICTURES) => (allowed.has(clean(type)) ? clean(type) : null);

/** Sets the headers for sending kept bytes whose stored type is `type`. */
export function serveKept(res, type, allowed = PICTURES) {
  const ok = allowedType(type, allowed);
  res.setHeader('Content-Type', ok || 'application/octet-stream');
  if (!ok) res.setHeader('Content-Disposition', 'attachment');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return ok;
}

// Site icons, as the logo services send them: the plain kinds above, and the old icon formats (never SVG).
export const LOGOS = new Set([...PICTURES, 'image/gif', 'image/x-icon', 'image/vnd.microsoft.icon']);

// A Ledger brought in from a file (or replaced by another device's) may hold kept files of any type: those that are not
// one of the kinds above are dropped when it is opened, so they are never kept, let alone sent.
export function scrubKept(db) {
  const drop = (table, allowed) => {
    try {
      const rows = db.prepare(`SELECT rowid AS r, type FROM ${table}`).all();
      for (const row of rows) if (!allowedType(row.type, allowed)) db.prepare(`DELETE FROM ${table} WHERE rowid = ?`).run(row.r);
    } catch { /* that table isn't there yet */ }
  };
  drop('receipts', PICTURES); drop('tax_docs', DOCUMENTS);
  try { db.prepare('UPDATE logos SET image = NULL, type = NULL WHERE image IS NOT NULL AND NOT (type IN (' + [...LOGOS].map(() => '?').join(',') + '))').run(...LOGOS); } catch { /* none yet */ }
}
