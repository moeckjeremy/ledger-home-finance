import { at } from './base';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import { applyLook, readLook } from './appearance';
import { busyFor } from './lib';
import { watchComeBack } from './comeBack';

// The private error log (server/errorlog.js): the page's own errors are noted on this copy, never sent anywhere else.
// Only errors from Ledger's own scripts (not a browser extension's), at most one a second.
{
  let last = 0;
  const note = (message: string, file?: string) => {
    if (file && !file.startsWith(location.origin)) return;
    if (/ResizeObserver loop/.test(message)) return;
    const now = Date.now(); if (now - last < 1000) return; last = now;
    fetch(at('/api/errors'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'page', where: location.hash || '#', message: message.slice(0, 300) }) }).catch(() => {});
  };
  addEventListener('error', (e) => note(e.message || 'A page error', e.filename));
  addEventListener('unhandledrejection', (e) => note(String((e.reason && e.reason.message) || e.reason || 'A page error')));
}

// The holiday backdrop is a standalone file (public/seasonal-backdrop.js) so it can be
// reused elsewhere. On its own it appears only around holidays, not for the plain seasons; the
// choice on the Connections page is remembered on this device.
const read = (k: string, d: string) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const script = document.createElement('script');
script.type = 'module';
script.src = at('/seasonal-backdrop.js');
document.head.append(script);
const backdrop = document.createElement('seasonal-backdrop');
backdrop.setAttribute('only', 'newyear valentines stpatricks easter july4 halloween thanksgiving christmas');
// How long the fade between pages takes, chosen in Connections, "Appearance".
document.documentElement.style.setProperty('--page-fade', `${Number(read('ledger-page-fade', '0.2')) || 0.2}s`);
// The holiday characters stand in the empty foot of the side menu. The phone has no side menu and
// shows none (they crowded it there); it keeps the fireworks, which are behind the page.
backdrop.setAttribute('stage', '.sidebar');
backdrop.setAttribute('motion', read('ledger-backdrop-motion', 'on'));
const phone = matchMedia('(max-width: 760px)').matches;
// The drawn characters are no longer asked for in the app: a greeting stands at the foot of the side menu instead
// (src/Greeting.tsx). Fireworks, which are behind the page, stay with the same switch.
backdrop.setAttribute('characters', read('ledger-backdrop-characters', 'on') === 'off' ? 'off' : 'fireworks');
// Fireworks stay, set high in the sky and softened so they sit behind the cards quietly.
backdrop.setAttribute('fireworks', 'soft');
// The sun or moon sits level with the page's title, in the open band beside it, on a computer (in the app only).
backdrop.setAttribute('body', '.topbar');
document.body.prepend(backdrop);
// The backdrop, colors and typeface chosen in Settings, "Appearance".
// A device that has never chosen starts with this copy's own default, which the server gives
// ('none', plain Onyx, on a hosted family copy; the holiday scenes otherwise). The very first visit
// doesn't know it yet, so it starts plain and the answer arrives a moment later.
const chosen = read('ledger-backdrop', ''), known = read('ledger-look-default', '');
applyLook(chosen || known ? readLook() : { ...readLook(), backdrop: 'none' });
if (!chosen) {
  fetch('/api/auth/status').then((r) => r.json()).then((s) => {
    if (!['none', 'auto'].includes(s?.look)) return;
    try { localStorage.setItem('ledger-look-default', s.look); } catch { /* private window */ }
    if (s.look !== known || !known) applyLook();
  }).catch(() => { if (!known) applyLook(); });
}

document.addEventListener('touchstart', () => {}, { passive: true });

