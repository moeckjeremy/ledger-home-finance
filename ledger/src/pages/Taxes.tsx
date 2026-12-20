import { Hint } from '../GoLinks';
import { setPage } from '../base';
import { goTo, jump } from '../go';
import { setTaxes, useTaxes } from '../lib';
const NOT_US = 'not-us';
import { StateMap } from '../StateMap';
import { useEffect, useRef, useState } from 'react';
import { api, cents, money, pct, useData } from '../lib';
import { NumField, Skeleton, Fold, Modal, openFold, Tuck, sure } from '../ui';
import { FederalParts, TaxMore, TaxPack, WhereToFind } from './TaxMore';
import { GigReport } from './GigReport';
import { TaxHints } from './TaxHints';
import { locale, lang, plural, t } from '../i18n';
import { rich } from './TaxMore';

/**
 * The two adults' first names, kept so reminders and the pay stub form can say whose stub they mean whoever
 * is reading ("Sam's pay stub", not "your spouse's"). Optional; saved when you leave the box.
 */
export function HouseholdNames({ joint }: { joint: boolean }) {
  const { data } = useData<{ names?: { you: string; spouse: string } }>('/api/paystub');
  const [v, setV] = useState<{ you?: string; spouse?: string }>({});
  const names = data?.names || { you: '', spouse: '' };
  const save = (who: 'you' | 'spouse') => async () => {
    const typed = (v[who] ?? names[who]).trim();
    if (typed === names[who]) return;
    await api('/api/paystub/names', { method: 'PUT', body: { [who]: typed } });
    dispatchEvent(new CustomEvent('ledger-refresh'));
  };
  const box = (who: 'you' | 'spouse', label: string) => (
    <label className="field"><span>{label}</span>
      <input type="text" maxLength={30} autoComplete="off" placeholder={t('Optional')} value={v[who] ?? names[who]} onChange={(e) => setV({ ...v, [who]: e.target.value })} onBlur={save(who)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
    </label>
  );
  return <>{box('you', t('Your first name'))}{joint && box('spouse', t("Your spouse's first name"))}</>;
}

// Where a payment is actually made: the governments' own sites, opened. Ledger can't pay or see
// a payment; the household types what it paid under "estimated payments made".
// Checked 2026-11-23: both IRS addresses answered, and atap.arkansas.gov redirected into its own site.
const PAY_IRS = 'https://www.irs.gov/payments/direct-pay-with-bank-account';
const PAY_IRS_ALL = 'https://www.irs.gov/payments';
const PAY_AR = 'https://atap.arkansas.gov/';
// Step by step through each site, from a tax preparer's instruction sheet for clients, brought
// up to date in October 2026 (which year to verify with, the tax period to choose).
// The sites change their wording now and then; the steps say what to look for, not exact button names.
// Each site's first entry says whether it is Arkansas's, so the choice never depends on the words shown.
const PAY_STEPS: [ar: boolean, site: string, intro: string, steps: string[]][] = [
  [false, t('The IRS: Direct Pay'), t('Have ready: your bank routing and account numbers, and a tax return from an earlier year that the IRS has already processed.'), [
    t('Choose to make a payment from your bank account (Direct Pay). It is free. Paying by card goes through an outside company and costs a fee.'),
    t('Reason for payment: "Estimated Tax" for a payment during the year (due April 15, June 15, September 15 and January 15). Choose "Balance Due" or "Tax Return or Notice" only when paying what a filed return says you owe.'),
    t('"Apply payment to" fills itself in as Form 1040-ES once Estimated Tax is chosen.'),
    t('Tax period: the year the payment is FOR. A payment made on January 15 is still for the year that just ended.'),
    t('Verify your identity with an earlier year\'s return: use the name and Social Security number of the first person listed on it, and the address exactly as it was on that return. If your latest return was filed recently, the IRS may not have processed it yet, so pick the year before.'),
    t('Enter the amount and a payment date no later than the due date, then your bank details. Check the box for an emailed confirmation.'),
    t('Review, sign electronically and submit. Save or print the confirmation and keep it with your tax papers.'),
  ]],
  [true, t('Arkansas: ATAP'), t('Have ready: your bank routing and account numbers and your Social Security number. No sign-in is needed.'), [
    t('Under Income Taxes, choose "Make Income Tax Payment".'),
    t('Choose ACH Debit (from your bank account, no fee). A card goes through an outside company and costs a fee.'),
    t('Tax account type: Individual Income Tax. Enter your Social Security number, name and email address.'),
    t('Payment type: "Estimated Payment" for a payment during the year, or "Return Payment" for what a filed return says you owe.'),
    t('Tax year: the year the payment is for. For an estimated payment, choose the quarter: 1 for April 15, 2 for June 15, 3 for September 15, 4 for January 15.'),
    t('Choose checking or savings and enter the bank details, a payment date no later than the due date, and the amount.'),
    t('Review, check the box saying you have, and submit. Save or print the confirmation.'),
  ]],
];

/** The state the household pays income tax to. Used on the Taxes page and in the setup guide. */
/** The first thing the Taxes page asks: a map to tap, with the plain menu beneath for anyone who prefers it. */
function ChooseState({ onPick }: { onPick: (code: string) => void }) {
  const { data: states } = useData<any[]>('/api/tax/states');
  if (!states) return null;
  return (
    <>
      <StateMap states={states} onPick={onPick} />
      <div className="state-list"><StatePick value="" onPick={onPick} label={t('Or choose from a list')} /></div>
    </>
  );
}

export function StatePick({ value, onPick, label = t('Your state') }: { value: string; onPick: (code: string) => void; label?: string }) {
  const { data: states } = useData<any[]>('/api/tax/states');
  // "Not in the United States" is a choice here too: it switches the whole tax section off, and choosing a
  // state afterward switches it back on.
  const taxesOn = useTaxes();
  const choose = async (v: string) => {
    if (v === NOT_US) return void setTaxes(false);
    if (!v) return;
    if (!taxesOn) await setTaxes(true);
    onPick(v);
  };
  return (
    <label className="field" data-go="state-pick"><span>{label}</span>
      <select value={taxesOn ? value || '' : NOT_US} onChange={(e) => choose(e.target.value)}>
        {!value && taxesOn && <option value="">{t('Choose your state…')}</option>}
        <option value={NOT_US}>{t('Not in the United States')}</option>
        {(states || (value ? [{ code: value, name: '…' }] : [])).map((x: any) => <option key={x.code} value={x.code}>{x.name}{x.none ? ` ${t('(no income tax)')}` : ''}</option>)}
      </select>
      <small>{taxesOn ? t('For state income tax. Arkansas is worked out in detail; other states by a simpler table of rates.') : t('The tax section is switched off. Choose a state to switch it back on.')}</small>
    </label>
  );
}

function PayLinks({ year, arkansas = true, arkansasCanWait = false, state }: { year: number; arkansas?: boolean; arkansasCanWait?: boolean; state?: any }) {
  // Arkansas's payment site is the only state one Ledger links to; elsewhere it says where to look.
  const elsewhere = state && state.code !== 'AR' && !state.none ? state.name : '';
  if (state && state.code !== 'AR') arkansas = false;
  const [steps, setSteps] = useState(false);
  return (
    <div className="pay-links">
      {steps && (
        <Modal title={t('Making a tax payment, step by step')} onClose={() => setSteps(false)}>
          <p className="sub first">{t("You make the payment on the government's own site. Your Social Security number and bank details are typed there, never into Ledger. The sites reword their screens from time to time, so look for the choice described rather than the exact words.")}</p>
          {PAY_STEPS.filter(([ar]) => arkansas || !ar).map(([ar, site, intro, list]) => (
            <div className="sources" key={site}>
              <h3>{site}</h3>
              <p className="sub">{intro}</p>
              <ol className="pay-steps">{list.map((step) => <li key={step}>{step}</li>)}</ol>
              <p><a className="button-link" href={ar ? PAY_AR : PAY_IRS} target="_blank" rel="noreferrer">{ar ? t('Open ATAP') : t('Open IRS Direct Pay')}</a></p>
            </div>
          ))}
          <p className="sub">{t('Afterward, type what you paid under "estimated payments made" on the Taxes page, so Ledger counts it. For this page, the tax period to choose is {year}.', { year })}</p>
        </Modal>
      )}
      <div className="add-actions">
        <a className="button-link" href={PAY_IRS} target="_blank" rel="noreferrer">{t('Pay the IRS (Direct Pay)')}</a>
        {arkansas && <a className="button-link" href={PAY_AR} target="_blank" rel="noreferrer">{t('Pay Arkansas (ATAP)')}</a>}
        <button type="button" className="link" onClick={() => setSteps(true)}>{t('Step by step')}</button>
      </div>
      <small>
        {rich(t('These open the government\'s own sites. At the IRS, choose "Estimated Tax" as the reason, Form 1040-ES, and tax year {year}; Direct Pay takes it from a bank account at no charge, and {link} (a card costs a fee).', { year }), { link: <a href={PAY_IRS_ALL} target="_blank" rel="noreferrer">{t('the IRS lists its other ways to pay')}</a> })}
        {arkansas ? ` ${t('At Arkansas, choose to make a payment for individual income tax as an estimated payment.')}${arkansasCanWait ? ` ${t("Arkansas doesn't require one before you file at this level, so paying ahead there is your choice.")}` : ''}` : ''}{elsewhere ? ` ${t('For {state}, estimated payments are made on its revenue department\'s own website; search for "{state} estimated income tax payment" and check the address ends in .gov.', { state: elsewhere })}` : ''} {t('Ledger can\'t make or see the payment: afterward, type what you paid under "estimated payments made" so it counts.')}
      </small>
    </div>
  );
}

const QUARTERS = [
  { label: t('January to March'), due: t('April 15') },
  { label: t('April and May'), due: t('June 15') },
  { label: t('June to August'), due: t('September 15') },
  { label: t('September to December'), due: t('January 15') },
];

// The kinds of deduction. Business expenses belong to the side gig, so a household without one doesn't see them.
const kindsFor = (gig: { on: boolean; name: string }, teachers: number) => {
  const name = gig.name;
  const all = [
  { id: 'business', title: t('{gig} business expenses', { gig: name }), help: t('Costs of doing the work: computer gear, supplies, props, a share of internet. These lower your profit from it, so they cut self-employment tax as well as income tax. Add a yearly figure here only for things that are not in your transactions.'), example: t('Teaching props') },
  { id: 'teaching', title: t('Teaching job expenses'), help: t('Classroom supplies, books, and equipment you pay for yourselves and are not reimbursed for.'), example: t('Classroom supplies') },
  { id: 'adjustment', title: t('Income adjustments'), help: t('Taken off your income whether or not you itemize: IRA or HSA contributions made outside payroll, student loan interest, self-employed health insurance.'), example: t('Student loan interest') },
  { id: 'itemized', title: t('Itemized deductions'), help: t('Mortgage interest, charitable giving, property and state taxes, large medical bills. These only help once they add up to more than the standard deduction.'), example: t('Mortgage interest') },
  ];
  return all.filter((k) => (k.id !== 'business' || gig.on) && (k.id !== 'teaching' || teachers > 0));
};

const asDataUrl = (file: Blob) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(new Error(t("That file couldn't be opened."))); r.readAsDataURL(file); });
type StubRow = { this: string; ytd: string };
const STUB_ROWS: [key: 'gross' | 'pretax' | 'federal' | 'state', label: string][] = [
  ['gross', t('Gross pay')], ['pretax', t('Pre-tax deductions')], ['federal', t('Federal tax withheld')], ['state', t('State tax withheld')],
];

