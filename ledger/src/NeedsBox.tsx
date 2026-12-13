import { useEffect, useState } from 'react';
import { goTo } from './go';
import { tellApp } from './PhoneApp';
import { api } from './lib';
import { forgetSeen, keepSeen, lowOf, lowWorse, seenLow, type Forecast } from './lowSeen';
import { needsRows, type BankLike } from './needsRows';

const read = () => {
  const app = (window as any).ledgerApp;
  return { held: app?.tap?.held || [], fix: app?.notify?.fix || [], needs: Number(app?.notify?.needs) || 0, lowSeen: !!app?.notify?.lowSeen };
};

/**
 * Inside the apps, while the amber dot shows: what it is for, each with a way to it (`needsRows`). At the top of
 * Settings every row; on the dashboard's notice stack only the purchases (`only="held"`), since the bank notice is
 * already there. No heading, no close: a row goes the moment the thing is dealt with (the app tells the page at once).
 */
export function NeedsBox({ banks, only }: { banks?: BankLike[]; only?: 'held' }) {
  const [now, setNow] = useState(read);
  useEffect(() => { const f = () => setNow(read()); addEventListener('ledger-app-changed', f); return () => removeEventListener('ledger-app-changed', f); }, []);
  if (!(window as any).ledgerApp || (now.needs <= 0 && !now.lowSeen)) return null;
  const rows = needsRows(now.held, now.fix, banks, now.lowSeen).filter((r) => !only || r.held);
  if (!rows.length) return null;
  // "Checking may run low" is something to know, not to fix: once looked at, the app takes it off the dot and the icon's
  // number until the low day changes (Notify.lowLooked in the app). Bank faults stay until fixed.
  const act = (r: (typeof rows)[number]) => {
    // The figure seen is kept on this device, so a low that gets worse on the same day brings the dot back (src/lowSeen.ts).
    if (r.key === 'low' && !r.seen) { api<Forecast>('/api/cashflow').then((o) => keepSeen(lowOf(o))).catch(() => {}); tellApp({ type: 'low-seen' }); }
    return r.held ? dispatchEvent(new Event('ledger-held')) : r.go && goTo(r.go);
  };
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
          {r.seen ? <i className="needs-dot seen" aria-hidden="true" /> : <i className="needs-dot" aria-hidden="true" />}
          <span className="grow">{r.text}</span>
          <button type="button" className="link" onClick={() => act(r)}>{r.link}</button>
        </div>
      ))}
    </div>
  );
}

/**
 * Inside the apps: while the low-checking line is marked seen, look again whenever the app tells the page something
 * (it does at every open and every check), at most once a minute, and ask for the dot back if the low got worse on
 * the same day (`lowWorse`). Mounted once, in the page's frame.
 */
export function useLowWatch() {
  useEffect(() => {
    let last = 0;
    const look = () => {
      const app = (window as any).ledgerApp;
      if (!app?.notify?.lowSeen) return;
      const seen = seenLow();
      if (!seen || Date.now() - last < 60000) return;
      last = Date.now();
      api<Forecast>('/api/cashflow').then((o) => {
        if (lowWorse(seen, lowOf(o))) { forgetSeen(); tellApp({ type: 'low-worse' }); }
      }).catch(() => { /* looked again next time */ });
    };
    look();
    addEventListener('ledger-app-changed', look);
    return () => removeEventListener('ledger-app-changed', look);
  }, []);
}
