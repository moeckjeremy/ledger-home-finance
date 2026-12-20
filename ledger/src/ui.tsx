import { readTyped, showExample } from './moneyTyped';
import { Hint } from './GoLinks';
import { t, lang, locale, books, englishOf } from './i18n';
import { goTo } from './go';
import { at as under } from './base';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CatIcon, EmojiPick, iconForName } from './icons';
import { api, cents, money } from './lib';
import { logoSources } from './logos';
import { LIST_PART, byDay, seenRows } from './listShown';


/** A number box that saves when you leave it. Blank is allowed only with allowBlank. */
export function NumField({ label, value, onSave, step = 1, allowBlank = false, placeholder, hint }: {
  label: string; value: string | number | null; onSave: (v: string) => Promise<unknown>;
  step?: number; allowBlank?: boolean; placeholder?: string; hint?: string;
}) {
  const initial = value == null ? '' : String(value);
  const [v, setV] = useState(initial);
  const [err, setErr] = useState('');
  useEffect(() => setV(initial), [initial]);
  const save = async () => {
    const typed = v.trim();
    if (typed === initial) return;
    if (typed === '' ? !allowBlank : !Number.isFinite(Number(typed)) || Number(typed) < 0) return setErr(t('Enter 0 or more'));
    try {
      await onSave(typed);
      setErr('');
    } catch (e: any) {
      setErr(e.message);
    }
  };
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number" min="0" step={step} inputMode="decimal" value={v} placeholder={placeholder}
        onChange={(e) => { setV(e.target.value); setErr(''); }}
        onBlur={save}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {err ? <small className="bad">{err}</small> : hint ? <small>{hint}</small> : null}
    </label>
  );
}

/**
 * A merchant's logo when we know its website, otherwise the category icon.
 * Logos are served by the app itself, from a copy it keeps.
 */
export function Logo({ name, fallback, edit, as, also }: { name?: string | null; fallback?: string | number; edit?: boolean; as?: string; also?: string[] }) {
  // `as` is the name a choice is kept under when it isn't the name shown (accounts: "account 12").
  // `also`: other names whose logo will do (an account's own name and its payments' name).
  const sources = logoSources(name, as, also);
  const key = sources.join('|');
  // Which source we're on; moves to the next one if an image fails to load.
  const [at, setAt] = useState(0);
  useEffect(() => setAt(0), [key]);
  const icon = at >= sources.length ? <CatIcon icon={(typeof fallback === 'number' ? null : iconForName(name)) ?? fallback ?? (name || '?').trim().charAt(0).toUpperCase()} /> : (
    <span className="emoji logo">
      <img src={under(sources[at])} alt="" loading="lazy" onError={() => setAt(at + 1)} />
    </span>
  );
  // With `edit`, the icon is a button that opens the logo choices for this name (LogoDialog, in the shell).
  if (!edit || !name) return icon;
  return <button type="button" className="logo-btn" aria-label={t('Change the icon for {name}', { name })} title={t('Change this icon')} onClick={(e) => { e.stopPropagation(); e.preventDefault(); dispatchEvent(new CustomEvent('ledger-logo-edit', { detail: { key: as || name, label: name.trim() } })); }}>{icon}</button>;
}

export function TxAmount({ amount }: { amount: number }) {
  return <span className={`num ${amount > 0 ? 'good' : ''}`}>{amount > 0 ? '+' : ''}{cents(Math.abs(amount))}</span>;
}

