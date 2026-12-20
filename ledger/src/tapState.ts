/**
 * What Settings' Apple Pay box says about this phone's automation, read from the app's last report (`Taps.lastSeen`:
 * "Dec 3, 2026 at 4:59 PM: merchant received, amount missing, card received, no digits"), whether purchases are held
 * waiting, and whether the automation is proven (`Taps.proven`). Kept apart from the page so tests/tapstate.test.mjs
 * can check it without a phone.
 */
import { t } from './i18n.ts';

export function tapState(last: string, held: number, proven: boolean) {
  const cut = last.lastIndexOf(': ');
  const when = cut > 0 ? last.slice(0, cut).replace(/, \d{4}/, '') : '';
  const missing = cut > 0 ? last.slice(cut + 2).split(', ').filter((x) => x.endsWith('missing')).map((x) => x.replace(' missing', '')) : [];
  // "amount waiting": the purchase came without its amount and the app asked for it (src/HeldAmount.tsx), not a fault.
  const askedAmount = /amount waiting/.test(last);
  // A report with none of the three details is what pressing the play button in Shortcuts sends: a test run,
  // not a purchase that needs fixing (the box once read "needs a fix" after one).
  const test = cut > 0 && missing.length === 3;
  // Once this phone's automation has handed over a whole purchase (proven on a real phone), a tap that
  // comes without details is the card's bank leaving them out: "On", never "needs a fix".
  const heard = cut > 0 && !test, whole = heard && (missing.length === 0 || proven);
  // Kept and still waiting: amber "On" with what is waiting, not "needs a fix".
  const keptNow = askedAmount && held > 0;
  const leftOut = missing.map((m) => m === 'merchant' ? 'shop' : m).join(' and ');
  // leftOut stays in English: Settings compares it and words it itself.
  const label = whole ? t('On') : heard ? t('On, needs a fix') : t('On, not finished');
  return { when, missing, leftOut, askedAmount, test, heard, whole, keptNow, label, ok: whole && !keptNow };
}

/**
 * The first "Turn this on" on a device opens a card saying the Shortcuts automation comes first, with the film and a
 * button that opens Shortcuts. Once per device, and never where an automation is already proven.
 */
const INTRO = 'ledger-tap-intro-seen';
type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };
export function tapIntroDue(proven: boolean, store: Store = localStorage) {
  if (proven) return false;
  try { return !store.getItem(INTRO); } catch { return false; }
}
export function tapIntroSeen(store: Store = localStorage) {
  try { store.setItem(INTRO, '1'); } catch { /* private window: the card may show again */ }
}
