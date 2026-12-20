// A bank connection whose access was turned off (SimpleFIN answers 403) says so in its status, and a waiting tap is then
// not offered "Ignore, my bank will add it": nothing will come in until a new token. A failed update of any other kind
// is retried, so the choice stays. A throwaway Ledger in a temporary folder and a stand-in bank on this machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('access refused hides leaving a tap to the bank; any other failed update keeps it', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ledger-bankrefused-'));
  process.env.LEDGER_DATA_DIR = dir;
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let answer = 403;
  let bankBody = 'no';
  const bank = createServer((req, res) => { req.resume(); res.writeHead(answer, { 'content-type': answer === 200 ? 'application/json' : 'text/plain' }); res.end(answer === 200 ? bankBody : 'no'); });
  await new Promise((r) => bank.listen(0, '127.0.0.1', r));
  t.after(() => { bank.closeAllConnections(); bank.close(); });
  const { setSetting } = await import('../server/db.js');
  const simplefin = await import('../server/simplefin.js');
  const { bankWillAdd } = await import('../src/heldMatch.ts');
  setSetting('simplefin_access', `http://u:p@127.0.0.1:${bank.address().port}/simplefin`);
  // Each reading's failure is kept the way the server's routes keep it.
  const read = async () => {
    try { await simplefin.sync('hand'); setSetting('simplefin_last_error', ''); }
    catch (e) { setSetting('simplefin_last_error', e.message); }
  };

  await read();
  let s = simplefin.status();
  assert.equal(s.lastError, simplefin.REFUSED, 'a 403 is kept as the refusal');
  assert.equal(s.refused, true);
  assert.equal(bankWillAdd(s), false, 'access turned off: no download will bring the purchase in');

  answer = 500;
  await read();
  s = simplefin.status();
  assert.ok(s.lastError && s.lastError !== simplefin.REFUSED, 'another failure is kept as itself');
  assert.equal(s.refused, undefined);
  assert.equal(bankWillAdd(s), true, 'a failed update is tried again, so the bank can still add it');

  answer = 403;
  await read();
  assert.equal(simplefin.status().refused, true);
  answer = 200;
  bankBody = JSON.stringify({ errors: [], accounts: [] });
  await read();
  s = simplefin.status();
  assert.equal(s.refused, undefined, 'a good update after a refusal clears it');
  assert.equal(bankWillAdd(s), true);

  // The connection is the Ledger's; the card tapped may be an account kept by hand, which no update brings in.
  const { db } = await import('../server/db.js');
  const { cardFromBank } = await import('../server/tap.js');
  const add = db.prepare('INSERT INTO accounts (name, institution, type, balance, manual, sfin_id) VALUES (?, ?, ?, 0, ?, ?)');
  add.run('Sapphire Preferred', 'Chase', 'credit', 0, 'sf-1');
  add.run('Everyday Debit', 'Corner Credit Union', 'checking', 1, null);
  add.run('Rewards Visa', 'Harbor Bank', 'credit', 0, 'sf-2');
  add.run('Rewards Visa', 'Added by you', 'credit', 1, null);
  assert.equal(cardFromBank('Sapphire Preferred'), true, 'an account the bank sends');
  assert.equal(cardFromBank('Everyday Debit Card'), false, 'an account kept by hand: the choice is not offered');
  assert.equal(cardFromBank('Rewards Visa'), null, 'two accounts of that name, one from the bank and one by hand: unsettled');
  assert.equal(cardFromBank('Gift Card'), null, 'a name that fits nothing: unsettled');
  assert.equal(cardFromBank(''), null);
});
