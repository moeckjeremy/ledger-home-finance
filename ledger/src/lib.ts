import { t, plural, lang, locale } from './i18n';
import './base';
import { wholeOf } from './wholeMoney';
import { stopsOnly } from './stopsOnly';
import { useCallback, useEffect, useState } from 'react';

/** A SimpleFIN reading's failure in plain words: a failure of the network itself arrives as the engine's own
 *  ("fetch failed") and is said plainly instead. Setup and Settings use the same words. */
export const bankFailWords = (raw: string) => /fetch failed|network|ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|socket/i.test(raw) ? t("Ledger couldn't reach SimpleFIN. Try again in a few minutes.") : raw;

export async function api<T = any>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  // Inside the App Store app once its free trial has ended (`ledgerApp.access`, set by the app): everything can
  // still be seen and downloaded, and nothing can be changed until Ledger is unlocked. Signing in still works.
  // What can still be done then: downloading the whole Ledger as one file (its POST only makes the download), reading
  // the list of changes to enter again, and anything that only takes a connection, a saved key or a way in out of
  // Ledger or switches off something that reaches outside it (src/stopsOnly.ts), so nobody has to buy Ledger to stop it.
  const tidy = (init?.method === 'POST' && (url === '/api/replay/held/read' || url === '/api/export/ledger')) || stopsOnly(init?.method, url, init?.body);
  if ((init?.method ?? 'GET') !== 'GET' && !tidy && !(window as any).ledgerMadeUp && !url.startsWith('/api/auth/') && ['expired', 'fresh'].includes((window as any).ledgerApp?.access?.state)) {
    window.dispatchEvent(new Event('ledger-trial-ended'));
    throw new Error((window as any).ledgerApp.access.state === 'fresh' ? t('Start your free trial to make changes.') : t('Your free trial has ended. Unlock Ledger to make changes.'));
  }
  const res = await fetch(url, {
    method: init?.method ?? 'GET',
    // The server writes its own sentences (errors, notices) in this device's language when it is told it.
    headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...(lang() !== 'en' ? { 'X-Ledger-Lang': lang() } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  // A 401 means the session ended: tell the app to show the sign-in screen.
  if (res.status === 401 && !url.startsWith('/api/auth/')) window.dispatchEvent(new Event('ledger-signed-out'));
  if (!res.ok) {
    const told = await res.json().catch(() => null);
    // A device that only shows a copy (server/viewonly.js) refused a change: point at the strip that says so.
    if (told?.viewOnly) window.dispatchEvent(new Event('ledger-view-only'));
    // The answer's status and its other fields go with the error, so a page decides by a flag (duplicate, limit) or the
    // status, never by reading the sentence, which is in the device's language.
    const flags = told && typeof told === 'object' ? Object.fromEntries(Object.entries(told).filter(([k]) => !['message', 'name', 'stack', 'cause'].includes(k))) : {};
    throw Object.assign(new Error(told?.error || t("Couldn't reach the app's server.")), flags, { status: res.status });
  }
  if ((init?.method ?? 'GET') !== 'GET') askAppToCount();
  return res.json();
}

/** Inside the apps: after a change is saved (Sync now, a bank signed back in, a purchase edited), the app counts what
 *  needs fixing again, so the amber dot and the icon's number clear at once. One ask for a burst of changes. */
let countSoon: ReturnType<typeof setTimeout> | undefined;
function askAppToCount() {
  const h = (window as any).webkit?.messageHandlers?.ledger;
  if (!h || !(window as any).ledgerApp?.notify) return;
  clearTimeout(countSoon);
  countSoon = setTimeout(() => { try { h.postMessage({ type: 'notify-refresh' }); } catch { /* not inside the app */ } }, 1500);
}

// The last answer for each address, kept while the app is open. Going back to a
// page shows what it had straight away (no loading placeholder, no jump when the
// figures arrive) and then quietly brings it up to date.
// Nothing about signing in is kept, and everything is dropped on signing out.
const seen = new Map<string, unknown>();
const keep = (url: string) => !url.startsWith('/api/auth/');
export const forgetLoaded = () => seen.clear();
/** For the few places that load data themselves: the last answer for an address, and a way to note a new one. */
export const lastLoaded = <T = any>(url: string) => seen.get(url) as T | undefined;
export const noteLoaded = (url: string, data: unknown) => { seen.set(url, data); };
addEventListener('ledger-signed-out', forgetLoaded);

/** Loads a URL and reloads when it changes or when reload() is called. */
export function useData<T = any>(url: string) {
  const [data, setData] = useState<T | null>(() => (keep(url) ? (seen.get(url) as T) ?? null : null));
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    // A different address (another month, say) that has been seen before shows at once too.
    if (keep(url) && seen.has(url)) setData(seen.get(url) as T);
    // A request that fails outright is asked once more after a moment: a Ledger kept inside one of the apps can be
    // busy for a second or two (saving itself for iCloud), and without this the page kept showing the old figures.
    const got = (d: T) => { if (keep(url)) seen.set(url, d); if (live) { setData(d); setError(''); } };
    api<T>(url).then(got).catch(() => new Promise((r) => setTimeout(r, 1500)).then(() => api<T>(url)).then(got).catch((e) => live && setError(e.message)));
    return () => { live = false; };
  }, [url, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  // Something shown on many pages changed (a category's icon): every page asks again.
  useEffect(() => { addEventListener('ledger-refresh', reload); return () => removeEventListener('ledger-refresh', reload); }, [reload]);
  return { data, error, reload };
}

// The household's currency (server/money.js). Display only: the symbol and how numbers are grouped. The
// last one seen is kept on the device so the first screen is right before the server has answered. A
// US-dollar household is drawn exactly as before; another currency follows this device's own language.
let currencyNow = 'USD';
try { const c = localStorage.getItem('ledger-currency'); if (c && /^[A-Z]{3}$/.test(c)) currencyNow = c; } catch { /* private window */ }
let fmt0: Intl.NumberFormat, fmt2: Intl.NumberFormat;
function buildMoney() {
  // In English a US-dollar household is drawn the US way and another currency follows the device; a language
  // chosen in Ledger writes every currency its own way (1 234,56 $ in French).
  const where = lang() !== 'en' ? locale() : currencyNow === 'USD' ? 'en-US' : undefined;
  const make = (extra: Intl.NumberFormatOptions) => {
    try { return new Intl.NumberFormat(where, { style: 'currency', currency: currencyNow, currencyDisplay: 'narrowSymbol', ...extra }); }
    catch { return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', ...extra }); }
  };
  fmt0 = make({ maximumFractionDigits: 0 });
  fmt2 = make({});
}
buildMoney();
/** Called when the server says which currency the household uses. True when that changed what is drawn. */
export function setCurrency(code?: string) {
  if (!code || !/^[A-Z]{3}$/.test(code) || code === currencyNow) return false;
  currencyNow = code;
  try { localStorage.setItem('ledger-currency', code); } catch { /* private window */ }
  buildMoney();
  return true;
}
export const currencyCode = () => currencyNow;
export const currencySymbol = () => fmt0.formatToParts(0).find((p) => p.type === 'currency')?.value || '$';
export const money = (n: number) => fmt0.format(wholeOf(n));
/** A change in whole units with its sign: +$1,000 or −$250. Formatted whole by the currency's own rules, so a
 *  language that writes 1.000,00 is never cut short by trimming its decimals. */
export const signedWhole = (n: number) => (wholeOf(n) > 0 ? '+' : '') + fmt0.format(wholeOf(n));
export const cents = (n: number) => fmt2.format(n);
export const signed = (n: number) => (n > 0 ? '+' : '') + fmt2.format(n);
// The sign goes before the currency symbol, as money() writes it, never between the symbol and the figure.
export const compact = (n: number) => {
  const a = Math.abs(n), sign = n < 0 && wholeOf(a) !== 0 ? '-' : '';
  if (lang() !== 'en') {
    // Another language writes short figures its own way (1,2 k $), so the language's own compact form is used.
    try { return new Intl.NumberFormat(locale(), { style: 'currency', currency: currencyNow, currencyDisplay: 'narrowSymbol', notation: 'compact', maximumFractionDigits: a >= 1000 && a < 10000 ? 1 : 0 }).format(n < 0 && sign ? -a : a); } catch { /* falls through to the English form */ }
  }
  return a >= 1000 ? `${sign}${currencySymbol()}${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}k` : `${sign}${currencySymbol()}${wholeOf(a)}`;
};

const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d || 1);
};
export const monthLong = (m: string) => parse(m).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
export const monthShort = (m: string) => parse(m).toLocaleDateString(locale(), { month: 'short' });
/** A regular transfer out of checking, by where it goes (cashflow.js transferGoesTo); never an account's name. */
/** The same, or nothing when the row's own name already says where it goes ("Transfer to savings · to savings"). */
export const transferNote = (name: string, to?: string) => (to && to !== 'card' && to !== 'other' && name.toLowerCase().includes(to.replace(/s$/, '')) ? '' : transferWords(to));
export const transferWords = (to?: string) => t(({ card: 'card payment', loan: 'loan payment', savings: 'to savings', investment: 'to investments', other: 'transfer out' } as Record<string, string>)[to || 'card'] || 'card payment');
export const dayShort = (d: string) => parse(d).toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
export const dayLong = (d: string) => parse(d).toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' });
// The budget month (server/period.js): the calendar month unless the household moved its start day.
// A month is still named "2026-11" and means the one that starts in November.
// The account the household last typed a purchase onto, on any device (0 when it never has).
let addAccount = 0;
export function setAddAccount(id?: number) { addAccount = id && id > 0 ? Math.round(id) : 0; }
export const householdAddAccount = () => addAccount;
let budgetDay = 1;
export function setBudgetDay(d?: number) { budgetDay = d && d >= 1 && d <= 28 ? Math.round(d) : 1; }
export const budgetStartDay = () => budgetDay;

// Which dashboard arrangement this copy starts a device on: 'classic' for a household that had Ledger
// before the redesign, 'calm' for a new one (`/api/auth/status`, setting `dash_base`).
let dashStart: 'classic' | 'calm' = 'classic';
export function setDashBase(b?: string) { dashStart = b === 'calm' ? 'calm' : 'classic'; }
export const dashBase = () => dashStart;
/** The budget month running today. */
export const currentPeriod = () => {
  const d = new Date(), m = new Date(d.getFullYear(), d.getMonth() - (d.getDate() >= budgetDay ? 0 : 1), 1);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
};
const periodEnds = (m: string) => { const [y, mo] = m.split('-').map(Number); return [new Date(y, mo - 1, budgetDay), new Date(y, mo, budgetDay - 1)]; };
const md = (d: Date, year = false) => d.toLocaleDateString(locale(), { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) });
/** "November 2026", or "Nov 20 – Dec 19, 2026" when the budget month doesn't start on the 1st. */
export const periodLong = (m: string) => {
  if (budgetDay === 1) return monthLong(m);
  const [a, b] = periodEnds(m);
  return `${md(a, a.getFullYear() !== b.getFullYear())} – ${md(b, true)}`;
};
/** The short form for a phone's month menu: "Nov 2026", or "Nov 20 – Dec 19". */
export const periodShort = (m: string) => {
  if (budgetDay === 1) return `${monthShort(m)} ${m.slice(0, 4)}`;
  const [a, b] = periodEnds(m);
  return `${md(a)} – ${md(b)}`;
};
/** "Mar 2028" for a date that many months from now. */
export const monthsFromNow = (n: number) => {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  return d.toLocaleDateString(locale(), { month: 'short', year: 'numeric' });
};
export const duration = (n: number) =>
  n < 12 ? plural(n, '{n} month', '{n} months') : n % 12 ? t('{y} yr {m} mo', { y: Math.floor(n / 12), m: n % 12 }) : t('{y} yr', { y: Math.floor(n / 12) });
