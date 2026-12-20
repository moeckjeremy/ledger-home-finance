// Figures can change with no page asking: the server reads the bank by itself when it starts and on its own timer.
// A page already open is told nothing, so it kept showing what it loaded until it was left and opened again.
// So an open page asks again when it comes back into view, and every couple of minutes while it stays in view.
// It never asks while something is being typed or a window is open over the page, where a redraw could disturb it.

/** At least this long between two redraws for coming back, however often the window is left and returned to. */
export const RETURN_GAP = 20_000;
/** How often a page that stays in view asks again. */
export const IDLE_EVERY = 120_000;

/** Whether to ask again now. `why` is what prompted it: coming back into view, or the timer while in view. */
export function redrawNow(o: { why: 'return' | 'timer'; now: number; last: number; hidden: boolean; busy: boolean }) {
  if (o.hidden || o.busy) return false;
  return o.now - o.last >= (o.why === 'return' ? RETURN_GAP : IDLE_EVERY);
}

/** Wires it to the page. `busy` says whether something is being typed or a window is open. Returns a way to stop. */
export function watchComeBack(busy: () => boolean) {
  let last = Date.now();
  const ask = (why: 'return' | 'timer') => {
    const now = Date.now();
    if (!redrawNow({ why, now, last, hidden: document.hidden, busy: busy() })) return;
    last = now;
    dispatchEvent(new Event('ledger-refresh'));
  };
  const back = () => ask('return');
  const seen = () => { if (!document.hidden) ask('return'); };
  addEventListener('focus', back);
  document.addEventListener('visibilitychange', seen);
  const timer = setInterval(() => ask('timer'), 30_000);
  return () => { removeEventListener('focus', back); document.removeEventListener('visibilitychange', seen); clearInterval(timer); };
}
