import { useEffect, useState } from 'react';
import { HELLO, HOLD, FADE, OUT, IN, helloAt, helloOrder, type HelloLang } from './helloCycle';

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const chosenBefore = () => { try { return !!localStorage.getItem('ledger-lang'); } catch { return false; } };

/**
 * The greeting above the language row on setup's first screen. `lang` is the language the page is in. Until a
 * language has been chosen on this device the three greetings take turns, starting with that one; once one has
 * been chosen (`settled`, which the page can pass, or a choice already kept on the device) only its word shows.
 * All three words sit in one cell, so the line is as wide as the widest and nothing under it moves as they change.
 */
export function Hello({ lang, settled }: { lang: HelloLang; settled?: boolean }) {
  const fixed = settled ?? chosenBefore();
  const [ticks, setTicks] = useState(0);
  const order = helloOrder(lang);
  useEffect(() => {
    if (fixed || still()) return;
    let id: ReturnType<typeof setInterval> | undefined;
    const start = () => { if (id === undefined) id = setInterval(() => setTicks((n) => n + 1), HOLD + FADE); };
    const stop = () => { if (id !== undefined) { clearInterval(id); id = undefined; } };
    // No changes while the page isn't being looked at: it picks up where it was.
    const seen = () => (document.hidden ? stop() : start());
    seen();
    document.addEventListener('visibilitychange', seen);
    return () => { stop(); document.removeEventListener('visibilitychange', seen); };
  }, [fixed, lang]);
  const now = helloAt(order, ticks, fixed ? lang : null);
  return (
    <p className="hello">
      {/* One greeting for a screen reader, in the page's language; the words taking turns are for the eye only. */}
      <span className="sr-only" lang={lang}>{HELLO[lang]}</span>
      <span className="hello-words" aria-hidden="true" style={{ ['--hello-out' as any]: `${OUT}ms`, ['--hello-in' as any]: `${IN}ms` }}>
        {order.map((l) => <span key={l} lang={l} className={l === now ? 'on' : undefined}>{HELLO[l]}</span>)}
      </span>
    </p>
  );
}
