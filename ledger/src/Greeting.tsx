// The holiday corner (2026-11-30): a greeting at the foot of the side menu while a holiday scene shows, in
// place of the drawn characters. A small drawn detail in the scene's accent, the words in an elegant hand,
// one fade-in on arrival and nothing moving after. Seasons, colorways, photos and Team Themes show none.
// The characters themselves still live in public/seasonal-backdrop.js for the kitchen display; the app
// simply no longer asks for them.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const GREETINGS: Record<string, { words: string; long?: boolean; art: React.ReactNode }> = {
  christmas: { words: 'Merry Christmas', art: <g {...line}><path d="M16 4v24M5.600 10l20.800 12M26.400 10L5.600 22" /><path d="M13 6l3 3 3-3M13 26l3-3 3 3M6.500 14.500l4-1-1-4M25.500 17.500l-4 1 1 4M25.500 14.500l-4-1 1-4M6.500 17.500l4 1-1 4" /></g> },
  // A turkey (the owner's word, 2026-12-01; it was a sprig of leaves): a round body, a fan of five tail feathers, the
  // head on a short neck with its beak and red wattle, and two legs. Nothing overlaps, so it reads as line art.
  thanksgiving: { words: 'Happy Thanksgiving', art: <g>
    <g {...line}>
      {[-108, -78, -48, -18, 12].map((deg) => { const a = (deg * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a), px = Math.cos(a), py = Math.sin(a); const at = (r: number, k = 0) => `${(14.5 + dx * r + px * k).toFixed(2)} ${(20 + dy * r + py * k).toFixed(2)}`; return <path key={deg} d={`M${at(6.8)}Q${at(10.8, 2.7)} ${at(13.6)}Q${at(10.8, -2.7)} ${at(6.8)}z`} />; })}
      <circle cx="14.500" cy="20" r="5.600" />
      <path d="M18.300 15.900l2.800-1.700" /><circle cx="22.500" cy="13.200" r="2.300" />
      <path d="M24.700 12.800l2.500 0.900-2.400 0.900" />
      <path d="M12.500 25.300v3.900M16.500 25.300v3.900M11 29.300h3M15 29.300h3" />
    </g>
    <path d="M23.300 15.300c0.900 0.400 1.300 1.500 0.700 2.700-0.900-0.300-1.400-1.400-0.700-2.700z" fill="#c8323c" />
    <circle cx="22.800" cy="12.700" r="0.450" fill="currentColor" />
  </g> },
  halloween: { words: 'Happy Halloween', art: <g {...line}><path d="M16 9c-7 0-11 4-11 9s4 9 11 9 11-4 11-9-4-9-11-9zM16 9c0-2 1-4 3-5" /><path d="M10.500 16l2.500 1.500M21.500 16L19 17.500M11 22c2 1.500 8 1.500 10 0" /></g> },
  newyear: { words: 'Happy New Year', art: <g {...line}><path d="M16 5v6M16 21v6M5 16h6M21 16h6M8.500 8.500l3 3M20.500 20.500l3 3M23.500 8.500l-3 3M11.500 20.500l-3 3" /></g> },
  valentines: { words: "Happy Valentine's Day", long: true, art: <g {...line}><path d="M16 27S5 20 5 12.500A5.500 5.500 0 0 1 16 10a5.500 5.500 0 0 1 11 2.500C27 20 16 27 16 27z" /></g> },
  stpatricks: { words: "Happy St. Patrick's Day", long: true, art: <g {...line}><path d="M16 16c-2-5-9-5-9 0s7 4 9 0zM16 16c5-2 5-9 0-9s-4 7 0 9zM16 16c2 5 9 5 9 0s-7-4-9 0zM16 16c-1 5 0 9 3 12" /></g> },
  easter: { words: 'Happy Easter', art: <g {...line}><path d="M16 5c-5 0-9 7-9 13a9 9 0 0 0 18 0c0-6-4-13-9-13zM8 15l3 2 2.500-2 2.500 2 2.500-2 2.500 2 3-2M8.500 22h15" /></g> },
  // Six more (2026-12-01): light only, no figures. Each wants a look from someone who keeps the day before it is public.
  // A menorah (the owner's word, 2026-12-01: "the hanukkah should have the menorah, not just one candle"): eight
  // branches and the taller one in the middle, each with its flame.
  hanukkah: { words: 'Happy Hanukkah', art: <g>
    <g {...line}><path d="M4 12.500v3.500a12 12 0 0 0 24 0v-3.500M7 12.500v3.500a9 9 0 0 0 18 0v-3.500M10 12.500v3.500a6 6 0 0 0 12 0v-3.500M13 12.500v3.500a3 3 0 0 0 6 0v-3.500M16 9.500v19M11 28.500h10" /></g>
    {[4, 7, 10, 13, 19, 22, 25, 28].map((x) => <ellipse key={x} cx={x} cy="10.300" rx="0.850" ry="1.300" fill="#ffcf70" />)}
    <ellipse cx="16" cy="7.200" rx="0.950" ry="1.450" fill="#ffcf70" />
  </g> },
  diwali: { words: 'Happy Diwali', art: <g {...line}><path d="M16 5c2.500 3 3.500 5 3.500 7a3.500 3.500 0 0 1-7 0c0-2 1-4 3.500-7zM5 18c2 6 6 9 11 9s9-3 11-9z" /></g> },
  // Seven candles in their own colors: three red, one in the page's ink, three green.
  kwanzaa: { words: 'Happy Kwanzaa', art: <g fill="none" strokeLinecap="round" strokeWidth="2">
    {[7, 10, 13, 16, 19, 22, 25].map((x, n) => <g key={x}><path d={`M${x} ${13 + Math.abs(n - 3) * 1.500}V25`} stroke={n < 3 ? '#c8323c' : n > 3 ? '#2f8a4a' : 'currentColor'} /><circle cx={x} cy={10.500 + Math.abs(n - 3) * 1.500} r="1.100" fill="#ffb347" /></g>)}
    <path d="M5 27h22" stroke="currentColor" strokeWidth="1.6" />
  </g> },
  // 福 ("good fortune"; the owner's choice, 2026-12-01, in place of a lantern): the character in gold on a red
  // diamond, as it is hung at the new year. It is drawn as text in a brush face bundled for this one character
  // (public/fonts/fu.ttf, Ma Shan Zheng), with the device's own Chinese faces behind it.
  lunar: { words: 'Happy Lunar New Year', long: true, art: <g>
    <rect x="5.500" y="5.500" width="21" height="21" rx="2.200" transform="rotate(45 16 16)" fill="#c8322a" />
    <text x="16" y="16.400" textAnchor="middle" dominantBaseline="central" fontSize="15.500" fontWeight="700" fill="#f6d27a" style={{ fontFamily: "'Ledger Fu', 'Kaiti SC', 'STKaiti', 'KaiTi', 'Songti SC', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Noto Sans SC', serif" }}>福</text>
  </g> },
  eid: { words: 'Eid Mubarak', art: <g {...line}><path d="M19 5a11 11 0 1 0 8 17 9 9 0 0 1-8-17z" /><path d="M24 7v5M21.500 9.500h5" /></g> },
  muertos: { words: 'Feliz Día de los Muertos', long: true, art: <g {...line}>{Array.from({ length: 8 }, (_, n) => <ellipse key={n} cx="16" cy="8.500" rx="3" ry="4.500" transform={`rotate(${n * 45} 16 16)`} />)}<circle cx="16" cy="16" r="3" /></g> },
  // The flag, in its own colors whatever the scene's accent: seven red and six white stripes and a blue canton, on a
  // pole, with a gentle wave. Each stripe is one curved stroke, so the wave runs through the whole flag.
  july4: { words: 'Happy Fourth of July', long: true, art: <g>
    <defs><clipPath id="flag-canton"><rect x="6.500" y="2" width="9" height="11.300" /></clipPath></defs>
    <path d="M5 4v25" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    {Array.from({ length: 13 }, (_, n) => { const y = 5.540 + n * (14 / 13); return <path key={n} d={`M6.500 ${y}Q11.750 ${y - 1.700} 17 ${y}T27.500 ${y}`} fill="none" stroke={n % 2 ? '#f4f4f6' : '#c8323c'} strokeWidth={14 / 13 + 0.060} />; })}
    <g clipPath="url(#flag-canton)">{Array.from({ length: 7 }, (_, n) => { const y = 5.540 + n * (14 / 13); return <path key={n} d={`M6.500 ${y}Q11.750 ${y - 1.700} 17 ${y}`} fill="none" stroke="#2f4a9c" strokeWidth={14 / 13 + 0.100} />; })}</g>
    {[[8.500, 6], [11, 5.700], [13.500, 5.900], [9.700, 7.800], [12.300, 7.700], [8.500, 9.800], [11, 9.500], [13.500, 9.700]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="0.550" fill="#fff" />)}
  </g> },
};
const want = () => { try { return localStorage.getItem('ledger-backdrop-characters') !== 'off'; } catch { return true; } };
const scene = () => document.documentElement.getAttribute('data-season') || '';

