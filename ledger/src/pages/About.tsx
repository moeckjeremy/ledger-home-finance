// About Ledger: what it does and how to use it, in plain words, with a form at the end for asking
// for something or reporting a problem (server/feedback.js). Opened from "About" in the side menu,
// the phone's "+" menu and the top of Settings.
//
// The page is a list of topic titles. Choosing one opens a glass pop-up (since 2026-11-18,
// in place of text unfolding under the title) that shows the topic a page at a
// time, with Back and Next, and a small example drawn from the app above the words where one helps
// (src/pages/AboutArt.tsx). The text lives in PAGES below, one entry per page.
//
// When a feature changes, change its paragraph here too: this page is the only manual there is.
import { isValidElement, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ART } from './AboutArt';
import { JUST_ADDED, UPDATES } from '../updates';
import { allNewsSeen, goToNews, unseenNews, useUnseenNews } from '../News';
import { api, useData, useGig } from '../lib';
import { GuideLink, GUIDE_IDS } from '../GuideLink';
import { t, plural, locale } from '../i18n';
import { rich } from '../guides/rich';

// Each topic: its title, and a line saying what's inside.
const ALL_SECTIONS: [id: string, title: string, inside: string][] = [
  ['what', t('What Ledger is'), t('What it does, and what it can’t do')],
  ['around', t('Finding your way around'), t('Each page in a line')],
  ['money-in', t('Getting your money in'), t('Bank connection, adding by hand, receipts, files')],
  ['forecast', t('The Ledger forecast'), t('How “left before payday” is worked out')],
  ['budgets', t('Budgets and categories'), t('Setting, organizing and planning budgets, splitting a purchase, icons')],
  ['bills', t('Bills'), t('What the Recurring page tracks')],
  ['goals', t('Savings goals and debt'), t('Saving toward something, and paying things off')],
  ['taxes', t('How the tax estimate works'), t('What it counts, and what it leaves out')],
  ['cfo', t('Ask your CFO'), t('Questions about your money in plain words')],
  ['phone', t('Putting Ledger on your phone'), t('Add it to your home screen like an app')],
  ['settings', t('Settings worth knowing'), t('Appearance, paydays, password and more')],
  ['privacy', t('Privacy and where your data lives'), t('Who can see what, and what the AI is sent')],
  ['buying', t('Buying Ledger'), t('The free trial, the one-time purchase, and what happens after')],
  ['updates', t('What’s new'), t('What has changed in Ledger, newest first')],
  ['ask', t('Ask for something or report a problem'), t('Send an idea, a problem or a question')],
];
// Inside the iPhone or Mac app there is nothing to add to a home screen, so that topic is left out there.
// The Apple Pay film shows the Ledger iPhone app's own way, so it is listed only inside that app.
const APP_PHONE = typeof window !== 'undefined' && !!(window as any).ledgerApp && !(window as any).ledgerApp.mac;
// Inside the iPhone, iPad or Mac app: the privacy topic gains a page on what the app itself keeps and sends.
const IN_APP = typeof window !== 'undefined' && !!(window as any).ledgerApp;
// "Buying Ledger" is only for the app sold through the App Store, which is the only place a trial exists.
const STORE = typeof window !== 'undefined' && !!(window as any).ledgerApp?.access;
const SECTIONS = ALL_SECTIONS.filter(([id]) => !(id === 'phone' && typeof window !== 'undefined' && (window as any).ledgerApp) && !(id === 'buying' && !STORE));

/** One topic's title, as a large button. Its letters rise in a small wave when the pointer comes onto it, and a rule draws under it. */
function Topic({ n, onOpen }: { n: number; onOpen: () => void }) {
  const [id, title, inside] = SECTIONS[n];
  // What's new carries the same dot as About in the menu until it has been read.
  const fresh = useUnseenNews().length > 0 && id === 'updates';
  return (
    <section className="about-topic" id={`about-${id}`}>
      <button className="about-title" aria-haspopup="dialog" onClick={onOpen}>
        <span className="about-num" aria-hidden="true">{String(n + 1).padStart(2, '0')}</span>
        <span className="about-words">
          <span className="about-name" aria-label={title}>
            {title.split(' ').map((word, w, all) => (
              <span key={w} className="word" aria-hidden="true">
                {[...word].map((ch, i) => <span key={i} className="ch" style={{ '--i': all.slice(0, w).join('').length + i } as React.CSSProperties}>{ch}</span>)}
                {w < all.length - 1 ? ' ' : ''}
              </span>
            ))}
          </span>
          <span className="about-inside">{inside}</span>
        </span>
        {fresh && <span className="news-dot" role="img" aria-label={t('Something new')} />}
        <span className="about-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg></span>
      </button>
    </section>
  );
}

/**
 * About, "What's new": a short "Just added" list (JUST_ADDED in src/updates.ts), and behind one button
 * the full history (UPDATES) as a single scrolling list, a day at a time, each day folded to its date
 * and count until tapped. Nobody has to page through every fix to see what is new.
 */
