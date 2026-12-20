import { jump } from '../go';
import { at } from '../base';
import { Fragment, useState } from 'react';
import { api, cents, money, useData } from '../lib';
import { plural, t } from '../i18n';
import { Modal, NumField, pickReceipt, shrinkPicture, Tuck, sure } from '../ui';

// "More about your household" on the Taxes page (added 2026-11-18): everything the tax estimate can
// take into account beyond the main salaries. All of it is optional and kept in one setting,
// `tax_more` (GET and PUT /api/tax/more); the sections stay folded until opened, each showing a
// one-line summary of what has been filled in.

/**
 * A translated sentence with page pieces (a link, a button, bold figures) in its {blanks}, so each language can
 * put them where its own word order needs them. Blanks without a piece are left as they are.
 */
export function rich(s: string, parts: Record<string, React.ReactNode>) {
  return s.split(/\{(\w+)\}/).map((bit, i) => (i % 2 ? <Fragment key={i}>{bit in parts ? parts[bit] : `{${bit}}`}</Fragment> : bit));
}

type Field = [key: string, label: string, hint?: string];
const INCOME = (two: boolean): [title: string, fields: Field[]][] => [
  [t('Retirement'), [
    ['ss_you', two ? t('Your Social Security') : t('Social Security'), t('For the year, before Medicare premiums come out')],
    ...(two ? [['ss_spouse', t("Spouse's Social Security")] as Field] : []),
    ['pension_you', two ? t('Your pension') : t('Pension'), t('From an employer or teacher retirement plan, for the year')],
    ...(two ? [['pension_spouse', t("Spouse's pension")] as Field] : []),
    ['ira_you', two ? t('Your IRA or 401(k) withdrawals') : t('IRA or 401(k) withdrawals'), t('Traditional accounts only; Roth withdrawals are usually not taxed')],
    ...(two ? [['ira_spouse', t("Spouse's IRA or 401(k) withdrawals")] as Field] : []),
  ]],
  [t('Other income'), [
    ['unemployment_you', two ? t('Your unemployment pay') : t('Unemployment pay'), t('For the year. It is taxed federally, and by most states with an income tax')],
    ...(two ? [['unemployment_spouse', t("Spouse's unemployment pay")] as Field] : []),
    ['interest', t('Bank interest'), t('Savings accounts and CDs, for the year')],
    ['dividends', t('Dividends'), t('From investments outside a retirement account')],
    ['gains', t('Profit from selling investments'), t('Held over a year, outside a retirement account')],
    ['rental', t('Rental profit'), t('Rent received less the costs of the property')],
    ['other', t('Any other taxable income'), t('Prizes, jury pay, alimony from a divorce before 2019')],
    ['support', t('Child support received'), t('Not taxed. Listed here only so you know it was left out on purpose')],
  ]],
];
const COSTS: Field[] = [
  ['student_loan', t('Student loan interest paid'), t('For the year; up to $2,500 comes off income')],
  ['care', t('Child care you pay to be able to work'), t('Daycare, after-school care or day camp for children under 13')],
  ['college_students', t('Students in their first four years of college'), t('How many you pay tuition for')],
  ['college', t('Tuition and fees you pay'), t('For those students, for the year, after scholarships')],
  ['mortgage', t('Mortgage interest'), t('From the lender\'s year-end statement')],
  ['property_tax', t('Property taxes'), t('Home, land and vehicles')],
  ['giving', t('Giving to church and charity'), t('Money given during the year')],
  ['medical', t('Medical and dental bills you paid'), t('Only the part above 7.5% of your income counts')],
];
const MARKET: Field[] = [
  ['benchmark_month', t('Benchmark plan, per month'), t('The "second lowest cost silver plan" on your Marketplace letter or Form 1095-A')],
  ['advance_month', t('Help applied to your premium, per month'), t('The advance credit the Marketplace pays your insurer')],
  ['months', t('Months covered this year'), t('12 unless you joined or left part-way')],
  ['people', t('People on your tax return'), t('You, a spouse and dependents')],
];

