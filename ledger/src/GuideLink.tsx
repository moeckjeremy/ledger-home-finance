// "▶ Show me how": opens one of the drawn guides (src/Guides.tsx) in a pop-up. The guides are fetched the first
// time one is asked for. `id` is a guide's id from GUIDE_IDS below (the same ids as src/guides/player.ts).
import { lazy, Suspense, useEffect, useState } from 'react';

const Guide = lazy(() => import('./Guides'));

/** The guides there are, with the words a list of them uses. Keep in step with GUIDE_LIST in src/guides/player.ts. */
export const GUIDE_IDS: [string, string][] = [
  // In the order people meet things.
  ['bank', 'Connect your bank'], ['paydays', 'Tell Ledger when you’re paid'], ['add', 'Add a purchase or deposit'], ['receipt', 'Read a receipt'],
  ['catch-up', 'Catch up from your bank'], ['head-start', 'Give your forecast a head start'], ['split', 'Split a purchase'], ['leave-out', 'Leave out, refund or income'], ['plan', 'Plan next month'], ['bill', 'Change a bill'],
  ['arrange', 'Arrange your dashboard'], ['account', 'Add an account by hand'], ['cfo', 'Ask your CFO'], ['ai', 'Switch on AI'], ['sharper-logos', 'Get sharper logos'],
];

/** Open a guide from somewhere that can only run a function (a row's "⋯" menu). GuideHost, in the shell, shows it. */
export const showGuide = (id: string) => dispatchEvent(new CustomEvent('ledger-guide', { detail: id }));
export function GuideHost() {
  const [id, setId] = useState('');
  useEffect(() => {
    const on = (e: Event) => setId(String((e as CustomEvent).detail || ''));
    addEventListener('ledger-guide', on);
    return () => removeEventListener('ledger-guide', on);
  }, []);
  return id ? <Suspense fallback={null}><Guide id={id} onClose={() => setId('')} /></Suspense> : null;
}

/** `there` adds "Take me there" to the guide: for a list of guides (About), not for a link that already sits at the spot. */
export function GuideLink({ id, label = 'Show me how', className = '', there }: { id: string; label?: string; className?: string; there?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`link guide-link ${className}`} data-guide={id} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}><span aria-hidden="true">▶</span> {label}</button>
      {open && <Suspense fallback={null}><Guide id={id} there={there} onClose={() => setOpen(false)} /></Suspense>}
    </>
  );
}
