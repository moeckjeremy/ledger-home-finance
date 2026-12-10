// How the app looks on this device: the backdrop (a holiday scene, a still
// colorway or your own colors), light or dark, the color of the text, the
// accent color and the typeface. All of it is kept in this browser only
// (localStorage), so a phone and a computer can each look different.

import { photoTone, readPhotoMeta, showPhoto } from './photo';
import { readTeam, showTeam, teamTone } from './team';

export type Look = {
  /** A backdrop id: 'auto' (holidays only), 'auto-seasons', 'none' (the plain look, shown as Onyx or Ivory), a holiday or season, a colorway, 'custom', or 'photo' (a picture of your own, kept on this device: src/photo.ts). */
  backdrop: string;
  /** For 'custom': one color is solid, two to four are blended. */
  colors: string[];
  /** For 'custom': the direction of the blend, in degrees. */
  angle: number;
  scheme: 'auto' | 'light' | 'dark';
  /** Text color as #rrggbb, or '' for the usual one. */
  ink: string;
  /** Accent color as #rrggbb, or '' to follow the backdrop. */
  accent: string;
  font: string;
};

/** The holidays this household has checked (the server's answer, kept for the next start). */
export const HOLIDAY_NAMES: [string, string][] = [['newyear', "New Year's"], ['lunar', 'Lunar New Year'], ['valentines', "Valentine's Day"], ['stpatricks', "St. Patrick's Day"], ['eid', 'Eid al-Fitr'], ['easter', 'Easter'], ['july4', 'Fourth of July'], ['halloween', 'Halloween'], ['muertos', 'Día de los Muertos'], ['diwali', 'Diwali'], ['thanksgiving', 'Thanksgiving'], ['hanukkah', 'Hanukkah'], ['christmas', 'Christmas'], ['kwanzaa', 'Kwanzaa']];
// The eight Ledger began with: what a device assumes before the server has answered. The six added on 2026-12-01 are never assumed.
const FIRST_HOLIDAYS = 'newyear valentines stpatricks easter july4 halloween thanksgiving christmas';
export function holidays(): string {
  try { const v = localStorage.getItem('ledger-holidays'); return v == null ? FIRST_HOLIDAYS : v; } catch { return ''; }
}
export function setHolidays(list: string) { try { localStorage.setItem('ledger-holidays', list); } catch { /* private window */ } }

export const DEFAULT_LOOK: Look = { backdrop: 'auto', colors: ['#1b2450', '#6a4fd8'], angle: 160, scheme: 'auto', ink: '', accent: '', font: 'system' };
// What "Back to the standard look" in Settings returns to on every copy: plain Onyx, with the usual colors and
// typeface (The owner, 2026-11-18: "it's the cleanest look available"). Where a device starts before anyone chooses
// is a separate thing (`ledger-look-default`: Onyx on a family copy, the holiday scenes on his own).
export const STANDARD_LOOK: Look = { ...DEFAULT_LOOK, backdrop: 'none' };

/** The still colorways in public/seasonal-backdrop.js, with the colors shown on their buttons. Keep the ids in step with that file. */
export const COLORWAYS: { id: string; label: string; light: string[]; dark: string[] }[] = [
  { id: 'midnight', label: 'Midnight', light: ['#eef2fb', '#c2cfee'], dark: ['#0f1730', '#3a5fd0'] },
  { id: 'aurora', label: 'Aurora', light: ['#d3f0e8', '#dcd9f5'], dark: ['#0d2a2a', '#7a5fe0'] },
  { id: 'sunset', label: 'Sunset', light: ['#ffd9c2', '#f4c6dc'], dark: ['#3a1730', '#f0784a'] },
  { id: 'ocean', label: 'Ocean', light: ['#cfeaf6', '#bfdcf0'], dark: ['#0a2a44', '#2fa4d8'] },
  { id: 'forest', label: 'Forest', light: ['#d6ecd8', '#c9dcc0'], dark: ['#12281a', '#3fa66b'] },
  { id: 'rose', label: 'Rose', light: ['#f8d8e2', '#ecd0ea'], dark: ['#34162a', '#d8628a'] },
  { id: 'lavender', label: 'Lavender', light: ['#e2dbf8', '#d3dcf5'], dark: ['#1e1a3c', '#8f7ae8'] },
  { id: 'sand', label: 'Sand', light: ['#efe2cc', '#e2ceb0'], dark: ['#2a2016', '#c08a4a'] },
  { id: 'slate', label: 'Slate', light: ['#e1e6ec', '#cfd6df'], dark: ['#181c24', '#6f8fb8'] },
  { id: 'ember', label: 'Ember', light: ['#f6d6c8', '#eec0a8'], dark: ['#34120c', '#e05a3a'] },
  // Claude's own, at the owner's invitation (2026-11-28: "You can create your own dark theme if you like"): a night-blue page with copper for the accent.
  { id: 'copper', label: 'Copper', light: ['#ece3da', '#dcc9b8'], dark: ['#131a25', '#d98a5b'] },
];

