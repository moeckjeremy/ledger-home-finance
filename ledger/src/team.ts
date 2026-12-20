// A team's colors and logo as the look. Chosen in Settings, Appearance,
// "Team Theme". Like a photo backdrop it is kept on this device only: the logo (shrunk, with any plain
// box behind it removed) and a few facts about it live in this browser's storage, never on the server. The
// app ships with no team's logo or colors; a team is found in the list the server keeps (server/team.js)
// or its logo is uploaded.
//
// From the team: its color becomes the background (deepened on a dark page, paled on a light one, so words
// stay readable), a second color or a tint becomes the accent, the logo is laid large and soft behind the
// page, and on a computer it stands at the foot of the side menu with nothing behind it. The last few teams
// are remembered, so a fan of more than one can switch with a tap.

import { t } from './i18n';
export type TeamMeta = {
  name: string;
  /** The team's main color and, when it has one, a second color, as #rrggbb. */
  team: string;
  second: string;
  /** How strongly the large logo shows behind the page, 0 (not at all) to 60 (percent). */
  wash: number;
  /** The large logo behind the page: in its own colors, or as a pale outline of its shape. */
  shape: 'color' | 'pale';
  /** Whether the logo stands at the foot of the side menu on a computer. */
  corner: boolean;
  /** With two logos: false puts the main one in the small spots and the second behind the page; true the other way round. */
  swap: boolean;
  /** With two logos: true uses the main one everywhere and leaves the second aside. */
  solo: boolean;
  /** Whether the team's name is written across the top of the dashboard on a computer, and in which lettering. */
  banner: boolean;
  font: string;
};