function Part({ title, summary, go, children }: { title: string; summary: string; go?: string; children: React.ReactNode }) {
  return (
    <details className="tax-part" data-go={go}>
      <summary><span>{title}</span><small>{summary}</small></summary>
      <div className="tax-part-body">{children}</div>
    </details>
  );
}

export function TaxMore({ t: tx, reload }: { t: any; reload: () => void }) {
  const m = tx.more;
  const two = tx.status === 'joint' || tx.status === 'separate';
  const [err, setErr] = useState('');
  const put = async (body: object) => {
    try { await api('/api/tax/more', { method: 'PUT', body }); setErr(''); reload(); } catch (e: any) { setErr(e.message); throw e; }
  };
  const group = (name: 'income' | 'costs' | 'market') => (key: string) => (v: string) => put({ [name]: { ...m[name], [key]: v === '' ? 0 : Number(v) } });
  const shown = (n: number) => (n ? String(n) : '');
  const filled = (name: 'income' | 'costs' | 'market', fields: Field[]) => fields.filter(([k]) => m[name][k] > 0).length;
  const year = new Date().getFullYear();
  const age = (born: number | '') => (born === '' ? null : tx.year - born);

  // Dependents and other jobs are short lists edited in place.
  const [dep, setDep] = useState({ born: '', kind: 'child', student: false });
  const [job, setJob] = useState({ who: 'you', name: '', wages: '', pretax: '' });
  const addDep = async () => {
    const born = Number(dep.born);
    if (!(born >= 1900 && born <= year)) return setErr(t('Enter the year they were born, like 2014.'));
    await put({ dependents: [...m.dependents, { born, kind: dep.kind, student: dep.student }] });
    setDep({ born: '', kind: 'child', student: false });
  };
  const addJob = async () => {
    if (!(Number(job.wages) > 0)) return setErr(t('Enter what that job pays this year.'));
    await put({ jobs: [...m.jobs, { who: job.who, name: job.name, wages: Number(job.wages), pretax: Number(job.pretax) || 0 }] });
    setJob({ who: 'you', name: '', wages: '', pretax: '' });
  };
  const d = tx.dependents;
  const income = INCOME(two), incomeFields = income.flatMap(([, f]) => f);
  const w = tx.with;

  return (
    <section className="card">
      <div className="card-head"><h2>{t('More about your household')}</h2><span className="sub">{t('All optional')}</span></div>
      <p className="where-line"><WhereToFind first="Costs that lower your tax" /></p>
      <p className="sub first">{t('Open only what applies to you. Each of these changes the estimate, and anything left blank is simply not counted.')}</p>
      {err && <p className="error" role="alert">{err}</p>}

      <Part title={t('Ages')} summary={m.born_you === '' ? t('Not entered') : two && m.born_spouse !== '' ? t('You: {age}, spouse: {spouse}', { age: age(m.born_you) ?? '', spouse: age(m.born_spouse) ?? '' }) : t('You: {age}', { age: age(m.born_you) ?? '' })}>
        <p className="sub">{t('From 65 the standard deduction is larger and there is an extra $6,000 deduction each. Age also decides who can get the earned income credit without children.')}</p>
        <div className="add-grid">
          <NumField label={t('Year you were born')} value={m.born_you} allowBlank placeholder="1975" onSave={(v) => put({ born_you: v })} />
          {two && <NumField label={t('Year your spouse was born')} value={m.born_spouse} allowBlank placeholder="1975" onSave={(v) => put({ born_spouse: v })} />}
        </div>
      </Part>

      <Part title={t('Children and other dependents')} summary={m.dependents.length ? t('{n} listed', { n: m.dependents.length }) : Number(tx.settings.kids) > 0 ? t('{n} under 17 (ages not entered)', { n: tx.settings.kids }) : t('None')}>
        <Tuck q={t('How the credit depends on age')}>{t('The credit depends on age: $2,200 for a child under 17, $500 for an older child or another dependent such as a parent you support. Children under 13 count for the child care credit, and children under 19 (under 24 if a student) for the earned income credit. Once anyone is listed here, this list is used in place of "Children under 17" above.')}</Tuck>
        {m.dependents.map((x: any, i: number) => (
          <div key={i} className="row">
            <span className="grow">{x.kind === 'child' ? t('Child, born {year}', { year: x.born }) : t('Other dependent, born {year}', { year: x.born })}<small>{t('Age {age} at the end of {year}', { age: age(x.born) ?? '', year: tx.year })}{x.student ? ` · ${t('full-time student')}` : ''}</small></span>
            <button className="link" onClick={() => put({ dependents: m.dependents.filter((_: any, j: number) => j !== i) })}>{t('Remove')}</button>
          </div>
        ))}
        <div className="add-grid">
          <label className="field"><span>{t('Year born')}</span><input type="number" inputMode="numeric" value={dep.born} placeholder="2014" onChange={(e) => { setDep({ ...dep, born: e.target.value }); setErr(''); }} /></label>
          <label className="field"><span>{t('Who')}</span><select value={dep.kind} onChange={(e) => setDep({ ...dep, kind: e.target.value })}><option value="child">{t('Your child')}</option><option value="other">{t('Another dependent')}</option></select></label>
          <label className="field"><span>{t('Full-time student?')}</span><select value={dep.student ? '1' : '0'} onChange={(e) => setDep({ ...dep, student: e.target.value === '1' })}><option value="0">{t('No')}</option><option value="1">{t('Yes')}</option></select></label>
          <div className="field"><span>&nbsp;</span><button onClick={addDep}>{t('Add')}</button></div>
        </div>
        {d && <small className="sub">{t('Counted as: {under17} under 17, {other} other, {eitc} for the earned income credit, {under13} under 13.', { under17: d.under17, other: d.other, eitc: d.eitc, under13: d.under13 })}</small>}
      </Part>

      <Part title={t('Other jobs this year')} summary={m.jobs.length ? t('{n} more, {amount}', { n: m.jobs.length, amount: money(m.jobs.reduce((a: number, j: any) => a + j.wages, 0)) }) : t('None')}>
        <Tuck q={t('When someone has more than one job')}>{rich(t("If someone changed jobs or has a second one, the salary boxes above should hold what the main job pays {when}, and each other job goes here with what it paid or will pay this year. A pay stub's year-to-date figure is the easy source."), { when: <b>{t('in this calendar year')}</b> })}</Tuck>
        {m.jobs.map((x: any, i: number) => (
          <div key={i} className="row">
            <span className="grow">{x.name || t('Another job')}<small>{two ? (x.who === 'spouse' ? t("Spouse's") : t('Yours')) + ' · ' : ''}{t('{amount} this year', { amount: money(x.wages) })}{x.pretax ? ` · ${t('{amount} pre-tax', { amount: money(x.pretax) })}` : ''}</small></span>
            <button className="link" onClick={() => put({ jobs: m.jobs.filter((_: any, j: number) => j !== i) })}>{t('Remove')}</button>
          </div>
        ))}
        <div className="add-grid">
          {two && <label className="field"><span>{t('Whose')}</span><select value={job.who} onChange={(e) => setJob({ ...job, who: e.target.value })}><option value="you">{t('Yours')}</option><option value="spouse">{t("Spouse's")}</option></select></label>}
          <label className="field"><span>{t('Employer')}</span><input type="text" maxLength={40} value={job.name} placeholder={t('Where')} onChange={(e) => setJob({ ...job, name: e.target.value })} /></label>
          <label className="field"><span>{t('Pay this year, before tax')}</span><input type="number" min="0" inputMode="decimal" value={job.wages} onChange={(e) => { setJob({ ...job, wages: e.target.value }); setErr(''); }} /></label>
          <label className="field"><span>{t('Pre-tax deductions')}</span><input type="number" min="0" inputMode="decimal" value={job.pretax} onChange={(e) => setJob({ ...job, pretax: e.target.value })} /></label>
          <div className="field"><span>&nbsp;</span><button onClick={addJob}>{t('Add')}</button></div>
        </div>
      </Part>

      <Part title={t('Retirement and other income')} go="other-income" summary={filled('income', incomeFields) ? t('{n} filled in', { n: filled('income', incomeFields) }) : t('None')}>
        {income.map(([title, fields]) => (
          <div key={title}>
            <div className="group-head"><span>{title}</span></div>
            <div className="add-grid">
              {fields.map(([k, label, hint]) => <NumField key={k} label={label} value={shown(m.income[k])} allowBlank step={100} hint={hint} onSave={group('income')(k)} />)}
            </div>
          </div>
        ))}
        {w.ssTaxed > 0 && <small className="sub">{t("{amount} of the Social Security counts as taxable income federally. Ledger doesn't count it for your state: Arkansas and most others don't tax it, though a few do.", { amount: money(w.ssTaxed) })}</small>}
      </Part>

      <Part title={t('Costs that lower your tax')} summary={filled('costs', COSTS) ? t('{n} filled in', { n: filled('costs', COSTS) }) : t('None')}>
        <p className="sub">{w.itemizing ? t('Mortgage interest, property taxes, giving and medical bills only help once together they beat the standard deduction; Ledger works that out and uses whichever is larger (right now: itemizing).') : t('Mortgage interest, property taxes, giving and medical bills only help once together they beat the standard deduction; Ledger works that out and uses whichever is larger (right now: the standard deduction).')}</p>
        <div className="add-grid">
          {COSTS.map(([k, label, hint]) => <NumField key={k} label={label} value={shown(m.costs[k])} allowBlank step={k === 'college_students' ? 1 : 100} hint={hint} onSave={group('costs')(k)} />)}
        </div>
      </Part>

      <Part title={t('Marketplace health insurance')} summary={m.market.benchmark_month > 0 ? t('Entered') : t('Not used')}>
        <Tuck q={t('Who this is for, and how it is settled')}>{t('Only for insurance bought through HealthCare.gov. The help with premiums is settled on the tax return: earn more than expected and some is paid back, earn less and you get more. For {year} there is no help at all above four times the poverty line.', { year: tx.year })}</Tuck>
        <div className="add-grid">
          {MARKET.map(([k, label, hint]) => <NumField key={k} label={label} value={shown(m.market[k])} allowBlank step={k === 'months' || k === 'people' ? 1 : 10} hint={hint} onSave={group('market')(k)} />)}
        </div>
        {m.market.benchmark_month > 0 && <small className="sub">{w.credits.market >= 0 ? t('About {amount} more credit at filing.', { amount: money(w.credits.market) }) : t('About {amount} of the help would be paid back at filing.', { amount: money(-w.credits.market) })}</small>}
      </Part>

      <Part title={t("Last year's tax")} summary={m.last_year_tax === '' ? t('Not entered') : money(m.last_year_tax)}>
        <Tuck q={t('Where to find this figure, and why it matters')}>{t('The "total tax" line on last year\'s federal return (Form 1040 line 24, or line 2 of the Form 8879 you signed to e-file). It is the whole year\'s tax, not what you paid when you filed. Paying at least that much during this year, through withholding and quarterly payments, avoids the IRS\'s underpayment penalty even if this year turns out higher.')}</Tuck>
        <div className="add-grid">
          <NumField label={t('Total federal tax last year')} value={m.last_year_tax} allowBlank step={100} onSave={(v) => put({ last_year_tax: v })} />
        </div>
      </Part>
    </section>
  );
}

