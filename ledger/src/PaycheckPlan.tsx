// Budgets, "By paycheck" (2026-12-07; server/paychecks.js): each coming paycheck, the bills it covers and what's
// left after them. The next paycheck is open; later ones fold to one line and open on a tap. A bill's ⋯ moves it
// to an earlier paycheck, this time or every time. Design: the designer's direction of 2026-12-07; wording:
// marketing's ("Left after these bills", "Set aside $X for Rent in December", "Short by $X").
import { useState } from 'react';
import { api, money, forgetLoaded } from './lib';
import { More, Tuck } from './ui';

type Bill = { name: string; key: string; date: string; amount: number; icon?: string; estimate: boolean; alreadyOut: boolean;
  moved?: { back: number; every: boolean; from: string | null }; earlier: { back: number; date: string }[]; aside?: { month: string; amount: number; done: boolean } };
type Card = { before?: boolean; date: string; until: string | null; names: string[]; amount: number; estimate: boolean; bills: Bill[]; billsTotal: number; left: number };
export type Plan = { has: boolean; cards: Card[] };

const day = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', o);
const short = (d: string) => day(d, { month: 'short', day: 'numeric' });
const long = (d: string) => day(d, { weekday: 'long', month: 'short', day: 'numeric' });
const monthName = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long' });

function Left({ c }: { c: Card }) {
  if (c.left < -0.005) return <span className="pc-left over">Short by {money(-c.left)}</span>;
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
    back ? `${b.name} is planned from the ${short(to!)} paycheck${every ? ' every time' : ''}. It's still due ${short(b.date)}.` : `${b.name} is back on its usual paycheck.`);

  if (!plan.cards.some((c) => !c.before)) {
    return <section className="card"><p className="sub first">Your paydays are set up, but Ledger hasn't seen a paycheck arrive yet. Once one has, each coming paycheck shows here with the bills it covers.</p></section>;
  }
  return (
    <div className="stack paycheck-plan" data-go="by-paycheck-list">
      {note && <p className="sub" role="status">{note}</p>}
      {plan.cards.map((c) => {
        const isOpen = c.before || open.has(c.date);
        const title = c.before ? `Until ${day(c.until || c.date, { weekday: 'long' })}'s paycheck` : long(c.date);
        return (
          <section key={c.before ? 'now' : c.date} className={`card pc-card ${isOpen ? 'open' : 'folded'} ${c.left < -0.005 ? 'short' : ''}`}>
            <button type="button" className={`pc-head ${c.before ? 'still' : ''}`} aria-expanded={c.before ? undefined : isOpen} tabIndex={c.before ? -1 : undefined} onClick={() => { if (!c.before) toggle(c.date); }}>
              <span className="pc-when">
                <b>{title}</b>
                <small>{c.before ? `In checking now: ${money(c.amount)}` : `${c.names.join(' · ')}: ${c.estimate ? 'about ' : ''}${money(c.amount)}`}</small>
              </span>
              {!isOpen && <span className="pc-fold-left">{c.left < -0.005 ? <Left c={c} /> : <>Left <Left c={c} /></>}</span>}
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
                          Due {short(b.date)}{b.estimate ? ' · estimate' : ''}{b.alreadyOut ? ' · already taken out' : ''}
                          {b.moved && <> · <span className="pc-moved">planned early{b.moved.every ? ', every time' : ''}</span></>}
                        </small>
                        {b.aside && (b.aside.done
                          ? <small className="pc-aside">Set aside in {monthName(b.aside.month)} ✓</small>
                          : <button type="button" className="link pc-aside" onClick={() => send('/api/paychecks/aside', { name: b.name, key: b.key }, `${money(b.aside!.amount)} set aside for ${b.name} in ${monthName(b.aside!.month)}.`)}>Set aside {money(b.aside.amount)} for {b.name} in {monthName(b.aside.month)}</button>)}
                      </span>
                      <span className="pc-amount">{money(b.amount)}</span>
                      {!c.before && (b.earlier.length > 0 || b.moved) && (
                        <More name={b.name} sub={`Due ${short(b.date)} · ${money(b.amount)}`} items={() => [
                          ...(b.moved ? [{ label: 'Put it back on its usual paycheck', hint: 'The paycheck before its due day', run: () => move(b, 0, false) }] : []),
                          ...b.earlier.filter((e) => e.back !== b.moved?.back).flatMap((e) => [
                            { label: `Pay from the ${short(e.date)} paycheck`, hint: 'Just this time', run: () => move(b, e.back, false, e.date) },
                            { label: `Pay from the ${short(e.date)} paycheck, every time`, hint: `Each ${b.name} is planned ${e.back === 1 ? 'one paycheck' : 'two paychecks'} early`, run: () => move(b, e.back, true, e.date) },
                          ]),
                          ...(b.moved && !b.moved.every && b.moved.from ? [{ label: 'Plan it this early every time', hint: `Each ${b.name} from ${b.moved!.back === 1 ? 'one paycheck' : 'two paychecks'} before`, run: () => move(b, b.moved!.back, true, b.moved!.from!) }] : []),
                        ]} />
                      )}
                    </li>
                  ))}
                  {!c.bills.length && <li className="pc-bill pc-none"><small>No bills on this paycheck.</small></li>}
                </ul>
                <div className="pc-foot">
                  <span className="pc-label">Left after these bills</span>
                  <Left c={c} />
                </div>
              </>
            )}
          </section>
        );
      })}
      <Tuck q="How this plan works">
        Each bill sits on the last paycheck before its due day. To pay one from an earlier paycheck, use its ⋯. That changes this plan only: the bill is still due on its day, and your bank balance outlook doesn't change. Everyday spending such as groceries isn't taken out here; plan it on By month.
      </Tuck>
    </div>
  );
}