export function Meter({ icon, name, spent, budget, id }: { icon: string; name: string; spent: number; budget: number; id?: number }) {
  const over = spent > budget;
  const pct = budget > 0 ? Math.min(100, (spent / budget) * 100) : spent > 0 ? 100 : 0;
  return (
    <div className="meter">
      <div className="meter-top">
        <span><CatIcon icon={icon} edit={id ? { id, name } : undefined} />{name}</span>
        <span className={`num ${over ? 'over' : 'sub'}`}>
          {money(spent)} / {money(budget)}
        </span>
      </div>
      <div className="track" role="img" aria-label={over ? t('{name}: {spent} of {budget}, over budget', { name, spent: money(spent), budget: money(budget) }) : t('{name}: {spent} of {budget}', { name, spent: money(spent), budget: money(budget) })}>
        <div className={over ? 'fill over' : 'fill'} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** True when the device asks for less motion; animations are skipped then. */
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A button's words that change in place ("Copy" to "Copied", "Check" to "Checking…"): the new words fade and
 *  settle in (styles: .swap) instead of jumping. `widest` lists every wording the button can show, so its box is
 *  as wide as the longest from the start and the change never moves what stands beside it; without it the box
 *  keeps the widest width it has shown. */
export function Swap({ children, widest }: { children: React.ReactNode; widest?: string[] }) {
  const words = typeof children === 'string' ? children : undefined;
  const box = useRef<HTMLSpanElement>(null);
  const most = useRef(0);
  // The words a button opens with are simply there; only a change afterwards fades in.
  const first = useRef(words);
  const moved = useRef(false);
  if (words !== first.current) moved.current = true;
  useLayoutEffect(() => {
    if (widest || !box.current) return;
    const w = box.current.getBoundingClientRect().width;
    if (w > most.current) { most.current = w; box.current.style.minWidth = `${w}px`; }
  });
  return (
    <span ref={box} className="swap-box">
      {widest?.map((w) => <span key={w} className="swap-room" aria-hidden="true">{w}</span>)}
      <span key={words} className={moved.current ? 'swap' : undefined}>{children}</span>
    </span>
  );
}

/**
 * A figure that rolls to its new value instead of jumping. With `intro` it also
 * counts up from zero the first time it appears.
 */
export function Roll({ value, format, intro = false }: { value: number; format: (n: number) => string; intro?: boolean }) {
  const [shown, setShown] = useState(intro && !reducedMotion() ? 0 : value);
  const from = useRef(shown);
  useEffect(() => {
    const start = from.current;
    if (start === value || reducedMotion()) { from.current = value; setShown(value); return; }
    const t0 = performance.now();
    const ms = 650;
    let frame = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      const v = start + (value - start) * eased;
      from.current = v;
      setShown(p === 1 ? value : v);
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // If the tab is in the background, frames may not run: land on the value anyway.
    const safety = setTimeout(() => { from.current = value; setShown(value); }, ms + 400);
    return () => { cancelAnimationFrame(frame); clearTimeout(safety); };
  }, [value]);
  return <>{format(shown)}</>;
}

/** Shimmering outlines shown while a page's figures load. */
export function Skeleton({ tiles = 0, cards = 2, rows = 4 }: { tiles?: number; cards?: number; rows?: number }) {
  return (
    <div className="stack" aria-busy="true" aria-label={t('Loading')}>
      {tiles > 0 && (
        <section className="tiles">
          {Array.from({ length: tiles }, (_, i) => <div key={i} className="tile skel"><i style={{ width: '45%' }} /><i className="big" style={{ width: '70%' }} /><i style={{ width: '55%' }} /></div>)}
        </section>
      )}
      {Array.from({ length: cards }, (_, c) => (
        <section key={c} className="card skel">
          <i className="big" style={{ width: '30%' }} />
          {Array.from({ length: rows }, (_, r) => <i key={r} style={{ width: `${88 - ((r * 17 + c * 9) % 40)}%` }} />)}
        </section>
      ))}
    </div>
  );
}

/**
 * On a touch screen, a row that slides left to uncover its actions. With a
 * mouse it's just the row.
 */
export function SwipeRow({ actions, children }: { actions: React.ReactNode; children: React.ReactNode }) {
  const track = useRef<HTMLDivElement>(null);
  const tray = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; base: number; on: boolean | null } | null>(null);
  const [open, setOpen] = useState(false);
  const width = () => tray.current?.offsetWidth ?? 0;
  const place = (x: number, animate: boolean) => {
    if (!track.current) return;
    track.current.style.transition = animate ? 'transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
    track.current.style.transform = x ? `translateX(${x}px)` : '';
  };
  const settle = (to: boolean) => { setOpen(to); place(to ? -width() : 0, true); };
  return (
    <div className="swipe">
      <div
        className="swipe-track" ref={track}
        onPointerDown={(e) => { if (e.pointerType === 'touch' && actions) drag.current = { x: e.clientX, y: e.clientY, base: open ? -width() : 0, on: null }; }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          // Decide once whether this is a sideways swipe or a scroll.
          if (d.on === null && Math.abs(dx) + Math.abs(dy) > 8) d.on = Math.abs(dx) > Math.abs(dy);
          if (d.on) place(Math.max(-width() - 24, Math.min(0, d.base + dx)), false);
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (d?.on) settle(d.base + (e.clientX - d.x) < -width() / 2);
        }}
        onPointerCancel={() => { if (drag.current?.on) settle(open); drag.current = null; }}
        onClickCapture={(e) => { if (open && !(e.target as HTMLElement).closest('.swipe-actions')) { e.preventDefault(); e.stopPropagation(); settle(false); } }}
      >
        {children}
        {actions && <div className="swipe-actions" ref={tray} aria-hidden={!open} onClick={() => settle(false)}>{actions}</div>}
      </div>
    </div>
  );
}

/** Shrinks a chosen picture to a small square PNG, as a data URL. */
async function logoPicture(file: Blob): Promise<string> {
  const bmp = await createImageBitmap(file);
  const size = 128, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const scale = Math.min(size / bmp.width, size / bmp.height);
  canvas.getContext('2d')!.drawImage(bmp, (size - bmp.width * scale) / 2, (size - bmp.height * scale) / 2, bmp.width * scale, bmp.height * scale);
  return canvas.toDataURL('image/png');
}

/** Turns a drawing (SVG) into a 128-pixel picture, the form every chosen logo is kept in. */
async function drawingToPicture(svg: string): Promise<string> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  canvas.getContext('2d')!.drawImage(img, 0, 0, 128, 128);
  return canvas.toDataURL('image/png');
}

/**
 * "Logo" link that opens a small form to set a merchant's logo: from a website, a picture, an icon
 * Claude draws from a description, or back to the app's choice. `openOn`, when given, also opens it
 * when the page announces that value (the Transactions page does when a row's icon is clicked).
 */
export function LogoPicker({ name, openOn }: { name: string; openOn?: number | string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (openOn == null) return;
    const hear = (e: Event) => { if ((e as CustomEvent).detail === openOn) setOpen(true); };
    addEventListener('ledger-logo-open', hear);
    return () => removeEventListener('ledger-logo-open', hear);
  }, [openOn]);
  if (!open) return <button className="link" onClick={() => setOpen(true)} aria-label={t('Set the logo for {name}', { name })}>{t('Logo')}</button>;
  return <LogoForm name={name} onClose={() => setOpen(false)} />;
}

/**
 * The logo choices in a small window of their own, opened by clicking any merchant icon drawn with
 * `<Logo edit>` (the outlook, recent activity, bills, the detail pages, reports). One sits in the shell.
 */
export function LogoDialog() {
  const [name, setName] = useState('');
  const [label, setLabel] = useState('');
  useEffect(() => {
    const hear = (e: Event) => { const d = (e as CustomEvent).detail || {}; setName(String(d.key || '')); setLabel(String(d.label || d.key || '')); };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setName('');
    addEventListener('ledger-logo-edit', hear); addEventListener('keydown', key);
    return () => { removeEventListener('ledger-logo-edit', hear); removeEventListener('keydown', key); };
  }, []);
  if (!name) return null;
  return (
    <div className="logo-dialog-overlay" onClick={() => setName('')}>
      <div className="logo-dialog card" role="dialog" aria-modal="true" aria-label={t('Icon for {name}', { name: label })} onClick={(e) => e.stopPropagation()}>
        <h2><Logo name={label} as={name} />{label}</h2>
        <p className="sub">{t('Choose the icon shown for this everywhere in Ledger.')}</p>
        <LogoForm name={name} onClose={() => setName('')} />
      </div>
    </div>
  );
}

/**
 * A category menu that always ends with "New category…". Choosing that opens a small window for the
 * name and icon; the category is made there and then, chosen in the menu, and every page's list of
 * categories is refreshed. Used wherever a category is picked outside the two older menus on the
 * Transactions page, which have their own way of doing the same thing.
 */
