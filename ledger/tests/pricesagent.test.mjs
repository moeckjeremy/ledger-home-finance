// Price look-ups say what is asking: Ledger and its version, never a browser. A stand-in price service on this machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

test('the price service is told it is Ledger, with its version', async (t) => {
  const agents = [];
  const svc = http.createServer((q, r) => { agents.push(q.headers['user-agent'] || ''); r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 12.34, currency: 'USD' } }] } })); });
  await new Promise((ok) => svc.listen(0, '127.0.0.1', ok));
  t.after(() => svc.close());
  const first = await startLedger();
  await first.stop({ keep: true });
  const d = new DatabaseSync(path.join(first.dir, 'ledger.db'));
  const acct = d.prepare('SELECT id FROM accounts ORDER BY id LIMIT 1').get().id;
  d.prepare("INSERT INTO holdings (account_id, key, name, symbol, shares, value, cost, manual, updated) VALUES (?, 'k1', 'Sample fund', 'SMPL', 1, 1, 1, 1, 0)").run(acct);
  d.close();
  const L = await startLedger({ LEDGER_PRICES_URL: `http://127.0.0.1:${svc.address().port}/chart` }, { dir: first.dir });
  t.after(() => L.stop());
  assert.equal((await L.call('PUT', '/api/prices', { on: true })).status, 200);
  assert.ok(agents.length > 0, 'the price service was asked');
  for (const a of agents) {
    assert.match(a, /^Ledger\/\S+ \(self-hosted personal finance app\)$/);
    assert.doesNotMatch(a, /Mozilla/);
  }
});
