// Fetching an address a person typed (a team's website, for the team look), under the same rules as the
// side gig's calendar link (server/gigpay.js): the address actually connected to is checked as the
// connection is made, and again on each of at most five redirects, so a redirect or a name that changes its
// answer can't get round them. A copy someone else hosts (a setup code) reads https on port 443 only and
// refuses private, loopback, link-local, carrier-grade and IPv6-local ranges; the Home Assistant app may
// read the household's own network but never the Supervisor or itself; a copy on its owner's own machine
// may read anything. Nothing fetched is ever put in an error message.
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { promises as dns } from 'node:dns';
import { fail } from './i18n.js';

const HOSTED = () => !!process.env.LEDGER_SETUP_CODE;
const ADDON = () => process.env.LEDGER_INGRESS === '1';
function v4(ip) {
  const t = String(ip).replace(/^\[|\]$/g, '');
  const m = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/i.exec(t);
  if (m) return m.slice(1).map(Number);
  const h = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(t);
  if (!h) return null;
  const hi = parseInt(h[1], 16), lo = parseInt(h[2], 16);
  return [hi >> 8, hi & 255, lo >> 8, lo & 255];
}
function refused(ip) {
  const a = v4(ip), six = String(ip).toLowerCase();
  const inner = a ? (a[0] === 172 && a[1] === 30 && (a[2] === 32 || a[2] === 33)) || a[0] === 127 || a[0] === 0 : six === '::1' || six === '::';
  if (ADDON() && inner) return true;
  if (!HOSTED()) return false;
  if (a) return a[0] === 10 || a[0] === 127 || a[0] === 0 || (a[0] === 169 && a[1] === 254) || (a[0] === 192 && a[1] === 168) || (a[0] === 172 && a[1] >= 16 && a[1] <= 31) || (a[0] === 100 && a[1] >= 64 && a[1] <= 127)
    || (a[0] === 198 && (a[1] === 18 || a[1] === 19)) || (a[0] === 192 && a[1] === 0 && a[2] === 0) || a[0] >= 224;
  return six === '::1' || six === '::' || /^f[cd]/.test(six) || /^fe[89ab]/.test(six) || /^64:ff9b:/.test(six);
}
const NOT_ALLOWED = "That address isn't one Ledger can read from here.";

/** An address as typed, made into a web address ("school.org" becomes https://school.org), or null. */
export function webAddress(text) {
  const t = String(text || '').trim().slice(0, 500);
  if (!t || /\s/.test(t)) return null;
  try { const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`); return ['http:', 'https:'].includes(u.protocol) && u.hostname.includes('.') && !u.username ? u : null; } catch { return null; }
}

// The Home Assistant app's own port, on any address: with a port opened on the host, the host's own address and that
// port reach this same Ledger, which the loopback and Supervisor-network refusals alone would not catch (2026-12-09,
// for the own-model address in server/otherai.js).
const ownPort = () => String(Number(process.env.PORT) || 4317);
const portOf = (u) => u.port || (u.protocol === 'https:' ? '443' : '80');

/** The rules on an address before anything connects to it. Throws a plain error (marked `refused`) when it may not be used. */
export function checkAddress(url) {
  const no = (m) => { throw Object.assign(new Error(m), { refused: true }); };
  if (HOSTED() && url.protocol !== 'https:') no('Use an address that starts with https://.');
  if (HOSTED() && url.port && url.port !== '443') no(NOT_ALLOWED);
  if (ADDON() && (/^(supervisor|hassio|homeassistant|localhost)$/i.test(url.hostname) || portOf(url) === ownPort())) no(NOT_ALLOWED);
}

/**
 * One request under these rules, with no redirect followed: { status, location, type, body } (body a Buffer). The
 * address actually connected to is checked as the connection is made. The answer is read in pieces and dropped as soon
 * as it passes `most` bytes (an error marked `tooLarge`); `timeout` is how long the line may stay silent (an error
 * marked `timedOut`). With `onlyOk`, an answer other than 200 is not read at all. Shared by guardedGet and the own-model
 * address of server/otherai.js in the Home Assistant app.
 */
export async function guardedRequest(url, { method = 'GET', headers = {}, body = null, most = 3_000_000, timeout = 20000, onlyOk = false } = {}) {
  checkAddress(url);
  const bare = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(bare) && refused(bare)) throw Object.assign(new Error(NOT_ALLOWED), { refused: true });
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const lookup = (host, opts, cb) => dns.lookup(host, { ...opts, all: true }).then((list) => {
      const bad = list.find((x) => refused(x.address));
      if (bad || !list.length) return cb(Object.assign(new Error(NOT_ALLOWED), { refused: true }));
      return opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
    }, cb);
    const payload = body == null ? null : Buffer.from(body);
    const req = lib.request(url, { method, lookup, timeout, headers: { ...headers, ...(payload ? { 'Content-Length': String(payload.length) } : {}) } }, (r) => {
      const status = r.statusCode || 0;
      if (status >= 300 && status < 400 && r.headers.location) { r.resume(); return resolve({ status, location: r.headers.location }); }
      if (onlyOk && status !== 200) { r.resume(); return resolve({ status }); }
      // Over the limit: refused here and the connection dropped without an error of its own. Passing the error to
      // req.destroy() left it with no listener when the last piece arrived with the end, which stopped the whole
      // server, and the empty body was handed back as if it were the page (found 2026-12-06 by tests/safefetch).
      const chunks = []; let size = 0, over = false;
      r.on('data', (c) => {
        if (over) return;
        size += c.length;
        if (size <= most) return void chunks.push(c);
        over = true; reject(Object.assign(new Error('That is too large to read.'), { plain: true, tooLarge: true })); req.destroy();
      });
      r.on('end', () => { if (!over) resolve({ status, type: String(r.headers['content-type'] || '').split(';')[0].trim().toLowerCase(), body: Buffer.concat(chunks) }); });
      r.on('error', reject);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('That site took too long to answer.'), { plain: true, timedOut: true })));
    req.on('error', reject);
    req.end(payload || undefined);
  });
}

/** What is at an address: { type, body } (a Buffer). At most `most` bytes, 20 seconds, five redirects. */
export async function guardedGet(start, { most = 3_000_000, accept = '*/*' } = {}) {
  let url = start;
  for (let hop = 0; hop < 6; hop++) {
    const here = url;
    const res = await guardedRequest(here, { most, timeout: 20000, onlyOk: true, headers: { Accept: accept, 'User-Agent': 'Ledger-home-finance/1 (self-hosted personal finance app; team look)' } })
      .catch((e) => { throw e.refused || e.plain ? new Error(e.message) : new Error("Ledger couldn't reach that address."); });
    if (res.body) return { type: res.type, body: res.body };
    if (!res.location) throw fail('That site answered with an error ({status}).', { status: res.status });
    let next; try { next = new URL(res.location, here); } catch { throw new Error("Ledger couldn't follow where that address led."); }
    if (!['http:', 'https:'].includes(next.protocol)) throw new Error(NOT_ALLOWED);
    url = next;
  }
  throw new Error('That address redirected too many times.');
}
