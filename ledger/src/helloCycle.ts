// The greeting on the first screen of setup: one word of welcome in each language Ledger has, shown in turn, so
// a person who can't read the screen's language still sees their own go by and knows what the row under it is for.
// The words are never translated: each is the greeting in its own language.
export type HelloLang = 'en' | 'es' | 'fr';
export const HELLO: Record<HelloLang, string> = { en: 'Hello', es: 'Hola', fr: 'Bonjour' };
const ALL: HelloLang[] = ['en', 'es', 'fr'];

/** How long a word stays, in milliseconds, and how long the change takes: the old word leaves, then the new one
 *  arrives a little more slowly. The two are never on screen together, since two words overlapping can't be read. */
export const HOLD = 2200;
export const OUT = 200;
export const IN = 250;
export const FADE = OUT + IN;

/** The words in the order they are shown: the device's own language first, the others after it in their usual order. */
export function helloOrder(first: string): HelloLang[] {
  const at = ALL.indexOf(first as HelloLang);
  return at <= 0 ? [...ALL] : [...ALL.slice(at), ...ALL.slice(0, at)];
}

/** Which word shows after `ticks` changes. Once a language has been chosen it is that one, however long it has run. */
export function helloAt(order: HelloLang[], ticks: number, settled?: HelloLang | null): HelloLang {
  if (settled && ALL.includes(settled)) return settled;
  return order[((ticks % order.length) + order.length) % order.length];
}
