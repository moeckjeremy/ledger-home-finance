// Taxes, "Expense report" (2026-12-07, server/gigreport.js): one box, with a gig menu (each gig, and "All gigs" when
// there is more than one) and a year, and one main button, "Make the report" (a PDF); the spreadsheet is a quiet
// choice beside it. Above it, the answer first: what is claimed, by kind, and the miles. The mileage line points and
// never decides.
import { useState } from 'react';
import { api, cents, useData } from '../lib';
import { at } from '../base';
import { Tuck } from '../ui';
import { MilesForm } from '../GigMiles';
import { locale, plural, t } from '../i18n';

type Each = { id: number | null; name: string; claimed: number; count: number; miles: number; mileage: number | null; byKind: { id: string; label: string; total: number; count: number }[]; receipts: { kept: number; missing: number } };
type Summary = { year: number; years: number[]; gigs: { id: number | null; name: string }[]; rate: number | null; milesInEstimate: boolean; each: Each[] };

export function GigReport({ onChange }: { onChange: () => void }) {
  const [year, setYear] = useState(new Date().getFullYear());
  const { data: s, reload } = useData<Summary>(`/api/gig-report?year=${year}`);
  const [which, setWhich] = useState<string>('first');
  const [rate, setRate] = useState<string | null>(null);
  const [logging, setLogging] = useState(false);
  const [err, setErr] = useState('');
  if (!s || !s.gigs.length) return null;
  const all = which === 'all' && s.each.length > 1;
  const pick = all ? null : s.each.find((g) => String(g.id ?? 'first') === which) || s.each[0];
  const totals = all
    ? { claimed: s.each.reduce((a, g) => a + g.claimed, 0), count: s.each.reduce((a, g) => a + g.count, 0), miles: s.each.reduce((a, g) => a + g.miles, 0), mileage: s.rate ? s.each.reduce((a, g) => a + (g.mileage || 0), 0) : null,
      byKind: Object.values(s.each.flatMap((g) => g.byKind).reduce((m: Record<string, any>, k) => { m[k.id] = { ...k, total: (m[k.id]?.total || 0) + k.total, count: (m[k.id]?.count || 0) + k.count }; return m; }, {})) as Each['byKind'],
      receipts: { kept: s.each.reduce((a, g) => a + g.receipts.kept, 0), missing: s.each.reduce((a, g) => a + g.receipts.missing, 0) } }
    : pick!;
  const gigParam = all ? 'all' : String(pick!.id ?? 0);
  const file = (ext: 'pdf' | 'csv') => at(`/api/gig-report.${ext}?gig=${gigParam}&year=${year}`);
  const changed = () => { reload(); onChange(); };
  const saveRate = async () => {
    if (rate == null) return;
    setErr('');
    try { await api('/api/gig-miles/rate', { method: 'PUT', body: { year, rate: rate.trim() } }); setRate(null); changed(); } catch (e: any) { setErr(e.message); }
  };
  const miles = Math.round(totals.miles * 10) / 10;
  return (
    <section className="card gig-report" data-go="gig-report">
      <div className="gig-report-pick">
        {s.each.length > 1 && (
          <label className="field"><span>{t('Gig')}</span>
            <select value={all ? 'all' : String(pick!.id ?? 'first')} onChange={(e) => setWhich(e.target.value)}>
              {s.each.map((g) => <option key={g.id ?? 0} value={String(g.id ?? 'first')}>{g.name}</option>)}
              <option value="all">{t('All gigs')}</option>
            </select>
          </label>
        )}
        <label className="field"><span>{t('Year')}</span>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>{s.years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
        </label>
      </div>

      <div className="gig-report-sum">
        <div className="gig-report-total"><span>{totals.count ? t('Claimed purchases ({n})', { n: totals.count }) : t('Claimed purchases')}</span><b>{cents(totals.claimed)}</b></div>
        {totals.byKind.length > 0 && <ul className="gig-kinds">{totals.byKind.map((k) => <li key={k.id}><span>{k.label}</span><span>{cents(k.total)}</span></li>)}</ul>}
        {!totals.count && <p className="sub first">{t('Nothing is claimed for {gig} in {year} yet. Claim a purchase on Transactions, from its ⋯.', { gig: all ? t('your gigs') : pick!.name, year })}</p>}
        <div className="gig-miles-line">
          <span>{miles ? t('{n} miles', { n: miles.toLocaleString(locale()) }) : t('No miles logged')}{' · '}<button type="button" className="link" onClick={() => setLogging(true)}>{t('Log miles')}</button></span>
        </div>
        {miles > 0 && (s.rate && totals.mileage != null
          ? <p className="sub"><small>{t('{n} miles at the IRS standard rate for {year} ({rate} a mile, as you set it): {amount}. This might count toward your deductions; ask a tax preparer.', { n: miles.toLocaleString(locale()), year, rate: cents(s.rate), amount: cents(totals.mileage) })} <button type="button" className="link" onClick={() => setRate(String(s.rate))}>{t('Change the rate')}</button></small></p>
          : <p className="sub"><small>{t("Add this year's IRS mileage rate to see a figure.")} <button type="button" className="link" onClick={() => setRate('')}>{t('Add the rate')}</button></small></p>)}
        {rate != null && (
          <div className="add-actions gig-rate">
            <label className="field"><span>{t('IRS mileage rate for {year}, dollars a mile', { year })}</span><input type="number" inputMode="decimal" step="0.005" min="0" value={rate} placeholder="0.70" autoFocus onChange={(e) => setRate(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveRate()} /></label>
            <button type="button" onClick={saveRate}>{t('Save')}</button>
          </div>
        )}
        {s.rate != null && miles > 0 && (
          <label className="check"><input type="checkbox" checked={s.milesInEstimate} onChange={async (e) => { await api('/api/gig-miles/estimate', { method: 'PUT', body: { on: e.target.checked, year } }); changed(); }} /> {t('Include miles in my tax estimate')}</label>
        )}
        {err && <p className="error" role="alert">{err}</p>}
      </div>

      <div className="add-actions">
        <a className="button-link primary" href={file('pdf')} download>{t('Make the report')}</a>
        <a className="link gig-sheet" href={file('csv')} download>{t('or a spreadsheet')}</a>
      </div>
      <p className="sub"><small>{(() => {
        const pictures = totals.receipts.kept ? plural(totals.receipts.kept, '{n} receipt picture', '{n} receipt pictures') : t('any receipt pictures');
        return all ? t("Every gig's claimed purchases for {year}, totals by kind, miles, and {pictures}.", { year, pictures }) : t("{gig}'s claimed purchases for {year}, totals by kind, miles, and {pictures}.", { gig: pick!.name, year, pictures });
      })()}{totals.receipts.missing ? ` ${plural(totals.receipts.missing, '{n} purchase has no picture.', '{n} purchases have no picture.')}` : ''}</small></p>
      <Tuck q={t('What goes in the report')}>
        {t('Every purchase claimed for the gig in the year, with its date, shop, account, kind and the share claimed; totals by kind first; the miles logged; and the receipt pictures, two to a page. Give a purchase its kind on Transactions. Work meals are often only partly deductible: set the share in the % box, and ask a tax preparer. Nothing is sent anywhere; the report is made only when you ask for it.')}
      </Tuck>
      {logging && <MilesForm onClose={() => setLogging(false)} onSaved={changed} />}
    </section>
  );
}
