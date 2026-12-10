// "Take me there" (asked for 2026-11-25: a link that says where a setting is should land on the setting
// itself, not on the page it lives on, and should show which thing it means). One helper for every such
// link in the app: it opens the page, unfolds the section, brings the exact control into view and rings
// it for a couple of seconds, the way the guided tour lights its stops.
//
//   page   the page to open (left out: stay here)
//   fold   the section, or sections from the outside in, to unfold
//   at     what to land on: selectors in order of preference, comma separated. The first one that is on
//          screen wins, so a list can say "the link on a computer, else the ⋯ button on a phone".
//   open   'cfo' opens the CFO's panel first
//
// Controls a link lands on carry a `data-go` name. When one is renamed or moved, keep its name, or change
// the entry in GO below.
import type { MouseEvent } from 'react';
import { setPage } from './base';

export type Go = { page?: string; fold?: string | string[]; at?: string; open?: 'cfo' };

/** The places links elsewhere in the app send people. */
export const GO = {
  ai: { page: 'connections', fold: ['ai', 'ai-key'], at: '[data-go="ai-route"], [data-go="ai-key"]' },
  bank: { page: 'connections', fold: 'bank', at: '[data-go="bank-token"]' },
  importFile: { page: 'connections', fold: 'import' },
  classCalendar: { page: 'connections', fold: 'vipkid' },
  gig: { page: 'connections', fold: 'gig', at: '[data-go="gig-owed"]' },
  goals: { page: 'accounts', at: '[data-go="goals"]' },
  allowance: { page: 'accounts', at: '[data-news="allowance"]' },
  otherIncome: { page: 'taxes', fold: 'tax-more', at: '[data-go="other-income"]' },
  sideGig: { page: 'connections', fold: 'gig' },
  setBalance: { page: 'accounts', at: '[data-go="set-balance"], [data-go~="by-hand"] .more-btn' },
} satisfies Record<string, Go>;

/** Where each "Show me" button under a CFO answer lands. The ids and their words are the server's (PLACES in
 *  server/cfo.js): keep the two lists in step. `run` is one of the doors in window.ledgerGo (src/base.ts). */
export const CFO_PLACES: Record<string, Go | { run: string }> = {
  'add-bill': { page: 'recurring', at: '[data-tour="add-bill"]' },
  'bills-calendar': { page: 'recurring', at: '[data-go="bills-view"]' },
  recurring: { page: 'recurring', at: '.page-title' },
  'add-purchase': { run: 'add' }, 'add-deposit': { run: 'deposit' }, 'record-transfer': { run: 'transfer' }, 'upload-receipt': { run: 'scan' },
  transactions: { page: 'transactions', at: '.page-title' },
  budgets: { page: 'budgets', at: '[data-go="cat-list"]' },
  'plan-next-month': { page: 'budgets', at: '[data-go="plan-ahead"]' },
  'by-paycheck': { page: 'budgets', at: '[data-go="by-paycheck"]' },
  'expense-report': { page: 'taxes', fold: 'tax-gig-report', at: '[data-go="gig-report"]' }, 'log-miles': { run: 'miles' },
  debt: { page: 'debt', at: '.page-title' },
  'payoff-order': { page: 'debt', at: '[data-go="pay-off"]' },
  'try-payoff-plan': { page: 'debt', fold: 'debt-try', at: '[data-go="plan-try"]' },
  accounts: { page: 'accounts', at: '.page-title' },
  'add-account': { page: 'accounts', at: '[data-go="add-by-hand"]' },
  'savings-goals': GO.goals,
  reports: { page: 'reports', at: '.page-title' },
  taxes: { page: 'taxes', at: '.page-title' },
  'customize-dashboard': { page: 'dashboard', at: '[data-go="dash-customize"]' },
  'connect-bank': GO.bank, 'import-file': GO.importFile, 'side-gig': GO.sideGig, 'ai-settings': GO.ai,
  paydays: { page: 'connections', fold: 'paydays' },
  currency: { page: 'connections', fold: 'currency' },
  'budget-month': { page: 'connections', fold: 'budget-month' },
  alerts: { page: 'connections', fold: 'alerts' },
  'summary-email': { page: 'connections', fold: 'email' },
  look: { page: 'connections', at: '[data-go="appearance"]' },
  holidays: { page: 'connections', fold: 'look-scenes', at: '[data-go="holiday-list"]' },
  'team-themes': { page: 'connections', fold: 'look-team' },
  password: { page: 'connections', fold: 'password', at: '[data-go="password"]' },
  'download-data': { page: 'connections', fold: 'export' },
  updates: { page: 'connections', fold: 'updates' },
  about: { page: 'about', at: '.page-title' },
};

