import { useState } from 'react';
import { api, cents, useData } from './lib';

/**
 * Settings, "iPhone app": the home-screen widget's switch.
 *
 * Ledger's iPhone app shows these pages inside itself and announces that it is there with
 * `window.ledgerApp`. Switching the widget on makes a key for this phone and hands it straight to
 * the app (`webkit.messageHandlers.ledger`), which keeps it and uses it for the widget's three
 * figures. Any browser can see which phones hold a key and remove one; only the app can make one.
 */
type Bridge = { version?: string; widgetKeyId?: number | null };
const bridge = (): Bridge | null => (window as any).ledgerApp || null;
const tell = (message: Record<string, unknown>) => { try { (window as any).webkit?.messageHandlers?.ledger?.postMessage(message); } catch { /* not inside the app */ } };

export const inPhoneApp = () => !!bridge() && !!(window as any).webkit?.messageHandlers?.ledger;

export function PhoneApp() {
  const { data, reload } = useData('/api/glance/keys');
  const [mine, setMine] = useState<number | null>(bridge()?.widgetKeyId ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!data) return null;
  const here = inPhoneApp();
  // The key this phone holds may have been removed from another device.
  const on = here && mine != null && data.keys.some((k: any) => k.id === mine);
  const turnOn = async () => {
    setBusy(true); setErr('');
    try {
      const name = /iPad/.test(navigator.userAgent) ? 'iPad' : 'iPhone';
      const r = await api('/api/glance/keys', { method: 'POST', body: { name } });
      tell({ type: 'widget-on', key: r.key, id: r.id, server: location.origin });
      const b = bridge(); if (b) b.widgetKeyId = r.id;
      setMine(r.id); reload();
    } catch (x: any) { setErr(x.message); }
    setBusy(false);
  };
  const remove = async (id: number) => {
    try {
      await api(`/api/glance/keys/${id}`, { method: 'DELETE' });
      if (id === mine) { tell({ type: 'widget-off' }); const b = bridge(); if (b) b.widgetKeyId = null; setMine(null); }
      reload();
    } catch (x: any) { setErr(x.message); }
  };
  const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'not yet');
  const s = data.sample;
  return (
    <div className="phone-app" data-go="phone-app">
      <p className="sub first">
        The widget puts three figures on this phone's home screen: {s?.title ? s.title.toLowerCase() : 'what is left before payday'}, what is in checking, and the day they are for.
        To do that the phone keeps a key that opens those figures and nothing else: no transactions, no account names, no way to change anything.
        {' '}Anyone who can see your home screen can see the widget, so leave it off if that matters.
      </p>
      {here ? (
        <div className="add-actions">
          {on
            ? <button type="button" onClick={() => remove(mine!)}>Switch the widget off on this phone</button>
            : <button type="button" className="primary" disabled={busy} onClick={turnOn}>{busy ? 'Switching on…' : 'Switch the widget on for this phone'}</button>}
        </div>
      ) : (
        <p className="sub">Open Ledger's iPhone app and come to this section there to switch the widget on. From here you can remove a phone.</p>
      )}
      {on && <p className="sub good">On. Add it from the home screen: touch and hold an empty spot, tap Edit, Add Widget, and choose Ledger.{s && s.amount != null ? ` It will read ${cents(s.amount)}, ${s.note.charAt(0).toLowerCase() + s.note.slice(1)}.` : ''}</p>}
      {err && <p className="sub bad">{err}</p>}
      {data.keys.length > 0 && (
        <div className="rows">
          {data.keys.map((k: any) => (
            <div className="row" key={k.id}>
              <span className="grow wrap">{k.name}{k.id === mine && here ? ' (this phone)' : ''}<small>Added {when(k.created_at)} · last asked {when(k.last_used)}</small></span>
              <button type="button" className="link" onClick={() => remove(k.id)}>Remove</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
