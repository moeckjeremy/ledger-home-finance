// A copy moved to the Ledger app while a bank update is under way (server/simplefin.js, sync): the update stops at once.
// Only the request already sent goes out, nothing in an answer that arrives after the move is kept, and once the copy
// is used here again an update works as before. A throwaway Ledger and a stand-in bank on this machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample, ok, set, service, json, dbRun } from './overlaphelp.mjs';

const day = Math.floor(Date.now() / 1000) - 86400;
const account = { id: 'MOVED-1', name: 'Moved Test Checking', currency: 'USD', balance: '100.00', 'available-balance': '100.00', 'balance-date': day, conn_id: 'c1',
  transactions: [{ id: 'MOVED-T1', posted: day, amount: '-23.45', description: 'Moved Test Shop', payee: 'Moved Test Shop' }] };

test('moved while the first bank answer is on its way: nothing more is asked or kept; used here again, it updates', async (t) => {
  const bank = await service(t, (res, hold, n) => {
    const send = () => json(res, { errors: [], connections: [{ conn_id: 'c1', name: 'Sample Bank' }], accounts: [account] });
    if (n === 1) hold(send); else send();
  });
  const L = await sample(t);
  set(L, { simplefin_access: `http://u:p@127.0.0.1:${new URL(bank.url).port}/simplefin`, simplefin_last_sync: '0' });
  const reading = L.call('POST', '/api/simplefin/sync', {});
  const release = await bank.wait();
  assert.ok((await ok(L, 'POST', '/api/moved', { on: true })).moved);
  release();
  await reading;
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(bank.hits(), 1, `only the request already sent: ${bank.hits()}`);
  const kept = () => dbRun(L, (d) => ({ accounts: d.prepare("SELECT COUNT(*) n FROM accounts WHERE sfin_id = 'MOVED-1'").get().n, txs: d.prepare("SELECT COUNT(*) n FROM transactions WHERE sfin_id = 'MOVED-1:MOVED-T1'").get().n }));
  assert.deepEqual(kept(), { accounts: 0, txs: 0 }, 'nothing from the late answer was kept');
  // Used here again: an update asks the bank and keeps what it sends.
  await ok(L, 'POST', '/api/moved', { on: false });
  const r = await L.call('POST', '/api/simplefin/sync', {});
  assert.equal(r.status, 200, r.text);
  assert.ok(bank.hits() > 1, 'the bank was asked again');
  assert.deepEqual(kept(), { accounts: 1, txs: 1 }, 'and what it sent was kept');
});
