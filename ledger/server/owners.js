// Whose account is whose (2026-11-23, one of the gaps against the big budget apps chosen to
// close: shared versus personal views). Each account can be marked as one adult's or as shared; nothing
// is marked on single purchases, which would be far more to keep up. An account nobody has marked counts
// as shared. The mark is only a label for looking at things: every total, budget and forecast elsewhere in
// Ledger still covers the whole household, and both adults still see everything.
//
//   accounts.owner   '' or 'joint' (shared), 'you' (the first adult), 'spouse'
//   GET   /api/owners                 names, and for each owner what they have, owe and spent this month
//   PATCH /api/accounts/:id/owner     { owner }
//   ?who=you|spouse|joint             on /api/transactions and /api/reports (see ownerWhere)
import { db, iso, getSetting, setSetting, forgetSettings } from './db.js';
import { periodOf, periodBounds } from './period.js';

if (!db.prepare('PRAGMA table_info(accounts)').all().some((c) => c.name === 'owner')) db.exec("ALTER TABLE accounts ADD COLUMN owner TEXT NOT NULL DEFAULT ''");

export const OWNERS = ['you', 'spouse', 'joint'];
const round = (n) => Math.round(n * 100) / 100;
const OWNER_OF = "COALESCE(NULLIF(owner, ''), 'joint')";

/** A WHERE fragment limiting `t.account_id` to one owner's accounts, or '' for everyone. */
export function ownerWhere(who) {
  if (!OWNERS.includes(who)) return { sql: '', args: [] };
  const of = names().two ? OWNER_OF : "CASE WHEN owner IN ('you') THEN 'you' ELSE 'joint' END";
  return { sql: `t.account_id IN (SELECT id FROM accounts WHERE ${of} = ?)`, args: [who] };
}

// A second person is there when the household files jointly or separately (a spouse, named or not), or, for a household
// that doesn't, when someone was named on the Accounts page. That name is kept apart (other_name) from the spouse's
// (spouse_name), which the tax side reads: someone added to share money with never appears on anything about the
// return, and a spouse's name left from before a change to single or head of household never comes back here.
export const OTHER = 'other_name';
function names() {
  const joint = !['single', 'hoh'].includes(getSetting('filing_status', 'joint'));
  const second = getSetting(joint ? 'spouse_name' : OTHER, '').trim();
  return { you: getSetting('mail_your_name', '').trim(), spouse: second, two: joint || !!second, joint };
}
const cleanName = (v) => String(v ?? '').replace(/[^\p{L}\p{M}' .-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30);

export function installOwners(app) {
  app.get('/api/owners', (_req, res) => {
    const n = names();
    const start = periodBounds(periodOf()).start;   // the budget month now running (server/period.js)
    const groups = {};
    // With no second person, an account once marked as theirs counts as shared again (it keeps its mark).
    const of = n.two ? OWNER_OF : "CASE WHEN owner IN ('you') THEN 'you' ELSE 'joint' END";
    for (const who of OWNERS) {
      if (who === 'spouse' && !n.two) continue;
      const acc = db.prepare(`SELECT id, name, type, balance FROM accounts WHERE type != 'insurance' AND ${of} = ? ORDER BY (balance < 0), ABS(balance) DESC, name`).all(who);
      const spent = db.prepare(`SELECT COALESCE(-SUM(t.amount), 0) s FROM transactions t JOIN categories c ON c.id = t.category_id
        WHERE c.kind = 'expense' AND t.date >= ? AND t.account_id IN (SELECT id FROM accounts WHERE ${of} = ?)`).get(start, who).s;
      groups[who] = {
        accounts: acc.length,
        // Which accounts those are, largest first and what is owed after what is held, for the card to list.
        list: acc.map((a) => ({ id: a.id, name: a.name, type: a.type, balance: round(a.balance) })),
        has: round(acc.filter((a) => a.balance > 0).reduce((a, x) => a + x.balance, 0)),
        owes: round(-acc.filter((a) => a.balance < 0).reduce((a, x) => a + x.balance, 0)),
        spent: round(spent),
      };
    }
    const marked = db.prepare(`SELECT COUNT(*) c FROM accounts WHERE owner IN (${n.two ? "'you', 'spouse'" : "'you'"})`).get().c;
    res.json({ names: n, groups, marked });
  });

  // The card's names. With a joint or separate return the second name is the spouse's, as on the Taxes page. Otherwise
  // it is the person shared with: naming someone new, or taking them off, puts every account marked as the second
  // person's back to shared first, so a new person never takes over someone else's accounts.
  // Nothing is written unless all of it can be: a name that holds no letters is refused (it would read as no one and
  // clear their accounts), taking the person off must say so (`remove`), and a change to the second name says which
  // person it was made against (`role`, `was`), so an edit begun before another device changed the return or the
  // person is refused instead of landing on someone else.
  app.put('/api/owners/names', (req, res) => {
    const b = req.body || {};
    for (const k of ['you', 'other']) {
      if (k in b && String(b[k] ?? '').trim() && !cleanName(b[k])) return res.status(400).json({ error: 'A name needs at least one letter.', field: k });
    }
    if ('other' in b) {
      const n = names();
      const role = n.joint ? 'spouse' : 'other';
      const now = getSetting(n.joint ? 'spouse_name' : OTHER, '').trim();
      if (b.role !== role || cleanName(b.was) !== cleanName(now)) return res.status(409).json({ error: 'This changed on another device. Check the names and try again.', changed: true, names: n });
      if (!n.joint && !cleanName(b.other) && now && b.remove !== true) return res.status(400).json({ error: 'Type their first name.', field: 'other' });
    }
    db.exec('BEGIN');
    try {
      if ('you' in b) setSetting('mail_your_name', cleanName(b.you));
      if ('other' in b) {
        const name = cleanName(b.other);
        if (names().joint) setSetting('spouse_name', name);
        else {
          const was = getSetting(OTHER, '').trim();
          // A new name never stands beside the old person's accounts.
          if (!was !== !name) db.prepare("UPDATE accounts SET owner = '' WHERE owner = 'spouse'").run();
          setSetting(OTHER, name);
        }
      }
      db.exec('COMMIT');
    } catch { db.exec('ROLLBACK'); forgetSettings(); return res.status(500).json({ error: "That didn't save. Try again." }); }
    res.json({ names: names() });
  });

  app.patch('/api/accounts/:id/owner', (req, res) => {
    const owner = String(req.body?.owner || '');
    if (owner && !OWNERS.includes(owner)) return res.status(400).json({ error: 'Choose whose account it is.' });
    const r = db.prepare('UPDATE accounts SET owner = ? WHERE id = ?').run(owner === 'joint' ? '' : owner, Number(req.params.id));
    if (!r.changes) return res.status(404).json({ error: 'That account is no longer there.' });
    res.json({ ok: true });
  });
}