export function HolidayGreeting() {
  const [id, setId] = useState(scene);
  const [on, setOn] = useState(want);
  useEffect(() => {
    // The scene's name is written on the page by the backdrop; follow it as the look changes.
    const seen = new MutationObserver(() => setId(scene()));
    seen.observe(document.documentElement, { attributes: true, attributeFilter: ['data-season'] });
    const flip = () => setOn(want());
    addEventListener('ledger-greeting', flip);
    return () => { seen.disconnect(); removeEventListener('ledger-greeting', flip); };
  }, []);
  const g = GREETINGS[id];
  // The words always fit the menu: they start at their full size and step down until they do, never below
  // 16 pixels. If they still don't fit, "Happy" takes a line of its own, so the lines are balanced.
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ size: number; two: boolean } | null>(null);
  useLayoutEffect(() => { setFit(null); }, [id, on]);
  // The holiday's own lettering arrives a moment after the words do, and is wider or narrower than the
  // fallback: measure again once it is in.
  useEffect(() => {
    const again = () => setFit(null);
    const fonts = (document as any).fonts;
    fonts?.addEventListener?.('loadingdone', again);
    fonts?.ready?.then(again);
    // Ask for this greeting's own face by name and measure again the moment it is in. Waiting on "loadingdone"
    // alone could miss it (seen 2026-12-01: Lunar New Year ran off the menu on first switching to it, measured
    // in the narrower fallback, and was right after the app was reopened). Two late looks as a last resort.
    const words = box.current?.querySelector('span') as HTMLElement | null;
    if (words && fonts?.load) {
      const face = getComputedStyle(words).fontFamily.split(',')[0].trim();
      fonts.load(`20px ${face}`, g?.words || 'Happy').then(again, () => {});
    }
    const late = [400, 1500].map((ms) => setTimeout(again, ms));
    return () => { fonts?.removeEventListener?.('loadingdone', again); late.forEach(clearTimeout); };
  }, [id, on]);
  useLayoutEffect(() => {
    const el = box.current, words = el?.querySelector('span') as HTMLElement | null;
    if (!el || !words || fit) return;
    const room = el.clientWidth - 12;
    let size = parseFloat(getComputedStyle(words).fontSize) || 24;
    words.style.whiteSpace = 'nowrap';
    while (size > 16 && words.scrollWidth > room) { size -= 1; words.style.fontSize = `${size}px`; }
    const two = words.scrollWidth > room;
    words.style.fontSize = ''; words.style.whiteSpace = '';
    setFit({ size, two });
  });
  if (!g || !on) return null;
  const [first, ...others] = g.words.split(' ');
  return (
    <div ref={box} className={`greeting ${g.long ? 'long' : ''}`} data-day={id} key={id} role="note" aria-label={g.words}>
      <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">{g.art}</svg>
      <span style={fit ? { fontSize: fit.size } : undefined}>{fit?.two && others.length ? <>{first}<br />{others.join(' ')}</> : g.words}</span>
    </div>
  );
}
