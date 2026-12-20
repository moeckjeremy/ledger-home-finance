// A jump's hold (src/go.ts, holdInView) puts the landed control back where it landed, and asking for that twice before
// the page has scrolled still lands it there. Safari's engine reports a page change again before an earlier scroll has
// taken effect; a hold that moved the page "back by this much" each time added the distance twice and sent Settings'
// search to the bottom of the page. Run with a stand-in browser whose scrolls take effect late: no page is drawn.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

registerHooks({ resolve: (spec, ctx, next) => { try { return next(spec, ctx); } catch (e) { if (spec.startsWith('.')) return next(`${spec}.ts`, ctx); throw e; } } });

const PAGE = 5000, VIEW = 800, AT = 2900;   // the page's height, the window's, and where the control sits in the page
let y = 0, pending = null;
const clamp = (v) => Math.max(0, Math.min(PAGE - VIEW, v));
const settle = () => { if (pending != null) { y = clamp(pending); pending = null; } };
let observers = [];
const control = {
  isConnected: true,
  classList: { add() {}, remove() {} },
  offsetWidth: 0,
  getClientRects: () => [1],
  getBoundingClientRect: () => ({ top: AT - y, height: 400 }),
  scrollIntoView() { y = clamp(AT); },   // instant, to the top, as it landed in the simulator
  querySelector: () => null,
};
const hub = new EventTarget();
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: hub.addEventListener.bind(hub),
  removeEventListener: hub.removeEventListener.bind(hub),
  dispatchEvent: (e) => hub.dispatchEvent(e),
  location: { pathname: '/', search: '', hash: '#connections' },
  history: { pushState() {} },
  localStorage: { getItem: () => null, setItem() {} },
  innerHeight: VIEW,
  HTMLDetailsElement: class {},
  get scrollY() { return y; },
  scrollTo: (_x, v) => { pending = v; },
  scrollBy: (_x, d) => { pending = (pending ?? y) + d; },
  ResizeObserver: class { constructor(f) { this.f = f; observers.push(this); } observe() {} disconnect() { observers = observers.filter((o) => o !== this); } },
  document: { addEventListener() {}, querySelectorAll: (sel) => (sel === '#preset' ? [control] : []), querySelector: () => null },
});
const { goTo, stopHold } = await import('../src/go.ts');
const report = () => observers.forEach((o) => o.f());

test('the hold asked twice before the page scrolls still lands the control where it landed', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    goTo({ at: '#preset' });
    mock.timers.tick(200);
    assert.equal(y, AT, 'landed with the control at the top');
    y = 0;                       // the page is pulled back up (a focused box kept in view)
    report(); report();          // reported twice before the scroll asked for takes effect
    settle();
    assert.equal(y, AT, 'back on the control, not past it');
    report(); settle();          // reported again once it has: nothing more to do
    assert.equal(y, AT);
  } finally { stopHold(); mock.timers.reset(); }
});

test('Settings search finds every preset color theme by its name', () => {
  const src = readFileSync(new URL('../src/SettingsSearch.tsx', import.meta.url), 'utf8');
  const line = src.split('\n').find((l) => l.includes("id: 'look-preset'"));
  assert.match(line, /COLORWAYS\.map\(\(c\) => c\.label\.toLowerCase\(\)\)/, 'the words are taken from the theme list itself');
  assert.match(line, /onyx ivory/, 'with the two plain looks, which are not in that list');
  assert.match(src, /activeElement[^\n]*blur/, 'the search box lets go before a jump, so the page is not pulled back up to it');
});
