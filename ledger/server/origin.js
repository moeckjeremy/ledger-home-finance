// Where a request came from.
//
// 1. A request that changes something must come from Ledger's own page or from no page at all. The sign-in cookie
//    is sent on requests from pages of the same site (another port on the same machine, a sibling name), and a
//    POST with no body needs nothing else, so the browser's own account of the sender is checked: `Sec-Fetch-Site`
//    where the browser sends it, `Origin` where it doesn't. A program that is not a browser sends neither and is
//    let through to the sign-in check as before. The doors opened by a key of their own are left alone.
// 2. While a copy has no password yet, it answers only to a name a stranger's page could not have given it: an
//    address in numbers, a name on the home network, or one the household listed. A page elsewhere can point a name
//    of its own at this machine and so read a copy that is still open; that page's name is not on this list. Once a
//    password is set the check stops, since such a page then has no sign-in to ride on.
import net from 'node:net';
import os from 'node:os';
import { claimed, viaIngress } from './auth.js';
import { demoMode } from './demo.js';
import { say } from './i18n.js';

const CHANGES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// The doors with a key of their own: a phone's tap, and the app's own engine. Only these, spelled out: the widget's
// keys are made and removed by a signed-in page, so those requests are checked like any other change.
const KEY_DOORS = /^\/api\/(?:tap\/?$|local(?:\/|$))/;
// Routes are found whatever the letters' case, so the check reads the path the same way.
const pathOf = (req) => String(req.path || '').toLowerCase();
const HOME_NAMES = /\.(?:local|lan|home|home\.arpa|internal|localdomain|ts\.net)$/;
const lower = (v) => String(v || '').trim().toLowerCase();
const nameOf = (host) => lower(host).replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
const behindOurProxy = (req) => viaIngress(req) || String(process.env.LEDGER_SETUP_CODE || '').trim() !== '';
const listed = () => String(process.env.LEDGER_HOSTS || '').split(',').map(nameOf).filter(Boolean);

/** Whether a changing request came from Ledger's own page, or from no page. */
export function ownRequest(req) {
  const site = lower(req.headers['sec-fetch-site']);
  if (site) return site === 'same-origin' || site === 'none';
  const origin = lower(req.headers.origin);
  if (!origin) return true;
  let from;
  try { from = new URL(origin).host; } catch { return false; }
  if (from === lower(req.headers.host)) return true;
  // Behind the proxy Ledger itself sits behind, the page's address is the one the proxy passes on.
  return behindOurProxy(req) && from === lower(String(req.headers['x-forwarded-host'] || '').split(',')[0]);
}

/** Whether a name could only have come from this household's own network. */
export function homeName(host) {
  const name = nameOf(host);
  return name === '' || name === 'localhost' || net.isIP(name) !== 0 || !name.includes('.') || HOME_NAMES.test(name)
    || name === lower(os.hostname()) || listed().includes(name);
}

const refuse = (req, res, status, error) => (pathOf(req).startsWith('/api/') ? res.status(status).json({ error: say(req, error) }) : res.status(status).type('text/plain').send(error));

export function installOrigin(app) {
  app.use((req, res, next) => {
    // A copy still open to whoever reaches it. Not one that waits for a setup code (nothing is open there until the
    // code is given), not one reached through Home Assistant's own sign-in, and not the demo, which is public on purpose.
    const open = !claimed() && !behindOurProxy(req) && !demoMode() && process.env.LEDGER_INGRESS !== '1';
    if (open && !homeName(req.headers.host)) return refuse(req, res, 421, 'Set a password first: open Ledger by its number address on your home network. After that, your own web address works too.');
    if (CHANGES.has(req.method) && pathOf(req).startsWith('/api/') && !KEY_DOORS.test(pathOf(req)) && !ownRequest(req)) return refuse(req, res, 403, "This came from another website, so Ledger didn't act on it.");
    next();
  });
}
