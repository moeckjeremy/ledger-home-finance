// One search for everything (2026-12-03): pages and the things the + adds, Settings, purchases, and the guide.
// It opens from the magnifier in the page header, from "Search" above the phone's Menu dial, with the "/" key,
// or with the event `ledger-search`. Everything is looked up on this Ledger; nothing is sent anywhere.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, cents } from './lib';
import { setPage } from './base';
import { goTo } from './go';
import { searchSettings } from './SettingsSearch';
import { Modal } from './ui';
import { t, locale } from './i18n';

type Hit = { key: string; group: string; title: string; note?: string; run: () => void };

// Each page with a few words for what is on it; the hint shows when the typed word isn't in the page's name.
// The search words stay in English as well as the translated name, so either language finds a page.
const PAGES: [string, string, string, string][] = [
  ['dashboard', t('Dashboard'), 'dashboard home forecast checking payday', t('your forecast')], ['transactions', t('Transactions'), 'transactions purchases deposits spending list', t('purchases and deposits')],
  ['budgets', t('Budgets'), 'budgets categories plan month', t('your categories')], ['recurring', t('Recurring'), 'recurring bills calendar subscriptions due', t('your bills')],
  ['debt', t('Debt'), 'debt loans cards payoff mortgage', t('cards and loans')], ['accounts', t('Accounts'), 'accounts net worth savings goals investments balances', t('balances, net worth and goals')],
  ['reports', t('Reports'), 'reports charts spending income where the money went', t('where the money went')], ['taxes', t('Taxes'), 'taxes tax estimate withholding refund pay stub', t('your tax estimate')],
  ['connections', t('Settings'), 'settings preferences options', ''], ['about', t('About'), 'about help guide how to', t('the guide')],
];
const DOORS: [string, string, string][] = [
  ['add', t('Add a purchase'), 'add a purchase spend bought new transaction'], ['deposit', t('Add a deposit'), 'add a deposit money in income paid'],
  ['transfer', t('Record a transfer'), 'record a transfer move between accounts'], ['scan', t('Upload a receipt'), 'upload a receipt photo picture scan read'], ['bill', t('Add a bill'), 'add a bill recurring subscription due'], ['cfo', t('Ask your CFO'), 'ask your cfo question ai claude'],
];
const has = (text: string, words: string[]) => words.every((w) => text.includes(w) || (w.length > 3 && w.endsWith('s') && text.includes(w.slice(0, -1))));

