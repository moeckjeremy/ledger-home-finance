import { useEffect, useState } from 'react';
import { api, cents, useData } from './lib';
import { Fold, Tuck, sure, Modal, AiBox, Few } from './ui';
import { setPage, at } from './base';
import { t, plural, locale } from './i18n';

/**
 * Settings, "App Preferences" (was "iPhone app" / "Mac app" until 2026-11-29): the lock and the home-screen widget's switch.
 *
 * Ledger's iPhone app shows these pages inside itself and announces that it is there with
 * `window.ledgerApp`. Switching the widget on makes a key for this phone and hands it straight to
 * the app (`webkit.messageHandlers.ledger`), which keeps it and uses it for the widget's three
 * figures. Any browser can see which phones hold a key and remove one; only the app can make one.
 *
 * Also here since 2026-11-29 (a switch that is easy to find): the app's own lock,
 * which was only on the menu of the app's icon. The app says whether it is on (`ledgerApp.lock`), the
 * switch asks the app to change it (`{ type: 'lock', on }`; switching off asks for Face ID first), and
 * the app answers with `ledger-app-changed`. Nothing about the lock is kept by Ledger itself.
 */
type Bridge = { move?: boolean; tap?: { on: boolean; proven?: boolean; pending: number; last?: string; held?: { id: string; merchant: string; card: string; at: number; choices?: { id: number; name: string }[] }[]; cards?: { card: string; id: string }[] }; mac?: boolean; version?: string; widgetKeyId?: number | null; lock?: { on: boolean; available: boolean; method: string }; notify?: { on: boolean; allowed: boolean; connected: boolean }; icloud?: boolean };
const bridge = (): Bridge | null => (window as any).ledgerApp || null;
/** Signing in with Face ID, inside the apps, to a Ledger that has a password: what the app says about this device. */
export const appSignIn = (): { can: boolean; kept: boolean; method: string } | null => (bridge() as any)?.signIn ?? null;
// The password just typed at sign-in, held in memory only until the offer to keep it is answered. Never stored by the page.
let typed = '';
export const justTyped = (set?: string) => { if (set !== undefined) typed = set; return typed; };
/** Say something to the app these pages are shown in (nothing happens in a browser). */
export const tellApp = (message: Record<string, unknown>) => tell(message);
/** What the iPhone app says about purchases it is holding for Ledger. */
export const appTaps = () => bridge()?.tap ?? null;
const tell = (message: Record<string, unknown>) => { try { (window as any).webkit?.messageHandlers?.ledger?.postMessage(message); } catch { /* not inside the app */ } };

/** Inside Ledger's iPhone app or its Mac app (both show these pages and can be talked to). */
export const inPhoneApp = () => !!bridge() && !!(window as any).webkit?.messageHandlers?.ledger;
/** Inside the Mac app, which opens outside links in the browser and has a menu bar where the phone has a widget. */
export const inMacApp = () => inPhoneApp() && !!bridge()?.mac;

/** What this device is called on screen: "Mac", "iPad" or "iPhone". An iPad's web view can call itself a Mac, so touch and width decide. */
export const deviceWord = () => (bridge()?.mac ? 'Mac' : (/iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) >= 700)) ? 'iPad' : 'iPhone');
/** "this iPhone", "this iPad" or "this Mac" as a whole phrase, since other languages bend "this" to the word after it. */
export const thisDevice = () => { const d = deviceWord(); return d === 'Mac' ? t('this Mac') : d === 'iPad' ? t('this iPad') : t('this iPhone'); };

/**
 * This device's own notifications, for every place that shows or changes them (they were a little
 * hidden as a checkbox in App Preferences). One piece of state: the app says whether they
 * are on, and they only count as on while the server still lists this device's key. Switching on makes
 * the key first if there is none, then asks the app, which asks iOS for permission.
 */