/** Where "Take me there" in a guide lands: the control the guide starts from. The ids are the guides' own
 *  (GUIDE_IDS in src/GuideLink.tsx). When a guide's first step changes, change its entry here. */
export const GUIDE_PLACES: Record<string, Go> = {
  bank: GO.bank,
  paydays: { page: 'connections', fold: 'paydays' },
  add: { at: '.fab' }, receipt: { at: '.fab' },
  'catch-up': { open: 'cfo', at: '.cfo-attach, .cfo-idea-file, .cfo-ask, .cfo-panel .empty, .cfo-panel-head' },
  split: { page: 'transactions', at: '[data-go="tx-more"], .more-btn' }, 'leave-out': { page: 'transactions', at: '[data-go="tx-more"], .more-btn' },
  plan: { page: 'budgets', at: '[data-go="plan-ahead"]' },
  bill: { page: 'recurring', at: '.more-btn, [data-tour="add-bill"]' },
  arrange: { page: 'dashboard', at: '[data-go="dash-customize"]' },
  account: { page: 'accounts', at: '[data-go="add-by-hand"]' },
  cfo: { open: 'cfo', at: '.cfo-ask, .cfo-panel .empty, .cfo-panel-head' },
  ai: GO.ai,
  'sharper-logos': { page: 'connections', fold: ['ai', 'ai-logos'], at: '[data-go="sharper-logos"]' },
  'head-start': GO.importFile,
  'apple-pay': { page: 'connections', fold: 'applepay' },
};

const onScreen = (el: Element) => el.getClientRects().length > 0;

/** Rings one thing on the page for a moment. */
export function spot(el: Element) {
  el.classList.remove('spot');
  void (el as HTMLElement).offsetWidth; // so the ring plays again if it was only just shown
  el.classList.add('spot');
  setTimeout(() => el.classList.remove('spot'), 2600);
}

export function goTo(go: Go) {
  const folds = go.fold ? (Array.isArray(go.fold) ? go.fold : [go.fold]) : [];
  if (folds.length) {
    try {
      const saved = JSON.parse(localStorage.getItem('ledger-folds') || '{}');
      for (const f of folds) saved[f] = true;
      localStorage.setItem('ledger-folds', JSON.stringify(saved));
    } catch { /* private window: the sections are still asked to open below */ }
  }
  const here = location.hash.slice(1).split('/')[0] || 'dashboard';
  // Going to a page puts the CFO's panel away. Until 2026-12-06 its "Set up AI" button opened Settings underneath the
  // panel, which stayed in front, and a tester reported that nothing happened.
  if (go.page && go.open !== 'cfo') dispatchEvent(new Event('ledger-cfo-close'));
  if (go.page && here !== go.page) setPage(`#${go.page}`);
  if (go.open === 'cfo') dispatchEvent(new Event('ledger-cfo'));
  const unfold = () => folds.forEach((f) => dispatchEvent(new CustomEvent('ledger-fold-open', { detail: f })));
  unfold();

  const wanted = go.at ? go.at.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const section = folds.length ? `[data-fold="${folds[folds.length - 1]}"]` : '';
  if (!wanted.length && !section) return;
  // The page draws, then its data arrives, then a section's contents: look for a few seconds. The section
  // itself is settled for only once the exact control has had time to appear.
  let tries = 0;
  const find = () => {
    for (const sel of wanted) {
      const el = [...document.querySelectorAll(sel)].find(onScreen);
      if (el) return el;
    }
    if (section && (tries >= 8 || !wanted.length)) {
      const fold = document.querySelector(section);
      if (fold && onScreen(fold)) return fold.querySelector('.fold-head') || fold;
    }
    return null;
  };
  const look = () => {
    if (tries === 2) unfold(); // a section inside a section exists only once the outer one has opened
    const el = find();
    if (!el) { if (++tries < 30) setTimeout(look, 170); return; }
    if (el instanceof HTMLDetailsElement) el.open = true;   // a folded part of a page that is landed on opens
    const tall = el.getBoundingClientRect().height > innerHeight * 0.5;
    el.scrollIntoView({ block: tall ? 'start' : 'center' });
    spot(el);
  };
  setTimeout(look, 150);
}

/** For a link: `<a href="#connections" onClick={jump(GO.ai)}>`. The plain address still works without script. */
export const jump = (go: Go) => (e: MouseEvent) => { e.preventDefault(); goTo(go); };
