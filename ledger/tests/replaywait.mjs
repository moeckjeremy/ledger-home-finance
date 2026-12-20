// Loaded ahead of a test Ledger (NODE_OPTIONS=--import), never by Ledger itself: the replay's request for the position
// named in REPLAY_WAIT_AT waits, as one waiting on a slow answer would, until the test puts "replay-go" beside the
// Ledger. "replay-waiting" there says it has begun waiting.
import fs from 'node:fs';
import path from 'node:path';
const at = process.env.REPLAY_WAIT_AT;
const orig = globalThis.fetch;
globalThis.fetch = async function (url, init) {
  if (at != null && String(init?.headers?.['x-ledger-replay'] || '').split(':')[2] === at) {
    const dir = process.env.LEDGER_DATA_DIR;
    fs.writeFileSync(path.join(dir, 'replay-waiting'), String(Date.now()));
    while (!fs.existsSync(path.join(dir, 'replay-go'))) await new Promise((go) => setTimeout(go, 20));
  }
  return orig(url, init);
};
