import { Fragment } from 'react';
import { t, plural, locale, lang } from '../i18n';
import { GO, jump } from '../go';
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useEffect, useId, useRef, useState } from 'react';
import { api, cents, compact, dashBase, dayShort, daysUntil, transferNote, money, periodLong, monthShort, signed, signedWhole, useData, useGig, lastLoaded, noteLoaded } from '../lib';
import { GoalsMini } from './Goals';
import { CreditSoon } from './CardCredits';
import { Logo, Meter, NumField, Roll, Skeleton, TxAmount, reducedMotion, isPhone, Tuck, Empty, openIn, useDragOrder, GripDots } from '../ui';
import { celebrate, once } from '../celebrate';
import { CatIcon } from '../icons';
import { GuideLink } from '../GuideLink';

/** A translated sentence with one of its blanks drawn as an element (a link, a bold figure), so the sentence stays whole. */
export function withEl(s: string, name: string, el: React.ReactNode) {
  const i = s.indexOf(`{${name}}`);
  return i < 0 ? s : <>{s.slice(0, i)}{el}{s.slice(i + name.length + 2)}</>;
}

/** The same with several blanks drawn as elements, each by its name. */
export function withEls(s: string, els: Record<string, React.ReactNode>) {
  const out: React.ReactNode[] = [];
  let rest = s, k = 0;
  for (;;) {
    const m = /\{(\w+)\}/.exec(rest);
    if (!m || !(m[1] in els)) { if (!m) break; out.push(rest.slice(0, m.index + m[0].length)); rest = rest.slice(m.index + m[0].length); continue; }
    out.push(rest.slice(0, m.index), <Fragment key={k++}>{els[m[1]]}</Fragment>);
    rest = rest.slice(m.index + m[0].length);
  }
  out.push(rest);
  return <>{out}</>;
}

function Tip({ active, payload, label, title }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="tip">
      <div className="tip-title">{title ? title(label) : label}</div>
      {payload.filter((p: any) => p.value != null).map((p: any) => (
        <div key={p.dataKey} className="tip-row">
          <span><i style={{ background: p.color }} />{p.name}</span>
          <b>{money(p.value)}</b>
        </div>
      ))}
    </div>
  );
}

/** Progress toward the month's class goal, for a side gig paid by booked classes (VIPKid). */
function VipkidGoal() {
  const gig = useGig();
  return gig.classes ? <ClassGoal name={gig.name} /> : null;
}
function ClassGoal({ name }: { name: string }) {
  const { data: v, reload } = useData('/api/vipkid');
  if (!v) return null;
  const g = v.goal;
  if (!v.connected) {
    return (
      <section className="card">
        <div className="card-head"><h2>{t('{name} class goal', { name })}</h2></div>
        <p className="sub first">
          {t('Your goal is {target} class units a month, worth about {pay}.', { target: g.target, pay: money(g.payAtGoal) })} {withEl(t('{link} to track progress here.'), 'link', <a href="#connections" onClick={jump(GO.classCalendar)}>{t('Connect your {name} calendar', { name })}</a>)}
        </p>
      </section>
    );
  }
  const pct = Math.min(100, (g.booked / g.target) * 100), taughtPct = Math.min(100, (g.taught / g.target) * 100);
  return (
    <section className="card">
      <div className="card-head"><h2>{t('{name} class goal', { name })}</h2><span className="sub">{plural(g.daysLeft, '{n} day left', '{n} days left')}</span></div>
      <div className="outlook-top">
        <div><div className="label">{t('Taught and booked')}</div><div className="value">{g.booked} <span className="sub">{t('of {target}', { target: g.target })}</span></div></div>
        <div><div className="label">{t('Earned if you hit it')}</div><div className="value">{money(g.payAtGoal)}</div></div>
      </div>
      <div className="track tall goal" role="img" aria-label={t('{taught} classes taught and {booked} more booked, of a goal of {target}', { taught: g.taught, booked: g.booked - g.taught, target: g.target })}>
        <div className="fill booked" style={{ width: `${pct}%` }} />
        <div className="fill" style={{ width: `${taughtPct}%` }} />
      </div>
      <p className="sub">
        {t('{taught} taught, {booked} more booked, worth {pay} so far. A 50-minute class counts as two.', { taught: g.taught, booked: g.booked - g.taught, pay: money(g.payBooked) })}{' '}
        {g.remaining > 0
          ? withEl(t('You need {more}, about {perDay} a day for the rest of the month.', { perDay: g.perDay }), 'more', <b>{t('{n} more', { n: g.remaining })}</b>)
          : <b className="good">{t('Goal reached.')}</b>}
      </p>
      <ClassOutlook g={g} />
      <ClassExtras marks={v.marks} reload={reload} />
      {g.next && <ClassOutlook g={{ ...g.next, target: g.target }} month={g.next.month} />}
      <div className="add-grid">
        <NumField label={t('Monthly class goal')} value={g.target} onSave={async (n) => { await api('/api/vipkid/goal', { method: 'POST', body: { target: n } }); reload(); }} />
        {(g.trackedFrom || g.taughtBefore > 0) && (
          <NumField
            label={t('Already taught this month')} value={g.taughtBefore}
            hint={g.trackedFrom ? t("Classes before {day}, which the calendar doesn't list", { day: dayShort(g.trackedFrom) }) : t("Classes the calendar didn't list")}
            onSave={async (n) => { await api('/api/vipkid/goal', { method: 'POST', body: { taughtBefore: n } }); reload(); }}
          />
        )}
      </div>
    </section>
  );
}

/**
 * What the calendar can't tell Ledger about a class: which are trials, which were booked at short
 * notice, and which trials had no student. A copy of the schedule page, pasted here, supplies the
 * first two; a no-show is checked by hand.
 */