export function useDeviceNotify() {
  const { data, reload } = useData('/api/glance/keys');
  const [, bump] = useState(0);
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    const changed = () => { setAsking(false); bump((n) => n + 1); };
    addEventListener('ledger-app-changed', changed);
    return () => removeEventListener('ledger-app-changed', changed);
  }, []);
  const b = bridge(), n = b?.notify ?? null, mine = b?.widgetKeyId ?? null;
  const hasKey = !!data && mine != null && data.keys.some((k: any) => k.id === mine);
  const set = async (want: boolean) => {
    setErr(''); setAsking(true);
    try {
      if (want && !hasKey) {
        const r = await api('/api/glance/keys', { method: 'POST', body: { name: deviceWord() } });
        tell({ type: 'widget-on', key: r.key, id: r.id, server: location.origin });
        if (b) b.widgetKeyId = r.id;
        reload(); dispatchEvent(new CustomEvent('ledger-app-changed')); setAsking(true);
      }
      tell({ type: 'notify', on: want });
      // The app answers by changing ledgerApp.notify and saying so; if it never does, stop waiting.
      setTimeout(() => setAsking(false), 8000);
    } catch (x: any) { setErr(x.message); setAsking(false); }
  };
  return { there: inPhoneApp() && !!n, ready: !!data, on: !!n?.on && hasKey, allowed: n?.allowed !== false, asking, err, set };
}

const KINDS: [string, string][] = [['bill', t('A bill coming out tomorrow')], ['bank', t('A bank that stops updating')], ['low', t('Checking forecast to run low')], ['over', t('A category going over budget')], ['amount', t('A purchase that arrived without its amount')]];
const NOTICES = t('A bill coming out tomorrow, a bank that stops updating, checking forecast to run low, or a category going over budget.');

/** Settings, "Notifications", first row, inside the apps only: this device's notices, with their own switch like the email rows have. */
export function DeviceNotify() {
  const d = useDeviceNotify();
  if (!d.there) return null;
  const mac = inMacApp();
  const n = bridge()?.notify as { off?: string[]; hour?: number } | null | undefined;
  return (
    <Fold id="device-notify" go="device-notify-row" title={t('Notifications on {thisDevice}', { thisDevice: thisDevice() })}
      note={d.on ? t('On: bills due tomorrow, a dropped bank, checking running low, a category over budget') : !d.allowed ? t("Off. Allow notifications for Ledger in the {device}'s Settings", { device: deviceWord() }) : t('Off. Switch on to be told on this device, without email')}
      toggle={{ on: d.on, label: t('Notifications on {thisDevice}', { thisDevice: thisDevice() }), disabled: d.asking || !d.ready, set: d.set }}>
      <div className="device-notify">
        {d.on && n?.off && (
          <div className="notify-kinds" data-go="notify-kinds">
            <span className="label">{t('Tell me about')}</span>
            {/* An app too old to know a kind (the app lists `kinds`) doesn't offer its box. */}
            {KINDS.filter(([id]) => id !== 'amount' || ((n as any).kinds || []).includes('amount')).map(([id, label]) => (
              <label className="check" key={id}><input type="checkbox" checked={!n.off!.includes(id)} onChange={(e) => tell({ type: 'notify-set', kind: id, on: e.target.checked })} /> <span>{label}</span></label>
            ))}
            <label className="check"><input type="checkbox" checked={(n as any).badge !== false} onChange={(e) => tell({ type: 'notify-set', badge: e.target.checked })} /> <span>{t("Show a number on the app's icon when something needs fixing")}</span></label>
            <label className="field notify-hour"><span>{t('Tell me about a bill the day before, at')}</span>
              <select value={n.hour ?? 9} onChange={(e) => tell({ type: 'notify-set', hour: Number(e.target.value) })}>
                {[6, 7, 8, 9, 10, 12, 15, 17, 18, 19, 20].map((h) => <option key={h} value={h}>{h === 12 ? t('12 noon') : h < 12 ? t('{h} in the morning', { h }) : h < 17 ? t('{h} in the afternoon', { h: h - 12 }) : t('{h} in the evening', { h: h - 12 })}</option>)}
              </select>
            </label>
          </div>
        )}
        <p className="sub first">{NOTICES} {t('They show names and dates, never amounts, and nothing goes to Apple or anyone else.')}</p>
        <Tuck q={t('How they are made')}>{t('The {device} makes them itself from a short list it asks your own Ledger for; nothing is pushed from anywhere.', { device: deviceWord() })} {mac ? t('The Mac app checks every half hour while it is running.') : t('Bills are set ahead of time; the others arrive the next time the app is opened or iOS lets it check.')} {t('Amounts are left out because a notification can be read on a locked screen. A tap on one opens the page it is about.')}</Tuck>
        {!d.allowed && <p className="sub over">{t("Notifications for Ledger are switched off in this device's own settings. Allow them there, then switch this on again.")}</p>}
        {d.err && <p className="error">{d.err}</p>}
      </div>
    </Fold>
  );
}