// When the screen was last touched, and whether a file picker or the camera is up: both are read at
// the next page load (midSession in src/lib.ts) to tell a reload in the middle of use from Ledger
// being opened, so the phone's opening logo plays only for the second. Every file box in the app is
// covered here, whichever page it is on.
let touchedAt = 0;
// Inside Ledger's iPhone app, a tap on the menu, the + button or a choice in either asks the phone
// for its own small tap. One message to the app; nothing is drawn or changed in the page for it.
// (This is not the Safari trick tried and removed on 2026-11-17, which flipped a hidden switch on
// every tap and made the phone lag. Outside the app this does nothing at all.)
addEventListener('pointerdown', (e) => {
  const app = (window as any).webkit?.messageHandlers?.ledger;
  if (!app || !(window as any).ledgerApp) return;
  const hit = (e.target as HTMLElement | null)?.closest?.('.pmenu-btn, .pmenu-sheet a, .pmenu-mid, .fab, .fab-menu a, .fab-menu button, .fab-menu label, .sheet button');
  if (hit) { try { app.postMessage({ type: 'haptic', kind: hit.matches('.pmenu-btn, .fab') ? 'medium' : 'select' }); } catch { /* not in the app */ } }
}, { passive: true });
// The same small tap when something is saved or added: the main button of a form or card (Save, Add, Record it,
// Save all, Connect). It is asked for on the click itself, so a disabled button or a press that slides off asks
// for nothing. Only inside the iPhone app; a Mac has nothing to tap with.
addEventListener('click', (e) => {
  const app = (window as any).webkit?.messageHandlers?.ledger;
  if (!app || !(window as any).ledgerApp || (window as any).ledgerApp.mac) return;
  const hit = (e.target as HTMLElement | null)?.closest?.('button.primary, button[type="submit"]') as HTMLButtonElement | null;
  if (hit && !hit.disabled && !hit.closest('.tour-card, .fab-menu, .pmenu')) { try { app.postMessage({ type: 'haptic', kind: 'light' }); } catch { /* not in the app */ } }
}, { capture: true, passive: true });
addEventListener('pointerdown', () => {
  const now = Date.now();
  if (now - touchedAt < 2000) return;
  touchedAt = now;
  try { sessionStorage.setItem('ledger-touched-at', String(now)); } catch { /* private window */ }
}, { passive: true, capture: true });
const fileBox = (el: EventTarget | null) => {
  const t = el as HTMLElement | null;
  if (!t?.closest) return false;
  if (t.matches('input[type="file"]')) return true;
  const label = t.closest('label') as HTMLLabelElement | null;
  return !!label?.control?.matches('input[type="file"]') || !!label?.querySelector('input[type="file"]');
};
document.addEventListener('click', (e) => { if (fileBox(e.target)) busyFor(180_000); }, true);
document.addEventListener('change', (e) => { if ((e.target as HTMLElement | null)?.matches?.('input[type="file"]')) busyFor(60_000); }, true);

// Updates arrive by themselves. The server gives each build a fingerprint (/version.json); an open
// copy asks for it every few minutes and whenever it comes back into view, and once it differs from
// the one this page was loaded with, the page reloads at a moment that won't interrupt: when it is
// in the background, when you come back to it, or when you next move to another page. Never while
// you're typing in a box or have a window open, and at most once a minute in case something goes wrong.
let loadedBuild = '', updateWaiting = false;
// (ledgerBusyUntil: set while the phone's camera is open for "Take a photo", so a reload can't throw the picture away.)
const midTask = () => Date.now() < ((window as any).ledgerBusyUntil || 0) || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') || !!document.querySelector('.ask-layer, .menu-layer, .logo-dialog-overlay, .undo-toast, .about-overlay, .cfo-overlay.open, .setup, .tour-layer, .sheet-layer, .add-form, .bill-cal-test, .change-form, .value-how, .split-form, .statement-check, .cc-form, .card-credits .set-balance, .outlook-edit, .holding-form, .bring-in, .add-account.open, .bill-rename, .logo-draw, .scan-rows, .other-review .add-actions, .other-ai-typing');
const takeUpdate = () => {
  if (!updateWaiting || midTask()) return;
  try { const last = Number(sessionStorage.getItem('ledger-updated-at')) || 0; if (Date.now() - last < 60_000) return; sessionStorage.setItem('ledger-updated-at', String(Date.now())); } catch { /* private window: reload anyway */ }
  location.reload();
};
const checkBuild = async () => {
  try {
    const { build } = await (await fetch('/version.json', { cache: 'no-store' })).json();
    if (!build) return;
    if (!loadedBuild) loadedBuild = build; else if (build !== loadedBuild) updateWaiting = true;
  } catch { /* offline, or the server is restarting: try again later */ }
  if (document.hidden) takeUpdate();
};
checkBuild();
setInterval(checkBuild, 5 * 60_000);
document.addEventListener('visibilitychange', () => { if (document.hidden) takeUpdate(); else checkBuild().then(takeUpdate); });
addEventListener('hashchange', () => setTimeout(takeUpdate, 0));
// The same care for figures the server changed by itself (a bank reading): asked again on coming back, never mid-task.
watchComeBack(midTask);