function ClassExtras({ marks, reload }: { marks: any; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [said, setSaid] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!marks) return null;
  const read = async () => {
    setBusy(true); setErr(''); setSaid('');
    try {
      const r = await api('/api/vipkid/schedule', { method: 'POST', body: { text } });
      // The kinds (AS_SCHEDULED and the like) are the payment page's own words, shown as it writes them.
      const kinds = Object.entries(r.kinds).map(([k, n]) => `${n} ${String(k).toLowerCase().replace(/_/g, ' ')}`).join(', ');
      if (r.payments) setSaid(plural(r.read, 'Verified {n} class from your payment page, {total} in all ({kinds})', 'Verified {n} classes from your payment page, {total} in all ({kinds})', { total: cents(r.total), kinds })
        + (r.added ? t("; {n} weren't on the calendar", { n: r.added }) : '') + t('.'));
      else setSaid(plural(r.read, 'Read {n} class', 'Read {n} classes') + ': ' + plural(r.trials, '{n} trial', '{n} trials') + ', ' + t('{n} paid for short notice', { n: r.short })
        + (r.unpaidShort ? t(" ({n} more at short notice that don't qualify)", { n: r.unpaidShort }) : '') + (r.added ? t(", {n} that the calendar didn't have", { n: r.added }) : '') + t('.'));
      setText(''); reload();
    } catch (x: any) { setErr(x.message); }
    setBusy(false);
  };
  const noShow = async (start: string, on: boolean) => {
    try { await api('/api/vipkid/no-show', { method: 'POST', body: { start, on } }); reload(); } catch (x: any) { setErr(x.message); }
  };
  const when = (iso: string) => new Date(iso).toLocaleString(locale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const past = marks.trials.filter((c: any) => c.past), ahead = marks.trials.length - past.length;
  return (
    <div className="class-extras" data-go="class-extras">
      {marks.made?.count > 0 && (
        <p className="sub class-made" data-go="class-made">
          {withEl(t('Earned so far this month: {total}', {}), 'total', <b>{cents(marks.made.total)}</b>)} · {plural(marks.made.count, "{classes} from {n} verified class, plus {incentive} participation incentive (paid with the month's last pay week).", "{classes} from {n} verified classes, plus {incentive} participation incentive (paid with the month's last pay week).", { classes: cents(marks.made.classes), incentive: cents(marks.made.incentive) })}
        </p>
      )}
      <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t('Hide class verification') : t('Class verification')}
      </button>
      {!open && marks.marked > 0 && (
        <span className="sub"> · {t('{verified} of {taught} taught classes verified this month', { verified: marks.verified, taught: marks.taughtCount })}{marks.trials.length ? ', ' + plural(marks.trials.length, '{n} trial', '{n} trials') : ''}{marks.noShows ? ', ' + plural(marks.noShows, '{n} no-show', '{n} no-shows') : ''}{marks.short ? ', ' + t('{n} at short notice (+{pay})', { n: marks.short, pay: money(marks.shortPay) }) : ''}</span>
      )}
      {open && (
        <div className="class-extras-body">
          <p className="sub">
            {t('Your calendar only says a class is booked. After classes are paid, paste a copy of your payment details page here and Ledger records what each one really paid and how it ended, so short notice, late feedback and no-shows are all counted as they happened. The forecast learns from them. Paste as often as you like: a class pasted twice is counted once. It is read on your own Ledger and sent nowhere. (A copy of the schedule page works too, for marking trials and short notice before they are paid.)')}
          </p>
          <label className="field"><span>{t('Paste your payment page')}</span>
            <textarea rows={5} value={text} onChange={(e) => { setText(e.target.value); setErr(''); }} placeholder={'2026-11-17 21:00\n…\nAS_SCHEDULED\n…\n7.00'} />
          </label>
          <div className="add-actions">
            <button type="button" className="primary" disabled={busy || text.trim().length < 20} onClick={read}>{busy ? t('Verifying…') : t('Verify classes')}</button>
          </div>
          {said && <p className="sub good">{said}</p>}
          {err && <p className="sub bad">{err}</p>}
          {marks.trials.length > 0 && (
            <>
              <p className="sub"><b>{t('Trials this month.')}</b> {t("A no-show marks itself once it is on your payment page. To mark one sooner, check it: it then pays {pay} and doesn't count toward the incentive.", { pay: cents(marks.noShowPay) })}{ahead > 0 ? ' ' + plural(ahead, '{n} more is still ahead.', '{n} more are still ahead.') : ''}</p>
              <div className="class-trials">
                {past.length === 0 && <span className="sub">{t('None taught yet.')}</span>}
                {past.map((c: any) => (
                  <label key={c.start} className="class-trial">
                    <input type="checkbox" checked={c.noShow} onChange={(e) => noShow(c.start, e.target.checked)} />
                    <span>{when(c.start)}</span>
                    <small>{c.noShow ? t('No-show: {pay}', { pay: cents(marks.noShowPay) }) : t('Taught')}</small>
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Whether the month is heading for the class goal, counting days that aren't open for booking yet. */
function ClassOutlook({ g, month }: { g: any; month?: string }) {
  const o = g.outlook;
  if (!o || (o.verdict === 'reached' && !month)) return null;
  const name = month ? new Date(`${month}-15T12:00:00`).toLocaleDateString(locale(), { month: 'long' }) : '';
  const days = plural(o.openDays, '{n} day', '{n} days');
  // "Close" here means near the goal; the same English word on a button means to shut something, so the other languages
  // look it up under a longer key of its own.
  const head: Record<string, [string, string]> = {
    on: ['good', t('On target')], close: ['warn', lang() === 'en' ? 'Close' : t('Close (near the goal)')], behind: ['bad', t('Behind')], short: ['bad', t('{n} short', { n: g.remaining })], unknown: ['', t('Too early to say')], reached: ['good', t('Already there')],
  };
  const [tone, word] = head[o.verdict] || head.unknown;
  const most = Math.max(1, ...o.weeks.map((w: any) => w.units));
  const ahead = { day: dayShort(o.through), days, pace: o.paceWeek, expected: o.expected, target: g.target, pay: money(o.projectedPay) };
  return (
    <div className="class-outlook" data-go="class-outlook">
      <p className="class-verdict">
        {month && <>{t('{month} so far: {n} booked.', { month: name, n: g.booked })} </>}<b className={tone}>{word}.</b>{' '}
        {o.verdict === 'reached' && <>{t('{booked} of {target} are already on the calendar.', { booked: g.booked, target: g.target })}</>}
        {o.verdict === 'short' && <>{t('The whole month is open for booking and {booked} of {target} are on the calendar.', { booked: g.booked, target: g.target })}</>}
        {o.verdict === 'unknown' && <>{t("Classes are booked through {day}; the last {days} of the month aren't open yet, and there isn't enough history to estimate them.", { day: dayShort(o.through), days })}</>}
        {(o.verdict === 'on' || o.verdict === 'close' || o.verdict === 'behind') && (
          <>
            {withEl(o.basis === 'month'
              ? t("Booked through {day}. The last {days} aren't open yet; at the pace of this month's fullest booked week ({pace}) they add about {expected}, for {projected} of {target}, worth about {pay} with the incentive.", ahead)
              : t("Booked through {day}. The last {days} aren't open yet; at your usual pace (about {pace} a week) they add about {expected}, for {projected} of {target}, worth about {pay} with the incentive.", ahead),
            'projected', <b>{t('about {n}', { n: o.projected })}</b>)}
            {o.verdict !== 'on' && <> {t("That is {short} short: you'd need about {perDay} a day on those days, or more in the weeks already open.", { short: o.short, perDay: o.perOpenDay })}</>}
          </>
        )}
      </p>
      {o.weeks.length > 0 && !month && (
        <div className="class-weeks" role="list" aria-label={t('Classes by week this month')}>
          {o.weeks.map((w: any) => (
            <div className="class-week" role="listitem" key={w.from}>
              <span>{t('Week of {day}', { day: dayShort(w.from) })}</span>
              <div className="track"><div className="fill" style={{ width: `${(w.units / most) * 100}%` }} /></div>
              <span className="num">{w.units}</span>
            </div>
          ))}
        </div>
      )}
      {!month && <p className="sub">
        {o.basisWeeks >= 2 && <>{t('Your usual week over the last {weeks} weeks is about {n}.', { weeks: o.basisWeeks, n: o.usualWeek })} </>}
        {o.learned?.pay != null
          ? <>{t("Adjusted by your last {n} confirmed classes: pay has run {pay}% of the standard rate, {kept}% of classes kept their incentive credit, and about {extra} in 100 weren't on the calendar", { n: o.learned.confirmed, pay: o.learned.pay, kept: o.learned.kept, extra: o.learned.extra })}{o.learned.adjust ? ' ' + t('({n} to the forecast)', { n: `${o.learned.adjust > 0 ? '+' : ''}${o.learned.adjust}` }) : ''}. </>
          : <>{t('Paste your payment page as classes are paid and the forecast learns from them ({n} of 40 confirmed so far).', { n: o.learned?.confirmed || 0 })} </>}
        {t("Days and weeks follow Beijing time, as VIPKid's month does. Short-notice classes aren't on the calendar, so the real count usually runs a little higher.")}
      </p>}
    </div>
  );
}

/** One bill or paycheck in the outlook. Its amount and its date can be changed when you know the real ones. */
function OutlookRow({ e, today, tone, onChanged }: { e: any; today: string; tone: (n: number) => string; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState('');
  const [d, setD] = useState('');
  const [err, setErr] = useState('');
  // The app's own date for the row is what a change is filed under, wherever the row has been moved to.
  const key = e.key || e.date;
  // The bank's feed can't say that a bill is already pending on checking; this tells the app so it isn't taken out twice.
  const markPending = async () => {
    try { await api('/api/cashflow/pending', { method: 'POST', body: { name: e.name, amount: Math.abs(e.amount) } }); setErr(''); onChanged(); } catch (x: any) { setErr(x.message); }
  };
  const save = async (amount: string | null) => {
    if (amount !== null && (amount.trim() === '' || !(Number(amount) >= 0))) return setErr(t('Enter an amount of 0 or more.'));
    if (amount !== null && !d) return setErr(t('Choose a date.'));
    try {
      // Reset puts both back. Saving sends the amount only when it differs from the app's own figure.
      const body: any = { kind: e.kind, name: e.name, date: key, to: amount === null ? null : d };
      if (amount === null) body.amount = null;
      else if (e.set || Number(amount) !== Math.abs(e.amount)) body.amount = Number(amount);
      await api('/api/cashflow/amount', { method: 'PUT', body });
      setEditing(false); setErr('');
      onChanged();
    } catch (x: any) {
      setErr(x.message);
    }
  };
  const startEdit = () => { setV(String(Math.abs(e.amount))); setD(e.date); setErr(''); setEditing(true); };
  // Typed in for a later day: it is changed where it was typed (Transactions), not here.
  const fixed = e.kind === 'typed';
  return (
    <div className={`row outlook-row ${e.kind === 'pay' ? 'payrow' : ''} ${editing || fixed ? '' : 'tap'}`} title={editing || fixed ? undefined : t('Change its amount or date')}
      onClick={(x) => { if (!fixed && !editing && !(x.target as HTMLElement).closest('button, input, select, a, form')) startEdit(); }}>
      <Logo edit name={e.name} fallback={e.icon} />
      <span className="grow wrap">
        {e.name}
        <small>
          {e.date === today ? t('Today') : dayShort(e.date)}
          {e.estimate ? ' · ' + t('estimate') : ''}{e.set ? ' · ' + t('set by you (the app had {amount})', { amount: cents(e.usual) }) : ''}{e.usualDate ? ' · ' + t('moved by you from {day}', { day: dayShort(e.usualDate) }) : ''}{!e.set && e.note ? ` · ${e.note}` : ''}{e.aside ? ' · ' + t('moved to tax savings, not counted') : ''}{e.onCard ? ' · ' + t('charged to a card') : ''}{e.alreadyOut ? ' · ' + t('pending at the bank, already taken out') : ''}{(e.kind === 'card' || e.kind === 'transfer') && transferNote(e.name, e.to) ? ` · ${transferNote(e.name, e.to)}` : ''}
          {/* The row itself opens the change (a click or tap); for a keyboard, this button says so without showing a word on every row. */}
          {fixed && ' · ' + t('added by you')}
          {!editing && !fixed && <button className="link sr-only" onClick={startEdit}>{t('Change the amount or date for {name}', { name: e.name })}</button>}
          {!editing && e.kind === 'bill' && !e.onCard && !e.alreadyOut && e.date <= today && <span className="outlook-pending"> · <button className="link" onClick={markPending} aria-label={t('{name} is pending at the bank', { name: e.name })}>{t("It's pending at the bank")}</button></span>}
          {!editing && (e.set || e.usualDate) && <> · <button className="link" onClick={() => save(null)} aria-label={t("Go back to the app's amount and date for {name}", { name: e.name })}>{t('Reset')}</button></>}
        </small>
        {err && <small className="bad" role="alert">{err}</small>}
      </span>
      {editing ? (
        <form className="outlook-edit" onSubmit={(x) => { x.preventDefault(); save(v); }}>
          <input type="number" min="0" step="0.01" inputMode="decimal" value={v} autoFocus aria-label={t('Amount for {name}', { name: e.name })}
            onChange={(x) => setV(x.target.value)} onFocus={(x) => x.target.select()} onKeyDown={(x) => x.key === 'Escape' && setEditing(false)} />
          <input type="date" value={d} min={today} aria-label={t('Date for {name}', { name: e.name })} onChange={(x) => setD(x.target.value)} onKeyDown={(x) => x.key === 'Escape' && setEditing(false)} />
          <button type="submit" className="primary">{t('Save')}</button>
          <button type="button" onClick={() => setEditing(false)}>{t('Cancel')}</button>
        </form>
      ) : (
        <span style={{ textAlign: 'right' }}>
          <span className={`num ${e.amount > 0 ? 'good' : ''}`}>{e.amount > 0 ? '+' : ''}{cents(Math.abs(e.amount))}</span>
          <small className={e.onCard || e.alreadyOut || e.aside ? '' : tone(e.balance)}>{e.onCard || e.alreadyOut || e.aside ? t('no change') : `${e.balance < 0 ? '-' : ''}${cents(Math.abs(e.balance))}`}</small>
        </span>
      )}
    </div>
  );
}

// ---- The dashboard as blocks (2026-11-29, the redesign) ----
// Every part of the dashboard is a block that can be shown, hidden, reordered and, on a computer,
// given a width. The arrangement is kept on this device (localStorage `ledger-dash-layout`), like the
// Appearance settings, so a phone and a computer can differ. Two starting arrangements: "classic"
// (the dashboard as it was, for households that already had Ledger) and "calm" (one big figure and a
// few cards, for new ones). Which one a copy starts from comes from the server (`dashBase()`).
type Mod = { id: string; on: boolean; w: number; tall?: boolean };
type Layout = { base: 'classic' | 'calm'; mods: Mod[]; hero: string; recap: '' | 'written' | 'chips'; own: boolean };
const BLOCKS: { id: string; name: string; what: string; widths: number[] }[] = [
  { id: 'hero', name: t('The big figure'), what: t('One figure large, with three smaller ones beside it'), widths: [12] },
  { id: 'figures', name: t('Small figures'), what: t('In checking, spent of your budget, and net worth, in one slim row'), widths: [12, 8, 4] },
  { id: 'glance', name: t('At a glance'), what: t('Three tiles: left before payday, in checking now, spent of budget'), widths: [12] },
  { id: 'outlook', name: t('Ledger forecast'), what: t('Bills and paychecks coming up, and the balance after each'), widths: [12, 8, 6, 4] },
  { id: 'recap', name: t('Recap'), what: t('The written summary, or a line of short points'), widths: [12, 8] },
  { id: 'needs', name: t('Needs a look'), what: t('Categories over or close to their budget'), widths: [4, 6, 12] },
  { id: 'totals', name: t('Month totals'), what: t('Net worth, spent, income and saved'), widths: [12] },
  { id: 'pace', name: t('Spending pace'), what: t('The chart of this month against your budget'), widths: [12, 8, 6] },
  { id: 'cashflow', name: t('Cash flow'), what: t('Income and spending over the months'), widths: [6, 4, 8, 12] },
  { id: 'recent', name: t('Recent'), what: t('The latest transactions'), widths: [6, 4, 8, 12] },
  { id: 'budgets', name: t('Budgets'), what: t('The categories closest to their limit'), widths: [6, 4, 8, 12] },
  { id: 'goals', name: t('Savings goals'), what: t('Shows once you add a goal'), widths: [6, 4, 8, 12] },
  { id: 'classes', name: t('Class goal'), what: t('Only for a side gig paid by booked classes'), widths: [6, 4, 8, 12] },
];
const WIDTH_NAME: Record<number, string> = { 12: t('Full width'), 8: t('Two thirds'), 6: t('Half'), 4: t('One third') };
// A third entry marks a block as tall: on a wide screen it spans two rows, so the two blocks after it stack beside it.
const START: Record<'classic' | 'calm', [string, number, boolean?][]> = {
  classic: [['glance', 12], ['outlook', 12], ['recap', 12], ['totals', 12], ['pace', 12], ['cashflow', 6], ['recent', 6], ['budgets', 6], ['goals', 6], ['classes', 6]],
  // The bank balance outlook leads, straight under the big figure: no other budget app has it.
  // It leads as one card: the figure, the balance on every day ahead, and the bills behind them.
  // The slim row of small figures is not in it: the line's start says what is in
  // checking and Needs a look says how much of the budget is spent. It can be added from Customize.
  calm: [['outlook', 8, true], ['needs', 4], ['recent', 4], ['recap', 12], ['pace', 12]],
};
const HEROES: [string, string][] = [['payday', t('Left before payday')], ['checking', t('In checking now')], ['spent', t('Spent of your budget')], ['networth', t('Net worth')]];
/** What a phone on the classic arrangement shows before "Show more". */
const FIRST = ['glance', 'outlook', 'recent'];
const KEY = 'ledger-dash-layout';

function startLayout(base: 'classic' | 'calm'): Layout {
  const on = START[base];
  const mods: Mod[] = [...on.map(([id, w, tall]) => ({ id, on: true, w, tall: !!tall })), ...BLOCKS.filter((b) => !on.some(([id]) => id === b.id)).map((b) => ({ id: b.id, on: false, w: b.widths[0] }))];
  return { base, mods, hero: 'payday', recap: '', own: false };
}
/** This device's arrangement: its own if it has made one, otherwise the copy's starting one. A device that
 *  hid cards or reordered them before the redesign keeps those choices on the classic arrangement. */
function readLayout(): Layout {
  // Everyone is on the new arrangement, with no option to keep the old one.
  // A device that had saved the classic one starts afresh on the new one.
  const base = 'calm' as const;
  void dashBase;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && v.base === 'calm' && Array.isArray(v.mods)) {
      const start = startLayout(v.base === 'calm' ? 'calm' : 'classic');
      const seen = new Set<string>();
      const kept: Mod[] = v.mods.filter((m: any) => BLOCKS.some((b) => b.id === m?.id) && !seen.has(m.id) && !!seen.add(m.id)).map((m: any) => {
        const b = BLOCKS.find((x) => x.id === m.id)!;
        return { id: m.id, on: !!m.on, w: b.widths.includes(m.w) ? m.w : b.widths[0], tall: !!m.tall };
      });
      const mods = [...kept, ...start.mods.filter((m) => !kept.some((k) => k.id === m.id)).map((m) => ({ ...m, on: false }))];
      return { base: start.base, mods, hero: HEROES.some(([id]) => id === v.hero) ? v.hero : 'payday', recap: v.recap === 'written' || v.recap === 'chips' ? v.recap : '', own: true };
    }
  } catch { /* unreadable: start afresh */ }
  const fresh = startLayout(base);
  return fresh;
}
function saveLayout(l: Layout) { try { localStorage.setItem(KEY, JSON.stringify({ base: l.base, mods: l.mods, hero: l.hero, recap: l.recap })); } catch { /* private window: lasts until reload */ } }

/** "Customize this page": show, hide, reorder and size the blocks, on any device. */
function Customize({ layout, onChange, phone }: { layout: Layout; onChange: (l: Layout) => void; phone: boolean }) {
  const [open, setOpen] = useState(false);
  const gig = useGig();
  // A block this household can never have is left out of the list (the class goal, without a gig paid by booked classes).
  const cant = (id: string) => id === 'classes' && !(gig.on && gig.classes);
  const set = (next: Layout) => { const l = { ...next, own: true }; saveLayout(l); onChange(l); };
  const edit = (id: string, change: Partial<Mod>) => set({ ...layout, mods: layout.mods.map((m) => (m.id === id ? { ...m, ...change } : m)) });
  const shift = (i: number, by: number) => { const mods = [...layout.mods]; const to = i + by; if (to < 0 || to >= mods.length) return; [mods[i], mods[to]] = [mods[to], mods[i]]; set({ ...layout, mods }); };
  // Dragging a row by its dots: the rows on show change places; a block this household can't have keeps its slot.
  const shown = layout.mods.filter((m) => !cant(m.id)).map((m) => m.id);
  const drag = useDragOrder(shown, (next) => {
    // The rows on show take their new places; anything left out of the list keeps its slot. A block that can't be found stays as it was.
    let n = 0;
    const mods = layout.mods.map((m) => { if (cant(m.id)) return m; const id = next[n++]; return layout.mods.find((x) => x.id === id) || m; });
    if (new Set(mods.map((m) => m.id)).size === layout.mods.length) set({ ...layout, mods });
  });
  const startOver = () => { try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } onChange(readLayout()); };
  const off = layout.mods.filter((m) => !m.on && !cant(m.id)).length;
  if (!open) return <p className="dash-choose"><button className="link" data-go="dash-customize" onClick={() => setOpen(true)}>{t('Customize this page')}</button>{off > 0 && <small> · {t('{n} not shown', { n: off })}</small>}</p>;
  const heroOn = layout.mods.some((m) => m.id === 'hero' && m.on);
  return (
    <section className="card dash-chooser">
      <div className="card-head"><h2>{t('Customize your dashboard')}</h2><GuideLink id="arrange" /><button className="link" onClick={() => setOpen(false)}>{t('Done')}</button></div>
      <p className="sub first">{phone
        ? t("Show what you use, hide what you don't, and drag it into your own order by the dots. It is remembered on this device only, so your phone and computer can differ.")
        : t("Show what you use, hide what you don't, and drag it into your own order by the dots; on a computer each block can also be given a width. It is remembered on this device only, so your phone and computer can differ.")}</p>
      {layout.mods.map((m, i) => {
        const b = BLOCKS.find((x) => x.id === m.id)!;
        if (cant(m.id)) return null;
        return (
          <div key={m.id} data-drag={m.id} style={drag.style(m.id)} className={`row check dash-pick ${drag.held === m.id ? 'held' : ''}`}>
            <button {...drag.grip(m.id, b.name)}><GripDots /></button>
            <label className="grow dash-pick-name"><span className="grow">{b.name}<small>{b.what}</small></span><input type="checkbox" checked={m.on} onChange={(e) => edit(m.id, { on: e.target.checked })} /></label>
            {!phone && (b.widths.length > 1 && m.on ? <select className="dash-width" aria-label={t('Width of {name}', { name: b.name })} value={m.w} onChange={(e) => edit(m.id, { w: Number(e.target.value), tall: m.tall && Number(e.target.value) < 12 })}>{b.widths.map((w) => <option key={w} value={w}>{WIDTH_NAME[w]}</option>)}</select> : <span className="dash-width gap" aria-hidden="true" />)}
          </div>
        );
      })}
      <div className="add-grid dash-options">
        {heroOn && <label className="field"><span>{t('The big figure shows')}</span><select value={layout.hero} onChange={(e) => set({ ...layout, hero: e.target.value })}>{HEROES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
        <label className="field"><span>{t('The recap is')}</span><select value={layout.recap} onChange={(e) => set({ ...layout, recap: e.target.value as Layout['recap'] })}><option value="">{layout.base === 'classic' ? t('The written recap (as before)') : t('Chosen for me (written with AI on, short points without)')}</option><option value="written">{t('The written recap')}</option><option value="chips">{t('A line of short points')}</option></select></label>
      </div>
      <p className="add-actions">
        {layout.own && <button type="button" className="link" onClick={startOver}>{t('Start over')}</button>}
      </p>
    </section>
  );
}

/** What's in checking today, and where it's headed through the next paydays. */
const tone = (n: number) => (n < 0 ? 'bad' : n < 200 ? 'warn' : '');
/** The lower of what is left before payday and what checking holds on payday once that day's bills are out: the
 *  figure shown stays "left before payday"; its color and the sentence under it answer for payday's own bills too. */
const paydayLow = (o: any) => Math.min(o.beforePayday, o.lowByPayday ?? o.beforePayday);
export const dollars = (n: number) => `${n < 0 ? '-' : ''}${cents(Math.abs(n))}`;

/**
 * Checking, day by day, from today through the next payday: the line steps down at each bill and up
 * at each paycheck, with its lowest point marked. Drawn by hand as SVG (no chart library, nothing moves).
 */
export function BalanceLine({ o, said }: { o: any; said: number }) {
  const fill = `bal-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  // The drawing's real size on screen, so its corners can be drawn round.
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = box.current; if (!el) return;
    const read = () => setSize((was) => (was.w === el.clientWidth && was.h === el.clientHeight ? was : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(read) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  });
  const pay = o.nextPayday;
  const day = (d: string) => Math.round(new Date(d + 'T12:00:00').getTime() / 86_400_000);
  const all = o.events.filter((e: any) => typeof e.balance === 'number');
  // Through payday and a little past it (to the next bill within a week, else three days), so the jump
  // isn't on the edge and the balance can be seen leveling off.
  let endDay = all.length ? day(all[all.length - 1].date) : 0;
  // On payday itself there is no "before payday" left to draw: the line then runs on through what is known
  // ahead (three weeks at most), so the paycheck landing and the bills after it can be seen.
  const payToday = !!pay && pay.date <= o.today;
  if (payToday) endDay = Math.min(endDay, day(o.today) + 21);
  else if (pay) { const after = all.find((e: any) => e.date > pay.date); endDay = after && day(after.date) - day(pay.date) <= 7 ? day(after.date) + 1 : day(pay.date) + 3; }
  const rows = all.filter((e: any) => day(e.date) <= endDay);
  if (rows.length === 0) return null;
  // On payday the line runs a day past its last point, so a paycheck on the last day isn't a spike on the edge.
  const t0 = day(o.today), t1 = Math.max(endDay + (payToday ? 1 : 0), t0 + 1);
  // One point a day: the balance once that day's bills and pay are through.
  // It starts at what is in checking now. Anything due today (or overdue) comes out partway through today,
  // so the line's start matches the figure beside "Today" and today's bills and pay show as a step.
  const points: { t: number; date: string; b: number }[] = [{ t: t0, date: o.today, b: o.balance }];
  for (const e of rows) { const t = day(e.date) <= t0 ? t0 + 0.45 : day(e.date); const last = points[points.length - 1]; if (last.t === t) last.b = e.balance; else points.push({ t, date: e.date, b: e.balance }); }
  // The scale starts at zero (or below it, if the balance would go there) so each drop is in proportion.
  const lo = Math.min(0, ...points.map((p) => p.b)), hi = Math.max(...points.map((p) => p.b));
  const span = hi - lo || 1;
  const x = (t: number) => ((t - t0) / (t1 - t0)) * 100;
  const y = (b: number) => 6 + (1 - (b - lo) / span) * 94;
  // Still a step line (a balance drops on the day a bill comes out; it doesn't drift down), with each corner
  // rounded a little. The corners are worked out in real pixels, so they stay round whatever the card's width.
  const W = size.w || 300, H = size.h || 120;
  const px = (t: number) => (x(t) / 100) * W, py = (b: number) => (y(b) / 100) * H;
  let d = `M0 ${py(points[0].b).toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    const x0 = px(points[i - 1].t), x1 = px(points[i].t), ya = py(points[i - 1].b), yb = py(points[i].b);
    const nextX = i + 1 < points.length ? px(points[i + 1].t) : W;
    const dy = yb - ya, dir = Math.sign(dy);
    if (!dir) { d += `H${x1.toFixed(1)}`; continue; }
    const r = Math.max(0, Math.min(5, Math.abs(dy) / 2, (x1 - x0) / 2, (nextX - x1) / 2));
    d += `H${(x1 - r).toFixed(1)}Q${x1.toFixed(1)} ${ya.toFixed(1)} ${x1.toFixed(1)} ${(ya + dir * r).toFixed(1)}V${(yb - dir * r).toFixed(1)}Q${x1.toFixed(1)} ${yb.toFixed(1)} ${(x1 + r).toFixed(1)} ${yb.toFixed(1)}`;
  }
  d += `H${W}`;
  const before = payToday ? points.slice(0, 1) : pay ? points.filter((p) => p.date < pay.date || p.t === t0) : points;
  const low = (before.length ? before : points).reduce((a, p) => (p.b < a.b ? p : a));
  const lowNote = Math.abs(low.b - said) > 0.5;
  const zero = lo < 0 ? y(0) : null;
  const payX = pay ? x(day(pay.date)) : null;
  return (
    <div className="bal-line" ref={box} role="img" aria-label={t('Checking from today to {end}: lowest {amount} on {day}', { end: dayShort(rows[rows.length - 1].date), amount: dollars(low.b), day: dayShort(low.date) })}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id={fill} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--accent)" stopOpacity="0.30" /><stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" /></linearGradient></defs>
        {zero != null && <line x1="0" x2={W} y1={(zero / 100) * H} y2={(zero / 100) * H} className="zero" vectorEffect="non-scaling-stroke" />}
        <path d={`${d}V${H}H0Z`} fill={`url(#${fill})`} />
        <path d={d} className="line" vectorEffect="non-scaling-stroke" />
      </svg>
      <i className={`low ${tone(low.b)}`} style={{ left: `${x(low.t)}%`, top: `${y(low.b)}%` }} />
      <div className="bal-ends">
        <span>{t('Today {amount}', { amount: dollars(o.balance) })}</span>
        {lowNote && <span className="low-note">{t('Lowest {amount}, {day}', { amount: dollars(low.b), day: dayShort(low.date) })}</span>}
        {payToday && <span className="bal-pay near">{t('through {day}', { day: dayShort(points[points.length - 1].date) })}</span>}
        {!payToday && payX != null && payX > 42 && <span className="bal-pay" style={{ left: `${Math.min(payX, 88)}%` }}>{t('Payday, {day}', { day: dayShort(pay.date) })}</span>}
        {/* Near today and with a lowest point to name, a narrow card has no room for both: the lowest wins. */}
        {!payToday && payX != null && payX <= 42 && !(lowNote && W < 420) && <span className="bal-pay near">{t('Payday, {day}', { day: dayShort(pay.date) })}</span>}
      </div>
    </div>
  );
}

function Outlook({ o, reload, plain = false, lead, chips }: { o: any; reload: () => void; plain?: boolean; lead?: boolean; chips?: React.ReactNode }) {
  const gig = useGig();
  const [all, setAll] = useState(false);
  const { data: alertSt } = useData<any>('/api/alerts');
  if (!o) return <section className="card skel" id="outlook"><i className="big" style={{ width: '40%' }} /><i style={{ width: '80%' }} /><i style={{ width: '65%' }} /><i style={{ width: '72%' }} /></section>;
  const pay = o.nextPayday;
  // The next five, or everything up to payday if that's more.
  const beforePay = pay ? o.events.filter((e: any) => e.date < pay.date).length : 0;
  // As the page's leading card on a computer it has room for eight.
  const shown = all ? o.events : o.events.slice(0, Math.max(lead && !isPhone() ? 8 : 5, beforePay + 1));
  // One calm sentence under the figure: how the stretch to payday looks at its lowest point. "Tight" is under the
  // household's own low-balance line (Settings, Alerts; 100 unless changed), the same line the alerts use.
  const lowLine = Number(alertSt?.low ?? 100);
  // Up to payday, and payday's own money out (taken before that day's money in, as the forecast lists it).
  const stretch = (pay ? o.events.filter((e: any) => e.date < pay.date || (e.date === pay.date && e.amount < 0)) : o.events).filter((e: any) => typeof e.balance === 'number');
  const lowAt = stretch.reduce((m: any, e: any) => (m == null || e.balance < m.balance ? e : m), null as any);
  const lowBal = lowAt ? Math.min(lowAt.balance, pay ? paydayLow(o) : o.lowest.balance) : (pay ? paydayLow(o) : o.lowest.balance);
  const lowDay = lowAt ? dayShort(lowAt.date) : '';
  const span = t('through {day}', { day: dayShort(pay ? pay.date : o.horizon).replace(' ', '\u00a0') }); // the date never splits across lines
  // What the carry-over budgets and goals linked to checking hold (server/setaside.js): said in "What this figure counts"
  // only when it is part of the figure. It stays counted; there is no switch to leave it out.
  const aside = pay && o.setAside > 0.005 && o.beforePayday >= o.setAside ? o.setAside : 0;
  const status: [string, string] = lowBal < 0 ? ['bad', lowDay ? t('Below zero on {day}', { day: lowDay }) : t('Below zero')]
    : lowBal < lowLine ? ['warn', lowDay ? t('Tight on {day}: lowest {amount}', { day: lowDay, amount: dollars(lowBal) }) : t('Tight: lowest {amount}', { amount: dollars(lowBal) })]
    : ['good', t('Your upcoming bills are covered {through}.', { through: span })];
  // When the only reason for amber or red is what comes out on payday itself, the figure above still looks healthy,
  // so one line says which bill it is.
  const onPayday = pay ? o.events.filter((e: any) => e.date === pay.date && e.amount < 0) : [];
  const fineBefore = pay && o.beforePayday >= lowLine && stretch.every((e: any) => e.date === pay.date || e.balance >= lowLine);
  const paydayWhy = status[0] !== 'good' && fineBefore && onPayday.length > 0
    ? (onPayday.length === 1 ? t('{name} is due on payday and may come out before your paycheck.', { name: onPayday[0].name }) : t('{n} bills are due on payday and may come out before your paycheck.', { n: onPayday.length })) : '';
  return (
    <section className="card" id="outlook">
      <div className="card-head"><h2>{t('Ledger forecast')}</h2><span className="head-links">{(plain || lead) && <a href="#transactions">{t("How it's worked out")}</a>}<a href="#recurring">{t('All bills')}</a></span></div>
      {/* Leading the page: the answer large, the balance on every day ahead beside it, the short points under it. */}
      {lead && (
        <div className="lead-top">
          <div className="lead-figure">
            <div className="label">{pay ? t('Left before payday · {day}', { day: pay.date === o.today ? t('today') : dayShort(pay.date) }) : t('Lowest projected balance through {day}', { day: dayShort(o.horizon) })}</div>
            <div className={`hero-figure ${o.events.length > 0 || lowBal !== 0 ? tone(pay ? paydayLow(o) : o.lowest.balance) : ''}`}><Roll value={pay ? o.beforePayday : o.lowest.balance} format={dollars} intro /></div>
            <div className="sub">{pay ? t('after the bills due before then') : o.lowest.date === o.today ? t('no bills ahead to bring it lower') : t('on {day}, after the bills due by then', { day: dayShort(o.lowest.date) })}</div>
            {/* A copy with nothing in checking and nothing ahead has no stretch to describe, so it says nothing. */}
            {(o.events.length > 0 || lowBal !== 0) && <div className={`lead-status ${status[0]}`} role="status"><i aria-hidden="true" />{status[1]}</div>}
            {paydayWhy && <div className="sub">{paydayWhy}</div>}
          </div>
          <BalanceLine o={o} said={pay ? o.beforePayday : o.lowest.balance} />
        </div>
      )}
      {lead && chips}
      {/* With the big figure above, the same figures aren't said again here: only when the bank last reported. */}
      {(plain || lead) && bankRead(o) && <p className={`sub first ${lead ? 'bank-read' : ''}`}>{nextRead(o) ? t("Your bank's last update: {last}. Next: {next}.", { last: bankRead(o), next: nextRead(o) }) : t("Your bank's last update: {last}.", { last: bankRead(o) })}</p>}
      {!plain && !lead && <div className="outlook-top">
        {pay && (
          <div>
            <div className="label">{t('Forecast before payday, {day}', { day: dayShort(pay.date) })}</div>
            <div className={`value ${tone(paydayLow(o))}`}><Roll value={o.beforePayday} format={dollars} /></div>
          </div>
        )}
        <div className={pay ? 'now' : ''}>
          <div className="label">{t('In checking now')}</div>
          <div className="value"><Roll value={o.balance} format={dollars} /></div>
          {bankRead(o) && <small>{t('Last update: {when}', { when: bankRead(o) })}<br /></small>}
          {nextRead(o) && <small>{t('Next update: {when}', { when: nextRead(o) })}<br /></small>}
          <small><a href="#transactions">{t('See how this is worked out')}</a></small>
        </div>
      </div>}
      {pay && (!lead || o.estimatedIncomeBeforePayday > 0 || o.taxHold?.active || aside > 0 || o.paidEarly > 0) && (() => {
        const words = <>
          {o.estimatedIncomeBeforePayday > 0
            ? t('What should be left in checking once the bills below come out, counting about {amount} expected from {gig}.', { amount: money(o.estimatedIncomeBeforePayday), gig: gig.name })
            : t('What should be left in checking once the bills below come out.')}
          {o.taxHold?.active && <> {t("{gig} pay isn't counted: you move it to {account} until that holds {target} for taxes (now {saved}).", { gig: gig.name, account: o.taxHold.account, target: money(o.taxHold.target), saved: money(o.taxHold.saved) })}</>}
          {o.typicalSpendPerDay > 0 && o.daysToPayday > 0 && (
            <> {withEl(t('Your usual day-to-day spending of about {amount} a day would leave roughly {left}.', { amount: money(o.typicalSpendPerDay) }), 'left',
              <b className={tone(o.afterTypicalSpending)}>{o.afterTypicalSpending < 0 ? '-' : ''}{money(Math.abs(o.afterTypicalSpending))}</b>)}</>
          )}
          {aside > 0 && <> {t("{amount} of this is set aside; it's still counted as yours to spend.", { amount: money(aside) })}</>}
          {o.paidEarly > 0 && <> {plural(o.paidEarly, "{n} bill is already paid, so it isn't taken out again; Recurring shows which payment counted.", "{n} bills are already paid, so they aren't taken out again; Recurring shows which payment counted.")}</>}</>;
        return lead ? <Tuck q={t('What this figure counts')}><p className="sub" style={{ margin: 0 }}>{words}</p></Tuck> : <p className="sub first">{words}</p>;
      })()}
      {o.events.length === 0 && <p className="sub first">{t('Nothing scheduled through {day}.', { day: dayShort(o.horizon) })}</p>}
      {shown.map((e: any) => (
        <OutlookRow key={`${e.kind}|${e.name}|${e.date}|${e.amount}`} e={e} today={o.today} tone={tone} onChanged={reload} />
      ))}
      {o.events.length > shown.length && <button className="show-all" onClick={() => setAll(true)}>{t('Show all {n}', { n: o.events.length })}</button>}
      {all && o.events.length > 5 && <button className="show-all" onClick={() => setAll(false)}>{t('Show fewer')}</button>}
      <Tuck q={t('What the small figures mean')}>
        {t("The small figure under each amount is the checking balance after it. If you know what a bill or paycheck will really be, or that it will come on a different day, choose Change on its row and the forecast follows; it applies to that one bill or payday, not later ones. The forecast starts from what's in checking now: the bank's posted balance less pending purchases and any you've entered or scanned.")}
      </Tuck>
    </section>
  );
}

/** A short written summary of the month, refreshed once a day. */
function Recap({ month }: { month: string }) {
  // The recap last shown for this month appears at once, so the card doesn't grow after the page is up.
  const url = `/api/recap?month=${month}`;
  const [r, setR] = useState<any>(() => lastLoaded(url) ?? null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setR(lastLoaded(url) ?? null);
    api(url).then((d) => { noteLoaded(url, d); if (live) setR(d); }).catch(() => live && setR({ text: '', failed: true }));
    return () => { live = false; };
  }, [month]);
  const refresh = async () => {
    setBusy(true);
    try { const d = await api(`/api/recap/refresh?month=${month}`, { method: 'POST' }); noteLoaded(url, d); setR(d); } catch { /* keep the old one */ }
    setBusy(false);
  };
  if (r?.failed) return null;
  const blocks = (r?.text ?? '').split(/\n\s*\n/).filter(Boolean);
  return (
    <section className="card recap" aria-live="polite">
      <div className="card-head">
        <h2>{t('Recap')}</h2>
        {r && <button className="link" onClick={refresh} disabled={busy}>{busy ? t('Writing…') : t('Refresh')}</button>}
      </div>
      {!r && <p className="sub first">{t("Writing today's recap…")}</p>}
      {blocks.map((b: string, i: number) => {
        const lines = b.split('\n');
        return lines.every((l) => l.startsWith('- '))
          ? <ul key={i}>{lines.map((l, j) => <li key={j}>{l.slice(2)}</li>)}</ul>
          : <p key={i}>{b}</p>;
      })}
      {r?.review?.count > 0 && (
        <p><a href="#transactions/review">{plural(r.review.count, 'Review {n} transaction that needs a category ({amount})', 'Review {n} transactions that need a category ({amount})', { amount: money(r.review.total) })}</a></p>
      )}
      {r && (
        <small>
          {r.source === 'claude' ? t('Written by Claude') : r.source === 'ha' ? (r.by === 'Claude' ? t('Written by Claude, through Home Assistant') : t("Written by your Home Assistant's AI")) : r.source === 'other' ? (r.by ? t('Written by {name}', { name: r.by }) : t('Written by your AI')) : t('Automatic summary')} · {new Date(r.at).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
          {r.error ? <> · <span className="bad">{r.error}</span></> : null}
          {!r.hasKey ? <> · {withEl(t('{link} for a recap written by Claude'), 'link', <a href="#connections" onClick={jump(GO.ai)}>{t('Turn on AI')}</a>)}</> : null}
        </small>
      )}
    </section>
  );
}

// A time said the way you'd say it: "today 8:51 PM", "yesterday 8:51 PM", "tomorrow 8:51 PM", or the date.
function dayTime(at: number) {
  const d = new Date(at), time = d.toLocaleString(locale(), { hour: 'numeric', minute: '2-digit' });
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
  return days === 0 ? t('today {time}', { time }) : days === -1 ? t('yesterday {time}', { time }) : days === 1 ? t('tomorrow {time}', { time }) : t('{day}, {time}', { day: d.toLocaleString(locale(), { weekday: 'short', month: 'short', day: 'numeric' }), time });
}

// When the bank's own figures date from: the bank's time on its balance where the feed gives one,
// otherwise the last time the app read the feed.
function bankRead(o: { bankAsOf?: number | null; syncedAt?: number | null }) {
  const at = o.bankAsOf ?? o.syncedAt;
  return at ? dayTime(at) : '';
}

// When newer figures from the bank are expected. The feed goes back to the bank about once a day; the
// app works the time out from the updates it has seen, and reads hourly once that time has passed.
function nextRead(o: { bankNextAt?: number | null }) {
  if (!o.bankNextAt) return '';
  return o.bankNextAt < Date.now() ? t('due now, checking every hour') : t('about {when}', { when: dayTime(o.bankNextAt) });
}

export default function Dashboard({ month }: { month: string }) {
  const { data: s, error } = useData(`/api/summary?month=${month}`);
  const { data: o, reload: reloadOutlook } = useData('/api/cashflow');
  const { data: cfo } = useData<any>('/api/cfo');
  // A card credit ending within 14 days with money left (server/cardcredits.js): one line in Needs a look.
  const { data: ccSoon, reload: ccReload } = useData<any>('/api/card-credits/soon');
  // A finished month that came in under budget gets a moment, once.
  const won = !!s && !s.isCurrent && s.budget > 0 && s.spent > 0 && s.spent <= s.budget;
  // This device's arrangement of the blocks ("Customize this page", at the foot).
  const [layout, setLayout] = useState<Layout>(readLayout);
  // A phone on the classic arrangement that hasn't been customized starts with the three things looked
  // at most and keeps the rest behind "Show more" (localStorage `ledger-dash-more`).
  const phone = isPhone();
  const [more, setMore] = useState(() => { try { return localStorage.getItem('ledger-dash-more') === '1'; } catch { return false; } });
  const flipMore = () => { try { localStorage.setItem('ledger-dash-more', more ? '0' : '1'); } catch { /* private window */ } setMore(!more); if (more) scrollTo({ top: 0 }); };
  const briefable = phone && layout.base === 'classic' && !layout.own;
  const brief = briefable && !more;
  const [fullRecap, setFullRecap] = useState(false);
  const [cheer, setCheer] = useState('');
  useEffect(() => {
    setCheer('');
    if (won) once(`month-${month}`, () => { setCheer(month); celebrate(); });
  }, [won, month]);
  if (error) return <p className="error">{error}</p>;
  if (!s) return <Skeleton tiles={4} cards={3} rows={4} />;
  const animate = !reducedMotion();

  const diff = s.isCurrent ? s.paceToday - s.spent : s.budget - s.spent;
  const under = diff >= 0;
  const saved = s.income - s.spent;
  const today = s.daily[s.lastDay - 1];
  const ticks = [1, 8, 15, 22, s.days];
  const flexible = [...s.categories].filter((c: any) => !c.fixed && (c.budget > 0 || c.spent > 0)).sort((a: any, b: any) => b.spent / (b.budget || 1) - a.spent / (a.budget || 1));
  const top = flexible.slice(0, 5);
  const isOn = (id: string) => layout.mods.some((m) => m.id === id && m.on);
  const heroOn = isOn('hero');
  const live = s.isCurrent && !!o;
  const toOutlook = (e: React.MouseEvent) => { e.preventDefault(); document.getElementById('outlook')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  // Under or over pace, under or over budget: four whole sentences, so no language has to glue the words together.
  const paceWords = (pace: boolean) => {
    const amount = money(Math.abs(diff));
    return pace ? (under ? t('{amount} under pace', { amount }) : t('{amount} over pace', { amount })) : (under ? t('{amount} under budget', { amount }) : t('{amount} over budget', { amount }));
  };
  // The figures the big block can lead with. Money figures share one face and weight.
  type Figure = { id: string; label: string; value: number; format: (n: number) => string; sub: string; href: string; cls?: string; onClick?: (e: React.MouseEvent) => void };
  const figures: Figure[] = live ? [
    { id: 'payday', label: o.nextPayday ? t('Left before payday · {day}', { day: dayShort(o.nextPayday.date) }) : t('Lowest projected balance through {day}', { day: dayShort(o.horizon) }), value: o.nextPayday ? o.beforePayday : o.lowest.balance, format: dollars,
      sub: o.nextPayday ? t('after the bills due before then') : o.lowest.date === o.today ? t('no bills ahead to bring it lower') : t('on {day}, after the bills due by then', { day: dayShort(o.lowest.date) }), href: '#dashboard', cls: tone(o.nextPayday ? paydayLow(o) : o.lowest.balance), onClick: toOutlook },
    { id: 'checking', label: t('In checking now'), value: o.balance, format: dollars, sub: o.pending > 0 ? t('{amount} pending taken off', { amount: cents(o.pending) }) : t('nothing pending'), href: '#transactions' },
    { id: 'spent', label: t('Spent of {amount}', { amount: money(s.budget) }), value: s.spent, format: money, sub: paceWords(true), href: '#dashboard/spent', cls: s.spent > s.budget ? 'bad' : '' },
    { id: 'networth', label: t('Net worth'), value: s.netWorth, format: money, sub: t('{amount} this month', { amount: signedWhole(s.netWorthChange) }), href: '#dashboard/networth' },
  ] : [
    { id: 'spent', label: s.isCurrent ? t('Spent of {amount}', { amount: money(s.budget) }) : t('Spent in {month}', { month: periodLong(month) }), value: s.spent, format: money, sub: paceWords(s.isCurrent), href: '#dashboard/spent', cls: s.spent > s.budget ? 'bad' : '' },
    { id: 'income', label: t('Income'), value: s.income, format: money, sub: periodLong(month), href: '#dashboard/income' },
    { id: 'saved', label: saved >= 0 ? t('Saved') : t('Overspent'), value: Math.abs(saved), format: money, sub: s.income > 0 ? t('{n}% of income', { n: Math.round((saved / s.income) * 100) }) : t('No income yet'), href: '#dashboard/saved' },
    { id: 'networth', label: t('Net worth'), value: s.netWorth, format: money, sub: t('{amount} this month', { amount: signedWhole(s.netWorthChange) }), href: '#dashboard/networth' },
  ];
  const lead = figures.find((f) => f.id === layout.hero) || figures[0];
  const beside = figures.filter((f) => f !== lead).slice(0, 3);

  // The short points that can stand in for the written recap.
  const overCount = s.categories.filter((c: any) => c.budget > 0 && c.spent > c.budget).length;
  const dueSoon = live && o.nextPayday ? o.events.filter((e: any) => e.amount < 0 && e.date < o.nextPayday.date) : [];
  // "bills" only when every row is one; with a card payment or a transfer to savings among them, "payments".
  const dueTotal = money(Math.abs(dueSoon.reduce((n: number, e: any) => n + e.amount, 0)));
  const dueBy = dueSoon.length ? dayShort(dueSoon[dueSoon.length - 1].date) : '';
  const dueWords = dueSoon.every((e: any) => e.kind === 'bill')
    ? plural(dueSoon.length, '{n} bill · {amount} by {day}', '{n} bills · {amount} by {day}', { amount: dueTotal, day: dueBy })
    : plural(dueSoon.length, '{n} payment · {amount} by {day}', '{n} payments · {amount} by {day}', { amount: dueTotal, day: dueBy });
  const overWords = plural(overCount, '▲ {n} category over', '▲ {n} categories over');
  // The classic arrangement keeps the written recap it always had unless the person chooses otherwise.
  const recapForm = layout.recap || (layout.base === 'classic' || cfo?.ready ? 'written' : 'chips');

  // The outlook leads the page (and carries the big figure itself) when neither the big-figure block nor
  // the three classic tiles is there to say it.
  const leadOutlook = live && !heroOn && !isOn('glance') && isOn('outlook');
  const chipRow = (
    <section className="recap-chips" aria-label={t('In short')}>
      <span className={`chip ${under ? 'good' : 'over'}`}>{under ? '▼' : '▲'} {paceWords(s.isCurrent)}</span>
      {overCount > 0 && <a className="chip over" href="#budgets">{overWords}</a>}
      {dueSoon.length > 0 && <span className="chip">{dueWords}</span>}
      {live && o.nextPayday && o.typicalSpendPerDay > 0 && o.daysToPayday > 0 && <span className={`chip ${tone(o.afterTypicalSpending)}`} title={t('What your usual day-to-day spending would leave by payday')}>≈ {t('{amount} after everyday spending', { amount: `${o.afterTypicalSpending < 0 ? '-' : ''}${money(Math.abs(o.afterTypicalSpending))}` })}</span>}
      {recapForm !== 'written' && <button type="button" className="chip more" aria-expanded={fullRecap} onClick={() => setFullRecap(!fullRecap)}>{fullRecap ? t('Hide the recap') : t('Full recap ›')}</button>}
    </section>
  );
  const smallFigures = figures.filter((f) => !(leadOutlook && f.id === 'payday')).slice(0, 3);

  const blocks: Record<string, () => React.ReactNode> = {
    figures: () => (
      <section className="fig-row" aria-label={t('Other figures')}>
        {smallFigures.map((f) => (
          <a key={f.id} className="hero-small" href={f.href} onClick={f.onClick}>
            <div className="label">{f.label}</div>
            <div className={`value ${f.cls || ''}`}><Roll value={f.value} format={f.format} /></div>
            <div className="sub">{f.sub}</div>
          </a>
        ))}
      </section>
    ),
    hero: () => (
      <section className="dash-hero" aria-label={t('At a glance')}>
        <a className="hero-main" href={lead.href} onClick={lead.onClick}>
          <div className="label">{lead.label}</div>
          <div className={`hero-figure ${lead.cls || ''}`}><Roll value={lead.value} format={lead.format} intro /></div>
          <div className="sub">{lead.sub}</div>
        </a>
        <div className="hero-side">
          {beside.map((f) => (
            <a key={f.id} className="hero-small" href={f.href} onClick={f.onClick}>
              <div className="label">{f.label}</div>
              <div className={`value ${f.cls || ''}`}><Roll value={f.value} format={f.format} /></div>
            </a>
          ))}
        </div>
      </section>
    ),
    glance: () => live && (
      <section className="strip" aria-label={t('At a glance')}>
        <a className="strip-tile" href="#dashboard" onClick={toOutlook}>
          <div className="label">{o.nextPayday ? t('Left before payday, {day}', { day: dayShort(o.nextPayday.date) }) : t('Lowest projected balance through {day}', { day: dayShort(o.horizon) })}</div>
          <div className={`value ${tone(o.nextPayday ? paydayLow(o) : o.lowest.balance)}`}><Roll value={o.nextPayday ? o.beforePayday : o.lowest.balance} format={dollars} intro /></div>
          <div className="sub">{o.nextPayday ? t('after the bills due before then') : o.lowest.date === o.today ? t('no bills ahead to bring it lower') : t('on {day}, after the bills due by then', { day: dayShort(o.lowest.date) })}</div>
        </a>
        <a className="strip-tile" href="#transactions">
          <div className="label">{t('In checking now')}</div>
          <div className="value"><Roll value={o.balance} format={dollars} intro /></div>
          <div className="sub">{o.pending > 0 ? t('{amount} pending taken off', { amount: cents(o.pending) }) : t('nothing pending')}</div>
          {bankRead(o) && <div className="sub">{t('Last update: {when}', { when: bankRead(o) })}</div>}
          {nextRead(o) && <div className="sub">{t('Next update: {when}', { when: nextRead(o) })}</div>}
        </a>
        <a className="strip-tile" href="#dashboard/spent">
          <div className="label">{t('Spent of {amount}', { amount: money(s.budget) })}</div>
          <div className={`value ${s.spent > s.budget ? 'over' : ''}`}><Roll value={s.spent} format={money} intro /></div>
          <div className="track"><div className={s.spent > s.budget ? 'fill over' : 'fill'} style={{ width: `${Math.min(100, (s.spent / (s.budget || 1)) * 100)}%` }} /></div>
        </a>
      </section>
    ),
    recap: () => recapForm === 'written' ? <Recap month={month} /> : leadOutlook ? null : (
      <>
        <section className="recap-chips" aria-label={t('Recap')}>
          <span className={`chip ${under ? 'good' : 'over'}`}>{under ? '▼' : '▲'} {paceWords(s.isCurrent)}</span>
          {overCount > 0 && <a className="chip over" href="#budgets">{overWords}</a>}
          {dueSoon.length > 0 && <a className="chip" href="#dashboard" onClick={toOutlook}>{dueWords}</a>}
          <button type="button" className="chip more" aria-expanded={fullRecap} onClick={() => setFullRecap(!fullRecap)}>{fullRecap ? t('Hide the recap') : t('Full recap ›')}</button>
        </section>
        {fullRecap && <Recap month={month} />}
      </>
    ),
    needs: () => {
      const list = flexible.filter((c: any) => c.budget > 0 && c.spent / c.budget >= 0.85).slice(0, 4);
      const used = s.budget > 0 ? Math.round((s.spent / s.budget) * 100) : 0;
      return (
        <section className="card needs">
          <div className="card-head"><h2>{t('Needs a look')}</h2><a href="#budgets">{t('All budgets')}</a></div>
          {ccSoon?.first && <CreditSoon soon={ccSoon} onQuiet={ccReload} />}
          {list.length === 0 && <p className="sub first">{ccSoon?.first ? t('Every category is under 85% of its budget.') : t('Nothing does: every category is under 85% of its budget.')}</p>}
          {list.map((c: any) => {
            const over = c.spent > c.budget;
            return (
              <a key={c.id} className="row needs-row" href="#budgets">
                <CatIcon icon={c.icon} />
                <span className="grow">{c.name}</span>
                <span className={`num ${over ? 'over' : ''}`}>{over ? t('{amount} over ▲', { amount: money(c.spent - c.budget) }) : t('{amount} left', { amount: money(c.budget - c.spent) })}</span>
              </a>
            );
          })}
          <div className="track" role="img" aria-label={t("{n}% of the month's budget used", { n: used })}><div className={s.spent > s.budget ? 'fill over' : 'fill'} style={{ width: `${Math.min(100, used)}%` }} /></div>
          <p className="sub">{t("{n}% of the month's budget used", { n: used })}</p>
        </section>
      );
    },
    totals: () => (
      <section className="tiles">
        <a className="tile" href="#dashboard/networth">
          <div className="label">{t('Net worth')}</div>
          <div className="value"><Roll value={s.netWorth} format={money} /></div>
          <div className={s.netWorthChange >= 0 ? 'good' : 'bad'}>{t('{amount} this month', { amount: signedWhole(s.netWorthChange) })}</div>
        </a>
        <a className="tile" href="#dashboard/spent">
          <div className="label">{t('Spent')}</div>
          <div className="value"><Roll value={s.spent} format={money} /></div>
          <div className="sub">{t('{n}% of {amount}', { n: Math.round((s.spent / (s.budget || 1)) * 100), amount: money(s.budget) })}</div>
        </a>
        <a className="tile" href="#dashboard/income">
          <div className="label">{t('Income')}</div>
          <div className="value"><Roll value={s.income} format={money} /></div>
          <div className="sub">{periodLong(month)}</div>
        </a>
        <a className="tile" href="#dashboard/saved">
          <div className="label">{saved >= 0 ? t('Saved') : t('Overspent')}</div>
          <div className="value"><Roll value={Math.abs(saved)} format={money} /></div>
          <div className={saved >= 0 ? 'good' : 'bad'}>{s.income > 0 ? t('{n}% of income', { n: Math.round((saved / s.income) * 100) }) : t('No income yet')}</div>
        </a>
      </section>
    ),
    pace: () => (
      <section className="card">
        {heroOn || isOn('figures') ? (
          // With the big figure above, the spent figure isn't said again here.
          <div className="card-head"><h2>{s.isCurrent ? t('Spending this month') : t('Spending in {month}', { month: periodLong(month) })}</h2><div className="legend"><span><i style={{ background: 'var(--accent)' }} />{t('Spending')}</span><span><i className="dash" />{t('Budget pace')}</span><a href="#dashboard/spent">{t('Details')}</a></div></div>
        ) : (
        <div className="pace-head">
          <div>
            <div className="label">{s.isCurrent ? t('Spent so far this month') : t('Spent in {month}', { month: periodLong(month) })}</div>
            <div className="hero"><Roll value={s.spent} format={money} /></div>
            <div className="sub">
              {t('of {amount} budget', { amount: money(s.budget) })} ·{' '}
              <span className={under ? 'good' : 'over'}>
                {paceWords(s.isCurrent)}
              </span>
            </div>
          </div>
          <div className="legend">
            <span><i style={{ background: 'var(--accent)' }} />{t('Spending')}</span>
            <span><i className="dash" />{t('Budget pace')}</span>
          </div>
        </div>
        )}
        <div className="chart pace-chart">
          <div className="pace-fill">
          <ResponsiveContainer>
            <ComposedChart data={s.daily} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="paceFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.38} />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--grid)" />
              <XAxis dataKey="day" ticks={ticks} tickLine={false} axisLine={{ stroke: 'var(--axis)' }} tick={{ fill: 'var(--ink3)', fontSize: 12 }} tickFormatter={(d) => (s.daily[d - 1]?.date ? dayShort(s.daily[d - 1].date) : `${monthShort(month)} ${d}`)} />
              <YAxis width={44} tickLine={false} axisLine={false} tick={{ fill: 'var(--ink3)', fontSize: 12 }} tickFormatter={compact} tickCount={4} />
              <Tooltip content={<Tip title={(d: number) => (s.daily[d - 1]?.date ? dayShort(s.daily[d - 1].date) : `${monthShort(month)} ${d}`)} />} cursor={{ stroke: 'var(--axis)' }} />
              <Line name={t('Budget pace')} dataKey="pace" stroke="var(--ink3)" strokeWidth={2} strokeDasharray="5 5" dot={false} activeDot={false} isAnimationActive={animate} animationDuration={700} />
              <Area name={t('Spent')} dataKey="spent" stroke="var(--accent)" strokeWidth={2.5} fill="url(#paceFill)" fillOpacity={1} dot={false} activeDot={{ r: 4, stroke: 'var(--panel)', strokeWidth: 2 }} isAnimationActive={animate} animationDuration={900} animationEasing="ease-out" />
              {s.isCurrent && today && <ReferenceDot x={today.day} y={today.spent} r={5} fill="var(--accent)" stroke="var(--panel)" strokeWidth={2} />}
            </ComposedChart>
          </ResponsiveContainer>
          </div>
        </div>
      </section>
    ),
    cashflow: () => (
      <section className="card">
        <div className="card-head">
          <h2>{t('Cash flow')}</h2>
          <div className="legend">
            <span><i style={{ background: 'var(--accent)' }} />{t('Income')}</span>
            <span><i style={{ background: 'var(--series2)' }} />{t('Spending')}</span>
          </div>
        </div>
        <div className="chart" style={{ height: 200 }}>
          <ResponsiveContainer>
            <BarChart data={s.cashflow} margin={{ top: 10, right: 0, left: 0, bottom: 0 }} barGap={3}>
              <defs>
                <linearGradient id="barIn" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--accent)" stopOpacity={1} /><stop offset="100%" stopColor="var(--accent)" stopOpacity={0.45} /></linearGradient>
                <linearGradient id="barOut" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--series2)" stopOpacity={1} /><stop offset="100%" stopColor="var(--series2)" stopOpacity={0.45} /></linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--grid)" />
              <XAxis dataKey="month" tickLine={false} axisLine={{ stroke: 'var(--axis)' }} tick={{ fill: 'var(--ink3)', fontSize: 12 }} tickFormatter={monthShort} />
              <YAxis width={44} tickLine={false} axisLine={false} tick={{ fill: 'var(--ink3)', fontSize: 12 }} tickFormatter={compact} tickCount={4} />
              <Tooltip content={<Tip title={periodLong} />} cursor={{ fill: 'var(--hover)' }} />
              <Bar name={t('Income')} dataKey="income" fill="url(#barIn)" radius={[4, 4, 0, 0]} maxBarSize={16} isAnimationActive={animate} animationDuration={700} />
              <Bar name={t('Spending')} dataKey="spending" fill="url(#barOut)" radius={[4, 4, 0, 0]} maxBarSize={16} isAnimationActive={animate} animationDuration={700} animationBegin={150} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
    ),
    recent: () => (
      <section className="card">
        <div className="card-head"><h2>{t('Recent')}</h2><a href="#transactions">{t('See all')}</a></div>
        {s.recent.length === 0 && <Empty action={{ label: t('Add a purchase'), run: () => openIn('add') }}>{t('Your latest purchases show up here.')}</Empty>}
        {s.recent.map((x: any) => (
          <div key={x.id} className="row">
            <Logo edit name={x.merchant} fallback={x.icon} />
            <span className="grow">{x.merchant}<small>{dayShort(x.date)} · {x.category}</small></span>
            <TxAmount amount={x.amount} />
          </div>
        ))}
      </section>
    ),
    budgets: () => (
      <section className="card">
        <div className="card-head"><h2>{t('Budgets')}</h2><a href="#budgets">{t('See all')}</a></div>
        {top.map((c: any) => (
          <Meter key={c.id} id={c.id} icon={c.icon} name={c.name} spent={c.spent} budget={c.budget} />
        ))}
      </section>
    ),
    goals: () => <GoalsMini />,
    classes: () => <VipkidGoal />,
    outlook: () => <><Outlook o={o} reload={reloadOutlook} plain={heroOn && live} lead={leadOutlook} chips={chipRow} />{leadOutlook && fullRecap && recapForm !== 'written' && <Recap month={month} />}</>,
  };

  return (
    <div className="dash2">
      {cheer === month && <div className="cheer" role="status">🎉 {t('{month} finished {amount} under budget.', { month: periodLong(month), amount: money(s.budget - s.spent) })}</div>}
      <div className="dash-grid">
        {layout.mods.filter((m) => m.on && (!brief || FIRST.includes(m.id))).map((m) => {
          const body = blocks[m.id]?.();
          return body ? <div key={m.id} className="dash-mod" data-mod={m.id} data-tall={m.tall && m.w < 12 ? '' : undefined} style={{ '--span': m.w } as React.CSSProperties}>{body}</div> : null;
        })}
      </div>
      {!layout.mods.some((m) => m.on) && <Empty icon="🏠">{t('Everything on this page is hidden. "Customize this page" below brings blocks back.')}</Empty>}
      {briefable && <p className="dash-more"><button onClick={flipMore}>{more ? t('Show less') : t('Show more')}</button>{!more && <small>{t('The recap, month totals, charts, budgets and goals')}</small>}</p>}
      {!brief && <Customize layout={layout} onChange={setLayout} phone={phone} />}
    </div>
  );
}