// Lettering for the team's name. A team's own typeface can't be looked up (the list of teams doesn't carry
// one, and those typefaces are licensed), so these are styles to choose from, each made of faces that
// computers and phones already have, with fallbacks. Nothing is downloaded.
export const TEAM_FONTS: { id: string; label: string; css: Record<string, string> }[] = [
  { id: 'block', label: t('Block (most teams)'), css: { fontFamily: "'DIN Condensed', 'Avenir Next Condensed', Impact, Haettenschweiler, 'Franklin Gothic Demi Cond', 'Arial Narrow', sans-serif", fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.09em', fontSize: '34px' } },
  { id: 'slab', label: t('Collegiate slab'), css: { fontFamily: "Rockwell, 'Rockwell Nova', 'Roboto Slab', 'American Typewriter', Georgia, serif", fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: '27px' } },
  { id: 'classic', label: t('Classic serif'), css: { fontFamily: "'Trajan Pro', Cinzel, 'Big Caslon', Baskerville, 'Palatino Linotype', 'Book Antiqua', Georgia, serif", fontWeight: '500', textTransform: 'uppercase', letterSpacing: '0.14em', fontSize: '26px' } },
  { id: 'modern', label: t('Modern'), css: { fontFamily: "'Avenir Next', Futura, 'Century Gothic', 'Segoe UI', sans-serif", fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.16em', fontSize: '24px' } },
  { id: 'script', label: t('Script'), css: { fontFamily: "'Snell Roundhand', 'Brush Script MT', 'Segoe Script', cursive", fontWeight: '700', textTransform: 'none', letterSpacing: '0.01em', fontSize: '36px' } },
];

// LOGO is the logo for a dark page (the version a team draws for dark backgrounds, when it has one) and
// LOGO_LIGHT the ordinary one, kept only when the two differ. SOFT is the blurred copy that lies behind the
// page, and SOFT_FOR says which logo, shape and page it was made for, so it is made again when those change.
// LOGO2 and LOGO2_LIGHT are a team's second mark, when it has one (a mascot beside a monogram, say).
const LOGO2 = 'ledger-team-logo2', LOGO2_LIGHT = 'ledger-team-logo2-light';
const KEY = 'ledger-team', LOGO = 'ledger-team-logo', LOGO_LIGHT = 'ledger-team-logo-light', SOFT = 'ledger-team-soft', SOFT_FOR = 'ledger-team-soft-v', KEPT = 'ledger-team-kept';
const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const hex2 = (n: number) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0');
const toHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
const rgbOf = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lumOf = (hex: string) => { const [r, g, b] = rgbOf(hex); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
const mix = (hex: string, toward: number, by: number) => { const [r, g, b] = rgbOf(hex); return toHex(r + (toward - r) * by, g + (toward - g) * by, b + (toward - b) * by); };
function hueOf(hex: string): number | null {
  const [r, g, b] = rgbOf(hex), max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (d < 30) return null;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
function hsl(h: number, s: number, l: number) {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return toHex(f(0), f(8), f(4));
}
const apart = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
const get = (k: string) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const put = (k: string, v: string) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); return true; } catch { return false; } };
const isLogo = (v: unknown): v is string => typeof v === 'string' && v.startsWith('data:image/png;base64,');

function clean(m: any): TeamMeta | null {
  if (!m || !HEX.test(m.team)) return null;
  return { name: String(m.name || '').slice(0, 120), team: m.team, second: HEX.test(m.second) ? m.second : '', wash: clamp(Number(m.wash) || 0, 0, 60), shape: m.shape === 'pale' ? 'pale' : 'color', corner: m.corner !== false, swap: m.swap === true && m.solo !== true, solo: m.solo === true, banner: m.banner !== false, font: TEAM_FONTS.some((f) => f.id === m.font) ? m.font : 'block' };
}
export function readTeam(): TeamMeta | null {
  try { return isLogo(get(LOGO)) ? clean(JSON.parse(get(KEY) || 'null')) : null; } catch { return null; }
}
/** Whether the page is light just now (the look sets this on the document). */
const lightNow = () => document.documentElement.dataset.scheme === 'light';
const mainLogo = (light = lightNow()) => (light && get(LOGO_LIGHT)) || get(LOGO);
const otherLogo = (light = lightNow()) => (light && get(LOGO2_LIGHT)) || get(LOGO2);
const how = () => { try { const m = JSON.parse(get(KEY) || '{}'); return m.solo === true ? 'solo' : m.swap === true ? 'swap' : ''; } catch { return ''; } };
const swapped = () => how() === 'swap';
/** Whether this team has a second logo kept. */
export const hasSecondLogo = () => isLogo(get(LOGO2));
/**
 * The logo for the small spots (the foot of the side menu, the phone's + button), as the page is now:
 * the main one, or the second when the two have been swapped.
 */
export const teamLogo = () => (swapped() && otherLogo()) || mainLogo();
/** The logo for the large, faint spots (behind the page, in the phone's dial): the second one when there is one. */
export const teamArt = (light = lightNow()) => (how() === '' ? otherLogo(light) : '') || mainLogo(light);
/** The two as kept, for showing side by side in Settings. */
export const teamLogos = () => ({ main: mainLogo(), second: otherLogo() });
/** The team this device is dressed in right now, or null when the team look isn't the one in use. */
export const activeTeam = (): TeamMeta | null => (get('ledger-backdrop') === 'team' ? readTeam() : null);
const changed = () => dispatchEvent(new Event('ledger-team'));

// ---- The teams remembered on this device ------------------------------------------------------------
type Kept = { meta: TeamMeta; logo: string; light: string; second: string };
const MOST = 4;
function readKept(): Kept[] {
  try { const k = JSON.parse(get(KEPT) || '[]'); return Array.isArray(k) ? k.map((x) => ({ meta: clean(x?.meta)!, logo: x?.logo, light: isLogo(x?.light) ? x.light : '', second: isLogo(x?.second) ? x.second : '' })).filter((x) => x.meta && isLogo(x.logo)).slice(0, MOST) : []; } catch { return []; }
}
const same = (a: Kept, logo: string) => a.logo === logo;
/** Puts the team in use at the head of the remembered ones (the same logo is never kept twice). */
function remember() {
  const meta = readTeam(), logo = get(LOGO);
  if (!meta || !logo) return;
  let list = [{ meta, logo, light: get(LOGO_LIGHT), second: get(LOGO2) }, ...readKept().filter((k) => !same(k, logo))].slice(0, MOST);
  // If the browser has no room for four, it keeps as many as fit.
  while (list.length && !put(KEPT, JSON.stringify(list))) list = list.slice(0, -1);
}
/** The remembered teams, for the row of quick choices: the one in use first. */
export const keptTeams = (): { name: string; logo: string; current: boolean }[] => readKept().map((k) => ({ name: k.meta.name, logo: k.logo, current: k.logo === get(LOGO) }));
/** Dresses the device in a remembered team again. */
export function useKept(logo: string): TeamMeta | null {
  const k = readKept().find((x) => same(x, logo));
  if (!k) return null;
  put(LOGO, k.logo); put(LOGO_LIGHT, k.light); put(LOGO2, k.second); put(LOGO2_LIGHT, ''); put(SOFT_FOR, '');
  put(KEY, JSON.stringify(k.meta));
  remember(); changed();
  return k.meta;
}
export function forgetKept(logo: string) {
  put(KEPT, JSON.stringify(readKept().filter((k) => !same(k, logo))));
  changed();
}

export function saveTeam(m: TeamMeta) { put(KEY, JSON.stringify(m)); remember(); changed(); }
/** Takes the team in use away (and forgets it); the other remembered teams stay. */
export function removeTeam() {
  const logo = get(LOGO);
  for (const k of [KEY, LOGO, LOGO_LIGHT, LOGO2, LOGO2_LIGHT, SOFT, SOFT_FOR]) put(k, '');
  if (logo) put(KEPT, JSON.stringify(readKept().filter((k) => !same(k, logo))));
  changed();
}

/** Confetti in the team's colors (src/celebrate.ts), or null when no team is in use. */
export function teamConfetti(): string[] | null {
  const m = activeTeam();
  if (!m) return null;
  const h = hueOf(m.team), bright = h === null ? '#e8ecf4' : hsl(h, 0.8, 0.52);
  return [bright, m.second || '#ffffff', teamTone(m, false).accent, '#ffffff', bright, m.second || bright];
}

/**
 * What the app does to suit the team, on a dark page or a light one: the backdrop's colors, the accent, a
 * second color for charts, and colors for warnings and good news that can be read beside the team's own.
 */
export function teamTone(m: TeamMeta, light: boolean) {
  const h = hueOf(m.team), h2 = m.second ? hueOf(m.second) : null;
  const two = h2 !== null && (h === null || apart(h, h2) >= 35);
  const near = (to: number) => (h !== null && apart(h, to) < 30) || (h2 !== null && apart(h2, to) < 30);
  // The team's color, held dark enough that white text reads on it and not so dark that it is only black.
  let mid = m.team;
  for (let i = 0; i < 10 && lumOf(mid) > 0.3; i++) mid = mix(mid, 0, 0.12);
  if (lumOf(mid) < 0.05) mid = mix(mid, 255, 0.14);
  const dark = mix(mid, 0, 0.7);
  if (light) {
    // A light page: the faintest wash of the team's color behind dark words, and the color itself, deep
    // enough to read, as the accent.
    const strong = h === null ? '#2b3340' : hsl(h, 0.72, 0.36);
    return {
      light: true,
      colors: [mix(m.team, 255, 0.86), mix(m.team, 255, 0.93), mix(m.team, 255, 0.8)],
      accent: strong,
      bad: near(0) || near(355) ? '#8a4a00' : '',
      good: near(140) ? '#0d5a8a' : '',
      series2: two ? hsl(h2!, 0.7, 0.4) : '#5b6270',
      deep: mix(m.team, 255, 0.82),
      dark,
    };
  }
  return {
    light: false,
    // Kept well below the team's own color, so the logo in that color still shows on it.
    colors: [mix(mid, 0, 0.6), mix(mid, 0, 0.38), mix(mid, 0, 0.82)],
    // A second color of a different hue makes the accent; otherwise a lighter tint of the team's own.
    accent: two ? hsl(h2!, 0.78, 0.64) : h !== null ? hsl(h, 0.7, 0.74) : '#dfe6f2',
    // Over-budget figures are red and good news is green: on a team of that color they would vanish, so they change.
    bad: near(0) || near(355) ? '#ffd27a' : '',
    good: near(140) ? '#bff5cf' : '',
    // The second line or bar in a chart.
    series2: two ? (h !== null ? hsl(h, 0.72, 0.66) : '#e8ecf4') : '#f1f3f8',
    // The + button on a phone sits on this; the opening screen always sits on `dark`.
    deep: dark,
    dark,
  };
}

const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(t('That file could not be opened as a picture.'))); i.src = src; });

