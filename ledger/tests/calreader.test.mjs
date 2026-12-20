// The class calendar's account password goes only to the server the household typed in: never along a redirect, and
// never to a calendar address the server's own listing names on another server. The side gig's calendar link is read
// under server/safefetch.js's rules like every other address a household types. Two made-up servers on this machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startLedger } from './helpers.mjs';

function server(handler) {
  return new Promise((resolve) => {
    const seen = [];
    const s = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { seen.push({ method: req.method, url: req.url, auth: req.headers.authorization || '' }); handler(req, res); }); });
    s.listen(0, '127.0.0.1', () => resolve({ s, seen, url: `http://127.0.0.1:${s.address().port}` }));
  });
}

test('the class calendar sends its password only to the server typed in', async (t) => {
  const other = await server((_q, r) => { r.writeHead(207, { 'content-type': 'application/xml' }); r.end('<d:multistatus xmlns:d="DAV:"></d:multistatus>'); });
  const listing = (href) => `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>${href}</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><c:calendar/></d:resourcetype></d:prop></d:propstat></d:response></d:multistatus>`;
  const home = await server((q, r) => {
    if (q.method === 'PROPFIND') { r.writeHead(207, { 'content-type': 'application/xml' }); return r.end(listing(`${other.url}/dav.php/calendars/x/cal/`)); }
    r.writeHead(207, { 'content-type': 'application/xml' }); r.end('<d:multistatus xmlns:d="DAV:"></d:multistatus>');
  });
  const bounce = await server((_q, r) => { r.writeHead(302, { location: `${other.url}/dav.php/calendars/x/` }); r.end(); });
  t.after(() => { other.s.close(); home.s.close(); bounce.s.close(); });
  const L = await startLedger();
  t.after(() => L.stop());
  await L.call('POST', '/api/vipkid/connect', { server: home.url, user: 'sample', password: 'made-up-password' });
  assert.ok(home.seen.some((x) => x.method === 'PROPFIND' && x.auth), 'the server typed in was asked, with the account');
  await L.call('POST', '/api/vipkid/connect', { server: bounce.url, user: 'sample', password: 'made-up-password' });
  assert.ok(bounce.seen.length > 0, 'the redirecting server was asked');
  assert.deepEqual(other.seen, [], 'nothing, and no password, ever reached another server');
});

test('the side gig\'s calendar link is read through the shared address rules', async () => {
  // Imported here, so the database it opens must be a throwaway one, never the folder's own data/.
  process.env.LEDGER_DATA_DIR = (await import('node:fs')).mkdtempSync((await import('node:path')).join((await import('node:os')).tmpdir(), 'ledger-cal-'));
  const { fetchText } = await import('../server/gigpay.js');
  const cal = await server((_q, r) => { r.writeHead(200, { 'content-type': 'text/calendar' }); r.end('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n'); });
  try { assert.match(await fetchText(new URL(cal.url)), /VCALENDAR/); } finally { cal.s.close(); }
});
