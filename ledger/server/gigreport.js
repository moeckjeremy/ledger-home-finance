// A side gig's expense report (2026-12-07). For someone with more than one side gig who keeps
// each one's costs (equipment, meals, mileage) in another app, to hand over at tax time as a PDF of the purchases,
// their receipt pictures and the totals.
//
// Three pieces:
//   1. A claimed purchase (Transactions, "Claim for <gig>") belongs to one gig (`transactions.gig_id`: empty is the
//      first gig, else an `extra_gigs` id) and may have a kind (`cost_kind`: equipment, meals, supplies, fees, or
//      empty, which the report lists as Other). Each gig's claims come off that gig's own profit in the estimate;
//      until 2026-12-07 every claim came off the first gig, and claims made before then still do.
//   2. Miles, per gig (`gig_miles`): date, miles, what for. Never purchases: they touch no budget, spending total or
//      forecast. Beside the year's miles, the IRS standard rate the household typed for that year
//      (`mile_rate_<year>`; Ledger keeps no rate of its own, since it changes yearly) gives a figure that "might
//      count". It enters the tax estimate only when "Include miles in my tax estimate" is checked (`miles_in_estimate`).
//   3. The report: one gig or all, one year, as a PDF (totals by kind first, then each purchase, the miles, the
//      receipt pictures at most two a page) or a spreadsheet file. Made when asked, never sent anywhere by itself.
//
// It records and points; it never decides what counts.
import { csvCell } from './csv.js';
import PDFDocument from 'pdfkit';
import { db, iso, getSetting, setSetting, ledgerMark, stillSame, replacedAnswer } from './db.js';
import { gig, extraGigs } from './gig.js';
import { cents } from './money.js';
import './receipts.js';

export const KINDS = [['equipment', 'Equipment'], ['meals', 'Meals'], ['supplies', 'Supplies'], ['fees', 'Fees and dues'], ['other', 'Other']];
const KIND = Object.fromEntries(KINDS);
const round = (n) => Math.round(n * 100) / 100;
const csv = csvCell;
// "Dec 4, 2026", spelled out by hand: the phone's engine has no Intl to format dates with.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const nice = (d) => { const [y, m, day] = String(d).split('-').map(Number); return MONTHS[m - 1] ? `${MONTHS[m - 1]} ${day}, ${y}` : String(d); };
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && iso(new Date(`${d}T12:00:00`)) === d;

/** Every gig, the first one with no id. Empty while the side gig is off. */
export function gigList() {
  const g = gig();
  return g.on ? [{ id: null, name: g.name }, ...extraGigs().map((x) => ({ id: x.id, name: x.name }))] : [];
}
/** A gig id as stored: null for the first gig or one that no longer exists. */
const gigId = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 && extraGigs().some((x) => x.id === n) ? n : null; };
const sameGig = (a, b) => (gigId(a) ?? null) === (gigId(b) ?? null);

export const mileRate = (year) => { const n = Number(getSetting(`mile_rate_${year}`, '')); return n > 0 && n < 5 ? n : null; };
export const milesInEstimate = () => getSetting('miles_in_estimate') === '1';

function claims(year) {
  return db.prepare(`SELECT t.id, COALESCE(t.split_of, t.id) holder, t.date, t.merchant, -t.amount amount, t.deduct_pct pct, t.gig_id, t.cost_kind, a.name account, t.notes,
      (SELECT 1 FROM receipts r WHERE r.transaction_id = COALESCE(t.split_of, t.id)) receipt
    FROM transactions t JOIN accounts a ON a.id = t.account_id
    WHERE t.deduct_pct > 0 AND t.deduct_kind = 'vipkid' AND t.amount < 0 AND t.date >= ? AND t.date < ? ORDER BY t.date, t.id`).all(`${year}-01-01`, `${year + 1}-01-01`)
    .map((r) => ({ ...r, gig: gigId(r.gig_id), kind: KIND[r.cost_kind] ? r.cost_kind : 'other', claim: round(r.amount * r.pct / 100) }));
}
function miles(year) {
  return db.prepare('SELECT id, gig_id, date, miles, note FROM gig_miles WHERE date >= ? AND date < ? ORDER BY date, id').all(`${year}-01-01`, `${year + 1}-01-01`)
    .map((m) => ({ ...m, gig: gigId(m.gig_id) }));
}

