import { CatIcon } from '../icons';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { cents, compact, dayShort, money, monthLong, periodLong, monthShort, useData } from '../lib';
import { Logo, TxAmount, reducedMotion, Tuck, Empty, openIn } from '../ui';
import { t, plural } from '../i18n';
import { withEl } from './Dashboard';

// The detail behind each dashboard tile, opened by clicking the tile.
export const INSIGHTS = ['networth', 'spent', 'income', 'saved'] as const;
export type InsightView = (typeof INSIGHTS)[number];

const GROUPS = [
  { title: t('Cash'), types: ['checking', 'savings'] },
  { title: t('Investments'), types: ['investment'] },
  { title: t('Home and property'), types: ['property'] },
  { title: t('Health savings'), types: ['hsa'] },
  { title: t('Credit cards'), types: ['credit'] },
  { title: t('Loans'), types: ['auto', 'loan', 'mortgage'] },
];

/** Less or more than by this point last month: four whole sentences, the difference drawn colored. */
function thanLast(less: boolean, sofar: boolean, month: string, last: string, el: React.ReactNode) {
  const s = sofar
    ? (less ? t('{diff} less than by this point in {month} ({last})', { month, last }) : t('{diff} more than by this point in {month} ({last})', { month, last }))
    : (less ? t('{diff} less than {month} ({last})', { month, last }) : t('{diff} more than {month} ({last})', { month, last }));
  return withEl(s, 'diff', el);
}

const change = (n: number) => `${n >= 0 ? '+' : '-'}${money(Math.abs(n))}`;

function Share({ part, whole, over }: { part: number; whole: number; over?: boolean }) {
  const pct = whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0;
  return <div className="track thin" aria-hidden="true"><div className={over ? 'fill over' : 'fill'} style={{ width: `${pct}%` }} /></div>;
}

function NetWorth({ d }: { d: any }) {
  const assets = d.accounts.filter((a: any) => a.balance > 0).reduce((s: number, a: any) => s + a.balance, 0);
  const debts = d.accounts.filter((a: any) => a.balance < 0).reduce((s: number, a: any) => s - a.balance, 0);
  const known = GROUPS.flatMap((g) => g.types);
  const groups = [...GROUPS, { title: t('Other'), types: [...new Set<string>(d.accounts.map((a: any) => a.type))].filter((x) => !known.includes(x)) }];
  return (
    <>
      <section className="card">
        <div className="pace-head">
          <div>
            <div className="label">{t('Net worth today')}</div>
            <div className="hero">{money(d.netWorth)}</div>
            <div className="sub">{t('What you own, {assets}, less what you owe, {debts}', { assets: money(assets), debts: money(debts) })}</div>
          </div>
        </div>
        <p className="fine">{t('Balances are as of the last bank sync. The Apple Card and anything else not on the bank feed only change when you update them.')}</p>
      </section>
      {groups.map((g) => {
        const rows = d.accounts.filter((a: any) => g.types.includes(a.type));
        if (!rows.length) return null;
        const total = rows.reduce((s: number, a: any) => s + a.balance, 0);
        return (
          <section className="card" key={g.title}>
            <div className="card-head"><h2>{g.title}</h2><b className="num">{money(total)}</b></div>
            {rows.map((a: any) => {
              const moved = a.first == null ? null : a.balance - a.first;
              return (
                <div className="row" key={a.id}>
                  <Logo edit as={`account ${a.id}`} also={[a.name, `${a.name} payment`]} name={`${a.institution || ''} ${a.name}`} fallback="🏦" />
                  <span className="grow">{a.name}
                    <small>{a.institution || t('Added by you')}{moved != null && Math.abs(moved) >= 0.01 ? <> · {withEl(t('{change} since {day}', { day: dayShort(a.since) }), 'change', <span className={moved >= 0 ? 'good' : 'bad'}>{change(moved)}</span>)}</> : ''}</small>
                  </span>
                  <span className="num">{cents(a.balance)}</span>
                </div>
              );
            })}
          </section>
        );
      })}
    </>
  );
}

