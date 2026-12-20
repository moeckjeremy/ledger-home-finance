// The bar's sentence for removals that were held back. Whether the thing is still here can't be known from the row
// (another device may have removed it too, or the id may name something else now), so the words never say it is.
// A row reads "the savings goal “Trip” you removed on Dec 13 at 9:41 AM": "you removed" leads the sentence instead.
import { t, plural, locale } from './i18n.ts';
export function removedOne(text: string): string {
  const m = /^(.*?) you removed(.*)$/.exec(text);
  return m ? `${m[1]}${m[2]}` : t('something');
}
export function goneSentence(texts: string[]): string {
  return texts.length === 1
    ? t("You removed {what} on this device before it caught up with your others, so the removal wasn't applied. If it's still here and you want it gone, remove it again.", { what: removedOne(texts[0]) })
    : t("You removed {n} things on this device before it caught up with your others, so those removals weren't applied. Any that are still here can be removed again.", { n: texts.length });
}

// The whole dialog for the changes listed after a catch-up, in three kinds, each with words that claim no more than
// the row knows: a change not made (it wasn't kept), a removal not applied (it may or may not still be here), and a
// line that couldn't be read (whether its change was made is unknown: check before entering anything again).
export type HeldRow = { key: string; text: string; removed: boolean; amount?: number; cat?: string; maybe?: boolean; target?: number; saved?: number; due?: string; follows?: string };
// What was typed, for a row of the opened list and for the one-change message: the figure at the row's right, the
// small line under its name, and a sentence when there is one change only. A row says only what its note held.
const dueDay = (d: string) => { const [y, m, day] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); };
// In a row the year is left out only when it is this year, so the line fits a phone and two dates a year apart never
// read the same; the sentence always keeps it.
const dueShort = (d: string, now: Date) => { const y = Number(d.slice(0, 4)), [, m, day] = d.split('-').map(Number); return y === now.getFullYear() ? new Date(Date.UTC(y, m - 1, day)).toLocaleDateString(locale(), { month: 'short', day: 'numeric', timeZone: 'UTC' }) : dueDay(d); };
export function heldDetail(x: HeldRow, money: (n: number) => string, now = new Date()): { figure?: string; under?: string; sub?: string; said?: string } {
  if (x.removed || unreadableKey(x.key)) return {};
  if (x.maybe) return { ...(typeof x.amount === 'number' ? { figure: money(x.amount) } : {}), sub: t('check if this was saved') };
  if (x.follows === 'tax') return { sub: t('follows your tax estimate'), said: t('It followed your tax estimate.') };
  if (typeof x.target === 'number' || typeof x.saved === 'number' || x.due) {
    const bits = [typeof x.saved === 'number' ? t('{amount} saved', { amount: money(x.saved) }) : '', x.due ? t('by {day}', { day: dueShort(x.due, now) }) : ''].filter(Boolean);
    const said = [typeof x.target === 'number' ? t('a {amount} target', { amount: money(x.target) }) : '', typeof x.saved === 'number' ? t('{amount} saved so far', { amount: money(x.saved) }) : '', x.due ? t('a date of {day}', { day: dueDay(x.due) }) : ''].filter(Boolean);
    const and = (a: string, b: string) => t('{a} and {b}', { a, b });
    const list = said.length > 2 ? and(said.slice(0, -1).join(', '), said[said.length - 1]) : said.length === 2 ? and(said[0], said[1]) : said.join('');
    return { ...(typeof x.target === 'number' ? { figure: money(x.target), under: t('target') } : {}), ...(bits.length ? { sub: bits.join(' · ') } : {}), said: t('You entered {list}.', { list }) };
  }
  // The row's own text never carries an amount, so the one-change message says it here.
  if (typeof x.amount === 'number') {
    const amt = money(x.amount);
    return { figure: amt, ...(x.cat ? { sub: x.cat } : {}), said: x.cat ? t('You entered {amount} in {category}.', { amount: amt, category: x.cat }) : t('You entered {list}.', { list: amt }) };
  }
  return x.cat ? { sub: x.cat, said: t('The category you chose was {category}.', { category: x.cat }) } : {};
}
const unreadableKey = (key: string) => key.startsWith('damaged:');
export const unreadable = (x: HeldRow) => x.key.startsWith('damaged:');
export const HELD_WORDS = {
  lostOne: (text: string) => t("One change you made on this device wasn't kept: {text}. It was made before this device had caught up with your others. If you still want it, enter it again.", { text }),
  lostMany: (n: number) => t("{n} changes you made on this device weren't kept. They were made before this device had caught up with your others. If you still want them, enter them again.", { n }),
  lostNone: t("One change you made on this device wasn't kept. Look over your latest entries and enter it again."),
  unsureMany: t("Ledger couldn't read part of its record of changes on this device. Check whether anything you entered is missing, and enter it again if it is."),
  titles: { lost: t('Not kept'), gone: t('Removals not applied'), unsure: t("Couldn't be read"), mixed: t('What happened') },
  mixedIntro: t('All of these are from this device, from before it caught up with your others.'),
  // In a mix, each kind its own short line under its name in bold, so the eye finds the one that applies.
  mixedLost: { label: t('Not kept'), text: t('Enter them again if you still want them.') },
  mixedGone: { label: t('Removals not applied'), text: t('Any that are still here can be removed again.') },
  mixedUnsure: { label: t("Couldn't be read"), text: t('Check whether anything you entered is missing before entering it again.') },
};
type Part = { label: string; text: string };
const plain = (text: string): Part => ({ label: '', text });
/** What the dialog says: a title (none for a single row) and its parts, each under its own label (or none). */
export function heldDialog(held: HeldRow[]): { title: string | null; lines: Part[] } {
  const gone = held.filter((x) => x.removed), unsure = held.filter((x) => !x.removed && unreadable(x)), lost = held.filter((x) => !x.removed && !unreadable(x));
  const kinds = [lost.length, gone.length, unsure.length].filter(Boolean).length;
  if (!held.length) return { title: null, lines: [plain(HELD_WORDS.lostNone)] };
  if (kinds > 1) return { title: HELD_WORDS.titles.mixed, lines: [plain(HELD_WORDS.mixedIntro), ...(lost.length ? [HELD_WORDS.mixedLost] : []), ...(gone.length ? [HELD_WORDS.mixedGone] : []), ...(unsure.length ? [HELD_WORDS.mixedUnsure] : [])] };
  const one = held.length === 1;
  if (gone.length) return { title: one ? null : HELD_WORDS.titles.gone, lines: [plain(goneSentence(gone.map((x) => x.text)))] };
  if (unsure.length) return { title: one ? null : HELD_WORDS.titles.unsure, lines: [plain(one ? unsure[0].text : HELD_WORDS.unsureMany)] };
  return { title: one ? null : HELD_WORDS.titles.lost, lines: [plain(one ? HELD_WORDS.lostOne(lost[0].text) : HELD_WORDS.lostMany(lost.length))] };
}
