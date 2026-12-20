/**
 * Is a tap that is waiting for its amount (src/HeldAmount.tsx) already in Ledger? A tap with its shop looks for that
 * shop on the day or the next, from the bank or typed in. A tap that came with no shop (an empty run on a proven
 * phone) looked for nothing, so a purchase the person had already typed in by hand was asked about again each time
 * the app opened (a phone user's report). Now it is offered the purchases typed in that day or the next: one, or
 * up to three to choose from. Money out only.
 */
export type Row = { date: string; amount: number; merchant: string; manual?: number | boolean };
export type Match = { name: string; amount: number; date: string };

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function heldMatches(one: { merchant: string; at: number }, rows: Row[]): Match[] {
  const days = [iso(new Date(one.at)), iso(new Date(one.at + 86400000))];
  const fits = rows.filter((t) => days.includes(t.date) && t.amount < 0 && (one.merchant || !!t.manual));
  return fits.slice(0, one.merchant ? 1 : 3).map((t) => ({ name: t.merchant, amount: Math.abs(t.amount), date: t.date }));
}

/** Whether a waiting tap may be left to the bank: only when a bank is connected and its saved access opens, since
 *  then its next download brings the purchase in. Otherwise nothing would, and the choice isn't offered. */
export const bankWillAdd = (s: { connected?: boolean; cantOpen?: boolean; refused?: boolean } | null | undefined) => !!s?.connected && !s?.cantOpen && !s?.refused;
