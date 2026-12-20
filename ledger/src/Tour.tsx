import { placeOnPhone } from './tourPlace';
import { at, setPage } from './base';
import { cloneElement, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GuideLink } from './GuideLink';
import { nextLight } from './tourLight';
import { stopHold } from './go';
import { t, lang } from './i18n';

/**
 * The guided tour: a walk through each page.
 * The screen dims except for one thing at a time, with a small card beside it saying what it is for.
 * Next moves on, changing page by itself. It only points and explains: the screen underneath can't be
 * pressed while it is up, so nothing is changed by taking it.
 *
 * Every stop points at something each copy has whatever the household entered (the menu, the + button,
 * a page's own heading, the starter categories), and is worded for an empty copy. If the thing a stop
 * points at can't be found, the card is shown in the middle of the screen without a highlight, so the
 * tour never gets stuck. When a page or button changes, check its stop here (and About, as always).
 *
 * It starts by itself once, after a new household finishes the setup guide (`ledger-tour-due`, set in
 * App), and from "Take the tour" in About and Settings (the `ledger-tour` event). Kept per device.
 */
type Stop = {
  page?: string;          // the page to be on
  at?: string;            // what to light up (CSS selector; the first one visible is used)
  atPhone?: string;       // the same on a phone, where the side menu is the Menu button
  open?: 'add' | 'cfo';   // open the + menu, or the CFO's panel, while this stop shows
  noAiText?: string;      // said instead on a copy whose AI isn't switched on yet
  title: string;
  text: string;
  phoneText?: string;
  guide?: string;         // one of the drawn guides (GuideLink.tsx), offered as "Show me how" in the card; it takes a film's place
  clip?: string;          // a short silent film of the thing being done, offered as "Watch it" in the card (files in public/tour)
};