// Month names in the chosen language, from the device's own calendar words.
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(locale(), { month: 'long' }));
const MONTHS_SHORT = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(locale(), { month: 'short' }));
const shortDate = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))).toLocaleDateString(locale(), { month: 'short', day: 'numeric' }) : '');
const RING_WORDS: Record<string, string> = { done: t('filled in'), partial: t('partly filled in'), late: t('past due'), due: t('due now'), later: t('not due yet'), off: t('no pay that month') };
const PERSON_WORDS: Record<string, string> = { done: t('On a pay stub'), late: t('Past due: nothing entered'), due: t('Due now: nothing entered yet'), later: t('Not due yet'), off: t('Marked as no pay this month') };
// A slice of a ring between two radii, from angle a0 to a1 in degrees (0 is the top, clockwise).
const slice = (cx: number, cy: number, r0: number, r1: number, a0: number, a1: number) => {
  const pt = (r: number, a: number) => { const rad = ((a - 90) * Math.PI) / 180; return `${(cx + r * Math.cos(rad)).toFixed(2)} ${(cy + r * Math.sin(rad)).toFixed(2)}`; };
  return `M${pt(r1, a0)} A${r1} ${r1} 0 0 1 ${pt(r1, a1)} L${pt(r0, a1)} A${r0} ${r0} 0 0 0 ${pt(r0, a0)} Z`;
};

/**
 * The year as a ring of twelve slices, one a month, each split into a band per adult (the outer band is
 * the first adult). A band is filled when a pay stub covers that month for that person, red when the month
 * has gone by with nothing, amber when it is due now, and faint when it isn't time yet. Choosing a slice
 * shows that month for each person, with the ways to fill it in.
 */
function PayRing({ c, month, onPick }: { c: any; month: number; onPick: (m: number) => void }) {
  const C = 150, people = c.people as any[];
  const bands = people.length > 1 ? [[96, 122], [66, 92]] : [[70, 122]];
  const inCount = c.ring.filter((r: string, i: number) => i < c.month && (r === 'done' || r === 'off')).length;
  return (
    <svg className="pay-ring" viewBox="0 0 300 300" role="group" aria-label={t('Pay stubs for {year} by month', { year: c.year })}>
      {MONTHS.map((m, i) => {
        const a0 = i * 30 + 1.6, a1 = (i + 1) * 30 - 1.6, mid = ((i * 30 + 15 - 90) * Math.PI) / 180;
        const label = `${m}: ${RING_WORDS[c.ring[i]]}${people.length > 1 ? `. ${people.map((p) => `${p.name || (p.who === 'spouse' ? t('Spouse') : t('You'))}: ${PERSON_WORDS[p.status[i]].toLowerCase()}`).join('. ')}` : ''}`;
        return (
          <g key={m} className={`ring-month ${c.ring[i]}${month === i + 1 ? ' on' : ''}${c.month === i + 1 ? ' now' : ''}`} role="button" tabIndex={0} aria-label={label} aria-pressed={month === i + 1}
            onClick={() => onPick(i + 1)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(i + 1); } }}>
            <title>{label}</title>
            <path className="hit" d={slice(C, C, 60, 148, i * 30, (i + 1) * 30)} />
            {people.map((p, k) => <path key={p.who} className={`band ${p.status[i]}`} d={slice(C, C, bands[k][0], bands[k][1], a0, a1)} />)}
            <path className="pick" d={slice(C, C, bands[bands.length - 1][0] - 3, 125, a0 - 0.8, a1 + 0.8)} />
            <text x={C + 137 * Math.cos(mid)} y={C + 137 * Math.sin(mid) + 4} textAnchor="middle">{MONTHS_SHORT[i]}</text>
          </g>
        );
      })}
      <text className="ring-big" x={C} y={C - 2} textAnchor="middle">{t('{n} of {total}', { n: inCount, total: Math.max(c.month, 0) })}</text>
      <text className="ring-small" x={C} y={C + 16} textAnchor="middle">{t('months so far')}</text>
    </svg>
  );
}

/**
 * What pay the estimate is counting, month by month, for each adult (`payCoverage` in server/paystub.js):
 * months on a pay stub, months estimated from the last stub, and months with nothing entered, then each
 * job's stub in a line of its own. Shown above "Fill in from a pay stub" wherever that form is.
 */