/** What each gig's claimed purchases (and, if the household chose, miles) come to in a year, for the estimate. */
export function gigCosts(year) {
  const rate = milesInEstimate() ? mileRate(year) : null;
  const out = new Map(gigList().map((g) => [g.id, 0]));
  for (const c of claims(year)) out.set(c.gig, round((out.get(c.gig) || 0) + c.claim));
  // The year's miles times the rate, rounded once, as the report does: rounding each trip drifts by cents.
  if (rate) {
    const total = new Map();
    for (const m of miles(year)) total.set(m.gig, (total.get(m.gig) || 0) + m.miles);
    for (const [g, n] of total) out.set(g, round((out.get(g) || 0) + round(round(n) * rate)));
  }
  return out;
}

/** One gig's year (or every gig's, with gig 'all'): totals by kind, purchases, miles and receipts. */
export function gigYear(which, year) {
  const all = which === 'all';
  const want = all ? null : gigId(which);
  const cs = claims(year).filter((c) => all || sameGig(c.gig, want));
  const ms = miles(year).filter((m) => all || sameGig(m.gig, want));
  const names = new Map(gigList().map((g) => [g.id, g.name]));
  const byKind = KINDS.map(([id, label]) => ({ id, label, total: round(cs.filter((c) => c.kind === id).reduce((a, c) => a + c.claim, 0)), count: cs.filter((c) => c.kind === id).length })).filter((k) => k.count);
  const totalMiles = round(ms.reduce((a, m) => a + m.miles, 0));
  const rate = mileRate(year);
  return {
    gig: all ? 'all' : want, name: all ? 'All gigs' : names.get(want) || gig().name, year,
    byKind, claimed: round(cs.reduce((a, c) => a + c.claim, 0)), count: cs.length,
    miles: totalMiles, rate, mileage: rate ? round(totalMiles * rate) : null,
    receipts: { kept: cs.filter((c) => c.receipt).length, missing: cs.filter((c) => !c.receipt).map((c) => ({ id: c.id, date: c.date, merchant: c.merchant, amount: c.amount })) },
    purchases: cs.map((c) => ({ ...c, gigName: names.get(c.gig) || gig().name, kindLabel: KIND[c.kind] })),
    log: ms.map((m) => ({ ...m, gigName: names.get(m.gig) || gig().name })),
  };
}

const fileName = (y) => `${String(y.name).replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-') || 'Gig'}-expenses-${y.year}`;

function spreadsheet(y) {
  const rows = [['Date', 'Gig', 'Merchant', 'Account', 'Kind', 'Amount', 'Share claimed (%)', 'Claimed', 'Receipt kept', 'Note']];
  for (const p of y.purchases) rows.push([p.date, p.gigName, p.merchant, p.account, p.kindLabel, p.amount.toFixed(2), p.pct, p.claim.toFixed(2), p.receipt ? 'yes' : 'no', p.notes || '']);
  if (y.log.length) {
    rows.push([], ['Date', 'Gig', 'Miles', 'What for']);
    for (const m of y.log) rows.push([m.date, m.gigName, m.miles, m.note || '']);
  }
  return `${rows.map((r) => r.map(csv).join(',')).join('\r\n')}\r\n`;
}

