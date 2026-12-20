/** The Needs a look line for a card credit near its end: "Dining credit · ends Dec 31", and "Rides · credit ends
 *  Dec 31" when the name doesn't already say what it is. The word is added only when the name has no "credit" in it
 *  (any case), and always after the dot, so it never reads "credit credit". */
import { t } from './i18n.ts';
// The name is the household's own; it stays as typed. Only the words after the dot are translated.
export const creditEnds = (name: string, day: string) => `${name} · ${/credit/i.test(name) ? t('ends {day}', { day }) : t('credit ends {day}', { day })}`;
