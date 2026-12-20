// The words on screen in the household member's own language. Each device chooses for itself (two people in one
// household may read different languages), so the choice is kept on the device, never in the Ledger.
// A sentence is looked up by its English text: anything not yet translated shows in English rather than as a key,
// so a page can be translated a piece at a time. {name} in a sentence is filled from the values passed with it.
import es from './lang/es.ts';
import fr from './lang/fr.ts';
import settings from './lang/parts/settings.ts';
import money from './lang/parts/money.ts';
import shell from './lang/parts/shell.ts';
import pages from './lang/parts/pages.ts';
import taxes from './lang/parts/taxes.ts';
import guide from './lang/parts/guide.ts';
import extras from './lang/parts/extras.ts';

export type Lang = 'en' | 'es' | 'fr';
export const LANGS: { id: Lang; name: string; locale: string }[] = [
  { id: 'en', name: 'English', locale: 'en-US' },
  { id: 'es', name: 'Español', locale: 'es-MX' },
  { id: 'fr', name: 'Français', locale: 'fr-CA' },
];
// Each area of the pages keeps its own part, so the areas can be translated side by side.
export const PARTS = { core: { es, fr }, settings, money, shell, pages, taxes, guide, extras };
const parts = Object.values(PARTS);
const BOOKS: Record<Exclude<Lang, 'en'>, Record<string, string>> = {
  es: Object.assign({}, ...parts.map((p) => p.es)),
  fr: Object.assign({}, ...parts.map((p) => p.fr)),
};

// Ledger follows the device's own language until someone chooses one (in the setup guide or Settings); a choice
// is kept on this device and wins from then on. A device language Ledger doesn't have is English.
const FOLLOW_DEVICE = true;
/** The language for a stored choice and a device language ("es-ES", "fr-CA", "de-DE"). */
export function pick(stored: string | null, device: string): Lang {
  if (stored === 'en' || stored === 'es' || stored === 'fr') return stored;
  const d = FOLLOW_DEVICE ? device.slice(0, 2).toLowerCase() : '';
  return d === 'es' || d === 'fr' ? d : 'en';
}
const read = (): Lang => {
  let stored: string | null = null, device = '';
  try { stored = localStorage.getItem('ledger-lang'); } catch { /* private window */ }
  // Only a page has a device language to follow: Node also has navigator.language (the machine's), and the kept
  // tests must read English whatever the machine running them is set to.
  try { if (typeof document !== 'undefined') device = String(navigator.language || ''); } catch { /* not in a page */ }
  return pick(stored, device);
};
let now: Lang = read();
try { document.documentElement.lang = locale(); } catch { /* not in a page (tests) */ }

export function lang() { return now; }
/** The locale for dates and numbers that goes with the chosen language. */
export function locale() { return LANGS.find((l) => l.id === now)!.locale; }

type Vars = Record<string, string | number>;
const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);

/** For dates and numbers that used the device's own region before languages: unchanged in English (a UK or
 *  Canadian device keeps its own order, clock and grouping), and the chosen language's way otherwise. */
export const deviceLocale = () => (now === 'en' ? undefined : locale());

/** A sentence in the chosen language, falling back to the English it was looked up by. */
export function t(en: string, vars?: Vars) {
  if (now === 'en') return fill(en, vars);
  // A short date that ends in a period ("19 janv.") just before the sentence's own period would leave two; the
  // sentence's is dropped there. Only where a blank meets the period, so the household's own text is never touched.
  const said = BOOKS[now][en] ?? en;
  return vars ? said.replace(/\{(\w+)\}(\.?)/g, (m, k, dot) => (k in vars ? String(vars[k]) + (dot && !String(vars[k]).endsWith('.') ? dot : '') : m)) : said;
}
/** Both forms written out, so no language has to build a plural from an English ending. {n} is the count. */
export function plural(n: number, one: string, other: string, vars?: Vars) {
  return t(n === 1 ? one : other, { n, ...vars });
}

/** Changes this device's language. The page reloads so everything drawn already is drawn again in it. */
export function setLang(l: Lang, reload = true) {
  now = l;
  try { localStorage.setItem('ledger-lang', l); } catch { /* private window */ }
  // Without a reload the page's language attribute follows the change too: VoiceOver reads it to choose its voice.
  try { document.documentElement.lang = locale(); } catch { /* not in a page (tests) */ }
  if (reload) location.reload();
}
/** A Ledger set up before the pages followed the device, opened on a device in Spanish or French with no choice made:
 *  the language it has just switched to, so it can say so once and hand back the way to English. Null once either
 *  answer is given (both store a choice), once it has been told, or where the setup guide showed the language row. */
export function toldLang(): Lang | null {
  if (now === 'en') return null;
  try { if (localStorage.getItem('ledger-lang') || localStorage.getItem('ledger-lang-told')) return null; } catch { return null; }
  return now;
}
/** The setup guide shows the language row, so there is nothing to tell afterwards on this device. */
export function markLangTold() { try { localStorage.setItem('ledger-lang-told', '1'); } catch { /* private window */ } }

/** For tests: the dictionaries, to check they agree with each other. */
export const books = () => BOOKS;

/** The English a translated sentence was looked up by, so a question's button can be named from it. */
export function englishOf(text: string) {
  const l = now;
  if (l === 'en') return text;
  const book = Object.entries(BOOKS[l]);
  const exact = book.find(([, said]) => said === text);
  if (exact) return exact[0];
  // A sentence with blanks: the one whose own words cover most of the text wins, so a short template such as
  // "{a} et {b}" never takes a question that a longer one fits.
  let best = '', most = -1;
  for (const [en, said] of book) {
    if (!said.includes('{')) continue;
    const words = said.split(/\{\w+\}/);
    const own = words.join('').length;
    if (words.join("").trim().length === 0 || own <= most) continue;
    if (new RegExp(`^${words.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s\\S]*?')}$`).test(text)) { best = en; most = own; }
  }
  return most >= 0 ? best : text;
}

