// Inside the App Store app, before the free trial starts or after it ends, nothing can be changed (src/lib.ts). One
// kind of change is always let through: taking a connection, a saved key or a way in out of Ledger, or switching
// off something that reaches outside it. Nobody should have to buy Ledger to stop it. Each entry below only ever
// removes or switches off: a request that would add, replace or switch on is never on this list, whatever its
// address, which is why the ones that carry a body are matched on the body too.
type Body = Record<string, unknown> | undefined;
const only = (body: unknown, want: Record<string, unknown>, also: string[] = []) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  const keys = Object.keys(body as object);
  return Object.keys(want).every((k) => (body as any)[k] === want[k]) && keys.every((k) => k in want || also.includes(k));
};
const REMOVES = [
  /^\/api\/recap\/key$/, /^\/api\/logos\/key$/,           // a saved AI or logo key
  /^\/api\/mail\/password$/,                              // the email app password (the summary email stops with it)
  /^\/api\/home-value\/key$/,                             // the home-value key
  /^\/api\/taps\/\d+$/, /^\/api\/glance\/keys\/\d+$/,     // a phone's tap key, a widget's key
  /^\/api\/passkeys\/[^/]+$/,                             // a passkey
];
const STOPS = ['/api/simplefin/disconnect', '/api/vipkid/disconnect'];   // the bank, the class calendar
const OFF = ['/api/ai/other', '/api/ai/included', '/api/update', '/api/logos/finder', '/api/mail', '/api/alerts', '/api/paystub/remind'];   // each takes { on: false }

/** Whether this request only takes something out or switches something off, so it is allowed while view-only. */
export function stopsOnly(method: string | undefined, url: string, body?: unknown): boolean {
  const m = (method || 'GET').toUpperCase();
  if (m === 'DELETE') return REMOVES.some((r) => r.test(url));
  if (m === 'POST') return STOPS.includes(url) && (body === undefined || only(body, {}));
  if (m === 'PUT') {
    if (OFF.includes(url)) return only(body, { on: false });
    if (url === '/api/settings') return only(body, { logos_off: '1' });                 // logos from the internet, off
    if (url === '/api/gig/pay') return only(body as Body, { calendar: '' }, ['gig']);   // stop reading a work calendar
  }
  return false;
}