function Spent({ d }: { d: any }) {
  const diff = d.spent - d.spentLast;
  const prevName = monthLong(d.prevMonth).split(' ')[0];
  return (
    <>
      <section className="card">
        <div className="label">{d.isCurrent ? t('Spent so far this month') : t('Spent in {month}', { month: periodLong(d.month) })}</div>
        <div className="hero">{money(d.spent)}</div>
        <div className="sub">
          {t('{n}% of the {amount} budget', { n: Math.round((d.spent / (d.budget || 1)) * 100), amount: money(d.budget) })} ·{' '}
          {thanLast(diff <= 0, d.isCurrent, prevName, money(d.spentLast), <span className={diff <= 0 ? 'good' : 'bad'}>{money(Math.abs(diff))}</span>)}
        </div>
        <Tuck q={t('What is counted')}>{t('Counts purchases in spending categories, on any account, on the day they were charged. Card payments and transfers between your accounts are left out so nothing is counted twice.')}</Tuck>
      </section>
      <section className="card">
        <div className="card-head"><h2>{t('By category')}</h2><a href="#budgets">{t('Budgets')}</a></div>
        {d.categories.map((c: any) => {
          const over = c.budget > 0 && c.spent > c.budget;
          const delta = c.spent - c.last;
          return (
            <div className="row" key={c.id}>
              <CatIcon icon={c.icon} edit={{ id: c.id, name: c.name }} />
              <span className="grow wrap">{c.name}
                <small>
                  {c.budget > 0 ? <span className={over ? 'over' : ''}>{over ? t('{amount} over of {budget}', { amount: money(c.spent - c.budget), budget: money(c.budget) }) : t('{amount} left of {budget}', { amount: money(c.budget - c.spent), budget: money(c.budget) })}</span> : t('No budget set')}
                  {Math.abs(delta) >= 1 ? <> · {delta > 0 ? t('{amount} more than {month}', { amount: money(Math.abs(delta)), month: prevName }) : t('{amount} less than {month}', { amount: money(Math.abs(delta)), month: prevName })}</> : null}
                </small>
                <Share part={c.spent} whole={c.budget || c.spent} over={over} />
              </span>
              <span className="num">{money(c.spent)}<small className="sub">{d.spent > 0 ? `${Math.round((c.spent / d.spent) * 100)}%` : ''}</small></span>
            </div>
          );
        })}
      </section>
      <div className="split two">
        <section className="card">
          <div className="card-head"><h2>{t('Where it went most')}</h2></div>
          {d.merchants.map((m: any) => (
            <div className="row" key={m.merchant}>
              <Logo edit name={m.merchant} fallback={m.icon} />
              <span className="grow">{m.merchant}<small>{plural(m.n, '{n} purchase', '{n} purchases')}</small></span>
              <span className="num">{cents(m.total)}</span>
            </div>
          ))}
        </section>
        <section className="card">
          <div className="card-head"><h2>{t('Largest purchases')}</h2><a href="#transactions">{t('All transactions')}</a></div>
          {d.largest.map((x: any) => (
            <div className="row" key={x.id}>
              <Logo edit name={x.merchant} fallback={x.icon} />
              <span className="grow">{x.merchant}<small>{dayShort(x.date)} · {x.category}{x.pending ? ' · ' + t('pending') : ''}{x.waiting ? ' · ' + t('waiting for the bank') : ''}</small></span>
              <span className="num">{cents(-x.amount)}</span>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

function Income({ d }: { d: any }) {
  const diff = d.income - d.incomeLast;
  const prevName = monthLong(d.prevMonth).split(' ')[0];
  return (
    <>
      <section className="card">
        <div className="label">{d.isCurrent ? t('Income so far this month') : t('Income in {month}', { month: periodLong(d.month) })}</div>
        <div className="hero">{money(d.income)}</div>
        <div className="sub">
          {thanLast(diff < 0, d.isCurrent, prevName, money(d.incomeLast), <span className={diff >= 0 ? 'good' : 'bad'}>{money(Math.abs(diff))}</span>)}
          {d.isCurrent ? <> · {t('{month} finished at {amount}', { month: prevName, amount: money(d.incomeLastFull) })}</> : null}
        </div>
        <p className="fine">{t("These are deposits as they reached the bank, so paychecks are after tax and deductions. Transfers between your own accounts aren't income.")}</p>
      </section>
      <section className="card">
        <div className="card-head"><h2>{t('By source')}</h2></div>
        {d.sources.length === 0 && <Empty icon="💵" action={{ label: t('Add a deposit'), run: () => openIn('deposit') }}>{t('Paychecks and other income for the month show up here.')}</Empty>}
        {d.sources.map((r: any) => (
          <div className="row" key={`${r.merchant}|${r.category}`}>
            <Logo edit name={r.merchant} fallback={r.icon} />
            <span className="grow wrap">{r.merchant}
              <small>{r.category} · {plural(r.n, '{n} deposit', '{n} deposits')}</small>
              <Share part={r.total} whole={d.income} />
            </span>
            <span className="num good">{cents(r.total)}<small className="sub">{d.income > 0 ? `${Math.round((r.total / d.income) * 100)}%` : ''}</small></span>
          </div>
        ))}
      </section>
      <section className="card">
        <div className="card-head"><h2>{t('Each deposit')}</h2></div>
        {d.deposits.map((x: any) => (
          <div className="row" key={x.id}>
            <Logo edit name={x.merchant} fallback={x.icon} />
            <span className="grow">{x.merchant}<small>{dayShort(x.date)} · {x.category} · {x.account}</small></span>
            <TxAmount amount={x.amount} />
          </div>
        ))}
      </section>
    </>
  );
}

function Saved({ d }: { d: any }) {
  const saved = d.income - d.spent;
  const history = d.cashflow.map((m: any) => ({ month: m.month, saved: Math.round(m.income - m.spending) }));
  const over = d.categories.filter((c: any) => c.budget > 0 && c.spent > c.budget).sort((a: any, b: any) => (b.spent - b.budget) - (a.spent - a.budget));
  return (
    <>
      <section className="card">
        <div className="label">{d.isCurrent
          ? (saved >= 0 ? t('Saved so far this month') : t('Overspent so far this month'))
          : (saved >= 0 ? t('Saved in {month}', { month: periodLong(d.month) }) : t('Overspent in {month}', { month: periodLong(d.month) }))}</div>
        <div className={`hero ${saved >= 0 ? '' : 'bad'}`}>{money(Math.abs(saved))}</div>
        <div className="sub">{d.income > 0 ? (saved >= 0 ? t('{n}% of income kept', { n: Math.abs(Math.round((saved / d.income) * 100)) }) : t('{n}% of income spent beyond what came in', { n: Math.abs(Math.round((saved / d.income) * 100)) })) : t('No income yet this month')}</div>
        {d.isCurrent && <p className="fine">{t('This is income received so far less spending so far, so it swings with the calendar: it looks worse just before a payday and better just after one.')}</p>}
      </section>
      <section className="card">
        <div className="card-head"><h2>{t('How it adds up')}</h2></div>
        <div className="row"><span className="grow">{t('Income')}<small>{t('Deposits received')}</small></span><a className="num good" href="#dashboard/income">+{cents(d.income)}</a></div>
        <div className="row"><span className="grow">{t('Bills')}<small>{t('Categories marked as fixed bills')}</small></span><span className="num">-{cents(d.fixedSpent)}</span></div>
        <div className="row"><span className="grow">{t('Everything else')}<small>{t('Groceries, eating out, shopping and the rest')}</small></span><a className="num" href="#dashboard/spent">-{cents(d.flexSpent)}</a></div>
        <div className="row total"><span className="grow">{saved >= 0 ? t('Saved') : t('Overspent')}</span><span className={`num ${saved >= 0 ? 'good' : 'bad'}`}>{cents(Math.abs(saved))}</span></div>
      </section>
      <section className="card">
        <div className="card-head"><h2>{t('Month by month')}</h2></div>
        <div className="chart" style={{ height: 220 }}>
          <ResponsiveContainer>
            <BarChart data={history} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--grid)" />
              <XAxis dataKey="month" tickLine={false} axisLine={{ stroke: 'var(--axis)' }} tick={{ fill: 'var(--ink3)', fontSize: 12 }} tickFormatter={monthShort} />
              <YAxis width={48} tickLine={false} axisLine={false} tick={{ fill: 'var(--ink3)', fontSize: 12 }} tickFormatter={compact} tickCount={5} />
              <Tooltip
                cursor={{ fill: 'var(--hover)' }}
                content={({ active, payload }: any) =>
                  active && payload?.length ? (
                    <div className="tip">
                      <div className="tip-title">{periodLong(payload[0].payload.month)}</div>
                      <div className="tip-row"><span>{payload[0].value >= 0 ? t('Saved') : t('Overspent')}</span><b>{money(Math.abs(payload[0].value))}</b></div>
                    </div>
                  ) : null
                }
              />
              <Bar dataKey="saved" radius={[4, 4, 0, 0]} isAnimationActive={!reducedMotion()} animationDuration={700}>
                {history.map((h: any) => <Cell key={h.month} fill={h.saved >= 0 ? 'var(--good)' : 'var(--bad)'} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
      <section className="card">
        <div className="card-head"><h2>{t('Categories over budget')}</h2><a href="#budgets">{t('Budgets')}</a></div>
        {over.length === 0 && <p className="sub first">{d.isCurrent ? t('Nothing is over its budget so far.') : t('Nothing is over its budget.')}</p>}
        {over.map((c: any) => (
          <div className="row" key={c.id}>
            <CatIcon icon={c.icon} edit={{ id: c.id, name: c.name }} />
            <span className="grow">{c.name}<small>{t('{spent} of {budget}', { spent: money(c.spent), budget: money(c.budget) })}</small></span>
            <span className="num bad">{t('{amount} over', { amount: money(c.spent - c.budget) })}</span>
          </div>
        ))}
      </section>
    </>
  );
}

export default function Insight({ month, view }: { month: string; view: InsightView }) {
  const { data: d, error } = useData(`/api/insight?month=${month}`);
  const saved = d ? d.income - d.spent >= 0 : true;
  const tabs: [InsightView, string][] = [['networth', t('Net worth')], ['spent', t('Spent')], ['income', t('Income')], ['saved', saved ? t('Saved') : t('Overspent')]];
  return (
    <div className="stack">
      <nav className="crumbs" aria-label={t('Dashboard details')}>
        <a href="#dashboard">‹ {t('Dashboard')}</a>
        <span className="seg">
          {tabs.map(([id, label]) => <a key={id} href={`#dashboard/${id}`} className={view === id ? 'on' : ''} aria-current={view === id ? 'page' : undefined}>{label}</a>)}
        </span>
      </nav>
      {error && <p className="error">{error}</p>}
      {d && view === 'networth' && <NetWorth d={d} />}
      {d && view === 'spent' && <Spent d={d} />}
      {d && view === 'income' && <Income d={d} />}
      {d && view === 'saved' && <Saved d={d} />}
    </div>
  );
}
