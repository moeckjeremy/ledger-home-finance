// A drawn guide in a pop-up: the phone and its screens play inside a shadow root (src/guides/player.ts), and the
// caption and the Back / Pause / Next buttons are the app's own, underneath. Loaded only when someone asks for a
// guide (GuideLink.tsx), so the guides cost nothing until then.
import { useEffect, useRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Modal } from './ui';
import { t } from './i18n';
import { at } from './base';
import { goTo, GUIDE_PLACES } from './go';
import { CfoOwl } from './pages/Cfo';
import { GUIDE_CSS } from './guides/guides.css';
import { GUIDE_LIST, guideMarkup, mountGuide } from './guides/player';

// The owl's own motion (blinking, reading) is styled in the app's stylesheet; a shadow root can't see that, so
// the rules that mention the owl are copied in beside the guides' own.
function owlCss() {
  const out: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const r of Array.from(rules)) if (/owl/.test((r as any).selectorText || (r as any).name || '')) out.push(r.cssText);
  }
  return out.join('\n');
}

const PHONE_W = 362, PHONE_H = 712;   // the drawn phone with its rim

// A guide that is a short silent film in place of drawn screens (files in public/tour, as the tour's films are).
// The bank guide is a recording of SimpleFIN's own site and then Ledger, since that site is not Ledger's to draw.
// A film with `sound` is narrated: it waits for its play button and is never started or looped by Ledger.
type FilmSpec = { file: string; cap: string; sound?: boolean; name?: string };
const FILMS: Record<string, FilmSpec> = {
  bank: { file: 'simplefin', sound: true, cap: t('This video guides you on connecting your banks at SimpleFIN and pasting its setup token into Ledger.') },
  // The Anthropic film is a recording made on a throwaway Ledger, cut
  // with every key, name, email and billing figure covered. Never use a frame of them in store pictures.
  ai: { file: 'ai-key', sound: true, cap: t('This video guides you on making an Anthropic account, adding credit, and pasting your key into Ledger.') },
  // A recording made on a throwaway Logo.dev account. Its keys show on purpose: they are deleted, and a
  // publishable key is meant to be seen. The account's name, email and the brand logos on Logo.dev's pages are covered.
  'sharper-logos': { file: 'sharper-logos', sound: true, name: t('Get sharper logos'), cap: t('This video guides you on making a free Logo.dev account and pasting its publishable key into Ledger.') },
  'apple-pay': { file: 'apple-pay', sound: true, name: t('Record Apple Pay purchases'), cap: t('This video guides you on creating a tap-to-pay automation in Shortcuts. Transactions will immediately record in Ledger.') },
};
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** "Take me there": puts the guide away and lands on the control it starts from, ringed (see GUIDE_PLACES). */
function There({ id, main, onClose }: { id: string; main?: boolean; onClose: () => void }) {
  const go = GUIDE_PLACES[id];
  if (!go) return null;
  return <button type="button" className={main ? 'primary' : ''} data-go="guide-there" onClick={() => { onClose(); setTimeout(() => goTo(go), 60); }}>{t('Take me there')} ›</button>;
}

function Film({ id, there, name, film, onClose }: { id: string; there?: boolean; name: string; film: FilmSpec; onClose: () => void }) {
  return (
    <Modal title={name} onClose={onClose}>
      <div className="guide guide-film" data-go="guide">
        {film.sound
          ? <video src={at(`/tour/${film.file}.mp4`)} poster={at(`/tour/${film.file}.jpg`)} className="sound" controls preload="metadata" playsInline aria-label={t('A short narrated film: {name}', { name })} />
          : <video src={at(`/tour/${film.file}.mp4`)} poster={at(`/tour/${film.file}.jpg`)} autoPlay={!still()} controls={still()} muted loop playsInline aria-label={t('A short silent film: {name}', { name })} />}
        <p className="sub guide-note">{film.cap}</p>
        <div className="add-actions guide-acts">{there && <There id={id} onClose={onClose} />}<button type="button" className="primary" onClick={onClose}>{t('Done')}</button></div>
      </div>
    </Modal>
  );
}

export default function Guide({ id, there, onClose }: { id: string; there?: boolean; onClose: () => void }) {
  const name = (GUIDE_LIST as [string, string][]).find(([g]) => g === id)?.[1] || t('How to');
  return FILMS[id] ? <Film id={id} there={there} name={FILMS[id].name || name} film={FILMS[id]} onClose={onClose} /> : <Drawn id={id} there={there} onClose={onClose} />;
}

function Drawn({ id, there, onClose }: { id: string; there?: boolean; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<any>(null);
  const [step, setStep] = useState<{ index: number; count: number; cap: string; sub: string; paused: boolean } | null>(null);
  const name = (GUIDE_LIST as [string, string][]).find(([g]) => g === id)?.[1] || t('How to');
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const root = el.shadowRoot || el.attachShadow({ mode: 'open' });
    // The phone is drawn 340 by 690 and shrunk to fit what the window leaves under the pop-up's heading and above its caption.
    const scale = Math.max(0.45, Math.min(1, (innerHeight - (there && GUIDE_PLACES[id] ? 512 : 420)) / PHONE_H, (Math.min(innerWidth, 560) - 56) / PHONE_W));
    el.style.width = `${PHONE_W * scale}px`; el.style.height = `${PHONE_H * scale}px`;
    root.innerHTML = `<style>${GUIDE_CSS}\n${owlCss()}\n.stage{position:absolute;left:0;top:0;padding:11px;transform:scale(${scale})}</style>${guideMarkup()}`;
    const owls = { reading: renderToStaticMarkup(<CfoOwl size={150} reading />), plain: renderToStaticMarkup(<CfoOwl size={110} />) };
    player.current = (mountGuide as any)(root, id, { owls, scale, onStep: setStep });
    return () => { player.current?.stop(); root.innerHTML = ''; };
  }, [id]);
  // On the last step going there is the natural next move, so it becomes the main button.
  const last = !!there && !!GUIDE_PLACES[id] && !!step && step.index === step.count - 1;
  return (
    <Modal title={name} onClose={onClose}>
      <div className="guide" data-go="guide">
        <div className="guide-phone" ref={host} aria-hidden="true" />
        <div className="guide-caption" aria-live="polite">
          <small>{step ? t('Step {n} of {count}', { n: step.index + 1, count: step.count }) : ' '}</small>
          <b>{step?.cap || ' '}</b>
          <span>{step?.sub || ' '}</span>
        </div>
        <div className="guide-dots" aria-hidden="true">{step && Array.from({ length: step.count }, (_, i) => <i key={i} className={i <= step.index ? 'on' : ''} onClick={() => player.current?.go(i)} />)}</div>
        <div className="add-actions guide-acts">
          <button type="button" onClick={() => player.current?.back()}>‹ {t('Back')}</button>
          <button type="button" onClick={() => player.current?.toggle()}>{step?.paused ? t('Play') : t('Pause')}</button>
          <button type="button" onClick={() => player.current?.next()}>{t('Next')} ›</button>
          <button type="button" className={last ? '' : 'primary'} onClick={onClose}>{t('Done')}</button>
        </div>
        {there && <div className="add-actions guide-acts guide-there"><There id={id} main={last} onClose={onClose} /></div>}
      </div>
    </Modal>
  );
}
