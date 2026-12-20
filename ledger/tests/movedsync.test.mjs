// A copy moved to the Ledger app asks nothing of the bank, whoever asks: the update itself refuses (server/simplefin.js,
// sync), so the timer, "Check again" and anything added later all stop there. Used here again, it asks once more.
// A throwaway Ledger in a temporary folder and a stand-in bank on this machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('a moved copy refuses every bank update, the timer\'s included, until it is used here again', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ledger-moved-'));
  process.env.LEDGER_DATA_DIR = dir;
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let hits = 0;
  const bank = createServer((req, res) => { hits++; req.resume(); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ errors: [], connections: [], accounts: [] })); });
  await new Promise((r) => bank.listen(0, '127.0.0.1', r));
  t.after(() => { bank.closeAllConnections(); bank.close(); });
  const { db, setSetting, forgetSettings } = await import('../server/db.js');
  const simplefin = await import('../server/simplefin.js');
  setSetting('simplefin_access', `http://u:p@127.0.0.1:${bank.address().port}/simplefin`);
  setSetting('moved_to_app', new Date().toISOString());
  for (const by of ['auto', 'hand', 'connect']) {
    await assert.rejects(simplefin.sync(by), (e) => e.moved === true && e.message === simplefin.MOVED_NOTE, by);
  }
  assert.equal(hits, 0, 'nothing reached the bank while moved');
  db.prepare("DELETE FROM settings WHERE key = 'moved_to_app'").run();
  forgetSettings();
  await simplefin.sync('hand').catch(() => null);
  assert.ok(hits > 0, 'used here again, the bank is asked');
});
