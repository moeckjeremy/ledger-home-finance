/**
 * "Checking may run low before payday" once looked at (Settings' "Show me"): the app takes it off the amber dot and
 * the icon's number until the low day changes (Notify.lowLooked in the app). The app's own check sees days only,
 * never amounts (glance stays names and dates), so this page, which can read the forecast, remembers the figure it
 * was shown and asks for the dot back if the low gets worse on the same day: below zero, or down by more than 10%
 * of the low or $50, whichever is larger (the designer's rule, 2026-12-10). Kept on this device only.
 */
export type Forecast = { nextPayday?: { date: string } | null; beforePayday: number; lowest: { date: string; balance: number } };
export type Seen = { day: string; figure: number };

/** The same figure and day the app's alert is about (server/alerts.js). */
export const lowOf = (o: Forecast): Seen => (o.nextPayday ? { day: o.nextPayday.date, figure: o.beforePayday } : { day: o.lowest.date, figure: o.lowest.balance });

/** Worse enough to bring the dot back: the same day, and below zero now when it wasn't, or a real drop. */
export function lowWorse(seen: Seen, now: Seen): boolean {
  if (seen.day !== now.day) return false;   // another day is another alert: the app brings that back itself
  if (seen.figure >= 0 && now.figure < 0) return true;
  return seen.figure - now.figure > Math.max(Math.abs(seen.figure) * 0.1, 50);
}

const KEY = 'ledger-low-seen';
export const keepSeen = (s: Seen) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window */ } };
export const seenLow = (): Seen | null => { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && typeof v.figure === 'number' && typeof v.day === 'string' ? v : null; } catch { return null; } };
export const forgetSeen = () => { try { localStorage.removeItem(KEY); } catch { /* private window */ } };
