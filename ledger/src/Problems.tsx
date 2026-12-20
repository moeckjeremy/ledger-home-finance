// Settings, Your data, "Problems Ledger noticed": the private error log (server/errorlog.js). Kept on this copy only,
// never sent; "Copy for a report" puts it on the clipboard for the person to paste where they choose.
import { useState } from 'react';
import { api, useData } from './lib';
import { sure, Tuck, Few, Swap } from './ui';
import { inPhoneApp, deviceWord } from './PhoneApp';
import { t, locale } from './i18n';

type Problem = { id: number; at: string; kind: string; where: string; message: string; version: string };

async function copy(text: string) {
  try { if (navigator.clipboard && isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch { /* fall through */ }
  const t = document.createElement('textarea');
  t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.append(t); t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  t.remove();
  return ok;
}

// The copied report stays in English, so whoever reads it reads one language.
const REPORT_KINDS: Record<string, string> = { server: 'Ledger', page: 'Page', engine: 'App' };
const kinds: Record<string, string> = { server: 'Ledger', page: t('Page'), engine: t('App') };
// The page's own name, not its address: "#transactions/412" reads "Transactions".
const PAGES: Record<string, string> = { dashboard: t('Dashboard'), transactions: t('Transactions'), budgets: t('Budgets'), recurring: t('Recurring'), debt: t('Debt'), accounts: t('Accounts'), reports: t('Reports'), taxes: t('Taxes'), connections: t('Settings'), about: t('About'), cfo: t('Ask your CFO') };
const placeOf = (p: Problem) => p.kind === 'page' ? (PAGES[(p.where || '').replace(/^#/, '').split('/')[0]] || t('Dashboard')) : kinds[p.kind] || p.kind;
const when = (iso: string) => new Date(iso).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const problemsWhere = () => (inPhoneApp() ? t('Kept on this {device} only', { device: deviceWord() }) : t('Kept on this Ledger only'));
export function problemsNote(list?: Problem[]) {
  if (!list) return '';
  const recent = list.filter((p) => Date.now() - Date.parse(p.at) < 30 * 86400000).length;
  return recent ? t('{n} in the last month', { n: recent }) : t('None lately');
}

export function Problems() {
  const { data, reload } = useData<{ version: string; errors: Problem[] }>('/api/errors');
  const [copied, setCopied] = useState(false);
  if (!data) return null;
  const list = data.errors;
  const report = () => [`Ledger ${data.version}`, ...list.slice(0, 30).map((p) => `${p.at} · ${REPORT_KINDS[p.kind] || p.kind} · ${p.where} · ${p.message}${p.version && p.version !== data.version ? ` (${p.version})` : ''}`)].join('\n');
  return (
    <div className="problems">
      <p className="sub">{t('When something goes wrong, Ledger keeps a short note here. Nothing here is sent anywhere.')} <Tuck q={t("What's kept")}>{t('When, where and what happened. Figures and email addresses are blanked out.')}</Tuck></p>
      {list.length === 0 ? <p className="sub">{t('Nothing has gone wrong lately.')}</p> : (
        <>
          <ul className="problem-list">
            <Few items={list} word={t('notes')}>{(p) => <li key={p.id} data-problem={p.id}><span className="fine">{when(p.at)} · {placeOf(p)}</span><br />{p.message}</li>}</Few>
          </ul>
          <p className="fine">{t('Read it before pasting it anywhere public.')}</p>
          <div className="add-actions">
            <button type="button" className="primary" onClick={async () => { setCopied(await copy(report())); setTimeout(() => setCopied(false), 3000); }}><Swap>{copied ? t('Copied') : t('Copy for a report')}</Swap></button>
            <button type="button" onClick={async () => { if (await sure(t('Clear these notes?'), { yes: t('Clear') })) { await api('/api/errors', { method: 'DELETE' }); reload(); } }}>{t('Clear the list')}</button>
          </div>
          <p className="fine">{(() => { const [before, after] = t('Paste it into a report from {about}.', { about: '\u0000' }).split('\u0000'); return <>{before}<a href="#about">{t('About')}</a>{after}</>; })()}</p>
        </>
      )}
    </div>
  );
}