function PayCoverage({ c, onChange, onAdd }: { c: any; onChange: () => void; onAdd: (who: 'you' | 'spouse', month: number, upload: boolean) => void }) {
  const [err, setErr] = useState('');
  // The month chosen on the ring: this month to begin with, or the first one that wants attention.
  const [picked, setPicked] = useState(0);
  if (!c?.people?.length) return null;
  const wants = c.ring.findIndex((r: string) => r === 'late' || r === 'partial' || r === 'due');
  const month = picked || (wants >= 0 ? wants + 1 : c.month || 1);
  const skip = (who: string, on: boolean) => async () => {
    setErr('');
    try { await api('/api/paystub/skip', { method: 'PUT', body: { who, month, on } }); onChange(); } catch (e: any) { setErr(e.message); }
  };
  const nameOf = (p: any) => p.name || (p.who === 'spouse' ? t('Your spouse') : t('You'));
  const remove = (id: string) => async () => {
    if (!(await sure(t("Remove this pay stub? That job's pay and withholding come out of the year's figures.")))) return;
    setErr('');
    try { await api(`/api/paystub/${id}`, { method: 'DELETE' }); onChange(); } catch (e: any) { setErr(e.message); }
  };
  const used = new Set<string>([...c.ring, ...c.people.flatMap((p: any) => p.status)]);
  return (
    <div className="pay-cover">
      <h3>{t('Pay stubs for {year}, month by month', { year: c.year })}</h3>
      <div className="pay-wheel">
        <PayRing c={c} month={month} onPick={setPicked} />
        <div className="pay-month" aria-live="polite">
          <div className="pay-head"><b>{MONTHS[month - 1]}</b><span className={`ring-tag ${c.ring[month - 1]}`}>{RING_WORDS[c.ring[month - 1]]}</span></div>
          {c.people.map((p: any) => {
            const st = p.status[month - 1];
            const job = p.jobs.find((j: any) => !j.stale && month >= j.from && month <= j.to);
            return (
              <div className="pay-slot" key={p.who}>
                <div><span className={`dot ${st}`} /><b>{nameOf(p)}</b> <span className="when">{PERSON_WORDS[st]}{st === 'later' && month === c.month ? ` ${t('(usually paid by the {day})', { day: lang() === 'en' ? `${p.dueDay}${['th', 'st', 'nd', 'rd'][p.dueDay % 10 > 3 || (p.dueDay > 10 && p.dueDay < 14) ? 0 : p.dueDay % 10]}` : p.dueDay })}` : ''}</span></div>
                {st === 'done' && job && <small>{job.pay_date ? t('Covered by the {employer} stub dated {date}, whose year to date runs from {month}.', { employer: job.employer || t('job'), date: shortDate(job.pay_date), month: MONTHS[job.from - 1] }) : t('Covered by the {employer} stub, whose year to date runs from {month}.', { employer: job.employer || t('job'), month: MONTHS[job.from - 1] })} {t('A later stub from the same job replaces it.')}</small>}
                {st !== 'done' && st !== 'off' && !p.jobs.length && p.wages > 0 && <small>{p.who === 'spouse' ? t('A yearly figure is typed in for them, so the estimate still works, but no stub backs this month.') : t('A yearly figure is typed in for you, so the estimate still works, but no stub backs this month.')}</small>}
                <div className="add-actions">
                  {st !== 'off' && <button type="button" className={st === 'done' ? '' : 'primary'} onClick={() => onAdd(p.who, month, true)}>{t('Upload a pay stub')}</button>}
                  {st !== 'off' && <button type="button" onClick={() => onAdd(p.who, month, false)}>{t('Type it in')}</button>}
                  {st !== 'done' && st !== 'off' && <button type="button" className="link" onClick={skip(p.who, true)}>{t('No pay this month')}</button>}
                  {st === 'off' && <button type="button" className="link" onClick={skip(p.who, false)}>{t('Undo "no pay this month"')}</button>}
                </div>
              </div>
            );
          })}
          <p className="sub">{t('One stub covers every month back to when that job began, because it carries the year to date. So the newest stub from each job is all Ledger needs.')}</p>
        </div>
      </div>
      <p className="pay-key">
        {used.has('done') && <span><i className="dot done" />{t('Filled in')}</span>}
        {used.has('partial') && <span><i className="dot partial" />{t('Partly: one of you still to add')}</span>}
        {used.has('due') && <span><i className="dot due" />{t('Due now')}</span>}
        {used.has('late') && <span><i className="dot late" />{t('Past due')}</span>}
        {used.has('later') && <span><i className="dot later" />{t('Not due yet')}</span>}
        {used.has('off') && <span><i className="dot off" />{t('No pay that month')}</span>}
        {c.people.length > 1 && <span>{t('Outer band: {outer}. Inner band: {inner}.', { outer: nameOf(c.people[0]), inner: nameOf(c.people[1]) })}</span>}
      </p>
      {c.people.map((p: any) => {
        const whose = p.name ? t("{name}'s pay", { name: p.name }) : p.who === 'spouse' ? t("Your spouse's pay") : t('Your pay');
        return (
          <div className="pay-person" key={p.who}>
            <div className="pay-head"><b>{whose}</b><span className="num">{cents(p.wages)} <small>{t('counted for the year')}</small></span></div>
            {p.jobs.map((j: any) => (
              <div className="pay-job" key={j.id}>
                <div className="grow">
                  <b>{j.employer || t('A job')}</b> <span className="when">{j.from === j.to ? MONTHS[j.from - 1] : t('{from} to {to}', { from: MONTHS[j.from - 1], to: MONTHS[j.to - 1] })}</span>
                  <small>
                    {j.left > 0
                      ? j.pay_date
                        ? plural(j.left, '{amount} on the stub dated {date}, plus {n} more check estimated at {each}.', '{amount} on the stub dated {date}, plus {n} more checks estimated at {each}.', { amount: cents(j.soFar), date: shortDate(j.pay_date), each: cents(j.toCome) })
                        : plural(j.left, '{amount} on the stub, plus {n} more check estimated at {each}.', '{amount} on the stub, plus {n} more checks estimated at {each}.', { amount: cents(j.soFar), each: cents(j.toCome) })
                      : j.pay_date
                        ? t('{amount} on the stub dated {date}, and no more checks from this job.', { amount: cents(j.soFar), date: shortDate(j.pay_date) })
                        : t('{amount} on the stub, and no more checks from this job.', { amount: cents(j.soFar) })}
                    {' '}{t('Tax withheld for the year: federal {federal}, state {state}.', { federal: cents(j.federal), state: cents(j.state) })}
                    {j.stale ? ` ${t("This stub isn't from {year}, so it shouldn't be counted: remove it and add one from {year}.", { year: c.year })}` : ''}
                  </small>
                </div>
                <button className="link" onClick={remove(j.id)}>{t('Remove')}</button>
              </div>
            ))}
            {p.other.map((o: any, i: number) => (
              <div className="pay-job" key={`o${i}`}><div className="grow"><b>{o.name || t('Another job')}</b><small>{t('{amount} typed for the year under "More about your household", on top of the figure above. Its months aren\'t known.', { amount: cents(o.wages) })}</small></div></div>
            ))}
            {!p.jobs.length && (p.earlier
              ? <p className="sub">{t('This yearly figure came from a pay stub{details}, added before Ledger kept each stub.', { details: `${p.earlier.employer ? ` (${p.earlier.employer})` : ''}${p.earlier.pay_date ? ` ${t('dated {date}', { date: shortDate(p.earlier.pay_date) })}` : ''}` })} {t('Add the latest stub again, and the last stub of any earlier job this year, to see which months it covers.')}</p>
              : p.wages > 0 ? <p className="sub">{t('This is a yearly figure typed in the salary box, so there are no months to show. Add a pay stub to see which months are covered and to fill in the tax withheld.')}</p> : null)}
            {p.jobs.some((j: any) => j.left > 0 && !j.stale) && <p className="sub">{t("Pay after the newest stub's date is an estimate: its check repeated for each one still to come. A later stub replaces the estimate with what was really paid.")}</p>}
            {p.typedOver && <p className="sub"><b>{t('The salary box says {typed}, but these stubs add up to {total}.', { typed: cents(p.wages), total: cents(p.total) })}</b> {t('The estimate uses the salary box. Add a stub again to bring them back in step.')}</p>}
          </div>
        );
      })}
      {err && <p className="error" role="alert"><Hint text={err} /></p>}
    </div>
  );
}

/**
 * Fills in a person's wages, pre-tax deductions and withholding from a pay stub. Claude reads the
 * stub; the figures are shown to check and correct, and the year is worked out as year to date plus
 * this check's figure for each check still to come.
 */