function WhatsNew() {
  const [all, setAll] = useState(false);
  const total = UPDATES.reduce((n, [, items]) => n + items.length, 0);
  // What was new to this device when the page opened is marked "New", before reading it marks everything seen.
  const [fresh] = useState(() => new Set(unseenNews().map(([t]) => t)));
  // Reading this page is what the dashboard's "New in Ledger" line asks for, so it stops asking.
  useEffect(() => { allNewsSeen(); }, []);
  return (
    <div className="whats-new">
      <p className="whats-new-head">{t('Just added')}</p>
      <ul className="just-added">{JUST_ADDED.map(([title, text, more]) => <li key={title} className={fresh.has(title) ? 'fresh' : undefined}>{fresh.has(title) && <span className="new-tag">{t('New')}</span>}<b>{t(title)}</b><span>{text}{more?.go && <> <button type="button" className="link" onClick={() => goToNews(more.go!)}>{t('Show me')}</button></>}</span></li>)}</ul>
      {!all ? <button className="whats-new-all" onClick={() => setAll(true)}>{t('Everything that has changed ({total})', { total })}</button> : (
        <div className="history">
          <p className="whats-new-head">{t('Everything that has changed')}</p>
          {UPDATES.map(([date, items], i) => (
            <details key={date} open={i === 0}>
              <summary>{new Date(`${date}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' })}<small>{plural(items.length, '{n} change', '{n} changes')}</small></summary>
              <ul>{items.map((x) => <li key={x}>{x}</li>)}</ul>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}

/** The pop-up: one topic, a page at a time. Arrow keys turn the page, Escape or a click outside closes it. */
function Reader({ n, pages, start = 0, onClose, onTopic }: { n: number; pages: React.ReactNode[]; start?: number; onClose: () => void; onTopic: (n: number) => void }) {
  const [id, title] = SECTIONS[n];
  const [page, setPage] = useState(start);
  useEffect(() => setPage(start), [n, start]);
  const last = pages.length - 1;
  const go = (to: number) => setPage(Math.max(0, Math.min(last, to)));
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Typing in the form at the end shouldn't turn pages.
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select')) return void (e.key === 'Escape' && onClose());
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setPage((p) => Math.min(last, p + 1));
      if (e.key === 'ArrowLeft') setPage((p) => Math.max(0, p - 1));
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [last, onClose]);
  const art = ART[id]?.[page];
  const next = n < SECTIONS.length - 1 ? SECTIONS[n + 1] : null;
  // Drawn straight under <body>: inside the page it would be pinned to the page's own glass panel, not the window.
  return createPortal(
    <div className="about-overlay" onClick={onClose}>
      <div className="about-pop" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header className="about-pop-head">
          <span className="about-num" aria-hidden="true">{String(n + 1).padStart(2, '0')}</span>
          <h2>{title}</h2>
          <button className="about-close" onClick={onClose} aria-label={t('Close')}>×</button>
        </header>
        <div className="about-page about-section" key={`${id}-${page}`}>
          {art && <figure className="about-art" aria-hidden="true">{art}<figcaption>{t('An example, with made-up figures')}</figcaption></figure>}
          {pages[page]}
        </div>
        <footer className="about-pop-foot">
          <button onClick={() => go(page - 1)} disabled={page === 0}>{t('Back')}</button>
          {pages.length > 1 && (
            <span className="about-dots" role="group" aria-label={t('Page {page} of {of}', { page: page + 1, of: pages.length })}>
              {pages.map((_, i) => <button key={i} className={i === page ? 'on' : ''} aria-label={t('Page {page}', { page: i + 1 })} aria-current={i === page} onClick={() => go(i)} />)}
            </span>
          )}
          {page < last
            ? <button className="primary" onClick={() => go(page + 1)}>{t('Next')}</button>
            : next ? <button className="primary" onClick={() => onTopic(n + 1)} title={next[1]}>{t('Next topic')}</button> : <button className="primary" onClick={onClose}>{t('Done')}</button>}
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/** The form at the foot of the page, and what this household has sent before. */
function Feedback() {
  const { data, reload } = useData('/api/feedback');
  const [kind, setKind] = useState('idea');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  if (!data) return null;
  const to = data.goesTo === 'host' ? t('the person who runs your copy of Ledger') : data.goesTo === 'you' ? t('your own list in Settings, Family requests') : t('this copy only');
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(''); setNote('');
    try {
      const r = await api('/api/feedback', { method: 'POST', body: { kind, text } });
      setText('');
      setNote(r.delivered ? t('Sent. Thank you.') : data.goesTo === 'nowhere' ? t('Saved.') : t("Saved here, but it couldn't be passed on just now. Mention it to them directly as well."));
      reload();
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };
  const earlier = data.sent.length > 0 && (
    <>
      <div className="group-head"><span>{data.goesTo === 'github' ? t('Saved on this copy earlier') : t("What you've sent")}</span></div>
      {data.goesTo === 'github' && <p className="sub">{t('These were only ever saved here and reached nobody. If one still matters, report it on GitHub.')}</p>}
      {data.sent.map((f: any) => <div key={f.id} className="row"><span className="grow wrap">{f.text}<small>{f.kind === 'problem' ? t('A problem') : f.kind === 'question' ? t('A question') : t('An idea')} · {new Date(f.at).toLocaleDateString(locale(), { month: 'short', day: 'numeric' })}{f.delivered || data.goesTo === 'github' ? '' : ` · ${t('not passed on yet')}`}</small></span></div>)}
    </>
  );
  // A copy you run yourself: there is no host to send to, so ideas and problems go to the project's page.
  if (data.goesTo === 'github' && /^https:\/\/github\.com\//.test(data.page || '')) return (
    <>
      <p className="sub first">{t("If something doesn't work, is confusing, or is missing, the place to say so is Ledger's project page on GitHub, where the person who maintains it sees every report.")}</p>
      <div className="add-actions">
        <a className="button-link strong" href={`${data.page}/new`} target="_blank" rel="noreferrer">{t('Report it on GitHub')}</a>
        <a className="link" href={data.page} target="_blank" rel="noreferrer">{t('See what others have reported')}</a>
      </div>
      <ul className="sub github-notes">
        <li>{t('You need a GitHub account, which is free.')}</li>
        <li>{rich(t('<b>What you write there is public.</b> Leave out your figures, account numbers, passwords and anything else private. A screenshot shows your figures too: crop or cover them first.'))}</li>
        <li>{t('Say what you were doing and what you expected; for a problem, name the page you were on and the version (Settings, "Updates" shows it; inside Home Assistant, the app\'s Info tab).')}</li>
        <li>{t('Nothing is sent from Ledger. The button only opens the page.')}</li>
      </ul>
      {earlier}
    </>
  );
  return (
    <>
      <p className="sub first">{t("If something doesn't work, is confusing, or is missing, say so here. It goes to {to}. Say what you were doing and what you expected; for a problem, the page you were on helps.", { to })}</p>
      <form onSubmit={send} noValidate className="about-form">
        <label className="field"><span>{t('What is it?')}</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="idea">{t("Something I'd like added or changed")}</option>
            <option value="problem">{t("Something that isn't working")}</option>
            <option value="question">{t('A question')}</option>
          </select>
        </label>
        <label className="field"><span>{t('Tell us about it')}</span>
          <textarea rows={5} maxLength={2000} value={text} onChange={(e) => { setText(e.target.value); setErr(''); }} placeholder={t('On the Budgets page, I tried to…')} />
        </label>
        <div><button type="submit" className="primary" disabled={busy || text.trim().length < 5}>{busy ? t('Sending…') : t('Send')}</button></div>
      </form>
      {err && <p className="error" role="alert">{err}</p>}
      {note && <p className="good" role="status">{note}</p>}
      <p className="sub">{t("Please don't put passwords or account numbers in here.")}</p>
      {earlier}
    </>
  );
}

/** The words of a piece of the guide, read out of its markup (examples drawn from components have none). */
function textOf(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (isValidElement(node)) return textOf((node.props as { children?: React.ReactNode }).children);
  return '';
}

/**
 * Searching the guide (2026-11-26): for someone without AI, who can't ask the CFO "can I plan next month?"
 * and would otherwise have to guess which topic holds the answer. Every page of every topic is read into
 * plain text once; typing lists the pages that contain every word typed, with the sentence it was found in,
 * and choosing one opens the guide at that page. Nothing leaves the page.
 */
function GuideSearch({ pages, onOpen, q, setQ }: { pages: Record<string, React.ReactNode[]>; onOpen: (topic: number, page: number) => void; q: string; setQ: (v: string) => void }) {
  const index = useMemo(() => SECTIONS.flatMap(([id, title], n) => (pages[id] || []).map((pg, i, all) => ({ n, title, page: i, of: all.length, text: textOf(pg).replace(/\s+/g, ' ').trim() }))).filter((x) => x.text.length > 20), [pages]);
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  // "budgets" should find "budget".
  const forms = (w: string) => (w.length > 3 && w.endsWith('s') ? [w, w.slice(0, -1)] : [w]);
  const hits = !words.length ? [] : index.map((x) => {
    const low = x.text.toLowerCase(), head = x.title.toLowerCase();
    let at = -1, score = 0;
    for (const w of words) {
      const found = forms(w).map((f) => low.indexOf(f)).filter((i) => i >= 0);
      const inTitle = forms(w).some((f) => head.includes(f));
      if (!found.length && !inTitle) return null;
      if (found.length && at < 0) at = Math.min(...found);
      score += (inTitle ? 3 : 0) + Math.min(3, forms(w).reduce((a, f) => a + low.split(f).length - 1, 0));
    }
    const from = Math.max(0, low.lastIndexOf('. ', Math.max(0, at - 1)) + 2 > at - 110 ? low.lastIndexOf('. ', Math.max(0, at - 1)) + 2 : at - 60);
    const bit = x.text.slice(at < 0 ? 0 : from, (at < 0 ? 0 : from) + 170);
    return { ...x, score, bit: `${(at < 0 ? 0 : from) > 0 && !/^[A-Z“"]/.test(bit) ? '…' : ''}${bit}${x.text.length > from + 170 ? '…' : ''}` };
  }).filter(Boolean).sort((a, b) => b!.score - a!.score).slice(0, 8) as { n: number; title: string; page: number; of: number; bit: string }[];
  const mark = (t: string) => {
    const all = words.flatMap(forms).sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!all.length) return t;
    return t.split(new RegExp(`(${all.join('|')})`, 'gi')).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
  };
  return (
    <div className="settings-search guide-search">
      <label className="settings-search-box">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input type="search" value={q} data-go="guide-search" placeholder={t('Search the guide: plan next month, refund, backup…')} aria-label={t('Search the guide')} autoComplete="off" enterKeyHint="search"
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setQ(''); if (e.key === 'Enter' && hits[0]) onOpen(hits[0].n, hits[0].page); }} />
        {q && <button type="button" className="link" aria-label={t('Clear the search')} onClick={() => setQ('')}>{t('Clear')}</button>}
      </label>
      {words.length > 0 && (
        <div className="settings-hits" role="list">
          <small>{hits.length === 0 ? t('Nothing in the guide mentions that.') : hits.length === 8 ? t('The 8 closest places') : plural(hits.length, '{n} place in the guide', '{n} places in the guide')}</small>
          {hits.map((h) => (
            <button key={`${h.n}-${h.page}`} type="button" role="listitem" className="settings-hit" onClick={() => onOpen(h.n, h.page)}>
              <span className="grow"><b>{h.title}</b>{h.of > 1 ? <em className="guide-page"> · {t('page {page} of {of}', { page: h.page + 1, of: h.of })}</em> : null}<small>{mark(h.bit)}</small></span><span aria-hidden="true">›</span>
            </button>
          ))}
          {hits.length === 0 && <p className="sub">{rich(t("Try a different word, or fewer words. If Ledger doesn't do what you're after, {ask}."), { ask: <button className="link" onClick={() => onOpen(SECTIONS.findIndex((x) => x[0] === 'ask'), 0)}>{t('ask for it')}</button> })}</p>}
        </div>
      )}
    </div>
  );
}

export default function About() {
  const gig = useGig();
  // A link such as #about/taxes opens straight to that topic.
  const [open, setOpen] = useState(() => SECTIONS.findIndex((s) => s[0] === (location.hash.split('/')[1] || '')));
  const [start, setStart] = useState(0);   // the page a topic opens on (a search result opens mid-topic)
  // Already on About: About in the menu (#about/updates while it has its dot) still opens the topic it names.
  useEffect(() => {
    const on = () => { const n = SECTIONS.findIndex((s) => s[0] === (location.hash.split('/')[1] || '')); if (location.hash.startsWith('#about/') && n >= 0) { setStart(0); setOpen(n); } };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  const [q, setQ] = useState('');
  useEffect(() => {
    const take = () => { try { const v = sessionStorage.getItem('ledger-guide-q'); if (v) { sessionStorage.removeItem('ledger-guide-q'); setQ(v); } } catch { /* private window */ } };
    take();
    addEventListener('ledger-guide-q', take);
    return () => removeEventListener('ledger-guide-q', take);
  }, []);
  const [guides, setGuides] = useState(false);   // the drawn guides stay folded behind their own row until asked for
  // Each topic's text, a page at a time. The pop-up shows one page with Back and Next.
  const PAGES: Record<string, React.ReactNode[]> = {
    'what': [
      <>
        <p>{t('Ledger keeps a household\'s money in one place. It shows what you have, what will come out of checking before your next payday, where your money goes each month against a budget, what you owe and how to pay it down, and roughly what you\'ll owe in tax.')}</p>
        <p>{rich(t('It is a private app, not a bank. <b>It can\'t move money, pay a bill or make a transfer.</b> It only reads what your bank reports and what you tell it. Its forecasts and tax figures are estimates to plan with, not promises.'))}</p>
      </>,
    ],
    'around': [
      <>
        <p>{rich(t('<b>Search.</b> The magnifier beside the month, or "Search" above the phone\'s Menu, finds a page, a setting, a purchase or a page of this guide.'))}</p>
        <ul><li>{rich(t('<b>Dashboard.</b> The day-to-day view: what\'s left before payday, what\'s in checking, this month\'s spending against your budget, a short written recap, and the bills and paychecks coming up. A row in the "Ledger forecast" card opens when you click or tap it, to change that month\'s amount or date. "Customize this page", at the foot, shows, hides and reorders the blocks and picks which figure is the large one; that arrangement is kept on each device.'))}</li><li>{rich(t('<b>Transactions.</b> Every purchase, payment and deposit. Change a category, split a purchase across categories, search, and add things by hand.'))}</li><li>{rich(t('<b>Budgets.</b> A monthly amount for each kind of spending, and how much of each you\'ve used. Categories can be put in your own order and groups, and next month can be planned before it starts.'))}</li></ul>
      </>,
      <>
        <ul><li>{rich(t('<b>Recurring.</b> The bills Ledger has noticed coming around, with when each is next due.'))}</li><li>{rich(t('<b>Debt.</b> Cards and loans, with a plan for which to pay off first and when you\'d be clear.'))}</li><li>{rich(t('<b>Accounts.</b> Every account and its balance, your net worth over time, and your savings goals. An account can be left out of the budget.'))}</li></ul>
      </>,
      <>
        <ul><li>{rich(t('<b>Reports.</b> Where a month\'s money went, in one picture, and spending over the months.'))}</li><li>{rich(t('<b>Taxes.</b> An estimate of this year\'s United States federal and state income tax. Outside the United States it can be switched off in Settings, "Tax section".'))}</li><li>{rich(t('<b>Settings.</b> SimpleFIN Sync (the bank connection), paydays, currency, appearance, password and the rest, with a search box at the top.'))}</li></ul>
      </>,
      <>
        <p>{rich(t('The round <b>+</b> button, on every page, adds a purchase or a deposit, reads a receipt or a bank screenshot, or records a transfer. The seal under the menu (the middle of the Menu on a phone) opens <b>Ask your CFO</b>. The box at the top of this guide searches all of it.'))}</p>
        <p>{rich(t('<b>Feature of the week.</b> On a computer, a small card under "Ask your CFO" names one thing in Ledger you could use and haven\'t set up yet, such as a savings goal or your paydays. It only suggests what applies to your household, with a new one each Monday. "Tell me more" opens a short description: "Show me" takes you straight there, and "Ignore" means that one is never suggested again. Once you\'ve opened it, it is put away until the next Monday. Settings, "Feature of the week" switches the whole thing off, and has "Show me another feature of the week" if you\'d like to be pointed at one right away, on a phone too.'))}</p>
      </>,
    ],
    'money-in': [
      <>
        <p>{t('There are four ways, and you can mix them.')}</p>
      </>,
      <>
        <ul><li>{rich(t('<b>Connect your bank</b> (Settings, "SimpleFIN Sync", where the box for your SimpleFIN setup token is). This uses SimpleFIN Bridge, a separate service that costs $1.50 a month or $15 a year, paid to them. Your bank password is typed on their site and never reaches Ledger. <b>It runs about a day behind:</b> SimpleFIN visits each bank roughly once every 24 hours, so a purchase made this morning may not show until tomorrow. The dashboard says when the bank\'s figures were last updated and when the next update is expected. Banks sometimes ask you to sign in again at SimpleFIN; when one does, or a bank has sent no new figures for a few days, a notice at the top of every page says so, and with Email alerts switched on Ledger emails you as well. Nothing is lost while a bank is disconnected: the missing days fill in once you reconnect it at SimpleFIN. Settings, "Synced accounts" shows each bank with a light, green when it is up to date and amber when it needs something, and when each account was last updated. If you remove a bank at SimpleFIN, its accounts stay in Ledger with everything they held, kept by hand at their last balance (an account that held nothing is removed); Settings, "Synced accounts" says which. Connect the bank again and they carry on by themselves. If you disconnect and reconnect a bank at SimpleFIN, each account carries on in the one Ledger already has, so nothing shows twice.'))}</li><li>{rich(t('<b>Add it yourself.</b> Press + and type the purchase. It counts toward your spending and your checking estimate straight away, marked "waiting for the bank". When the bank\'s own entry arrives, it takes over that line and keeps your category and note, so nothing is counted twice.'))}</li><li>{rich(t('<b>Read a receipt.</b> On a phone, press + and choose <b>Read a receipt</b>: the camera opens straight away, you photograph the receipt, and your CFO\'s owl reads it. It then says in a sentence where you shopped, what for, how much and on which account, with the details underneath for you to check and correct before anything is added. If the receipt covers more than one kind of spending (food, clothing and medicine in one trip), it sorts the items into your categories and suggests a split. Each tax on the receipt goes with the items it was charged on (alcohol and food are taxed differently from other things), as far as the receipt shows. Open "Review the items" to see every item and where it was filed, and move any of them to another category; the split follows. Or choose "Keep it as one purchase". If your bank has already listed that purchase, nothing is added twice: Ledger offers to split the one that\'s there. <b>Upload a receipt</b>, in the same menu, is for a picture you already have: an older photo of a receipt, or a screenshot of pending charges from your bank\'s app, which it reads row by row. Nothing is added until you\'ve checked it. A receipt\'s picture is kept with its purchase: choose <b>Receipt</b> on that line to see it again.'))}</li><li>{rich(t('<b>Import a file</b> (Settings, Import a file). A CSV export from your bank, for accounts the connection can\'t reach. Importing the same months twice doesn\'t double anything. If your bank offers no CSV, <b>Read a PDF or photo of a statement</b> in the same place has Claude list the statement\'s transactions for you to check before any are added.'))}</li></ul>
      </>,
      <>
        <p>{t('Without a bank connection you can still keep accounts by hand: add them with today\'s balance in the setup guide or with "Add an account by hand" on the Accounts page, and add purchases as you make them.')}</p>
        <p>{rich(t('<b>Accounts you keep yourself.</b> On the Accounts page, "Add an account by hand" makes one with today\'s balance. From then on its balance follows the purchases, deposits and transfers you enter on it. "Set balance" corrects it whenever it drifts from the real figure, and an account with nothing on it can be removed.'))}</p>
        <p>{rich(t('<b>Leaving something out.</b> If the bank posts a charge twice, or something shouldn\'t count as spending, choose "Leave out" in its "⋯" menu on the Transactions page. It stays in the list with a "left out" tag but no longer counts toward your spending, budgets or income, and "Put back" undoes it. Nothing is deleted.'))}</p>
        <p>{rich(t('<b>Fixing a mistake.</b> Anything you typed in has "Edit" in its "⋯" menu on the Transactions page, to change its name, amount, date or account. Moved to a bank or card account, it waits there for the bank\'s own entry. What the bank reported can\'t be changed, only filed, split or noted. The search box also finds an amount.'))}</p>
        <p>{rich(t('<b>Taking cash out.</b> Cash from an ATM or the counter on a connected account shows up by itself, like a purchase, usually under Other. You don\'t deduct it by hand: change its category to what the cash was for, or make a new one (the end of every category menu has "New category…").'))}</p>
        <p>{rich(t('<b>Money coming in.</b> The <b>+</b> button also has "Add a deposit", and the add form has a switch at the top: Money out or Money in. A deposit starts as "Other deposits", which counts as neither income nor spending: right for a gift, card rewards, money you moved, or anything you\'re unsure of. Pay goes under Income. A refund or a reimbursement goes under the category the spending was in, so it counts against that spending.'))}</p>
        <p>{rich(t('<b>What counts as income.</b> Only what you\'ve told Ledger is pay: deposits that match your Paydays (Settings, Income) or your side gig, deposits your bank words as payroll, and anything you file under Income yourself. Every other deposit the bank reports goes to "Other deposits", where "It\'s income" or "It\'s a refund" in its "⋯" menu refiles it with one tap. Ledger never guesses that money is income. A deposit you add on a bank account waits for the bank\'s own entry, as a purchase does, and counts toward your checking estimate in the meantime.'))}</p>
      </>,
    ],
    'forecast': [
      <>
        <p>{rich(t('<b>In checking now</b> is the bank\'s posted balance with pending and waiting purchases already taken off, so it is closer to what you can really spend than the balance alone. Transactions shows how it was worked out.'))}</p>
        <p>{rich(t('<b>Left before payday</b> starts from that figure and takes off every bill due before your next paycheck. It is the number to watch. If you have no regular payday, the tile shows the lowest point checking will reach in the next five weeks instead. With pay once a month, the forecast runs all the way to payday. Regular transfers out of checking are counted too, each marked by where it goes, such as a card, a loan, savings or investments.'))}</p>
      </>,
      <>
        <p>{rich(t('The Ledger forecast lists each bill and paycheck with the balance after it. If you know what a bill or paycheck will really be, or that it will come on a different day (a holiday, a bonus), choose <b>Change</b> on its row and set the amount or the date; it applies to that one bill or payday. A paycheck that arrives a few days early is recognized when it reaches the app, and a one-off bonus doesn\'t change what the app expects next time. If a bill is already pending at your bank, choose <b>It\'s pending at the bank</b> so it isn\'t taken off twice. Once your bank shows a bill paid, even early, it leaves the forecast until next time. Ledger looks for a payment that shares an unusual word with the bill\'s name, the same amount in its category, or, for a large bill that isn\'t a round amount, the exact amount. On Recurring, the bill then says which payment counted; if it\'s the wrong one, choose <b>That wasn\'t it</b> and the bill goes back in the forecast.'))}</p>
      </>,
      <>
        <p>{t('Paydays come from Settings, Paydays. A payday can be a paycheck from a job, Social Security or other benefits, a pension, or other regular income: all of them count as income, and only a job is ever asked for a pay stub. If the forecast looks wrong, that and the Recurring page are the first places to check.')}</p>
      </>,
    ],
    'budgets': [
      <>
        <p>{t('Each purchase is filed in a category, and each category has a monthly budget. Ledger files most things itself from the merchant\'s name. When it gets one wrong, change the category on the Transactions page; you\'ll be offered "every purchase from this shop", which also teaches it for next time.')}</p>
        <p>{rich(t('<b>Give every dollar a job</b> (Budgets page, "Choose your budgeting method" at the foot). A second way to budget that you can switch on, and off again without losing anything. Instead of a set amount per category, the money comes first: pay that has arrived shows as "To be assigned", and you hand it out to categories until that reads zero. The box beside each category is what you give it this month; a category can only spend what it has been given, what it doesn\'t spend stays in it for later months, and overspending comes off it. When a category runs over, "Move it" covers it from one with room. "Fill empty ones with my usual amounts" gives a month a quick start. Months before you switched it on keep the budgets they had, and your set amounts come back if you switch it off. "How this works" on that page walks through it with an example.'))}</p>
        <p>{rich(t('<b>A budget month that starts on your day.</b> Budgets run with the calendar unless you say otherwise. If your money works around another day, such as payday on the 20th, open <b>When your budget month starts</b> at the foot of the Budgets page (or Settings, Budget month) and choose a day from the 1st to the 28th. Your budget month then runs from that day to the day before it in the next month, and is named for the month it starts in. Budgets, what\'s spent and left, carry-over, planning ahead, reports by month, the recap and the summary email all follow it. Taxes, the bills calendar, the checking forecast and net worth stay on real dates. Changing the day cuts earlier months again, so their totals shift a little; nothing is deleted.'))}</p>
        <p>{rich(t('<b>Carry over</b> (Budgets page). Switch it on for a category and whatever is left of its budget at the end of a month is added to the next month\'s, while anything overspent comes off it. It suits things you save up for or that come in lumps: clothing, gifts, car repairs. It starts with the month you switch it on, and the row shows what was carried.'))}</p>
        <p>{rich(t('<b>Set aside</b> (Budgets page, under the tiles). Once a category carries over with money left in it, or a savings goal is linked to a checking account, a line shows what\'s in checking, how much of it is set aside, and what is free to use: "Checking · set aside · free to use". Set aside is what\'s left this month in the categories that carry over, plus what the goals linked to checking hold. A goal linked to savings is already outside checking, so it isn\'t counted. Choose the line, or its "?", for the list, largest first; several checking accounts are added together. If you\'ve set aside more than checking shows, the line turns amber and says "short by" how much: a transfer still on its way can do this. Nothing moves, and the forecast still counts the money as yours to spend; its "What this figure counts" says how much of it is set aside.'))}</p>
        <p>{rich(t('<b>Leave an account out of the budget</b> (Accounts page). For personal "fun money" accounts, a child\'s account, or anything you want to see but not count. Its balance still shows and still counts in net worth, but what is spent from it no longer counts toward your budgets, totals or the checking forecast. To count the money you set aside for it, file the transfer from your main account under a category of its own, such as "Fun money". One purchase on a left-out account can still be counted by choosing a category for it by hand. Switch it back with "Count in the budget" and everything returns to where it was.'))}</p>
        <p>{rich(t('<b>Suggested budgets</b> (Budgets page) proposes an amount for each category from what you\'ve really spent over the last few months, or from your take-home pay if it hasn\'t seen a full month yet. You see the suggestions and can change them before anything is saved.'))}</p>
      </>,
      <>
        <p>{rich(t('<b>Refunds.</b> When a shop pays you back, choose <b>It\'s a refund</b> under that line on Transactions. Ledger files it under the category of the purchase it refunds, so it comes off that spending and doesn\'t look like income.'))}</p>
        <p>{rich(t('<b>Splitting a purchase.</b> When one trip covers two things, such as groceries and clothes at the same store, choose <b>Split</b> under the purchase on Transactions, and say how much belongs in another category. "Undo split" puts it back.'))}</p>
      </>,
      <>
        <p>{rich(t('<b>Logos and icons.</b> Ledger shows a company\'s logo beside its purchases where it can find one. To set or change one, click the icon wherever you see it: beside a transaction, a bill, an account, a row in the dashboard\'s Ledger forecast or recent activity, or in a report. A category\'s icon changes the same way: click it on Budgets or the dashboard and pick another. You can take a logo from a website (type the shop\'s website address), choose a picture of your own, or pick <b>Ask Claude to draw one</b>: say what it should show, such as "a silver SUV" or "a pair of scissors", look at the preview, and keep it or ask for another. Drawn icons are simple, flat pictures, and it draws the thing itself, not a company\'s logo. Whatever you choose applies to every transaction with that name.'))}</p>
      </>,
      <>
        <p>{rich(t('<b>By paycheck</b> (top of the Budgets page, once a payday is set up in Settings, "Paydays"). For a household that plans each paycheck: switch from By month to By paycheck to see each coming paycheck, the bills it covers and what\'s left after them. A bill sits on the last paycheck before its due day; to pay one from an earlier paycheck (January\'s rent from the last December paycheck, say), choose it in the bill\'s ⋯, just this time or every time. That changes the plan only: the bill is still due on its day and your Ledger forecast doesn\'t change. A paycheck whose bills are more than its pay says how short it is. With "give every dollar a job" on, a bill planned from a paycheck in an earlier month offers to set its money aside in that month, so the later charge is already covered. Groceries and other everyday spending aren\'t taken out here; they stay on By month.'))}</p>
        <p>{rich(t('Make your own category wherever a category is chosen: every category menu ends with <b>New category…</b>, whether you\'re adding a purchase or a bill, reading a screenshot, splitting a purchase or moving several at once. The Budgets page has it too. To rename one, click its icon anywhere, or choose Organize beside it on the Budgets page; purchases keep being filed in it under the new name. <b>Planning next month.</b> "Plan next month\'s budget" at the top of the Budgets page opens the coming month before it starts. Amounts typed there begin on the 1st and stay until you change them, and this month is left alone. With "give every dollar a job" switched on, it is where you hand out next month\'s money ahead of time. To change the order, use "Move up" and "Move down" in the "⋯" menu beside a category on the Budgets page; every category menu follows it. <b>Organize</b>, beside each category, moves it between flexible spending and fixed bills or into a group of your own (Giving, Food, Kids, whatever suits you), merges it into another category so its history goes with it, hides one you no longer use without losing its past, or leaves a category out of the budget altogether: what is filed there (work expenses you are paid back for, say) counts in no budget, total or report, and the Budgets page shows what went out and what came back. Accounts and savings goals can be moved the same way, and "Customize this page" at the foot of the dashboard puts its blocks in your own order. Remove is in Organize too: anything filed in a removed category moves to Other and its history is lost, so to keep the history use Merge or Hide instead. Transfers between your own accounts and card payments are filed as Transfer and don\'t count as spending.'))}</p>
      </>,
    ],
    'bills': [
      <>
        <p>{t('The Recurring page lists bills Ledger has spotted repeating, and feeds them into the forecast. A bill whose amount changes from month to month, like water or electricity, is estimated from what you\'ve paid before, so the estimate gets better the more past payments Ledger has.')}</p>
        <p>{rich(t('<b>Giving it a head start.</b> A new Ledger only knows the payments it has seen, and a bank connection usually reaches back about three months. To hand it more, open Settings, "Import a file": upload a file of past activity from your bank\'s website, or choose <b>Read a statement</b> and upload your bank statement PDFs. Ledger picks your regular bills out of those payments and uses up to the last 13 months of them, so a year\'s worth gives it the most to go on. Anything it already has is skipped, so nothing is counted twice. {guide}'), { guide: <GuideLink id="head-start" there /> })}</p>
        <p>{rich(t('<b>Worth knowing</b>, at the top of that page, lists any bill whose price went up since last time, and adds up your once-a-year bills into the amount to put aside each month so none of them is a scramble.'))}</p>
        <p>{rich(t('<b>Bills on their own rhythm.</b> A bill you add yourself can come round every month, once a year, or every week, 2 weeks, 4 weeks, 8 weeks, 2 months, 3 months or 6 months, counted from its next due date. The forecast takes it out each time it falls due, and the monthly total counts its average share.'))}</p>
        <p>{rich(t('<b>Undo.</b> Removing a bill, a transaction you typed, a savings goal, a holding, an account you keep by hand or a category happens at once and shows "Undo" at the foot of the screen; Undo is offered for ten minutes. It puts back everything that went with it: both sides of a transfer, the parts of a split, a receipt\'s picture, and for a category the purchases that had moved to Other. Merging categories, disconnecting a bank and deleting everything can\'t be undone, so those ask first.'))}</p>
        <p>{rich(t('Use <b>Rename</b> to give a bill a name you\'d recognize ("Water" in place of the utility company\'s wording). If a bill shown there isn\'t really a bill, you can hide it.'))}</p>
        <p>{rich(t('<b>Where each dollar goes.</b> On Reports, under the picture of the month\'s money, a table shows each kind of spending as a share of that month\'s income (or of everything spent), with fixed bills and everything else subtotalled and what was left over. The last six months sit side by side (three on a phone), and a share well above or below its usual level is marked, so a month that stands out is easy to spot. It gives the figures and leaves what a share ought to be to you.'))}</p>
        <p>{rich(t('<b>Changing a bill.</b> On Recurring, a bill\'s "⋯" has <b>Change amount or date</b>, and on the calendar each bill on the chosen day has <b>Change</b>. <b>Just this time</b> is for the next one only: a water bill that came in higher, or a bill that will fall a few days off. <b>From now on</b> changes the bill itself. A moved bill is drawn on its new day and marked "Moved from", and the forecast follows.'))}</p>
        <p>{rich(t('<b>A calendar of your bills.</b> At the top of the Recurring page, switch from List to Calendar to see a month with each bill on its day and a green dot on paydays. Each day ahead also carries a small figure: your projected checking balance at the end of that day, from the bills, card payments and paychecks Ledger knows about, with the lowest day pointed out. Everyday spending isn\'t in it unless you check the box to take a usual day\'s worth off. "Test a purchase" lets you type an amount and a day and see what it would do to the days ahead; nothing is saved. And when you know an amount is going to change, a rent rise or a raise, say so ahead of time: "Its amount is changing" on a bill (Recurring) or a payday (Settings, Paydays) takes the new amount and the day it starts. Nothing changes until that day; from it on, the forecast and the calendar use the new figure. Choose a day to see what\'s due, or to add a bill on that day without leaving the calendar. The arrows look at other months.'))}</p>
        <p>{rich(t('<b>A pay link.</b> "Add a pay link" on a bill saves the web address of the page where you pay it, and "Pay it" then opens that page, so you don\'t have to hunt for it each month. Ledger never pays anything itself and holds no card details: the paying happens on the company\'s own site.'))}</p>
      </>,
    ],
    'goals': [
      <>
        <p>{rich(t('<b>Investments</b> (Accounts page). Each investment account shows how its value has changed over a month, three months, this year and a year, with any money you paid in shown beside the change. Where your bank lists what is inside the account, the holdings appear by themselves with their value and, if the bank knows it, the gain against what you paid. For an account kept by hand, or one whose bank lists nothing, choose <b>Add a holding</b> and type them in. Prices are not looked up unless you switch that on at the foot of the Investments card. Switched on, Ledger asks Yahoo Finance for the price of each ticker symbol a few times a day (only the symbols are sent) and values a holding you typed with a share count at shares times that price; a holding your bank reports keeps the bank\'s value. Switched off, a typed value is as current as you keep it.'))}</p>
        <p>{rich(t('<b>Whose is what</b> (Accounts page, right under net worth). Sharing money with someone? Choose <b>Add a person</b> there: a first name is enough, and you don\'t need to file taxes together. Then mark each account as yours, theirs or shared, in that card or from the account\'s ⋯. Once any is marked, the Accounts page shows what each person has, owes and has spent this month, and Transactions and Reports can be narrowed to one person\'s accounts or the shared ones. It is only a way of looking: budgets, the forecast and the tax estimate still cover the whole household, and everyone who signs in still sees everything.'))}</p>
        <p>{rich(t('<b>Card credits</b> (Accounts page, on a credit card). Many cards come with credits that renew each month, quarter, half-year or year, such as a dining or travel credit. "Card credits" on the card\'s row keeps track of them: add each one once with its amount, how often it renews and, if its year runs from the card\'s anniversary, the month it starts. Ledger then counts the credits on that card with the credit\'s word in their description (card payments and transfers never count), so the card shows what\'s left of each one and when it ends, which ones are used up, and this year\'s credits beside the card\'s annual fee. The annual fee is the one you type in, or else the fee charge from the bank. A credit counts once the bank posts it, not while it\'s pending. If something was counted that wasn\'t the credit, open the credit and choose "That wasn\'t it". When one ends within two weeks with money left, a line in "Needs a look" on the dashboard says so; "Don\'t remind me about this one" stops that line for that credit. Ledger keeps no list of what cards offer. It works from what you type and what the bank shows, and does the matching in your Ledger. If you use the CFO, it sees each credit\'s name and figures when it looks at your accounts.'))}</p>
        <p>{rich(t('<b>Check a statement</b> (Accounts page, on a checking, savings, card or health savings account). Type the statement\'s first and last day and the balance at each end. Ledger adds up what it has for those days and tells you whether it comes to the same. If it doesn\'t, it gives the difference and what could explain it: something entered twice, something missing, an entry dated just the other side of the line, or an amount typed the wrong way round. A check changes nothing by itself; you fix what it finds on the Transactions page and check again. The next check starts where the last one ended. It is most use on an account you keep by hand, where nothing else would catch a slip.'))}</p>
        <p>{rich(t('<b>Your home and other property.</b> Net worth counts your mortgage and car loans, so it should count what they paid for too. On the Accounts page, "Add an account by hand" has "A home, vehicle or other property": give it a name and type what it\'s worth. Update it whenever you like with "Set value". As you add it, and afterward under "How its value is kept" on its row, you choose between two ways. <b>Type it in:</b> buttons open Zillow for a home or Kelley Blue Book for a vehicle in your own browser, you can save the page where you check it, and nothing is sent anywhere. <b>Look it up each month:</b> for a home in the United States, Ledger asks RentCast, a property data service, for an estimate once a month. That needs a free key you make at RentCast (the steps are shown there) and the home\'s address, which is sent to RentCast and kept in your Ledger. Typing a value yourself switches the monthly lookup off for that property. <b>Lower it each month:</b> for a car or truck. You type what it\'s worth today and give its model year and kind (car, SUV, pickup, hybrid or electric), and Ledger lowers the value a little each month, the way a vehicle loses value: fastest in its first year, about 8% a year at one and two years old, 10% from three to six and about 13.5% from seven, a little more for an SUV and a little less for a pickup. The figures began from published studies (the Bureau of Labor Statistics and iSeeCars) and were fitted to Kelley Blue Book values looked up by hand for about thirty popular models in November 2026, and one model can differ a lot from its kind, so you also say how well yours holds its value (well, about average, poorly), which takes about a quarter off or adds about half, or you can type a rate of your own instead. It is an estimate by a rule of thumb, not a Kelley Blue Book value, and nothing is sent anywhere. Check Kelley Blue Book once or twice a year, type the new figure, and the lowering carries on from there. <b>Mileage:</b> when you read a fuel receipt, your CFO asks what the odometer says ("Not now" skips it), and the same panel has a box for it. Once two readings are a couple of months apart, Ledger works out the miles a year and adjusts the rate: about a third of a point (half for a pickup or electric) for each 1,000 miles a year above or below a typical 12,000, unless you typed a rate of your own. For a vehicle kept at a typed value the readings don\'t change the value; the latest one is shown beside the Kelley Blue Book button, which asks for it. The readings stay in your copy. The model year and kind can be filled in from the VIN if you\'d rather not type them (optional; see the privacy topic for what that sends).'))}</p>
        <p>{rich(t('<b>Months of expenses covered</b> (Accounts page). Once Ledger has a finished month of spending, a card shows how long your savings would last at your usual spending: your savings accounts, divided by the average of the last three finished months. An account set aside for taxes is left out. It is one figure, not a target.'))}</p>
        <p>{rich(t('<b>Savings goals</b> (Accounts page). Name what you\'re saving for, the amount, and a date if you have one. Link it to an account and what\'s in that account counts toward it automatically, or keep track yourself. With a date, it shows how much to put away each month. If two goals use one account, the first goal you made is filled first. A goal can also follow your tax bill: choose "What I\'ll owe in tax" and its amount comes from the Taxes page and moves with it, so you can see how much of your tax money is put away.'))}</p>
        <p>{rich(t('<b>Allowances</b> (switch it on in Settings; it then sits on the Accounts page). A notebook of what you hold for each child. Give a child a weekly allowance and Ledger adds it on its day; "Add money" is for chores and gifts, and "Record spending" for what they spend. If you like, each allowance is shared between spend, save and give, and a child can have something they are saving for. It is only a record: the money stays wherever you keep it, and no balance or total elsewhere in Ledger counts it. Nothing about it is sent to Claude.'))}</p>
        <p>{rich(t('<b>Choosing your payoff order.</b> Above your debts, "Pay off" sets the order the plan follows: smallest balance first (where every Ledger starts), highest rate first, or an order of your own, which you set with "Move up" and "Move down" in a debt\'s "⋯" menu. The list renumbers to match, and a line under the choice says what it costs or saves against smallest first. It is one choice for the whole household.'))}</p>
        <p>{rich(t('<b>Trying a different plan.</b> On the Debt page, "Try a different plan" sets smallest balance first and highest rate first side by side. Each shows the month you\'d be clear and the interest from here. Two boxes let you try another monthly extra or a one-time amount and see what each would do. It changes nothing, and it doesn\'t say which order is better: that is yours to choose.'))}</p>
        <p>{rich(t('<b>Graphs, extra payments and loan forgiveness.</b> On the Debt page, "Show graph" on a debt draws its balance heading to zero and how each year\'s payments split between principal and interest; "Your debts over time" stacks them all. A debt\'s graph has "Upload past statements": earlier statements fill in its past with the lender\'s own figures. Once a debt has three statements uploaded, Ledger knows roughly when the next one is due and reminds you on the dashboard a few days after, if it hasn\'t been uploaded; Settings, Alerts has the switch. Under a debt\'s graph, "What stands out" lists a few plain facts from its statements, such as how far it has moved in six months, the interest so far this year and whether it is rising, and how often a card was paid in full. They are worked out by Ledger itself, not written by AI, and "Ask your CFO about this debt" puts a question in the CFO\'s box if you want it talked through. "Extra you add every month" is for extra principal you pay automatically, and the row says what it saves. A federal student loan has one more line: if you work for a public school, a government or a nonprofit, the loan may be forgivable after 120 qualifying payments. Ledger does not decide whether you qualify. It points you to studentaid.gov for your count, lets you type that count to track progress, and has a switch that keeps the payoff plan from sending spare money to a loan you expect to be forgiven.'))}</p>
        <p>{rich(t('<b>Uploading statements.</b> "Upload debt" on the Debt page takes one statement or several at once, as PDFs or photos. Claude reads each one\'s closing balance, payment, interest, minimum and rate (and says so if a promotional rate is about to end), and you choose which account each belongs to. Then you decide what to keep: a point on that debt\'s graph, its rate and payment from the newest statement, and, only if you check it, the transactions listed. The files are sent to Claude to be read; Ledger doesn\'t keep them.'))}</p>
        <p>{rich(t('<b>Paying in parts.</b> Each debt shows what has gone toward it so far this month, however many payments that came in, against its usual payment: how much is still to go, or how much you are ahead. On a card, <b>Record a payment</b> opens a short form for a payment you have just made, of any amount: it leaves your checking forecast at once and counts toward the month, and the bank\'s own entry takes its place when it arrives. A mortgage is left out, because its payment includes escrow.'))}</p>
        <p>{rich(t('<b>Debt.</b> Enter each card\'s interest rate and minimum payment on the Debt page. Ledger then shows the order to pay them off, what you can put toward debt each month beyond the minimums, and when you\'d be clear. A card you clear every month isn\'t really a debt: check "I pay this card in full every month" on its row and it leaves the payoff order and the debt-free date.'))}</p>
      </>,
    ],
    'taxes': [
      <>
        <p>{rich(t('<b>Your state comes first.</b> Ledger assumes no state. The first time you open Taxes it shows a map of the United States: tap your state (or choose it from the list) and the estimate appears. You can change it later under "Your household". If you live outside the United States, the tax section has nothing useful to say: switch it off on that first screen or in Settings, "Tax section", and it leaves the menu.'))}</p>
        <p>{rich(t('The Taxes page estimates this year\'s <b>federal and state</b> income tax. Your state is the one you chose on the map, and can be changed under "Your household". Arkansas, where Ledger began, is worked out in detail. Every other state uses a simpler table of its rates, standard deduction and personal exemptions, so treat that figure as rough; states with no income tax show federal only. It is an estimate for planning, not tax advice and not a tax return.'))}</p>
      </>,
      <>
        <p>{rich(t('<b>What it works from:</b> how you file (married filing jointly or separately, single, or head of household), each person\'s pay for the year and pre-tax deductions such as retirement and health premiums, and any deductions you list. Under <b>More about your household</b> on that page you can add whatever else applies, and each one changes the estimate: your ages, each child\'s or dependent\'s birth year, other jobs held this year, Social Security, pensions and retirement withdrawals, unemployment pay, interest and investment income, rental profit, student loan interest, child care, college tuition, mortgage interest, property taxes, giving, medical bills, and insurance bought on the Marketplace. Leave blank anything that doesn\'t apply.'))}</p>
      </>,
      <>
        <p>{rich(t('<b>Credits it works out for you:</b> the child tax credit ($2,200 under 17) and the $500 credit for older children and other dependents, the earned income credit for lower incomes, the child care credit, the college credit, and the larger deductions from age 65. "How the federal figure adds up" under the estimate lists each one.'))}</p>
        <p>{rich(t('<b>Changed jobs this year, or have two?</b> Add the last pay stub from each job, one after the other, choosing "Another job this year" for the second. Ledger keeps one stub per job and adds them together. Without stubs, put the main job\'s pay for this calendar year in the salary box and each other job under "Other jobs this year".'))}</p>
      </>,
      <>
        <p>{rich(t('<b>How a side gig pays.</b> In Settings, Side gig, each gig has "how it pays", which tells the forecast what to expect. <b>It varies</b>: the average of recent deposits. <b>About the same each time</b>: you say roughly what a week or a month brings in. <b>By booked sessions</b>: Ledger reads your booking calendar and works out pay at your rate, by the hour or per session, paid on the day, weekly or monthly; good for tutoring, lessons and anything by appointment. <b>By the job</b>: you type each job in with what you expect and when; good for a handyman, a contractor or freelance projects.'))}</p>
        <p>{rich(t('Three things keep that forecast honest. Past your last booked session, and in any week with no job typed in, Ledger uses an estimate (your rough figure, or the average of recent deposits) and labels it as one, so the forecast doesn\'t show you earning nothing. A job whose pay day has gone by moves to <b>Owed to you</b> and stays there until you say it was paid, is still coming, or is written off; the dashboard mentions it. And when a deposit close to a job\'s amount arrives, Ledger checks that job off only if it is the one job it could be; otherwise it asks you which. The calendar is read, never changed, and Ledger keeps the times of events, not who they are with.'))}</p>
        <p>{rich(t('<b>More than one side gig.</b> In Settings, Side gig, "Add another side gig" keeps a second or third kind of side income apart, each with its own name and deposits, and says whose it is. Income that never reaches the bank (cash, tips) can be typed in as a yearly figure for each.'))}</p>
        <p>{rich(t('<b>Paying during the year.</b> If nobody withholds tax from your income, the IRS expects it in four payments (April 15, June 15, September 15 and January 15). "Paying it" on the Taxes page shows about how much each should be.'))}</p>
      </>,
      <>
        <p>{rich(t('<b>Not sure whether something counts?</b> Each row of "Purchases that might count" has "Not sure". Say what the purchase was for, then choose. "Ask your CFO" puts a question in the CFO\'s box about how that rule works. "Ask your tax preparer" sets the purchase aside under "Questions for your tax preparer"; and opens an email to them straight away, written by Ledger and covering everything you\'ve set aside, for you to read and add to (exactly what was bought, say). Their email address is asked for once. Send it from Ledger (it goes from your own email, the one set up for the summary email, so their reply comes to you, and it can carry the receipts) or open it in your own email app. Nothing is sent until you press Send. When the answer comes, press Yes or No on each one.'))}</p>
        <p>{rich(t('<b>Documents for your tax preparer (off unless you turn it on).</b> Under "Tax pack", Ledger can keep your tax forms and year-end statements, such as a W-2, a Form 1098 or a lender\'s statement, and print them with the tax pack so the hand-over is one printout. These papers carry Social Security and account numbers, so it stays off until you switch it on. Switched on, they are kept in your Ledger\'s own database and its backups on the server your Ledger runs on; they are never sent to Claude or anyone else and never emailed, and they appear only in the version you download "with the documents". Switching it off removes them.'))}</p>
        <p>{rich(t('<b>Receipts for what you claim.</b> Any purchase can have a picture of its receipt kept with it: "Add a receipt" on the purchase in Transactions, on a row of "Purchases that might count", or in the tax pack\'s list of claimed purchases that have none. The tax pack shows how many of your claimed purchases have one, and "Download it with the receipts" prints each receipt on a page of its own after the summary. Your preparer usually only needs the totals; the receipts are your proof if the tax office ever asks. The emailed tax pack leaves the pictures out, because they would make it too large to send.'))}</p>
        <p>{rich(t('<b>Questions for your tax preparer.</b> Under "Tax pack" you can write any question or note you want to remember for them. Each is printed near the front of the tax pack PDF until you remove it, together with any purchases you set aside with "Ask your tax preparer" and haven\'t had an answer on.'))}</p>
        <p>{rich(t('<b>The tax pack.</b> At the foot of the Taxes page, one PDF gathers what a tax preparer would ask for: your household, wages, side income, every purchase you claimed, other deductions, tax already paid and Ledger\'s estimate. Download it, or email it to yourself or your preparer. In January, after the year ends, Ledger emails you a copy by itself.'))}</p>
        <p>{rich(t('<b>Purchases that might count.</b> On the Taxes page, Ledger lists this year\'s purchases whose shop name suggests a tax break: classroom supplies if there\'s a teacher in the house, gear and software if there\'s a side gig, child care if there are children, and giving, medical bills and property tax for everyone. It goes by the name alone and can\'t see what was bought, so each is only a maybe. Say Yes or No, and check the box to give the same answer for every purchase from that shop. A yes on a classroom or side-gig purchase claims it; a yes on the others adds to a total, and "Use" puts that total into the estimate. Nothing changes until you answer, and a tax preparer is the one to ask whether something really counts.'))}</p>
        <p>{rich(t('<b>Finding your way around the Taxes page.</b> If anything is waiting on you (a pay stub that\'s due, purchases to say yes or no to, a question for your tax preparer), "Needs your attention" lists it first, and each line takes you to it. Then two figures: what you can expect back, or what is left for you to pay, and the next payment due with its date. "Where you stand" says the same in a sentence and sets out the year\'s tax, what has been paid in so far out of your paychecks (with the date of the newest pay stub it is counted from), what is still to come out of this year\'s remaining paychecks, and what is left; when something is left, a bar shows the three parts. "Withholding and payments" under it is where the tax taken out of your pay and any payments you\'ve made are typed. Everything else is folded under three headings, each row showing a one-line summary until you open it: what the estimate is built from, ways to lower it, and what you need at tax time. Ledger remembers which rows you leave open on each device.'))}</p>
        <p>{rich(t('<b>Making a payment.</b> Ledger can\'t pay tax for you, but "Pay the IRS (Direct Pay)" and "Pay Arkansas (ATAP)", beside the next payment and under "Paying it", open the government\'s own sites and say what to choose there. Afterward, type what you paid under "estimated payments made" so it counts.'))}</p>
        <p>{rich(t('<b>Where the figures come from.</b> "Where do I find these figures?" on the Taxes page opens a list of every figure it asks for with the form and the line or box to read: pay stubs and W-2s for pay and tax withheld, last year\'s Form 1040 (or the Form 8879 you signed) for last year\'s total tax, Forms 1098, 1098-E and 1098-T for mortgage interest, student loan interest and tuition, and so on.'))}</p>
        <p>{rich(t('<b>Fill in from a pay stub.</b> Under "Pay stubs". Upload a recent stub as a PDF, photo or screenshot. Ledger reads this check\'s and the year-to-date figures, shows them for you to correct, and works out the full year. The section opens with a ring of twelve months, with a band for each adult: blue where a pay stub covers the month, amber when this month\'s is due, red when a month has gone by with nothing entered, and faint when it isn\'t time yet. Choose a month to see who is in and to upload or type a stub for it, or to mark it "No pay this month". One stub covers every month back to when the job began, so the newest stub from each job is enough. Once every earner has a stub in, it can tell you whether you\'re likely to owe or get a refund. If someone with wages has no stub in for the year, theirs is more than four months old, a regular paycheck has changed in amount since it was added, or it\'s the end of the year and their last stub isn\'t in, the dashboard shows a reminder with a button that takes you straight to the form (give each adult\'s first name in "Your household" and it says whose it means), and the summary email mentions it about once a month. If you\'d rather not be reminded, switch off "Remind us to add pay stubs" in Settings, Alerts; that turns it off for the whole household.'))}</p>
      </>,
      <>
        {gig.on ? <p>{rich(t('<b>{name}, your side income.</b> Nobody takes tax out of it, so the page shows the extra tax it adds, including self-employment tax, and what share of each payment to set aside. Purchases you claim as its business expenses lower that tax. If you name a savings account for tax money, the page compares what\'s in it with what you owe so far.', { name: gig.name }))}</p> : <p>{rich(t('<b>Side income.</b> If someone earns money with no tax taken out (tutoring, deliveries, freelance work), switch on a side gig in Settings. The page then shows the extra tax it adds, including self-employment tax, and what share of each payment to set aside.'))}</p>}
      </>,
      <>
        <p>{rich(t('<b>Claiming purchases.</b> On Transactions, a purchase can be claimed as a business expense for a side gig, or as a classroom expense if a K-12 teacher lives in the household. Claimed purchases add up on the Taxes page by themselves. With more than one side gig, choose which gig a purchase is for; each gig\'s claims come off that gig. A claimed purchase\'s ⋯ also has <b>Kind of cost</b>: Equipment, Meals, Supplies, Fees and dues or Other. Work meals are often only partly deductible: set the share in the % box, and ask a tax preparer.'))}</p>
        <p>{rich(t('<b>Miles and the expense report.</b> "Log miles" in the + menu (shown while a side gig is set up) keeps the miles you drive for a gig: the date, the miles (a round trip doubles them) and what for. Miles are not spending and touch no budget. On the Taxes page, <b>Expense report</b> shows each gig\'s claimed purchases by kind and its miles, and makes a PDF of them with the receipt pictures kept, or a spreadsheet, for the year you choose. Type the year\'s IRS mileage rate there to see a figure for the miles; it might count toward your deductions, so ask a tax preparer. The miles enter your tax estimate only if you check "Include miles in my tax estimate". The report is made only when you ask for it and is sent nowhere.'))}</p>
      </>,
      <>
        <p>{rich(t('<b>What it leaves out.</b> For states other than Arkansas: city, county and school district income taxes, the state\'s own credits and subtractions, how it treats pensions and retirement withdrawals (counted in full; Social Security is not counted), deductions that shrink as income rises, and a head of household\'s own brackets. For everyone: a business with employees or stock; selling a home; early-withdrawal penalties; and the less common credits. For Arkansas it doesn\'t use the state\'s low-income tables, its child care credit or its small credit for incomes under about $27,600, so a low Arkansas figure may really be lower still. Child support received isn\'t taxed and isn\'t counted. If something large in your year isn\'t on the page, treat the figure as a starting point and ask whoever prepares your return.'))}</p>
      </>,
    ],
    'cfo': [
      <>
        <p>{t('The seal under the menu opens a panel where you can ask about your money in plain words: "How much is left before payday?", "What did we spend on eating out last month?", "Which bills are due in the next two weeks?". It looks the answer up in your own figures. You can ask it about Ledger itself too: "Can I plan next month\'s budget?", "How do I leave a card out of my budget?", "What can Ledger do that I haven\'t found?". It answers with the page and the button.')}</p>
        <p>{rich(t('It can also suggest a few changes when you ask: moving a shop\'s purchases or one single transaction to another category, making a new category, setting a budget, renaming a bill, or adding a recurring bill. So "file that reimbursement check under a new Classroom category" works, and so does "add a $65 a year bill renewing March 7". When an answer tells you where to go, a <b>Show me</b> button under it opens that page and rings the control to press. Each suggestion appears with Confirm and Cancel, and nothing changes until you tap Confirm. It can\'t move money, and it sees nothing outside this app. Closing the panel leaves you on the page you were on, and the conversation is kept while the app stays open.'))}</p>
        <p>{rich(t('<b>Catching up with your bank.</b> The bank connection can run a day behind. To catch Ledger up sooner, press the paperclip beside the question box (or the last example on the CFO\'s opening screen) and choose a screenshot of your bank\'s recent or pending activity, or the bank\'s CSV export. A screenshot is read by Claude and its rows come back to tick, each with a category you can change; a CSV is read by Ledger itself and anything already there is skipped. Nothing is added until you press the button. On a connected account what is added waits for the bank, and the bank\'s own entry takes it over when it arrives, so nothing is counted twice.'))}</p>
      </>,
      <>
        <p>{rich(t('<b>What it won\'t do.</b> The CFO is Claude, an AI, and nobody checks its answers before you read them. So it explains your figures and how rules work in general, but it won\'t tell you whether to claim or deduct something on your own taxes, or which investments to buy or sell. Those are questions for whoever prepares your taxes or a licensed adviser.'))}</p>
        <p>{rich(t('<b>Looking a rule up.</b> When you ask how a tax or Social Security rule works, the CFO can search and read the official sites (the IRS, Arkansas\'s revenue office and Social Security, and nowhere else) and tell you what the page says, with a link under the answer. Only your question\'s subject is searched for; nothing about your household is sent to those sites. Open the link before relying on a figure: pages are sometimes for an earlier year.'))}</p>
        <p>{t('It will still give you every figure that helps you ask them, and the tax pack at the foot of the Taxes page gathers what a preparer would want.')}</p>
      </>,
    ],
    'phone': [
      <>
        <p>{t('Ledger works in a phone\'s browser, and you can put it on your home screen so it opens like an app, full screen with its own icon.')}</p>
        <ul><li>{rich(t('<b>iPhone or iPad.</b> Open Ledger in <b>Safari</b>, tap the Share button (the square with an arrow), scroll down and choose <b>Add to Home Screen</b>, then Add.'))}</li><li>{rich(t('<b>Android.</b> Open Ledger in <b>Chrome</b>, tap the three dots at the top right, and choose <b>Add to Home screen</b> or <b>Install app</b>.'))}</li></ul>
        <p>{rich(t('<b>Updates arrive by themselves.</b> When Ledger is improved, an open copy refreshes itself at a quiet moment, on the computer and on the phone; there is nothing to install.'))}</p>
        <p>{rich(t('You\'ll sign in once on the phone; it then stays signed in for about three months. On the phone, the <b>Menu</b> button at the bottom left opens every page, Settings, About and Ask your CFO; the + button beside it adds things. Pages are pared down on a phone: tap a transaction, or the <b>⋯</b> on a bill, account or budget, for a list of everything you can do with it; the Dashboard starts with your Ledger forecast and recent activity, with the rest behind <b>Show more</b>; and Taxes shows the estimate first, with each other section opening from its title.'))}</p>
      </>,
    ],
    'settings': [
      <>
        <ul><li>{rich(t('<b>Holidays you choose.</b> In Settings, under Look, "Holiday and Season Themes" has <b>Show these holidays</b>: check the ones your household keeps, and around each one Ledger shows its scene with a short greeting at the foot of the side menu on a computer. A new Ledger starts with none checked. The choice is for the whole household; the switch for the greeting and fireworks beside it is for this device.'))}</li>{APP_PHONE && <li>{rich(t('<b>Asking Siri.</b> In the iPhone and iPad app you can say "Hey Siri" and then: "What\'s left before payday in Ledger", "What\'s in checking in Ledger", "What bills are due in Ledger", "What\'s left in a budget in Ledger", "Add a purchase in Ledger" or "Scan a receipt in Ledger". Each one ends with "in Ledger". The list is also in Settings, under "Apple Pay and Siri". Adding a purchase needs "Apple Pay and Siri" turned on.'))}</li>}<li>{rich(t('<b>Apple Pay purchases as they happen</b> (on a Ledger you run yourself). An iPhone can report each purchase the moment you tap to pay with Apple Pay, through a Shortcuts automation. Apple Pay used inside an app or on a website doesn\'t report itself. With the Ledger app on the phone, Settings, "Apple Pay and Siri" has "Turn this on" (the first time on an iPhone, a card says the Shortcuts automation comes first, with the film and a button that opens Shortcuts) and the steps: a Wallet automation with the action Record a Purchase, its three boxes filled from the payment. The same switch lets you say "Hey Siri, add a purchase in Ledger." The app keeps a purchase made away from home and sends it once Ledger is in reach. Without the app, the same section gives a key and an address for the automation to send to. The purchase shows at once and the bank\'s own entry takes it over later. Wallet sends a card\'s name, never its last four digits. If two cards in the household have the same name in Wallet, the app asks "Which card is this?" the first time and remembers the answer on that phone. "Apple Pay and Siri" lists the cards it knows, each with Forget. Some banks leave out a purchase\'s amount, or every detail. Once one whole purchase has come through, Ledger keeps any such purchase and asks you for the amount, and the shop if that\'s missing too. If you already typed that purchase in yourself, it is shown there; choose it and the question goes away. On a card your bank connection updates, "Ignore, my bank will add it" ends the question too, and the purchase comes in with the next bank update. If the automation runs twice for one tap, the purchase is kept once. Inside the app, an amber dot on the menu means something needs fixing, such as a purchase waiting for its amount, a bank to sign in to again, or checking that may run low. Checking that may run low clears from the dot once you\'ve looked with "Show me", and returns only if the low day changes. Settings opens with a line naming it and a link straight to it. Both go away once it\'s dealt with.'))}</li><li>{rich(t('<b>Where things are in Settings.</b> Settings is in groups: Banks and accounts, Income, Budget and features, Notifications, Look, AI, your apps and devices, Sign-in and security, and Your data. Sections that are simply on or off, such as Alerts and Allowances, have their switch right on the row.'))}</li><li>{rich(t('<b>Your team as the look.</b> In Settings, Appearance, "Team Themes": find a college or professional team by name, or upload a logo. Ledger takes the colors from the logo, lays it large and soft behind the page, and on a computer stands it at the foot of the side menu and writes the team\'s name across the top of the dashboard, in a lettering you choose. On a phone the + button wears the logo and the opening screen shows it, and the confetti for good news is in the team\'s colors. Where a team has two logos (a monogram and a mascot, say), the first keeps the small spots and the second is the large faint one, and the Logos fold there can flip the two or use the first everywhere. Once a team is chosen the section shows the team with "Change team", and its adjustments sit in three folds: Logos, Colors and Name. It follows your Light or dark choice, remembers your last few teams so you can switch with a tap, and can show the big logo as a pale outline. For a school the list doesn\'t have, give its website and Ledger reads the name, logo and colors from it; or upload a logo, which has a plain or shaded box removed, and type its name (or have the AI read it). Two color pickers correct the colors by hand. Each device chooses its own.'))}</li><li>{rich(t('<b>Finding a setting.</b> The box at the top of Settings takes your own word for a thing ("bank", "dark", "backup") and shows where it is changed. Under it, the sections you open most on this device stay one tap away; "Forget these" clears that list, which never leaves your device.'))}</li><li>{rich(t('<b>Appearance.</b> The backdrop (holiday scenes that change through the year, a plain colorway, your own colors, or a photo of your own), light or dark, and <b>Display size</b> if everything looks too small or too large on your screen. These are remembered on each device separately. A photo you choose stays on that device and is never sent to Ledger\'s server; Ledger picks light or dark text and an accent color to suit it, and you can dim or blur it.'))}</li><li>{rich(t('<b>Paydays.</b> When each paycheck arrives and how much it is. You can upload your employer\'s pay calendar and Ledger will read the dates.'))}</li><li>{rich(t('<b>Side gig.</b> Income with no tax taken out.'))}</li></ul>
      </>,
      <>
        <ul><li>{rich(t('<b>Signing in.</b> If your copy has a web address, you first confirm who you are there with Google or a code sent to your email. You chose at the start whether that is enough by itself or whether Ledger also asks for a password of its own; Settings, Password changes that either way ("Skip the password after signing in at the web address", or add a password if you have none).'))}</li><li>{rich(t('<b>Password.</b> Change it here; changing it signs out your other devices, and you can sign other devices out without changing it. <b>A sign-in for each person:</b> under "People who can sign in" the first person can give another adult a password of their own. Everyone sees the same Ledger; each can change their own password without knowing the other\'s, and one person\'s sign-in can be taken away without touching anyone else\'s. If your copy opens with the sign-in at its web address and has no Ledger password, adding one gives you a spare key. If you forget your password, or that sign-in ever can\'t be confirmed, choose "Forgot your password?" (or "Can\'t get in?") on the sign-in screen, then "Email me a reset code": a one-time code arrives at the email address your Ledger was set up with, usually within a couple of minutes, and you choose a new password. On a secure web address you can also add Face ID, Touch ID or a fingerprint under Passkeys. A passkey signs in only the person who added it, and each person sees only their own. The first sign-in sees everyone\'s and can remove any.'))}</li>
          <li>{rich(t('<b>Currency.</b> The money your household uses: US dollars unless you choose another. It changes how every amount is written, and nothing is converted.'))}</li>
          <li>{rich(t("<b>Language.</b> In Settings, under Look, <b>Language</b> sets English, Spanish or French (beta) for this device; until you choose, Ledger follows the device's language. Your categories, shops and notes stay as you typed them, and emails and PDFs stay in English. On an iPhone or iPad you can also choose it in the Settings app, under Ledger."))}</li>
          {APP_PHONE && <li>{rich(t("<b>The Home Screen widget.</b> The larger widget shows what's left before payday, what's in checking, and under it the bills still due before payday as one total. It needs a payday set; on payday itself it shows what's in checking."))}</li>}
          <li>{rich(t('<b>Summary email.</b> A short summary of totals on the days and hour you choose, to whichever addresses you list. It\'s sent from a Gmail account of yours with an app password, which Google makes for Ledger alone; Settings, Summary email has the five steps and buttons that open the right Google pages. Alerts are sent the same way, so set this up first.'))}</li>
          <li>{rich(t('<b>Email alerts.</b> A short email when checking is forecast to run low before payday, a bill comes out tomorrow, a category goes over budget, or a bank\'s connection drops and needs signing in to again.'))}</li>
          <li>{rich(t('<b>What Ledger has learned.</b> The rules it has picked up for filing purchases and claiming them for tax, each with Remove.'))}</li>
          <li>{rich(t('<b>Updating Ledger.</b> How you update depends on where your copy runs. <b>Installed with Docker on your own computer:</b> the dashboard says when a newer version is out, and Settings, "Updates" shows the version you are running and the two lines to paste, at any time; your data is kept. <b>Inside Home Assistant:</b> updates appear with your other app updates under Home Assistant\'s Settings, Apps (called Add-ons on older versions). <b>A copy someone else runs for you:</b> they update it, and an open page refreshes itself. About, "What\'s new" lists what each update changed.'))}</li>
          <li>{rich(t('<b>Download your data.</b> Every transaction as a spreadsheet file. It is a record, not a full backup: inside Home Assistant, Ledger is included in Home Assistant\'s own backups, and Settings says how to keep those somewhere safe.'))}</li>
          <li>{rich(t('<b>Your whole Ledger as one file.</b> In the same section, "Download my whole Ledger" saves everything you\'ve entered as one file: a full backup, or the way to move your Ledger to another home. The file is locked with a password you choose, unless you pick "Leave it unlocked". Your sign-ins are never in it, and the bank connection and saved keys go in only if you check the box, and only into a locked file. "Bring in a Ledger", the section after it, replaces what\'s here with such a file once you type the words to confirm. Who can sign in stays as it is. What was here is set aside first, and "Undo the last bring-in" puts it back. A file from a different Ledger never brings its bank connection: connect your bank afresh, and disconnect the old Ledger so two copies don\'t both update. Its saved keys, passwords and email address don\'t come in either; this Ledger keeps its own. If it used another AI, AI is paused until you choose again in Settings, AI and logos. A Ledger kept inside the iPhone, iPad or Mac app uses Backups there instead.'))}</li><li>{rich(t('<b>Delete everything.</b> On a copy someone set up for you, this wipes all of it for good, without asking anyone: accounts, transactions, budgets, receipts, the bank connection and every sign-in. You type the words "delete everything" (and your password, if you have one) so it can\'t happen by a slip. The person who runs the server is told only that your copy is now empty; its nightly backups drop the last trace within about a month. Download your transactions first if you want to keep them.'))}</li><li>{rich(t('<b>The setup guide.</b> "Open the setup guide" walks through your household, accounts, paydays and budgets again, step by step. "Take the tour" (here and at the top of About) shows you round the app: it lights up one thing at a time, the menu, the + button, each page, and says what it is for. It takes about two minutes, changes nothing, and runs once by itself when a new household finishes setting up.'))}</li></ul>
      </>,
    ],
    'privacy': [
      <>
        <p>{rich(t('<b>Your copy is yours.</b> Each household has its own copy of Ledger with its own sign-in and its own data, kept apart from every other household\'s. It lives on the home server of the person who set it up for you, who looks after it and its backups. It is not on a company\'s servers.'))}</p>
        <p>{rich(t('<b>What the person who hosts it can see.</b> When your copy was last opened and on which days, whether setup was finished, whether a bank is connected, how many devices are signed in, what its AI has cost, and how many times the CFO looked up a tax rule. Ledger never shows them what is in it: not your balances, purchases, budgets or what you ask the CFO. As with any service, whoever runs the server could in principle open its files, so use a copy only if you trust them with that.'))}</p>
        <p>{rich(t('<b>Problem notes.</b> When something goes wrong, Ledger keeps a short note on this Ledger (Settings, Your data), with figures, email addresses and quoted names blanked out. It\'s never sent. You can copy it for a report or clear it.'))}</p>
        <p>{rich(t('<b>Your bank password never reaches Ledger.</b> The bank connection is read-only and goes through SimpleFIN.'))}</p>
      </>,
      <>
        <p>{rich(t('<b>Home Assistant sensors</b> (only where Ledger runs inside Home Assistant, and off unless you switch them on in Settings): each sensor you choose is written to your own Home Assistant so automations there can use it. Three say only yes or no, one is a number of days, and two are figures from your finances. Everyone who uses that Home Assistant can see them, and it keeps their history.'))}</p>
        <p>{rich(t('<b>The AI features</b> (the written recap, Ask your CFO, reading screenshots, statements, pay stubs and pay calendars, suggesting categories from shop names, budget and tax suggestions, finding shop logos and drawing icons) send what they need to Claude, made by Anthropic, to get an answer: for example your month\'s figures for the recap, or the picture you chose to upload. Ledger doesn\'t keep a statement, pay stub or screenshot once it\'s read. It keeps only a receipt\'s picture or a tax document you attach. What the AI service does with what it\'s sent is set by its own terms. If you\'d rather not use them, they can be switched off in Settings, and the rest of the app works without them. If you run Ledger inside Home Assistant you can choose the AI already set up there instead (Settings, "AI and logos"): the recap, category suggestions and a basic CFO then go to that AI, whichever it is, and nothing goes to Anthropic unless you also save a key for the extras. Wherever Ledger runs, you can also use another AI service with a key of your own (Settings, "AI and logos", "Use a different AI"): Grok, ChatGPT, Gemini, Mistral, OpenRouter, or a model on your own computer through a program like Ollama or LM Studio (not when someone else hosts your Ledger). The same basics go to it, under that service\'s own terms and billed by it. Ledger was built and tested with Claude and works best that way; the extras still need an Anthropic key.'))}</p>
        <p>{rich(t('<b>Seeing what was sent.</b> Settings, "AI and logos" has <b>What has been sent</b>: a plain line for each request ("12 shop names", "a pay stub you uploaded") with the time. It is a description, not a copy, and only your copy of Ledger can see it. Beside it, <b>Categories kept away</b> lets you check categories whose purchases, bills and the shops filed in them are then left out of everything sent to an AI. Month totals still include them. A receipt or statement you choose to upload is sent whole.'))}</p>
        <p>{rich(t('<b>Names are hidden.</b> Whenever the AI is used, Ledger swaps your household\'s names for plain labels in what the recap and Ask your CFO are sent: the adults, employers, side gigs, accounts and banks become "Adult 1", "Employer 1", "Checking account 2", "Bank 1". Your own names are put back in the answer before you read it. Amounts and dates still go, and so do the names of shops and bills. There is no switch for it: it is always done. Settings, under AI, shows the list of what is swapped. A receipt, statement or pay stub you upload is sent as it is, so a name printed on it is not hidden.'))}</p>
        <p>{rich(t('<b>Your language.</b> With Spanish or French chosen on a device, Ask your CFO is also told to answer in that language. What Ledger itself writes to the AI stays in English; your own words, such as questions and the names of bills and shops, go as you typed them.'))}</p>
        <p>{rich(t('<b>Who pays for the AI.</b> On most copies the person who set Ledger up for you includes it, up to a small amount each month. If yours doesn\'t, or you\'d like no monthly limit, you can add your own Anthropic key: Settings, "AI and logos" lists the steps, and Ledger checks the key before saving it. You then pay Anthropic directly for what you use, usually well under a dollar a month for a household.'))}</p>
        <p>{rich(t('<b>A home\'s value</b>, if you set it to be looked up each month, sends that home\'s address and your own RentCast key to RentCast once a month. A property kept by hand sends nothing, and Ledger never asks for its address.'))}</p>
        <p>{rich(t('<b>A vehicle\'s VIN</b>, only if you press "Fill these in from the VIN" when setting up a vehicle: the VIN you type goes to the U.S. government\'s vehicle safety agency (NHTSA), whose free decoder returns the year, make, model and type. Ledger doesn\'t keep the VIN.'))}</p>
        <p>{rich(t('<b>Investment prices</b>, if you switch them on, are asked of Yahoo Finance by ticker symbol only: never your share counts or values.'))}</p>
        <p>{rich(t('<b>A team\'s logo.</b> If you choose a team as the look, Ledger finds it in a list of college and professional teams its server keeps (downloaded from ESPN\'s public team lists about once a week), so the name you type goes no further than your Ledger. The logos shown, and the one you choose, are fetched by your Ledger\'s server from that sports site\'s picture server, which never sees your own device; a team the list doesn\'t have is looked up at TheSportsDB. The logo is then kept in this browser only, with the last few teams you chose. If you give the team\'s own website instead, your Ledger\'s server reads that one page for its name, logo and colors. A logo you upload yourself is sent nowhere, unless you press "Read it from the logo", which sends that picture to your AI to read the name on it.'))}</p>
        <p>{rich(t('<b>Company logos</b> are fetched by the company\'s web address only, never with anything about your purchases. For cleaner ones, Settings, "AI and logos", "Sharper logos" takes a free Logo.dev key of your own; the same web address then goes to Logo.dev with your key. {link}.'), { link: <a href="https://logo.dev" target="_blank" rel="noreferrer">{t('Logos provided by Logo.dev')}</a> })}</p>
        <p>{rich(t('<b>Checking for a newer version.</b> If you run Ledger yourself with Docker, it looks at its public project page on GitHub once a day for a newer version, and tells you on the dashboard when there is one. Nothing about your household is sent. Settings, "Updates" switches it off. A copy hosted for you, or one inside Home Assistant, doesn\'t do this: those are updated another way.'))}</p>
      </>,
      <>
        <p>{t('The AI features have a monthly allowance. If it runs out they pause until the 1st of the next month; nothing else is affected.')}</p>
      </>,
      ...(IN_APP ? [
        <>
          <p>{rich(t('<b>What this app keeps.</b> The app is a window onto your Ledger: your figures stay there. On this device it keeps the address of your Ledger, your choices (the lock, notifications), and, if you switch on the widget, menu bar figure or notifications, a key that opens only a few figures and a short list of notices, never your transactions. It has no account with us, shows no advertising and tracks nothing.'))}</p>
          <p>{rich(t('<b>What the extras send, and to whom.</b> The widget and notifications ask your own Ledger and nobody else; notifications are made on the device, not pushed through anyone\'s servers. A receipt you scan or share goes to your own Ledger, which reads it the way it reads any receipt. An Apple Pay purchase reported through the app goes to your own Ledger. Siri answers from figures already on the device. The lock uses the device\'s own Face ID, Touch ID or passcode; the app never sees them.'))}</p>
        </>,
        <>
          <p>{rich(t('<b>A Ledger kept on the device itself.</b> If you chose to keep Ledger on this device instead of on a server, everything is stored in the app\'s own folder here, and only this app can open it.'))}</p>
          <p>{rich(t('<b>iCloud backup</b> is for that kind of Ledger only, and off until you switch it on. iCloud is Apple\'s computers, not yours. Each backup is locked on the device before it leaves, with a key kept in your iCloud Keychain, so the copy can\'t be read without that key; its date, size and the device\'s name are stored beside it unlocked, and Apple protects those fully only with Advanced Data Protection on. A second device signed in to your Apple Account can bring a backup back, or follow it as a copy to look at. A copy that follows holds no bank connection or keys and changes nothing.'))}</p>
          <p>{rich(t('<b>One Ledger on several devices.</b> When a device catches up with your others, nothing you changed on it before then is carried over by itself, purchases included. Ledger lists each change for you to check and enter again. Removals aren\'t applied either: check whether the item is still there.'))}</p>
        </>,
      ] : []),
    ],
    // Only in the App Store app (see STORE). Keep it true to Access.swift in the app and to `api()` in src/lib.ts.
    'buying': [
      <>
        <p>{rich(t('<b>The free trial.</b> Ledger is free to download, and "Start Free Trial" gives you 30 days with everything working. The App Store keeps the day it began, so it is the same on each of your devices.'))}</p>
        <p>{rich(t('<b>One purchase, once.</b> After the trial, Ledger is a one-time purchase with no subscription. It follows your Apple Account, not a device: install Ledger on your iPhone, iPad or Mac, signed in to the same Apple Account, and it is already yours. There is no key or code to copy. If a device doesn\'t notice by itself, "Restore a purchase" in Settings, App Preferences asks the App Store again.'))}</p>
      </>,
      <>
        <p>{rich(t('<b>If the trial ends and you haven\'t bought it,</b> you are not locked out. Your data has always been yours to keep.'))}</p>
        <ul>
          <li>{rich(t('<b>Still works:</b> opening Ledger and seeing every page, downloading your transactions and tax pack, backups, the widget, notifications and the lock.'))}</li>
          <li>{rich(t('<b>Stops:</b> adding or changing anything, reading receipts, Ask your CFO, and, for a Ledger kept in this app, updates from your bank. Figures stay as they were on the day the trial ended, apart from changes made on another device of yours that is unlocked.'))}</li>
        </ul>
        <p>{t('Unlock at any time and everything carries on from where it stopped, with nothing to set up again.')}</p>
      </>,
      <>
        <p>{rich(t('<b>Services you pay other companies for are separate.</b> A SimpleFIN bank connection is paid to SimpleFIN, and an Anthropic key is paid to Anthropic. Ledger never bills you for them and can\'t cancel them.'))}</p>
        <ul>
          <li>{rich(t('<b>SimpleFIN</b> charges until you cancel it on SimpleFIN\'s own site. Deleting Ledger does not cancel it.'))}</li>
          <li>{rich(t('<b>An Anthropic key</b> costs nothing while it isn\'t used.'))}</li>
          <li>{t('You can take both out of Ledger without buying it: Settings, "SimpleFIN Sync", Disconnect, and Settings, "AI and logos", Remove key. Deleting the app from a device also removes what that device had saved.')}</li>
        </ul>
      </>,
    ],
    // What's new is one page: the few things just added, then the whole history behind a button.
    'updates': [<WhatsNew />],
    'ask': [
      <>
        <Feedback />
      </>,
    ],
  };
  return (
    <div className="about">
      <div className="about-lead"><span className="grow">{t('Everything about Ledger, a topic at a time.')}</span><button data-tour="tour-again" onClick={() => dispatchEvent(new Event('ledger-tour'))}>{t('Take the tour')}</button></div>
      <GuideSearch pages={PAGES} q={q} setQ={setQ} onOpen={(n, page) => { setStart(page); setOpen(n); }} />
      {!q.trim() && (
        <section className={`about-topic about-guides ${guides ? 'open' : ''}`} data-go="about-guides">
          <button className="about-title" aria-expanded={guides} onClick={() => setGuides(!guides)}>
            <span className="about-num" aria-hidden="true">▶</span>
            <span className="about-words">
              <span className="about-name">{t('Show me how')}</span>
              <span className="about-inside">{t('Quick instructional videos using Ledger')}</span>
            </span>
            <span className="about-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg></span>
          </button>
          {guides && <div className="about-guide-list">{GUIDE_IDS.map(([id, label]) => <GuideLink key={id} id={id} label={label} there />)}{APP_PHONE && <GuideLink id="apple-pay" label={t('Record Apple Pay purchases')} there />}</div>}
        </section>
      )}
      {!q.trim() && SECTIONS.map((_, n) => <Topic key={n} n={n} onOpen={() => { setStart(0); setOpen(n); }} />)}
      {open >= 0 && <Reader n={open} pages={PAGES[SECTIONS[open][0]]} start={start} onClose={() => setOpen(-1)} onTopic={(n) => { setStart(0); setOpen(n); }} />}
    </div>
  );
}