export const FONTS: { id: string; label: string; stack: string }[] = [
  { id: 'system', label: 'Standard', stack: '' },
  { id: 'rounded', label: 'Rounded', stack: "ui-rounded, 'SF Pro Rounded', 'Arial Rounded MT Bold', 'Nunito', system-ui, sans-serif" },
  { id: 'humanist', label: 'Avenir', stack: "'Avenir Next', Avenir, 'Segoe UI', 'Gill Sans', system-ui, sans-serif" },
  { id: 'serif', label: 'Serif', stack: "ui-serif, 'New York', 'Iowan Old Style', Georgia, serif" },
  { id: 'classic', label: 'Classic (Georgia)', stack: "Georgia, 'Times New Roman', serif" },
  { id: 'mono', label: 'Typewriter', stack: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace" },
];

/** Colors offered as quick choices for the accent and the text. */
export const ACCENTS = ['#4a93ea', '#2fbfa5', '#3fa66b', '#e0a13a', '#f0784a', '#e05a5a', '#d8628a', '#8f7ae8'];
export const INKS = ['#ffffff', '#f3ead8', '#cfe3ff', '#d8f3e4', '#17171b', '#2a2233', '#1d2a44', '#2b1d12'];

const HEX = /^#[0-9a-f]{6}$/i;
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window: applies until reload */ } };

export function readLook(): Look {
  let colors = DEFAULT_LOOK.colors;
  try { const c = JSON.parse(get('ledger-custom-colors') || 'null'); if (Array.isArray(c) && c.length && c.every((x) => HEX.test(x))) colors = c.slice(0, 4); } catch { /* keep the default */ }
  const scheme = get('ledger-scheme');
  const hex = (k: string) => { const v = get(k) || ''; return HEX.test(v) ? v : ''; };
  return {
    // Your choice on this device; else this copy's starting look (kept from the server by src/main.tsx); else the holiday scenes.
    backdrop: get('ledger-backdrop') || get('ledger-look-default') || 'auto',
    colors,
    angle: Number(get('ledger-custom-angle')) || 160,
    // Unless light or dark was chosen here, it follows the device (The owner, 2026-11-19: keep it on the phone's preference).
    scheme: scheme === 'light' || scheme === 'dark' ? scheme : 'auto',
    ink: hex('ledger-ink'),
    accent: hex('ledger-accent'),
    font: FONTS.some((f) => f.id === get('ledger-font')) ? (get('ledger-font') as string) : 'system',
  };
}

