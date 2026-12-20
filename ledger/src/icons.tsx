// Ledger's own icon set. Categories are stored with an emoji (Budgets lets you type any
// emoji for a new one); the ones below are drawn instead, as a line icon on a tile tinted
// with the category's color, so the lists look the same on every device. An emoji that
// isn't in this list is shown as it is.
import type { ReactNode } from 'react';
import { t } from './i18n';

const c = (cx: number, cy: number, r: number) => <circle cx={cx} cy={cy} r={r} />;

const ICONS: Record<string, { tint: string; art: ReactNode }> = {
  '🛒': { tint: '#e8763a', art: <><path d="M3 4h2.5l2.2 10.5h9.6L19.5 7H7" />{c(9.5, 18.5, 1.3)}{c(16.5, 18.5, 1.3)}</> },
  '🍜': { tint: '#e8763a', art: <path d="M6 3v6a2.5 2.5 0 0 0 5 0V3M8.5 3v18M17.5 21v-9h-3c0-4 1-7 3-9z" /> },
  '⛽': { tint: '#22a67c', art: <path d="M5 20V6a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v14M4 20h11M7.5 8h4v3h-4zM14 11h1.5A1.5 1.5 0 0 1 17 12.500V16a1.5 1.5 0 0 0 3 0V9l-2.5-2.5" /> },
  '🛍': { tint: '#b673c4', art: <path d="M6 8h12l1 12H5zM9 8V7a3 3 0 0 1 6 0v1" /> },
  '🎬': { tint: '#b673c4', art: <path d="M4 6h16v12H4zM10 9.500v5l4.500-2.500z" /> },
  '💊': { tint: '#c26a8a', art: <path d="M12 20s-7-4.400-7-9.500A3.800 3.800 0 0 1 12 8a3.800 3.800 0 0 1 7 2.500C19 15.600 12 20 12 20zM8.500 12.500h2l1-2 1.500 3.500 1-1.500h1.500" /> },
  '✈': { tint: '#22a67c', art: <path d="M3 12.500l18-7.500-6 16-3.500-6zM11.500 15l4-4.500" /> },
  '🏠': { tint: '#c26a8a', art: <path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" /> },
  '💡': { tint: '#4f9fae', art: <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 10.900c.600.500 1 1.300 1 2.100h5c0-.800.400-1.600 1-2.100A6 6 0 0 0 12 3z" /> },
  '🔁': { tint: '#4f9fae', art: <path d="M4 11a8 8 0 0 1 14-4l2-2v6h-6M20 13a8 8 0 0 1-14 4l-2 2v-6h6" /> },
  '🛡': { tint: '#4f9fae', art: <path d="M12 3l7 3v6c0 4.500-3 7.700-7 9-4-1.300-7-4.500-7-9V6zM9 12l2.200 2.200L15 10.500" /> },
  '📦': { tint: '#6f86c9', art: <path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8" /> },
  '💵': { tint: '#6f86c9', art: <><path d="M3 7h18v10H3zM6 10.500v3M18 10.500v3" />{c(12, 12, 2.5)}</> },
  '↔': { tint: '#6f86c9', art: <path d="M4 9h15l-3-3M20 15H5l3 3" /> },
  '🧑‍🏫': { tint: '#6f86c9', art: <path d="M2 9l10-5 10 5-10 5zM6 11.500V16c1.500 1.600 3.600 2.500 6 2.500s4.500-.900 6-2.500v-4.500M22 9v5" /> },
  '🏦': { tint: '#6f86c9', art: <path d="M3 10l9-6 9 6M5 10v8M9.500 10v8M14.500 10v8M19 10v8M3 20h18" /> },
  '💸': { tint: '#6f86c9', art: <><path d="M6 18L18 6" />{c(7.5, 7.5, 2.2)}{c(16.5, 16.5, 2.2)}</> },
  '🐾': { tint: '#c26a8a', art: <>{c(7, 11, 1.5)}{c(10.2, 7, 1.5)}{c(13.8, 7, 1.5)}{c(17, 11, 1.5)}<path d="M8.500 16.500c0-2 1.600-3.700 3.500-3.700s3.500 1.700 3.500 3.700c0 1.500-1.300 2.500-2.700 2.100-.500-.100-1.100-.100-1.600 0-1.400.400-2.700-.600-2.700-2.100z" /></> },
  '💇': { tint: '#b673c4', art: <>{c(6, 6.5, 2.5)}{c(6, 17.5, 2.5)}<path d="M8 8l12 9.500M8 16L20 6.500" /></> },
  '✏': { tint: '#6f86c9', art: <path d="M4 20l1-4.500L16.500 4a2.100 2.100 0 0 1 3 3L8 18.500zM14.500 6l3.500 3.500M4 20h16" /> },
  '🧾': { tint: '#6f86c9', art: <path d="M7 3h10v18l-2.500-1.500L12 21l-2.500-1.500L7 21zM10 8h4M10 12h4" /> },
  '🏷': { tint: '#b673c4', art: <><path d="M3 12V4h8l10 10-8 8z" />{c(7.5, 8.5, 1.2)}</> },
  '💳': { tint: '#6f86c9', art: <path d="M3 6h18v12H3zM3 10h18M7 15h3" /> },
  '📱': { tint: '#4f9fae', art: <><path d="M8 3h8a1.500 1.500 0 0 1 1.500 1.500v15A1.500 1.500 0 0 1 16 21H8a1.500 1.500 0 0 1-1.500-1.500v-15A1.500 1.500 0 0 1 8 3z" /><path d="M11 18h2" /></> },
  '📶': { tint: '#4f9fae', art: <><path d="M3 9.500a13 13 0 0 1 18 0M6 13a8.500 8.500 0 0 1 12 0M9 16.500a4.200 4.200 0 0 1 6 0" />{c(12, 19.500, 0.900)}</> },
  '⚡': { tint: '#4f9fae', art: <path d="M13 3L5 13.500h6L10 21l8-10.500h-6z" /> },
  '💧': { tint: '#4f9fae', art: <path d="M12 3.500s6 6.300 6 10.500a6 6 0 0 1-12 0c0-4.200 6-10.500 6-10.500z" /> },
  '🔥': { tint: '#4f9fae', art: <path d="M12 21a6 6 0 0 1-6-6c0-3 2-4.500 3-7 .700 1.500 1.500 2.300 2.500 2.800C11.500 8 12 5.500 14.500 3c.300 3.500 3.500 5.500 3.500 9.500A6 6 0 0 1 12 21z" /> },
  '🗑': { tint: '#4f9fae', art: <path d="M4 7h16M9 7V4.500h6V7M6.500 7l1 13h9l1-13M10 11v5.500M14 11v5.500" /> },
  '🚗': { tint: '#22a67c', art: <path d="M5 17v-4.500L7 7h10l2 5.500V17M4 17h16M6.500 17v2M17.500 17v2M5 12.500h14" /> },
  '🚌': { tint: '#22a67c', art: <path d="M6 4h12a1.500 1.500 0 0 1 1.500 1.500V17h-15V5.500A1.500 1.500 0 0 1 6 4zM4.500 12h15M7 17v2.500M17 17v2.500M8 14.500h.010M16 14.500h.010" /> },
  '🅿': { tint: '#22a67c', art: <path d="M5 4h14v16H5zM9.500 17V7.500h3.300a3 3 0 0 1 0 6H9.500" /> },
  '👶': { tint: '#c26a8a', art: <>{c(12, 8, 3.500)}<path d="M5.500 20a6.500 6.500 0 0 1 13 0" /></> },
  '🎁': { tint: '#b673c4', art: <path d="M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-1-3-5-3.500-5-1.200S10 7 12 7zm0 0c1-3 5-3.500 5-1.200S14 7 12 7z" /> },
  '🏋': { tint: '#b673c4', art: <path d="M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10" /> },
  '👕': { tint: '#b673c4', art: <path d="M8 4l4 2 4-2 4.500 3.500-2.500 3-2-1.500V20H8V9L6 10.500l-2.500-3z" /> },
  '🔧': { tint: '#c26a8a', art: <path d="M14.500 6.500a4 4 0 0 0-5.300 5.300L3.500 17.500l3 3 5.700-5.700a4 4 0 0 0 5.300-5.300l-2.700 2.700-2.300-.700-.700-2.300z" /> },
  '🛋': { tint: '#c26a8a', art: <path d="M5 11V8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M3 12.500a1.500 1.500 0 0 1 3 0V15h12v-2.500a1.500 1.500 0 0 1 3 0V18H3zM6 18v2M18 18v2" /> },
  '🏨': { tint: '#22a67c', art: <><path d="M3 18V6M3 14h18v4M21 14v-2.500a2.500 2.500 0 0 0-2.500-2.500H11v5" />{c(7, 11, 1.700)}</> },
  '☕': { tint: '#e8763a', art: <path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10.500h1.500a2.500 2.500 0 0 1 0 5H16M8 3v2.500M11.500 3v2.500" /> },
  '🍺': { tint: '#e8763a', art: <path d="M7 8h9v12H7zM16 10.500h1.500a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H16M7 8a2.500 2.500 0 0 1 2-4 3 3 0 0 1 5 0 2.500 2.500 0 0 1 2 4" /> },
  '📺': { tint: '#b673c4', art: <path d="M3 6h18v11H3zM8 21h8M12 17v4" /> },
  '🎵': { tint: '#b673c4', art: <><path d="M9 18V5l11-2v13" />{c(6.500, 18, 2.500)}{c(17.500, 16, 2.500)}</> },
  '🎮': { tint: '#b673c4', art: <path d="M7 8h10a4.500 4.500 0 0 1 4.300 5.800l-.800 2.700a2.200 2.200 0 0 1-3.900.600L15 15H9l-1.600 2.100a2.200 2.200 0 0 1-3.900-.600l-.800-2.700A4.500 4.500 0 0 1 7 8zM8 10.500v3M6.500 12h3M15.500 11h.010M17.500 13h.010" /> },
  '📚': { tint: '#b673c4', art: <path d="M5 4h5v16H5zM10 4h4v16h-4zM14.500 6.200l4-1 3.500 14-4 1z" /> },
  '💝': { tint: '#c26a8a', art: <path d="M12 20s-7-4.500-7-9.800A4 4 0 0 1 12 7.500a4 4 0 0 1 7 2.700C19 15.500 12 20 12 20z" /> },
  '🏥': { tint: '#c26a8a', art: <path d="M5 4h14v16H5zM12 8.500v7M8.500 12h7" /> },
  '💻': { tint: '#b673c4', art: <path d="M5 5h14v10H5zM3 19h18" /> },
  '🧹': { tint: '#c26a8a', art: <path d="M15 3l-5 9M7 11.500l6.500 3.500-3 6c-2.500-.500-5-2-6-4z" /> },
  '🌱': { tint: '#c26a8a', art: <path d="M12 21v-9M12 12c0-4 3-6 7-6 0 4-3 6-7 6zM12 15c0-3-2.500-5-6-5 0 3 2.500 5 6 5z" /> },
  '⚽': { tint: '#b673c4', art: <>{c(12, 12, 8.500)}<path d="M12 8l3.500 2.600-1.300 4.200H9.800l-1.300-4.200z" /></> },
  '📈': { tint: '#6f86c9', art: <path d="M4 19h16M5 15l4.500-5 3.500 3 6-7M15 6h4v4" /> },
  '🐷': { tint: '#6f86c9', art: <path d="M5 11a6.500 5.500 0 0 1 13 0v3l1.500 1v2H17l-1 2h-2l-.500-1.500h-3L10 19H8l-1-2.500A5.500 5.500 0 0 1 5 11zM15 9.500h.010M9 7.500c1.500-1 3.500-1 5 0" /> },
};
// Emoji that share a drawing with one above.
const SAME: Record<string, string> = { '🎓': '🧑‍🏫', '🏋️': '🏋', '🦷': '🏥', '💄': '💇', '🧸': '👶', '⛪': '💝', '🚕': '🚗', '🏧': '💵', '🏷️': '🏷', '🛍️': '🛍', '✈️': '✈', '🛡️': '🛡', '🗑️': '🗑', '🛋️': '🛋', '🅿️': '🅿' };

/**
 * A bill or shop with no logo is drawn with its category's icon, so Internet, Phone plan and Electric
 * all showed the same lightbulb. This picks a closer one from the name, where the name says what it is.
 */
const BY_NAME: [RegExp, string][] = [
  [/phone|wireless|cell|mobile|verizon|at&t|sprint/i, '📱'], [/internet|wi-?fi|fiber|broadband|comcast|xfinity|spectrum|cable/i, '📶'],
  [/electric|power|energy/i, '⚡'], [/water|sewer/i, '💧'], [/\bgas\b(?! and)|propane|heating/i, '🔥'], [/trash|waste|garbage|recycl/i, '🗑'],
  [/insurance|assurance/i, '🛡'], [/rent\b|mortgage|hoa\b|lease/i, '🏠'], [/gym|fitness|yoga/i, '🏋'],
  [/netflix|hulu|disney|hbo|max\b|stream|tv\b|television/i, '📺'], [/spotify|music|pandora/i, '🎵'],
  [/car (loan|payment)|auto loan|vehicle/i, '🚗'], [/day ?care|child ?care|babysit|nanny/i, '👶'], [/tuition|school|college/i, '🧑‍🏫'],
  [/parking/i, '🅿'], [/transit|metro|subway|bus\b|train/i, '🚌'], [/coffee|cafe|espresso/i, '☕'], [/hotel|motel|inn\b|lodging/i, '🏨'],
  [/savings|transfer to/i, '🐷'], [/loan|credit card|card payment/i, '🏦'], [/donat|charit|tithe|church/i, '💝'],
];
export function iconForName(name?: string | null): string | null {
  const n = String(name || '');
  for (const [re, icon] of BY_NAME) if (re.test(n)) return icon;
  return null;
}

// Emoji often carry an invisible "show as a picture" mark; it is dropped before looking one up.
const plain = (s: string) => s.replace(/️/g, '').trim();

/** A category's icon: one of Ledger's own where there is one, otherwise the emoji or letter given. */
/** The group tint behind a category's icon (bills, food, home, transport, fun, money), for bars and bands that
 *  should carry the same color as the icon. Undefined for an emoji Ledger has no drawing for. */
export function tintOf(icon?: string | number | null): string | undefined {
  const text = String(icon ?? '');
  const key = plain(text);
  return (ICONS[key] ?? ICONS[SAME[text.trim()] ?? SAME[key] ?? ''])?.tint;
}

/**
 * A color for each category in a chart: a lighter or darker shade of its group's tint, so a glance shows
 * "mostly food" while every category keeps a color of its own. Categories Ledger has no drawing for keep
 * the color they already had.
 */
export function shadesFor<T extends { icon?: string | number | null; color?: string }>(list: T[]): string[] {
  const mix = (hex: string, t: number) => {
    const n = parseInt(hex.slice(1), 16), to = t < 0 ? 0 : 255, k = Math.abs(t);
    const ch = (v: number) => Math.round(v + (to - v) * k).toString(16).padStart(2, '0');
    return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
  };
  const seen: Record<string, number> = {};
  const count: Record<string, number> = {};
  for (const x of list) { const t = tintOf(x.icon); if (t) count[t] = (count[t] || 0) + 1; }
  // First of a group is the tint itself, then lighter, darker, lighter still, darker still.
  const steps = [0, 0.3, -0.28, 0.52, -0.46];
  return list.map((x) => {
    const t = tintOf(x.icon);
    if (!t) return x.color || '#8a8f9c';
    const i = seen[t] = (seen[t] ?? -1) + 1;
    return count[t] === 1 ? t : mix(t, steps[i % steps.length]);
  });
}

export function CatIcon({ icon, edit }: { icon?: string | number | null; edit?: { id: number; name: string } }) {
  // With `edit`, the icon is a button that opens the icon choices for that category (IconDialog, in the shell).
  if (edit?.id) return <button type="button" className="logo-btn" aria-label={t('Change the icon for {name}', { name: edit.name })} title={t('Change this icon')} onClick={(e) => { e.stopPropagation(); e.preventDefault(); dispatchEvent(new CustomEvent('ledger-icon-edit', { detail: { ...edit, icon: String(icon ?? '') } })); }}><CatIcon icon={icon} /></button>;
  const text = String(icon ?? '?');
  const key = plain(text);
  const mine = ICONS[key] ?? ICONS[SAME[text.trim()] ?? SAME[key] ?? ''];
  if (!mine) return <span className="emoji">{text}</span>;
  return (
    <span className="emoji glyph" style={{ '--tint': mine.tint } as React.CSSProperties}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{mine.art}</svg>
    </span>
  );
}

// Emoji offered when you make a category, so there's no hunting for the emoji keyboard.
const CHOICES = ['💇', '🎁', '👕', '👶', '🎓', '📚', '🏋️', '🎮', '☕', '🍺', '🚗', '🔧', '🧹', '🌱', '💻', '📱', '🎵', '⚽', '🏥', '🦷', '💄', '🧸', '⛪', '💝', '🧾', '🏷️'];

/** Choose a category's icon by clicking one, or type any emoji of your own. */
export function EmojiPick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="emoji-pick">
      <span className="label">{t('Icon')}</span>
      <div className="emoji-grid" role="group" aria-label={t('Icon')}>
        {CHOICES.map((e) => (
          <button key={e} type="button" className={value === e ? 'on' : ''} aria-pressed={value === e} aria-label={t('Use {icon}', { icon: e })} onClick={() => onChange(value === e ? '' : e)}><CatIcon icon={e} /></button>
        ))}
      </div>
      <label className="emoji-own">{t('or type your own')}<input type="text" value={CHOICES.includes(value) ? '' : value} maxLength={4} placeholder="🙂" onChange={(e) => onChange(e.target.value)} /></label>
      <small>{t("On a Mac, Control-Command-Space opens every emoji while you're in that box.")}</small>
    </div>
  );
}
