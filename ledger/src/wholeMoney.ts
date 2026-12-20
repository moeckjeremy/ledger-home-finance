/** An amount to a whole unit, halves away from zero, as the server's `whole` does (-2.5 is -3 on both sides). Never -0. A missing
 *  figure (NaN) stays missing, so it is drawn as such rather than as a plausible $0. */
export const wholeOf = (n: number) => (Number.isFinite(n) ? (Math.sign(n) * Math.round(Math.abs(n))) || 0 : n);
