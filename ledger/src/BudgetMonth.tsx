// "When your budget month starts" (server/period.js): the day of the month a household's budget resets.
// The 1st unless changed. Shown at the foot of the Budgets page and in Settings, "Budget month".
import { useState } from 'react';
import { Tuck, Swap } from './ui';
import { api, forgetLoaded, periodLong, setBudgetDay, useData } from './lib';
import { t, lang } from './i18n';

// English writes the day as an ordinal ("the 20th"); Spanish and French use the plain number ("el 20", "le 20").
const ord = (n: number) => (lang() !== 'en' ? String(n) : `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`);
export const budgetDayWords = (d: number) => (d === 1 ? t('the 1st, with the calendar') : t('the {day} of each month', { day: ord(d) }));

export function BudgetMonth() {
  const { data } = useData<{ day: number; month: string }>('/api/budget-month');
  const [day, setDay] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!data) return null;
  const chosen = day ?? data.day;
  const save = async () => {
    setBusy(true); setErr('');
    try {
      await api('/api/budget-month', { method: 'PUT', body: { day: chosen } });
      setBudgetDay(chosen);
      forgetLoaded();
      // Every month on screen was cut at the old day: the page is drawn again from scratch.
      location.reload();
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <section className="card" data-go="budget-month">
      <p className="sub first">{t('Choose the day your budget month starts, such as payday.')}</p>
      <Tuck q={t('How this works')}>{t('Budgets usually run with the calendar, from the 1st. If your money works around another day, such as payday on the 20th, your budget month runs from that day to the day before it in the next month.')}</Tuck>
      <label className="field" style={{ maxWidth: 320 }}><span>{t('My budget month starts on')}</span>
        <select value={chosen} disabled={busy} onChange={(e) => setDay(Number(e.target.value))}>
          {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d === 1 ? t('The 1st (the calendar month)') : t('The {day}', { day: ord(d) })}</option>)}
        </select>
      </label>
      <p className="sub">{data.day === 1 ? t('It follows the calendar now.') : (() => { const [a, b] = t('It starts on the {day} now: this month is {month}.', { day: ord(data.day) }).split('{month}'); return <>{a}<b>{periodLong(data.month)}</b>{b}</>; })()} {t('The day stops at the 28th so that every month has one.')}</p>
      {chosen !== data.day && (
        <>
          <Tuck q={t('What follows this day, and what stays on the calendar')}><b>{t('What changes:')}</b> {t("budgets, what's spent and left, the pace line, carry-over, planning the next month, reports by month, the recap, the summary email and budget alerts all follow the new day.")} {chosen === 1 ? t('A month is named for the month it starts in.') : t('A month is named for the month it starts in, so "November" would run from November {from} to December {to}.', { from: chosen, to: chosen - 1 })} <b>{t("What doesn't:")}</b> {t('taxes, the bills calendar, the checking forecast and net worth stay on real dates.')}</Tuck>
          <p className="sub">{t('Earlier months are cut again at the new day, so their totals will shift a little, and categories that carry over start carrying again from this month. Nothing is deleted, and you can change it back.')}</p>
          <div className="add-actions"><button className="primary" disabled={busy} onClick={save}><Swap>{busy ? t('Saving…') : chosen === 1 ? t('Go back to the calendar month') : t('Start my budget month on the {day}', { day: ord(chosen) })}</Swap></button><button disabled={busy} onClick={() => setDay(null)}>{t('Never mind')}</button></div>
        </>
      )}
      {err && <p className="error" role="alert">{err}</p>}
    </section>
  );
}
