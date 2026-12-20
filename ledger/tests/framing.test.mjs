// Ledger's pages may be shown inside another page only where they must be: in the Home Assistant app, inside Home
// Assistant's own frame, which comes from the page's own address. Everywhere else, never.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

const headers = async (L) => { const r = await fetch(L.url + '/api/auth/status'); return { xfo: r.headers.get('x-frame-options'), csp: r.headers.get('content-security-policy') || '' }; };

test('framing: none on an ordinary copy; only the same address in the Home Assistant app', async (t) => {
  const plain = await startLedger({ NODE_ENV: 'production' });
  t.after(() => plain.stop());
  const a = await headers(plain);
  assert.equal(a.xfo, 'DENY');
  assert.match(a.csp, /frame-ancestors 'none'/);
  const ha = await startLedger({ NODE_ENV: 'production', LEDGER_INGRESS: '1' });
  t.after(() => ha.stop());
  const b = await headers(ha);
  assert.equal(b.xfo, 'SAMEORIGIN');
  assert.match(b.csp, /frame-ancestors 'self'/, 'another site can\'t put the add-on in a frame');
});