/**
 * Readies one logo: shrinks it, clears a plain or shaded box from behind it, trims the empty edges, and
 * measures its colors.
 */
async function prepare(file: Blob, most = 512): Promise<{ url: string; team: string; second: string }> {
  const from = URL.createObjectURL(file);
  try {
    const img = await load(from);
    const scale = Math.min(1, most / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(img, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h), px = d.data;
    const at = (i: number) => [px[i * 4], px[i * 4 + 1], px[i * 4 + 2], px[i * 4 + 3]];
    const far = (i: number, k: number) => Math.abs(px[i * 4] - px[k * 4]) + Math.abs(px[i * 4 + 1] - px[k * 4 + 1]) + Math.abs(px[i * 4 + 2] - px[k * 4 + 2]);

    // A box behind the logo, plain or shaded from one color into another. The picture's edge is walked
    // first: if it is solid and changes only gently from dot to dot all the way round, it is a backdrop and
    // not part of the logo. From the edge inward, everything that keeps changing only that gently is cleared;
    // the logo's own outline is a sharp change, and stops it. If that would take nearly everything or
    // nearly nothing, the picture is left as it was.
    let boxColor = '';
    const rim: number[] = [];
    for (let i = 0; i < w; i++) rim.push(i);
    for (let j = 1; j < h; j++) rim.push(j * w + w - 1);
    for (let i = w - 2; i >= 0; i--) rim.push((h - 1) * w + i);
    for (let j = h - 2; j > 0; j--) rim.push(j * w);
    const STEP = 22;
    const smooth = rim.filter((p, n) => px[p * 4 + 3] > 245 && far(p, rim[(n + 1) % rim.length]) <= STEP).length;
    if (rim.length > 40 && smooth >= rim.length * 0.97) {
      const keep = new Uint8ClampedArray(px), gone = new Uint8Array(w * h);
      let cleared = 0, seeds = rim;
      // Many such pictures have a thin frame round the box (a darker line, a bevel). Clearing from the edge
      // stops at it, having taken almost nothing; so while almost nothing has gone, it starts again from just
      // inside what was cleared, up to four times. Once a real area has gone it stops, so it never works its
      // way into the logo itself. A thick frame can be a real area all by itself, though: so it also goes on
      // while what is left is still a plain rectangle (nearly every dot at its edge lies on its outer box),
      // which a frame's inside is and a logo's outline is not, and the frame is thin and at the very edge.
      let framed = false;
      for (let peel = 0; peel < 5 && (cleared < w * h * 0.08 || framed) && seeds.length; peel++) {
        const todo: number[] = [];
        for (const p of seeds) { if (!gone[p]) { gone[p] = 1; todo.push(p); } }
        while (todo.length) {
          const i = todo.pop()!, cx = i % w, cy = (i - cx) / w;
          cleared++;
          for (const k of [cx > 0 ? i - 1 : -1, cx < w - 1 ? i + 1 : -1, cy > 0 ? i - w : -1, cy < h - 1 ? i + w : -1]) {
            if (k >= 0 && !gone[k] && px[k * 4 + 3] > 0 && far(i, k) <= STEP) { gone[k] = 1; todo.push(k); }
          }
        }
        seeds = [];
        for (let i = 0; i < w * h; i++) {
          if (gone[i]) continue;
          const cx = i % w, cy = (i - cx) / w;
          if ((cx > 0 && gone[i - 1]) || (cx < w - 1 && gone[i + 1]) || (cy > 0 && gone[i - w]) || (cy < h - 1 && gone[i + w])) seeds.push(i);
        }
        let x0 = w, x1 = -1, y0 = h, y1 = -1;
        for (const p of seeds) { const cx = p % w, cy = (p - cx) / w; if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy; }
        let onBox = 0;
        for (const p of seeds) { const cx = p % w, cy = (p - cx) / w; if (cx - x0 <= 2 || x1 - cx <= 2 || cy - y0 <= 2 || y1 - cy <= 2) onBox++; }
        framed = seeds.length > 40 && onBox >= seeds.length * 0.9 && cleared < w * h * 0.25 && x0 <= w * 0.06 && w - 1 - x1 <= w * 0.06 && y0 <= h * 0.06 && h - 1 - y1 <= h * 0.06;
      }
      if (cleared > w * h * 0.08 && cleared < w * h * 0.97) {
        // Pockets of the box shut inside the logo (the holes in an S or an O) can't be reached from the edge.
        // Each row's cleared dots give that row's box color (a shaded box changes down the picture), and
        // any dot left in the row that is close to it goes too.
        // Not on a white or black background, though: there a shut-in patch of the same white or black is
        // nearly always part of the logo (a white ball, white lettering), and taking it would hollow the logo out.
        let an = 0, ar = 0, ag = 0, ab = 0;
        for (let i = 0; i < w * h; i++) if (gone[i]) { an++; ar += px[i * 4]; ag += px[i * 4 + 1]; ab += px[i * 4 + 2]; }
        ar /= an || 1; ag /= an || 1; ab /= an || 1;
        const plainGround = Math.max(ar, ag, ab) - Math.min(ar, ag, ab) < 24 && (Math.min(ar, ag, ab) > 222 || Math.max(ar, ag, ab) < 34);
        for (let j = 0; j < h && !plainGround; j++) {
          let n = 0, r = 0, g = 0, b = 0;
          for (let i = 0; i < w; i++) { const p = j * w + i; if (gone[p]) { n++; r += px[p * 4]; g += px[p * 4 + 1]; b += px[p * 4 + 2]; } }
          if (n < 4) continue;
          r /= n; g /= n; b /= n;
          for (let i = 0; i < w; i++) { const p = j * w + i; if (!gone[p] && px[p * 4 + 3] > 0 && Math.abs(px[p * 4] - r) + Math.abs(px[p * 4 + 1] - g) + Math.abs(px[p * 4 + 2] - b) <= 46) { gone[p] = 2; } }
        }
        // The fringe: a saved picture (a JPEG above all) leaves a ragged line of nearly-background dots round
        // the logo, which shows as a pale, jagged edge on a dark page. Twice over, a dot that touches what has
        // gone and is still close to the background beside it goes too; then the dots left at the edge are
        // faded by how close to that background they are, so the edge is soft and not stepped.
        const ground = new Int32Array(w * h).fill(-1);
        for (let i = 0; i < w * h; i++) if (gone[i]) ground[i] = i;
        const beside = (i: number) => { const cx = i % w, cy = (i - cx) / w; for (const k of [cx > 0 ? i - 1 : -1, cx < w - 1 ? i + 1 : -1, cy > 0 ? i - w : -1, cy < h - 1 ? i + w : -1]) if (k >= 0 && gone[k]) return ground[k]; return -1; };
        const off = (i: number, k: number) => Math.abs(keep[i * 4] - keep[k * 4]) + Math.abs(keep[i * 4 + 1] - keep[k * 4 + 1]) + Math.abs(keep[i * 4 + 2] - keep[k * 4 + 2]);
        for (let pass = 0; pass < 2; pass++) {
          const take: [number, number][] = [];
          for (let i = 0; i < w * h; i++) { if (gone[i] || !px[i * 4 + 3]) continue; const k = beside(i); if (k >= 0 && off(i, k) <= 84) take.push([i, k]); }
          for (const [i, k] of take) { gone[i] = 3; ground[i] = k; }
        }
        // A dot on the new edge is a blend of the logo and the background. Two dots further in is the logo's
        // own color: the edge dot takes that color, and is as solid as it is far from the background on the
        // way to it. So a slanted edge comes out smooth, with no pale steps.
        const edge: [number, number, number][] = [];
        for (let i = 0; i < w * h; i++) {
          if (gone[i] || !px[i * 4 + 3]) continue;
          const cx = i % w, cy = (i - cx) / w;
          for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h || !gone[ny * w + nx]) continue;
            const ix = cx - dx * 2, iy = cy - dy * 2, inner = ix >= 0 && iy >= 0 && ix < w && iy < h && !gone[iy * w + ix] ? iy * w + ix : -1;
            edge.push([i, ground[ny * w + nx], inner]);
            break;
          }
        }
        for (const [i, k, inner] of edge) {
          const o = off(i, k), full = inner >= 0 ? off(inner, k) : 200;
          if (full < 60) continue; // the logo itself is close to the background here: leave the dot alone
          const solid = Math.min(1, o / full);
          if (solid >= 0.97) continue;
          if (inner >= 0) { px[i * 4] = keep[inner * 4]; px[i * 4 + 1] = keep[inner * 4 + 1]; px[i * 4 + 2] = keep[inner * 4 + 2]; }
          px[i * 4 + 3] = Math.round(px[i * 4 + 3] * Math.max(0.12, solid));
        }
        // The box's own color is noted before it goes: for a white or black mark on a colored square, that color is the team's.
        // (The most common strong color, so a dark frame doesn't muddy it.)
        const tally = new Map<number, { n: number; r: number; g: number; b: number }>();
        for (let i = 0; i < w * h; i++) if (gone[i]) {
          const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
          px[i * 4 + 3] = 0;
          if (Math.max(r, g, b) - Math.min(r, g, b) < 40) continue;
          const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4), q = tally.get(k) || { n: 0, r: 0, g: 0, b: 0 };
          q.n++; q.r += r; q.g += g; q.b += b; tally.set(k, q);
        }
        const top = [...tally.values()].sort((a, b) => b.n - a.n)[0];
        if (top) boxColor = toHex(top.r / top.n, top.g / top.n, top.b / top.n);
        x.putImageData(d, 0, 0);
      }
      else px.set(keep);
    }

    // Trim the empty edges, and measure the colors of what is left.
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
    let vivid = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const [r, g, b, a] = at(j * w + i);
      if (a < 24) continue;
      if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j;
      if (a < 200 || Math.max(r, g, b) - Math.min(r, g, b) < 55) continue;
      const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4), q = buckets.get(k) || { n: 0, r: 0, g: 0, b: 0 };
      q.n++; q.r += r; q.g += g; q.b += b; buckets.set(k, q); vivid++;
    }
    if (x1 < 0) throw new Error(t('That picture is empty once its background is removed. Try another.'));
    const ranked = [...buckets.values()].sort((a, b) => b.n - a.n).map((q) => ({ n: q.n, hex: toHex(q.r / q.n, q.g / q.n, q.b / q.n) }));
    // A logo with no color to speak of (black, white, gray) gets a quiet slate.
    const team = ranked[0] && vivid > w * h * 0.004 ? ranked[0].hex : boxColor && hueOf(boxColor) !== null ? boxColor : '#2b3340';
    const th = hueOf(team);
    const second = ranked.find((q) => q.n >= vivid * 0.05 && (() => { const qh = hueOf(q.hex); return qh !== null && th !== null && apart(qh, th) >= 35; })())?.hex || '';
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    const out = document.createElement('canvas'); out.width = cw; out.height = ch;
    out.getContext('2d')!.drawImage(c, x0, y0, cw, ch, 0, 0, cw, ch);
    return { url: out.toDataURL('image/png'), team, second };
  } finally { URL.revokeObjectURL(from); }
}

