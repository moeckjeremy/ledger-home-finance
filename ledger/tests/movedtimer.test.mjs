// The bank timer's own refusal on a copy moved to the Ledger app (server/simplefin.js, startAutoSync): the timer asks
// nothing and records nothing, not even the refusal that the update itself would give. Proven with the timer itself,
// moved on by mock time. A throwaway Ledger in a temporary folder and a stand-in bank on this machine.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('the bank timer on a moved copy neither asks the bank nor records a failure', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ledger-movedtimer-'));
  process.env.LEDGER_DATA_DIR = dir;
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let hits = 0;
  const bank = createServer((req, res) => { hits++; req.resume(); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"errors":[],"accounts":[]}'); });
  await new Promise((r) => bank.listen(0, '127.0.0.1', r));
  t.after(() => { bank.closeAllConnections(); bank.close(); });
  const { setSetting, getSetting } = await import('../server/db.js');
  const simplefin = await import('../server/simplefin.js');
  setSetting('simplefin_access', `http://u:p@127.0.0.1:${bank.address().port}/simplefin`);
  setSetting('simplefin_last_sync', '0');
  setSetting('simplefin_last_error', '');
  setSetting('moved_to_app', new Date().toISOString());
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  t.after(() => mock.timers.reset());
  simplefin.startAutoSync();
  mock.timers.tick(20000);              // the first look
  mock.timers.tick(5 * 60000);          // and the next
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.equal(hits, 0, 'nothing reached the bank');
  assert.equal(getSetting('simplefin_last_error') || '', '', 'no failure recorded: the timer itself did not try');
});
