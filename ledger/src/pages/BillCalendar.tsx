// The Recurring page's calendar view (2026-11-27): a month with each bill on its day and paydays marked,
// so a crowded week shows at a glance. Each day shows what goes out that day; choosing a day lists its
// bills underneath, which is how it stays usable at a phone's width. It reads only.
import { useState } from 'react';
import { notePay } from '../PayAsk';
import { cents, compact, dayShort, money, monthLong, transferWords, useData } from '../lib';
import { Logo, MoneyInput, Tuck } from '../ui';
import { BillChange, ChangedTag, type BillTarget } from './BillChange';
import { t, plural, locale, deviceLocale } from '../i18n';
import { tn } from '../tNodes';

// A short balance for a day's box, with the minus sign ahead of the currency sign.
const short = (n: number) => (n < 0 ? '-' : '') + compact(Math.abs(n));
// Sunday first, in the chosen language (2023-01-01 was a Sunday); in English Sun to Sat as before.
const DAYS = Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'short' }));
const shift = (month: string, by: number) => { const [y, m] = month.split('-').map(Number); const d = new Date(y, m - 1 + by, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

// `addForm` draws the page's own "Add a bill" form for a chosen day, so a bill can be added right here.
export function BillCalendar({ addForm }: { addForm?: (date: string, close: () => void, done: () => void) => React.ReactNode }) {
  const [month, setMonth] = useState(thisMonth());
  const { data: c, reload } = useData<any>(`/api/bills/calendar?month=${month}`);
  const [picked, setPicked] = useState('');
  // The day a bill is being added on, if any.
  const [adding, setAdding] = useState('');
  const [target, setTarget] = useState<BillTarget | null>(null);
  // The projected checking balance (server/billcalendar.js). Two things can be laid over it, on this device
  // only and never saved: a usual day's spending for each day ahead, and a purchase being tried out.
  const [spend, setSpend] = useState(() => { try { return localStorage.getItem('ledger-cal-spend') === '1'; } catch { return false; } });
  const [testing, setTesting] = useState(false);
  const [buy, setBuy] = useState({ amount: '', date: '' });
  if (!c) return <p className="sub first">{t('Laying out the month…')}</p>;
  const p = c.proj;
  const buyAmount = testing ? Math.max(0, Number(buy.amount) || 0) : 0;
  const buyDate = buy.date || p?.from || '';
  const dayNo = (date: string) => Math.round((new Date(`${date}T12:00:00`).getTime() - new Date(`${p.from}T12:00:00`).getTime()) / 86400000);
  // A day's balance with whatever is laid over it.
  const shown = (date: string, balance: number, withBuy = true) => balance - (spend ? p.perDay * dayNo(date) : 0) - (withBuy && buyAmount > 0 && date >= buyDate ? buyAmount : 0);
  const lowestOf = (withBuy: boolean) => (p?.series || []).reduce((low: any, s: any) => { const b = shown(s.date, s.balance, withBuy); return !low || b < low.balance ? { date: s.date, balance: b } : low; }, null);
  const low = p ? lowestOf(true) : null, lowPlain = p ? lowestOf(false) : null;
  const tone = (b: number) => (b < 0 ? ' neg' : b < p.low ? ' low' : '');
  // The day shown underneath: the one chosen, else today if it is in this month, else the first day with a bill.
  const chosen = c.days.find((d: any) => d.date === picked) || c.days.find((d: any) => d.date === c.today) || c.days.find((d: any) => d.bills.length) || c.days[0];
  const long = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(deviceLocale(), { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <div className="bill-cal" data-go="bill-calendar">
      {target && <BillChange target={target} onClose={() => setTarget(null)} onDone={reload} />}
      <div className="bill-cal-head">
        <button type="button" aria-label={t('The month before')} onClick={() => { setMonth(shift(month, -1)); setPicked(''); }}>‹</button>
        <b>{monthLong(month)}</b>
        <button type="button" aria-label={t('The month after')} onClick={() => { setMonth(shift(month, 1)); setPicked(''); }}>›</button>
        {month !== thisMonth() && <button type="button" className="link" onClick={() => { setMonth(thisMonth()); setPicked(''); }}>{t('This month')}</button>}
        <span className="grow" />
        <small>{plural(c.count, '{n} bill, {amount}', '{n} bills, {amount}', { amount: money(c.total) })}</small>
      </div>
      <div className="bill-cal-grid" role="grid" aria-label={t('Bills in {month}', { month: monthLong(month) })}>
        {DAYS.map((d) => <span key={d} className="bill-cal-dow" role="columnheader">{d}</span>)}
        {Array.from({ length: c.startsOn }, (_, i) => <span key={`b${i}`} className="bill-cal-blank" />)}
        {c.days.map((d: any) => (
          <button key={d.date} type="button" role="gridcell"
            className={`bill-cal-day${d.date === c.today ? ' today' : ''}${d.date === chosen?.date ? ' on' : ''}${d.bills.length ? ' has' : ''}${d.date < c.today ? ' past' : ''}`}
            aria-label={`${long(d.date)}: ${d.bills.length ? plural(d.bills.length, '{n} bill, {amount}', '{n} bills, {amount}', { amount: cents(d.total) }) : t('no bills')}${d.pay.length ? t(', payday ({names})', { names: d.pay.join(', ') }) : ''}`}
            onClick={() => { setPicked(d.date); if (adding && adding !== d.date) setAdding(''); }}>
            <span className="bill-cal-num">{Number(d.date.slice(8))}{d.pay.length > 0 && <i className="bill-cal-pay" title={t('Payday: {names}', { names: d.pay.join(', ') })} />}</span>
            {d.bills.length > 0 && <span className="bill-cal-amt">{d.total >= 1000 ? compact(d.total) : money(d.total)}</span>}
            {p && d.balance != null && <span className={`bill-cal-bal${tone(shown(d.date, d.balance))}${low?.date === d.date ? ' lowest' : ''}`} title={t('Projected checking at the end of this day')}>{short(shown(d.date, d.balance))}</span>}
            {d.bills.length > 0 && <span className="bill-cal-names">{d.bills.slice(0, 2).map((b: any) => b.name).join(', ')}{d.bills.length > 2 ? ` +${d.bills.length - 2}` : ''}</span>}
          </button>
        ))}
      </div>
      <p className="sub bill-cal-key"><span className="bill-cal-key-item"><i className="bill-cal-pay" /> {t('Payday')}</span>{addForm ? <span className="bill-cal-key-item">{t('Choose a day to see it, or to add a bill on it.')}</span> : null}</p>
      {p && low && (
        <div className="bill-cal-proj" data-go="cal-balance">
          <Tuck q={t('What the small figure on each day is')}><b className="bill-cal-bal-key">$</b> {tn(t('The small figure on each day ahead is your {bold} at the end of that day, from the bills, card payments and paychecks Ledger knows about.'), { bold: <b>{t('projected checking balance')}</b> })} {tn(low.balance < 0 ? t('Lowest through {until}: {low} on {day}, which is below zero.') : low.balance < p.low ? t('Lowest through {until}: {low} on {day}, which is under your {line} low-balance line.') : t('Lowest through {until}: {low} on {day}.'), { until: dayShort(p.until), low: <b className={tone(low.balance).trim()}>{money(low.balance)}</b>, day: dayShort(low.date), line: money(p.low) })}{!spend && ` ${t('Everyday spending such as groceries is not in it.')}`}</Tuck>
          {p.perDay > 0 && <label className="check"><input type="checkbox" checked={spend} onChange={(e) => { setSpend(e.target.checked); try { localStorage.setItem('ledger-cal-spend', e.target.checked ? '1' : '0'); } catch { /* private window */ } }} /> {t('Take off my usual everyday spending, about {amount} a day', { amount: money(p.perDay) })}</label>}
          {!testing
            ? <div className="add-actions"><button type="button" data-go="cal-test" onClick={() => { setTesting(true); setBuy({ amount: '', date: chosen && chosen.date >= p.from && chosen.date <= p.until ? chosen.date : p.from }); }}>{t('Test a purchase')}</button></div>
            : (
              <div className="bill-cal-test">
                <b>{t('Test a purchase')}</b>
                <div className="add-grid">
                  <label className="field"><span>{t('How much')}</span><MoneyInput value={buy.amount} placeholder="0.00" onChange={(v) => setBuy({ ...buy, amount: v })} /></label>
                  <label className="field"><span>{t('On what day')}</span><input type="date" value={buyDate} min={p.from} max={p.until} onChange={(e) => setBuy({ ...buy, date: e.target.value && e.target.value >= p.from && e.target.value <= p.until ? e.target.value : buyDate })} /></label>
                </div>
                {buyAmount > 0 && lowPlain && (
                  <p className="sub" role="status">{tn(t('Paid from checking on {day}, {amount} would leave your lowest day at {low} on {lowDay} (it is {plain} on {plainDay} without it).'), { day: dayShort(buyDate), amount: money(buyAmount), low: <b className={tone(low.balance).trim()}>{money(low.balance)}</b>, lowDay: dayShort(low.date), plain: money(lowPlain.balance), plainDay: dayShort(lowPlain.date) })} {low.balance < 0 ? t('That takes checking below zero.') : low.balance < p.low ? t('That stays above zero but under your {line} low-balance line.', { line: money(p.low) }) : t('That stays above your {line} low-balance line.', { line: money(p.low) })} {t('The calendar above shows it with the purchase.')}</p>
                )}
                <small>{t('Nothing is saved or added: this only shows what the days ahead would look like. It runs through {day}.', { day: dayShort(p.until) })}</small>
                <div className="add-actions"><button type="button" onClick={() => { setTesting(false); setBuy({ amount: '', date: '' }); }}>{t('Done testing')}</button></div>
              </div>
            )}
        </div>
      )}
      {chosen && (
        <div className="bill-cal-list">
          <h3>{long(chosen.date)}</h3>
          {p && chosen.balance != null && <p className="sub">{t('Projected checking at the end of this day:')} <b className={tone(shown(chosen.date, chosen.balance)).trim()}>{money(shown(chosen.date, chosen.balance))}</b></p>}
          {(chosen.extra || []).map((e: any, i: number) => (
            <div key={`x${i}`} className="row">
              <Logo name={e.name} fallback={e.kind === 'pay' ? '💵' : e.kind === 'transfer' ? '🐷' : '💳'} />
              <span className="grow">{e.name}<small>{e.kind === 'typed' ? t('Added by you') : e.kind === 'pay' ? (e.aside ? t('Pay kept for taxes, so not counted') : t('Money in')) : t('{what}, from checking', { what: `${transferWords(e.to)[0].toUpperCase()}${transferWords(e.to).slice(1)}` })}</small></span>
              <span className={`num${e.amount > 0 ? ' good' : ''}`}>{e.estimate ? '~' : ''}{e.amount > 0 ? '+' : ''}{cents(e.amount)}</span>
              {e.key && !e.aside && <button type="button" className="link bill-cal-change" aria-label={t('Change {name}', { name: e.name })} onClick={() => setTarget({ kind: e.kind, name: e.name, key: e.key, date: chosen.date, amount: Math.abs(e.amount), moved: !!e.movedFrom, estimate: !!e.estimate })}>{t('Change')}</button>}
            </div>
          ))}
          {chosen.pay.length > 0 && <p className="sub good">{t('Payday: {names}', { names: chosen.pay.join(', ') })}</p>}
          {chosen.bills.length === 0 && !(chosen.extra || []).length && adding !== chosen.date && <p className="sub">{t('Nothing is due this day.')}</p>}
          {chosen.bills.map((b: any, i: number) => (
            <div key={i} className="row">
              <Logo name={b.name} fallback={b.icon || '🔁'} />
              <span className="grow">{b.name}{(b.movedFrom || b.set) && <ChangedTag moved={!!b.movedFrom} set={!!b.set} amount={b.amount} from={b.movedFrom} />}{b.pay_url && <small><a className="link" href={b.pay_url} target="_blank" rel="noopener noreferrer" onClick={() => notePay(b.name, b.amount, b.pay_from)}>{t('Pay it')} ↗</a></small>}</span>
              <span className="num">{b.estimate ? '~' : ''}{cents(b.amount)}</span>
              <button type="button" className="link bill-cal-change" aria-label={t('Change {name}', { name: b.name })} onClick={() => setTarget({ kind: 'bill', name: b.name, key: b.key, date: chosen.date, amount: b.amount, usual: b.usual, moved: !!b.movedFrom, set: !!b.set, estimate: !!b.estimate, source: b.source, id: b.id, seasonal: !!b.seasonal, rhythm: !!b.rhythm, day: b.day })}>{t('Change')}</button>
            </div>
          ))}
          {addForm && (adding === chosen.date
            ? addForm(chosen.date, () => setAdding(''), () => { setAdding(''); reload(); })
            : <div className="add-actions"><button type="button" data-go="bill-cal-add" onClick={() => setAdding(chosen.date)}>{t('Add a bill on this day')}</button></div>)}
        </div>
      )}
    </div>
  );
}
