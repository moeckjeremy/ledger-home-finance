/**
 * Where the tour's light goes when it is measured again (src/Tour.tsx). Pressing Next swaps the page, and for a moment
 * the element the light was on is gone from the page before the next stop's is found; measuring then gave "nothing",
 * so the light shrank to the middle of the screen and sprang back out, a flicker on each Next that changed page (a
 * user's report). An element that has left the page now keeps the light where it is until the next one is found.
 */
export function nextLight<B>(el: { isConnected: boolean } | null, prev: B | null, measure: () => B): B | null {
  if (!el) return null;
  if (!el.isConnected) return prev;
  return measure();
}
