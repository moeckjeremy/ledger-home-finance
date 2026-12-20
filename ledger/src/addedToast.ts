/** The confirmation after + Add says what changed: "Added $42.00
 *  at X · Groceries has $118 left", amber "is $12 over", "no category yet" for Other, nothing after the dot otherwise.
 *  The figure left comes from the add route (budgetAfter, server/index.js). Kept apart from the page so it is tested in
 *  Node (tests/addedbudget.test.mjs); the money helpers come in from src/lib.ts. */
export type Added = { name: string; amount: number; into: boolean; waiting: boolean; budget: { category?: string; left?: number; other?: boolean } | null };
export type AddedToast = { text: string; note?: string; warn?: boolean; after?: string };
type Fmt = { cents: (n: number) => string; money: (n: number) => string };
import { t } from './i18n.ts';

export function addedToast(a: Added, byPaycheck: boolean, fmt: Fmt): AddedToast {
  // The purchase to the cent, as typed; what's left in whole dollars, as the Budgets page shows it.
  const text = a.into ? t('Added {amount} from {name}', { amount: fmt.cents(a.amount), name: a.name }) : t('Added {amount} at {name}', { amount: fmt.cents(a.amount), name: a.name });
  const after = a.waiting ? t("The bank's entry will replace this when it arrives.") : undefined;
  const b = a.budget;
  if (!b) return { text, after };
  if (b.other) return { text, note: t('no category yet'), after };
  // Decided on the whole dollars the person will read: 40 cents over reads "used up",
  // not an amber "$0 over"; over starts at a dollar shown.
  const shown = Math.round(b.left ?? 0);
  // " this month" only By paycheck, where the page's figures are a paycheck's; each its own whole sentence.
  const v = { category: b.category ?? '', amount: fmt.money(Math.abs(shown)) };
  if (shown <= -1) return { text, note: byPaycheck ? t('{category} is {amount} over this month', v) : t('{category} is {amount} over', v), warn: true, after };
  // Under a dollar either way reads "used up", as card credits say it.
  if (shown === 0) return { text, note: byPaycheck ? t('{category} is used up this month', v) : t('{category} is used up', v), after };
  return { text, note: byPaycheck ? t('{category} has {amount} left this month', v) : t('{category} has {amount} left', v), after };
}