/** The short tour, in order: these stops' titles. Everything else is behind "Show me everything". */
// The titles stay in English here: they name the stops (SHORT), and are translated where they are shown.
const SHORT = ['A quick look around', 'Dashboard', 'The + button', 'Transactions', 'Budgets', 'Recurring', 'Settings', 'Ask your CFO'];
const ALL_STOPS: Stop[] = [
  { title: 'A quick look around', text: t("This takes about a minute and shows you around. Nothing you tap here changes anything. You can leave at any point, and take it again from About.") },
  { at: '.sidebar', atPhone: '.pmenu-btn', title: 'The menu', text: t('Every page is one click away here. The tour visits each of them in turn.'), phoneText: t('Menu opens every page, with Ask your CFO in the middle. The tour visits each of them in turn.') },
  { page: 'dashboard', at: '.lead-top, [data-mod="outlook"], .strip, .page-title', title: 'Dashboard', text: t("Your home page: what's left before payday, what's in checking, and how spending is going against your budgets. It fills in as your money comes in.") },
  { page: 'dashboard', at: '.month', title: 'Choosing a month', text: t('Dashboard, Transactions and Budgets show one month at a time. Change the month here.') },
  { page: 'dashboard', at: '.fab-wrap', open: 'add', title: 'The + button', text: t('The + adds things: a purchase, a deposit or a transfer. Or have a receipt read from a picture, and in a few seconds Ledger has the shop, the date and the total.'),
    phoneText: t('The + adds things: a purchase, a deposit or a transfer. Or snap a receipt, and in a few seconds Ledger has the shop, the date and the total.'), guide: 'receipt' },
  { page: 'transactions', at: '.search-toggle, input[type="search"], .page-title', title: 'Transactions', text: t('Everything that came in or went out, newest first. Choose a transaction\'s name to see its fine print, where you can change its category, add a note, split it across categories or leave it out. Search by name, note or amount here.') },
  { page: 'budgets', at: '.page-title', title: 'Budgets', text: t('Set what you mean to spend in each category. Each bar fills as the month goes on. The "⋯" beside a category moves it up or down, "Organize" there renames it, groups it, merges it, hides it or leaves it out of the budget, and near the end of a month you can plan the next one from the top of this page.'),
    phoneText: t('Set what you mean to spend in each category. Each bar fills as the month goes on. The "⋯" beside a category moves it up or down and opens "Organize", which renames it, groups it, merges it, hides it or leaves it out of the budget. Near the end of a month you can plan the next one from the top of this page.') },
  { page: 'budgets', at: '.main .logo-btn, .page-title', title: 'Changing icons and logos', text: t("Any icon or logo in Ledger can be changed by choosing it. A category's icon opens a picker. A shop's or an account's logo can be looked up from its website, or replaced with a picture of your own.") },
  { page: 'recurring', at: '[data-tour="add-bill"], .page-title', title: 'Recurring', text: t('Bills and subscriptions. Ledger finds the ones that repeat in your transactions, and "Add a bill" is for any it can\'t see. They feed the Ledger forecast on the dashboard. "Calendar" at the top lays the month out by day, and a bill can keep a link to the page where you pay it.') },
  { page: 'debt', at: '.page-title', title: 'Debt', text: t('Your cards and loans, what they cost in interest, and a plan for paying them down. It fills in once a card or loan is among your accounts. "Pay off" above your debts chooses the order you tackle them in, and "Try a different plan" shows what an extra payment would do.') },
  { page: 'accounts', at: '.add-account, .page-title', title: 'Accounts', text: t('Everything you own and owe, and your net worth over time. "Add an account by hand" adds an account, or a home or vehicle at a value you type, so net worth counts it. Accounts can be put in your own order or left out of the budget. Savings goals and "Check a statement" are here too.') },
  { page: 'reports', at: '.page-title', title: 'Reports', text: t('Where the money went. First one month as a single picture, with money in on the left and each kind of spending on the right, then the months side by side: by category and by shop.') },
  { page: 'taxes', at: '.page-title', title: 'Taxes', text: t("A running estimate of this year's federal and state income tax, worked out from what you tell it about your household and pay. If you're paid wages, a ring of twelve months under \"Pay stubs\" shows which months' pay stubs are in, and you can choose a month to add one. It is an estimate to plan with, not tax advice.") },
  { page: 'connections', at: '.page-title', title: 'Settings', text: t('How Ledger looks on this device, your password and who can sign in, the bank connection, paydays, emails and alerts. Each section opens when you choose its title, and the search box at the top finds a setting by an everyday word such as "bank" or "dark".') },
  // The look: the tour shows how to change backgrounds too. Every copy has the Appearance card.
  { page: 'connections', at: '[data-go="appearance"]', title: 'Make it yours', text: t("Make Ledger look the way you like: color themes, holiday scenes, your team's colors, or your own photo. Each device keeps its own look."), phoneText: t("Appearance, here in Settings, changes how Ledger looks on this phone: a color theme, colors of your own, holiday and season scenes, a team's colors and logo, or a photo of your own. Each device keeps its own look.") },
  { at: '.cfo-panel', atPhone: '.cfo-panel .cfo-ask, .cfo-panel', open: 'cfo', title: 'Ask your CFO',
    text: t('This panel opens from the round CFO seal under the menu. Type a question about your money in plain words, such as "How much did we spend on groceries last month?", and Claude answers from your own figures. You can ask how to do something in Ledger too. The paperclip takes a screenshot or file from your bank to catch Ledger up. It can suggest a change, but nothing changes until you confirm it.'),
    phoneText: t('This opens from the middle of the Menu. Type a question about your money in plain words, such as "How much did we spend on groceries last month?", and Claude answers from your own figures. You can ask how to do something in Ledger too. The paperclip takes a screenshot or file from your bank to catch Ledger up. It can suggest a change, but nothing changes until you confirm it.'),
    noAiText: t('This is where you ask a question about your money in plain words and Claude answers from your own figures. On this copy it runs on an Anthropic key of your own, and it is ready as soon as you add one: Settings, under AI, walks you through it in four short steps. Until then this panel shows a reminder.') },
  { title: 'On your phone', clip: 'home', text: t('Ledger can sit on your phone\'s home screen and open like an app, full screen with its own icon. On an iPhone, open Ledger in Safari, tap the Share button (the square with an arrow), scroll down to "Add to Home Screen", then Add. On Android, open it in Chrome, tap the three dots and choose "Add to Home screen" or "Install app".') },
  { page: 'about', at: '[data-tour="tour-again"], .page-title', title: 'About', text: t("The full guide to every feature, with a search box that needs no AI, a list of what's new, and a way to ask for something or report a problem. That's the tour. You can take it again from here whenever you like.") },
];