export function CategoryPicker({ cats, value, onChange, label, blank, allowNew = true }: {
  cats: { id: number; name: string; icon: string }[]; value: string | number; onChange: (id: string) => void; label?: string; blank?: string; allowNew?: boolean;
}) {
  const [making, setMaking] = useState(false);
  const [f, setF] = useState({ name: '', icon: '' });
  const [made, setMade] = useState<{ id: number; name: string; icon: string } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const create = async (e: React.FormEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (!f.name.trim()) return setErr(t('Enter a name for the category.'));
    setBusy(true);
    try {
      const c = await api('/api/categories', { method: 'POST', body: f });
      setMade(c); setMaking(false); setF({ name: '', icon: '' }); setErr('');
      onChange(String(c.id));
      dispatchEvent(new Event('ledger-refresh'));
    } catch (x: any) { setErr(x.message); }
    setBusy(false);
  };
  // The one just made is shown at once, before the refreshed list arrives.
  const list = made && !cats.some((c) => c.id === made.id) ? [...cats, made] : cats;
  return (
    <>
      <select value={value} aria-label={label} onChange={(e) => (e.target.value === 'new' ? setMaking(true) : onChange(e.target.value))}>
        {blank != null && <option value="">{blank}</option>}
        {list.filter((c: any) => !c.hidden || String(c.id) === String(value)).map((c: any) => <option key={c.id} value={c.id}>{c.name}{c.kind === 'aside' ? ` ${t('(not counted)')}` : ''}</option>)}
        {allowNew && <option value="new">＋ {t('New category…')}</option>}
      </select>
      {making && createPortal(
        <div className="logo-dialog-overlay" onClick={() => setMaking(false)}>
          <form className="logo-dialog card zoomed" role="dialog" aria-modal="true" aria-label={t('New category')} noValidate onSubmit={create} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && setMaking(false)}>
            <h2>{t('New category')}</h2>
            <label className="field"><span>{t('Name')}</span><input type="text" value={f.name} maxLength={40} placeholder={t('Haircuts')} autoFocus onChange={(e) => { setF({ ...f, name: e.target.value }); setErr(''); }} /></label>
            <EmojiPick value={f.icon} onChange={(v) => setF({ ...f, icon: v })} />
            {err && <p className="bad" role="alert"><Hint text={err} /></p>}
            <div className="dialog-actions"><button type="submit" className="primary" disabled={busy}>{t('Create')}</button><button type="button" onClick={() => setMaking(false)}>{t('Cancel')}</button></div>
          </form>
        </div>,
        document.body,
      )}
    </>
  );
}

/** The icon choices for a category, opened by clicking a category icon drawn with `<CatIcon edit>`. */
export function IconDialog() {
  const [cat, setCat] = useState<{ id: number; name: string; icon: string } | null>(null);
  const [icon, setIcon] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    const hear = (e: Event) => { const d = (e as CustomEvent).detail; setCat(d); setIcon(d?.icon || ''); setName(d?.name || ''); setErr(''); };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setCat(null);
    addEventListener('ledger-icon-edit', hear); addEventListener('keydown', key);
    return () => { removeEventListener('ledger-icon-edit', hear); removeEventListener('keydown', key); };
  }, []);
  if (!cat) return null;
  const save = async () => {
    if (!icon.trim()) return setErr(t('Choose an icon.'));
    try { await api(`/api/categories/${cat.id}`, { method: 'PATCH', body: { icon, name } }); setCat(null); dispatchEvent(new Event('ledger-refresh')); } catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="logo-dialog-overlay" onClick={() => setCat(null)}>
      <div className="logo-dialog card" role="dialog" aria-modal="true" aria-label={t('Icon for {name}', { name: cat.name })} onClick={(e) => e.stopPropagation()}>
        <h2><CatIcon icon={icon || cat.icon} />{name || cat.name}</h2>
        <p className="sub">{t('The name and icon of this category, everywhere in Ledger.')}</p>
        <label className="field"><span>{t('Name')}</span><input type="text" value={name} maxLength={40} onChange={(e) => { setName(e.target.value); setErr(''); }} /></label>
        <EmojiPick value={icon} onChange={(v) => { setIcon(v); setErr(''); }} />
        {err && <p className="bad" role="alert"><Hint text={err} /></p>}
        <div className="dialog-actions"><button className="primary" onClick={save}>{t('Save')}</button><button onClick={() => setCat(null)}>{t('Cancel')}</button></div>
      </div>
    </div>
  );
}