const luminance = (hex: string) => { const n = parseInt(hex.slice(1), 16); return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
/** Whether your own backdrop colors are dark enough to need light text. */
export const customIsDark = (colors: string[]) => colors.reduce((a, c) => a + luminance(c), 0) / colors.length < 0.5;

/** Puts a look into effect. */
// ---- Display size ----------------------------------------------------------------------------
// How large the whole app is drawn on this device (localStorage `ledger-size`). "auto" suits the
// screen: standard up to a laptop-sized window, larger on a big desktop monitor, where the standard
// size reads small from a normal sitting distance (The owner, comparing a family copy with his own on a
// 27-inch iMac). It is applied as the CSS variable --zoom, which `.shell` and the sign-in card use.
export const SIZES: [id: string, label: string][] = [['auto', 'Automatic (suits this screen)'], ['1', 'Standard'], ['1.15', 'Large'], ['1.3', 'Larger'], ['1.5', 'Largest']];
export function readSize(): string {
  try { const v = localStorage.getItem('ledger-size') || 'auto'; return SIZES.some(([id]) => id === v) ? v : 'auto'; } catch { return 'auto'; }
}
export function applySize(choice: string = readSize()) {
  let zoom = Number(choice);
  if (choice === 'auto' || !Number.isFinite(zoom)) {
    // The app's layout is at most about 2300 pixels wide. In a window wider than that it is drawn
    // larger until it fills the window, up to one and a half times. Because the window's width is
    // measured in the browser's own (possibly zoomed) pixels, the result looks the same on a given
    // screen whether the browser is zoomed in, out or not at all: a zoomed-in browser gets less from
    // the app, a zoomed-out one more. (The first version stepped at 1800 and 2300 and stood aside for
    // a zoomed browser; the owner's trial copy, whose browser was zoomed out a little, got almost nothing.)
    zoom = Math.min(1.5, Math.max(1, Math.round((innerWidth / 2300) * 100) / 100));
  }
  // Inside the iPhone and iPad app, "Automatic" also follows the device's own text size (Settings, Display,
  // Text Size): the app hands over how much larger or smaller than usual it is (`ledgerApp.text`). A phone
  // is narrow, so it is held to a fifth larger there; a size the person chose in Ledger is left as chosen.
  if (choice === 'auto') {
    const text = Number((window as any).ledgerApp?.text) || 1;
    zoom = Math.round(zoom * Math.min(innerWidth <= 760 ? 1.2 : 1.4, Math.max(0.9, text)) * 100) / 100;
  }
  document.documentElement.style.setProperty('--zoom', String(zoom));
}
export function saveSize(choice: string) {
  try { localStorage.setItem('ledger-size', choice); } catch { /* private window: applies until reload */ }
  applySize(choice);
}
let sizeWatching = false;

export function applyLook(look: Look = readLook()) {
  applySize();
  if (!sizeWatching) { sizeWatching = true; addEventListener('resize', () => applySize()); addEventListener('ledger-app-changed', () => applySize()); }
  const root = document.documentElement;
  const el = document.querySelector('seasonal-backdrop');
  // A photo of your own: the backdrop is given colors taken from the picture (they show for the moment
  // before it loads, and tint the glass), and the picture itself is laid over them. With no picture
  // measured on this device (storage cleared, or the choice came from elsewhere) it is the plain look.
  const meta = look.backdrop === 'photo' ? readPhotoMeta() : null;
  const photo = meta ? photoTone(meta, look.scheme) : null;
  if (look.backdrop === 'photo' && !photo) look = { ...look, backdrop: 'none' };
  showPhoto(photo);
  // The Team Theme (src/team.ts): the backdrop is given colors taken from the logo, and the logo is laid soft behind the page.
  const team = look.backdrop === 'team' ? readTeam() : null;
  // A team's look is light or dark as chosen under "Light or dark", or as the device is set when that is on automatic.
  const teamLight = look.scheme === 'light' || (look.scheme === 'auto' && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches);
  const tone = team ? teamTone(team, teamLight) : null;
  if (look.backdrop === 'team' && !tone) look = { ...look, backdrop: 'none' };
  // The page is marked light or dark before the logo is drawn, since which logo is used depends on it.
  if (tone) document.documentElement.dataset.scheme = tone.light ? 'light' : 'dark';
  showTeam(team, !!tone?.light);
  if (el) {
    if (photo) { el.setAttribute('colors', photo.colors.join(',')); el.setAttribute('angle', '180'); }
    if (tone) { el.setAttribute('colors', tone.colors.join(',')); el.setAttribute('angle', '160'); }
    const taken = photo?.accent || tone?.accent || '';
    if (taken && !look.accent) el.setAttribute('accent', taken); else el.removeAttribute('accent');
    if (look.backdrop === 'custom') { el.setAttribute('colors', look.colors.join(',')); el.setAttribute('angle', String(look.angle)); }
    el.setAttribute('scheme', look.scheme);
    // "Holidays only" limits the automatic choice to these; "holidays and seasons" lets it pick a season in between.
    // Automatic shows only the holidays the household has checked; "seasons and holidays" adds the four seasons.
    // (An empty list would mean "anything", so a household with none checked gets a word that matches nothing.)
    const days = holidays();
    el.setAttribute('only', (look.backdrop === 'auto-seasons' ? `spring summer autumn winter ${days}` : days).trim() || 'nothing');
    el.setAttribute('theme', photo || tone ? 'custom' : look.backdrop === 'auto-seasons' ? 'auto' : look.backdrop);
  }
  // Light or dark: your choice; or, with your own colors, whichever suits them; or else the device's setting.
  const scheme = tone ? (tone.light ? 'light' : 'dark') : photo ? (photo.dark ? 'dark' : 'light') : look.backdrop === 'custom' ? (customIsDark(look.colors) ? 'dark' : 'light') : look.scheme;
  if (scheme === 'auto') delete root.dataset.scheme; else root.dataset.scheme = scheme;
  const set = (name: string, value: string) => (value ? root.style.setProperty(name, value) : root.style.removeProperty(name));
  set('--ink', look.ink);
  set('--ink2', look.ink && `color-mix(in srgb, ${look.ink} 78%, transparent)`);
  set('--ink3', look.ink && `color-mix(in srgb, ${look.ink} 58%, transparent)`);
  set('--accent', look.accent);
  set('--bad', tone?.bad || '');
  set('--series2', tone?.series2 || '');
  set('--team-deep', tone?.deep || '');
  set('--team-dark', tone?.dark || '');
  set('--good', tone?.good || '');
  set('--font', FONTS.find((f) => f.id === look.font)?.stack || '');
  // The strip at the top of a phone's screen (behind the clock) takes its color from the page. For a look
  // made of chosen colors (a team, a photo, your own colors) it is told that color outright, and told
  // again whenever the look changes: left to itself the phone kept the color of whatever was showing when
  // the app opened, so switching teams left a strip in the old team's color (the owner's phone, 2026-11-28).
  const bar = tone ? tone.colors[0] : photo ? photo.colors[0] : look.backdrop === 'custom' ? look.colors[0] : '';
  let strip = document.querySelector<HTMLMetaElement>('meta[name="theme-color"][data-look]');
  if (bar) {
    if (!strip) { strip = document.createElement('meta'); strip.name = 'theme-color'; strip.dataset.look = ''; document.head.prepend(strip); }
    strip.content = bar;
  } else strip?.remove();
  root.style.backgroundColor = bar;
  // Inside the iPhone app that strip is the app's own, not the page's, and it stayed the plain near-black under a team's
  // red (his mom's phone, 2026-12-09): tell the app the color too, or '' for the plain look.
  try { (window as any).webkit?.messageHandlers?.ledger?.postMessage({ type: 'strip', color: bar }); } catch { /* not inside the app */ }
}

/** Changes part of the look, remembers it on this device and applies it. */
export function saveLook(change: Partial<Look>): Look {
  // Onyx and Ivory are the plain look in dark and in light, so choosing one sets light or dark. That choice
  // belongs to the plain look alone: the next theme chosen goes back to following the device, unless light
  // or dark was picked on purpose inside a theme.
  const c = { ...change };
  if ('backdrop' in c) {
    if (c.backdrop === 'none' && c.scheme && c.scheme !== 'auto') put('ledger-scheme-plain', '1');
    else if (c.backdrop !== 'none' && get('ledger-scheme-plain') === '1') { if (!('scheme' in c)) c.scheme = 'auto'; put('ledger-scheme-plain', ''); }
  } else if ('scheme' in c) put('ledger-scheme-plain', '');
  const look = { ...readLook(), ...c };
  put('ledger-backdrop', look.backdrop);
  put('ledger-custom-colors', JSON.stringify(look.colors));
  put('ledger-custom-angle', String(look.angle));
  put('ledger-scheme', look.scheme);
  put('ledger-ink', look.ink);
  put('ledger-accent', look.accent);
  put('ledger-font', look.font);
  applyLook(look);
  dispatchEvent(new Event('ledger-look'));
  return look;
}