/**
 * Takes a team: its logo (a picture file, or one fetched for a team found in the list), its name, and for a
 * team from the list its own two colors and its ordinary logo beside the one drawn for dark pages. Keeps
 * it on this device and returns what was kept.
 */
export async function chooseTeamLogo(file: Blob, name: string, known?: { team?: string; second?: string; light?: Blob | null; mark2?: Blob | null; mark2Light?: Blob | null }): Promise<TeamMeta> {
  const main = await prepare(file);
  // The second mark is kept a little smaller: it is only ever drawn large and faint, or small.
  let two = '', twoLight = '';
  if (known?.mark2) { try { two = (await prepare(known.mark2, 420)).url; } catch { /* the team has one logo here */ } }
  if (two === main.url) two = '';   // the same picture twice is one logo
  if (two && known?.mark2Light) { try { twoLight = (await prepare(known.mark2Light, 420)).url; } catch { /* the one serves both */ } }
  let light = '';
  if (known?.light) { try { light = (await prepare(known.light)).url; } catch { /* the one logo serves both */ } }
  // A team from the list comes with its own two colors, which are surer than ones measured from a picture.
  // (Plain black with no second color is how the list marks a team whose colors it doesn't know.)
  // A second color with no hue (white, black, gray) isn't used for the accent.
  const ownTeam = known?.team && HEX.test(known.team) && !(known.team === '#000000' && !known.second) ? known.team : '';
  const ownSecond = known?.second && HEX.test(known.second) && hueOf(known.second) !== null ? known.second : '';
  const was = readTeam();
  const meta: TeamMeta = { name: name.slice(0, 120), team: ownTeam || main.team, second: ownTeam ? ownSecond : main.second, wash: was?.wash ?? 22, shape: was?.shape ?? 'color', corner: was?.corner ?? true, swap: false, solo: false, banner: was?.banner ?? true, font: was?.font || 'block' };
  if (!put(LOGO, main.url)) throw new Error(t("This browser wouldn't keep the logo (its storage is full or switched off)."));
  put(LOGO_LIGHT, light && light !== main.url ? light : ''); put(SOFT_FOR, '');
  // If the browser has no room for the second mark, the team simply has one.
  if (!put(LOGO2, two)) put(LOGO2, '');
  if (!put(LOGO2_LIGHT, twoLight && twoLight !== two ? twoLight : '')) put(LOGO2_LIGHT, '');
  saveTeam(meta);
  return meta;
}