export function PayStub({ joint, onSaved }: { joint: boolean; onSaved: () => void }) {
  const { data: have, reload } = useData('/api/paystub');
  const named = { you: have?.names?.you || '', spouse: have?.names?.spouse || '' };
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState<'you' | 'spouse'>('you');
  const fileBox = useRef<HTMLInputElement>(null);
  const [read, setRead] = useState<any>(null);
  const [rows, setRows] = useState<Record<string, StubRow>>({});
  const [left, setLeft] = useState('');
  // The first month this job paid this year, and which kept stub this one takes the place of ('' adds another job).
  const [first, setFirst] = useState('1');
  const [replaces, setReplaces] = useState('');
  const [employer, setEmployer] = useState('');
  const [payDate, setPayDate] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const blank = () => Object.fromEntries(STUB_ROWS.map(([k]) => [k, { this: '', ytd: '' }]));
  const begin = () => { setOpen(true); setRead(null); setRows(blank()); setLeft(''); setFirst('1'); setReplaces(''); setEmployer(''); setPayDate(''); setErr(''); setNote(''); };
  // The stubs already kept for the person chosen: a new stub either takes one's place or is another job.
  const mine: any[] = have?.coverage?.people?.find((p: any) => p.who === who)?.jobs || [];
  const likely = (employer: string, jobs: any[]) => {
    const words = (w: string) => w.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
    const mineWords = words(employer || '');
    const same = jobs.find((j) => words(j.employer || '').some((w) => mineWords.includes(w)));
    return same ? same.id : !employer && jobs.length === 1 ? jobs[0].id : '';
  };
  useEffect(() => { setReplaces(likely(employer, mine)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [who, read, mine.length]);
  // Arriving from the dashboard's pay stub reminder: open the form for the person it named and bring it into view.
  const box = useRef<HTMLDivElement>(null);
  const arrived = useRef<string | null>(null);
  useEffect(() => {
    // Read once and remembered, so it still holds if this runs a second time (as it does in development).
    if (arrived.current === null) {
      arrived.current = '';
      try { arrived.current = sessionStorage.getItem('ledger-stub-open') || ''; sessionStorage.removeItem('ledger-stub-open'); } catch { /* private window */ }
    }
    const asked = arrived.current;
    if (!asked) return;
    begin();
    if (asked === 'spouse' && joint) setWho('spouse');
    // Twice: the page scrolls to its top on arrival and its cards fill in a moment later.
    const ts = [400, 1000].map((ms) => setTimeout(() => box.current?.scrollIntoView({ block: 'center' }), ms));
    return () => ts.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErr(''); setBusy(t('Reading the pay stub…'));
    try {
      const r = await api('/api/paystub/read', { method: 'POST', body: { file: await asDataUrl(file) } });
      setRead(r);
      setRows(Object.fromEntries(STUB_ROWS.map(([k]) => [k, { this: r[k].this != null ? String(r[k].this) : '', ytd: r[k].ytd != null ? String(r[k].ytd) : '' }])));
      setLeft(r.checksLeft != null ? String(r.checksLeft) : '');
      setFirst(String(r.firstMonth || 1));
      setEmployer(r.employer || ''); setPayDate(r.pay_date || '');
      setReplaces(likely(r.employer || '', mine));
    } catch (e: any) { setErr(e.message); }
    setBusy('');
  };
  // From a slice of the ring: the form opens for that person, dated in that month, and the file chooser too if asked.
  const startFor = (w: 'you' | 'spouse', month: number, upload: boolean) => {
    begin(); setWho(w);
    const y = have?.coverage?.year, today = new Date();
    if (y && !upload) {
      const last = new Date(y, month, 0).getDate();
      const day = today.getFullYear() === y && today.getMonth() + 1 === month ? today.getDate() : last;
      setPayDate(`${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
    }
    if (upload) fileBox.current?.click();
  };
  const form = useRef<HTMLDivElement>(null);
  const num = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) ? 0 : Number(v));
  const yearly = (k: string) => Math.round((num(rows[k]?.ytd ?? '') + num(rows[k]?.this ?? '') * num(left)) * 100) / 100;
  const filled = STUB_ROWS.some(([k]) => (rows[k]?.ytd ?? '') !== '' || (rows[k]?.this ?? '') !== '');
  const use = async () => {
    setErr('');
    try {
      const r = await api('/api/paystub/apply', { method: 'POST', body: {
        who, wages: yearly('gross'), pretax: yearly('pretax'), federal: yearly('federal'), state: yearly('state'), employer: employer.trim(), pay_date: payDate,
        parts: Object.fromEntries(STUB_ROWS.map(([k]) => [k, { ytd: num(rows[k]?.ytd ?? ''), this: num(rows[k]?.this ?? '') }])),
        left: num(left), first_month: Number(first), frequency: read?.frequency || 'unknown', replaces: mine.length ? replaces : 'all',
      } });
      setNote(r.complete
        ? t('Saved. Wages, pre-tax deductions and withholding are filled in, so "Where you stand" above is now worked out.')
        : r.waitingOn === 'spouse' ? t("Saved. Add your spouse's pay stub too and the withholding totals will be filled in.") : t('Saved. Add your own pay stub too and the withholding totals will be filled in.'));
      setOpen(false); reload(); onSaved();
    } catch (e: any) { setErr(e.message); }
  };
  const edit = (k: string, col: 'this' | 'ytd') => (e: any) => setRows({ ...rows, [k]: { ...rows[k], [col]: e.target.value } });
  return (
    <div className="paystub" ref={box}>
      <PayCoverage c={have?.coverage} onChange={() => { reload(); onSaved(); }} onAdd={startFor} />
      <input ref={fileBox} type="file" accept="application/pdf,image/*" onChange={pick} hidden />
      {note && <p className="good" role="status">{note}</p>}
      <button onClick={begin}>{t('Fill in from a pay stub')}</button>
      {open && (
        <Modal title={who === 'spouse' ? (named.spouse ? t("Add {name}'s pay stub", { name: named.spouse }) : t("Add your spouse's pay stub")) : named.you ? t("Add {name}'s pay stub", { name: named.you }) : t('Add a pay stub')} onClose={() => setOpen(false)}>
        <div className="stack stub-form" style={{ gap: 10 }} ref={form}>
          <p className="sub first">
            {t("Upload a recent pay stub as a PDF, photo or screenshot. It is sent to Claude to be read and isn't kept. You'll see the figures before anything is saved.")}
            {' '}{t('The later in the year the stub, the closer the result.')}
          </p>
          <div className="add-actions">
            {joint && (
              <select value={who} aria-label={t('Whose pay stub')} onChange={(e) => setWho(e.target.value as 'you' | 'spouse')}>
                <option value="you">{named.you ? t("{name}'s pay stub", { name: named.you }) : t('My pay stub')}</option><option value="spouse">{named.spouse ? t("{name}'s pay stub", { name: named.spouse }) : t("My spouse's pay stub")}</option>
              </select>
            )}
            <button type="button" className="primary" disabled={!!busy} onClick={() => fileBox.current?.click()}>{t('Upload the stub')}</button>
          </div>
          {busy && <p className="sub" role="status">{busy}</p>}
          {read && <p className="sub">{read.pay_date ? t('Read from {source}, paid {date}.', { source: read.employer || t('the stub'), date: read.pay_date }) : t('Read from {source}.', { source: read.employer || t('the stub') })} {t('Check each figure against the stub and correct any that are wrong or blank.')}{read.unsure ? ` ${t("Claude's note: {note}", { note: read.unsure })}` : ''}{read.pay_date && !read.pay_date.startsWith(String(read.year)) ? ` ${t("This stub isn't from {year}, the year the estimate is for.", { year: read.year })}` : ''}</p>}
          <table className="table stub-table">
            <thead><tr><th></th><th className="r">{t('This check')}</th><th className="r">{t('Year to date')}</th><th className="r">{t('Whole year')}</th></tr></thead>
            <tbody>
              {STUB_ROWS.map(([k, label]) => (
                <tr key={k}>
                  <td>{label}</td>
                  <td className="r"><input type="number" min="0" step="0.01" inputMode="decimal" aria-label={t('{label}, this check', { label })} value={rows[k]?.this ?? ''} onChange={edit(k, 'this')} /></td>
                  <td className="r"><input type="number" min="0" step="0.01" inputMode="decimal" aria-label={t('{label}, year to date', { label })} value={rows[k]?.ytd ?? ''} onChange={edit(k, 'ytd')} /></td>
                  <td className="r num">{cents(yearly(k))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="add-grid">
            <label className="field"><span>{t('Employer')}</span>
              <input type="text" maxLength={80} autoComplete="off" value={employer} onChange={(e) => setEmployer(e.target.value)} onBlur={() => setReplaces(likely(employer, mine))} />
            </label>
            <label className="field"><span>{t('Pay date on the stub')}</span>
              <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
              <small>{t("The stub's year to date counts up to this day.")}</small>
            </label>
            <label className="field"><span>{t('Checks still to come this year')}</span>
              <input type="number" min="0" step="1" value={left} onChange={(e) => setLeft(e.target.value)} />
              <small>{t('Whole year is year to date plus this check for each one still to come. 0 if this job has ended.')}</small>
            </label>
            <label className="field"><span>{t('This job first paid this year in')}</span>
              <select value={first} onChange={(e) => setFirst(e.target.value)}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
              <small>{t('January unless the job began during the year. It decides which months this stub covers.')}</small>
            </label>
            {mine.length > 0 && (
              <label className="field"><span>{t('This stub is')}</span>
                <select value={replaces} onChange={(e) => setReplaces(e.target.value)}>
                  {mine.map((j) => <option key={j.id} value={j.id}>{t('Newer stub from {employer}', { employer: j.employer || t('the same job') })}</option>)}
                  <option value="">{t('Another job this year')}</option>
                </select>
                <small>{replaces ? t('It takes the place of the stub kept for that job.') : t("It is added to the other jobs' pay.")}</small>
              </label>
            )}
          </div>
          {!mine.length && <p className="sub">{t('Changed jobs this year? Add the last pay stub from each job, one after the other, and Ledger adds them together.')}</p>}
          {err && <p className="error" role="alert"><Hint text={err} /></p>}
          <div className="add-actions"><button className="primary" disabled={!filled} onClick={use}>{t('Use these figures')}</button><button type="button" onClick={() => setOpen(false)}>{t('Cancel')}</button></div>
        </div>
        </Modal>
      )}
      {err && !open && <p className="error" role="alert"><Hint text={err} /></p>}
    </div>
  );
}

/**
 * "Needs your attention": the few things on this page that are waiting on someone, one line each, each going
 * straight to its section. Only what is true right now is listed; with nothing waiting it says so in a line.
 */
function TaxTodo({ t: tx, stubs, hints, pack, part }: { t: any; stubs: any; hints: any; pack: any; part: 'list' | 'quiet' }) {
  const items: { text: React.ReactNode; fold?: string; at?: string }[] = [];
  const c = stubs?.coverage;
  const list = (months: string[]) => (months.length <= 3 ? months.join(', ') : t('{list} and {n} more', { list: months.slice(0, 3).join(', '), n: months.length - 3 }));
  for (const p of c?.people || []) {
    const late = MONTHS.filter((_, i) => p.status[i] === 'late'), due = MONTHS.filter((_, i) => p.status[i] === 'due');
    const lateHead = p.name ? t("{name}'s pay stub is past due", { name: p.name }) : p.who === 'spouse' ? t("Your spouse's pay stub is past due") : t('Your pay stub is past due');
    const dueLine = (month: string) => (p.name ? t("{name}'s pay stub for {month} is due.", { name: p.name, month }) : p.who === 'spouse' ? t("Your spouse's pay stub for {month} is due.", { month }) : t('Your pay stub for {month} is due.', { month }));
    if (late.length) items.push({ text: <><b>{lateHead}</b> {t('for {months}.', { months: list(late) })}</>, fold: 'tax-stubs', at: '.pay-cover' });
    else if (due.length) items.push({ text: <><b>{dueLine(due[0])}</b></>, fold: 'tax-stubs', at: '.pay-cover' });
  }
  if (!tx.filing.known && (c?.people || []).some((p: any) => p.wages > 0)) items.push({ text: <><b>{t("Tax withheld isn't entered")}</b>{t(", so Ledger can't say whether you'll owe or get a refund.")}</>, at: '[data-go="tax-withheld"]' });
  const waiting = hints ? hints.groups.reduce((n: number, g: any) => n + g.count, 0) : 0;
  if (waiting) items.push({ text: <><b>{plural(waiting, '{n} purchase that might count', '{n} purchases that might count')}</b> {t('to say yes or no to.')}</>, fold: 'tax-hints' });
  const unsent = (hints?.asking || []).filter((q: any) => !q.askedAt).length, asked = (hints?.asking || []).length - unsent;
  if (unsent) items.push({ text: <><b>{plural(unsent, '{n} question set aside for your tax preparer', '{n} questions set aside for your tax preparer')}</b>{t(', not sent yet.')}</>, fold: 'tax-hints', at: '.hint-questions' });
  if (asked) items.push({ text: <><b>{plural(asked, "{n} question is waiting on your tax preparer's answer.", "{n} questions are waiting on your tax preparer's answer.")}</b> {t('Press Yes or No when you have it.')}</>, fold: 'tax-hints', at: '.hint-questions' });
  const noReceipt = pack?.receipts ? pack.receipts.all - pack.receipts.kept : 0;
  if (noReceipt > 0) items.push({ text: <><b>{plural(noReceipt, '{n} claimed purchase has no receipt kept.', '{n} claimed purchases have no receipt kept.')}</b></>, fold: 'tax-pack', at: '.pack-receipts' });
  const go = (i: { fold?: string; at?: string }) => () => {
    if (i.fold) openFold(i.fold, i.at);
    else if (i.at) goTo({ at: i.at });
  };
  // Drawn twice on the page: above the figures when something is waiting, as one quiet line below them when nothing is.
  if (!items.length) return part === 'quiet' ? <p className="tax-todo none">{t('Nothing on this page needs your attention right now.')}</p> : null;
  if (part === 'quiet') return null;
  return (
    <section className="card tax-todo">
      <div className="card-head"><h2>{t('Needs your attention')}</h2></div>
      {items.map((i, n) => (
        <button type="button" className="todo-row" key={n} onClick={go(i)}>
          <span className="grow">{i.text}</span>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
        </button>
      ))}
    </section>
  );
}

function Deductions({ t: tx, reload }: { t: any; reload: () => void }) {
  const KINDS = kindsFor(tx.gig, tx.teaching.fedCap > 0 ? 1 : 0);
  const [f, setF] = useState({ name: '', amount: '', kind: KINDS[0].id });
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: any) => { setF({ ...f, [k]: e.target.value }); setErr(''); };
  const std = tx.constants.fedStandardDeduction;
  const itemized = tx.with.itemizedTotal;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return setErr(t('Enter what the deduction is for.'));
    if (!(Number(f.amount) > 0)) return setErr(t('Enter an amount above 0.'));
    try {
      await api('/api/deductions', { method: 'POST', body: { ...f, amount: Number(f.amount) } });
      setF({ name: '', amount: '', kind: f.kind });
      reload();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  const remove = async (id: number) => { await api(`/api/deductions/${id}`, { method: 'DELETE' }); reload(); };

  return (
    <section className="card">
      <div className="card-head"><h2>{t('Deductions')}</h2><span className="sub">{t('Yearly amounts for {year}', { year: tx.year })}</span></div>
      <form className="deduct-form" onSubmit={add} noValidate>
        <label className="field"><span>{t("What it's for")}</span><input type="text" value={f.name} onChange={set('name')} placeholder={KINDS.find((k) => k.id === f.kind)!.example} /></label>
        <label className="field"><span>{t('Amount per year')}</span><input type="number" min="0" step="0.01" inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder="600" /></label>
        <label className="field"><span>{t('Type')}</span>
          <select value={f.kind} onChange={set('kind')}>{KINDS.map((k) => <option key={k.id} value={k.id}>{k.title}</option>)}</select>
        </label>
        <button type="submit" className="primary">{t('Add deduction')}</button>
      </form>
      {err && <p className="error" role="alert"><Hint text={err} /></p>}

      {KINDS.map((k) => {
        const items = tx.deductions.filter((d: any) => d.kind === k.id);
        return (
          <div key={k.id}>
            <div className="group-head"><span>{k.title}</span><span className="num">{money(tx.deductionTotals[k.id])}</span></div>
            <small>{k.help}</small>
            {(k.id === 'business' || k.id === 'teaching') && (
              <div className="row">
                <span className="grow wrap">
                  {t('Purchases claimed in Transactions')}
                  <small>
                    {tx.claimedPurchases[k.id].count
                      ? `${t('{n} so far in {year}, added up automatically.', { n: tx.claimedPurchases[k.id].count, year: tx.year })} `
                      : `${t('None yet. Use "Claim for {what}" on any purchase and it adds up here automatically.', { what: k.id === 'business' ? tx.gig.name : t('teaching') })} `}
                    <a href="#transactions">{t('Open Transactions')}</a>
                  </small>
                </span>
                <span className="num">{money(tx.claimedPurchases[k.id].total)}</span>
              </div>
            )}
            {k.id === 'teaching' && (
              <p className="sub">
                {tx.teaching.fedCap === 0
                  ? t('Set "Teachers in household" above to count these.')
                  : <>{t('Federal: {amount} of the {cap} limit comes straight off your income ($350 per teacher).', { amount: money(tx.teaching.fedAboveLine), cap: money(tx.teaching.fedCap) })}
                    {tx.teaching.fedExcess > 0 ? ` ${t('The other {amount} counts with your itemized deductions, so it only helps if you itemize.', { amount: money(tx.teaching.fedExcess) })}` : ''}{' '}
                    {(tx.state?.code ?? 'AR') === 'AR' ? <>{t('Arkansas: {amount} of its separate {cap} limit ($1,000 per teacher).', { amount: money(tx.teaching.arDeduction), cap: money(tx.teaching.arCap) })}</> : null}</>}
              </p>
            )}
            {items.map((d: any) => (
              <div key={d.id} className="row">
                <span className="grow">{d.name}</span>
                <span className="num">{money(d.amount)}</span>
                <button className="link" onClick={() => remove(d.id)} aria-label={t('Remove {name}', { name: d.name })}>{t('Remove')}</button>
              </div>
            ))}
            {k.id === 'itemized' && itemized > 0 && (
              <p className={`sub ${itemized > std ? 'good' : ''}`}>
                {itemized > std
                  ? t('Your itemized total beats the {standard} standard deduction by {amount}, so the estimate uses it.', { standard: money(std), amount: money(itemized - std) })
                  : t("Your itemized total is {amount} short of the {standard} standard deduction, so the estimate still uses the standard deduction and these don't change your tax.", { standard: money(std), amount: money(std - itemized) })}
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}

export default function Taxes() {
  // What the fold summaries and the attention list are drawn from. (Before any early return: hooks must run every time.)
  const { data: stubs } = useData<any>('/api/paystub');
  const { data: hints } = useData<any>('/api/tax/hints');
  const { data: pack } = useData<any>('/api/tax/pack');
  const { data: tx, error, reload } = useData('/api/tax');
  if (error) return <p className="error">{error}</p>;
  if (!tx) return <Skeleton tiles={0} cards={3} rows={4} />;

  const s = tx.settings;
  const save = (key: string) => async (v: string) => { await api('/api/settings', { method: 'PUT', body: { [key]: v } }); reload(); dispatchEvent(new Event('ledger-gig')); };
  // No state chosen yet: nothing on this page means anything until one is, so the menu is all there is.
  if (tx.state?.unset) {
    return (
      <div className="page tax-page">
        <section className="card state-first">
          <h2>{t('Choose your state')}</h2>
          <p className="sub first">{t('Ledger works out an estimate of this year\'s federal and state income tax. It needs to know which state you live in before it shows anything here. You can change it later under "Your household".')}</p>
          <ChooseState onPick={(code) => save('tax_state')(code)} />
          <p className="sub state-not-us">{t("Not in the United States? Ledger's tax estimate only covers US federal and state income tax.")} {rich(t('{off} and it leaves the menu; you can switch it back on in {settings}.'), { off: <button type="button" className="link" onClick={() => { setTaxes(false); setPage('#dashboard'); }}>{t('Switch the tax section off')}</button>, settings: <a href="#connections" onClick={jump({ page: 'connections', fold: 'taxes-on' })}>{t('Settings, "Tax section"')}</a> })}</p>
        </section>
      </div>
    );
  }
  // Married filing jointly has two earners; single and head of household have one.
  // (Married filing separately still has two people; `joint` here means "there is a spouse".)
  const joint = tx.status === 'joint' || tx.status === 'separate';
  const w = tx.with, wo = tx.without;
  // The state the household pays income tax to. Arkansas is worked out in detail; the others by a simpler table.
  const ST: string = tx.state?.name ?? 'Arkansas', isAR = (tx.state?.code ?? 'AR') === 'AR', noState = !!tx.state?.none;
  // The side gig, if the household has one: its name is used throughout, and its cards are left out without one.
  // With several gigs the page speaks of them together.
  const gigOn: boolean = tx.gig.on, G: string = tx.gigs.length > 1 ? t('side gigs') : tx.gig.name;
  // With no wages at all (a household living on side income) there is no "jobs only" figure to compare with.
  const compare = gigOn && (Number(s.your_salary) > 0 || (joint && Number(s.spouse_salary) > 0) || tx.more.jobs.length > 0);
  const rows = [
    { name: t('Federal income tax'), a: wo.fedIncomeTax, b: w.fedIncomeTax },
    ...(gigOn ? [{ name: t('Self-employment tax'), note: t('Social Security and Medicare on {gig} profit', { gig: G }), a: wo.seTax, b: w.seTax }] : []),
    ...(noState ? [] : [{ name: t('{state} income tax', { state: ST }), a: wo.arTax, b: w.arTax }]),
  ];
  // Where taxable income sits inside its federal bracket.
  const span = w.bracketTop ? w.bracketTop - w.bracketFloor : 1;
  const fill = w.bracketTop ? Math.min(100, ((w.taxable - w.bracketFloor) / span) * 100) : 100;
  const nextRate = tx.constants.brackets[tx.constants.brackets.findIndex((b: any) => b.rate === w.fedRate) + 1]?.rate;
  // On a phone the answer comes first (the estimate, then owe or refund) and everything else folds to a title.
  const cover = stubs?.coverage;
  // Where the household stands: paid in so far (when the kept pay stubs account for the withholding in use),
  // what the checks still to come should add, and what is left.
  const wh = stubs?.withheld || { split: false, federal: 0, state: 0, federalToCome: 0, stateToCome: 0, asOf: '' };
  const paidEst = (Number(s.paid_fed) || 0) + (Number(s.paid_ar) || 0);
  const yearIn = (Number(s.withheld_fed) || 0) + (Number(s.withheld_ar) || 0) + paidEst;
  const split = !!wh.split;
  const paidSoFar = wh.federal + wh.state + paidEst, toCome = wh.federalToCome + wh.stateToCome;
  const left = tx.filing.known ? tx.filing.federal + tx.filing.arkansas : 0;
  const nextPay = tx.filing.known && tx.quarterly?.needed ? Math.max(0, tx.quarterly.toAvoidPenalty || 0) : 0;
  const inSoFar = cover ? cover.ring.filter((r: string, i: number) => i < cover.month && (r === 'done' || r === 'off')).length : 0;
  const behind = cover ? cover.ring.filter((r: string) => r === 'late' || r === 'partial' || r === 'due').length : 0;
  const stubNote = !cover?.people?.length ? t('Add one to fill in wages and tax withheld') : `${t('{n} of {total} months so far are in', { n: inSoFar, total: cover.month })}${behind ? ` · ${t('{n} to add', { n: behind })}` : ''}`;
  const hintCount = hints ? hints.groups.reduce((n: number, g: any) => n + g.count, 0) : 0;
  const hintNote = hintCount ? t('{n} to say yes or no to', { n: hintCount }) : hints?.asking?.length ? t('{n} set aside for your tax preparer', { n: hints.asking.length }) : t('Nothing waiting');
  // The boxes behind "Where you stand": one row that opens in place. It starts open until withholding is entered.
  const owe = (
        <Fold id="tax-withheld" go="tax-withheld" startOpen={!tx.filing.known} title={t('Withholding and payments')} note={tx.filing.known ? t('{amount} entered for the year', { amount: money(yearIn) }) : t('Not entered yet: needed to say whether you owe or get a refund')}>
          <div className="owe-card">
          {!tx.filing.known && <p className="sub first">{joint ? t("Enter the tax withheld from both of your paychecks for the whole year to see whether you'll owe or get a refund.") : t("Enter the tax withheld from your paychecks for the whole year to see whether you'll owe or get a refund.")} {t('Use the year-to-date amounts from each pay stub plus what the remaining checks will add.')}</p>}
          <div className="add-grid">
            <NumField label={t('Federal tax withheld')} value={s.withheld_fed} allowBlank step={50} onSave={save('withheld_fed')} hint={joint ? t('Both of you, whole year, including checks still to come') : t('Whole year, including checks still to come')} />
            {!noState && <NumField label={t('{state} tax withheld', { state: ST })} value={s.withheld_ar} allowBlank step={50} onSave={save('withheld_ar')} hint={joint ? t('Both of you, whole year, including checks still to come') : t('Whole year, including checks still to come')} />}
            <NumField label={t('Federal estimated payments made')} value={s.paid_fed} allowBlank step={50} onSave={save('paid_fed')} />
            {!noState && <NumField label={t('{state} estimated payments made', { state: ST })} value={s.paid_ar} allowBlank step={50} onSave={save('paid_ar')} />}
          </div>
          <p className="where-line"><WhereToFind first="Pay and tax withheld" /></p>
          </div>
        </Fold>
  );

  return (
    <div className="stack">
      {s.retired === '1' && !(tx.more.income.ss_you + tx.more.income.ss_spouse + tx.more.income.pension_you + tx.more.income.pension_spouse + tx.more.income.ira_you + tx.more.income.ira_spouse > 0) && (
        <p className="advice" role="note">
          <b>{t('Someone in this household is retired.')}</b> {t('Add Social Security, pensions and retirement account withdrawals under "More about your household", "Retirement and other income", and your birth years under "Ages", so the estimate counts them. Until then it covers wages and self-employment only.')}
        </p>
      )}
      <p className="sub tax-state">{rich(t('Estimated for {state}.'), { state: <b>{tx.state?.name || t('your state')}</b> })} <button type="button" className="link" data-go="change-state" onClick={() => openFold('tax-household', '[data-go="state-pick"]')}>{t('Change state')}</button></p>
      <TaxTodo t={tx} stubs={stubs} hints={hints} pack={pack} part="list" />

      <section className="tiles two">
        <div className="tile"><div className="label">{tx.filing.known && left < 0 ? t('Refund expected') : t('Left for you to pay')}</div><div className={`value ${tx.filing.known && left <= 0 ? 'good' : ''}`}>{tx.filing.known ? money(Math.abs(left)) : '\u2014'}</div><div className="sub">{!tx.filing.known ? t('Shown once tax withheld is entered') : left > 0 ? t('after everything your paychecks withhold this year') : t('when you file')}</div></div>
        <div className="tile"><div className="label">{t('Next payment')}</div><div className={`value ${nextPay > 0 ? '' : 'words'}`}>{nextPay > 0 ? money(nextPay) : t('Nothing due')}</div><div className="sub">{nextPay > 0 ? t('to the IRS by {date}, to avoid a penalty', { date: tx.quarterly.next?.label || t('the next due date') }) : tx.filing.known && left > 0 ? t('before filing: the rest is paid then') : t('before filing')}</div></div>
      </section>

        <section className="card standing">
          <div className="card-head"><h2>{t('Where you stand')}</h2></div>
          {tx.filing.known ? (
            <>
              <p className="stand-lead">
                {compare
                  ? <>{yearIn >= wo.total ? t('Your paychecks cover the tax on your wages.') : t('Your paychecks fall about {amount} short of the tax on your wages.', { amount: money(wo.total - yearIn) })} {left > 0 ? (yearIn >= wo.total ? t("What's left is the tax on {gig} income ({amount}), which nobody withholds.", { gig: G, amount: money(tx.extra) }) : t("What's left is mostly the tax on {gig} income ({amount}), which nobody withholds.", { gig: G, amount: money(tx.extra) })) : null}</>
                  : left > 0 ? t("What's left is the gap between the year's tax and what is withheld from your pay.") : t("Your withholding covers the year's tax.")}
                {nextPay > 0 && <> {rich(t('To avoid an underpayment penalty, {amount} of it should reach the IRS by {date}; the rest can wait until you file.', { date: tx.quarterly.next?.label }), { amount: <b>{money(nextPay)}</b> })}</>}
              </p>
              {(left > 0 || (split && toCome > 0)) && (<>
              <div className="stand-bar" role="img" aria-label={split ? t('Of {total} for the year: {paid} paid in, {coming} still to come out of paychecks, {left} left to pay', { total: money(w.total), paid: money(paidSoFar), coming: money(toCome), left: money(Math.max(0, left)) }) : t('Of {total} for the year: {paid} paid in, {left} left to pay', { total: money(w.total), paid: money(yearIn), left: money(Math.max(0, left)) })}>
                <i className="paid" style={{ flex: Math.max(0, split ? paidSoFar : yearIn) }} />
                {split && toCome > 0 && <i className="coming" style={{ flex: toCome }} />}
                {left > 0 && <i className="left" style={{ flex: left }} />}
              </div>
              </>)}
              <div className="stand-rows">
                <div className="row"><span className="grow"><i className="dot paid" />{split ? t('Paid in so far') : t('Withheld and paid for the year')}<small>{split ? (paidEst > 0 ? t('Tax taken out of your paychecks up to {date}, plus estimated payments made', { date: shortDate(wh.asOf) }) : t('Tax taken out of your paychecks up to {date}', { date: shortDate(wh.asOf) })) : t('As entered: tax withheld for the whole year, plus estimated payments')}</small></span><span className="num">{cents(split ? paidSoFar : yearIn)}</span></div>
                {split && toCome > 0 && <div className="row"><span className="grow"><i className="dot coming" />{t('Still coming out of paychecks')}<small>{t("What the checks left this year should withhold, at the last check's rate")}</small></span><span className="num">{cents(toCome)}</span></div>}
                <div className="row"><span className="grow"><i className={`dot ${left > 0 ? 'left' : 'paid'}`} />{left > 0 ? t('Left for you to pay') : t('Refund expected')}<small>{left > 0 ? noState ? t('{federal} federal', { federal: cents(Math.max(0, tx.filing.federal)) }) : t('{federal} federal and {amount} {state}', { federal: cents(Math.max(0, tx.filing.federal)), amount: cents(Math.max(0, tx.filing.arkansas)), state: ST }) : noState ? t("More was withheld than the year's tax") : tx.filing.federal > 0 || tx.filing.arkansas > 0 ? t('{federal} federal and {amount} {state}, less {owed} owed on the other', { federal: cents(Math.max(0, -tx.filing.federal)), amount: cents(Math.max(0, -tx.filing.arkansas)), state: ST, owed: cents(Math.max(0, tx.filing.federal) + Math.max(0, tx.filing.arkansas)) }) : t('{federal} federal and {amount} {state}', { federal: cents(Math.max(0, -tx.filing.federal)), amount: cents(Math.max(0, -tx.filing.arkansas)), state: ST })}</small></span><span className={`num ${left > 0 ? '' : 'good'}`}>{cents(Math.abs(left))}</span></div>
                <div className="row total"><span className="grow">{t('Tax for {year}', { year: tx.year })}</span><span className="num">{cents(w.total)}</span></div>
              </div>
              {(nextPay > 0 || left > 0) && <PayLinks year={tx.year} state={tx.state} arkansas={tx.filing.arkansas > 0} arkansasCanWait={!tx.quarterly?.arkansasNeeded} />}
            </>
          ) : <p className="sub first">{rich(t("The year's tax is estimated at {amount}."), { amount: <b>{money(w.total)}</b> })} {joint ? t('Add a pay stub for each of you under "Pay stubs", or type the tax withheld beside this, and Ledger will show what has been paid in and what is left.') : t('Add a pay stub for yourself under "Pay stubs", or type the tax withheld beside this, and Ledger will show what has been paid in and what is left.')}</p>}
        </section>
      {owe}

      <TaxTodo t={tx} stubs={stubs} hints={hints} pack={pack} part="quiet" />

      <h3 className="tax-group">{t("What it's built from")}</h3>
      <Fold id="tax-adds" title={compare ? t('What {gig} adds', { gig: G }) : t('How the estimate adds up')} note={compare ? t("{amount} of the year's tax, which nobody withholds", { amount: money(tx.extra) }) : noState ? t('{federal} federal', { federal: money(w.fedIncomeTax + (w.seTax || 0)) }) : t('{federal} federal and {amount} {state}', { federal: money(w.fedIncomeTax + (w.seTax || 0)), amount: money(w.arTax), state: ST })}>
      {gigOn && <section className="tiles in-fold">
        <div className="tile"><div className="label">{t('{gig} so far in {year}', { gig: G, year: tx.year })}</div><div className="value">{money(tx.ytd)}</div><div className="sub">{t('{n} payments labeled {gig}', { n: tx.deposits, gig: G })}</div></div>
        <div className="tile"><div className="label">{tx.usingOverride ? t('Your estimate for the year') : t('Projected for the year')}</div><div className="value">{money(tx.vipkidIncome)}</div><div className="sub">{tx.usingOverride ? t('pace so far suggests {amount}', { amount: money(tx.projected) }) : t('at your pace so far')}</div></div>
        <div className="tile"><div className="label">{t('Tax owed on {gig}', { gig: G })}</div><div className="value">{money(tx.extra)}</div><div className="sub">{noState ? t('{federal} federal', { federal: money(tx.extraFederal) }) : t('{federal} federal · {amount} {state}', { federal: money(tx.extraFederal), amount: money(tx.extraArkansas), state: ST })}</div></div>
        <div className="tile"><div className="label">{t('Set aside')}</div><div className="value">{pct(tx.setAsideRate)}</div><div className="sub">{t('of each {gig} payment', { gig: G })}</div></div>
      </section>}
        <section className="card">
          <div className="card-head"><h2>{compare ? t('What {gig} adds to your taxes', { gig: G }) : t('Your {year} tax estimate', { year: tx.year })}</h2></div>
          <table className={`table ${compare ? '' : 'plain-tax'}`}>
            <thead>{compare ? <tr><th>{t('{year} estimate', { year: tx.year })}</th><th className="r">{t('Jobs only')}</th><th className="r">{t('With {gig}', { gig: G })}</th><th className="r">{t('Added')}</th></tr> : <tr><th>{t('{year} estimate', { year: tx.year })}</th><th className="r">{t('Amount')}</th></tr>}</thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <td>{r.name}{r.note && <small>{r.note}</small>}</td>
                  {compare && <td className="r num sub">{money(r.a)}</td>}<td className="r num">{money(r.b)}</td>{compare && <td className="r num">{money(r.b - r.a)}</td>}
                </tr>
              ))}
              <tr className="total-row"><td>{t('Total for the year')}</td>{compare && <td className="r num">{money(wo.total)}</td>}<td className="r num">{money(w.total)}</td>{compare && <td className="r num">{money(tx.extra)}</td>}</tr>
            </tbody>
          </table>
          {tx.status === 'separate' && tx.jointTotal != null && <p className="sub">{tx.jointTotal < w.total ? <>{rich(t('Filing separately costs about {more} than filing jointly would ({joint}).', { joint: money(tx.jointTotal) }), { more: <b>{t('{amount} more', { amount: money(w.total - tx.jointTotal) })}</b> })} {t('Several credits are lost on separate returns.')}</> : tx.jointTotal > w.total ? <>{t('Filing separately saves about {amount} against filing jointly ({joint}).', { amount: money(tx.jointTotal - w.total), joint: money(tx.jointTotal) })}</> : <>{t('Filing jointly would come to the same.')}</>} {t("Each spouse's federal tax is worked out alone and added; the children and the deductions are put on your return.")}</p>}
          <FederalParts t={tx} />
          {tx.gigs.length > 1 && <div>{tx.gigs.map((x: any) => <div key={x.name} className="row"><span className="grow">{x.name}<small>{joint ? (x.who === 'spouse' ? t("Spouse's") : t('Yours')) + ' · ' : ''}{t('{amount} received so far', { amount: money(x.received) })}{x.costs ? ` · ${t('{amount} of expenses', { amount: money(x.costs) })}` : ''}</small></span><span className="num">{t('{amount} profit', { amount: money(x.profit) })}</span></div>)}</div>}
          {!gigOn && <p className="sub">{t("This is what your paychecks' withholding should roughly cover over the year. Enter the withholding below to see whether you'll owe or get a refund.")}</p>}
          {gigOn && !compare && <p className="sub">{rich(t('Nobody takes tax out of this income, so all of it is yours to put aside: about {monthly}, or {rate} of each payment.', { rate: pct(tx.setAsideRate) }), { monthly: <b>{t('{amount} a month', { amount: money(w.total / 12) })}</b> })}</p>}
          {compare && <p className="sub">
            {rich(t('"Jobs only" is what your paychecks\' withholding should roughly cover. The "Added" column is what nobody is withholding, so it\'s the amount to save: about {monthly}.'), { monthly: <b>{t('{amount} a month', { amount: money(tx.extra / 12) })}</b> })}
          </p>}
        </section>
      </Fold>
      <Fold id="tax-household" title={t('Your household')} note={`${({ joint: t('Married, filing jointly'), single: t('Single'), hoh: t('Head of household'), separate: t('Married, filing separately') } as Record<string, string>)[s.filing_status] || t('How you file')} · ${t('salaries, children and work')}`}>
        <section className="card">
          <div className="card-head"><h2>{t('Your household')}</h2></div>
          <p className="where-line"><WhereToFind first="Pay and tax withheld" /></p>
          <div className="add-grid">
            <StatePick value={s.tax_state} onPick={(v) => save('tax_state')(v)} />
            <label className="field"><span>{t('How you file')}</span>
              <select value={s.filing_status} onChange={(e) => save('filing_status')(e.target.value)}>
                <option value="joint">{t('Married, filing jointly')}</option>
                <option value="single">{t('Single')}</option>
                <option value="hoh">{t('Head of household')}</option>
                <option value="separate">{t('Married, filing separately')}</option>
              </select>
            </label>
            <HouseholdNames joint={joint} />
            <NumField label={t('Your salary')} value={s.your_salary} step={500} onSave={save('your_salary')} hint={t('Yearly, before tax')} />
            {joint && <NumField label={t("Spouse's salary")} value={s.spouse_salary} step={500} onSave={save('spouse_salary')} hint={t('Yearly, before tax')} />}
            <NumField label={t('Your pre-tax deductions')} value={s.pretax_you} step={100} onSave={save('pretax_you')} hint={t('401(k), health premiums, HSA per year')} />
            {joint && <NumField label={t("Spouse's pre-tax deductions")} value={s.pretax_spouse} step={100} onSave={save('pretax_spouse')} hint={t('Per year')} />}
            <NumField label={t('Children under 17')} value={s.kids} onSave={save('kids')} />
            <label className="field"><span>{t('Anyone retired?')}</span>
              <select value={s.retired} onChange={(e) => save('retired')(e.target.value)}><option value="0">{t('No')}</option><option value="1">{t('Yes')}</option></select>
            </label>
            <NumField label={t('K-12 teachers in household')} value={s.educators} onSave={save('educators')} hint={joint ? t('0, 1 or 2. Turns on classroom expense claims') : t('0 or 1. Turns on classroom expense claims')} />
            {gigOn && <NumField label={t('{gig} income for the year', { gig: G })} value={s.vipkid_override} allowBlank step={100} placeholder={t('{amount} (projected)', { amount: Math.round(tx.projected) })} onSave={save('vipkid_override')} hint={t('Leave blank to project from your payments')} />}
          </div>
        </section>
      </Fold>
      <Fold id="tax-stubs" title={t('Pay stubs')} note={stubNote}>
        <section className="card"><PayStub joint={joint} onSaved={reload} /></section>
      </Fold>
      <Fold id="tax-more" title={t('More about your household')} note={t('Other income, credits and costs. All optional')}>
        <TaxMore t={tx} reload={reload} />
      </Fold>

      <h3 className="tax-group">{t('Lowering it')}</h3>
      <Fold id="tax-hints" title={t('Purchases that might count')} note={hintNote}>
      <TaxHints t={tx} onChange={reload} />
      </Fold>
      <Fold id="tax-deductions" title={t('Deductions')} note={t('{amount} claimed or entered for {year}', { amount: money(Object.values(tx.deductionTotals as Record<string, number>).reduce((x, y) => x + y, 0)), year: tx.year })}>
      <Deductions t={tx} reload={reload} />
      </Fold>
      {gigOn && <Fold id="tax-gig-report" go="gig-report-fold" title={t('Expense report')} note={tx.gigs.length > 1 ? t("Each side gig's purchases, miles and receipts, as a PDF") : t("{gig}'s purchases, miles and receipts, as a PDF", { gig: tx.gig.name })}>
      <GigReport onChange={reload} />
      </Fold>}
      {gigOn && <Fold id="tax-savings" title={t('Tax savings')} note={t("What's put aside against the bill")}><section className="card">
          <div className="card-head"><h2>{t('Tax savings')}</h2></div>
          <div className="row">
            <span className="grow">{t('Account you save tax money in')}</span>
            <select value={s.tax_account} aria-label={t('Tax savings account')} onChange={(e) => save('tax_account')(e.target.value)}>
              <option value="">{t('Not chosen')}</option>
              {tx.taxSavings.accounts.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          {tx.taxSavings.account ? (() => {
            // Measured against the whole year's bill: what's owed at filing once withholding
            // is entered, and until then the tax the side gig is projected to add.
            const have = tx.taxSavings.account.balance;
            const need = tx.filing.known ? Math.max(0, tx.filing.federal + tx.filing.arkansas) : tx.extra;
            const gap = need - have;
            return (
              <>
                <div className="row"><span className="grow">{t('Saved in {account}', { account: tx.taxSavings.account.name })}<small>{t('Balance at the last bank sync')}</small></span><span className="num">{cents(have)}</span></div>
                <div className="row"><span className="grow">{tx.filing.known ? t('Tax owed at filing') : t('Tax {gig} adds this year', { gig: G })}<small>{tx.filing.known ? t('All tax for the year, less withholding and payments') : t('Projected for the full year; {amount} of it is on income received so far', { amount: money(tx.taxSavings.owedSoFar) })}</small></span><span className="num">{cents(need)}</span></div>
                <div className="row total"><span className="grow">{gap > 0 ? t('Still to save') : t('Ahead by')}</span><span className={`num ${gap > 0 ? 'bad' : 'good'}`}>{cents(Math.abs(gap))}</span></div>
                <div className="track tall" role="img" aria-label={t('{saved} saved of {needed}', { saved: money(have), needed: money(need) })}><div className="fill" style={{ width: `${need > 0 ? Math.min(100, Math.max(0, (have / need) * 100)) : 0}%` }} /></div>
                {!tx.filing.known && <p className="sub">{joint ? t('This will tighten once the withholding from both of your paychecks is entered below; it then compares your savings with everything owed at filing.') : t('This will tighten once the withholding from your paychecks is entered below; it then compares your savings with everything owed at filing.')}</p>}
                {tx.taxSavings.lastDeposit && <p className="sub">{t('Your last {gig} payment was {amount} on {date}. Moving {rate} of it means {part}.', { gig: G, amount: cents(tx.taxSavings.lastDeposit.amount), date: tx.taxSavings.lastDeposit.date, rate: pct(tx.setAsideRate), part: cents(tx.taxSavings.lastDeposit.setAside) })}</p>}
              </>
            );
          })() : <p className="sub">{t("Choose the account and this card will compare what's in it with the tax your {gig} income has built up.", { gig: G })}</p>}
        </section></Fold>}

      <h3 className="tax-group">{t('At tax time')}</h3>
      <Fold id="tax-paying" title={t('Paying it')} note={tx.extra >= 1000 ? t('About {amount} a quarter, federal', { amount: money(tx.extraFederal / 4) }) : t('Quarterly payments not required')}>
        <section className="card">
          <div className="card-head"><h2>{t('Paying it')}</h2></div>
          <p className="sub">
            {tx.extra >= 1000
              ? tx.extraArkansas >= 1000
                ? t("You'd owe more than $1,000 at filing, so the IRS expects payments during the year. Four equal payments would be about {federal} federal and {amount} to {state}.", { federal: money(tx.extraFederal / 4), amount: money(tx.extraArkansas / 4), state: ST })
                : t("You'd owe more than $1,000 at filing, so the IRS expects payments during the year. Four equal payments would be about {federal} federal.", { federal: money(tx.extraFederal / 4) })
              : t("At this level you'd owe under $1,000 at filing, so quarterly payments aren't required.")}
          </p>
          <PayLinks year={tx.year} state={tx.state} />
          {QUARTERS.map((q) => (
            <div key={q.due} className="row"><span className="grow">{q.label}<small>{t('Due {date}', { date: q.due })}</small></span><span className="num">{money(tx.extraFederal / 4)}</span></div>
          ))}
          {tx.filing.known && tx.quarterly.next && tx.quarterly.needed && <p className="sub">{rich(t('{from} about {amount} federal is still unpaid for {year} after withholding and payments made.', { amount: money(tx.quarterly.federalLeft), year: tx.year }), { from: <b>{t('From here:')}</b> })}{' '}
            {rich(tx.quarterly.arkansasNeeded
              ? plural(tx.quarterly.dates.length, 'Spread over the one date left, that is {first} and {amount} to {state}.', 'Spread over the {n} dates left, that is {first} and {amount} to {state}.', { amount: money(tx.quarterly.dates[0].arkansas), state: ST })
              : plural(tx.quarterly.dates.length, 'Spread over the one date left, that is {first}.', 'Spread over the {n} dates left, that is {first}.'), { first: <b>{t('{amount} by {date}', { amount: money(tx.quarterly.dates[0].federal), date: tx.quarterly.next.label })}</b> })}{' '}
            {tx.quarterly.basis === 'last year' ? t("Paying {amount} in all is enough to avoid the IRS penalty (based on last year's tax).", { amount: money(tx.quarterly.toAvoidPenalty) }) : t("Paying {amount} in all is enough to avoid the IRS penalty (based on 90% of this year's).", { amount: money(tx.quarterly.toAvoidPenalty) })}</p>}
          <p className="sub">
            {isAR && tx.extraArkansas < 1000 ? `${t("Arkansas only requires estimated payments when you'd owe $1,000 or more; your added {amount} can be paid at filing.", { amount: money(tx.extraArkansas) })} ` : ''}
            {t('Another route is raising the withholding on one of your paychecks by about {amount} per biweekly check, which covers it without quarterly payments.', { amount: money(tx.extra / 26) })}
          </p>
        </section>
      </Fold>
      <Fold id="tax-pack" title={t('Tax pack')} note={pack?.receipts?.all ? t('A PDF for your tax preparer · {kept} of {all} receipts kept', { kept: pack.receipts.kept, all: pack.receipts.all }) : t('A PDF for your tax preparer')}>
      <TaxPack year={tx.year} />
      </Fold>
      <Fold id="tax-bracket" title={t('Your federal bracket')} note={t('{rate} on your top dollars', { rate: pct(w.fedRate) })}>
        <section className="card">
          <div className="card-head"><h2>{t('Your federal bracket')}</h2></div>
          <div className="hero small">{pct(w.fedRate)}</div>
          <p className="sub">
            {t('Taxable income of {amount} after {deduction}.', { amount: money(w.taxable), deduction: `${w.itemizing ? t('{amount} of itemized deductions', { amount: money(w.fedDeduction) }) : t('the {amount} standard deduction', { amount: money(w.fedDeduction) })}${w.qbi > 0 ? ` ${t('and a {amount} business income deduction', { amount: money(w.qbi) })}` : ''}` })}
          </p>
          <div className="track tall" role="img" aria-label={t('Taxable income is {pct}% of the way through the {rate} bracket', { pct: Math.round(fill), rate: pct(w.fedRate) })}>
            <div className="fill" style={{ width: `${fill}%` }} />
          </div>
          <div className="scale"><span>{money(w.bracketFloor)}</span><span>{w.bracketTop ? money(w.bracketTop) : ''}</span></div>
          {tx.roomInBracket != null && nextRate && (
            <p className="sub">
              {rich(t('You have {room} of room before the {rate} bracket.', { rate: pct(nextRate) }), { room: <b>{money(tx.roomInBracket)}</b> })} {t("Only income above that line is taxed at {rate}; crossing it doesn't raise the tax on everything below.", { rate: pct(nextRate) })}
            </p>
          )}
          <p className="sub">
            {isAR
              ? <>{joint ? t('Arkansas: {amount}, figured with each of you filing {method}.', { amount: money(w.arTax), method: t(w.arMethod) }) : t('Arkansas: {amount}, figured filing {method}.', { amount: money(w.arTax), method: t(w.arMethod) })}{w.arTopRate ? ` ${joint ? t('Your income above $26,400 each is taxed at the top {rate} rate.', { rate: pct(w.arTopRate, 1) }) : t('Your income above $26,400 is taxed at the top {rate} rate.', { rate: pct(w.arTopRate, 1) })}` : ''}</>
              : noState ? <>{t('{state} has no income tax on wages, so nothing is added for the state.', { state: ST })}</>
                : <>{w.arTopRate ? t('{state}: {amount}, figured {method} on {income} of income after its deductions, the last dollars at {rate}.', { state: ST, amount: money(w.arTax), method: t(w.arMethod), income: money(w.arNetYou), rate: pct(w.arTopRate, 2) }) : t('{state}: {amount}, figured {method} on {income} of income after its deductions.', { state: ST, amount: money(w.arTax), method: t(w.arMethod), income: money(w.arNetYou) })} {t('This is a simpler estimate than the federal one: see the note at the foot of the page.')}</>}
          </p>
        </section>
      </Fold>

      <p className="fine">
        {t("An estimate for tax year {year}, not tax advice. It counts what you've entered on this page and nothing else.", { year: tx.year })}
      </p>
      <Tuck q={t('What this estimate leaves out')}>
        {isAR ? t("For Arkansas it leaves out the low-income tables, the child care credit and the small credit for incomes under about $27,600, so a low Arkansas figure may really be lower still. Federal figures are from IRS Rev. Proc. 2025-32; Arkansas figures are from the state's 2026 estimated tax worksheet (top rate 3.7%).") : noState ? t('Federal figures are from IRS Rev. Proc. 2025-32. {state} has no income tax on wages; any city or county tax where you live is not counted.', { state: ST }) : t("Federal figures are from IRS Rev. Proc. 2025-32. The {state} figure is a simpler estimate: its rates, standard deduction and personal exemptions from the Tax Foundation's table of state taxes as of January 1, 2026, applied to your federal income. It leaves out city, county and school district income taxes, {state}'s own credits and subtractions, how it treats pensions and retirement withdrawals (counted in full; Social Security is not counted), deductions that shrink as income rises, and a head of household's own brackets. Treat it as a rough figure.", { state: ST })} {t('Check with a tax preparer before relying on it.')}
      </Tuck>
    </div>
  );
}
