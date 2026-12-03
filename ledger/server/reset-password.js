// A forgotten Ledger password, for the person who runs the server. Run on the machine that hosts Ledger:
//
//   docker exec -it ledger node server/reset-password.js --yes
//
// It removes the first sign-in's password and signs every device out. Nothing else is touched: every figure,
// the bank connection and any other adult's own sign-in stay as they are. Then open Ledger from a device on
// your home network and choose a new password under Settings; until you do, anyone on that network could.
// Only someone who can already run commands on the host can run this, which is the point: it needs no secret.
import { db, getSetting, setSetting } from './db.js';

if (!process.argv.includes('--yes')) {
  console.log('This removes the Ledger password and signs every device out. Your figures are not touched.');
  console.log('Afterward, open Ledger on your home network straight away and set a new password in Settings.');
  console.log('To go ahead, run it again with --yes at the end.');
  process.exit(1);
}
const had = getSetting('password_hash') !== '';
setSetting('password_hash', '');
for (const key of ['reset_hash', 'reset_until']) setSetting(key, '');
const out = db.prepare('DELETE FROM sessions').run().changes;
console.log(had ? 'The password is removed.' : 'No password was set.');
console.log(`Signed out ${out} device${out === 1 ? '' : 's'}.`);
console.log('Now open Ledger from a device on your home network and set a new password in Settings.');
process.exit(0);