export function SearchAll() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<any[]>([]);
  const [bills, setBills] = useState<any[]>([]);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const show = () => { setQ(''); setFound([]); setAt(0); setOpen(true); };
    const key = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); show(); }
    };
    addEventListener('ledger-search', show);
    addEventListener('keydown', key);
    return () => { removeEventListener('ledger-search', show); removeEventListener('keydown', key); };
  }, []);
  useEffect(() => {
    if (!open) return;
    setTimeout(() => box.current?.focus(), 30);
    api('/api/summary').then((r: any) => setBills(Array.isArray(r?.upcoming) ? r.upcoming : [])).catch(() => setBills([]));
  }, [open]);

  const term = q.trim().toLowerCase();
  // Purchases are asked of the server a moment after typing stops.
  useEffect(() => {
    if (!open || term.length < 2) { setFound([]); return; }
    let stale = false;
    const t = setTimeout(() => {
      api(`/api/transactions?q=${encodeURIComponent(q.trim())}`).then((rows: any[]) => { if (!stale) setFound((rows || []).slice(0, 5)); }).catch(() => { if (!stale) setFound([]); });
    }, 220);
    return () => { stale = true; clearTimeout(t); };
  }, [term, open]);

  const close = () => setOpen(false);
  const hits = useMemo<Hit[]>(() => {
    if (!term) return [];
    const words = term.split(/\s+/).filter(Boolean);
    const out: Hit[] = [];
    for (const [id, title, more, hint] of PAGES) if (has(`${title} ${more}`.toLowerCase(), words)) out.push({ key: `p-${id}`, group: t('Pages'), title, note: hint && !has(title.toLowerCase(), words) ? hint : undefined, run: () => setPage(`#${id}`) });
    for (const [id, title, more] of DOORS) if (has(`${title} ${more}`.toLowerCase(), words)) out.push({ key: `d-${id}`, group: t('Do something'), title,
      run: () => (id === 'bill' ? goTo({ page: 'recurring', at: '[data-tour="add-bill"]' }) : (window as any).ledgerGo?.(id)) });
    // "bill" alone lists the bills themselves; any other word finds a bill by its name.
    const everyBill = words.every((w) => /^bills?$/.test(w));
    for (const b of bills.filter((x) => x?.name && (everyBill || has(String(x.name).toLowerCase(), words))).slice(0, 5))
      out.push({ key: `b-${b.name}-${b.amount}`, group: t('Bills'), title: b.name, note: b.amount ? cents(Math.abs(b.amount)) : undefined, run: () => setPage('#recurring') });
    for (const p of searchSettings(q).slice(0, 5)) out.push({ key: `s-${p.id}-${p.title}`, group: t('Settings'), title: p.title, note: p.why, run: () => goTo(p.go) });
    for (const x of found) out.push({ key: `t-${x.id}`, group: t('Purchases and deposits'), title: x.merchant, note: `${new Date(`${x.date}T12:00:00`).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' })} · ${x.amount > 0 ? t('{amount} in', { amount: cents(Math.abs(x.amount)) }) : cents(Math.abs(x.amount))}`,
      run: () => { try { sessionStorage.setItem('ledger-tx-q', q.trim()); } catch { /* private window */ } setPage('#transactions'); dispatchEvent(new Event('ledger-tx-q')); } });
    out.push({ key: 'g', group: t('The guide'), title: t('Search the guide for “{words}”', { words: q.trim() }), run: () => { try { sessionStorage.setItem('ledger-guide-q', q.trim()); } catch { /* private window */ } setPage('#about'); dispatchEvent(new Event('ledger-guide-q')); } });
    return out;
  }, [term, found, bills]);
  useEffect(() => { setAt(0); }, [term]);

  if (!open) return null;
  const go = (h?: Hit) => { if (!h) return; close(); h.run(); };
  let last = '';
  return (
    <Modal title={t('Search')} onClose={close}>
      <div className="search-all">
        <input ref={box} type="search" value={q} placeholder={t('A page, a setting, a shop, an amount…')} aria-label={t('Search Ledger')} autoComplete="off" enterKeyHint="search"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setAt((n) => Math.min(hits.length - 1, n + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setAt((n) => Math.max(0, n - 1)); }
            if (e.key === 'Enter') go(hits[at]);
          }} />
        {!term && <p className="sub">{t('Search your pages, settings, purchases and the guide.')}</p>}
        {term && (
          <ul className="search-all-hits">
            {hits.map((h, i) => {
              const head = h.group !== last ? <li key={`h-${h.group}`} className="search-all-group">{h.group}</li> : null;
              last = h.group;
              return [head, (
                <li key={h.key}>
                  <button type="button" className={i === at ? 'on' : ''} onMouseEnter={() => setAt(i)} onClick={() => go(h)}>
                    <span>{h.title}</span>{h.note && <small>{h.note}</small>}
                  </button>
                </li>
              )];
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}

/** The magnifier in the page header (a computer and an iPad), and "Search" above the phone's dial. */
export function SearchButton({ label }: { label?: boolean }) {
  return (
    <button type="button" className={label ? 'pmenu-search' : 'gear search-open'} aria-label={t('Search Ledger')} data-go="search-all" onClick={() => dispatchEvent(new Event('ledger-search'))}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      {label && <span>{t('Search')}</span>}
    </button>
  );
}
