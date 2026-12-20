// Loaded ahead of a test Ledger (`--import`), never by Ledger itself. SIGUSR2 does here what the phone's engine does
// when the app sets a newer Ledger in place (phone-shim/sqlite-phone.js, SIGHUP): it tells everything that the Ledger was
// replaced. The test changes the file itself first, as the newer copy would. A file beside the Ledger says it is done.
import fs from 'node:fs';
import path from 'node:path';
process.on('SIGUSR2', () => {
  process.emit('ledger-data-replaced');
  fs.writeFileSync(path.join(process.env.LEDGER_DATA_DIR, 'replaced-by-test'), String(Date.now()));
});