/** The PDF, as a Buffer. Totals first; receipts at the end, at most two to a page. No masks or effects (Preview). */
function pdf(y) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: 54, bufferPages: true, info: { Title: `${y.name} expenses, ${y.year}` } });
    const parts = [];
    doc.on('data', (b) => parts.push(b)); doc.on('end', () => resolve(Buffer.concat(parts))); doc.on('error', reject);
    const W = doc.page.width - 108, bottom = () => doc.page.height - 84;
    const room = (h) => { if (doc.y + h > bottom()) doc.addPage(); };
    const h1 = (t) => { room(60); doc.moveDown(0.9).font('Helvetica-Bold').fontSize(13).fillColor('#111').text(t, 54); doc.moveTo(54, doc.y + 2).lineTo(54 + W, doc.y + 2).strokeColor('#bbb').lineWidth(0.6).stroke(); doc.moveDown(0.45); };
    const line = (label, value, bold) => { room(18); const top = doc.y; doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10.5).fillColor('#111').text(label, 54, top, { width: W - 130 }); const after = doc.y; doc.text(value, 54 + W - 125, top, { width: 125, align: 'right' }); doc.y = Math.max(after, doc.y); };
    const note = (t) => { room(30); doc.font('Helvetica').fontSize(9).fillColor('#555').text(t, 54, doc.y, { width: W }); doc.fillColor('#111'); };

    doc.font('Helvetica-Bold').fontSize(20).fillColor('#111').text(`${y.name} expenses, ${y.year}`, 54, 54);
    doc.font('Helvetica').fontSize(10.5).fillColor('#555').text(`From Ledger, made ${nice(iso(new Date()))}. Purchases claimed for this gig, the miles logged, and the receipt pictures kept.`, { width: W });

    h1('Totals');
    for (const k of y.byKind) line(`${k.label} (${k.count})`, cents(k.total));
    line('Claimed purchases', cents(y.claimed), true);
    if (y.miles) {
      doc.moveDown(0.3);
      line('Miles logged', `${y.miles.toLocaleString('en-US')} miles`);
      if (y.rate) {
        line(`At the IRS standard rate for ${y.year} (${cents(y.rate)} a mile, as you set it)`, cents(y.mileage));
        note('This might count toward your deductions; ask a tax preparer.');
      } else note(`No IRS mileage rate was set for ${y.year} in Ledger, so no figure is shown for the miles.`);
    }
    if (y.byKind.some((k) => k.id === 'meals')) note('Work meals are often only partly deductible. The share claimed is shown beside each one; ask a tax preparer.');

    h1(`Purchases (${y.count})`);
    if (!y.purchases.length) note('No purchases were claimed for this gig in the year.');
    for (const p of y.purchases) {
      room(32);
      line(`${nice(p.date)}   ${p.merchant}${y.gig === 'all' ? `   ${p.gigName}` : ''}`, cents(p.claim));
      doc.font('Helvetica').fontSize(9).fillColor('#555').text(`${p.kindLabel} · ${p.account}${p.pct < 100 ? ` · ${p.pct}% of ${cents(p.amount)}` : ''}${p.notes ? ` · ${p.notes}` : ''}${p.receipt ? '' : ' · no receipt picture'}`, 54, doc.y, { width: W });
      doc.fillColor('#111').moveDown(0.25);
    }

    if (y.log.length) {
      h1(`Miles (${y.miles.toLocaleString('en-US')})`);
      for (const m of y.log) line(`${nice(m.date)}   ${m.note || 'Miles'}${y.gig === 'all' ? `   ${m.gigName}` : ''}`, `${m.miles.toLocaleString('en-US')} mi`);
    }
    if (y.receipts.missing.length) {
      h1('Receipts');
      note(`No receipt picture for: ${y.receipts.missing.map((m) => `${m.merchant} (${nice(m.date)}, ${cents(m.amount)})`).join('; ')}.`);
    }

    // Receipt pictures: two to a page, each under its purchase.
    const pics = [];
    const seen = new Set();
    for (const p of y.purchases) {
      if (!p.receipt || seen.has(p.holder)) continue;
      seen.add(p.holder);
      const pic = db.prepare('SELECT image, type FROM receipts WHERE transaction_id = ?').get(p.holder);
      if (pic) pics.push({ p, pic });
    }
    const half = (doc.page.height - 54 - 84) / 2;
    pics.forEach(({ p, pic }, i) => {
      if (i % 2 === 0) doc.addPage();
      const top = 54 + (i % 2) * half;
      doc.font('Helvetica-Bold').fontSize(11).fillColor('#111').text(`${p.merchant}   ${nice(p.date)}   ${cents(p.amount)}`, 54, top, { width: W });
      const y0 = doc.y + 4;
      if (/jpe?g|png/.test(pic.type)) {
        try { doc.image(Buffer.from(pic.image), 54, y0, { fit: [W, half - (y0 - top) - 14], align: 'center' }); }
        catch { doc.font('Helvetica').fontSize(9).fillColor('#555').text('This picture could not be printed here. It can be opened in Ledger, on Transactions.', 54, y0, { width: W }); }
      } else doc.font('Helvetica').fontSize(9).fillColor('#555').text('This picture is in a format that can\'t be printed here. It can be opened in Ledger, on Transactions.', 54, y0, { width: W });
    });

    // The footer, on every page.
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.font('Helvetica').fontSize(8).fillColor('#888').text(`A record of costs kept in Ledger. Not tax advice.   Page ${i + 1} of ${range.count}`, 54, doc.page.height - 54 - 10, { width: W, align: 'center', lineBreak: false });
    }
    doc.end();
  });
}

