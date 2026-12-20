// Connecting the class calendar, or choosing a side gig's calendar, is tried before anything is kept: details that
// don't work leave the ones that did, an answer that arrives after another Ledger was brought in keeps nothing in it,
// and details that work are kept and read. The calendars are stand-ins on this machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample, ok, set, setting, dbRun, service, across } from './overlaphelp.mjs';

const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
const soon = Date.now() + 3 * 86400000;
const event = (uid, at) => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART:${stamp(at)}\r\nDTEND:${stamp(at + 25 * 60000)}\r\nSUMMARY:Sample class\r\nEND:VEVENT\r\n`;
const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${event('one@sample', soon)}${event('two@sample', soon + 86400000)}END:VCALENDAR\r\n`;
const xml = (res, body) => { res.writeHead(207, { 'content-type': 'application/xml' }); res.end(body); };
const listing = '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/dav.php/calendars/sample/classes/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><c:calendar/></d:resourcetype></d:prop></d:propstat></d:response></d:multistatus>';
const report = `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/dav.php/calendars/sample/classes/a.ics</d:href><d:propstat><d:prop><c:calendar-data>${ics}</c:calendar-data></d:prop></d:propstat></d:response></d:multistatus>`;
// A class calendar server: the account listing first, then the classes.
const davAnswer = (res, n) => xml(res, n % 2 === 1 ? listing : report);
const refused = (res) => { res.writeHead(401); res.end(); };
const classes = (L) => dbRun(L, (d) => d.prepare('SELECT COUNT(*) n FROM vk_classes').get().n);
const connectClasses = (L, s, password = 'made-up-password') => L.call('POST', '/api/vipkid/connect', { server: s.url, user: 'sample', password });

test('class calendar: details that work are kept and the classes read', async (t) => {
  const s = await service(t, (res, _hold, n) => davAnswer(res, n));
  const L = await sample(t);
  const r = await connectClasses(L, s);
  assert.equal(r.status, 200, r.text);
  assert.equal(setting(L, 'vk_server'), s.url);
  assert.equal(setting(L, 'vk_user'), 'sample');
  assert.equal(classes(L), 2);
});
test('class calendar: details that are refused leave the ones that worked, and keep nothing', async (t) => {
  let refuse = false;
  const s = await service(t, (res, _hold, n) => (refuse ? refused(res) : davAnswer(res, n)));
  const L = await sample(t);
  await ok(L, 'POST', '/api/vipkid/connect', { server: s.url, user: 'sample', password: 'made-up-password' });
  const before = ['vk_server', 'vk_user', 'vk_password', 'vk_last_sync'].map((k) => setting(L, k));
  refuse = true;
  const r = await L.call('POST', '/api/vipkid/connect', { server: s.url, user: 'someone-else', password: 'wrong-password' });
  assert.equal(r.status, 400, r.text);
  assert.deepEqual(['vk_server', 'vk_user', 'vk_password', 'vk_last_sync'].map((k) => setting(L, k)), before);
  assert.equal(classes(L), 2);
});
test('class calendar: details answered after another Ledger was brought in keep nothing in it, and read no further', async (t) => {
  const r = await across(t, {
    standIn: (t) => service(t, (res, hold, n) => (n === 1 ? hold(() => xml(res, listing)) : davAnswer(res, n))),
    prepare: () => {},
    start: (L, s) => connectClasses(L, s),
  });
  assert.equal(r.status, 409, r.text);
});

const gigOn = (L) => set(L, { gig_on: '1', gig_name: 'Sample gig' });
const choose = (L, url) => L.call('PUT', '/api/gig/pay', { gig: 0, mode: 'sessions', calendar: url });
const calendar = (res) => { res.writeHead(200, { 'content-type': 'text/calendar' }); res.end(ics); };
const gigRow = (L) => dbRun(L, (d) => ({ ...d.prepare('SELECT cal, ics, cal_at FROM gig_pay WHERE gig = 0').get() }));
const sessions = (L) => dbRun(L, (d) => d.prepare('SELECT COUNT(*) n FROM gig_sessions WHERE gig = 0').get().n);

test('gig calendar: an address that works is kept and its sessions read', async (t) => {
  const s = await service(t, (res) => calendar(res));
  const L = await sample(t);
  gigOn(L);
  const r = await choose(L, `${s.url}/work.ics`);
  assert.equal(r.status, 200, r.text);
  assert.equal(gigRow(L).ics, `${s.url}/work.ics`);
  assert.equal(sessions(L), 2);
});
test('gig calendar: an address that fails leaves the one that worked, and keeps nothing', async (t) => {
  const s = await service(t, (res) => calendar(res));
  const bad = await service(t, (res) => { res.writeHead(404); res.end(); });
  const L = await sample(t);
  gigOn(L);
  await ok(L, 'PUT', '/api/gig/pay', { gig: 0, mode: 'sessions', calendar: `${s.url}/work.ics` });
  const before = gigRow(L);
  const r = await choose(L, `${bad.url}/other.ics`);
  assert.equal(r.status, 400, r.text);
  assert.deepEqual(gigRow(L), before);
  assert.equal(sessions(L), 2);
});
test('gig calendar: an address answered after another Ledger was brought in keeps nothing in it', async (t) => {
  const r = await across(t, {
    standIn: (t) => service(t, (res, hold) => hold(() => calendar(res))),
    prepare: (L) => gigOn(L),
    start: (L, s) => choose(L, `${s.url}/work.ics`),
  });
  assert.equal(r.status, 409, r.text);
});