// A screen with a strip down one side for its clock and camera, wide enough to hold the Menu and + buttons (the iPhone
// Duo's outer screen, about 84 points): `html[data-rail]` moves them into it (styles.css). An invisible probe as wide
// as each side's inset is watched, because the insets arrive after the page has loaded and change when the phone is
// folded, neither of which is a window resize.
{
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;width:env(safe-area-inset-right,0px);height:env(safe-area-inset-left,0px)';
  document.body.append(probe);
  const railCheck = () => {
    const { width: right, height: left } = probe.getBoundingClientRect();
    const rail = right >= 64 ? 'right' : left >= 64 ? 'left' : '';
    if ((document.documentElement.dataset.rail || '') !== rail) {
      if (rail) document.documentElement.dataset.rail = rail; else delete document.documentElement.dataset.rail;
    }
  };
  railCheck();
  if (typeof ResizeObserver === 'function') new ResizeObserver(railCheck).observe(probe);
  addEventListener('resize', railCheck);
}
// An iPhone of any width zooms the page into a text box with lettering under 16px (styles.css keeps them 16px there).
if (/iPhone|iPod/.test(navigator.userAgent)) document.documentElement.dataset.iphone = '';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// A checkbox the person has just checked gets the class its one small bounce hangs on (styles: .popped);
// boxes already checked when a page draws stay still.
addEventListener('change', (e) => {
  const box = e.target as HTMLInputElement | null;
  if (box?.type !== 'checkbox' || !box.checked) return;
  // Where the bounce would not run (less motion asked for, or the tour is up) the class is never added: left on,
  // it would bounce late, when the tour closes.
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.querySelector('.tour-layer')) return;
  box.classList.remove('popped');
  void box.offsetWidth;
  box.classList.add('popped');
  box.addEventListener('animationend', () => box.classList.remove('popped'), { once: true });
}, true);

