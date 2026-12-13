/** Where the tour's card goes on a phone, given what is lit (the designer, 2026-12-12): never over the light. Above what
 *  is lit in the lower half of the screen, below it otherwise, 12px from the light; the other side only if the first is
 *  too short for the whole card; if neither is, the larger side, with `cap` the card's height there (its text scrolls).
 *  `box` is what is lit, `pad` how far the light reaches around it, `H` the screen's height, `full` the card's height
 *  with all its text. Tested in Node (tests/tourplace.test.mjs).
 *  `shift` (once per stop, when `canShift`): a tall light in the middle leaves no room on either side, though it and the
 *  whole card would fit on the screen together; scrolling the page by `shift` puts the light near the top and the card
 *  under it, whole, rather than cutting the card short (seen on the dashboard stop, 2026-12-12).
 *  `least`: the shortest the card can be and still be of use (its buttons and a few lines of its text). A light so tall
 *  that neither side holds even that (a whole section, "Make it yours") gets the whole card at the screen's bottom edge,
 *  over the light's lower part: the one case it sits over the light, so Next is always in reach (2026-12-12). */
export function placeOnPhone(box: { top: number; height: number }, H: number, full: number, pad = 7, edge = 12, canShift = false, least = 0): { top: number; cap?: number; shift?: number; over?: boolean } {
  const near = 12, bottom = box.top + box.height;
  const above = box.top - pad - near - edge, below = H - edge - (bottom + pad + near);
  const first = box.top + box.height / 2 > H / 2 ? 'above' : 'below', other = first === 'above' ? 'below' : 'above';
  const room = (side: string) => (side === 'above' ? above : below);
  if (canShift && room(first) < full && room(other) < full) {
    const need = box.height + 2 * pad + near + full;       // the light, the gap and the whole card, top to bottom
    if (need <= H - 2 * edge) return { top: Math.round(bottom + pad + near), shift: Math.round(box.top - pad - edge) };
  }
  const side = room(first) >= full ? first : room(other) >= full ? other : above >= below ? 'above' : 'below';
  if (room(side) < Math.min(full, least)) {
    const h = Math.min(full, H - 2 * edge);
    return { top: Math.round(H - edge - h), cap: h < full ? Math.floor(h) : undefined, over: true };
  }
  const h = Math.min(full, Math.max(0, room(side)));
  const top = side === 'above' ? box.top - pad - near - h : bottom + pad + near;
  // Never off the screen, even measured while the lit thing is still out of view (a page not yet scrolled to it).
  return { top: Math.round(Math.max(edge, Math.min(top, H - edge - h))), cap: h < full ? Math.floor(h) : undefined };
}