function LogoForm({ name, onClose }: { name: string; onClose: () => void }) {
  const setOpen = (_: boolean) => onClose();
  // Asking Claude to draw an icon: what to draw, and the drawing that came back, to look at before keeping.
  const [asking, setAsking] = useState(false);
  const [want, setWant] = useState('');
  const [drawing, setDrawing] = useState('');
  const draw = async () => {
    setBusy(true); setErr('');
    try { setDrawing((await api('/api/logos/draw', { method: 'POST', body: { merchant: name, request: want.trim() || name } })).svg); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const [site, setSite] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (body: object) => {
    setBusy(true); setErr('');
    try {
      await api('/api/logos/merchant', { method: 'PUT', body: { merchant: name, ...body } });
      dispatchEvent(new Event('ledger-logos'));
      setOpen(false); setSite(''); setAsking(false); setDrawing(''); setWant('');
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <span className="logo-picker">
      <form onSubmit={(e) => { e.preventDefault(); if (site.trim()) save({ domain: site }); else setErr(t('Type a website, or choose a picture.')); }}>
        <input value={site} autoFocus placeholder={t('Website, like kroger.com')} aria-label={t('Website to take the logo for {name} from', { name })} autoCapitalize="none" autoCorrect="off"
          onChange={(e) => { setSite(e.target.value); setErr(''); }} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)} />
        <button type="submit" className="primary" disabled={busy}>{t('Use')}</button>
        <label className="pick">
          {t('Choose a picture')}
          <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy}
            onChange={async (e) => { const f = e.target.files?.[0]; if (f) { try { save({ image: await logoPicture(f) }); } catch { setErr(t("That picture couldn't be read.")); } } }} />
        </label>
        <button type="button" disabled={busy} onClick={() => { setAsking(!asking); setErr(''); }}>{t('Ask Claude to draw one')}</button>
        <button type="button" disabled={busy} onClick={() => save({ clear: true })}>{t("Use the app's")}</button>
        <button type="button" onClick={() => setOpen(false)}>{t('Cancel')}</button>
      </form>
      {asking && (
        <form className="logo-draw" onSubmit={(e) => { e.preventDefault(); draw(); }}>
          <input value={want} autoFocus placeholder={t('What should it show? e.g. a silver SUV')} aria-label={t('What the icon for {name} should show', { name })} maxLength={200} onChange={(e) => { setWant(e.target.value); setErr(''); }} />
          <button type="submit" className="primary" disabled={busy}><Swap>{busy ? t('Drawing…') : drawing ? t('Draw another') : t('Draw it')}</Swap></button>
          {drawing && <img className="logo-drawn" alt={t('Drawn icon for {name}', { name })} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawing)}`} />}
          {drawing && <button type="button" disabled={busy} onClick={async () => { try { await save({ image: await drawingToPicture(drawing) }); } catch { setErr(t("That drawing couldn't be turned into a picture. Try drawing another.")); } }}>{t('Use this')}</button>}
        </form>
      )}
      {err && <span className="bad" role="alert"><Hint text={err} /></span>}
    </span>
  );
}

/**
 * A box for an amount of money that puts the commas in as you type ("12,500.75"). `value` and what
 * `onChange` gives back are the plain number as text ("12500.75"), ready for Number().
 */
export function MoneyInput({ value, onChange, placeholder, label, autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; label?: string; autoFocus?: boolean }) {
  // Written the way the chosen language writes numbers ("12 500,75" in French), and kept as "12500.75".
  const point = (1.5).toLocaleString(locale()).charAt(1);
  const shown = (() => {
    if (value === '') return '';
    const [whole, cents] = value.split('.');
    return (whole === '' ? '0' : Number(whole).toLocaleString(locale())) + (cents !== undefined ? `${point}${cents}` : '');
  })();
  const typed = (text: string, keyed: boolean) => onChange(readTyped(text, point, keyed));
  return <input type="text" inputMode="decimal" autoComplete="off" value={shown} placeholder={placeholder && showExample(placeholder, locale())} aria-label={label} autoFocus={autoFocus} onChange={(e) => typed(e.target.value, /^(insertText|insertCompositionText|delete)/.test((e.nativeEvent as InputEvent).inputType || ''))} />;
}

/** True at phone width, where the side menu is gone and rows are pared down. */
export const isPhone = () => typeof matchMedia === 'function' && matchMedia('(max-width: 760px)').matches;
/** isPhone() that draws again when the width crosses the phone line: an iPhone Duo folded or unfolded is not
 *  reloaded, so a page drawn at one width must follow when the screen changes (2026-12-06). */
export function usePhone() {
  const [phone, setPhone] = useState(isPhone);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const q = matchMedia('(max-width: 760px)'); const on = () => setPhone(q.matches);
    q.addEventListener('change', on); on();
    return () => q.removeEventListener('change', on);
  }, []);
  return phone;
}

/**
 * A titled section that shows only its title until opened; which ones are open is remembered on the
 * device (localStorage `ledger-folds`). Settings is built from these, and on a phone so is Taxes.
 */
export function Fold({ id, title, note, about, startOpen = false, plain = false, go, toggle: sw, children }: { id: string; title: React.ReactNode; note?: string; /** A fixed line saying what the section is for; the note then moves to the right. */ about?: string; startOpen?: boolean; plain?: boolean; go?: string; toggle?: { on: boolean; set: (on: boolean) => void; label: string; disabled?: boolean; why?: string }; children: React.ReactNode }) {
  const [open, setOpen] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem('ledger-folds') || '{}'); return id in saved ? !!saved[id] : startOpen; } catch { return startOpen; }
  });
  const toggle = () => {
    setOpen(!open);
    try { localStorage.setItem('ledger-folds', JSON.stringify({ ...JSON.parse(localStorage.getItem('ledger-folds') || '{}'), [id]: !open })); } catch { /* private window */ }
  };
  // Something else on the page can ask for this section to be opened (see openFold).
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent).detail === id) setOpen(true); };
    addEventListener('ledger-fold-open', on);
    return () => removeEventListener('ledger-fold-open', on);
  }, [id]);
  return (
    <div className={`fold ${plain ? 'plain' : ''} ${open ? 'open' : ''} ${sw ? 'has-switch' : ''} ${about ? 'has-about' : ''}`} data-fold={id} data-go={go}>
      <button className="fold-head" aria-expanded={open} onClick={toggle}>
        <span className="grow">{title}{about ? <small>{about}</small> : note && <small>{note}</small>}</span>
        {about && note && <span className="fold-side">{note}</span>}
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {/* The on/off switch sits beside the row's button, never inside it: a button inside a button isn't allowed. */}
      {sw && <button type="button" role="switch" aria-checked={sw.on} aria-label={sw.label} title={sw.disabled ? sw.why : sw.label} disabled={sw.disabled} className={`row-switch ${sw.on ? 'on' : ''}`} onClick={() => sw.set(!sw.on)}><i /></button>}
      {open && <div className="fold-body">{children}</div>}
    </div>
  );
}

/**
 * A press that does not depend on the click (reported on a phone: the Menu button buzzed, so the
 * finger going down was heard, yet now and then the dial did not open until a second press). An iPhone can
 * hear a touch begin and end and still withhold the click that should follow: if the page shifted under the
 * finger, if a box lost the cursor at that moment, or by its own guess that the first touch was only a hover.
 * So a touch that lifts quickly where it landed counts as the press, and the click that may follow is ignored.
 * A mouse and a keyboard still press through the click. (A touch on a page that is still coasting from a
 * flick reaches the page as nothing at all; no page can help that one.)
 */
export function useTap(fn: () => void) {
  const st = useRef({ x: 0, y: 0, t: 0, done: 0 });
  return {
    onPointerDown: (e: React.PointerEvent) => { if (e.pointerType === 'touch') { st.current.x = e.clientX; st.current.y = e.clientY; st.current.t = Date.now(); } },
    onPointerUp: (e: React.PointerEvent) => {
      const s = st.current;
      if (e.pointerType !== 'touch' || !s.t) return;
      const pressed = Date.now() - s.t < 800 && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 16;
      s.t = 0;
      if (pressed) { s.done = Date.now(); fn(); }
    },
    onPointerCancel: () => { st.current.t = 0; },
    onClick: () => { if (Date.now() - st.current.done < 800) return; fn(); },
  };
}

/** On a phone, a fold; on a computer, just what's inside it. */
export function PhoneFold(p: { id: string; title: string; note?: string; children: React.ReactNode }) {
  return isPhone() ? <Fold {...p} /> : <>{p.children}</>;
}

export type SheetItem = { label: string; run: () => void; danger?: boolean; hint?: string } | null | false | undefined | '';

/**
 * The phone's list of things to do with a row: large buttons in a panel at the foot of the screen, in
 * place of the line of small links a computer shows. Plain on purpose: it appears with no sliding or
 * blur, since motion effects are what once made the phone slow. A choice closes it, then runs.
 */
export function Sheet({ title, sub, items, children, onClose, anchor }: { title: string; sub?: React.ReactNode; items: SheetItem[]; children?: React.ReactNode; onClose: () => void; anchor?: DOMRect | null }) {
  const box = useRef<HTMLDivElement>(null);
  const all = items.filter(Boolean) as Exclude<SheetItem, null | false | undefined | ''>[];
  // What can't be undone goes last, after a line.
  const list = [...all.filter((i) => !i.danger), ...all.filter((i) => i.danger)];
  const firstDanger = list.findIndex((i) => i.danger);
  // On a computer, opened from a row's "⋯", it is a small menu under that button, not a panel.
  const menu = !!anchor && !isPhone();
  // A computer's menu fades back toward its button when dismissed; a choice closes it at once,
  // so what was chosen is never kept waiting behind the motion.
  const [leaving, setLeaving] = useState(false);
  // A second Escape or click while it fades must not close it twice: the second close could land on a menu opened since.
  const going = useRef(false);
  const dismiss = () => {
    if (going.current) return;
    if (!menu || reducedMotion()) return onClose();
    going.current = true;
    setLeaving(true);
    setTimeout(onClose, 120);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return dismiss();
      if (!menu || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      const buttons = [...(box.current?.querySelectorAll<HTMLButtonElement>('button.sheet-item') ?? [])];
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[(at + (e.key === 'ArrowDown' ? 1 : buttons.length - 1) + buttons.length) % buttons.length]?.focus();
      e.preventDefault();
    };
    addEventListener('keydown', key);
    if (menu) box.current?.querySelector<HTMLButtonElement>('button.sheet-item')?.focus();
    return () => removeEventListener('keydown', key);
  }, [onClose, menu]);
  if (menu) {
    const tall = list.length * 36 + 16 + (firstDanger > 0 ? 9 : 0);
    const below = innerHeight - anchor!.bottom > tall + 12;
    const place: React.CSSProperties = { right: Math.max(8, innerWidth - anchor!.right), ...(below ? { top: anchor!.bottom + 6 } : { bottom: innerHeight - anchor!.top + 6 }) };
    return createPortal(
      <div className="menu-layer" onClick={dismiss}>
        <div ref={box} className={`menu${leaving ? ' leaving' : ''}`} role="menu" aria-label={title} style={{ ...place, transformOrigin: below ? 'top right' : 'bottom right' }} onClick={(e) => e.stopPropagation()}>
          {children}
          {list.map((i, n) => (
            <Fragment key={i.label}>
              {n === firstDanger && n > 0 && <hr />}
              <button type="button" role="menuitem" title={i.hint} className={`sheet-item ${i.danger ? 'danger' : ''}`} onClick={() => { onClose(); i.run(); }}>{i.label}</button>
            </Fragment>
          ))}
        </div>
      </div>,
      document.body,
    );
  }
  return createPortal(
    <div className="sheet-layer" onClick={onClose}>
      <div ref={box} className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><b>{title}</b>{sub && <small>{sub}</small>}</div>
        {children}
        {list.map((i, n) => (
          <Fragment key={i.label}>
            {n === firstDanger && n > 0 && <hr />}
            <button type="button" className={`sheet-item ${i.danger ? 'danger' : ''}`} onClick={() => { onClose(); i.run(); }}>
              <span>{i.label}</span>{i.hint && <small>{i.hint}</small>}
            </button>
          </Fragment>
        ))}
        <button type="button" className="sheet-item sheet-cancel" onClick={onClose}>{t('Close')}</button>
      </div>
    </div>,
    document.body,
  );
}

/** The "⋯" button that opens a row's sheet. Only drawn at phone width (styles hide it elsewhere). */
export function More({ name, sub, items }: { name: string; sub?: React.ReactNode; items: () => SheetItem[] }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const close = () => { setOpen(false); button.current?.focus(); };
  return (
    <>
      <button ref={button} type="button" className="more-btn" aria-label={t('More for {name}', { name })} aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setAnchor(e.currentTarget.getBoundingClientRect()); setOpen(true); }}>⋯</button>
      {open && <Sheet title={name} sub={sub} items={items()} anchor={anchor} onClose={close} />}
    </>
  );
}

// ---- Ledger's own "are you sure?" and "type a name" (2026-11-29, the redesign) ----
// In place of the browser's plain boxes. `sure(text)` and `askText(label)` are awaited from anywhere;
// one `AskHost`, mounted once in the app, draws whichever is waiting. Anything that removes, merges,
// stops or disconnects gets a red button named after what it does; Escape or Cancel answers no.
type Asking = { text: string; yes: string; danger: boolean; input?: { value: string; placeholder?: string }; parts?: { label: string; text: string }[]; only?: boolean; list?: AskRow[]; count?: string; shown?: (rows: number[]) => void; done: (v: any) => void };
/** `day`: rows are grouped under it; `figure`: shown on the right of the row's first line; `sub`: a second line. */
export type AskRow = { kind: string; name: string; at: string; day?: string; figure?: string; sub?: string; under?: string };
let showAsk: ((a: Asking | null) => void) | null = null;
const VERBS = /^(Remove|Merge|Stop|Disconnect|Write off|Switch|Send|Approve|Move|Start over|Leave)\b/;
// Each verb's button, in the chosen language.
const VERB_WORDS: Record<string, () => string> = {
  Remove: () => t('Remove'), Merge: () => t('Merge'), Stop: () => t('Stop'), Disconnect: () => t('Disconnect'), 'Write off': () => t('Write off'),
  Switch: () => t('Switch'), Send: () => t('Send'), Approve: () => t('Approve'), Move: () => t('Move'), 'Start over': () => t('Start over'), Leave: () => t('Leave'),
};
/** The English a question was written in, found back from its translation (blanks and all), so a question asked in
 * Spanish or French still gets its red button and its verb. English, or a sentence not in the book, is returned as is. */
/** `parts`: further paragraphs, each under its own small label, after the question. `only`: a message that asks
 * nothing, with its one button and no Cancel. `list`: every item, scrolling in its own area under `count`, a line
 * above it. `shown`: told, on the answer, how many of the list's rows were drawn (the first ones), so only those count as read. */
export function sure(text: string, opts: { yes?: string; danger?: boolean; parts?: { label: string; text: string }[]; only?: boolean; list?: AskRow[]; count?: string; shown?: (rows: number[]) => void } = {}): Promise<boolean> {
  if (!showAsk) return Promise.resolve(window.confirm([text, ...(opts.parts || []).map((p) => (p.label ? `${p.label}: ${p.text}` : p.text)), ...(opts.list || []).map((r) => `${r.kind ? `${r.kind} · ` : ''}${r.name}${r.at ? ` ${r.at}` : ''}`)].join('\n\n')));
  // The button is named after what the question does, read from the English it was written in.
  const en = englishOf(text);
  const verb = VERBS.exec(en)?.[1];
  const danger = opts.danger ?? /^(Remove|Merge|Stop|Disconnect|Write off|Start over)\b/.test(en);
  return new Promise((done) => showAsk!({ text, yes: opts.yes || (verb ? VERB_WORDS[verb]() : t('Yes')), danger, parts: opts.parts, only: opts.only, list: opts.list, count: opts.count, shown: opts.shown, done }));
}
export function askText(label: string, value = '', placeholder?: string): Promise<string | null> {
  if (!showAsk) return Promise.resolve(window.prompt(label, value));
  return new Promise((done) => showAsk!({ text: label, yes: t('Save'), danger: false, input: { value, placeholder }, done }));
}
export function AskHost() {
  const [a, setA] = useState<Asking | null>(null);
  const [typed, setTyped] = useState('');
  // Rows drawn so far: a part at a time, the next when the end of the list comes into view.
  const [drawn, setDrawn] = useState(LIST_PART);
  const end = useRef<HTMLLIElement | null>(null);
  const listEl = useRef<HTMLUListElement | null>(null);
  // Rows seen so far: only rows that have been wholly in view count as read, never rows drawn below or passed over.
  const seen = useRef<Set<number>>(new Set());
  const ends = useRef<Map<number, number>>(new Map());   // a row taller than the list: which of its ends have been in view
  // Which day's header is held at the top (it gets its hairline), and whether more lies below (the foot fades).
  const edges = (el: HTMLUListElement) => {
    const top = el.getBoundingClientRect().top;
    let stuck: Element | null = null;
    for (const d of el.querySelectorAll('.ask-day')) { const at = d.getBoundingClientRect().top - top; if (at <= 1) stuck = d; else break; }
    el.querySelectorAll('.ask-day.stuck').forEach((d) => { if (d !== stuck) d.classList.remove('stuck'); });
    if (stuck && el.scrollTop > 0) stuck.classList.add('stuck'); else stuck?.classList.remove('stuck');
    el.classList.toggle('more-below', el.scrollHeight - el.scrollTop - el.clientHeight > 2);
    const box = el.getBoundingClientRect();
    seenRows([...el.querySelectorAll<HTMLElement>('li[data-i]')].map((r) => { const b = r.getBoundingClientRect(); return { i: Number(r.dataset.i), top: b.top, bottom: b.bottom }; }), box.top, box.bottom, seen.current, ends.current);
  };
  useEffect(() => { showAsk = (next) => { setTyped(next?.input?.value ?? ''); setDrawn(LIST_PART); seen.current = new Set(); ends.current = new Map(); setA(next); }; return () => { showAsk = null; }; }, []);
  // A part drawn as the end comes near is measured too, once it is laid out.
  useEffect(() => { if (listEl.current) requestAnimationFrame(() => listEl.current && edges(listEl.current)); }, [drawn]);
  useEffect(() => {
    const el = end.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) setDrawn((d) => d + LIST_PART); }, { root: el.parentElement, rootMargin: '400px 0px' });
    watch.observe(el);
    return () => watch.disconnect();
  }, [a, drawn]);
  useEffect(() => {
    if (!a) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') answer(a.input ? null : false); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a]);
  if (!a) return null;
  const answer = (v: any) => { if (a.list) { const n = a.list.length; a.shown?.([...seen.current].filter((i) => i < n).sort((x, y) => x - y)); } setA(null); a.done(v); };
  // The first sentence is the question; anything after it is the fine print.
  const cut = a.input ? -1 : a.text.search(/[?] /);
  const head = cut > 0 ? a.text.slice(0, cut + 1) : a.text, rest = cut > 0 ? a.text.slice(cut + 2) : '';
  return createPortal(
    <div className="ask-layer">
      <form className={a.list && a.list.length > 0 ? 'ask ask-long' : 'ask'} role="alertdialog" aria-modal="true" aria-label={head} onSubmit={(e) => { e.preventDefault(); answer(a.input ? typed.trim() || null : true); }}>
        <p className="ask-text">{head}</p>
        {rest && <p className="sub">{rest}</p>}
        {a.parts?.map((p, i) => <p key={i} className="sub">{p.label && <><b className="ask-label">{p.label}</b><br /></>}{p.text.split('\n').map((line, j) => <span key={j}>{j > 0 && <br />}{line}</span>)}</p>)}
        {a.list && a.list.length > 0 && a.count && <p className="ask-count">{a.count}</p>}
        {a.list && a.list.length > 0 && (
          <ul className="ask-list" tabIndex={0} aria-label={a.count || undefined} ref={(el) => { listEl.current = el; if (el) requestAnimationFrame(() => edges(el)); }} onScroll={(e) => edges(e.currentTarget)}>
            {byDay(a.list.slice(0, drawn).map((x, n) => ({ ...x, n }))).map((g, gi) => {
              const row = (x: AskRow & { n: number }, i: number) => (x.day || x.figure != null || x.sub
                ? <li key={i} data-i={x.n} className={x.under ? 'ask-two ask-named' : 'ask-two'}><span className="ask-row-name">{x.kind ? `${x.kind} · ` : ''}{x.name}</span><span className="ask-row-fig">{x.figure || ''}</span><span className="ask-row-sub">{[x.at, x.sub].filter(Boolean).join(' · ')}</span>{x.under && <span className="ask-row-under">{x.under}</span>}</li>
                : <li key={i} data-i={x.n}><span className="ask-row-name">{x.kind ? `${x.kind} · ` : ''}{x.name}</span>{x.at && <span className="ask-row-at">{x.at}</span>}</li>);
              // Each day its own group: its header stays at the top while its rows scroll, and the next day's takes its place.
              return g.day
                ? <li key={`g${gi}`} className="ask-group"><div className="ask-day" role="heading" aria-level={3}>{g.day}</div><ul className="ask-rows">{g.rows.map(row)}</ul></li>
                : g.rows.map(row);
            })}
            {drawn < a.list.length && <li ref={end} className="ask-more" aria-hidden="true" />}
          </ul>
        )}
        {a.input && <input type="text" autoFocus value={typed} placeholder={a.input.placeholder} onChange={(e) => setTyped(e.target.value)} />}
        <div className="add-actions">
          {!a.only && <button type="button" onClick={() => answer(a.input ? null : false)}>{t('Cancel')}</button>}
          <button type="submit" autoFocus={!a.input} className={a.danger ? 'danger' : 'primary'}>{a.yes}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

/** Shrinks a picture to a size that reads well and uploads quickly, as a JPEG data URL. */
export async function shrinkPicture(file: Blob): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.88);
}

/**
 * Asks for a picture and keeps it as the receipt of one purchase (any purchase, not only ones added through
 * the reader). Call it straight from a tap or click, since browsers only open the chooser then. The picture
 * is shrunk to a JPEG first, which is also the only kind the tax pack can print. `done` hears how it went.
 */
export function pickReceipt(id: number, done: (error?: string) => void) {
  const box = document.createElement('input');
  box.type = 'file'; box.accept = 'image/*'; box.hidden = true;
  box.onchange = async () => {
    const file = box.files?.[0];
    box.remove();
    if (!file) return;
    try {
      const r = await fetch(`/api/transactions/${id}/receipt`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: await shrinkPicture(file) }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || t("The picture couldn't be kept."));
      done();
    } catch (e: any) { done(e?.message || t("That picture couldn't be opened.")); }
  };
  document.body.appendChild(box);
  box.click();
}

/**
 * Opens a folded section and brings it (or something inside it, by selector) into view: for a line elsewhere
 * on the page that says "go here". The section is remembered as open, as if it had been tapped.
 */
export function openFold(id: string, at?: string) { goTo({ fold: id, at }); }

/**
 * A pop-up for one small job that is finished and closed (adding a pay stub, reading an email before it is
 * sent), in the same glass window as the About topics. It closes on its x, on Escape, or when what is inside
 * calls `onClose`; not on a click outside, so a slip of the hand can't throw away what was typed.
 */
/** Says what was just removed and, with a token from the server, offers to put it back (server/undo.js). */
export const offerUndo = (text: string, token?: string, run?: () => void) => dispatchEvent(new CustomEvent('ledger-undo', { detail: { text, token, run } }));
export function UndoToast() {
  const [toast, setToast] = useState<{ text: string; token?: string; run?: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const on = (e: Event) => setToast((e as CustomEvent).detail);
    addEventListener('ledger-undo', on);
    return () => removeEventListener('ledger-undo', on);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), toast.token || toast.run ? 12000 : 4500);
    return () => clearTimeout(id);
  }, [toast]);
  if (!toast) return null;
  const undo = async () => {
    // Something kept on the device (a purchase waiting for its amount) is put back there, not by the server.
    if (toast.run) { toast.run(); setToast({ text: t('Put back.') }); return; }
    setBusy(true);
    try { await api('/api/undo', { method: 'POST', body: { token: toast.token } }); setToast({ text: t('Put back.') }); dispatchEvent(new CustomEvent('ledger-refresh')); }
    catch (e: any) { setToast({ text: e.message }); }
    setBusy(false);
  };
  return createPortal(
    <div className="toast undo-toast" role="status"><span>{toast.text}</span>{(toast.token || toast.run) && <button type="button" disabled={busy} onClick={undo}>{t('Undo')}</button>}</div>, document.body);
}

/**
 * An explanation tucked behind a small "?" (long descriptions stay out of the way
 * until asked for). The page shows only the bubble and a few words; a tap unfolds the rest in
 * place. Use it for how-something-works text. Leave in the open: figures and results, warnings
 * before something that can't be undone, and anything that says what is sent off the device.
 */
export function Tuck({ q, children }: { q: string; children: React.ReactNode }) {
  return (
    <details className="tuck">
      <summary><i aria-hidden="true">?</i><span>{q}</span></summary>
      <div className="tuck-body">{children}</div>
    </details>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(
    <div className="about-overlay modal-layer">
      <div className="about-pop modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="about-pop-head modal-head"><h2>{title}</h2><button type="button" className="modal-x" aria-label={t('Close')} onClick={onClose}>×</button></div>
        <div className="modal-body">{children}</div>
      </div>
    </div>, document.body);
}


/**
 * What an empty page or card says (2026-11-30): one sentence on what will show up there and the one button that
 * fills it, with at most one quiet choice beside it. `icon` (one of Ledger's own drawn icons, given by its emoji)
 * is for a whole page or card that is empty, not for an empty spot inside a list.
 */
export function Empty({ icon, children, action, quiet }: { icon?: string; children: React.ReactNode; action?: { label: string; run: () => void }; quiet?: { label: string; run: () => void } }) {
  return (
    <div className={`empty ${icon ? 'with-icon' : ''}`}>
      {icon && <span className="empty-icon" aria-hidden="true"><CatIcon icon={icon} /></span>}
      <p>{children}</p>
      {(action || quiet) && (
        <div className="empty-acts">
          {action && <button type="button" className="primary" onClick={action.run}>{action.label}</button>}
          {quiet && <button type="button" onClick={quiet.run}>{quiet.label}</button>}
        </div>
      )}
    </div>
  );
}
/** Opens one of the app's own add forms or pages from anywhere (the same door the apps' menus use). */
export const openIn = (what: string) => (window as any).ledgerGo?.(what);


/**
 * Putting a list in your own order by dragging. Each row carries data-drag={id} and a <Grip>; while a row is
 * held the others slide aside, and letting go hands the new order to `onDrop`. Only the grip takes the touch
 * (touch-action: none on it alone), so the page still scrolls everywhere else. Arrow keys on a grip move its
 * row one place, for a keyboard.
 */
export function useDragOrder(ids: (string | number)[], onDrop: (next: (string | number)[], id: string | number, by: number) => void) {
  const [held, setHeld] = useState<null | { id: string | number; from: number; to: number; dy: number; h: number }>(null);
  const info = useRef<null | { startY: number; scroller: Element | null; startScroll: number; mids: number[]; center: number; ids: (string | number)[] }>(null);
  const down = (e: React.PointerEvent, id: string | number) => {
    if (e.button) return;
    const row = (e.currentTarget as HTMLElement).closest('[data-drag]') as HTMLElement | null, list = row?.parentElement;
    if (!row || !list) return;
    const rows = ids.map((i) => list.querySelector(`[data-drag="${i}"]`) as HTMLElement | null);
    if (rows.some((r) => !r)) return;
    e.preventDefault();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* an old browser */ }
    let sc: Element | null = row.parentElement;
    while (sc && !(/(auto|scroll)/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > sc.clientHeight + 4)) sc = sc.parentElement;
    sc = sc || document.scrollingElement;
    const rects = rows.map((r) => r!.getBoundingClientRect()), from = ids.indexOf(id);
    info.current = { startY: e.clientY, scroller: sc, startScroll: sc ? sc.scrollTop : 0, mids: rects.map((r) => r.top + r.height / 2), center: rects[from].top + rects[from].height / 2, ids: ids.slice() };
    setHeld({ id, from, to: from, dy: 0, h: rects[from].height });
  };
  const move = (e: React.PointerEvent) => {
    const g = info.current;
    if (!g || !held) return;
    if (g.scroller) { if (e.clientY < 90) g.scroller.scrollTop -= 14; else if (e.clientY > innerHeight - 90) g.scroller.scrollTop += 14; }
    const dy = e.clientY - g.startY + ((g.scroller ? g.scroller.scrollTop : 0) - g.startScroll), at = g.center + dy;
    let to = 0;
    g.mids.forEach((m, i) => { if (i !== held.from && (i < held.from ? m < at - held.h / 2 + 1 : m <= at + held.h / 2 - 1)) to++; });
    setHeld({ ...held, dy, to });
  };
  const up = (cancel?: boolean) => {
    const g = info.current, d = held;
    info.current = null; setHeld(null);
    if (!g || !d || cancel || d.to === d.from) return;
    const next = g.ids.slice(); next.splice(d.to, 0, next.splice(d.from, 1)[0]);
    onDrop(next, d.id, d.to - d.from);
  };
  const nudge = (id: string | number, by: number) => { const i = ids.indexOf(id), to = i + by; if (i < 0 || to < 0 || to >= ids.length) return; const next = ids.slice(); [next[i], next[to]] = [next[to], next[i]]; onDrop(next, id, by); };
  const style = (id: string | number): React.CSSProperties | undefined => {
    if (!held) return undefined;
    if (id === held.id) return { transform: `translateY(${held.dy}px)`, zIndex: 3, position: 'relative' };
    const i = ids.indexOf(id), shift = i > held.from && i <= held.to ? -held.h : i < held.from && i >= held.to ? held.h : 0;
    return { transform: `translateY(${shift}px)`, transition: 'transform 0.16s ease' };
  };
  const grip = (id: string | number, name: string) => ({
    type: 'button' as const, className: 'grip', title: t('Drag to move'), 'aria-label': t('Move {name}: drag, or use the up and down arrow keys', { name }),
    onPointerDown: (e: React.PointerEvent) => down(e, id), onPointerMove: move, onPointerUp: () => up(), onPointerCancel: () => up(true),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'ArrowUp') { e.preventDefault(); nudge(id, -1); } else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(id, 1); } },
  });
  return { held: held?.id ?? null, style, grip };
}
/** The six dots a row is dragged by. */
export const GripDots = () => <svg viewBox="0 0 12 18" width="12" height="18" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="3" r="1.5" /><circle cx="9" cy="3" r="1.5" /><circle cx="3" cy="9" r="1.5" /><circle cx="9" cy="9" r="1.5" /><circle cx="3" cy="15" r="1.5" /><circle cx="9" cy="15" r="1.5" /></g></svg>;

/** A list whose rows can be dragged into order: the same thing as useDragOrder, for use inside a loop. */
export function DragList({ ids, onDrop, children }: { ids: (string | number)[]; onDrop: (next: (string | number)[], id: string | number, by: number) => void; children: (d: ReturnType<typeof useDragOrder>) => React.ReactNode }) {
  const d = useDragOrder(ids, onDrop);
  return <>{children(d)}</>;
}

// The pieces Settings is built from since 2026-12-03 (first in "AI and logos"): a box per thing, an action that
// unfolds, and a long list cut short. The house rule: one sentence in the open, the rest behind "?".
/** One boxed part of the AI section: a heading, its state at the right, then a sentence or two and the controls. */
export function AiBox({ title, state, go, children }: { title: string; state?: React.ReactNode; go?: string; children: React.ReactNode }) {
  return (
    <div className="ai-box" data-go={go}>
      <div className="ai-box-head"><b>{title}</b>{state != null && state !== '' && <span>{state}</span>}</div>
      {children}
    </div>
  );
}
/** Something to do that unfolds in place: a quiet link with an arrow. ("?" is kept for explanations only.) */
export function Reveal({ label, children }: { label: string; children: React.ReactNode }) {
  return <details className="reveal"><summary><span>{label}</span><i aria-hidden="true">›</i></summary><div className="reveal-body">{children}</div></details>;
}
/** The first few of a long list, with the rest a tap away. */
export function Few<T>({ items, n = 4, word, children }: { items: T[]; n?: number; word: string; children: (item: T, i: number) => React.ReactNode }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, n);
  return (
    <>
      {shown.map(children)}
      {items.length > n && <button type="button" className="link ai-more" onClick={() => setAll(!all)}>{all ? t('Show fewer') : t('Show all {n} {things}', { n: items.length, things: word })}</button>}
    </>
  );
}

