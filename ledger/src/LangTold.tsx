// A Ledger in use before the pages followed the device, opened on a phone in Spanish or French: everything has just
// changed language without being asked. One quiet line on the Dashboard says so, in the new language, with the way
// back written as "English" so a reader of English finds it. It stays until answered (a line that vanished unread would defeat it); either answer stores a choice.
import { useState } from 'react';
import { toldLang, setLang } from './i18n';

const SAID = {
  es: { line: () => 'Ledger ahora está en español (beta), como tu dispositivo.', keep: 'Seguir en español' },
  fr: { line: () => 'Ledger est maintenant en français (bêta), comme votre appareil.', keep: 'Garder le français' },
} as const;

export function LangTold() {
  const [, redraw] = useState(0);
  const l = toldLang();
  if (!l || l === 'en') return null;
  const s = SAID[l];
  return (
    <div className="bank-attention news-notice" role="status" lang={l} data-go="lang-told">
      <span className="grow">{s.line()}</span>
      <button type="button" className="link" onClick={() => { setLang(l, false); redraw((n) => n + 1); }}>{s.keep}</button>
      <button type="button" className="link" lang="en" onClick={() => setLang('en')}>English</button>
    </div>
  );
}
