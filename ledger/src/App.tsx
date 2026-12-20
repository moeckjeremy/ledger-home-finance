import { t, plural, locale, deviceLocale } from './i18n';
import { LangTold } from './LangTold';
import { heldDialog, heldDetail } from './heldGone';
import { createPortal } from 'react-dom';
import { NeedsBox, useLowWatch } from './NeedsBox';
import { WeekTip } from './WeekTip';
import { HeldAmount } from './HeldAmount';
import { NotifyOffer, inPhoneApp, tellApp, appSignIn, justTyped, deviceWord, thisDevice } from './PhoneApp';
import { setPage as goPage } from './base';
import { PayAsk } from './PayAsk';
import { TeamMark, TeamName, useTeam } from './TeamLook';
import { teamLogo, teamArt, activeTeam } from './team';
import { OwedNotice } from './pages/GigPay';
import { MilesForm } from './GigMiles';
import { useCallback, useEffect, useRef, useState, useId } from 'react';
import { flushSync } from 'react-dom';
import { useTaxes, setTaxes, setCurrency, setBudgetDay, setDashBase, setAddAccount, periodLong, periodShort } from './lib';
import { api, lastLoaded, monthLong, noteLoaded, useData, handoff, monthShort, busyFor, midSession, useAi, useGig, cents } from './lib';
import { HolidayGreeting } from './Greeting';
import { applyLook, holidays, setHolidays } from './appearance';
import { IconDialog, LogoDialog, UndoToast, reducedMotion, AskHost, Empty, openIn, Tuck, useTap, sure, offerUndo, usePhone } from './ui';
import { setFoundLogos, setLogoVersion } from './logos';
import Dashboard from './pages/Dashboard';
import Cfo, { CfoSeal } from './pages/Cfo';
import Insight, { INSIGHTS, type InsightView } from './pages/Insight';
import Transactions from './pages/Transactions';
import Budgets from './pages/Budgets';
import Recurring from './pages/Recurring';
import Accounts from './pages/Accounts';
import Reports from './pages/Reports';
import Debt from './pages/Debt';
import Taxes from './pages/Taxes';
import Connections, { ForgotPassword, PasswordForm, addPasskey, deviceName, passkeySignIn, passkeysPossible } from './pages/Connections';
import Setup from './pages/Setup';
import About from './pages/About';
import Tour from './Tour';
import { NewsNotice, allNewsSeen, useUnseenNews } from './News';
import { aboutLink } from './newsLink';
import { UpdateNotice } from './UpdateNotice';
import { GO, jump, goTo, spot } from './go';
import { GuideHost } from './GuideLink';
import { SearchAll, SearchButton } from './SearchAll';
import { readKeys, countLine, withoutKeys, allRows } from './listShown';


const PAGES = [
  { id: 'dashboard', label: t('Dashboard'), short: t('Dashboard'), icon: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z' },
  { id: 'transactions', label: t('Transactions'), short: t('Transactions'), icon: 'M4 6h16M4 12h16M4 18h10' },
  { id: 'budgets', label: t('Budgets'), short: t('Budgets'), icon: 'M12 3v9l7 4M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9z' },
  { id: 'recurring', label: t('Recurring'), short: t('Recurring'), icon: 'M4 12a8 8 0 0 1 14-5l2-2v6h-6l2-2a5 5 0 1 0 1 6' },
  { id: 'debt', label: t('Debt'), short: t('Debt'), icon: 'M4 18l6-6 4 4 6-8M20 8v5M20 8h-5' },
  { id: 'accounts', label: t('Accounts'), short: t('Accounts'), icon: 'M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18' },
  { id: 'reports', label: t('Reports'), short: t('Reports'), icon: 'M5 20V10M12 20V4M19 20v-7' },
  { id: 'taxes', label: t('Taxes'), short: t('Taxes'), icon: 'M7 3h10a1 1 0 0 1 1 1v17l-3-2-3 2-3-2-3 2V4a1 1 0 0 1 1-1zM9 8h6M9 12h6' },
  { id: 'connections', label: t('Settings'), short: t('Settings'), icon: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM19.4 13.5a7.6 7.6 0 0 0 0-3l1.9-1.5-1.9-3.3-2.3.9a7.5 7.5 0 0 0-2.6-1.5L14.1 2.7h-4.2l-.4 2.4a7.5 7.5 0 0 0-2.6 1.5l-2.3-.9-1.9 3.3 1.9 1.5a7.6 7.6 0 0 0 0 3l-1.9 1.5 1.9 3.3 2.3-.9a7.5 7.5 0 0 0 2.6 1.5l.4 2.4h4.2l.4-2.4a7.5 7.5 0 0 0 2.6-1.5l2.3.9 1.9-3.3Z' },
  { id: 'about', label: t('About'), short: t('About'), icon: '' },
  { id: 'cfo', label: t('Ask your CFO'), short: t('CFO'), icon: '' },
] as const;
type PageId = (typeof PAGES)[number]['id'];

const fromHash = (): PageId => {
  const id = location.hash.slice(1).split('/')[0];
  return (PAGES.find((p) => p.id === id)?.id ?? 'dashboard') as PageId;
};

function Icon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/**
 * The menu icons, drawn in separate parts so each can move: on the computer when
 * the pointer is over a menu item, on the phone when its tab is chosen. The
 * shapes match the single-path versions in PAGES; the motion is in styles.css
 * under "Menu icons that move".
 */
function NavIcon({ id }: { id: PageId }) {
  const parts: Record<PageId, React.ReactNode> = {
    // A house that hops, then its lights come on.
    dashboard: <g className="home">
      <path className="lit" d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
      <path className="door" d="M9 15h6v6H9z" />
      <path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
    </g>,
    // The CFO's seal, in outline.
    cfo: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /></>,
    // An "i" in a circle.
    about: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.6v.2" /></>,
    // Three lines, written top to bottom.
    transactions: <><path className="l1" d="M4 6h16" /><path className="l2" d="M4 12h16" /><path className="l3" d="M4 18h10" /></>,
    // A dial whose hand sweeps round.
    budgets: <><path d="M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9z" /><path className="hand" d="M12 3v9l7 4" /></>,
    // A circling arrow that turns clockwise.
    recurring: <path className="turn" d="M4 12a8 8 0 0 1 14-5l2-2v6h-6l2-2a5 5 0 1 0 1 6" />,
    // A rising line drawn left to right, then its arrowhead.
    debt: <><path className="line" pathLength={1} d="M4 18l6-6 4 4 6-8" /><path className="head" d="M20 8v5M20 8h-5" /></>,
    // A bank: the floor, then each column goes up, then the roof comes down.
    accounts: <>
      <path className="floor" d="M3 20h18" />
      <path className="c1" d="M5 10v8" /><path className="c2" d="M9.5 10v8" /><path className="c3" d="M14.5 10v8" /><path className="c4" d="M19 10v8" />
      <path className="roof" d="M3 10l9-6 9 6" />
    </>,
    // Three bars: the middle one grows first, then the left, then the right.
    reports: <><path className="b1" d="M5 20V10" /><path className="b2" d="M12 20V4" /><path className="b3" d="M19 20v-7" /></>,
    // A receipt that prints downward, its lines written one after the other.
    taxes: <><path className="slip" d="M7 3h10a1 1 0 0 1 1 1v17l-3-2-3 2-3-2-3 2V4a1 1 0 0 1 1-1z" /><path className="w1" d="M9 8h6" /><path className="w2" d="M9 12h6" /></>,
    // A gear that turns.
    connections: <path className="turn" d={PAGES[8].icon} />,
  };
  return (
    <svg className={`ico ico-${id}`} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {parts[id]}
    </svg>
  );
}

/**
 * The phone's menu (the row of eight tabs along the bottom looked busy).
 * One "Menu" button at the bottom left; pressing it lifts a round glass dial with Ask your CFO in the middle and every page, Settings
 * and About in a ring around it (a ring read better than the first version's grid). Choosing one, or touching anywhere else, puts the sheet away. Shown only
 * at phone width; the computer keeps its side menu.
 */
/** What the Taxes address shows when the household has switched the tax section off. */
function TaxesOff() {
  return (
    <div className="stack">
      <section className="card">
        <div className="card-head"><h2>{t('The tax section is switched off')}</h2></div>
        <p className="sub first">{t("Ledger's tax estimate covers United States federal and state income tax only, and this household has switched it off. Everything else in Ledger works as usual.")}</p>
        <div className="add-actions"><button onClick={() => setTaxes(true)}>{t('Switch the tax section on')}</button></div>
      </section>
    </div>
  );
}

/** A phone whose text is set large: the month menu shows the month alone ("Dec"), never a cut-off "Dec 2…". */
const largeText = () => { try { return Number(getComputedStyle(document.documentElement).getPropertyValue('--zoom')) > 1.05; } catch { return false; } };

/** Inside the apps: how many things need fixing, as the app last counted them (the number on its icon). */
function useNeeds() {
  const read = () => Number((window as any).ledgerApp?.notify?.needs) || 0;
  const [needs, setNeeds] = useState(read);
  useEffect(() => { const f = () => setNeeds(read()); addEventListener('ledger-app-changed', f); return () => removeEventListener('ledger-app-changed', f); }, []);
  return needs;
}

function PhoneMenu({ tabs, page }: { tabs: { id: PageId; short: string }[]; page: string }) {
  const cfoWho = useAi().claude ? 'Claude' : 'Chief';
  const [open, setOpen] = useState(false);
  const team = useTeam();
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('hashchange', close); addEventListener('keydown', key);
    return () => { removeEventListener('hashchange', close); removeEventListener('keydown', key); };
  }, [open]);
  const press = useTap(() => setOpen((o) => !o));
  const here = tabs.find((t) => t.id === page);
  const unseen = useUnseenNews().length;
  const needs = useNeeds();
  return (
    <div className="pmenu" data-news={unseen > 0 ? '' : undefined}>
      {open && <div className="pmenu-shade" onClick={() => setOpen(false)} />}
      {open && <span className="pmenu-search-wrap" onClick={() => setOpen(false)}><SearchButton label /></span>}
      {open && (
        <nav className="pmenu-sheet" aria-label={t('Pages')}>
          {/* In a Team Theme the logo lies large and faint in the dial's glass, behind the seal and the pages. */}
          {team && <i className={`pmenu-team ${team.shape}`} aria-hidden="true" style={{ '--logo': `url("${teamArt()}")` } as React.CSSProperties} />}
          {/* Ask your CFO in the middle, with the pages, Settings and About in a ring around it. */}
          {[...tabs.map((p) => ({ id: p.id, name: p.short })), { id: 'connections' as PageId, name: t('Settings') }, { id: 'about' as PageId, name: t('About') }].map((p, i, all) => (
            <a key={p.id} href={p.id === 'about' ? aboutLink(unseen) : `#${p.id}`} className={page === p.id ? 'on' : ''} aria-current={page === p.id ? 'page' : undefined} style={{ '--a': `${(360 / all.length) * i}deg`, '--n': i } as React.CSSProperties} onClick={() => setOpen(false)}>
              <NavIcon id={p.id} /><span>{p.name}</span>
              {p.id === 'about' && unseen > 0 && <i className="news-dot" role="img" aria-label={t('Something new')} />}
              {p.id === 'connections' && needs > 0 && <i className="news-dot needs-dot" role="img" aria-label={t('Something needs fixing')} />}
            </a>
          ))}
          <a href="#cfo" className="pmenu-mid" aria-label={cfoWho === 'Claude' ? t('Ask your CFO, your Claude Financial Officer') : t('Ask your CFO, your Chief Financial Officer')} onClick={(e) => { e.preventDefault(); setOpen(false); dispatchEvent(new Event('ledger-cfo')); }}><span className="pmenu-ask">{t('Ask your')}</span><CfoSeal size={92} /></a>
        </nav>
      )}
      <button className={`pmenu-btn ${open ? 'open' : ''}`} {...press} aria-expanded={open} aria-label={open ? t('Close the menu') : t('Menu. You are on {page}', { page: here?.short || page })}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">{open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}</svg>
        <span>{open ? t('Close') : t('Menu')}</span>
        {!open && needs > 0 && <i className="needs-dot on-pill" role="img" aria-label={t('Something needs fixing')} />}
      </button>
    </div>
  );
}

