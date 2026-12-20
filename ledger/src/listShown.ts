import { plural, t, locale } from './i18n.ts';
/** A pop-up's list shows every row, drawn in parts as it is scrolled so a long one stays quick on a phone. */
export const LIST_PART = 200;
/** How many rows were drawn when the person answered: never more than were there. */
export const rowsShown = (length: number, drawn: number) => Math.min(length, Math.max(0, drawn));
/** The rows the person has seen, added to `seen`: each one that has been wholly inside the list's visible area. A row
 *  taller than that area (large text on a small phone) can never be wholly in it: it alone is seen once its top and its
 *  bottom have each been in view, kept in `ends` between calls, or while it fills the area from top to bottom. A row only partly
 *  in view isn't seen, and nor is one passed over: a jump from the top to far down the list leaves the rows between
 *  unseen. `rows` are the drawn rows' places (their index in the list, top and bottom), `top` and `bottom` the visible
 *  area's. */
export function seenRows(rows: { i: number; top: number; bottom: number }[], top: number, bottom: number, seen: Set<number> = new Set(), ends: Map<number, number> = new Map()): Set<number> {
  const inView = (y: number) => y >= top - 1 && y <= bottom + 1;
  for (const r of rows) {
    if (seen.has(r.i)) continue;
    if ((r.top >= top - 1 && r.bottom <= bottom + 1) || (r.top <= top + 1 && r.bottom >= bottom - 1)) { seen.add(r.i); ends.delete(r.i); continue; }
    // Only a row that can't fit: an ordinary row glimpsed at the foot and then at the head after a jump never showed
    // its middle, and stays unread until it is wholly in view.
    if (r.bottom - r.top <= bottom - top + 2) continue;
    const got = (ends.get(r.i) || 0) | (inView(r.top) ? 1 : 0) | (inView(r.bottom) ? 2 : 0);
    if (got === 3) { seen.add(r.i); ends.delete(r.i); } else if (got) ends.set(r.i, got);
  }
  return seen;
}
/** The held changes marked read when the person answers: only those whose rows were seen, in list order. */
export const readKeys = <T extends { key: string }>(held: T[], seen: Iterable<number>) => {
  const s = new Set(seen);
  return held.filter((_, i) => s.has(i)).map((x) => x.key);
};
/** Every row of a list, for an answer given with the whole of it on screen (a single change, no list). */
export const allRows = (n: number) => Array.from({ length: Math.max(0, n) }, (_, i) => i);
/** The list's rows grouped by day, oldest first, each day once ("Dec 13"); rows with no day form a group with none. */
export function byDay<T extends { day?: string }>(rows: T[]): { day: string; rows: T[] }[] {
  const out: { day: string; rows: T[] }[] = [];
  for (const row of rows) {
    const day = row.day || '';
    if (out.length && out[out.length - 1].day === day) out[out.length - 1].rows.push(row);
    else out.push({ day, rows: [row] });
  }
  return out;
}
/** The line above a list of changes: how many, and the days they span ("312 changes · Dec 2 to Dec 13"). */
export function countLine(n: number, first: string, last: string): string {
  const many = plural(n, '{n} change', '{n} changes', { n: n.toLocaleString(locale()) });
  if (!first) return many;
  return first === last || !last ? `${many} · ${first}` : `${many} · ${t('{first} to {last}', { first, last })}`;
}

// The rows still to show once `keys` are read: the read ones leave the bar at once, before the answer comes back, so
// the bar can't open them again meanwhile; a list fetched while the answer is on its way leaves them out too.
export const withoutKeys = <T extends { key: string }>(rows: T[], keys: Iterable<string> | null | undefined) => {
  const gone = new Set(keys || []);
  return gone.size ? rows.filter((x) => !gone.has(x.key)) : rows;
};
