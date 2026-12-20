import { wholeOf } from './wholeMoney';

/** The smallest step a compact amount can tell apart at this size: whole units below a thousand, a tenth of a thousand
 *  up to ten thousand, then whole thousands (src/lib.ts, compact). */
const finest = (a: number) => (a >= 10000 ? 1000 : a >= 1000 ? 100 : 1);

/** Round, evenly spaced marks for a money axis from `lo` to `hi`: a step of 1, 2, 2.5 or 5 times a power of ten, about
 *  four steps in all, with zero among the marks whenever the range crosses it, and never two marks closer than their
 *  labels can tell apart. Letting the chart pick its own marks inside a forced range gave uneven ones, with zero
 *  missing, on an empty net worth. */
export function evenTicks(lo: number, hi: number, steps = 4): number[] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0];
  if (hi < lo) [lo, hi] = [hi, lo];
  if (hi === lo) { const w = Math.max(Math.abs(hi) * 0.1, 100); lo -= w; hi += w; }
  const least = finest(Math.max(Math.abs(lo), Math.abs(hi)));
  const raw = Math.max((hi - lo) / steps, least);
  const mag = 10 ** Math.floor(Math.log10(raw));
  // A step that isn't a whole number of the finest one would draw marks whose labels round to a different figure.
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw && Math.abs(s / least - Math.round(s / least)) < 1e-9) as number;
  const first = Math.floor(lo / step) * step, n = Math.round((Math.ceil(hi / step) * step - first) / step);
  return Array.from({ length: n + 1 }, (_, i) => Math.round((first + i * step) * 100) / 100 || 0);
}

/** A change over time: green only above zero and red only below; a change that rounds to nothing is plain, with no
 *  sign. Rounded as money() rounds it, so the sign always matches the figure shown. */
export const changeTone = (n: number) => (wholeOf(n) > 0 ? 'good' : wholeOf(n) < 0 ? 'bad' : '');
export const changeSign = (n: number) => (wholeOf(n) > 0 ? '+' : wholeOf(n) < 0 ? '-' : '');