/** The tax pack: one PDF of everything a preparer would ask Ledger for, to download or email. */
export function TaxPack({ year }: { year: number }) {
  const { data: p, reload } = useData('/api/tax/pack');
  const [showMissing, setShowMissing] = useState(false);
  const [draft, setDraft] = useState('');
  const addNote = async () => {
    setErr('');
    try { await api('/api/tax/pack/notes', { method: 'POST', body: { text: draft } }); setDraft(''); reload(); } catch (x: any) { setErr(x.message); }
  };
  const dropNote = (id: string) => async () => { await api(`/api/tax/pack/notes/${id}`, { method: 'DELETE' }); reload(); };
  // Documents for the preparer: off until the household switches it on, because of what such papers carry.
  const [docName, setDocName] = useState('');
  const [docBusy, setDocBusy] = useState(false);
  const docsSwitch = (on: boolean) => async () => {
    if (!on && !(await sure(t('Stop keeping tax documents in Ledger? Every document stored here is removed. (They stay in the backups for about a month.)')))) return;
    setErr('');
    try { await api('/api/tax/docs/on', { method: 'PUT', body: { on } }); reload(); } catch (x: any) { setErr(x.message); }
  };
  const addDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErr(''); setDocBusy(true);
    try {
      const pdf = file.type === 'application/pdf';
      const data = pdf ? await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error(t("That file couldn't be opened."))); r.readAsDataURL(file); })
        : await shrinkPicture(file).catch(() => { throw new Error(t("That picture couldn't be opened. Try a screenshot of it, or a PDF.")); });
      await api('/api/tax/docs', { method: 'POST', body: { name: docName.trim() || file.name.replace(/\.[a-z0-9]+$/i, ''), file: data } });
      setDocName(''); reload();
    } catch (x: any) { setErr(x.message || t("That file couldn't be added.")); }
    setDocBusy(false);
  };
  const dropDoc = (id: number) => async () => { if (!(await sure(t('Remove this document from Ledger?')))) return; await api(`/api/tax/docs/${id}`, { method: 'DELETE' }); reload(); };
  const hasDocs = !!p?.docs?.on && p.docs.list.length > 0;
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  if (!p) return null;
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(''); setNote('');
    try { const r = await api('/api/tax/pack/email', { method: 'POST', body: { to: to || p.to } }); setNote(t('Sent to {to}.', { to: r.to.join(', ') })); } catch (x: any) { setErr(x.message); }
    setBusy(false);
  };
  return (
    <section className="card">
      <div className="card-head"><h2>{t('Tax pack for {year}', { year })}</h2></div>
      <p className="sub first">{t("Everything on this page in one PDF for whoever prepares your return: household, wages, side income, each purchase you claimed, other deductions, tax already paid and Ledger's estimate. A spreadsheet of the claimed purchases comes with the emailed copy. It is a summary to work from, not a tax return.")}</p>
      <div className="add-actions">
        <a className="button-link" href={at('/api/tax/pack.pdf')} download>{t('Download the PDF')}</a>
        {(p.receipts?.kept > 0 || hasDocs) && <a className="button-link" href={at('/api/tax/pack.pdf?receipts=1')} download>{p.receipts?.kept > 0 && hasDocs ? t('Download it with the receipts and documents') : hasDocs ? t('Download it with the documents') : t('Download it with the receipts')}</a>}
      </div>
      <div className="pack-notes">
        <div className="group-head"><span>{t('Questions and notes for your tax preparer')}</span><span className="num">{(p.notes?.length || 0) + (p.questions || 0) || ''}</span></div>
        <small>{t('Anything you want to remember to ask or tell them. Each one is printed near the front of the PDF until you remove it.')}{p.questions > 0 ? ` ${plural(p.questions, 'The purchase you set aside with "Ask your tax preparer" is printed with them.', 'The {n} purchases you set aside with "Ask your tax preparer" are printed with them.')}` : ''}</small>
        {(p.notes || []).map((n: any) => (
          <div className="hint-row" key={n.id}><div className="grow pack-note">{n.text}</div><span className="hint-acts"><button type="button" className="link" onClick={dropNote(n.id)}>{t('Remove')}</button></span></div>
        ))}
        <label className="field"><span>{t('Add a question or note')}</span>
          <textarea rows={3} maxLength={1200} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t('We bought a car in December. Does the interest on its loan count for anything?')} /></label>
        <div className="add-actions"><button type="button" disabled={!draft.trim()} onClick={addNote}>{t('Add to the tax pack')}</button></div>
      </div>
      <div className="pack-notes pack-docs">
        <div className="group-head"><span>{t('Documents for your tax preparer')}</span><span className="num">{p.docs?.on ? p.docs.list.length || '' : t('Off')}</span></div>
        {!p.docs?.on ? (
          <>
            <small>{t("Ledger can keep your tax forms and year-end statements (a W-2, a Form 1098, a lender's statement) and print them with the tax pack, so everything is in one hand-over.")} <b>{t('These papers carry Social Security and account numbers.')}</b> {t("Switched on, they are stored in your Ledger's own database and its backups, on the server your Ledger runs on. They are never sent to Claude or anyone else and never emailed. It stays off unless you turn it on, and turning it off again removes them.")}</small>
            <div className="add-actions"><button type="button" onClick={docsSwitch(true)}>{t('Keep tax documents in Ledger')}</button></div>
          </>
        ) : (
          <>
            <small>{t('Photos and screenshots are printed on a page each; a PDF is added page for page at the end. They are included only in "Download it with the documents", never in the emailed pack. Stored in your Ledger\'s own database and backups; never sent to Claude or anyone else.')}</small>
            {p.docs.list.map((d: any) => (
              <div className="hint-row" key={d.id}>
                <div className="grow"><b>{d.name}</b> <span className="when">{d.type === 'application/pdf' ? 'PDF' : t('Picture')} · {d.size > 1e6 ? `${(d.size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(d.size / 1000))} KB`}</span></div>
                <span className="hint-acts"><a className="link" href={at(`/api/tax/docs/${d.id}`)} target="_blank" rel="noreferrer">{t('Open')}</a><button type="button" className="link" onClick={dropDoc(d.id)}>{t('Remove')}</button></span>
              </div>
            ))}
            <div className="add-grid">
              <label className="field"><span>{t('What is it? (optional)')}</span><input type="text" maxLength={80} value={docName} onChange={(e) => setDocName(e.target.value)} placeholder={t('Car loan year-end statement')} /></label>
            </div>
            <div className="add-actions">
              <label className={`button primary ${docBusy ? 'busy' : ''}`}>{docBusy ? t('Adding…') : t('Add a document')}<input type="file" accept="application/pdf,image/*" disabled={docBusy} onChange={addDoc} hidden /></label>
              <button type="button" className="link" onClick={docsSwitch(false)}>{t('Stop keeping documents here')}</button>
            </div>
          </>
        )}
      </div>
      {p.receipts?.all > 0 && (
        <div className="pack-receipts">
          <p className="sub"><b>{t('{kept} of {all} claimed purchases have a receipt kept.', { kept: p.receipts.kept, all: p.receipts.all })}</b> {t('Your preparer works from the totals; the receipts are yours to keep in case the tax office ever asks. The version with receipts prints each one on a page of its own and is too large to email.')}
            {p.receipts.missing.length > 0 && <> <button type="button" className="link" onClick={() => setShowMissing(!showMissing)}>{showMissing ? t('Hide the {n} without one', { n: p.receipts.all - p.receipts.kept }) : t('Show the {n} without one', { n: p.receipts.all - p.receipts.kept })}</button></>}</p>
          {showMissing && p.receipts.missing.map((r: any) => (
            <div className="hint-row" key={r.id}>
              <div className="grow"><b>{r.merchant}</b> <span className="when">{r.date} · {r.as}</span></div>
              <span className="num">{cents(r.amount)}</span>
              <span className="hint-acts"><button type="button" onClick={() => pickReceipt(r.id, (error) => { if (error) setErr(error); else reload(); })}>{t('Add a receipt')}</button></span>
            </div>
          ))}
        </div>
      )}
      {p.canSend ? (
        <form className="token-form" style={{ marginTop: 12 }} onSubmit={send} noValidate>
          <label className="field grow"><span>{t('Email it to')}</span><input type="text" inputMode="email" autoCapitalize="none" value={to} placeholder={p.to || 'you@example.com'} onChange={(e) => { setTo(e.target.value); setErr(''); }} /></label>
          <button type="submit" className="primary" disabled={busy}>{busy ? t('Sending…') : t('Send')}</button>
        </form>
      ) : <p className="sub">{rich(t('To email it, set up the {link} first.'), { link: <a href="#connections" onClick={jump({ page: 'connections', fold: 'email' })}>{t('summary email in Settings')}</a> })}</p>}
      <small className="sub">{t("Leave the box empty to send it to yourself, or type your preparer's address. In January, once the year has ended, Ledger emails you a copy by itself if the summary email is switched on.")}</small>
      {note && <p className="good" role="status">{note}</p>}
      {err && <p className="error" role="alert">{err}</p>}
    </section>
  );
}

