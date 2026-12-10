// A link that takes you to a page (src/go.ts, goTo). On 2026-12-06 a tester reported that "Set up AI" in the CFO's
// panel did nothing. It opened Settings underneath the panel, and the panel stayed in front. Any link to a page now
// puts the panel away first, unless the link is the one that opens it. Run with a stand-in browser: no page is drawn.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The page's own files import each other without the .ts (the bundler adds it); here it is added for them.
registerHooks({ resolve: (spec, ctx, next) => { try { return next(spec, ctx); } catch (e) { if (spec.startsWith('.')) return next(`${spec}.ts`, ctx); throw e; } } });

const hub = new EventTarget();
const fired = [];
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: hub.addEventListener.bind(hub),
  removeEventListener: hub.removeEventListener.bind(hub),
  dispatchEvent: (e) => { fired.push(e.type); return hub.dispatchEvent(e); },
  HashChangeEvent: class extends Event { constructor(t, o = {}) { super(t); Object.assign(this, o); } },
  location: { pathname: '/', search: '', hash: '', get href() { return `http://ledger.test/${this.hash}`; } },
  history: { pushState: (_s, _t, to) => { location.hash = String(to).startsWith('#') ? to : ''; } },
  localStorage: { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = String(v); } },
  document: { addEventListener() {}, querySelectorAll: () => [], querySelector: () => null },
});
const { goTo, GO, GUIDE_PLACES } = await import('../src/go.ts');

function run(go, from = '') {
  mock.timers.enable({ apis: ['setTimeout'] });
  try { location.hash = from; fired.length = 0; goTo(go); mock.timers.tick(10_000); return [...fired]; }
  finally { mock.timers.reset(); }
}

test('"Set up AI" puts the CFO panel away, then opens Settings at the AI section', () => {
  const seen = run(GO.ai, '#dashboard');
  assert.ok(seen.includes('ledger-cfo-close'), 'the panel is told to close');
  assert.ok(seen.indexOf('ledger-cfo-close') < seen.indexOf('hashchange'), 'before the page changes underneath it');
  assert.equal(location.hash, '#connections');
  assert.ok(seen.includes('ledger-fold-open'));
});

test('already on Settings, the panel is still put away, so the section it opens can be seen', () => {
  const seen = run(GO.ai, '#connections');
  assert.ok(seen.includes('ledger-cfo-close'));
  assert.ok(!seen.includes('hashchange'), 'the page itself does not change');
});

test('the link that opens the CFO panel does not close it', () => {
  const seen = run({ ...GUIDE_PLACES.cfo, page: 'dashboard' }, '#reports');
  assert.ok(seen.includes('ledger-cfo'));
  assert.ok(!seen.includes('ledger-cfo-close'));
});
