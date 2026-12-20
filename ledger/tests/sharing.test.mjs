// A Ledger shared between devices (the apps' whole-file copies): when another device's newer copy is taken in,
// the changes this device made meanwhile are made again on top of it (server/localmark.js), so both survive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { startLedger } from './helpers.mjs';

const SECRET = 'test-secret-test-secret-test-secret-42';
const today = () => new Date().toISOString().slice(0, 10);

test('changes made here survive taking in another device\'s copy that lacks them', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET, LEDGER_REPLAY_NEXT: '1' });
  t.after(() => L.stop());
  const cats = (await L.call('GET', '/api/categories')).body;
  const expense = (Array.isArray(cats) ? cats : cats.categories).find((c) => c.kind === 'expense');
  const accounts = (await L.call('GET', '/api/accounts')).body;
  const cash = (accounts.accounts || accounts).find((a) => a.type === 'cash');
  const add = await L.call('POST', '/api/transactions', { date: today(), merchant: 'Made on this device', amount: 12.34, category_id: expense.id, account_id: cash.id });
  assert.equal(add.status, 200, add.text);
  const id = add.body.id ?? add.body.transaction?.id;
  const cat = await L.call('POST', '/api/categories', { name: 'Made here too', icon: '🧪' });
  assert.equal(cat.status, 200, cat.text);
  // The other device's copy doesn't have them: take them out underneath the running Ledger.
  const db = new DatabaseSync(path.join(L.dir, 'ledger.db'));
  db.prepare('DELETE FROM transactions WHERE id = ?').run(id);
  db.prepare("DELETE FROM categories WHERE name = 'Made here too'").run();
  db.close();
  const gone = await L.call('GET', `/api/transactions?q=${encodeURIComponent('Made on this device')}`);
  assert.equal(JSON.stringify(gone.body).includes('Made on this device'), false, 'gone before the replay');
  const r = await L.call('POST', '/api/local/replay', { since: 0 });
  assert.equal(r.status, 200, r.text);
  // The purchase is made again by itself; a category is held and listed to enter again (server/replayroutes.js, REPLAY).
  assert.deepEqual([r.body.done, r.body.failed], [1, 1], JSON.stringify(r.body));
  assert.ok(r.body.what.some((w) => w.includes('Made here too')), JSON.stringify(r.body));
  const back = await L.call('GET', `/api/transactions?q=${encodeURIComponent('Made on this device')}`);
  assert.ok(JSON.stringify(back.body).includes('Made on this device'), 'the purchase was made again');
  const cats2 = (await L.call('GET', '/api/categories')).body;
  assert.ok(!(Array.isArray(cats2) ? cats2 : cats2.categories).some((c) => c.name === 'Made here too'), 'the category is listed, not made');
});

test('the replay routes refuse anyone without the app\'s secret', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET, LEDGER_REPLAY_NEXT: '1' });
  t.after(() => L.stop());
  const r = await fetch(`${L.url}/api/local/replay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 401);
});

test('the data\'s shape marker is set at start-up and answered with the data version', async (t) => {
  const L = await startLedger({ LEDGER_LOCAL_SECRET: SECRET, LEDGER_REPLAY_NEXT: '1', NODE_ENV: 'production' });
  t.after(() => L.stop());
  const v = await L.call('GET', '/version.json');
  if (v.status !== 200) return t.skip('version.json needs a built copy (npm run build)');
  assert.equal(typeof v.body.data, 'number');
  assert.ok('shape' in v.body);
});