/** What went into the federal figure: the tax before credits, then each credit, when there is anything to show. */
export function FederalParts({ t: tx }: { t: any }) {
  const w = tx.with, c = w.credits;
  const rows: [string, number, string?][] = [
    [t('Federal income tax before credits'), w.taxBefore],
    [t('Children and other dependents'), -c.family, t('Child tax credit and the credit for other dependents')],
    [t('Earned income credit'), -c.eitc, t('Paid even when no tax is owed')],
    [t('Child care credit'), -c.care],
    [t('College credit'), -c.college],
    [c.market >= 0 ? t('Marketplace insurance credit') : t('Marketplace help to pay back'), -c.market],
  ];
  const used = rows.filter(([, n], i) => i === 0 || Math.abs(n) >= 1);
  if (used.length < 2 && !(w.senior > 0)) return null;
  return (
    <details className="tax-part plain">
      <summary><span>{t('How the federal figure adds up')}</span><small>{plural(used.length - 1, '{n} credit', '{n} credits')}</small></summary>
      <div className="tax-part-body">
        {w.senior > 0 && <p className="sub">{t('Includes the extra {amount} deduction for age 65 and over.', { amount: money(w.senior) })}</p>}
        {used.map(([name, n, note]) => <div key={name} className="row"><span className="grow">{name}{note && <small>{note}</small>}</span><span className={`num ${n < 0 ? 'good' : ''}`}>{n < 0 ? '−' : ''}{money(Math.abs(n))}</span></div>)}
        <div className="row total"><span className="grow">{w.fedIncomeTax < 0 ? t('Federal income tax (a refund)') : t('Federal income tax')}</span><span className={`num ${w.fedIncomeTax < 0 ? 'good' : ''}`}>{w.fedIncomeTax < 0 ? '−' : ''}{money(Math.abs(w.fedIncomeTax))}</span></div>
      </div>
    </details>
  );
}

