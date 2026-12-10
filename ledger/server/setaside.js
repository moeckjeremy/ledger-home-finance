// Set aside vs. in the bank (2026-12-09, his "Yes" after a post from a budgeting group: a couple's sinking funds
// never matched what the bank showed). The spec, with the designer's and marketing's answers, is in
// .claude/previews/funds-vs-bank/spec.md.
//
// One line under the Budgets tiles: what is in checking, how much of it is already set aside, and what is free to
// use. "Set aside" is:
//   - what is left this budget month in every category with Carry over on (this month's amount plus what carried
//     in, less what has been spent; an overspent one holds nothing, it isn't taken off the others), and
//   - what each savings goal linked to a checking account holds (server/goals.js fills those from the balance).
// A goal linked to savings is already outside checking, and a goal with a typed amount and no account could be
// anywhere, so neither counts. In the zero-based mode Budgets shows no Carry over, so only the goals count there.
//
// "Checking" is the figure the forecast starts from (checkingEstimate in server/cashflow.js), every checking account
// in the budget added together. Nothing is stored and nothing moves: it is worked out each time it is asked.
// Nothing is shown before the household has a checking account (its first bank reading) or when there is no fund.
import { db } from './db.js';
import { periodOf, periodBounds } from './period.js';
import { carryInto } from './rollover.js';
import { applyDuePlans } from './budgetplan.js';
import { zeroFor } from './zero.js';
import { goals } from './goals.js';
import { checkingEstimate } from './cashflow.js';

const round = (n) => Math.round(n * 100) / 100;

/** { checking, setAside, free, short, accounts, funds: [{ kind, id, name, icon, amount }] }, largest first; or null. */
export function setAside() {
  const est = checkingEstimate();
  if (!est.accounts.length) return null;
  const funds = [];
  const month = periodOf();
  applyDuePlans();
  if (!zeroFor(month)) {
    const carried = carryInto(month);
    const ids = Object.keys(carried).map(Number);
    if (ids.length) {
      const { start, end } = periodBounds(month);
      const rows = db.prepare(`
        SELECT c.id, c.name, c.icon, c.budget, COALESCE(-SUM(t.amount), 0) spent
        FROM categories c LEFT JOIN transactions t ON t.category_id = c.id AND t.date >= ? AND t.date < ?
        WHERE c.kind = 'expense' AND c.id IN (${ids.map(() => '?').join(',')}) GROUP BY c.id ORDER BY c.sort`).all(start, end, ...ids);
      for (const c of rows) {
        // The same figure the category's own bar shows: its budget with what carried, less what was spent.
        const left = round(Math.max(0, round(c.budget + (carried[c.id] || 0))) - c.spent);
        if (left >= 0.005) funds.push({ kind: 'budget', id: c.id, name: c.name, icon: c.icon, amount: left });
      }
    }
  }
  const inChecking = new Set(est.accounts.map((a) => a.id));
  for (const g of goals()) {
    if (g.account && inChecking.has(g.account.id) && g.saved >= 0.005) funds.push({ kind: 'goal', id: g.id, name: g.name, icon: g.icon, amount: g.saved, account: g.account.name });
  }
  if (!funds.length) return null;
  funds.sort((a, b) => b.amount - a.amount);
  const total = round(funds.reduce((a, f) => a + f.amount, 0));
  const checking = round(est.estimate);
  const free = round(checking - total);
  return { checking, setAside: total, free, short: free < -0.005 ? round(-free) : 0, accounts: est.accounts.length, funds };
}

/** Only the total, for the forecast's "What this figure counts"; 0 when there is nothing to show. */
export const setAsideTotal = () => { try { return setAside()?.setAside ?? 0; } catch { return 0; } };

export function installSetAside(app) {
  app.get('/api/set-aside', (_req, res) => res.json(setAside() ?? { funds: [] }));
}