/** The round "+" button, on every page: add one purchase or read several from a screenshot. */
function AddButton({ onTransactions }: { onTransactions: boolean }) {
  const team = useTeam();
  const [open, setOpen] = useState(false);
  // "Log miles" for a side gig (src/GigMiles.tsx): in the menu only while a gig exists; window.ledgerGo('miles') opens it too.
  const gig = useGig();
  const [miles, setMiles] = useState(false);
  useEffect(() => { const show = () => setMiles(true); addEventListener('ledger-miles', show); return () => removeEventListener('ledger-miles', show); }, []);
  const press = useTap(() => setOpen((o) => !o));
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!(e.target as HTMLElement).closest?.('.fab-wrap')) setOpen(false); };
    addEventListener('pointerdown', close);
    addEventListener('hashchange', close);
    return () => { removeEventListener('pointerdown', close); removeEventListener('hashchange', close); };
  }, [open]);
  const go = (what: 'add' | 'deposit' | 'scan' | 'transfer') => (e: React.MouseEvent) => {
    e.preventDefault();
    setOpen(false);
    // Already on the page: ask it to open the form. Otherwise go there, and it opens on arrival.
    if (onTransactions) dispatchEvent(new CustomEvent('ledger-add', { detail: what }));
    else goPage(`#transactions/${what}`);
    scrollTo({ top: 0, behavior: 'smooth' });
  };
  // "Read a receipt" (first called "Take a photo"; both were renamed the same day, and "Read a screenshot" became "Upload a receipt", for a picture already on the device) opens the phone's camera at once (it has to happen inside the tap itself, so the
  // file box lives here, not on the page it leads to). The picture is handed to the reader on the
  // Transactions page, which starts reading it straight away. Offered on touch screens only: a
  // computer has no camera to open this way.
  const camera = useRef<HTMLInputElement>(null);
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const arrived = (file: Blob) => {
    busyFor(60_000);
    handoff.photo = file;
    setOpen(false);
    if (onTransactions) dispatchEvent(new CustomEvent('ledger-add', { detail: 'scan' }));
    else goPage('#transactions/scan');
    setTimeout(() => dispatchEvent(new Event('ledger-photo')), 60);
    scrollTo({ top: 0, behavior: 'smooth' });
  };
  const snapped = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) arrived(file); else busyFor(60_000);
  };
  // Inside the iPhone app, "Read a receipt" opens Apple's document scanner, which finds the receipt's
  // edges, straightens it and crops the table away. The app hands the picture back as `ledger-scanned`.
  // Anywhere else (and in an app without the scanner) the phone's ordinary camera opens as before.
  const scanner = () => ((window as any).ledgerApp?.scanner ? (window as any).webkit?.messageHandlers?.ledger : null);
  const arrivedRef = useRef(arrived); arrivedRef.current = arrived;
  useEffect(() => {
    const got = (e: Event) => {
      const image = String((e as CustomEvent).detail?.image || '');
      const at = image.indexOf('base64,');
      if (at < 0) return;
      try {
        const raw = atob(image.slice(at + 7));
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        arrivedRef.current(new Blob([bytes], { type: 'image/jpeg' }));
      } catch { /* not a picture after all */ }
    };
    addEventListener('ledger-scanned', got);
    return () => removeEventListener('ledger-scanned', got);
  }, []);
  // A picture of a receipt dragged onto Ledger from the desktop or another window goes straight to the
  // reader, wherever you are in the app (2026-11-29). Only pictures; anything else is left to the page.
  const [dropping, setDropping] = useState(false);
  useEffect(() => {
    const files = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    let depth = 0;
    const enter = (e: DragEvent) => { if (!files(e)) return; depth++; setDropping(true); };
    const leave = (e: DragEvent) => { if (!files(e)) return; depth = Math.max(0, depth - 1); if (!depth) setDropping(false); };
    const over = (e: DragEvent) => { if (files(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      depth = 0; setDropping(false);
      // A file box under the pointer takes its own drop (Import a file, a logo, a tax document).
      if ((e.target as HTMLElement | null)?.closest?.('input[type="file"]')) return;
      // The statement window takes its own drops (src/pages/Statements.tsx).
      if (document.querySelector('.statement-reader')) return;
      e.preventDefault();
      const picture = [...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('image/'));
      if (picture) arrivedRef.current(picture);
    };
    addEventListener('dragenter', enter); addEventListener('dragleave', leave); addEventListener('dragover', over); addEventListener('drop', drop);
    return () => { removeEventListener('dragenter', enter); removeEventListener('dragleave', leave); removeEventListener('dragover', over); removeEventListener('drop', drop); };
  }, []);
  const photo = (e: React.MouseEvent) => {
    busyFor(180_000);
    const app = scanner();
    if (!app) return;
    try { app.postMessage({ type: 'scan-receipt' }); e.preventDefault(); } catch { /* fall back to the camera */ }
  };
  return (
    <div className="fab-wrap">
      {dropping && (() => {
        // Over the statement window the drop reads statements; without AI there it reads nothing, so no hint.
        const st = document.querySelector('.statement-reader');
        if (st && st.getAttribute('data-can-read') !== '1') return null;
        // Drawn under <body> so it sits above an open pop-up (the statement window is one).
        return createPortal(<div className={`drop-hint${st ? ' over-stmt' : ''}`} aria-hidden="true"><span>{st ? t('Drop your statements here') : t("Drop a receipt's picture to read it")}</span></div>, document.body);
      })()}
      {/* Always in the page (so the picture has somewhere to arrive even if the menu has closed), and invisible rather than removed, which a phone needs before it will open the camera for it. */}
      <input ref={camera} id="ledger-camera" className="camera-box" type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true" onChange={snapped} />
      {open && (
        <div className="fab-menu">
          {/* A real label around the file box: the phone opens the camera from the tap itself, with no script in between (a scripted click on a hidden box didn't open it on an iPhone). */}
          {touch && <label className="fab-photo" htmlFor="ledger-camera" onClick={photo}>{t('Read a receipt')}</label>}
          <a href="#transactions/scan" onClick={go('scan')}>{t('Upload a receipt')}</a>
          <a href="#transactions/add" onClick={go('add')}>{t('Add a purchase')}</a>
          <a href="#transactions/deposit" onClick={go('deposit')}>{t('Add a deposit')}</a>
          <a href="#transactions/transfer" onClick={go('transfer')}>{t('Record a transfer')}</a>
          {gig.on && <a href="#taxes" onClick={(e) => { e.preventDefault(); setOpen(false); setMiles(true); }}>{t('Log miles')}</a>}
        </div>
      )}
      {miles && <MilesForm onClose={() => setMiles(false)} />}
      {/* In a team's look the phone's + is the team's logo, with a small + on it. A computer keeps the plain +. */}
      <button className={`fab ${open ? 'open' : ''} ${team ? 'team' : ''}`} {...press} aria-expanded={open} aria-label={open ? t('Close') : t('Add a transaction')}>
        {team && <img className="fab-team" src={teamLogo()} alt="" />}
        <span>+</span>
      </button>
    </div>
  );
}

/**
 * The app's mark as a square, as on the app icon (AppIconThick, 2026-12-09): two rising bars and a tall "L",
 * for anywhere there's no room for the word.
 */
function Mark() {
  return (
    <svg className="mark" viewBox="0 0 1024 1024" role="img" aria-label="Ledger">
      <rect className="mark-tile" width="1024" height="1024" rx="230" />
      <path className="bar" d="M239.927 523.059V732.051M348.005 407.711V732.051" />
      <path className="ell" d="M456.084 291.949V732.051H784.073" />
    </svg>
  );
}

/**
 * The logo, from the final drawing, in its own units: two bars rise, the third is the
 * upright of a capital L, and the L's foot runs along the bottom as the line the rest of the word sits on,
 * broken where the g's tail passes below it. `play` runs the build-up once (a bar, a taller bar, the L, then
 * the foot growing as e-d-g-e-r are written one at a time); `loop` repeats it every thirty seconds. Each
 * stroke has pathLength 1 so it can be drawn on. The foot is two strokes, not one path with a gap: WebKit
 * restarts a dash at each part of a path, so one path would draw both parts at once.
 */
function Logo({ play = false, loop = false, quick = false }: { play?: boolean; loop?: boolean; quick?: boolean }) {
  return (
    <svg className={`wordmark ${play ? 'play' : ''} ${loop ? 'loop' : ''} ${quick ? 'quick' : ''}`} viewBox="133 472 1014 375" role="img" aria-label="Ledger">
      <rect className="bar s1" x="146.896" y="610.211" width="28.154" height="140.51" rx="14.077" />
      <rect className="bar s2" x="205.001" y="548.198" width="28.154" height="202.523" rx="14.077" />
      <path className="ell s3" pathLength={1} d="M277.183 500.04V736.644" />
      <path className="ell s4" pathLength={1} d="M277.183 736.644H763.994" />
      <path className="ell s4b" pathLength={1} d="M868.638 736.644H1054.232" />
      <path className="ink s5" pathLength={1} d="M339.648 616.62H462.087C460.103 581.275 433.453 553.284 400.867 553.284C366.991 553.284 339.529 583.536 339.529 620.853C339.529 658.17 366.991 688.422 400.867 688.422C430.256 688.422 448.038 675.548 457.373 657.532" />
      <path className="ink s6" pathLength={1} d="M636.543 500.04V620.41C636.326 583.296 608.947 553.283 575.205 553.283C541.329 553.283 513.867 583.535 513.867 620.852C513.867 658.169 541.329 688.421 575.205 688.421C608.922 688.421 636.285 658.453 636.543 621.377V688.421" />
      <path className="ink s7" pathLength={1} d="M817.433 551.606V620.41C817.216 583.296 789.837 553.283 756.095 553.283C722.219 553.283 694.757 583.535 694.757 620.852C694.757 658.169 722.219 688.421 756.095 688.421C789.812 688.421 817.175 658.453 817.433 621.377V752.831C817.433 800.989 783.082 818.326 755.512 818.326C704.382 818.326 685.54 783.036 685.54 783.036" />
      <path className="ink s8" pathLength={1} d="M876.648 616.62H999.087C997.103 581.275 970.453 553.284 937.867 553.284C903.991 553.284 876.529 583.536 876.529 620.853C876.529 658.17 903.991 688.422 937.867 688.422C967.256 688.422 985.038 675.548 994.373 657.532" />
      <path className="ink s9" pathLength={1} d="M1048.204 551.606V688.421V620.852C1048.204 583.535 1075.666 553.283 1109.542 553.283C1112.768 553.283 1115.936 553.557 1119.027 554.086" />
    </svg>
  );
}

/** Shows the first notice inside it and keeps the others behind a small "N more" link. */
function NoticeStack({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  const [all, setAll] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const tally = () => setCount(el.children.length);
    tally();
    const watch = new MutationObserver(tally);
    watch.observe(el, { childList: true });
    return () => watch.disconnect();
  }, []);
  return (
    <>
      <div ref={box} className={`notice-stack ${all ? 'all' : ''}`}>{children}</div>
      {count > 1 && <p className="notice-more"><button type="button" className="link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t('Show only the first') : plural(count - 1, '{n} more notice', '{n} more notices')}</button></p>}
    </>
  );
}

function Welcome({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  // "Powered by Claude" only where Claude is really in use: a copy whose AI runs on an Anthropic key
  // (only once someone has added a key). A copy with no AI, or one using Home Assistant's own
  // model, shows the logo alone. Asked for as the welcome begins; the line fades in late, so the answer is in by then.
  const { data: ai } = useData<{ ready: boolean; plain?: boolean }>('/api/cfo');
  useEffect(() => {
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const out = setTimeout(() => setLeaving(true), still ? 900 : 3600);
    const done = setTimeout(onDone, still ? 1100 : 4100);
    return () => { clearTimeout(out); clearTimeout(done); };
  }, [onDone]);
  return (
    <div className={`welcome ${leaving ? 'leaving' : ''}`} onClick={onDone} role="status" aria-label={t('Signed in')}>
      <Logo play />
      {ai?.ready && !ai.plain && <div className="welcome-by">{t('Powered by Claude')}</div>}
    </div>
  );
}

/**
 * On a phone, the logo builds itself briefly each time Ledger is opened or refreshes itself, the way
 * other apps show theirs. A quicker run of the welcome's animation:
 * about a second and a half, a tap skips it, and it is a still logo under reduce-motion.
 */
function Opening({ onDone, onDrawn }: { onDone: () => void; onDrawn: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    let frame = 0, over = false;
    // Once the logo is drawn the app itself is started, and gets a moment to draw behind the logo before it fades.
    const drawn = () => {
      if (over) return;
      over = true; cancelAnimationFrame(frame);
      onDrawn();
      timers.push(setTimeout(() => setLeaving(true), 500), setTimeout(onDone, 800));
    };
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const parts = !still && box.current?.getAnimations ? box.current.getAnimations({ subtree: true }) : [];
    if (still) drawn();
    else if (!parts.length) timers.push(setTimeout(drawn, 1250));
    else {
      // The drawing is moved on by hand, one painted frame at a time and never more than a thirtieth of a
      // second per frame, instead of being left to the clock. Opened cold from the home screen, a phone
      // spends the first second bringing the app into view; left to the clock the drawing was over
      // before any of it could be seen (it "just appeared"). This way it only moves while frames are
      // really being painted, so it is always seen from the start.
      const LENGTH = 1200;
      let at = 0, last = 0;
      for (const p of parts) { p.pause(); p.currentTime = 0; }
      const step = (now: number) => {
        if (last) at += Math.min(now - last, 34);
        last = now;
        for (const p of parts) p.currentTime = Math.min(at, LENGTH);
        if (at >= LENGTH) drawn(); else frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
      // If frames never come (the app was opened and put straight in the background), carry on anyway.
      timers.push(setTimeout(() => { for (const p of parts) p.currentTime = LENGTH; drawn(); }, 4000));
    }
    return () => { over = true; cancelAnimationFrame(frame); timers.forEach(clearTimeout); };
  }, [onDone, onDrawn]);
  // In a team's look the team's logo stands under the wordmark, still (it is not one of the drawn strokes).
  const team = activeTeam();
  return <div ref={box} className={`welcome opening ${leaving ? 'leaving' : ''} ${team ? 'team' : ''}`} onClick={onDone} aria-hidden="true"><Logo play quick />{team && <img className="opening-team" src={teamLogo()} alt="" />}</div>;
}

// The opening logo sits beside the app, in a place of its own that never changes, so it plays once
// straight through. (Its first version was drawn from inside the sign-in check and was rebuilt the
// moment the answer arrived: on a phone the logo flashed, vanished and started again.)
export default function App() {
  // Phone only: the logo's brief build-up while the app opens. It covers the moment before anything has loaded.
  // Only for a real open. A reload in the middle of use (the phone dropping the page while the camera was
  // up, or an update arriving as you move between pages) goes straight back to the app: the
  // logo once played again after photographing a receipt.
  const [opening, setOpening] = useState(() => typeof matchMedia === 'function' && matchMedia('(max-width: 760px)').matches && !midSession()
    // Ledger's iPhone app plays its own opening over the page as it loads, so the page leaves its out.
    && !(window as any).ledgerApp?.intro);
  // The app waits for the drawing to finish. Started together, the phone was too busy building the
  // dashboard to draw the logo's frames: it showed the finished logo, or only a glimpse of it.
  const [started, setStarted] = useState(!opening);
  const start = useCallback(() => setStarted(true), []);
  const closeOpening = useCallback(() => { setStarted(true); setOpening(false); }, []);
  return <>{started && <Gate />}{opening && <Opening onDone={closeOpening} onDrawn={start} />}<AskHost /></>;
}

function Gate() {
  const { data: auth, reload: reloadAuth } = useData('/api/auth/status');
  if (auth) setLogoVersion((auth as any).logoV);
  if (auth) { setBudgetDay((auth as any).budgetDay); setDashBase((auth as any).dash); setAddAccount((auth as any).addAccount); }
  // The holidays this household checked: kept for the next start, and the look redrawn if they differ from last time.
  if (auth && typeof (auth as any).holidays === 'string' && (auth as any).holidays !== holidays()) { setHolidays((auth as any).holidays); applyLook(); }   // which day a budget month starts, before any month is named
  if (auth) setCurrency((auth as any).currency);   // before the pages below draw a single amount
  // Plays once, right after signing in.
  const [welcome, setWelcome] = useState(false);
  const [pkBusy, setPkBusy] = useState(false);
  const [pkErr, setPkErr] = useState('');
  // The setup guide: shown to a new household until they finish it, and on request from Settings.
  const [guide, setGuide] = useState(false);
  useEffect(() => {
    const open = () => setGuide(true);
    addEventListener('ledger-signed-out', reloadAuth);
    addEventListener('ledger-setup', open);
    return () => { removeEventListener('ledger-signed-out', reloadAuth); removeEventListener('ledger-setup', open); };
  }, [reloadAuth]);

  if (!auth) return null;
  // A new household's copy: nothing opens until the first password is set with the setup code.
  if (auth.needsSetupCode) {
    return (
      <div className="signin">
        <div className="card">
          <div className="signin-brand"><Logo /></div>
          {auth.access?.email ? <FirstSignIn email={auth.access.email} onDone={reloadAuth} /> : (
            <>
              <p className="sub first">{t("Welcome. This is your household's Ledger. Enter the setup code you were given and choose a password. You'll use the password to sign in from now on.")}</p>
              <PasswordForm mode="setup" withCode onDone={reloadAuth} />
            </>
          )}
        </div>
      </div>
    );
  }
  if (auth.signedIn && (!auth.setupDone || guide)) return <Setup first={!auth.setupDone} onDone={() => {
    // A household finishing setup for the first time is shown round the app once (see Tour.tsx).
    if (!auth.setupDone) { try { localStorage.setItem('ledger-tour-due', '1'); } catch { /* private window */ } allNewsSeen(); }
    setGuide(false); reloadAuth();
  }} />;
  // A copy that signs in with Cloudflare's check alone: the visitor has already passed it, so let them straight in.
  if (!auth.signedIn && auth.access?.login && auth.access.email) return <AccessSignIn hasPassword={auth.passwordSet} canReset={auth.canReset} canEmail={auth.canEmailReset} onDone={() => { setWelcome(true); reloadAuth(); }} />;
  if (!auth.signedIn && auth.access?.login && !auth.passwordSet) {
    return (
      <div className="signin"><div className="card">
        <div className="signin-brand"><Logo /></div>
        <p className="sub first">{t('This copy of Ledger opens from its web address, after you sign in there with Google or a code sent to your email. Use the link from your welcome email.')}</p>
        {auth.canReset && <ForgotPassword first canEmail={auth.canEmailReset} onDone={() => { setWelcome(true); reloadAuth(); }} />}
      </div></div>
    );
  }
  if (!auth.signedIn) {
    return (
      <div className="signin">
        <div className="card">
          <div className="signin-brand"><Logo /></div>
          <p className="sub first">{appSignIn()?.kept ? t('Sign in to open your finances.') : t('Enter your password to open your finances.')}</p>
          {passkeysPossible() && auth.passkeyOrigins?.includes(location.origin) && (
            <>
              <button
                className="primary passkey" disabled={pkBusy}
                onClick={async () => {
                  setPkBusy(true); setPkErr('');
                  try { await passkeySignIn(); setWelcome(true); reloadAuth(); } catch (e: any) { setPkErr(e.message); }
                  setPkBusy(false);
                }}
              >{pkBusy ? t('Waiting for your device…') : t('Sign in with a passkey')}</button>
              {pkErr && <p className="error" role="alert">{pkErr}</p>}
              <div className="or"><span>{t('or use your password')}</span></div>
            </>
          )}
          <PasswordForm mode="login" onDone={() => { setWelcome(true); reloadAuth(); }} />
          {auth.canReset && <ForgotPassword canEmail={auth.canEmailReset} onDone={() => { setWelcome(true); reloadAuth(); }} />}
        </div>
      </div>
    );
  }
  return (
    <>
      <Shell onAuthChanged={reloadAuth} />
      {welcome && <Welcome onDone={() => setWelcome(false)} />}
    </>
  );
}

/**
 * A notice when a bank connection needs something from the household: the full one at the top of the
 * dashboard, and one slim line on every other page (`slim`, 2026-12-02: someone who opens straight to
 * Transactions used to see only figures that had quietly stopped). It can be put away for a week (per
 * device), comes back sooner if what it says changes, and the put-away is forgotten as soon as the
 * connection is well again (in `Shell`), so the next break always shows.
 */
type BankNeeds = { again: string[]; stale: string[]; failed: string; days?: number };
function BankAttention({ a, slim }: { a?: BankNeeds | null; slim?: boolean }) {
  const [, redraw] = useState(0);
  const [checking, setChecking] = useState(false);
  // Said when "Check again" is refused because today's checks with SimpleFIN are used up; stays until the page changes.
  const [said, setSaid] = useState('');
  if (!a) return null;
  const key = JSON.stringify([a.again, a.stale, !!a.failed]);
  try { const h = JSON.parse(localStorage.getItem('ledger-bank-attention') || 'null'); if (h && h.key === key && h.until > Date.now()) return null; } catch { /* show it */ }
  const list = (names: string[]) => (names.length <= 3 ? names.join(', ') : t('{names} and {n} more', { names: names.slice(0, 3).join(', '), n: names.length - 3 }));
  // The number of days goes into the sentence whole, so each language can say "in 3 days" or "in days" its own way.
  const noNews = (from: string) => (a.days && a.days > 1 ? t('No new figures from {from} in {n} days', { from, n: a.days }) : t('No new figures from {from} in days', { from }));
  if (slim) {
    const what = a.again.length ? (a.again.length === 1 ? t('{bank} needs you to sign in again', { bank: a.again[0] }) : t('{n} banks need you to sign in again', { n: a.again.length }))
      : a.failed ? t("The last bank update didn't go through") : noNews(a.stale.length === 1 ? a.stale[0] : plural(a.stale.length, '{n} account', '{n} accounts'));
    return (
      <div className="bank-slim" role="status" data-go="bank-slim">
        <b>{what}.</b>
        <span className="muted">{t('Figures here may be out of date.')}</span>
        <a href="#dashboard" onClick={jump({ page: 'dashboard', at: '[data-go="bank-notice"]' })}>{t('See what to do')}</a>
      </div>
    );
  }
  return (
    <div className="bank-attention" role="status" data-go="bank-notice">
      <span className="grow">
        {a.again.length > 0 && <><b>{a.again.length === 1 ? t('A bank needs you to sign in again') : t('{n} banks need you to sign in again', { n: a.again.length })}:</b> {list(a.again)}. {a.again.length === 1 ? t('Until you do, at SimpleFIN, its figures here stay as they were.') : t('Until you do, at SimpleFIN, their figures here stay as they were.')} </>}
        {a.failed && <><b>{t("The last bank update didn't go through.")}</b> {t('Ledger will keep trying.')} </>}
        {a.stale.length > 0 && !a.again.length && <><b>{noNews(list(a.stale))}.</b> {t("SimpleFIN hasn't sent anything newer, even if its site shows the connection as OK.")} {a.stale.length === 1 ? t('If nothing arrives by tomorrow, check that bank at SimpleFIN and sign in again if it asks.') : t('If nothing arrives by tomorrow, check those banks at SimpleFIN and sign in again if it asks.')} </>}
      </span>
      {(a.again.length > 0 || a.stale.length > 0) && <a className="button-link" href="https://bridge.simplefin.org/" target="_blank" rel="noreferrer">{t('Open SimpleFIN')}</a>}
      <button className="link" disabled={checking} onClick={async () => {
        // Asks the bank service again now, for someone who has just signed back in over there.
        setChecking(true);
        try { await api('/api/simplefin/sync', { method: 'POST' }); setSaid(''); } catch (e: any) {
          // A real failure shows in the notice itself; today's checks used up is said quietly beneath it.
          if (e?.limit) setSaid(e.message);
        }
        setChecking(false); dispatchEvent(new CustomEvent('ledger-refresh'));
      }}>{checking ? t('Checking…') : t('Check again')}</button>
      <a href="#connections" onClick={jump(GO.bank)}>{t('Details')}</a>
      <button className="link" onClick={() => { try { localStorage.setItem('ledger-bank-attention', JSON.stringify({ key, until: Date.now() + 7 * 86400000 })); } catch { /* private window */ } redraw((n) => n + 1); }}>{t('Hide for a week')}</button>
      {said && <p className="bank-said" role="status">{said}</p>}
    </div>
  );
}

/**
 * A quicker way in next time, offered once to a device that has just signed in by typing the password.
 * On a family copy reached through Cloudflare's check, where the person has already
 * proved who they are with Google or an emailed code: let that be enough and stop asking for Ledger's own
 * password. Otherwise, where the address allows passkeys: sign in with Face ID, Touch ID or the device's PIN.
 * Yes does it; "Not now" puts the offer away on this device for good (both are still in Settings).
 * Kept on the device as localStorage `ledger-signin-tip`: 'due' after a password sign-in, 'done' once answered.
 */
function SignInTip() {
  const { data: auth, reload } = useData<any>('/api/auth/status');
  const [, redraw] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  let due = false, hasKey = false;
  try { due = localStorage.getItem('ledger-signin-tip') === 'due'; hasKey = localStorage.getItem('ledger-passkey-here') === '1'; } catch { /* private window */ }
  if (note) return <div className="bank-attention news-notice" role="status"><span className="grow">{note}</span><button type="button" className="link" onClick={() => setNote('')}>{t('OK')}</button></div>;
  const put = (v: string) => { try { localStorage.setItem('ledger-signin-tip', v); } catch { /* private window */ } redraw((n) => n + 1); };
  // Inside the apps: keep the password just typed on this device, behind Face ID. It comes before the other offers.
  const app = appSignIn();
  if (app?.can && !app.kept && justTyped()) {
    return (
      <div className="bank-attention news-notice" role="status" data-go="keep-password-offer">
        <span className="grow"><b>{t('Sign in with {method} next time?', { method: app.method })}</b> {t('Your password is kept on this {device} only, behind {method}, and never sent anywhere.', { device: deviceWord(), method: app.method })}</span>
        <button type="button" className="primary" onClick={() => { tellApp({ type: 'keep-password', password: justTyped() }); justTyped(''); put('done'); setNote(t('Done. Next time, {method} signs you in.', { method: app.method })); }}>{t('Use {method}', { method: app.method })}</button>
        <button type="button" className="link" onClick={() => { justTyped(''); redraw((n) => n + 1); }}>{t('Not now')}</button>
      </div>
    );
  }
  if (!auth || !due) return null;
  const skip = !!auth.access?.email && !auth.access.login && auth.passwordSet;
  const passkey = !skip && passkeysPossible() && !hasKey;
  if (!skip && !passkey) return null;
  const yes = async () => {
    setBusy(true); setErr('');
    try {
      if (skip) { await api('/api/auth/access', { method: 'PUT', body: { on: true } }); reload(); setNote(t("Done. From now on, signing in at this web address is enough, and Ledger won't ask for its own password. You can change that in Settings, Password.")); }
      else { await addPasskey(deviceName()); setNote(t('Done. Next time, choose "Sign in with a passkey" on the sign-in screen and this device will ask for your face, finger or PIN.')); }
      put('done');
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <div className="bank-attention news-notice" role="status">
      <span className="grow">
        {skip
          ? <><b>{t('Skip the Ledger password next time?')}</b> {t('You already signed in as {email} to reach this page. Ledger can take that as enough and stop asking for its own password too.', { email: auth.access.email })}</>
          : <><b>{t('Sign in without typing next time?')}</b> {t('This device can use Face ID, Touch ID or its PIN for Ledger. Your password keeps working as a backup.')}</>}
        {err && <> <span className="bad">{err}</span></>}
      </span>
      <button type="button" className="primary" disabled={busy} onClick={yes}>{busy ? t('One moment…') : skip ? t('Yes, skip it') : t('Set it up')}</button>
      <button type="button" className="link" onClick={() => put('done')}>{t('Not now')}</button>
    </div>
  );
}

/**
 * The dashboard's reminder to add a pay stub (in case the household forgets), in the same place
 * and shape as the bank notice. Who needs one is decided on the server (`stubReminder` in server/paystub.js).
 * "Add a pay stub" goes to the Taxes page with the form already open. Hidden per device for a month at a time;
 * it comes back sooner if what it says changes.
 */
/** Statements that should be out by now and haven't been uploaded (server/statementremind.js). One quiet line, like the pay stub one. */
type StmtDue = { id: number; name: string; expected: string; missing: string[] };
function StatementReminder({ due }: { due?: StmtDue[] | null }) {
  const [, redraw] = useState(0);
  if (!due || !due.length) return null;
  // Keyed on which debts, not which months: a new month coming due must not undo "Hide for a month" .
  const key = due.map((d) => d.id).join(',');
  try { const h = JSON.parse(localStorage.getItem('ledger-stmt-remind') || 'null'); if (h && h.key === key && h.until > Date.now()) return null; } catch { /* show it */ }
  const names = due.map((d) => d.name);
  const list = names.length <= 3 ? (names.length > 1 ? t('{names} and {last}', { names: names.slice(0, -1).join(', '), last: names[names.length - 1] }) : names[0] ?? '') : t('{names} and {n} more', { names: names.slice(0, 2).join(', '), n: names.length - 2 });
  // "Don't remind me" (some won't want to upload statements at all and shouldn't be asked
  // every month): off for the household, the same switch as Settings, Notifications, "Statement reminders".
  const stop = async () => {
    const set = async (on: boolean) => { try { await api('/api/statements/remind', { method: 'PUT', body: { on } }); } catch { /* the notice stays */ } dispatchEvent(new Event('ledger-refresh')); };
    await set(false);
    offerUndo(t('Statement reminders are off for everyone in this household. You can turn them back on in Settings, Notifications.'), undefined, () => { set(true); });
  };
  const go = () => {
    try { sessionStorage.setItem('ledger-upload-debt', '1'); } catch { /* private window: the page still opens */ }
    if (location.hash === '#debt') dispatchEvent(new Event('ledger-upload-debt')); else goPage('#debt');
  };
  return (
    <div className="bank-attention" role="status">
      <span className="grow"><b>{due.length === 1 && due[0].missing?.length === 1 ? t('A statement is likely out for {list}.', { list }) : t('Statements are likely out for {list}.', { list })}</b></span>
      <button className="button-link" onClick={go}>{t('Upload debt')}</button>
      <button className="link" onClick={() => { try { localStorage.setItem('ledger-stmt-remind', JSON.stringify({ key, until: Date.now() + 30 * 86400000 })); } catch { /* private window */ } redraw((n) => n + 1); }}>{t('Hide for a month')}</button>
      <button className="link" data-go="stmt-stop" onClick={stop}>{t("Don't remind me")}</button>
    </div>
  );
}

type StubNeed = { people: { who: 'you' | 'spouse' | 'pay'; why: 'missing' | 'old' | 'yearend' | 'changed'; date: string; name?: string }[]; joint: boolean; name: string; spouseName?: string };
function StubReminder({ r }: { r?: StubNeed | null }) {
  const [, redraw] = useState(0);
  if (!r || !r.people.length) return null;
  const key = JSON.stringify(r.people.map((p) => [p.who, p.why, p.why === 'changed' ? p.date : '']));
  try { const h = JSON.parse(localStorage.getItem('ledger-stub-remind') || 'null'); if (h && h.key === key && h.until > Date.now()) return null; } catch { /* show it */ }
  // Whose stub, as a name each sentence puts in its own place (no possessive built from an English ending).
  const who = (p: StubNeed['people'][number]) => (p.who === 'spouse' ? r.spouseName || '' : r.name || '');
  const isSpouse = (p: StubNeed['people'][number]) => p.who === 'spouse';
  // Two people (the household and a spouse): each named by a word that slots into the two-person sentences.
  const whose = (p: StubNeed['people'][number]) => (who(p) ? t("{person}'s", { person: who(p) }) : isSpouse(p) ? t("your spouse's") : t('your'));
  const two = (list: StubNeed['people']) => ({ first: whose(list[0]), second: whose(list[1]) });
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const missing = r.people.filter((p) => p.why === 'missing'), old = r.people.filter((p) => p.why === 'old');
  const yearend = r.people.filter((p) => p.why === 'yearend'), changed = r.people.filter((p) => p.why === 'changed');
  const go = () => {
    // Open the Taxes page's household section (folded on a phone) and the stub form inside it.
    try {
      localStorage.setItem('ledger-folds', JSON.stringify({ ...JSON.parse(localStorage.getItem('ledger-folds') || '{}'), 'tax-stubs': true }));
      sessionStorage.setItem('ledger-stub-open', r.people[0].who === 'spouse' ? 'spouse' : 'you');
    } catch { /* private window: the page still opens */ }
    goPage('#taxes');
  };
  // One person's sentence: their name where the household gave one, else "your" or "your spouse's".
  const stubLine = (p: StubNeed['people'][number], s: { mine: string; named: (name: string) => string; spouse: string }) => (who(p) ? s.named(who(p)) : isSpouse(p) ? s.spouse : s.mine);
  return (
    <div className="bank-attention" role="status">
      <span className="grow">
        {missing.length > 0 && <><b>{missing.length === 2 ? t("Your pay stubs haven't been added yet.") : stubLine(missing[0], { mine: t("Your pay stub hasn't been added yet."), named: (name) => t("{name}'s pay stub hasn't been added yet.", { name: cap(name) }), spouse: t("Your spouse's pay stub hasn't been added yet.") })}</b> {missing.length === 2 ? t("Until they are, the tax estimate can't say what you'll owe or get back.") : t("Until it is, the tax estimate can't say what you'll owe or get back.")} </>}
        {old.length > 0 && <><b>{old.length > 1 ? cap(t('{first} and {second} pay stub is more than four months old.', two(old))) : stubLine(old[0], { mine: t('Your pay stub is more than four months old.'), named: (name) => t("{name}'s pay stub is more than four months old.", { name }), spouse: t("Your spouse's pay stub is more than four months old.") })}</b> {t('A recent one keeps the tax estimate close.')} </>}
        {yearend.length > 0 && <><b>{yearend.length > 1 ? t('Add {first} and {second} last pay stub of the year.', two(yearend)) : stubLine(yearend[0], { mine: t('Add your last pay stub of the year.'), named: (name) => t("Add {name}'s last pay stub of the year.", { name }), spouse: t("Add your spouse's last pay stub of the year.") })}</b> {t("It carries the year's final totals, which is as close as the estimate gets before you file.")} </>}
        {changed.length > 0 && <><b>{changed.length === 1 ? t('{name} has changed since the last pay stub was added.', { name: changed[0].name || '' }) : t('{first} and {second} have changed since the last pay stub was added.', { first: changed[0].name || '', second: changed.slice(1).map((p) => p.name).join(' and ') })}</b> {t('A new stub brings the tax estimate up to date.')} </>}
      </span>
      <button className="button-link" onClick={go}>{t('Add a pay stub')}</button>
      <button className="link" onClick={() => { try { localStorage.setItem('ledger-stub-remind', JSON.stringify({ key, until: Date.now() + 30 * 86400000 })); } catch { /* private window */ } redraw((n) => n + 1); }}>{t('Hide for a month')}</button>
    </div>
  );
}

/**
 * The first screen of a new family copy when Cloudflare has already confirmed who the visitor is: they
 * choose how to sign in from now on. That check alone (nothing to remember), or a Ledger password as well.
 */
function FirstSignIn({ email, onDone }: { email: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [withPassword, setWithPassword] = useState(false);
  const claim = async () => {
    setBusy(true); setErr('');
    try { await api('/api/auth/access/claim', { method: 'POST' }); onDone(); } catch (e: any) { setErr(e.message); setBusy(false); }
  };
  return (
    <>
      <p className="sub first">{(() => { const [before, after] = t("Welcome. This is your household's Ledger. You're signed in as {email}.", { email: '\u0000' }).split('\u0000'); return <>{before}<b>{email}</b>{after}</>; })()}</p>
      {!withPassword ? (
        <>
          <p className="sub">{t('How would you like to open Ledger from now on?')}</p>
          <button className="primary passkey" disabled={busy} onClick={claim}>{busy ? t('Opening…') : t('Just this sign-in. No extra password')}</button>
          <small className="first-note">{t("You'll get in the way you just did, with Google or a code sent to your email. Nothing more to remember.")}</small>
          {err && <p className="error" role="alert">{err}</p>}
          <div className="or"><span>{t('or')}</span></div>
          <button disabled={busy} onClick={() => setWithPassword(true)}>{t('Add a Ledger password as well')}</button>
          <small className="first-note">{t('A second lock: after that sign-in, Ledger asks for a password of its own. You can add one later in Settings too.')}</small>
        </>
      ) : (
        <>
          <p className="sub">{t('Enter the setup code from your welcome email and choose a password. Ledger will ask for the password after you sign in.')}</p>
          <PasswordForm mode="setup" withCode onDone={onDone} />
          <button className="link" onClick={() => setWithPassword(false)}>{t('Back')}</button>
        </>
      )}
    </>
  );
}

/** Lets an already-confirmed visitor into a copy that signs in with Cloudflare's check alone. */
function AccessSignIn({ hasPassword, canReset, canEmail, onDone }: { hasPassword: boolean; canReset?: boolean; canEmail?: boolean; onDone: () => void }) {
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    api('/api/auth/access/login', { method: 'POST' }).then(() => live && onDone()).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, []);
  return (
    <div className="signin"><div className="card">
      <div className="signin-brand"><Logo /></div>
      {!err ? <p className="sub first">{t('Opening your Ledger…')}</p> : (
        <>
          <p className="error" role="alert">{err}</p>
          {hasPassword && <PasswordForm mode="login" onDone={onDone} />}
          {canReset && <ForgotPassword first={!hasPassword} canEmail={canEmail} onDone={onDone} />}
        </>
      )}
    </div></div>
  );
}

/** One name per screen: a page, or one of the dashboard's detail views. */
const pageKey = (page: string, view: string) => `${page}/${INSIGHTS.includes(view as InsightView) ? view : ''}`;

/**
 * The line across the top of a public demo copy (server/demo.js): the figures are made up, what a visitor
 * changes is wiped, and what is switched off there. Shown on every page; there is nothing to dismiss.
 */
/** On a device that follows another device's Ledger: one slim line on every page, outside the notices,
 *  saying whose copy this is and how fresh. The fuller sentence is behind its "?". A change the server
 *  turns away (anything not hidden by `html.view-only`) brings the line into view and rings it. */
function ViewOnlyBanner() {
  const { data } = useData('/api/auth/status');
  const v = data?.viewOnly;
  const [busy, setBusy] = useState(false);
  useEffect(() => { document.documentElement.classList.toggle('view-only', !!v); }, [!!v]);
  useEffect(() => {
    const refused = () => { const el = document.querySelector('.view-only-note'); if (el) { el.scrollIntoView({ block: 'center' }); spot(el); } };
    addEventListener('ledger-view-only', refused);
    return () => removeEventListener('ledger-view-only', refused);
  }, []);
  if (!v) return null;
  const at = v.at ? new Date(v.at) : null;
  const today = !!at && at.toDateString() === new Date().toDateString();
  const when = at ? at.toLocaleString(locale(), today ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const from = v.from || t('your other device');
  // The app fetches the newest copy and reloads the page, which ends the spin; the timer is for when it can't.
  const refresh = () => { setBusy(true); setTimeout(() => setBusy(false), 8000); tellApp({ type: 'catch-up' }); };
  return (
    <div className="view-only-note" data-go="view-only" title={t('A copy to look at. This is the Ledger kept on {device}. Changes are made there.', { device: from })}>
      <span><b>{t('Viewing')}</b>{when ? ` · ${t('as of {when}', { when })}` : ''}</span>
      {inPhoneApp() && <button type="button" className={`view-only-refresh${busy ? ' busy' : ''}`} aria-label={t('Refresh from iCloud')} title={t('Refresh')} disabled={busy} onClick={refresh}>↻</button>}
    </div>
  );
}

/** Inside the App Store app: the free trial's last week as a quiet marker, and once it has ended, a line saying
 *  so with the way to unlock. Everything stays readable; what changes things is put away as on a viewing device.
 *  The app decides the state (`ledgerApp.access`, from the App Store's own record on the device); a build that
 *  isn't sold through the store sets none, and nothing shows. */
function AccessNote() {
  const read = () => (window as any).ledgerApp?.access as { state: string; days?: number } | undefined;
  const [a, setA] = useState(read);
  useEffect(() => { const f = () => setA(read()); addEventListener('ledger-app-changed', f); return () => removeEventListener('ledger-app-changed', f); }, []);
  const fresh = a?.state === 'fresh';   // a store build whose trial hasn't been started: also for looking only
  const ended = a?.state === 'expired' || fresh;
  useEffect(() => { document.documentElement.classList.toggle('trial-ended', ended && !(window as any).ledgerMadeUp); }, [ended]);
  useEffect(() => {
    const refused = () => tellApp({ type: 'unlock' });
    addEventListener('ledger-trial-ended', refused);
    return () => removeEventListener('ledger-trial-ended', refused);
  }, []);
  if (!a || a.state === 'unlocked' || a.state === 'checking' || (window as any).ledgerMadeUp) return null;
  if (a.state === 'trial' && (a.days ?? 99) > 3) return null;   // the last three days only
  const left = a.days ?? 0;
  return (
    <div className="view-only-note access-note" data-go="access-note">
      <span>{fresh ? <><b>{t('View only')}</b> · {t('trial not started')}</> : ended ? <><b>{t('Free trial ended')}</b> · {t('view only')}</> : <><b>{t('Free trial')}</b> · {left <= 0 ? t('ends today') : plural(left, '{n} day left', '{n} days left')}</>}</span>
      <button type="button" className="share-what" onClick={() => tellApp({ type: 'unlock' })}>{fresh ? t('Start free trial') : t('Unlock Ledger')}</button>
    </div>
  );
}

/** On a device that shares its Ledger with the household's other devices through iCloud: a small marker, only when
 *  this device may not be up to date (iCloud couldn't be reached, or a change here hasn't gone up yet). The app
 *  says which; nothing shows when all is well. */
// Where a store-installed app sends someone to update; empty until Ledger has its App Store page.
const STORE_LINK = '';
// The day a change was made, for its list's header ("Dec 13"), and its time for the row ("4:51 PM").
const heldDay = (t: number) => { const d = new Date(t); return t > 0 && Number.isFinite(d.getTime()) ? d.toLocaleDateString(locale(), { month: 'short', day: 'numeric' }) : ''; };
const heldTime = (t: number) => { const d = new Date(t); return t > 0 && Number.isFinite(d.getTime()) ? d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) : ''; };
// `amount` and `cat`: a purchase's, so it can be entered again from the list (only ever inside the opened list).
type Held = { key: string; t: number; removed: boolean; text: string; label: string; amount?: number; cat?: string; maybe?: boolean; target?: number; saved?: number; due?: string; follows?: string };

function ShareNote() {
  type Peer = { device: string; version: string; data: number };
  const read = () => (window as any).ledgerApp?.share as { state: string; at: number; by?: string; peers?: { here: string; data: number; ahead: Peer[]; behind: Peer[] } | null } | undefined;
  // The app's word that a change wasn't kept, for when Ledger couldn't tell which (no list kept): until read.
  const kept = () => { try { return sessionStorage.getItem('ledger-share-dropped') != null; } catch { return false; } };
  const [s, setS] = useState(read);
  const [dropped, setDropped] = useState(kept);
  // Every change a replay didn't make, kept beside the Ledger until read (server/localmark.js), oldest first.
  const [held, setHeld] = useState<Held[]>([]);
  // The keys being marked read, while that answer is on its way: never shown again meanwhile.
  const acking = useRef<Set<string> | null>(null);
  // Counted up each time rows are marked read: a list asked for before that answers too late to be shown.
  const readGen = useRef(0);
  const loadHeld = () => { const gen = readGen.current; api<{ items: Held[] }>('/api/replay/held').then((r) => { if (gen === readGen.current) setHeld(withoutKeys(Array.isArray(r?.items) ? r.items : [], acking.current)); }).catch(() => { /* none to show */ }); };
  useEffect(() => { if (inPhoneApp()) loadHeld(); }, []);
  const [busy, setBusy] = useState(false);
  // Careful mode (the app's CrashGuard): sharing and backups paused after openings that didn't finish.
  const [paused, setPaused] = useState<false | 'shared' | 'alone'>(() => (window as any).ledgerApp?.paused || false);
  useEffect(() => {
    const on = () => setPaused((window as any).ledgerApp?.paused || false);
    addEventListener('ledger-app-changed', on); return () => removeEventListener('ledger-app-changed', on);
  }, []);
  useEffect(() => {
    const on = () => {
      const now = read();
      if (now?.state === 'dropped') { try { sessionStorage.setItem('ledger-share-dropped', '1'); } catch { /* shown now only */ } setDropped(true); loadHeld(); }
      setS(now); setBusy(false);
    };
    addEventListener('ledger-share', on); return () => removeEventListener('ledger-share', on);
  }, []);
  if (!inPhoneApp()) return null;
  if (paused) {
    const shared = paused === 'shared';
    return (
      <div className="view-only-note share-note share-update">
        <span><b>{shared ? t('Sharing and backups are paused on this {device}', { device: deviceWord() }) : t('Backups are paused on this {device}', { device: deviceWord() })}</b></span>
        <button type="button" className="primary share-what" onClick={() => tellApp({ type: 'resume-sharing' })}>{t('Turn them back on')}</button>
        <div className="share-why"><Tuck q={t('Why')}>{shared ? t('Ledger had trouble opening the last few times, so it paused sharing, backups and notifications here. Turn them back on to catch up with your other devices. If Ledger has trouble again, it will pause them again.') : t('Ledger had trouble opening the last few times, so it paused backups and notifications here. Turn them back on. If Ledger has trouble again, it will pause them again.')}</Tuck></div>
      </div>
    );
  }
  if (held.length || dropped) {
    const gone = held.filter((x) => x.removed), notKept = held.filter((x) => !x.removed);
    const nG = gone.length, nK = notKept.length;
    const explain = async () => {
      if (acking.current) return;
      const said = heldDialog(held);
      // One list, oldest first, under each day: what it was and what was typed (a purchase's amount and category, a
      // goal's target, what was saved and its date); and when.
      const list = held.length > 1 ? held.map((x) => { const d = heldDetail(x, cents); return { kind: '', name: x.label, at: heldTime(x.t), day: heldDay(x.t), ...(d.figure ? { figure: d.figure } : {}), ...(d.under ? { under: d.under } : {}), ...(d.sub ? { sub: d.sub } : {}) }; }) : undefined;
      const count = list ? countLine(held.length, heldDay(held[0].t), heldDay(held[held.length - 1].t)) : undefined;
      // Only the rows that were drawn count as read; the rest stay listed for next time.
      let shown = allRows(held.length);
      const seen = (rows: number[]) => { shown = rows; };
      // Both kinds: one shared sentence, a short line for each, then the list.
      // Marked read only on Got it: closed any other way (Escape), every row stays listed.
      let ok = false;
      if (said.title) ok = await sure(said.title, { yes: t('Got it'), only: true, parts: said.lines, list, count, shown: seen });
      else { const d = held.length === 1 ? heldDetail(held[0], cents).said : undefined; ok = await sure(said.lines[0].text, { yes: t('Got it'), only: true, ...(d ? { parts: [{ label: '', text: d }] } : {}) }); }
      if (ok !== true) return;
      if (held.length) {
        // The rows read leave the bar at once; if marking them read fails, they come back to it.
        const keys = readKeys(held, shown), before = held;
        acking.current = new Set(keys);
        setHeld(withoutKeys(held, keys));
        try { const r = await api<{ items: Held[] }>('/api/replay/held/read', { method: 'POST', body: { keys } }); readGen.current++; setHeld(Array.isArray(r?.items) ? r.items : []); }
        catch { setHeld(before); return; }
        finally { acking.current = null; }
      }
      try { sessionStorage.removeItem('ledger-share-dropped'); } catch { /* nothing kept */ }
      setDropped(false);
    };
    const n = held.length || 1;
    // Short enough for one line beside "What to do" at 320 wide.
    const many = n.toLocaleString(locale());
    const bar = nG ? (n > 1 ? t('{n} changes need a look', { n: many }) : t('One change needs a look'))
      : n > 1 ? t("{n} changes weren't kept", { n: many }) : t("One change wasn't kept");
    return (
      <div className="view-only-note share-note share-held">
        <span><b>{bar}</b></span>
        <button type="button" className="share-what" onClick={explain}>{t('What to do')}</button>
      </div>
    );
  }
  // Another device saved this Ledger with data this one can't open yet: it has to update to keep sharing. The button
  // follows how the app was installed: TestFlight now, the App Store once it is there, none for a build from the Mac.
  const from = (window as any).ledgerApp?.from as string | undefined;
  const update = from === 'testflight' ? { href: 'itms-beta://', label: t('Open TestFlight') } : from === 'store' && STORE_LINK ? { href: STORE_LINK, label: t('Open App Store') } : null;
  // A copy from an older Ledger was set down here and is brought up to date at the next start (the iPhone's engine
  // can't restart while it runs): at most once per update per household.
  if (s?.state === 'restart') {
    return (
      <div className="view-only-note share-note share-update">
        <span><b>{t('To finish updating, close Ledger and open it again.')}</b></span>
        <div className="share-why"><Tuck q={t('How')}>{t('Swipe up from the bottom and pause to see your open apps, then swipe Ledger away. Open it again from the home screen.')}</Tuck></div>
      </div>
    );
  }
  // This device's own Ledger failed SQLite's check when a backup or a save was made: nothing was made or thinned,
  // and it says so until a later copy passes. Wording: amber, "needs repairing", never "damaged" or "corrupt" on screen, and say what a restore costs. On a
  // shared Ledger the newest good copy another device saved comes first, so nobody else's changes are thrown away.
  if (s?.state === 'damaged') {
    const mine = s.by === 'this', other = !mine && !!s.by, from = mine || other;
    return (
      <div className="view-only-note share-note share-update">
        <span><b>{t('Your Ledger on this {device} needs repairing', { device: deviceWord() })}</b></span>
        {from && <button type="button" className="primary share-what" onClick={() => tellApp({ type: 'share-repair' })}>{mine ? t('Get the last copy this {device} saved', { device: deviceWord() }) : t('Get the copy from {device}', { device: s.by! })}</button>}
        <button type="button" className={`${from ? '' : 'primary '}share-what`} onClick={() => tellApp({ type: 'icloud', part: 'backups' })}>{t('Restore a backup')}</button>
        <div className="share-why"><Tuck q={t('What happened')}>{mine
          ? t("Your earlier backups are safe. Until this is fixed, this {device} won't back up or share, so the problem can't spread. Getting the last copy this {device} saved keeps everyone's changes, and anything added here is listed for you to check and enter again. Restoring an older backup instead would lose what was added since it was made, here and on your other devices.", { device: deviceWord() })
          : other ? t("Your earlier backups are safe. Until this is fixed, this {device} won't back up or share, so the problem can't spread. Getting the copy from {other} keeps everyone's changes, and anything added here is listed for you to check and enter again. Restoring an older backup instead would lose what was added since it was made, here and on your other devices.", { device: deviceWord(), other: s.by! })
          : t("Your earlier backups are safe. Until this is fixed, this {device} won't back up or share, so the problem can't spread. Restoring the newest backup brings back everything up to when it was made. Anything added since that backup will need entering again.", { device: deviceWord() })}</Tuck></div>
      </div>
    );
  }
  if (s?.state === 'update') {
    return (
      <div className="view-only-note share-note share-update">
        <span><b>{t('Update Ledger on this {device} to keep sharing', { device: deviceWord() })}</b></span>
        {update && <a className="share-what" href={update.href}>{update.label}</a>}
        <div className="share-why"><Tuck q={t('Why')}>{t("Ledger on {other} is newer, so {thisDevice} can't take in its changes until you update. What you enter here in the meantime isn't sent; after the update Ledger lists it for you to check and enter again.", { other: s.by || t('another of your devices'), thisDevice: thisDevice() })}</Tuck></div>
      </div>
    );
  }
  // This device is a version behind another that shares the Ledger, but still syncs: one quiet line, put away per
  // pairing of versions. Another device behind is only mentioned when it truly can't sync (a line about
  // someone else's phone that changes nothing is noise).
  if (s?.state === 'ok' && s.peers) {
    const p = s.peers, ahead = p.ahead?.[0], stuck = (p.behind || []).find((b) => (b.data ?? 1) < p.data);
    const key = ahead ? `a:${ahead.device}:${ahead.version}:${p.here}` : stuck ? `s:${stuck.device}:${stuck.version}:${p.here}` : '';
    let hidden = false; try { hidden = !!key && localStorage.getItem('ledger-peer-note') === key; } catch { /* shown */ }
    if (key && !hidden) {
      const line = ahead ? t('{other} has a newer Ledger. Update this {device} when you can.', { other: ahead.device, device: deviceWord() }) : t("{other} can't sync until Ledger is updated on it.", { other: stuck!.device });
      const hide = () => { try { localStorage.setItem('ledger-peer-note', key); } catch { /* fine */ } setS({ ...s, peers: null }); };
      return (
        <div className={`view-only-note share-note${ahead ? '' : ' share-update'}`}>
          <span>{line}</span>
          <button type="button" className="view-only-refresh" aria-label={t('Hide this note')} title={t('Hide')} onClick={hide}>×</button>
        </div>
      );
    }
  }
  if (!s || s.state === 'ok' || s.state === 'dropped') return null;
  const at = s.at ? new Date(s.at) : null;
  const today = !!at && at.toDateString() === new Date().toDateString();
  const when = at ? at.toLocaleString(locale(), today ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const refresh = () => { setBusy(true); setTimeout(() => setBusy(false), 8000); tellApp({ type: 'catch-up' }); };
  return (
    <div className="view-only-note share-note" title={s.state === 'offline' ? t("This device couldn't reach iCloud, so another device may have changes it hasn't seen.") : t("A change made here hasn't been saved to iCloud yet.")}>
      <span><b>{s.state === 'offline' ? t('Not up to date') : t('Not saved yet')}</b>{when ? ` · ${t('as of {when}', { when })}` : ''}</span>
      <button type="button" className={`view-only-refresh${busy ? ' busy' : ''}`} aria-label={t('Try iCloud again')} title={t('Try again')} disabled={busy} onClick={refresh}>↻</button>
    </div>
  );
}

function DemoBanner() {
  const { data: auth } = useData<any>('/api/auth/status');
  const d = auth?.demo;
  if (!d) return null;
  return (
    <div className="bank-attention demo-banner" role="note">
      <span className="grow"><b>{t('This is a demo.')}</b> {t('Every figure here is made up.')}<span className="demo-more"> {t('Click around and change anything you like: it is all wiped and started fresh within the hour. Bank sync, uploads and email are switched off here, and Ask your CFO shows example answers.')}</span></span>
      {d.repo && <a className="button" href={`https://github.com/${d.repo}`} target="_blank" rel="noreferrer">{t('Get Ledger')}</a>}
      {(d.version || d.updated) && <small className="demo-build">{d.version ? t('Running version {version}.', { version: d.version }) : ''}{d.updated ? ` ${t('Updated {day}.', { day: new Date(`${d.updated}T12:00:00`).toLocaleDateString(deviceLocale(), { month: 'long', day: 'numeric', year: 'numeric' }) })}` : ''}</small>}
    </div>
  );
}

/** Inside the apps, while someone is looking around with made-up figures (server/madeup.js): one slim line on
 *  every page with the way to their own Ledger. The app puts the untouched Ledger back, so nothing is kept. */
/** A Ledger on a server that was moved into one of the apps: it says so, and can be taken up again here. */
function MovedNote() {
  const { data: auth, reload } = useData<any>('/api/auth/status');
  if (!auth?.moved) return null;
  const day = new Date(auth.moved).toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
  const back = async () => {
    if (!(await sure(t('Use this Ledger here again? It will update from the bank again. Do this only if you are not using the copy in the Ledger app, or both would use the same bank connection.')))) return;
    try { await api('/api/moved', { method: 'POST', body: { on: false } }); reload(); } catch (e: any) { alert(e.message); }
  };
  return (
    <div className="made-up-note moved-note" role="status">
      <span>{t('Moved to the Ledger app on {day}. This copy no longer updates from the bank.', { day })}</span>
      <button type="button" onClick={back}>{t('Use it here again')}</button>
    </div>
  );
}

function MadeUpNote({ page }: { page: string }) {
  const { data: auth } = useData<any>('/api/auth/status');
  useEffect(() => { (window as any).ledgerMadeUp = !!auth?.madeUp; if (auth?.madeUp) document.documentElement.classList.remove('trial-ended'); }, [auth?.madeUp]);
  if (!auth?.madeUp) return null;
  return (
    <>
      <div className="view-only-note made-up-note" data-go="made-up">
        <span><b>{t('Made-up figures')}</b></span>
        <button type="button" className="share-what" onClick={() => tellApp({ type: 'start-own' })}>{t('Start my own Ledger')} ›</button>
      </div>
      {/* The app's best moment, which nobody would find otherwise. */}
      {page === 'dashboard' && <p className="made-up-try"><button type="button" className="link" data-go="made-up-receipt" onClick={() => (window as any).ledgerGo?.('scan')}>{t('Watch your CFO read a receipt')} ›</button></p>}
    </>
  );
}

function Shell({ onAuthChanged }: { onAuthChanged: () => void }) {
  const cfoWho = useAi().claude ? 'Claude' : 'Chief';
  const [page, setPage] = useState<PageId>(fromHash);
  // The part after a slash picks a view within a page, as in #transactions/review.
  const [view, setView] = useState(() => location.hash.split('/')[1] ?? '');
  const shown = useRef(pageKey(page, view));
  // A copy started with no time zone runs on world time until a browser says where it is (server/db.js).
  // Asked once per load; the server only takes the first answer.
  useEffect(() => {
    (async () => {
      try {
        const c = await (await fetch('/api/clock')).json();
        if (!c?.needs) return;
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (!zone) return;
        const r = await fetch('/api/clock', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ zone }) });
        if (r.ok && (await r.json()).changed) window.dispatchEvent(new Event('ledger-refresh'));
      } catch { /* the clock stays as it was */ }
    })();
  }, []);
  const { data: months, reload: reloadMonths } = useData<string[]>('/api/months');
  const { data: bank, reload: reloadBank } = useData('/api/simplefin');
  // Once the banks are well again, a "Hide for a week" from the last break is forgotten, so the next one shows.
  useEffect(() => {
    if (bank && bank.connected && !bank.attention) { try { localStorage.removeItem('ledger-bank-attention'); } catch { /* private window */ } }
  }, [bank]);
  const { data: stubs } = useData<{ remind?: StubNeed }>('/api/paystub');
  const { data: stmts } = useData<{ due?: StmtDue[] }>('/api/statements/remind');
  // Logos Claude has found for merchants; set before the pages draw so every row can use them.
  const { data: foundLogos, reload: reloadLogos } = useData<{ found: Record<string, string>; chosen: Record<string, string> }>('/api/logos/found');
  if (foundLogos) setFoundLogos(foundLogos);
  useEffect(() => {
    addEventListener('ledger-logos', reloadLogos);
    return () => removeEventListener('ledger-logos', reloadLogos);
  }, [reloadLogos]);
  const [month, setMonth] = useState('');
  // A page can ask for another month to be shown (the empty month on Transactions offers the one before).
  useEffect(() => {
    const on = (e: Event) => { const m = (e as CustomEvent).detail; if (typeof m === 'string' && /^\d{4}-\d{2}$/.test(m)) setMonth(m); };
    addEventListener('ledger-month', on);
    return () => removeEventListener('ledger-month', on);
  }, []);
  const active = (month && months?.includes(month) ? month : months?.[0]) || '';

  // Shortly after the app opens, the data every page needs is fetched quietly, one request at a
  // time, and kept (see `useData`). The first visit to a page then draws complete straight away, as
  // revisits do, and doesn't show an empty page while it loads. (On a freshly opened copy the
  // screen went black for a moment otherwise.)
  useEffect(() => {
    if (!active) return;
    let stop = false;
    const urls = [
      `/api/summary?month=${active}`, `/api/transactions?month=${active}`, '/api/categories', '/api/accounts', '/api/checking', '/api/cashflow', '/api/goals',
      '/api/summary', '/api/recurrings/ignored', '/api/debts', '/api/reports', '/api/tax', '/api/paystub', '/api/gig',
    ];
    const timer = setTimeout(async () => {
      for (const url of urls) {
        if (stop) return;
        if (lastLoaded(url) !== undefined) continue;
        try { const d = await api(url); if (lastLoaded(url) === undefined) noteLoaded(url, d); } catch { /* the page will ask again itself */ }
      }
    }, 700);
    return () => { stop = true; clearTimeout(timer); };
  }, [active]);

  // "Ask your CFO" opens as a panel over whatever page you're on. A click anywhere outside it, the
  // Close button or Escape puts it away; the conversation is kept until the app is reloaded.
  const [cfo, setCfo] = useState(false);
  const [cfoEver, setCfoEver] = useState(false);
  useEffect(() => {
    const open = () => { setCfoEver(true); setCfo(true); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setCfo(false); };
    const shut = () => setCfo(false);            // the tour puts the panel away when it moves on
    addEventListener('ledger-cfo', open);
    addEventListener('ledger-cfo-close', shut);
    addEventListener('keydown', key);
    return () => { removeEventListener('ledger-cfo', open); removeEventListener('ledger-cfo-close', shut); removeEventListener('keydown', key); };
  }, []);

  useEffect(() => {
    const go = () => { setPage(fromHash()); setView(location.hash.split('/')[1] ?? ''); };
    const onHash = () => {
      // Moving to another page cross-fades: the old one fades out as the new one comes in.
      const next = pageKey(fromHash(), location.hash.split('/')[1] ?? '');
      const doc = document as Document & { startViewTransition?: (change: () => void) => { ready: Promise<unknown>; finished: Promise<unknown> } };
      const moving = next !== shown.current;
      shown.current = next;
      // (A fade cut short by the next tap is fine, so that isn't reported as an error.)
      // Phone only. On the computer the browser's cross-fade works from flat pictures of the screen, and a picture
      // can't hold the side menu's frosted glass, so the menu lost its frost for a moment on every click. There the
      // new page simply fades in (see `.page` in styles.css) and the menu is never touched.
      // Not inside another app's frame (the Home Assistant app): there the phone's browser takes the fade's
      // picture of the whole screen, the other app's header included, and leaves it lying over the new page,
      // so the old page and a second header showed through the new one (seen on a phone).
      const framed = (() => { try { return window.self !== window.top; } catch { return true; } })();
      if (moving && !framed && innerWidth < 761 && doc.startViewTransition && !reducedMotion() && document.visibilityState === 'visible') {
        // A browser can drop a fade (the app went to the background, say) without
        // switching the page, so the switch is made anyway if it hasn't happened shortly.
        let switched = false;
        // The jump to the top happens with the switch, so the old page isn't seen scrolling away first.
        const change = () => { switched = true; go(); scrollTo(0, 0); };
        const fade = doc.startViewTransition(() => flushSync(change));
        fade.ready.catch(() => {});
        fade.finished.catch(() => {});
        setTimeout(() => { if (!switched) change(); }, 350);
      }
      else { go(); if (moving) scrollTo(0, 0); }
    };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  const usesMonth = page === 'dashboard' || page === 'transactions' || page === 'budgets';
  const narrow = usePhone();   // follows a fold: the header's month and buttons change with the screen
  const title = PAGES.find((p) => p.id === page)!.label;
  const taxesOn = useTaxes();
  const tabs = PAGES.filter((p) => p.id !== 'connections' && p.id !== 'cfo' && p.id !== 'about' && (taxesOn || p.id !== 'taxes'));

  const news = useUnseenNews().length;
  const needsFixing = useNeeds();
  useLowWatch();
  return (
    <div className="shell">
      <nav className="sidebar" aria-label={t('Sections')}>
        <div className="brand with-logo"><Logo loop /></div>
        {PAGES.filter((p) => p.id !== 'cfo' && (taxesOn || p.id !== 'taxes')).map((p) => (
          <a key={p.id} href={p.id === 'about' ? aboutLink(news) : `#${p.id}`} className={`nav ${page === p.id ? 'on' : ''}`} aria-current={page === p.id ? 'page' : undefined}>
            <NavIcon id={p.id} />
            {p.label}
            {p.id === 'about' && news > 0 && <span className="news-dot" role="img" aria-label={t('Something new')} />}
            {p.id === 'connections' && needsFixing > 0 && <span className="news-dot needs-dot" role="img" aria-label={t('Something needs fixing')} />}
          </a>
        ))}
        <a href="#cfo" className={`cfo-button ${cfo ? 'on' : ''}`} aria-expanded={cfo} aria-label={cfoWho === 'Claude' ? t('Ask your CFO, your Claude Financial Officer') : t('Ask your CFO, your Chief Financial Officer')}
          onClick={(e) => { e.preventDefault(); if (cfo) setCfo(false); else dispatchEvent(new Event('ledger-cfo')); }}>
          <span>{t('Ask your')}</span>
          <CfoSeal size={84} />
        </a>
        {!narrow && <WeekTip />}
        {!narrow && <TeamMark />}
        {!narrow && <HolidayGreeting />}
        {bank?.sampleData && <div className="sample-note" data-stage-foot="">{bank?.demo ? t('A demo with made-up figures.') : (window as any).ledgerMadeUp ? t('Made-up figures, to look around with.') : <>{t('Sample data.')} {(() => { const [before, after] = t('{link} to see your own.', { link: '\u0000' }).split('\u0000'); return <>{before}<a href="#connections" onClick={jump(GO.bank)}>{t('Connect your bank')}</a>{after}</>; })()}</>}</div>}
      </nav>

      <main className="main" data-page={page}>
        <DemoBanner />
        <MadeUpNote page={page} />
        <MovedNote />
        {page !== 'dashboard' && <BankAttention a={bank?.attention} slim />}
        {/* One notice at a time, the most pressing first; the rest wait behind "N more" (2026-11-29, the redesign). */}
        <NoticeStack>
          {page === 'dashboard' && <BankAttention a={bank?.attention} />}
          {page === 'dashboard' && <LangTold />}
          {page === 'dashboard' && <NeedsBox only="held" />}
          {page === 'dashboard' && <NotifyOffer />}
          {page === 'dashboard' && <StubReminder r={stubs?.remind} />}
          {page === 'dashboard' && <StatementReminder due={stmts?.due} />}
          {page === 'dashboard' && <OwedNotice />}
          {page === 'dashboard' && <UpdateNotice />}
          {page === 'dashboard' && <SignInTip />}
          {page === 'dashboard' && <NewsNotice mark={<Logo />} />}
        </NoticeStack>
        <header className="topbar">
          {/* The page's own icon sits large and faint behind the start of the title, and the
              title's letters dissolve in from left to right each time the page changes. */}
          <h1 className="page-title" key={page} aria-label={title}>
            <span className="title-mark" aria-hidden="true"><NavIcon id={page} /></span>
            <span className="title-text" aria-hidden="true">
              {[...title].map((ch, i) => <span key={i} className="ch" style={{ '--i': i } as React.CSSProperties}>{ch}</span>)}
            </span>
          </h1>
          {page === 'dashboard' && !narrow && <TeamName />}
          <div className="topbar-right">
            {!narrow && <ViewOnlyBanner />}
            {!narrow && <ShareNote />}
            {!narrow && <AccessNote />}
            {usesMonth && months && months.length > 0 && (
              <select className="month" value={active} onChange={(e) => setMonth(e.target.value)} aria-label={t('Month')}>
                {months.map((m) => (
                  // A phone has no room for "November 2026" beside a long page title, so the month is shortened there.
                  <option key={m} value={m}>{narrow ? (largeText() ? periodShort(m).split(' ')[0] : periodShort(m)) : periodLong(m)}</option>
                ))}
              </select>
            )}
            {!narrow && <SearchButton />}
            {page !== 'connections' && (
              <a href="#connections" className="gear" aria-label={t('Settings')}><NavIcon id="connections" /></a>
            )}
          </div>
        </header>
        {narrow && <ViewOnlyBanner />}
        {narrow && <ShareNote />}
        {narrow && <AccessNote />}
        <div className="page" key={pageKey(page, view)}>
        {page === 'cfo' ? (
          <Cfo />
        ) : page === 'about' ? (
          <About />
        ) : page === 'connections' ? (
          <Connections onChanged={() => { reloadMonths(); reloadBank(); onAuthChanged(); }} />
        ) : active ? (
          <>
            {page === 'dashboard' && (INSIGHTS.includes(view as InsightView)
              ? <Insight month={active} view={view as InsightView} />
              : <Dashboard month={active} />)}
            {page === 'transactions' && <Transactions key={view === 'review' ? 'review' : 'all'} month={active} review={view === 'review'} start={view} />}
            {page === 'budgets' && <Budgets month={active} />}
            {page === 'recurring' && <Recurring />}
            {page === 'debt' && <Debt />}
            {page === 'taxes' && (taxesOn ? <Taxes /> : <TaxesOff />)}
            {page === 'accounts' && <Accounts />}
            {page === 'reports' && <Reports />}
          </>
        ) : months ? (
          <Empty icon="🏦" action={{ label: t('Connect your bank'), run: () => goTo(GO.bank) }} quiet={{ label: t('Add one by hand'), run: () => openIn('add') }}>{t('Connect your bank, or add a purchase yourself, and your money shows up here.')}</Empty>
        ) : null}
        </div>
      </main>

      {active && <AddButton onTransactions={page === 'transactions'} />}

      <LogoDialog />
      <IconDialog />
      <UndoToast />
      <GuideHost />
      <SearchAll />
      <PayAsk />
      <HeldAmount />
      <Tour />

      {cfoEver && (
        <div className={`cfo-overlay ${cfo ? 'open' : ''}`} onClick={() => setCfo(false)} aria-hidden={!cfo}>
          <aside className="cfo-panel" role="dialog" aria-label={t('Ask your CFO')} onClick={(e) => e.stopPropagation()}>
            <div className="cfo-panel-head">
              <span>{t('Ask your CFO')}</span>
              <button className="link" onClick={() => setCfo(false)}>{t('Close')}</button>
            </div>
            <Cfo />
          </aside>
        </div>
      )}

      <PhoneMenu tabs={tabs} page={page} />
    </div>
  );
}