/**
 * Offered once per device on the dashboard, inside the apps, to someone whose notifications are off. iOS
 * never asks by itself: an app has to, and people expect to be asked when they first open one, as
 * nearly every app does. So it shows on the FIRST dashboard
 * the device sees, in Ledger's own words, and iOS's question follows only after a yes. The one thing it
 * waits for is the guided tour, when a brand-new household is in the middle of it: it appears the moment
 * the tour ends. "Not now" puts it away for good; Settings still has the switch.
 */
export function NotifyOffer() {
  const d = useDeviceNotify();
  const [, redraw] = useState(0);
  let state = '', touring = false;
  try { state = localStorage.getItem('ledger-notify-offer') || ''; touring = localStorage.getItem('ledger-tour-due') === '1' || !!document.querySelector('.tour-layer'); } catch { /* private window */ }
  const waiting = d.there && d.ready && !d.on && state !== 'done' && touring;
  // While the tour is in the way, look again every couple of seconds so the offer appears when it ends.
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => redraw((n) => n + 1), 2000);
    return () => clearInterval(t);
  }, [waiting]);
  if (!d.there || !d.ready || d.on || state === 'done' || touring) return null;
  const put = () => { try { localStorage.setItem('ledger-notify-offer', 'done'); } catch { /* private window */ } redraw((n) => n + 1); };
  return (
    <div className="bank-attention news-notice" role="status" data-go="notify-offer">
      <span className="grow"><b>{t('Get notifications on {thisDevice}?', { thisDevice: thisDevice() })}</b> {t('A bill due tomorrow, a bank that stops updating, checking running low. Names and dates only, never amounts.')}</span>
      <button type="button" className="primary" disabled={d.asking} onClick={async () => { await d.set(true); put(); }}>{t('Turn on')}</button>
      <button type="button" className="link" onClick={put}>{t('Not now')}</button>
    </div>
  );
}