/**
 * The large soft copy that lies behind the page. The logo is drawn small with room around it and blurred
 * here for real (three passes of an even blur, which comes out smooth, with no blocks or grain when it is
 * drawn large), once, so nothing has to be blurred while the app is in use. In its own colors it is
 * lightened a little on a dark page, since a logo in the team's color would otherwise vanish into the
 * background; as a pale outline it is the logo's shape alone, in one color that shows on any team.
 */
function softCopy(logo: HTMLImageElement, m: TeamMeta, light: boolean): string {
  const side = 300, pad = 30, scale = side / Math.max(logo.naturalWidth, logo.naturalHeight, 1);
  const w = Math.round(logo.naturalWidth * scale) + pad * 2, h = Math.round(logo.naturalHeight * scale) + pad * 2;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.imageSmoothingQuality = 'high';
  x.drawImage(logo, pad, pad, w - pad * 2, h - pad * 2);
  x.globalCompositeOperation = 'source-atop';
  if (m.shape === 'pale') { x.fillStyle = light ? (hueOf(m.team) === null ? '#3a4150' : hsl(hueOf(m.team)!, 0.6, 0.42)) : '#ffffff'; x.fillRect(0, 0, w, h); }
  else if (!light) { x.fillStyle = 'rgba(255, 255, 255, 0.28)'; x.fillRect(0, 0, w, h); }
  const d = x.getImageData(0, 0, w, h), px = d.data, n = w * h;
  // Color is weighted by how solid each dot is, so the see-through edge doesn't darken as it spreads.
  const ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)], tmp = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = px[i * 4 + 3] / 255; ch[0][i] = px[i * 4] * a; ch[1][i] = px[i * 4 + 1] * a; ch[2][i] = px[i * 4 + 2] * a; ch[3][i] = a * 255; }
  const r = 4;
  const pass = (src: Float32Array, dst: Float32Array, len: number, lines: number, step: number, lineStep: number) => {
    for (let l = 0; l < lines; l++) {
      const at = l * lineStep; let sum = 0;
      for (let k = -r; k <= r; k++) sum += src[at + Math.min(len - 1, Math.max(0, k)) * step];
      for (let k = 0; k < len; k++) { dst[at + k * step] = sum / (r * 2 + 1); sum += src[at + Math.min(len - 1, k + r + 1) * step] - src[at + Math.max(0, k - r) * step]; }
    }
  };
  for (const v of ch) for (let t = 0; t < 3; t++) { pass(v, tmp, w, h, 1, w); pass(tmp, v, h, w, w, 1); }
  for (let i = 0; i < n; i++) { const a = ch[3][i] / 255; px[i * 4] = a > 0.001 ? ch[0][i] / a : 0; px[i * 4 + 1] = a > 0.001 ? ch[1][i] / a : 0; px[i * 4 + 2] = a > 0.001 ? ch[2][i] / a : 0; px[i * 4 + 3] = ch[3][i]; }
  x.globalCompositeOperation = 'source-over';
  x.putImageData(d, 0, 0);
  return c.toDataURL('image/png');
}