export function installGigReport(app) {
  const yearOf = (v) => { const n = Number(v); const now = new Date().getFullYear(); return Number.isInteger(n) && n >= 2000 && n <= now + 1 ? n : now; };
  const summary = (year) => ({
    year, kinds: KINDS.map(([id, label]) => ({ id, label })), gigs: gigList(), rate: mileRate(year), milesInEstimate: milesInEstimate(),
    years: [...new Set([new Date().getFullYear(), ...db.prepare("SELECT DISTINCT substr(date, 1, 4) y FROM transactions WHERE deduct_pct > 0 AND deduct_kind = 'vipkid' UNION SELECT DISTINCT substr(date, 1, 4) FROM gig_miles").all().map((r) => Number(r.y))])].filter(Boolean).sort((a, b) => b - a),
    each: gigList().map((g) => { const y = gigYear(g.id ?? 0, year); return { id: g.id, name: g.name, claimed: y.claimed, count: y.count, miles: y.miles, mileage: y.mileage, byKind: y.byKind, receipts: { kept: y.receipts.kept, missing: y.receipts.missing.length } }; }),
  });
  app.get('/api/gig-report', (req, res) => res.json(summary(yearOf(req.query.year))));

  // Which gig a claimed purchase is for, and its kind.
  app.patch('/api/transactions/:id/gig-claim', (req, res) => {
    const t = db.prepare("SELECT id FROM transactions WHERE id = ? AND deduct_pct > 0 AND deduct_kind = 'vipkid'").get(Number(req.params.id));
    if (!t) return res.status(404).json({ error: 'That purchase isn\'t claimed for a side gig.' });
    const b = req.body || {};
    if ('gig' in b) db.prepare('UPDATE transactions SET gig_id = ? WHERE id = ?').run(gigId(b.gig), t.id);
    if ('kind' in b) {
      if (b.kind !== null && !KIND[b.kind]) return res.status(400).json({ error: 'Choose a kind of cost.' });
      db.prepare('UPDATE transactions SET cost_kind = ? WHERE id = ?').run(b.kind === 'other' ? 'other' : b.kind, t.id);
    }
    res.json(db.prepare('SELECT id, gig_id, cost_kind FROM transactions WHERE id = ?').get(t.id));
  });

  app.get('/api/gig-miles', (req, res) => { const y = yearOf(req.query.year); res.json({ year: y, log: miles(y), rate: mileRate(y) }); });
  app.post('/api/gig-miles', (req, res) => {
    const b = req.body || {};
    if (!gigList().length) return res.status(400).json({ error: 'Set up a side gig first, in Settings.' });
    const date = String(b.date || iso(new Date()));
    if (!isDate(date)) return res.status(400).json({ error: 'Enter the date of the trip.' });
    let n = Number(b.miles);
    if (!(n > 0 && n < 10000)) return res.status(400).json({ error: 'Enter the miles, more than 0.' });
    if (b.round) n *= 2;
    const r = db.prepare('INSERT INTO gig_miles (gig_id, date, miles, note) VALUES (?, ?, ?, ?)').run(gigId(b.gig), date, round(n), String(b.note || '').trim().slice(0, 200));
    res.json({ id: Number(r.lastInsertRowid), miles: round(n) });
  });
  app.delete('/api/gig-miles/:id', (req, res) => { db.prepare('DELETE FROM gig_miles WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); });
  app.put('/api/gig-miles/rate', (req, res) => {
    const year = yearOf(req.body?.year), raw = req.body?.rate;
    if (raw === '' || raw == null) { setSetting(`mile_rate_${year}`, ''); return res.json(summary(year)); }
    const n = Number(raw);
    if (!(n > 0 && n < 5)) return res.status(400).json({ error: 'Enter the rate in dollars a mile, such as 0.70.' });
    setSetting(`mile_rate_${year}`, String(Math.round(n * 1000) / 1000));
    res.json(summary(year));
  });
  app.put('/api/gig-miles/estimate', (req, res) => { setSetting('miles_in_estimate', req.body?.on ? '1' : '0'); res.json(summary(yearOf(req.body?.year))); });

  // The report itself: ?gig=<id>, 0 for the first gig, or all; ?as=csv for the spreadsheet.
  // Also at addresses ending .pdf and .csv, which the apps' download handling goes by.
  app.get(['/api/gig-report/file', '/api/gig-report.pdf', '/api/gig-report.csv'], async (req, res) => {
    if (!gigList().length) return res.status(400).json({ error: 'Set up a side gig first, in Settings.' });
    const which = req.query.gig === 'all' ? 'all' : Number(req.query.gig) || 0;
    const y = gigYear(which, yearOf(req.query.year));
    const name = fileName(y);
    if (req.query.as === 'csv' || req.path.endsWith('.csv')) {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
      return res.send(spreadsheet(y));
    }
    const same = ledgerMark();
    try {
      const buf = await pdf(y);
      stillSame(same);   // never a report made partly from a Ledger brought in while it was made
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${name}.pdf"`);
      res.send(buf);
    } catch (e) { if (!replacedAnswer(res, e)) res.status(500).json({ error: `The report could not be made: ${e.message}` }); }
  });
}
