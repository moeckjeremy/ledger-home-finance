import { useEffect, useState } from 'react';
import { api, cents, useData } from './lib';
import { Tuck } from './ui';

/**
 * Settings, "App Preferences" (was "iPhone app" / "Mac app" until 2026-11-29): the lock and the home-screen widget's switch.
 *
 * Ledger's iPhone app shows these pages inside itself and announces that it is there with
 * `window.ledgerApp`. Switching the widget on makes a key for this phone and hands it straight to
 * the app (`webkit.messageHandlers.ledger`), which keeps it and uses it for the widget's three
 * figures. Any browser can see which phones hold a key and remove one; only the app can make one.
 *
 * Also here since 2026-11-29 (the owner: "a switch available and easy to find"): the app's own lock,
 * which was only on the menu of the app's icon. The app says whether it is on (`ledgerApp.lock`), the
 * switch asks the app to change it (`{ type: 'lock', on }`; switching off asks for Face ID first), and
 * the app answers with `ledger-app-changed`. Nothing about the lock is kept by Ledger itself.
 */
type Bridge = { tap?: { on: boolean; pending: number; last?: string }; mac?: boolean; version?: string; widgetKeyId?: number | null; lock?: { on: boolean; available: boolean; method: string }; notify?: { on: boolean; allowed: boolean; connected: boolean }; icloud?: boolean };
const bridge = (): Bridge | null => (window as any).ledgerApp || null;
/** Say something to the app these pages are shown in (nothing happens in a browser). */
export const tellApp = (message: Record<string, unknown>) => tell(message);
/** What the iPhone app says about purchases it is holding for Ledger. */
export const appTaps = () => bridge()?.tap ?? null;
const tell = (message: Record<string, unknown>) => { try { (window as any).webkit?.messageHandlers?.ledger?.postMessage(message); } catch { /* not inside the app */ } };

/** Inside Ledger's iPhone app or its Mac app (both show these pages and can be talked to). */
export const inPhoneApp = () => !!bridge() && !!(window as any).webkit?.messageHandlers?.ledger;
/** Inside the Mac app, which opens outside links in the browser and has a menu bar where the phone has a widget. */
export const inMacApp = () => inPhoneApp() && !!bridge()?.mac;

