/** The confirmation after + Add says what changed (the designer's UX audit, marketing's words, 2026-12-12): "Added $42.00
 *  at X · Groceries has $118 left", amber "is $12 over", "no category yet" for Other, nothing after the dot otherwise.
 *  The figure left comes from the add route (budgetAfter, server/index.js). Kept apart from the page so it is tested in
 *  Node (tests/addedbudget.test.mjs); the money helpers come in from src/lib.ts. */
export type Added = { name: string; amount: number; into: boolean; waiting: boolean; budget: { category?: string; left?: number; other?: boolean } | null };
export type AddedToast = { text: string; note?: string; warn?: boolean; after?: string };
type Fmt = { cents: (n: number) => string; money: (n: number) => string };

export function addedToast(a: Added, byPaycheck: boolean, fmt: Fmt): AddedToast {
  // The purchase to the cent, as typed; what's left in whole dollars, as the Budgets page shows it.
  const text = a.into ? `Added ${fmt.cents(a.amount)} from ${a.name}` : `Added ${fmt.cents(a.amount)} at ${a.name}`;
  const after = a.waiting ? "The bank's entry will replace this when it arrives." : undefined;
  const b = a.budget;
  if (!b) return { text, after };
  if (b.other) return { text, note: 'no category yet', after };
  // Decided on the whole dollars the person will read (the main builder, 2026-12-12): 40 cents over reads "used up",
  // not an amber "$0 over"; over starts at a dollar shown.
  const shown = Math.round(b.left ?? 0);
  const month = byPaycheck ? ' this month' : '';
  if (shown <= -1) return { text, note: `${b.category} is ${fmt.money(-shown)} over${month}`, warn: true, after };
  // Under a dollar either way reads "used up", as card credits say it ("$0 left" read like a mistake; marketing).
  if (shown === 0) return { text, note: `${b.category} is used up${month}`, after };
  return { text, note: `${b.category} has ${fmt.money(shown)} left${month}`, after };
}