// Where each figure on the Taxes page can be read from: the paper or form that carries it and the line or
// box to look at, so nobody has to hunt for a figure such as last year's total tax. Box and line numbers are from the
// current federal forms; if a form is renumbered, change it here. Keep it to where to look, never what to claim.
const SOURCES: [group: string, rows: [figure: string, where: string][]][] = [
  ['Pay and tax withheld', [
    [t('Salary (yearly, before tax)'), t('Your pay stub: gross pay, year to date. Adding a stub under "Pay stubs" fills this in for you.')],
    [t('Pre-tax deductions'), t('Your pay stub: retirement, health, dental and vision premiums, and HSA or FSA taken out before tax, year to date.')],
    [t('Federal tax withheld'), t('During the year: "Federal income tax" year to date on each pay stub. After the year ends: box 2 of each W-2.')],
    [t('State tax withheld'), t('During the year: "State income tax" year to date on each pay stub. After the year ends: box 17 of each W-2.')],
    [t('Estimated payments made'), t('Your own record of each quarterly payment, or your account at irs.gov (federal) and the state revenue department site (atap.arkansas.gov in Arkansas).')],
  ]],
  ["Last year's return", [
    [t("Total federal tax last year"), t('Form 1040, the line "total tax" (line 24). The e-file signature form your preparer gave you, Form 8879, shows the same figure on line 2. It is the whole tax for the year, not the amount you paid when you filed, and it leaves out any penalty or interest.')],
  ]],
  ['Costs that lower your tax', [
    [t('Student loan interest'), t('Form 1098-E from the loan servicer, box 1. It arrives in January, or is on their website.')],
    [t('Mortgage interest'), t("Form 1098 from the lender, box 1. It arrives in January.")],
    [t('Property taxes'), t("Your county's tax receipts for the home, land and vehicles. If the mortgage pays the home's tax for you, it is on Form 1098 (often box 10) or the lender's year-end escrow statement.")],
    [t('Child care'), t("A year-end statement from each provider showing what you paid. Your tax preparer will also want the provider's name, address and tax ID.")],
    [t('College tuition and fees'), t('Form 1098-T from the college, box 1, less scholarships in box 5.')],
    [t('Giving'), t('The acknowledgement letter or year-end giving statement from each church or charity, or your bank record for a small gift.')],
    [t('Medical and dental bills'), t("The bills and insurance statements for what you paid yourselves. Leave out anything paid from a health savings account.")],
  ]],
  ['Other income', [
    [t('Social Security'), t('Form SSA-1099, box 5, mailed each January.')],
    [t('Pension, or IRA and 401(k) withdrawals'), t('Form 1099-R from each payer: box 1 is what was paid out, box 2a the taxable part.')],
    [t('Unemployment'), t('Form 1099-G, box 1.')],
    [t('Interest'), t('Form 1099-INT from each bank, box 1.')],
    [t('Dividends'), t('Form 1099-DIV, box 1a.')],
    [t('Gains from selling investments'), t("Form 1099-B from the broker, or its year-end summary of realized gains.")],
  ]],
  ['Marketplace health insurance', [
    [t('Benchmark plan and help applied'), t('Form 1095-A from the Marketplace, Part III: column B is the benchmark plan and column C the help paid to your insurer, by month.')],
  ]],
];

/**
 * "Where do I find these?": a link that opens the list above in a pop-up. Put it beside any group of boxes
 * whose figures come off a form; `open` names the group to show first.
 */
export function WhereToFind({ first }: { first?: string }) {
  const [show, setShow] = useState(false);
  const groups = first ? [...SOURCES.filter(([g]) => g === first), ...SOURCES.filter(([g]) => g !== first)] : SOURCES;
  return (
    <>
      <button type="button" className="link where-find" onClick={() => setShow(true)}>{t('Where do I find these figures?')}</button>
      {show && (
        <Modal title={t('Where to find each figure')} onClose={() => setShow(false)}>
          <p className="sub first">{t('The paper or form each figure comes from, and the line or box to read. Forms for a year arrive in January and February of the next; during the year, your pay stubs and your own records are the source.')}</p>
          {groups.map(([group, rows]) => (
            <div className="sources" key={group}>
              <h3>{t(group)}</h3>
              {rows.map(([figure, where]) => <div className="source-row" key={figure}><b>{figure}</b><span>{where}</span></div>)}
            </div>
          ))}
          <p className="sub">{t('Ledger only tells you where to look. Whether something counts for you is a question for your tax preparer.')}</p>
        </Modal>
      )}
    </>
  );
}