// On a computer, cards catch the light: a soft sheen follows the pointer across whichever
// card it is over, and the dashboard's headline tiles lean a few degrees toward it. Touch
// screens and anyone who has asked their device for less motion are left alone.
if (matchMedia('(hover: hover) and (pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let lit: HTMLElement | null = null;
  const clear = () => { if (lit) { lit.classList.remove('lit'); lit.style.removeProperty('--tx'); lit.style.removeProperty('--ty'); lit = null; } };
  addEventListener('pointermove', (e) => {
    const el = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('.strip-tile, .tile, .card, .fold');
    if (el !== lit) { clear(); lit = el ?? null; lit?.classList.add('lit'); }
    if (!lit) return;
    const r = lit.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    lit.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
    lit.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
    if (lit.matches('.strip-tile, .tile')) { lit.style.setProperty('--tx', `${((0.5 - y) * 5).toFixed(2)}deg`); lit.style.setProperty('--ty', `${((x - 0.5) * 6).toFixed(2)}deg`); }
  }, { passive: true });
  document.addEventListener('pointerleave', clear);
}

// The choices inside the phone's Menu dial and the + menu act when the finger lifts (reported on
// a phone: after the Menu button itself was cured, its choices still sometimes stuck the same way). An
// iPhone can register a touch that lands and lifts on a link and still withhold the click that should follow.
// So a touch that lifts quickly where it landed on one of these links sends the click for it at once, and
// the phone's own click, if it does arrive, is dropped so nothing happens twice. Only these two menus: the
// rest of the app keeps the phone's own click (the sticking was reported only in the menus), and "Read a
// receipt" is a label, not a link, because the camera needs the phone's own click.
{
  const CHOICE = '.pmenu-sheet a, .fab-menu a';
  let down: { el: Element; x: number; y: number; t: number } | null = null;
  let sent: { el: Element; t: number } | null = null;
  const choice = (t: EventTarget | null) => (t instanceof Element ? t.closest(CHOICE) : null);
  addEventListener('pointerdown', (e) => { const el = e.pointerType === 'touch' ? choice(e.target) : null; down = el ? { el, x: e.clientX, y: e.clientY, t: Date.now() } : null; }, { capture: true, passive: true });
  addEventListener('pointercancel', () => { down = null; }, { capture: true, passive: true });
  addEventListener('pointerup', (e) => {
    const d = down; down = null;
    if (!d || e.pointerType !== 'touch' || Date.now() - d.t > 800 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 16 || !d.el.isConnected) return;
    sent = { el: d.el, t: Date.now() };
    (d.el as HTMLElement).click();
  }, { capture: true, passive: true });
  addEventListener('click', (e) => {
    if (!e.isTrusted || !sent || Date.now() - sent.t > 800) return;
    // The phone's own click for a press already acted on. The menu has usually closed by now, so the click
    // may land on whatever was underneath: it is dropped wherever it lands, once.
    e.stopImmediatePropagation(); e.preventDefault(); sent = null;
  }, { capture: true });
}

// On a phone, the Menu pill and the + button step aside while something is being typed: with the
// keyboard up they would otherwise float in the middle of the screen, over what is being typed into.
// They step aside only while the keyboard is really up (2026-12-02): a box that takes the focus by
// itself as a page opens, such as the password box on Settings where no password is set, brings up
// no keyboard, and used to leave the page with neither button until something else was touched.
{
  const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'file', 'range', 'color'].includes(el.type)));
  const vv = (window as any).visualViewport as { height: number; addEventListener: (t: string, f: () => void) => void } | undefined;
  const keyboardUp = () => !!vv && innerHeight - vv.height > 80;
  let touched = 0;
  addEventListener('pointerdown', () => { touched = Date.now(); }, { passive: true, capture: true });
  const settle = () => {
    const on = innerWidth <= 760 && typing(document.activeElement) && (vv ? keyboardUp() : Date.now() - touched < 1500);
    if (on) document.documentElement.classList.add('typing');
    return on;
  };
  // The keyboard takes a moment to rise after a tap, so look a few times; and whenever the visible area changes.
  addEventListener('focusin', (e) => { if (innerWidth <= 760 && typing(e.target)) for (const ms of [0, 150, 350, 700]) setTimeout(settle, ms); });
  vv?.addEventListener('resize', () => { if (!settle() && !keyboardUp() && document.documentElement.classList.contains('typing')) { document.documentElement.classList.remove('typing'); try { scrollBy(0, 1); scrollBy(0, -1); } catch { /* nothing to nudge */ } } });
  // The buttons come back only once the keyboard has finished going away (the visible area is back to the
  // window's height, or 0.9 seconds at most). Shown sooner, an iPhone leaves them stranded partway up the
  // screen until the next scroll; a one-dot scroll nudge then makes it place them afresh.
  addEventListener('focusout', () => {
    const t0 = Date.now();
    const back = () => {
      if (typing(document.activeElement) && keyboardUp()) return;
      // Nothing to put back unless the buttons had stepped aside. Without this, leaving a box that never had the
      // keyboard up (one that took the focus by itself) nudged the page mid-touch, and an iPhone drops the press
      // of whatever was being touched: the Menu button buzzed but did not open (seen on a phone).
      if (!document.documentElement.classList.contains('typing')) return;
      if (keyboardUp() && Date.now() - t0 < 900) { setTimeout(back, 80); return; }
      document.documentElement.classList.remove('typing');
      if (innerWidth <= 760) { try { scrollBy(0, 1); scrollBy(0, -1); } catch { /* nothing to nudge */ } }
    };
    setTimeout(back, 60);
  });
}