/** Adds, replaces or (with null) takes away the second logo of the team in use: a picture the person chose. */
export async function setSecondLogo(file: Blob | null): Promise<void> {
  if (file) { const p = await prepare(file, 420); if (!put(LOGO2, p.url)) throw new Error(t("This browser wouldn't keep the second logo (its storage is full or switched off).")); }
  else put(LOGO2, '');
  put(LOGO2_LIGHT, ''); put(SOFT_FOR, '');
  const m = readTeam();
  if (m) saveTeam(file ? { ...m, solo: false } : { ...m, swap: false, solo: false });
}

/** Lays the large soft logo behind the page (or takes it away). Called from applyLook. */
export function showTeam(m: TeamMeta | null, light = false) {
  let box = document.getElementById('ledger-team');
  if (!m || m.wash <= 0) { box?.remove(); return; }
  const logo = teamArt(light);
  // The soft copy is made again whenever the logo, its shape or the page's light or dark has changed.
  const made = `6|${m.shape}|${light ? 'l' : 'd'}|${m.team}|${logo.length}`;
  if (logo && get(SOFT_FOR) !== made) {
    put(SOFT_FOR, made); put(SOFT, '');
    load(logo).then((img) => { put(SOFT, softCopy(img, m, light)); if (activeTeam()) showTeam(readTeam(), light); }).catch(() => { /* no soft copy this time */ });
  }
  const soft = get(SOFT);
  if (!soft) { box?.remove(); return; }
  if (!box) {
    box = document.createElement('div');
    box.id = 'ledger-team';
    box.setAttribute('aria-hidden', 'true');
    box.append(document.createElement('i'));
    const back = document.querySelector('seasonal-backdrop');
    if (back) back.after(box); else document.body.prepend(box);
  }
  // A light page needs less of it than a dark one: the same strength shows through the paler cards and
  // competes with rows of text, so there it is drawn at about three quarters of what the slider says.
  box.style.setProperty('--team-wash', String((m.wash / 100) * (light ? 0.72 : 1)));
  (box.firstElementChild as HTMLElement).style.backgroundImage = `url("${soft}")`;
}

// ---- Finding a team by name -------------------------------------------------------------------------
// Ledger's server keeps a list of teams (server/team.js) and answers the search from it.
export type FoundTeam = { name: string; league: string; color: string; alt: string; logo: string; dark: string; second?: string; secondLight?: string };