export function PhoneApp() {
  const { data, reload } = useData('/api/glance/keys');
  const [mine, setMine] = useState<number | null>(bridge()?.widgetKeyId ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [lock, setLock] = useState(bridge()?.lock ?? null);
  // Notifications made on the device (iPhone and iPad app only; the app says whether it has them).
  const [notify, setNotify] = useState(bridge()?.notify ?? null);
  const [asking, setAsking] = useState(false);
  // The engine's network bridge (iPhone and iPad app): on unless switched off here.
  const [netBridge, setNetBridge] = useState<{ on: boolean } | null>((bridge() as any)?.netBridge ?? null);
  useEffect(() => {
    const changed = () => { setNetBridge((bridge() as any)?.netBridge ? { ...(bridge() as any).netBridge } : null); setLock(bridge()?.lock ? { ...bridge()!.lock! } : null); setNotify(bridge()?.notify ? { ...bridge()!.notify! } : null); setMine(bridge()?.widgetKeyId ?? null); reload(); setAsking(false); };
    addEventListener('ledger-app-changed', changed);
    return () => removeEventListener('ledger-app-changed', changed);
  }, []);
  if (!data) return null;
  const here = inPhoneApp();
  const mac = inMacApp();
  // The key this phone holds may have been removed from another device.
  const on = here && mine != null && data.keys.some((k: any) => k.id === mine);
  const connect = async () => {
    const name = deviceWord();   // an iPad's web view can call itself a Mac, so the user agent alone named its key "iPhone"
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
  const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : t('not yet'));
  const s = data.sample;
  const net = netBridge;
  return (
    <div className="phone-app" data-go="phone-app">
      {here && lock && (
        <div className="phone-lock" data-go="phone-lock">
          <label className="check"><input type="checkbox" checked={lock.on} disabled={!lock.available} onChange={(e) => tell({ type: 'lock', on: e.target.checked })} /> <span><b>{mac ? t('Lock Ledger on this Mac') : t('Lock Ledger on this phone')}</b></span></label>
          <p className="sub">
            {lock.available
              ? mac
                ? t("Asks for {method} when the app opens, and again after the Mac's screen has been locked or asleep. For a Mac that sits open at home. Switching it off asks for {method} once.", { method: lock.method })
                : t("Asks for {method} when the app opens, and again after it has been out of sight for a minute. Your phone's own lock already protects it; this is for when the phone is unlocked in someone else's hands. Switching it off asks for {method} once.", { method: lock.method })
              : mac ? t('This Mac has nothing for the app to lock with.') : t('This phone has nothing for the app to lock with.')}
          </p>
        </div>
      )}
      {here && notify && (
        <div className="phone-lock" data-go="phone-notify">
          <label className="check"><input type="checkbox" checked={notify.on && on} disabled={asking} onChange={(e) => setNotifications(e.target.checked)} /> <span><b>{t('Notifications on this device')}</b></span></label>
          <p className="sub">
            {t('A bill coming out tomorrow, at 9 in the morning the day before; and, once each, when the bank sync fails, checking is forecast to run low, or a category goes over budget.')}
            {' '}{t('They show names and dates, never amounts, since a notification can be read on a locked screen. A tap on one opens the page it is about.')}
          </p>
          <Tuck q={t('How they are made, and what they need')}>
            {t('The device makes them itself: nothing is pushed from anywhere, and nothing about you goes to Apple or anyone else.')}
            {' '}{t("The app asks your own Ledger now and then, using this device's key, which then also opens that short list of names and dates beside the widget's figures.")}
            {' '}{t("Bills are set ahead of time, so they show even on a day the device can't reach your Ledger.")} {mac ? t('On a Mac the app checks every half hour while it is running, so the others are not instant, and a new bill is only picked up while the app is open.') : t('The others arrive the next time the app is opened or iOS lets it check in the background, so they are not instant.')}
            {' '}{t('Removing this device below takes the key away, which switches these off as well.')}
          </Tuck>
          {!notify.allowed && <p className="sub over">{t("Notifications for Ledger are switched off in this device's own settings. Allow them there, then check this box again.")}</p>}
        </div>
      )}
      {mac ? (
        <p className="sub first">
          {t("The menu bar figure puts {what} at the top of this Mac's screen while Ledger is running; click it for what is in checking and the day the figures are for.", { what: s?.title ? s.title.toLowerCase() : t('what is left before payday') })}
          {' '}{t('To do that the Mac keeps a key that opens those figures and nothing else: no transactions, no account names, no way to change anything.')}
          {' '}{t('Anyone who can see your screen can see it, so leave it off if that matters.')}
        </p>
      ) : (
        <p className="sub first">
          {s && s.bills == null
            ? t("The widget shows a few figures on this phone's Home Screen: {what} and what's in checking.", { what: s?.title ? String(s.title).replace(/^./, (c: string) => c.toLowerCase()) : t('left before payday') })
            : t("The widget shows a few figures on this phone's Home Screen: {what}, what's in checking, and the bills still due before then.", { what: s?.title ? String(s.title).replace(/^./, (c: string) => c.toLowerCase()) : t('left before payday') })}
          {' '}{t('To do that the phone keeps a key that opens those figures and nothing else: no transactions, no account names, no way to change anything.')}
          {' '}{t('Anyone who can see your home screen can see the widget, so leave it off if that matters.')}
        </p>
      )}
      {here ? (
        <div className="add-actions">
          {on
            ? <button type="button" onClick={() => remove(mine!)}>{mac ? t('Take it out of the menu bar') : t('Switch the widget off on this phone')}</button>
            : <button type="button" className="primary" disabled={busy} onClick={turnOn}>{busy ? t('Switching on…') : mac ? t("Show it in this Mac's menu bar") : t('Switch the widget on for this phone')}</button>}
        </div>
      ) : (
        <p className="sub">{t("Open Ledger's iPhone or Mac app and come to this section there to switch it on. From here you can remove a device.")}</p>
      )}
      {on && mac && <p className="sub good">{t('On. Look at the right-hand end of the menu bar.')}{s && s.amount != null ? ' ' + t('It will read about {amount}.', { amount: cents(s.amount) }) : ''}</p>}
      {on && !mac && <p className="sub good">{t('On. Add it from the home screen: touch and hold an empty spot, tap Edit, Add Widget, and choose Ledger.')}{s && s.amount != null ? ' ' + t('It will read {amount}, {note}.', { amount: cents(s.amount), note: s.note.charAt(0).toLowerCase() + s.note.slice(1) }) : ''}</p>}
      {err && <p className="sub bad">{err}</p>}
      {data.keys.length > 0 && (
        <div className="rows">
          {data.keys.map((k: any) => (
            <div className="row" key={k.id}>
              <span className="grow wrap">{k.name}{k.id === mine && here ? ' ' + (mac ? t('(this Mac)') : t('(this phone)')) : ''}<small>{t('Added {added} · last asked {asked}', { added: when(k.created_at), asked: when(k.last_used) })}</small></span>
              <button type="button" className="link" onClick={() => remove(k.id)}>{t('Remove')}</button>
            </div>
          ))}
        </div>
      )}
      {here && appSignIn()?.kept && (
        <div className="phone-lock" data-go="kept-password">
          <label className="check"><input type="checkbox" checked onChange={async () => { if (await sure(t("Forget the password on {thisDevice}? You'll type it the next time you sign in.", { thisDevice: thisDevice() }))) tell({ type: 'forget-password' }); }} /> <span><b>{t('Sign in with {method}', { method: appSignIn()!.method })}</b></span></label>
          <p className="sub">{t('Your password is kept on {thisDevice} only, behind {method}.', { thisDevice: thisDevice(), method: appSignIn()!.method })}</p>
        </div>
      )}
      {here && (bridge() as any)?.access && (bridge() as any).access.state !== 'checking' && (() => {
        const a = (bridge() as any).access as { state: string; days?: number };
        return (
          <div className="phone-access" data-go="phone-access">
            <b>{a.state === 'unlocked' ? t('Ledger is unlocked') : a.state === 'fresh' ? t("Your free trial hasn't started") : a.state === 'expired' ? t('Your free trial has ended') : (a.days ?? 0) <= 0 ? t('Free trial: ends today') : plural(a.days ?? 0, 'Free trial: {n} day left', 'Free trial: {n} days left')}</b>
            <p className="sub">{a.state === 'unlocked'
              ? t('Bought once, for every device on your Apple Account. Thank you.')
              : a.state === 'expired'
                ? t('Your Ledger is safe, and still here to see and download. Unlock it to keep adding and changing things.')
                : t('Everything works during the trial. Unlocking is a one-time purchase, with no subscription.')}</p>
            {a.state !== 'unlocked' && (
              <div className="add-actions">
                <button type="button" className={a.state === 'expired' || a.state === 'fresh' ? 'primary' : undefined} onClick={() => tellApp({ type: 'unlock' })}>{a.state === 'fresh' ? t('Start free trial') : t('Unlock Ledger')}</button>
                <button type="button" onClick={() => tellApp({ type: 'unlock', restore: true })}>{t('Restore a purchase')}</button>
              </div>
            )}
          </div>
        );
      })()}
      {here && !mac && net && (
        // A troubleshooting switch, not an everyday one: tucked at the foot,
        // no word "secure" so off never reads as "insecure", and a line in the open while it is off.
        <div className="phone-lock" data-go="phone-network">
          {!net.on && (
            <p className="sub">{t("Using Ledger's own connection.")} <button type="button" className="link" onClick={() => tell({ type: 'net-bridge', on: true })}>{t('Turn the recommended setting back on')}</button></p>
          )}
          <Tuck q={t("If something isn't working")}>
            <label className="check"><input type="checkbox" checked={net.on} onChange={(e) => tell({ type: 'net-bridge', on: e.target.checked })} /> <span><b>{t('Connect through {system} (recommended)', { system: deviceWord() === 'iPad' ? 'iPadOS' : 'iOS' })}</b></span></label>
            <span className="sub" style={{ display: 'block' }}>{t("Bank updates and AI requests use this {device}'s own connection. Turn this off only if they stop working; it takes effect the next time Ledger opens.", { device: deviceWord() })}</span>
          </Tuck>
        </div>
      )}
      {here && (bridge() as any)?.version && <AboutApp />}
    </div>
  );
}


/** Settings, "Sharing and backups": only inside the apps, for a Ledger kept on the device itself. Three rows that say
 *  what is inside before they are opened (asked for after sharing a Ledger with a partner, so this part reads as
 *  clearly as the rest of Settings, without guessing). Each opens the app's Backups window at that part; what each
 *  row says is on comes from the app (`ledgerApp.backup`). */
/**
 * Inside the apps, for a Ledger on a server: move it onto this device with one button. The page asks its server
 * for the whole Ledger, locked with a one-time password made here and never shown, and hands it to the app.
 * Only when the app says it is safely in place is this copy marked as moved, and the app opens its own.
 */
export const canMoveHere = () => !!bridge()?.move;
export function MoveHere({ hosted }: { hosted: boolean }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const device = deviceWord();
  if (!canMoveHere()) return null;
  const go = async () => {
    setErr('');
    if (!(await sure(t('Move this Ledger onto {thisDevice}? The server copy stays but stops updating from the bank. Everything comes with it, including your bank connection.', { thisDevice: thisDevice() })))) return;
    try {
      setBusy(t('Fetching your Ledger…'));
      const bytes = crypto.getRandomValues(new Uint8Array(24));
      const password = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      const made = await api('/api/export/ledger', { method: 'POST', body: { password, connections: true, forApp: true } });
      const file = new Uint8Array(await (await fetch(at(`/api/export/ledger?token=${made.token}`))).arrayBuffer());
      let text = '';
      for (let i = 0; i < file.length; i += 0x8000) text += String.fromCharCode(...file.subarray(i, i + 0x8000));
      setBusy(t('Saving it on {thisDevice}…', { thisDevice: thisDevice() }));
      const placed = await new Promise<{ ok: boolean; problem: string }>((done) => {
        const heard = (e: Event) => { removeEventListener('ledger-move-placed', heard); done((e as CustomEvent).detail); };
        addEventListener('ledger-move-placed', heard);
        setTimeout(() => { removeEventListener('ledger-move-placed', heard); done({ ok: false, problem: t("This {device} didn't answer. Nothing was changed.", { device }) }); }, 60000);
        tellApp({ type: 'move-here', data: btoa(text), password });
      });
      if (!placed.ok) throw new Error(placed.problem);
      await api('/api/moved', { method: 'POST', body: { on: true } });
      setBusy(t('Opening it…'));
      tellApp({ type: 'move-open' });
    } catch (e: any) { setBusy(''); setErr(e.message || t("That didn't work. Nothing was changed.")); }
  };
  return (
    <div className="move-here" data-go="move-here">
      <p className="sub first">{t('Your Ledger will live on {thisDevice}. It works anywhere, can back up to your own iCloud, and can be used on your other Apple devices.', { thisDevice: thisDevice() })}</p>
      <p className="sub">{hosted ? t("Two things don't come along: AI paid for by your host (you can add your own key), and Ledger's emails. Notifications on {thisDevice} replace the emails.", { thisDevice: thisDevice() }) : t("One thing doesn't come along: Ledger's emails. Notifications on {thisDevice} replace them.", { thisDevice: thisDevice() })}</p>
      <div className="add-actions"><button type="button" className="primary" disabled={!!busy} onClick={go}>{busy || t('Move it to {thisDevice}', { thisDevice: thisDevice() })}</button></div>
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}

export function SharingRows() {
  const read = () => ({ ...((window as any).ledgerApp?.backup || {}) }) as { icloud?: boolean; folder?: boolean; sharing?: boolean; guest?: boolean; following?: boolean; people?: { name: string; canChange: boolean; joined: boolean }[]; last?: number; folderLast?: number; folderName?: string; from?: string };
  const [b, setB] = useState(read);
  useEffect(() => { const again = () => setB(read()); addEventListener('ledger-app-changed', again); return () => removeEventListener('ledger-app-changed', again); }, []);
  if (!bridge()?.icloud) return null;
  const device = deviceWord();
  const others = device === 'Mac' ? t('iPhone and iPad') : device === 'iPad' ? t('iPhone and Mac') : t('iPad and Mac');
  const when = (ms?: number) => { if (!ms) return ''; const d = new Date(ms); const today = d.toDateString() === new Date().toDateString(); return d.toLocaleString(locale(), today ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
  const people = b.people || [];
  const shareNote = b.guest ? `${b.from ? t('Shared with you by {name}.', { name: b.from }) : t('Shared with you.')} ${b.following ? t('You can view it.') : t('You can change things.')}`
    : people.length ? people.map((p) => `${p.name} · ${p.canChange ? t('can change things') : t('can only view')}${p.joined ? '' : ' · ' + t('invited')}`).join('; ')
    : (b as any).via === 'folder' ? t('Anyone with the shared folder and its password can use this Ledger')
    : b.sharing ? t('Let a partner use this Ledger from their own Apple Account, through iCloud')
    : t('Let a partner use this Ledger from their own Apple Account, through iCloud. Needs "Your other devices" switched on first.');
  const devicesNote = b.guest ? t('Use this shared Ledger on your other devices too') : (b as any).via === 'folder' ? t('On · through {folder}', { folder: (b as any).shareFolder || t('a shared folder') }) : b.sharing ? t('On · changes reach your {devices} within seconds', { devices: others }) : t('Use and change this Ledger on your {devices}, through iCloud or a shared folder', { devices: others });
  const backups = b.icloud && b.folder ? t('iCloud and a folder') : b.icloud ? 'iCloud' : b.folder ? t('A folder you chose') : '';
  const lastCopy = Math.max(b.last || 0, b.folderLast || 0);
  const backupNote = backups ? `${backups}${lastCopy ? ' · ' + t('last copy {when}', { when: when(lastCopy) }) : ''}` : t('A locked copy in iCloud or a folder you choose');
  const mark = (path: React.ReactNode) => <svg className="own-mark" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>;
  const row = (go: string, part: string, title: string, note: string, icon: React.ReactNode) => (
    <div className="fold app-row" data-go={go}>
      <button className="fold-head" onClick={() => tell({ type: 'icloud', part })}>
        <span className="grow"><span className="sf-title">{icon}{title}</span><small>{note}</small></span>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
      </button>
    </div>
  );
  return (
    <>
      <h3 className="group-title" data-go="share-rows">{t('Sharing and backups')}</h3>
      {/* In the order they depend on each other: a copy in iCloud, then your own devices, then another person. */}
      {row('share-backups', 'backups', t('Backups'), backupNote, mark(<path d="M7 18.5h10.5a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 7.6 9.2 4.7 4.7 0 0 0 7 18.5z" />))}
      {row('share-devices', 'icloud', t('Your other devices'), devicesNote, mark(<><rect x="3" y="5" width="13" height="9.5" rx="1.5" /><path d="M1.5 18h16" /><rect x="17" y="8.5" width="5.5" height="11" rx="1.4" /><path d="M19 17.5h1.5" /></>))}
      {row('share-someone', 'share', t('Share with someone'), shareNote, mark(<><circle cx="9" cy="8" r="3.2" /><path d="M3 19.5c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" /><circle cx="16.5" cy="9" r="2.6" /><path d="M16 14.2c2.9.1 5 2 5 5.3" /></>))}
    </>
  );
}

/** What any app is expected to say about itself: its version, where privacy is explained, how to report a
 *  problem, and what it is built with. Shown inside the apps, at the foot of App Preferences. */
const BUILT_WITH: [string, string][] = [
  [t('React and React DOM'), 'MIT'], ['Recharts', 'MIT'], ['Express', 'MIT'], ['Nodemailer', 'MIT-0'], ['pdf-lib', 'MIT'], ['PDFKit', 'MIT'],
  ['SimpleWebAuthn', 'MIT'], ['Anthropic SDK', 'Apache 2.0'], ['Node.js', 'MIT'], [t('nodejs-mobile (the engine on iPhone and iPad)'), 'MIT'], [t('sql.js and SQLite'), t('MIT, public domain')],
  [t('Holiday lettering: {fonts}', { fonts: 'Berkshire Swash, Fredoka, Creepster, Limelight, Lobster, Bungee, Suez One, Yatra One, Righteous, Bowlby One, Amiri, Pacifico, Ma Shan Zheng' }), 'SIL Open Font License'],
  [t('Holiday lettering: {fonts}', { fonts: 'Irish Grover, Chewy' }), 'Apache 2.0'], [t('State outlines from the U.S. Census Bureau, by way of us-atlas'), t('public domain, ISC')],
];
/** What Siri can be asked, inside the iPhone and iPad app (Settings, "Apple Pay and Siri"). Each phrase is said
 *  with "in Ledger" at its end (the app's name: change it here and in the lead line if the app is renamed). Keep in step with `LedgerShortcuts` in the app's Intents.swift. */
export const SIRI: [string, string][] = [
  // The phrases stay as the app's Intents.swift says them; only what each does is in the reader's language.
  ["What's left before payday", t('Your money left until payday.')],
  ["What's in checking", t('Your checking balance.')],
  ['What bills are due', t("This week's bills and their total.")],
  ['Add a purchase', t('Asks where and how much, then adds it.')],
  ["What's left in a budget", t('Asks which category, then tells you.')],
  ['Scan a receipt', t('Opens the receipt scanner.')],
];
export const siriHere = () => { const a = bridge() as any; return !!a && !a.mac && Number(a.build) >= 160; };
export function SiriList() {
  const kept = !!(bridge() as any)?.icloud;
  return (
    <AiBox title={t('What you can ask Siri')} go="phone-siri">
      <p className="sub">{t('Say "Hey Siri," then any of these. End each one with "in Ledger".')}</p>
      <div className="siri-list"><Few items={SIRI} word={t('phrases')}>{([say, does]) => <div className="siri-row" key={say}><span className="siri-say">{say}</span><small>{does}</small></div>}</Few></div>
      <Tuck q={t('What these need')}>
        <span className="siri-needs">
          <span>{t('To add purchases, tap "Turn this on" above.')}</span>
          <span>{kept ? t('Siri uses the figures from when you last opened Ledger.') : t('The two figures need the home-screen widget switched on in App Preferences. Bills and budgets are answered for a Ledger kept on {thisDevice}.', { thisDevice: thisDevice() })}</span>
          <span>{t('Ledger sends nothing anywhere to answer.')}</span>
        </span>
      </Tuck>
    </AiBox>
  );
}

function AboutApp() {
  const app = bridge() as any;
  const [open, setOpen] = useState(false);
  return (
    <div className="about-app" data-go="app-version">
      <small className="app-version">{t('Ledger app {version}', { version: app.version })}{app.build ? ' ' + t('(build {build})', { build: app.build }) : ''}</small>
      <div className="about-app-links">
        <button type="button" className="link" onClick={() => setPage('#about/privacy')}>{t('Privacy')}</button>
        <button type="button" className="link" onClick={() => setPage('#about/ask')}>{t('Report a problem')}</button>
        <button type="button" className="link" onClick={() => setOpen(true)}>{t('Licenses')}</button>
      </div>
      {open && (
        <Modal title={t('Licenses')} onClose={() => setOpen(false)}>
          <p className="sub first">{t("Ledger's own code is open, under the Apache License 2.0. It is built with the work of others, each under its own license.")}</p>
          <ul className="about-app-list">{BUILT_WITH.map(([name, license]) => <li key={name}><span>{name}</span><small>{license}</small></li>)}</ul>
          <div className="add-actions"><button className="primary" onClick={() => setOpen(false)}>{t('Done')}</button></div>
        </Modal>
      )}
    </div>
  );
}
