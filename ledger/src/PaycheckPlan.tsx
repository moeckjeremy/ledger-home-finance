// Budgets, "By paycheck" (2026-12-07; server/paychecks.js): each coming paycheck, the bills it covers and what's
// left after them. The next paycheck is open; later ones fold to one line and open on a tap. A bill's ⋯ moves it
// to an earlier paycheck, this time or every time ("Left after these bills", "Set aside
// ... for Rent in December", "Short by ...").
import { useState } from 'react';
import { api, money, forgetLoaded } from './lib';
import { More, Tuck } from './ui';
import { t, locale } from './i18n';

type Bill = { name: string; key: string; date: string; amount: number; icon?: string; estimate: boolean; alreadyOut: boolean;
  moved?: { back: number; every: boolean; from: string | null }; earlier: { back: number; date: string }[]; aside?: { month: string; amount: number; done: boolean } };
type Card = { before?: boolean; date: string; until: string | null; names: string[]; amount: number; estimate: boolean; bills: Bill[]; billsTotal: number; left: number };
export type Plan = { has: boolean; cards: Card[] };

const day = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00`).toLocaleDateString(locale(), o);
const short = (d: string) => day(d, { month: 'short', day: 'numeric' });
const long = (d: string) => day(d, { weekday: 'long', month: 'short', day: 'numeric' });
const monthName = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString(locale(), { month: 'long' });

function Left({ c }: { c: Card }) {
  if (c.left < -0.005) return <span className="pc-left over">{t('Short by {amount}', { amount: money(-c.left) })}</span>;
  return <span className="pc-left">{money(c.left)}</span>;
}

export function PaycheckPlan({ plan, onChange }: { plan: Plan; onChange: (p: Plan) => void }) {
  const firstPay = plan.cards.find((c) => !c.before)?.date;
  const [open, setOpen] = useState<Set<string>>(() => new Set(firstPay ? [firstPay] : []));
  const [note, setNote] = useState('');
  const toggle = (d: string) => setOpen((s) => { const n = new Set(s); if (n.has(d)) n.delete(d); else n.add(d); return n; });
  const send = async (path: string, body: object, said: string) => {
    try { const p = await api<Plan>(path, { method: path.endsWith('move') ? 'PUT' : 'POST', body }); onChange(p); setNote(said); forgetLoaded(); dispatchEvent(new Event('ledger-refresh')); }
    catch (e: any) { setNote(e.message); }
  };
  const move = (b: Bill, back: number, every: boolean, to?: string) => send('/api/paychecks/move', { name: b.name, key: b.key, back, every },
    back ? (every ? t("{name} is planned from the {pay} paycheck every time. It's still due {due}.", { name: b.name, pay: short(to!), due: short(b.date) }) : t("{name} is planned from the {pay} paycheck. It's still due {due}.", { name: b.name, pay: short(to!), due: short(b.date) })) : t('{name} is back on its usual paycheck.', { name: b.name }));

  if (!plan.cards.some((c) => !c.before)) {
    return <section className="card"><p className="sub first">{t("Your paydays are set up, but Ledger hasn't seen a paycheck arrive yet. Once one has, each coming paycheck shows here with the bills it covers.")}</p></section>;
  }
  return (
    <div className="stack paycheck-plan" data-go="by-paycheck-list">
      {note && <p className="sub" role="status">{note}</p>}
      {plan.cards.map((c) => {
        const isOpen = c.before || open.has(c.date);
        const title = c.before ? t("Until {day}'s paycheck", { day: day(c.until || c.date, { weekday: 'long' }) }) : long(c.date);
        return (
          <section key={c.before ? 'now' : c.date} className={`card pc-card ${isOpen ? 'open' : 'folded'} ${c.left < -0.005 ? 'short' : ''}`}>
            <button type="button" className={`pc-head ${c.before ? 'still' : ''}`} aria-expanded={c.before ? undefined : isOpen} tabIndex={c.before ? -1 : undefined} onClick={() => { if (!c.before) toggle(c.date); }}>
              <span className="pc-when">
                <b>{title}</b>
                <small>{c.before ? t('In checking now: {amount}', { amount: money(c.amount) }) : c.estimate ? t('{names}: about {amount}', { names: c.names.join(' · '), amount: money(c.amount) }) : t('{names}: {amount}', { names: c.names.join(' · '), amount: money(c.amount) })}</small>
              </span>
              {!isOpen && <span className="pc-fold-left">{c.left < -0.005 ? <Left c={c} /> : <>{t('Left')} <Left c={c} /></>}</span>}
            </button>
            {isOpen && (
              <>
                <ul className="pc-bills">
                  {c.bills.map((b) => (
                    <li key={`${b.name}|${b.key}`} className="pc-bill">
                      <span className="pc-icon" aria-hidden>{b.icon || '🧾'}</span>
                      <span className="pc-name">
                        {b.name}
                        <small>
                          {t('Due {day}', { day: short(b.date) })}{b.estimate ? ` · ${t('estimate')}` : ''}{b.alreadyOut ? ` · ${t('already taken out')}` : ''}
                          {b.moved && <> · <span className="pc-moved">{b.moved.every ? t('planned early, every time') : t('planned early')}</span></>}
                        </small>
                        {b.aside && (b.aside.done
                          ? <small className="pc-aside">{t('Set aside in {month}', { month: monthName(b.aside.month) })} ✓</small>
                          : <button type="button" className="link pc-aside" onClick={() => send('/api/paychecks/aside', { name: b.name, key: b.key }, t('{amount} set aside for {name} in {month}.', { amount: money(b.aside!.amount), name: b.name, month: monthName(b.aside!.month) }))}>{t('Set aside {amount} for {name} in {month}', { amount: money(b.aside.amount), name: b.name, month: monthName(b.aside.month) })}</button>)}
                      </span>
                      <span className="pc-amount">{money(b.amount)}</span>
                      {!c.before && (b.earlier.length > 0 || b.moved) && (
                        <More name={b.name} sub={`${t('Due {day}', { day: short(b.date) })} · ${money(b.amount)}`} items={() => [
                          ...(b.moved ? [{ label: t('Put it back on its usual paycheck'), hint: t('The paycheck before its due day'), run: () => move(b, 0, false) }] : []),
                          ...b.earlier.filter((e) => e.back !== b.moved?.back).flatMap((e) => [
                            { label: t('Pay from the {day} paycheck', { day: short(e.date) }), hint: t('Just this time'), run: () => move(b, e.back, false, e.date) },
                            { label: t('Pay from the {day} paycheck, every time', { day: short(e.date) }), hint: e.back === 1 ? t('Each {name} is planned one paycheck early', { name: b.name }) : t('Each {name} is planned two paychecks early', { name: b.name }), run: () => move(b, e.back, true, e.date) },
                          ]),
                          ...(b.moved && !b.moved.every && b.moved.from ? [{ label: t('Plan it this early every time'), hint: b.moved!.back === 1 ? t('Each {name} from one paycheck before', { name: b.name }) : t('Each {name} from two paychecks before', { name: b.name }), run: () => move(b, b.moved!.back, true, b.moved!.from!) }] : []),
                        ]} />
                      )}
                    </li>
                  ))}
                  {!c.bills.length && <li className="pc-bill pc-none"><small>{t('No bills on this paycheck.')}</small></li>}
                </ul>
                <div className="pc-foot">
                  <span className="pc-label">{t('Left after these bills')}</span>
                  <Left c={c} />
                </div>
              </>
            )}
          </section>
        );
      })}
      <Tuck q={t('How this plan works')}>
        {t("Each bill sits on the last paycheck before its due day. To pay one from an earlier paycheck, use its ⋯. That changes this plan only: the bill is still due on its day, and your Ledger forecast doesn't change. Everyday spending such as groceries isn't taken out here; plan it on By month.")}
      </Tuck>
    </div>
  );
}
