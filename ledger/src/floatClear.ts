// On a phone the Menu button and the + float over the page's bottom edge. A form that opens part way down the page (an
// add form under the page's head) would otherwise rest with its Add and Cancel buttons under them: the page moves up
// just enough to show the form's end clear of them, never so far that the form's own top leaves the screen.

/** The floating controls' top edge above the screen's bottom (18 + 56), and the gap kept above it. */
export const FLOATING = 74;
export const GAP = 16;

/** How far to scroll so a form from `top` to `bottom` ends at least `clear` above the bottom of a `viewH` screen,
 *  keeping its top at least `topGap` down. 0 when it already does, or when its top is already as high as it may go. */
export function clearScroll(top: number, bottom: number, viewH: number, clear = FLOATING + GAP, topGap = 12): number {
  const over = bottom + clear - viewH;
  if (over <= 0) return 0;
  return Math.max(0, Math.min(over, top - topGap));
}

/** A ref for a form that opens on a tap: once it has settled into place, move the page as clearScroll says (phones only). */
export function clearOfFloating(el: HTMLElement | null): void {
  if (!el || typeof window === 'undefined' || !window.matchMedia?.('(max-width: 760px)').matches) return;
  setTimeout(() => {
    if (!el.isConnected) return;
    const r = el.getBoundingClientRect();
    // Measured, so the bottom inset (the home bar) is counted: the floating controls sit above it.
    const menu = document.querySelector('.pmenu-btn')?.getBoundingClientRect();
    const clear = menu && menu.height ? window.innerHeight - menu.top + GAP : FLOATING + GAP;
    const by = clearScroll(r.top, r.bottom, window.innerHeight, clear);
    if (by > 0) window.scrollBy({ top: by, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, 260);   // after the form's opening movement (0.22 s), so its place is final
}