export function PhoneApp() {
  const { data, reload } = useData('/api/glance/keys');
  const [mine, setMine] = useState<number | null>(bridge()?.widgetKeyId ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [lock, setLock] = useState(bridge()?.lock ?? null);
  // Notifications made on the device (iPhone and iPad app only; the app says whether it has them).
  const [notify, setNotify] = useState(bridge()?.notify ?? null);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    const changed = () => { setLock(bridge()?.lock ? { ...bridge()!.lock! } : null); setNotify(bridge()?.notify ? { ...bridge()!.notify! } : null); setAsking(false); };
    addEventListener('ledger-app-changed', changed);
    return () => removeEventListener('ledger-app-changed', changed);
  }, []);
  if (!data) return null;
  const here = inPhoneApp();
  const mac = inMacApp();
  // The key this phone holds may have been removed from another device.
  const on = here && mine != null && data.keys.some((k: any) => k.id === mine);
  const connect = async () => {
    const name = mac ? 'Mac' : /iPad/.test(navigator.userAgent) ? 'iPad' : 'iPhone';
    const r = await api('/api/glance/keys', { method: 'POST', body: { name } });
    tell({ type: 'widget-on', key: r.key, id: r.id, server: location.origin });
    const b = bridge(); if (b) b.widgetKeyId = r.id;
    setMine(r.id); reload();
  };
  const turnOn = async () => {
    setBusy(true); setErr('');
    try { await connect(); } catch (x: any) { setErr(x.message); }
    setBusy(false);
  };
  // Notifications use this device's key, so switching them on makes one if there is none yet.
  const setNotifications = async (want: boolean) => {
    setErr(''); setAsking(true);
    try {
      if (want && !on) await connect();
      tell({ type: 'notify', on: want });
    } catch (x: any) { setErr(x.message); setAsking(false); }
  };
  const remove = async (id: number) => {
    try {
      await api(`/api/glance/keys/${id}`, { method: 'DELETE' });
      if (id === mine) { tell({ type: 'widget-off' }); const b = bridge(); if (b) { b.widgetKeyId = null; if (b.notify) b.notify.on = false; } setMine(null); setNotify((n) => (n ? { ...n, on: false } : n)); }
      reload();
    } catch (x: any) { setErr(x.message); }
  };
  const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'not yet');
  const s = data.sample;
  return (
    <div className="phone-app" data-go="phone-app">
      {here && lock && (
        <div className="phone-lock" data-go="phone-lock">
          <label className="check"><input type="checkbox" checked={lock.on} disabled={!lock.available} onChange={(e) => tell({ type: 'lock', on: e.target.checked })} /> <span><b>Lock Ledger on this {mac ? 'Mac' : 'phone'}</b></span></label>
          <p className="sub">
            {lock.available
              ? mac
                ? <>Asks for {lock.method} when the app opens, and again after the Mac's screen has been locked or asleep. For a Mac that sits open at home. Switching it off asks for {lock.method} once.</>
                : <>Asks for {lock.method} when the app opens, and again after it has been out of sight for a minute. Your phone's own lock already protects it; this is for when the phone is unlocked in someone else's hands. Switching it off asks for {lock.method} once.</>
              : <>This {mac ? 'Mac' : 'phone'} has nothing for the app to lock with.</>}
          </p>
        </div>
      )}
      {here && notify && (
        <div className="phone-lock" data-go="phone-notify">
          <label className="check"><input type="checkbox" checked={notify.on && on} disabled={asking} onChange={(e) => setNotifications(e.target.checked)} /> <span><b>Notifications on this device</b></span></label>
          <p className="sub">
            A bill coming out tomorrow, at 9 in the morning the day before; and, once each, when the bank sync fails, checking is forecast to run low, or a category goes over budget.
            They show names and dates, never amounts, since a notification can be read on a locked screen. A tap on one opens the page it is about.
          </p>
          <Tuck q="How they are made, and what they need">
            The device makes them itself: nothing is pushed from anywhere, and nothing about you goes to Apple or to us.
            The app asks your own Ledger now and then, using this device's key, which then also opens that short list of names and dates beside the widget's three figures.
            Bills are set ahead of time, so they show even on a day the device can't reach your Ledger. {mac ? 'On a Mac the app checks every half hour while it is running, so the others are not instant, and a new bill is only picked up while the app is open.' : 'The others arrive the next time the app is opened or iOS lets it check in the background, so they are not instant.'}
            Removing this device below takes the key away, which switches these off as well.
          </Tuck>
          {!notify.allowed && <p className="sub over">Notifications for Ledger are switched off in this device's own settings. Allow them there, then check this box again.</p>}
        </div>
      )}
      {here && bridge()?.icloud && (
        <div className="phone-lock" data-go="phone-icloud">
          <div className="add-actions"><button type="button" onClick={() => tell({ type: 'icloud' })}>iCloud Backup…</button></div>
          <p className="sub">
            This Ledger is kept on this {mac ? 'Mac' : 'device'} alone, so a backup is its safety net. It can keep a copy in your own iCloud: off until you switch it on, locked on this {mac ? 'Mac' : 'device'} before it leaves, and iCloud is Apple's computers, not yours.
          </p>
        </div>
      )}
      {mac ? (
        <p className="sub first">
          The menu bar figure puts {s?.title ? s.title.toLowerCase() : 'what is left before payday'} at the top of this Mac's screen while Ledger is running; click it for what is in checking and the day the figures are for.
          To do that the Mac keeps a key that opens those figures and nothing else: no transactions, no account names, no way to change anything.
          {' '}Anyone who can see your screen can see it, so leave it off if that matters.
        </p>
      ) : (
        <p className="sub first">
          The widget puts three figures on this phone's home screen: {s?.title ? s.title.toLowerCase() : 'what is left before payday'}, what is in checking, and the day they are for.
          To do that the phone keeps a key that opens those figures and nothing else: no transactions, no account names, no way to change anything.
          {' '}Anyone who can see your home screen can see the widget, so leave it off if that matters.
        </p>
      )}
      {here ? (
        <div className="add-actions">
          {on
            ? <button type="button" onClick={() => remove(mine!)}>{mac ? 'Take it out of the menu bar' : 'Switch the widget off on this phone'}</button>
            : <button type="button" className="primary" disabled={busy} onClick={turnOn}>{busy ? 'Switching on…' : mac ? "Show it in this Mac's menu bar" : 'Switch the widget on for this phone'}</button>}
        </div>
      ) : (
        <p className="sub">Open Ledger's iPhone or Mac app and come to this section there to switch it on. From here you can remove a device.</p>
      )}
      {on && mac && <p className="sub good">On. Look at the right-hand end of the menu bar.{s && s.amount != null ? ` It will read about ${cents(s.amount)}.` : ''}</p>}
      {on && !mac && <p className="sub good">On. Add it from the home screen: touch and hold an empty spot, tap Edit, Add Widget, and choose Ledger.{s && s.amount != null ? ` It will read ${cents(s.amount)}, ${s.note.charAt(0).toLowerCase() + s.note.slice(1)}.` : ''}</p>}
      {err && <p className="sub bad">{err}</p>}
      {data.keys.length > 0 && (
        <div className="rows">
          {data.keys.map((k: any) => (
            <div className="row" key={k.id}>
              <span className="grow wrap">{k.name}{k.id === mine && here ? (mac ? ' (this Mac)' : ' (this phone)') : ''}<small>Added {when(k.created_at)} · last asked {when(k.last_used)}</small></span>
              <button type="button" className="link" onClick={() => remove(k.id)}>Remove</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