/** A line of the closing card, shown in this device's language; kept as written so the card reads the same in English. */
function Said({ children }: { children: string }) { return <>{t(children)}</>; }
const said = (el: React.ReactElement<{ children: string }>) => cloneElement(el, {}, t(el.props.children));

type Box = { left: number; top: number; width: number; height: number };
const PAD = 7;   // the light reaches this far around what it lights
/** Brings what a stop lights into view: in the middle, or (`top`) near the top, when a tall light needs the room under
 *  it for the card (src/tourPlace.ts). The browser scrolls whatever holds it. */
function bring(el: Element, top: boolean) {
  const t = el as HTMLElement, was = t.style.scrollMarginTop;
  if (top) t.style.scrollMarginTop = `${PAD + 12}px`;
  t.scrollIntoView({ block: top ? 'start' : 'center', behavior: 'instant' as ScrollBehavior });
  if (top) t.style.scrollMarginTop = was;
}
const phone = () => innerWidth < 761;
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where an element is on the screen. The app is drawn enlarged on big screens (`zoom` on `.shell`), and
 *  browsers disagree on whether an element inside reports its size before or after that, so this asks. */
function boxOf(el: Element): Box {
  const r = el.getBoundingClientRect();
  let f = 1;
  const shell = el.closest('.shell') as HTMLElement | null;
  const zoom = shell ? parseFloat((getComputedStyle(shell) as any).zoom) || 1 : 1;
  if (shell && Math.abs(zoom - 1) > 0.01) {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;left:0;top:0;width:100px;height:1px;visibility:hidden;pointer-events:none';
    shell.appendChild(probe);
    const w = probe.getBoundingClientRect().width;
    probe.remove();
    if (w > 0) f = (100 * zoom) / w;
  }
  return { left: r.left * f, top: r.top * f, width: r.width * f, height: r.height * f };
}

function find(stop: Stop): Element | null {
  const list = (phone() && stop.atPhone) || stop.at;
  if (!list) return null;
  for (const sel of list.split(',')) {
    for (const el of document.querySelectorAll(sel.trim())) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
  }
  return null;
}

// The CFO's panel is opened for its stop and put away after it. Nothing is asked, so it costs nothing.
let cfoShown = false;
const cfoPanel = (open: boolean) => {
  if (open === cfoShown) return;
  cfoShown = open;
  dispatchEvent(new Event(open ? 'ledger-cfo' : 'ledger-cfo-close'));
};
const addMenu = (open: boolean) => {
  if (!open) cfoPanel(false);
  const fab = document.querySelector('.fab') as HTMLElement | null;
  if (fab && (fab.getAttribute('aria-expanded') === 'true') !== open) fab.click();
};

export const takeTour = () => dispatchEvent(new Event('ledger-tour'));

