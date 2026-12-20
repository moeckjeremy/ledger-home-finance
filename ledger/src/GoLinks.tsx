// A message that says a feature needs something switched on in Settings ends with a link straight to that
// setting (src/go.ts). The messages come from the server as plain words, so the link is added here by
// their wording: keep "AI features switched on in Settings" in such a message and it gets its link. The server
// answers in the device's language, so its Spanish and French wording counts too (tests/serverlanguages.test.mjs
// keeps the server's translations carrying these words).
import { GO, jump } from './go';
import { t } from './i18n';

export const NOTED = /(?:Ledger noted it|Ledger lo anotó|Ledger l’a noté)\.$/;
export const NEEDS_AI = /AI features switched on in Settings|activar las funciones de IA en Configuración|activer les fonctions d’IA dans Réglages/;

export function Hint({ text }: { text?: string | null }) {
  if (!text) return null;
  // A failed request says Ledger noted it (server/errorlog.js): "See it" opens Problem notes and rings the newest note.
  if (NOTED.test(text)) return <>{text} <a href="#connections" onClick={jump({ page: 'connections', fold: 'problems', at: '.problem-list li' })}>{t('See it')}</a></>;
  if (!NEEDS_AI.test(text)) return <>{text}</>;
  return <>{text} <a href="#connections" onClick={jump(GO.ai)}>{t('Take me there')}</a></>;
}
