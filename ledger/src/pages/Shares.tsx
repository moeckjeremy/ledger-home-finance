import { Tuck } from '../ui';
// Each kind of spending as a share of the month's income, several months side by side (known as
// "vertical analysis"). Reading down a column shows where each
// dollar that came in went; reading across a row shows how that share moves from month to month.
// It gives figures only and never says what a share ought to be.
import { useState } from 'react';
import { money, monthShort, useData } from '../lib';
import { CatIcon } from '../icons';
import { t } from '../i18n';
import { rich } from './TaxMore';

type Row = { id: number; name: string; icon: string; color: string; fixed: boolean; amounts: Record<string, number>; total: number };
type Data = { months: string[]; current: string; income: Record<string, number>; rows: Row[] };

const narrow = () => typeof matchMedia !== 'undefined' && matchMedia('(max-width: 760px)').matches;
const pct = (v: number | null) => (v == null ? '–' : Math.abs(v) < 0.05 ? '0%' : `${Math.abs(v) < 9.95 ? v.toFixed(1) : Math.round(v)}%`);

export function SharesCard({ who }: { who: string }) {
  const { data } = useData<Data>(`/api/reports/shares${who ? `?who=${who}` : ''}`);
  const [of, setOf] = useState<'income' | 'spending'>('income');
  if (!data || data.rows.length === 0 || data.months.length === 0) return null;
  // A phone has room for three months beside the names.
  const months = data.months.slice(narrow() ? -3 : -6);
  const out: Record<string, number> = {};
  for (const m of months) out[m] = data.rows.reduce((a, r) => a + (r.amounts[m] || 0), 0);
  const base = (m: string) => (of === 'income' ? data.income[m] || 0 : out[m]);
  const share = (amount: number, m: string) => (base(m) > 0 ? (amount / base(m)) * 100 : null);
  // A share well above or below this row's own average across the months shown is marked, so a month that
  // stands out can be seen without reading every figure.
  const marks = (get: (m: string) => number) => {
    const vals = months.map((m) => share(get(m), m)), known = vals.filter((v): v is number => v != null);
    const avg = known.length ? known.reduce((a, v) => a + v, 0) / known.length : 0;
    return vals.map((v) => (v == null || known.length < 3 ? '' : v > avg + 3 ? ' up' : v < avg - 3 ? ' down' : ''));
  };
  const line = (key: string, label: React.ReactNode, get: (m: string) => number, cls = '') => {
    const mk = marks(get);
    return (
      <tr key={key} className={cls}>
        <th scope="row">{label}</th>
        {months.map((m, i) => <td key={m} className={`num${mk[i]}`} title={money(get(m))}>{pct(share(get(m), m))}</td>)}
      </tr>
    );
  };
  const sum = (rows: Row[]) => (m: string) => rows.reduce((a, r) => a + (r.amounts[m] || 0), 0);
  const fixed = data.rows.filter((r) => r.fixed), flex = data.rows.filter((r) => !r.fixed);
  const name = (r: Row) => <span className="shares-name"><span className="shares-icon"><CatIcon icon={r.icon} /></span>{r.name}</span>;
  const noIncome = of === 'income' && months.some((m) => !(data.income[m] > 0));
  return (
    <section className="card shares" data-go="shares">
      <div className="card-head">
        <h2>{t('Where each dollar goes')}</h2>
        <div className="seg" role="group" aria-label={t('What each figure is a share of')}>
          <button type="button" className={of === 'income' ? 'on' : ''} onClick={() => setOf('income')}>{t('Of income')}</button>
          <button type="button" className={of === 'spending' ? 'on' : ''} onClick={() => setOf('spending')}>{t('Of spending')}</button>
        </div>
      </div>
      <Tuck q={t('How to read this')}>{of === 'income' ? t("Each kind of spending as a share of that month's income. Read down a month to see where each dollar that came in went; read across to see how a share moves.") : t('Each kind of spending as a share of everything spent that month.')} {rich(t("A figure well above a row's usual share is marked {up}, well below {down}."), { up: <b className="up">▲</b>, down: <b className="down">▼</b> })}</Tuck>
      <div className="shares-wrap">
        <table className="shares-table">
          <thead>
            <tr><th />{months.map((m) => <th key={m} scope="col" className="num">{monthShort(m)}{m === data.current && <small>{t('so far')}</small>}</th>)}</tr>
          </thead>
          <tbody>
            {fixed.length > 0 && line('fixed', t('Fixed bills'), sum(fixed), 'group')}
            {fixed.map((r) => line(`c${r.id}`, name(r), (m) => r.amounts[m] || 0))}
            {flex.length > 0 && line('flex', fixed.length ? t('Everything else') : t('Spending'), sum(flex), 'group')}
            {flex.map((r) => line(`c${r.id}`, name(r), (m) => r.amounts[m] || 0))}
            {line('all', t('All spending'), (m) => out[m], 'total')}
            {of === 'income' && line('left', t('Left over'), (m) => (data.income[m] || 0) - out[m], 'total left')}
          </tbody>
          <tfoot>
            <tr><th scope="row">{of === 'income' ? t('Income') : t('Spent')}</th>{months.map((m) => <td key={m} className="num">{money(base(m))}</td>)}</tr>
          </tfoot>
        </table>
      </div>
      <small>{noIncome ? `${t('A month with no income recorded shows a dash.')} ` : ''}{t('On a computer, hover over a figure for its amount.')} {of === 'income' ? `${t('"Left over" is income less spending, and is below zero in a month when more went out than came in.')} ` : ''}{t('Transfers and anything left out of the budget are not counted.')}</small>
    </section>
  );
}
