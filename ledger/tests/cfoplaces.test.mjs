// The CFO's "Show me" places are named on two sides that must agree (CLAUDE.md, paired lists): PLACES in server/cfo.js
// (the ids the model may name, with their words) and CFO_PLACES in src/go.ts (where each one lands on the page). A
// place on one side only is either a button that goes nowhere or one the model can never offer. And every id in
// ON_PAGE (a page and the controls on it, so a page and its own control aren't both offered) must be a real place.
// Kept 2026-12-09, the main builder's review, after plan by paycheck and the gig expense report added places.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const dir = mkdtempSync(`${tmpdir()}/ledger-test-`);
after(() => rmSync(dir, { recursive: true, force: true }));
process.env.LEDGER_DATA_DIR = dir;
const { PLACES, ON_PAGE } = await import('../server/cfo.js');

// The page's own files import each other without the .ts (the bundler adds it); here it is added for them, and a
// stand-in browser is enough for src/go.ts to load (as in tests/goto.test.mjs). No page is drawn.
registerHooks({ resolve: (spec, ctx, next) => { try { return next(spec, ctx); } catch (e) { if (spec.startsWith('.')) return next(`${spec}.ts`, ctx); throw e; } } });
const hub = new EventTarget();
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: hub.addEventListener.bind(hub), removeEventListener: hub.removeEventListener.bind(hub), dispatchEvent: (e) => hub.dispatchEvent(e),
  location: { pathname: '/', search: '', hash: '', href: 'http://ledger.test/' },
  history: { pushState() {} },
  localStorage: { getItem: () => null, setItem() {} },
  document: { addEventListener() {}, querySelectorAll: () => [], querySelector: () => null },
});
const { CFO_PLACES } = await import('../src/go.ts');

test('PLACES (server) and CFO_PLACES (page) hold exactly the same ids', () => {
  const server = Object.keys(PLACES).sort(), page = Object.keys(CFO_PLACES).sort();
  assert.ok(server.length > 30, `read ${server.length} places`);
  assert.deepEqual(server.filter((p) => !page.includes(p)), [], 'named by the server but with nowhere to land on the page');
  assert.deepEqual(page.filter((p) => !server.includes(p)), [], 'a landing on the page the model can never name');
  for (const p of server) assert.ok(typeof PLACES[p] === 'string' && PLACES[p].trim(), `${p} has words for its button`);
});

test('every id in ON_PAGE is a place, and the newest places are in it where they belong', () => {
  for (const [pagePlace, controls] of Object.entries(ON_PAGE)) {
    assert.ok(Object.hasOwn(PLACES, pagePlace), `ON_PAGE names a page that is not a place: ${pagePlace}`);
    for (const c of controls) assert.ok(Object.hasOwn(PLACES, c), `ON_PAGE.${pagePlace} names a control that is not a place: ${c}`);
    // A control listed under a page lands on that page.
    for (const c of controls) { const to = CFO_PLACES[c]; if (to && 'page' in to) assert.equal(to.page, CFO_PLACES[pagePlace].page, `${c} lands on ${pagePlace}`); }
  }
  assert.ok(ON_PAGE.budgets.includes('by-paycheck'));
  assert.ok(ON_PAGE.taxes.includes('expense-report'));
  assert.ok(Object.hasOwn(PLACES, 'log-miles') && Object.hasOwn(CFO_PLACES, 'log-miles'), 'Log miles, a + action, is a place on both sides');
});
