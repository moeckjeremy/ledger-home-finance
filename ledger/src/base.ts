// Where this copy of Ledger lives. Normally that is the root of its own address and BASE is empty.
// Inside Home Assistant (the add-on) the pages sit under a longer path that Home Assistant chooses,
// so every address that starts at the root has to be given that path first. `at()` does it for the
// addresses written into the page (pictures, downloads, films); calls made with fetch are covered
// once, below.
export const BASE = location.pathname.replace(/\/[^/]*$/, '');
export const at = (path: string) => (BASE && path.startsWith('/') ? BASE + path : path);

if (BASE) {
  const plain = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => plain(typeof input === 'string' ? at(input) : input, init)) as typeof window.fetch;
}

/**
 * Move to one of Ledger's pages ("#budgets", "#transactions/scan").
 *
 * Ledger's pages are named by what follows the "#" in the address. Setting `location.hash`, or
 * following a link to "#budgets", is treated by the browser as a small navigation, and Apple's web
 * engine (Safari, every iPhone browser, the iPhone and Mac apps) answers that by fetching the whole
 * page again a moment later when Ledger is reached at a plain-http address on a home network: pages
 * jumped, the tour ended by itself, and a receipt scanned from the dashboard was lost (seen on a
 * Mac and a phone). Changing the address through the browser's history is not a navigation,
 * so nothing is fetched. The page is then told in the usual way, with a `hashchange` event, so every
 * listener in the app works as before. **Use this, never `location.hash = ...`.**
 */
export function setPage(hash: string) {
  const to = hash.startsWith('#') ? hash : `#${hash}`;
  if ((to === '#' ? '' : to) === location.hash) return;
  const from = location.href;
  try { history.pushState(null, '', to === '#' ? location.pathname + location.search : to); }
  catch { location.hash = to; return; }   // a browser that refuses: the old way still works
  dispatchEvent(new HashChangeEvent('hashchange', { oldURL: from, newURL: location.href }));
}

// A click on any link to one of Ledger's own pages goes the same way. Links that something else has
// already handled, that open elsewhere, or that are clicked with a key held (a new tab) are left alone.
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const link = (e.target as Element | null)?.closest?.('a[href^="#"]') as HTMLAnchorElement | null;
  if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
  e.preventDefault();
  setPage(link.getAttribute('href') || '#');
});

// The Mac and iPad apps' menus and keyboard shortcuts come in through this one door
// (`window.ledgerGo('budgets')`, 'add', 'deposit', 'transfer', 'scan', 'cfo', 'miles'), so the apps never need
// to know how the pages are wired.
(window as any).ledgerGo = (what: string) => {
  const to = String(what || '').replace(/[^a-z]/g, '');
  if (!to) return;
  if (to === 'cfo') { dispatchEvent(new Event('ledger-cfo')); return; }
  if (to === 'search') { dispatchEvent(new Event('ledger-search')); return; }
  if (to === 'miles') { dispatchEvent(new Event('ledger-miles')); return; }
  if (to === 'cardcredits') { setPage('#accounts'); return; }
  if (['add', 'deposit', 'scan', 'transfer'].includes(to)) {
    if (location.hash.slice(1).split('/')[0] === 'transactions') dispatchEvent(new CustomEvent('ledger-add', { detail: to }));
    else setPage(`#transactions/${to}`);
    scrollTo(0, 0);
    return;
  }
  setPage(`#${to}`);
};