/** A share as a percentage: "35%" in English, "35 %" in French, each language's own way. */
export const pct = (n: number, digits = 0) => (lang() === 'en' ? `${(n * 100).toFixed(digits)}%` : new Intl.NumberFormat(locale(), { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n));
export const daysUntil =(d: string) => {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.round((parse(d).getTime() - now.getTime()) / 86400000);
};

// A photo taken from the "+" menu's "Take a photo", on its way to the reader on the Transactions page.
export const handoff: { photo: Blob | null } = { photo: null };

/**
 * "In the middle of something" for a while: the camera or a file picker is up, or a picture is on its
 * way to the reader. The auto-update holds off reloading until it passes (src/main.tsx), and if the
 * phone reloads the page by itself in that time (iPhones drop a page to make room for the camera)
 * the opening logo is not played over what you were doing. Kept in sessionStorage as well, because
 * a reload forgets everything else.
 */
export function busyFor(ms: number) {
  const until = Math.max(Date.now() + ms, (window as any).ledgerBusyUntil || 0);
  (window as any).ledgerBusyUntil = until;
  try { sessionStorage.setItem('ledger-busy-until', String(until)); } catch { /* private window */ }
}

/**
 * True when this page load is a reload in the middle of use, not Ledger being opened: something was
 * under way (busyFor), or the screen was touched in the last twenty seconds. A fresh open from the
 * home screen starts with an empty sessionStorage, so it is never one.
 */
export function midSession() {
  try {
    const now = Date.now();
    return now < Number(sessionStorage.getItem('ledger-busy-until') || 0) || now - Number(sessionStorage.getItem('ledger-touched-at') || 0) < 20_000;
  } catch { return false; }
}

/**
 * The household's side gig (self-employment income such as tutoring or VIPKid), from Settings.
 * `on` is false until the answer arrives, so gig-only parts of a page don't flash for a household without one.
 */
/** Whose account is whose (server/owners.js): the adults' names and what to call each group. */
export function useOwners() {
  const { data, reload } = useData<any>('/api/owners');
  const label = (who: string) => (who === 'you' ? (data?.names?.you || t('Mine')) : who === 'spouse' ? (data?.names?.spouse || t("My spouse's")) : t('Shared'));
  const possessive = (who: string) => (who === 'you' ? (data?.names?.you ? t("{name}'s", { name: data.names.you }) : t('Mine')) : who === 'spouse' ? (data?.names?.spouse ? t("{name}'s", { name: data.names.spouse }) : t("My spouse's")) : t('Shared'));
  const list: string[] = data ? Object.keys(data.groups) : [];
  return { data, reload, label, possessive, list, marked: !!data?.marked };
}

/** Whether the tax section is in use. A household outside the United States can switch it off in Settings. */
export function useTaxes() {
  const { data, reload } = useData<{ on: boolean }>('/api/tax/on');
  useEffect(() => { addEventListener('ledger-taxes', reload); return () => removeEventListener('ledger-taxes', reload); }, [reload]);
  return data ? data.on : true;
}
export async function setTaxes(on: boolean) {
  await api('/api/tax/on', { method: 'PUT', body: { on } });
  forgetLoaded();
  dispatchEvent(new Event('ledger-taxes')); dispatchEvent(new Event('ledger-refresh'));
}

/**
 * How the AI features are reached here. `claude` is false only where the household uses another AI (the one set up
 * in its Home Assistant, or a service chosen in Settings with its own key, `via` 'ha' or 'other') and that AI isn't
 * Claude: the app then drops Claude's name, and the CFO is the "Chief Financial Officer".
 * `plain` means the CFO answers the basic way, through that other AI.
 */
export function useAi() {
  const { data } = useData<{ ready: boolean; plain?: boolean; claude?: boolean; aiName?: string; via?: '' | 'ha' | 'other'; to?: string }>('/api/cfo');
  return { claude: data ? data.claude !== false : true, plain: !!data?.plain, name: data?.aiName || 'Claude', via: data?.via || '', to: data?.to || 'Anthropic' };
}

export function useGig() {
  const { data, reload } = useData<{ on: boolean; name: string; match: string; classes: boolean; teachers: number; two: boolean; who: string; cash: number; extras: { id: number; name: string; match: string; who: string; cash: number; costs: number }[] }>('/api/gig');
  // Every part of the app that shows the gig hears when Settings changes it.
  useEffect(() => { addEventListener('ledger-gig', reload); return () => removeEventListener('ledger-gig', reload); }, [reload]);
  return { on: !!data?.on, name: data?.name || t('Side gig'), match: data?.match || '', classes: !!data?.classes, teachers: data?.teachers || 0, two: !!data?.two, who: data?.who || 'you', cash: data?.cash || 0, extras: data?.extras || [], loaded: !!data, reload };
}
