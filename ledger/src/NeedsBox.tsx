import { useEffect, useState } from 'react';
import { goTo } from './go';
import { needsRows, type BankLike } from './needsRows';

const read = () => {
  const app = (window as any).ledgerApp;
  return { held: app?.tap?.held || [], fix: app?.notify?.fix || [], needs: Number(app?.notify?.needs) || 0 };
};

/**
 * Inside the apps, while the amber dot shows: what it is for, each with a way to it (`needsRows`). At the top of
 * Settings every row; on the dashboard's notice stack only the purchases (`only="held"`), since the bank notice is
 * already there. No heading, no close: a row goes the moment the thing is dealt with (the app tells the page at once).
 */
export function NeedsBox({ banks, only }: { banks?: BankLike[]; only?: 'held' }) {
  const [now, setNow] = useState(read);
  useEffect(() => { const f = () => setNow(read()); addEventListener('ledger-app-changed', f); return () => removeEventListener('ledger-app-changed', f); }, []);
  if (!(window as any).ledgerApp || now.needs <= 0) return null;
  const rows = needsRows(now.held, now.fix, banks).filter((r) => !only || r.held);
  if (!rows.length) return null;
  const act = (r: (typeof rows)[number]) => (r.held ? dispatchEvent(new Event('ledger-held')) : r.go && goTo(r.go));
  if (only) {
    return (
      <div className="bank-attention needs-notice" role="status" data-go="needs-notice">
        <span className="grow"><b>{rows.map((r) => r.text).join(' ')}</b></span>
        <button type="button" className="link" onClick={() => act(rows[0])}>{rows[0].link}</button>
      </div>
    );
  }
  return (
    <div className="needs-box" role="status" data-go="needs-box">
      {rows.map((r) => (
        <div key={r.key} className="needs-item">
          <i className="needs-dot" aria-hidden="true" />
          <span className="grow">{r.text}</span>
          <button type="button" className="link" onClick={() => act(r)}>{r.link}</button>
        </div>
      ))}
    </div>
  );
}
