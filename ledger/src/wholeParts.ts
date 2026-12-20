// Whole-dollar figures that add up (found in a visual review): "Where the money went" showed eight categories rounded
// one by one, which came to a dollar less than the total beside them. Largest remainder: every part is rounded down, then the dollars
// still missing go to the parts that lost the most, so the shown parts always make the shown total. No imports, so the kept
// test can load it as it is.

/** Each amount as a whole number, the whole numbers adding up to `total` rounded (by default, the amounts' own sum). */
export function wholeParts(amounts: number[], total?: number): number[] {
  const own = amounts.reduce((a, x) => a + x, 0);
  // A total a dollar or more away from the parts is not a rounding gap (a part left out, a change elsewhere): the parts are
  // then rounded to their own sum, never stretched to meet it.
  const want = Math.round(total !== undefined && Math.abs(total - own) < 1 ? total : own);
  const floors = amounts.map((x) => Math.floor(x));
  let short = want - floors.reduce((a, x) => a + x, 0);
  const order = amounts.map((x, i) => ({ i, rest: x - Math.floor(x) }));
  if (short > 0) {
    order.sort((a, b) => b.rest - a.rest || a.i - b.i);
    for (let k = 0; short > 0 && order.length; k = (k + 1) % order.length, short--) floors[order[k].i]++;
  } else if (short < 0) {
    // Only when `total` was given a little under the parts: take from those that lost least by rounding down.
    order.sort((a, b) => a.rest - b.rest || b.i - a.i);
    for (let k = 0; short < 0 && order.length; k = (k + 1) % order.length, short++) floors[order[k].i]--;
  }
  return floors;
}
