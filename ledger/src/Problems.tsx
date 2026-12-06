// Settings, Your data, "Problems Ledger noticed": the private error log (server/errorlog.js). Kept on this copy only,
// never sent; "Copy for a report" puts it on the clipboard for the person to paste where they choose.
import { useState } from 'react';
import { api, useData } from './lib';
import { sure, Tuck, Few } from './ui';
import { inPhoneApp, deviceWord } from './PhoneApp';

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

const kinds: Record<string, string> = { server: 'Ledger', page: 'Page', engine: 'App' };
// The page's own name, not its address (the designer): "#transactions/412" reads "Transactions".
const PAGES: Record<string, string> = { dashboard: 'Dashboard', transactions: 'Transactions', budgets: 'Budgets', recurring: 'Recurring', debt: 'Debt', accounts: 'Accounts', reports: 'Reports', taxes: 'Taxes', connections: 'Settings', about: 'About', cfo: 'Ask your CFO' };
const placeOf = (p: Problem) => p.kind === 'page' ? (PAGES[(p.where || '').replace(/^#/, '').split('/')[0]] || 'Dashboard') : kinds[p.kind] || p.kind;
const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const problemsWhere = () => (inPhoneApp() ? `Kept on this ${deviceWord()} only` : 'Kept on this Ledger only');
export function problemsNote(list?: Problem[]) {
  if (!list) return '';
  const recent = list.filter((p) => Date.now() - Date.parse(p.at) < 30 * 86400000).length;
  return recent ? `${recent} in the last month` : 'None lately';
}

export function Problems() {
  const { data, reload } = useData<{ version: string; errors: Problem[] }>('/api/errors');
  const [copied, setCopied] = useState(false);
  if (!data) return null;
  const list = data.errors;
  const report = () => [`Ledger ${data.version}`, ...list.slice(0, 30).map((p) => `${p.at} · ${kinds[p.kind] || p.kind} · ${p.where} · ${p.message}${p.version && p.version !== data.version ? ` (${p.version})` : ''}`)].join('\n');
  return (
    <div className="problems">
      <p className="sub">When something goes wrong, Ledger keeps a short note here. Nothing here is sent anywhere. <Tuck q="What's kept">When, where and what happened. Figures and email addresses are blanked out.</Tuck></p>
      {list.length === 0 ? <p className="sub">Nothing has gone wrong lately.</p> : (
        <>
          <ul className="problem-list">
            <Few items={list} word="notes">{(p) => <li key={p.id} data-problem={p.id}><span className="fine">{when(p.at)} · {placeOf(p)}</span><br />{p.message}</li>}</Few>
          </ul>
          <p className="fine">Read it before pasting it anywhere public.</p>
          <div className="add-actions">
            <button type="button" className="primary" onClick={async () => { setCopied(await copy(report())); setTimeout(() => setCopied(false), 3000); }}>{copied ? 'Copied' : 'Copy for a report'}</button>
            <button type="button" onClick={async () => { if (await sure('Clear these notes?', { yes: 'Clear' })) { await api('/api/errors', { method: 'DELETE' }); reload(); } }}>Clear the list</button>
          </div>
          <p className="fine">Paste it into a report from <a href="#about">About</a>.</p>
        </>
      )}
    </div>
  );
}
