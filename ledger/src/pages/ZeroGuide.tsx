import { useState } from 'react';
import { money } from '../lib';
import { Modal } from '../ui';
import { t } from '../i18n';

// "How this works" for the zero-based way of budgeting (server/zero.js): four steps with one made-up
// paycheck, shown from the Budgets page's top card, from the switch, and from the setup guide's budgets
// step, for anyone new to it. The figures are invented; keep them adding up. They are written through money(),
// like the drawing beside them, so the example reads in the household's own currency and language.
type Row = { name: string; icon: string; given: number; spent?: number; note?: string; tone?: 'good' | 'bad' };
const STEPS: { title: string; text: string; left: number; rows: Row[] }[] = [
  {
    title: t('Pay arrives and waits'),
    text: t('A {pay} paycheck lands. Nothing has been decided about it yet, so all of it shows as "To be assigned".', { pay: money(2000) }),
    left: 2000,
    rows: [{ name: 'Groceries', icon: '🛒', given: 0 }, { name: 'Gas and car', icon: '⛽', given: 0 }, { name: 'Dining out', icon: '🍽️', given: 0 }, { name: 'Card payoff', icon: '💳', given: 0 }, { name: 'Christmas', icon: '🎄', given: 0 }],
  },
  {
    title: t('You give every dollar a job'),
    text: t('Type an amount beside each category until "To be assigned" reads {zero}. You are deciding what this paycheck is for before it is spent, and you cannot hand out money you do not have.', { zero: money(0) }),
    left: 0,
    rows: [{ name: 'Groceries', icon: '🛒', given: 600 }, { name: 'Gas and car', icon: '⛽', given: 300 }, { name: 'Dining out', icon: '🍽️', given: 200 }, { name: 'Card payoff', icon: '💳', given: 700 }, { name: 'Christmas', icon: '🎄', given: 200 }],
  },
  {
    title: t('Something runs over'),
    text: t('Groceries comes to {spent}, {over} more than it was given. Ledger points to a category with room, and "Move it" takes {over} from Dining out. The trade is visible: more groceries meant less eating out.', { spent: money(640), over: money(40) }),
    left: 0,
    rows: [{ name: 'Groceries', icon: '🛒', given: 640, spent: 640, note: t('was {over} over, now covered', { over: money(40) }), tone: 'good' }, { name: 'Gas and car', icon: '⛽', given: 300, spent: 240 }, { name: 'Dining out', icon: '🍽️', given: 160, spent: 120, note: t('gave {amount}', { amount: money(40) }), tone: 'bad' }, { name: 'Card payoff', icon: '💳', given: 700, spent: 700 }, { name: 'Christmas', icon: '🎄', given: 200, spent: 0 }],
  },
  {
    title: t('What is left stays put'),
    text: t('At the end of the month the {gas} not spent on gas, the {dining} left in Dining out and the {xmas} for Christmas are still in their categories next month. That is how a once-a-year bill gets saved for a little at a time.', { gas: money(60), dining: money(40), xmas: money(200) }),
    left: 0,
    rows: [{ name: 'Groceries', icon: '🛒', given: 0, note: t('starts next month at {zero}', { zero: money(0) }) }, { name: 'Gas and car', icon: '⛽', given: 60, note: t('carried over'), tone: 'good' }, { name: 'Dining out', icon: '🍽️', given: 40, note: t('carried over'), tone: 'good' }, { name: 'Card payoff', icon: '💳', given: 0, note: t('paid') }, { name: 'Christmas', icon: '🎄', given: 200, note: t('growing each month'), tone: 'good' }],
  },
];

export function ZeroGuide({ onClose }: { onClose: () => void }) {
  const [n, setN] = useState(0);
  const s = STEPS[n];
  return (
    <Modal title={t('Give every dollar a job')} onClose={onClose}>
      <div className="zero-guide">
        <p className="zero-guide-count">{t('Step {n} of {total}', { n: n + 1, total: STEPS.length })}</p>
        <h3>{s.title}</h3>
        <p>{s.text}</p>
        <div className="zero-guide-art" aria-hidden="true">
          <div className={`zero-guide-left ${s.left > 0 ? 'some' : 'done'}`}><span>{t('To be assigned')}</span><b>{money(s.left)}</b></div>
          {s.rows.map((r) => (
            <div key={r.name} className="zero-guide-row">
              <span className="zero-guide-icon">{r.icon}</span>
              <span className="grow">{t(r.name)}{r.note && <small className={r.tone || ''}>{r.note}</small>}</span>
              <span className="num">{r.spent != null ? t('{spent} of {given}', { spent: money(r.spent), given: money(r.given) }) : money(r.given)}</span>
            </div>
          ))}
        </div>
        <p className="fine">{t('Made-up figures. You can switch back to a set amount for each category at any time, at the foot of the Budgets page, and nothing is lost.')}</p>
        <div className="add-actions">
          {n > 0 && <button type="button" onClick={() => setN(n - 1)}>{t('Back')}</button>}
          {n < STEPS.length - 1 ? <button type="button" className="primary" onClick={() => setN(n + 1)}>{t('Next')}</button> : <button type="button" className="primary" onClick={onClose}>{t('Got it')}</button>}
        </div>
      </div>
    </Modal>
  );
}