export default function Tour() {
  const [n, setN] = useState<number | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [ready, setReady] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; cap?: number } | null>(null);
  const shifted = useRef<number | null>(null);   // the stop whose page was scrolled to make room for the card
  const shifts = useRef({ n: -1, count: 0 });     // how often, for this stop: a page still loading may jump back to its top
  const card = useRef<HTMLDivElement>(null);
  // Whether this copy's AI is switched on, asked when the tour opens (the CFO stop is worded to match).
  const [ai, setAi] = useState(true);
  // Inside Home Assistant the stop about putting Ledger on a phone's home screen is left out: there it is
  // opened from the Home Assistant app.
  const [inHa, setInHa] = useState(false);
  useEffect(() => { fetch('/api/auth/status').then((r) => (r.ok ? r.json() : null)).then((d) => { if (d?.ingress) setInHa(true); }).catch(() => {}); }, []);
  // ...and the Taxes stop where the household has switched the tax section off.
  const [noTax, setNoTax] = useState(false);
  useEffect(() => { if (n === 0) fetch('/api/tax/on').then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) setNoTax(!d.on); }).catch(() => {}); }, [n]);
  // The tour is short to begin with (long tours get skipped): the welcome and seven stops. Its closing card offers
  // "Show me everything", which carries on through the rest. The stops' wording is the same either way.
  const [full, setFull] = useState(false);
  const usable = ALL_STOPS.filter((s) => !((inHa || (window as any).ledgerApp) && s.clip === 'home') && !(noTax && s.page === 'taxes'));
  const first = SHORT.map((t) => usable.find((s) => s.title === t)).filter(Boolean) as Stop[];
  const rest = usable.filter((s) => !first.includes(s));
  const STOPS = full ? [...first, ...rest] : first;
  // The stop's short film, when it has one and "Watch it" was pressed. Put away on moving to another stop.
  const [clip, setClip] = useState(false);
  useEffect(() => { setClip(false); }, [n]);
  useEffect(() => { if (n === 0) fetch('/api/cfo').then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) setAi(!!d.ready); }).catch(() => {}); }, [n]);
  const target = useRef<Element | null>(null);

  // Starting: on request, or once by itself after the setup guide.
  useEffect(() => {
    // The reminder is cleared when the tour really opens, not when it is noticed, so nothing is lost if
    // this part of the page is drawn twice in quick succession.
    const start = () => { try { localStorage.removeItem('ledger-tour-due'); } catch { /* private window */ } setReady(false); setBox(null); setFull(false); setN(0); };
    addEventListener('ledger-tour', start);
    let timer = 0;
    try { if (localStorage.getItem('ledger-tour-due') === '1') timer = window.setTimeout(start, 900); } catch { /* private window */ }
    return () => { removeEventListener('ledger-tour', start); clearTimeout(timer); };
  }, []);

  const leave = useCallback((home: boolean) => {
    addMenu(false);
    setN(null); setBox(null); setPos(null);
    try { localStorage.setItem('ledger-tour-seen', '1'); } catch { /* private window */ }
    if (home && location.hash.slice(1).split('/')[0] !== 'dashboard') setPage('#dashboard');
  }, []);
  const go = useCallback((to: number) => {
    stopHold();   // a jump's hold (src/go.ts) must not pull the page back while the tour moves its light
    addMenu(false);
    // Nothing keeps the keyboard's focus between stops (the CFO's question box did, which hid the phone's Menu button at the next stop).
    (document.activeElement as HTMLElement | null)?.blur?.();
    // One past the last stop is the closing card ("You're set."); one past that leaves for the dashboard.
    if (to > STOPS.length) return leave(true);
    setReady(false);
    setN(Math.max(0, to));
  }, [leave, STOPS.length]);

  const measure = useCallback(() => { const el = target.current; setBox((prev) => nextLight(el, prev, () => boxOf(el!))); }, []);

  // Arriving at a stop: go to its page, wait for what it points at to be drawn, bring it into view.
  useEffect(() => {
    if (n === null) return;
    const stop = STOPS[n];
    // The closing card points at nothing: it sits in the middle of whatever page the last stop left open.
    if (!stop) { target.current = null; setBox(null); setReady(true); return; }
    let stopped = false, tries = 0;
    const timers: number[] = [];
    if (stop.page && location.hash.slice(1).split('/')[0] !== stop.page) setPage(`#${stop.page}`);
    let opened = false;
    const look = () => {
      if (stopped) return;
      // A stop that opens something (the + menu, the CFO) measures once it has opened, not the moment it is asked
      // to: the light went to the + button and then jumped out to the menu around it (2026-12-09).
      if (stop.open && !opened) {
        opened = true;
        if (stop.open === 'add') addMenu(true);
        if (stop.open === 'cfo') cfoPanel(true);
        timers.push(window.setTimeout(look, 90));
        return;
      }
      const el = find(stop);
      // A page's heading is the fallback for most stops: give the thing itself a moment to appear first.
      const wants = (phone() && stop.atPhone) || stop.at;
      const settled = !wants || el && (tries >= 4 || !el.classList.contains('page-title') || !(stop.at || '').includes(','));
      if (!settled && tries++ < 12) { timers.push(window.setTimeout(look, 130)); return; }
      target.current = el;
      const show = () => {
        // The page may have drawn the thing again since it was found: find it again rather than leave the light on the old one.
        if (target.current && !target.current.isConnected) target.current = find(stop) || target.current;
        const at = target.current;
        if (at && at.isConnected && !at.closest('.sidebar, .fab-wrap, .pmenu, .cfo-panel')) bring(at, shifted.current === n);
        measure();
      };
      show(); setReady(true);
      // Pages fade in, fill in and menus unfold: look again once they have.
      timers.push(window.setTimeout(show, 350), window.setTimeout(measure, 800));
    };
    timers.push(window.setTimeout(look, stop.page || stop.open ? 160 : 0));
    return () => { stopped = true; timers.forEach(clearTimeout); };
    // `full` too: "Show me everything" on the closing card keeps the same number (the closing card's number is the first
    // further stop's), so without it nothing arrived and the screen stayed dim with no card (2026-12-12).
  }, [n, full, measure]);

  useEffect(() => {
    if (n === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { if (document.querySelector('.guide')) return; if (document.querySelector('.tour-clip')) setClip(false); else leave(false); }   // a guide open over the tour closes itself
      else if (document.querySelector('.guide')) return;
      else if (e.key === 'ArrowRight') go(n + 1);
      else if (e.key === 'ArrowLeft' && n > 0) go(n - 1);
    };
    // A finger, a wheel or a key on this stop ends its scrolling to make room: the tour never moves the page under someone's
    // hand. Next moves to another stop, which starts its own count.
    const hands = () => { shifts.current = { n, count: 3 }; };
    const HANDS = ['touchstart', 'wheel', 'mousedown', 'keydown'];
    for (const e of HANDS) addEventListener(e, hands, { passive: true, capture: true });
    addEventListener('keydown', key);
    addEventListener('resize', measure);
    addEventListener('scroll', measure, true);
    return () => {
      for (const e of HANDS) removeEventListener(e, hands, { capture: true });
      removeEventListener('keydown', key); removeEventListener('resize', measure); removeEventListener('scroll', measure, true);
    };
  }, [n, go, leave, measure]);

  // Where the card goes: beside what is lit, wherever there is room; in the middle when nothing is.
  useLayoutEffect(() => {
    const c = card.current;
    if (n === null || !ready || !c) return;
    const W = innerWidth, H = innerHeight, cw = c.offsetWidth, ch = c.offsetHeight, gap = 16, edge = 12, pad = PAD;
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
    // The card's height with all its text, even while the last stop's shortened height is still on it (that stale
    // height once put a card with nothing lit half off the screen, 2026-12-12).
    const p = c.querySelector('p'), full = p ? ch - p.clientHeight + p.scrollHeight : ch;
    const least = full - (p ? p.scrollHeight : 0) + Math.min(p ? p.scrollHeight : 0, 84);   // its buttons and about four lines
    let left = (W - cw) / 2, top = (H - full) / 2;
    if (box) {
      const right = box.left + box.width, bottom = box.top + box.height;
      if (phone()) {
        // Never over the light (src/tourPlace.ts): measured with all of the card's text, even while it is held short.
        const el = target.current, inPage = !!el && el.isConnected && !el.closest('.sidebar, .fab-wrap, .pmenu, .cfo-panel');
        if (shifts.current.n !== n) shifts.current = { n, count: 0 };
        // Again if the page jumped back while it finished loading (the dashboard did, 2026-12-12); three times at most.
        const at = placeOnPhone(box, H, full, pad, edge, inPage && shifts.current.count < 3, least);
        if (at.shift) {
          // Once per stop: scroll what holds the lit thing so it sits near the top; the scroll measures again and the card
          // then goes under it, whole.
          shifted.current = n; shifts.current.count++;
          // The browser brings it to the top through whatever scrolls (a search for the scroller stopped at the chart's own box).
          bring(el!, true);
          measure();
        }
        setPos({ left: Math.round(left), top: at.top, cap: at.cap });
        return;
      } else if (right + gap + cw <= W - edge && box.height > 200) { left = right + gap; top = clamp(box.top, edge, H - full - edge); }
      else if (bottom + gap + full <= H - edge) { top = bottom + gap; left = clamp(box.left, edge, W - cw - edge); }
      else if (box.top - gap - full >= edge) { top = box.top - gap - full; left = clamp(box.left + box.width - cw, edge, W - cw - edge); }
      else if (right + gap + cw <= W - edge) { left = right + gap; top = clamp(box.top, edge, H - full - edge); }
      else if (box.left - gap - cw >= edge) { left = box.left - gap - cw; top = clamp(box.top, edge, H - full - edge); }
    }
    setPos({ left: Math.round(left), top: Math.round(top) });
  }, [n, ready, box]);

  useEffect(() => { if (n !== null && ready) (card.current?.querySelector('.tour-next') as HTMLElement | null)?.focus({ preventScroll: true }); }, [n, ready]);

  if (n === null) return null;
  // The closing card after the last stop: what you can do now,
  // and one way out, to the dashboard. "Show me everything" moved here from the short tour's last stop.
  const end = n >= STOPS.length;
  if (end) {
    const more = !full && rest.length > 0;
    const verb = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
    const home = location.hash.slice(1).split('/')[0] === 'dashboard';
    return createPortal(
      <div className={`tour-layer ${still() ? 'still' : ''}`} role="dialog" aria-modal="true" aria-label={t("Tour: You're set")}>
        <div className="tour-block" />
        <div className="tour-light none" style={{ left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 }} />
        <div ref={card} className="tour-card tour-end" style={pos ? { left: pos.left, top: pos.top, opacity: ready ? 1 : 0 } : { left: 0, top: 0, opacity: 0 }}>
          {said(<h2>You're set.</h2>)}
          <p>{t('See your lowest day coming in the forecast, and how each budget is doing.')}</p>
          <p>{lang() === 'en' ? (ai ? `${verb} + to add a purchase, or ask the CFO anything.` : `${verb} + to add a purchase.`)
            : t(ai ? '{verb} + to add a purchase, or ask the CFO anything.' : '{verb} + to add a purchase.', { verb: t(verb) })}</p>
          <div className="tour-acts">
            <button onClick={() => go(n - 1)}>{t('Back')}</button>
            <span className="tour-gap" />
            {more && <button className="link tour-more" onClick={() => { addMenu(false); (document.activeElement as HTMLElement | null)?.blur?.(); setFull(true); setReady(false); setN(first.length); }}>{t('Show me everything')}</button>}
            <button className="primary tour-next" onClick={() => leave(true)}><Said>{home ? 'Start using Ledger' : 'Go to my dashboard'}</Said></button>
          </div>
        </div>
      </div>,
      document.body,
    );
  }
  const stop = STOPS[n], pad = PAD;
  const lit = box ? { left: box.left - pad, top: box.top - pad, width: box.width + pad * 2, height: box.height + pad * 2 } : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
  return createPortal(
    <div className={`tour-layer ${still() ? 'still' : ''}`} role="dialog" aria-modal="true" aria-label={t('Tour: {title}', { title: t(stop.title) })}>
      <div className="tour-block" />
      <div className={`tour-light ${box ? '' : 'none'}`} style={lit} />
      <div ref={card} className={`tour-card${pos?.cap ? ' capped' : ''}`} style={pos ? { left: pos.left, top: pos.top, maxHeight: pos.cap, opacity: ready ? 1 : 0 } : { left: 0, top: 0, opacity: 0 }}>
        <div className="tour-count">{n === 0 ? t('Welcome') : t('{n} of {total}', { n, total: STOPS.length - 1 })}{stop.guide ? <GuideLink id={stop.guide} label={t('Show me how')} className="tour-watch" /> : stop.clip && <button type="button" className="tour-watch" onClick={() => setClip(true)}>▶ {t('Watch it')}</button>}</div>
        <h2>{t(stop.title)}</h2>
        <p>{(!ai && stop.noAiText) || (phone() && stop.phoneText) || stop.text}</p>
        <div className="tour-acts">
          <button className="link" onClick={() => leave(false)}>{n === 0 ? t('Not now') : t('Leave the tour')}</button>
          <span className="tour-gap" />
          {n > 0 && <button onClick={() => go(n - 1)}>{t('Back')}</button>}
          <button className="primary tour-next" onClick={() => go(n + 1)}>{n === 0 ? t('Start') : t('Next')}</button>
        </div>
      </div>
      {clip && stop.clip && (
        <div className="tour-clip" onClick={() => setClip(false)}>
          {/* Silent, so a phone will play it by itself; it loops until put away. Made on the demo copy, so the figures in it are made up. */}
          <video src={at(`/tour/${stop.clip}.mp4`)} poster={at(`/tour/${stop.clip}.jpg`)} autoPlay={!still()} controls={still()} muted loop playsInline aria-label={t('A short film: {title}', { title: t(stop.title) })} />
          <button type="button" className="tour-clip-close">{t('Close')}</button>
        </div>
      )}
    </div>,
    document.body,
  );
}
