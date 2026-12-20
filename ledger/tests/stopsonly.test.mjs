// While the App Store app is view-only, a request that only takes a connection, a saved key or a way in out of Ledger,
// or switches off something that reaches outside it, is let through; the same address used to add, replace or switch
// on is not. And every such control the pages have is on the list: the pages are read for their removal calls, so a
// new one that is forgotten fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { stopsOnly } from '../src/stopsOnly.ts';

test('removing and switching off are let through; adding, replacing and switching on are not', () => {
  const yes = [
    ['POST', '/api/simplefin/disconnect'], ['POST', '/api/vipkid/disconnect'], ['POST', '/api/vipkid/disconnect', {}],
    ['DELETE', '/api/recap/key'], ['DELETE', '/api/logos/key'], ['DELETE', '/api/mail/password'], ['DELETE', '/api/home-value/key'],
    ['DELETE', '/api/taps/3'], ['DELETE', '/api/glance/keys/12'], ['DELETE', '/api/passkeys/AbC-_123'],
    ['PUT', '/api/ai/other', { on: false }], ['PUT', '/api/ai/included', { on: false }], ['PUT', '/api/update', { on: false }], ['PUT', '/api/logos/finder', { on: false }], ['PUT', '/api/mail', { on: false }], ['PUT', '/api/alerts', { on: false }], ['PUT', '/api/paystub/remind', { on: false }],
    ['PUT', '/api/settings', { logos_off: '1' }], ['PUT', '/api/gig/pay', { gig: 2, calendar: '' }],
  ];
  for (const [m, u, b] of yes) assert.equal(stopsOnly(m, u, b), true, `${m} ${u} ${JSON.stringify(b ?? null)}`);
  const no = [
    ['PUT', '/api/ai/other', { on: true }], ['PUT', '/api/ai/other', { on: false, key: 'x' }], ['PUT', '/api/ai/other', { service: 'x', key: 'k' }], ['PUT', '/api/ai/other'], ['PUT', '/api/ai/other', [false]],
    ['PUT', '/api/ai/included', { on: 0 }], ['PUT', '/api/alerts', { on: true }], ['PUT', '/api/alerts', { on: false, low: 50 }], ['PUT', '/api/alerts', { low: 50 }], ['PUT', '/api/paystub/remind', { on: true }], ['PUT', '/api/paystub/remind', {}], ['PUT', '/api/update', { on: 'false' }], ['PUT', '/api/mail', { on: false, to: ['x@example.com'] }], ['PUT', '/api/mail', { password: 'p' }],
    ['PUT', '/api/settings', { logos_off: '0' }], ['PUT', '/api/settings', { logos_off: '1', currency: 'EUR' }], ['PUT', '/api/settings', { currency: 'EUR' }],
    ['PUT', '/api/gig/pay', { gig: 2, calendar: 'https://example.com/a.ics' }], ['PUT', '/api/gig/pay', { gig: 2, calendar: '', rate: 5 }], ['PUT', '/api/gig/pay', { gig: 2 }],
    ['PUT', '/api/logos/key', { key: 'k' }], ['PUT', '/api/recap/key', { key: 'k' }], ['POST', '/api/vipkid/connect', { user: 'u', password: 'p' }], ['POST', '/api/simplefin/connect', { token: 't' }],
    ['POST', '/api/simplefin/disconnect', { also: 1 }], ['POST', '/api/taps', { name: 'x' }], ['POST', '/api/glance/keys', { name: 'x' }], ['POST', '/api/passkeys', {}],
    ['DELETE', '/api/transactions/5'], ['DELETE', '/api/accounts/1'], ['DELETE', '/api/goals/1'], ['DELETE', '/api/taps/3/extra'], ['DELETE', '/api/recap/key/'], ['DELETE', '/API/recap/key'],
    ['POST', '/api/transactions', { merchant: 'x' }], ['GET', '/api/recap/key'], [undefined, '/api/recap/key'],
  ];
  for (const [m, u, b] of no) assert.equal(stopsOnly(m, u, b), false, `${m} ${u} ${JSON.stringify(b ?? null)}`);
});

test('every control in the pages that removes a connection, a key or a way in is on the list', () => {
  const src = new URL('../src/', import.meta.url).pathname;
  const files = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
  const text = files(src).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  // Each DELETE the pages make to an address that names a key, a password or a way in.
  const deletes = [...text.matchAll(/api\((['`])([^'`]+)\1, \{ method: 'DELETE'/g)].map((m) => m[2]).filter((u) => /\/key$|\/keys\/|password|passkeys|\/taps\//.test(u));
  assert.ok(deletes.length >= 6, `found the pages' removal calls (${deletes.length})`);
  for (const u of deletes) assert.equal(stopsOnly('DELETE', u.replace(/\$\{[^}]+\}/g, '7')), true, `DELETE ${u} is let through`);
  // Each "disconnect" the pages post.
  const stops = [...text.matchAll(/['`](\/api\/[a-z-]+\/disconnect)['`]/g)].map((m) => m[1]);
  assert.ok(stops.includes('/api/simplefin/disconnect') && stops.includes('/api/vipkid/disconnect'));
  for (const u of new Set(stops)) assert.equal(stopsOnly('POST', u), true, `POST ${u} is let through`);
  // And lib.ts asks this list.
  assert.match(fs.readFileSync(path.join(src, 'lib.ts'), 'utf8'), /stopsOnly\(init\?\.method, url, init\?\.body\)/);
});
