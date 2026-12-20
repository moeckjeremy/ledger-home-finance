// A forgotten Ledger password, for the person who runs the server. Run on the machine that hosts Ledger:
//
//   docker exec -it ledger node server/reset-password.js --yes
//
// It replaces the first sign-in's password with a new one of its own making, shown once where the command was run, and signs
// every device out. The first sign-in's passkeys are removed too, since a lost device is the usual reason for a reset
// and its passkey would still sign in. Every figure and the bank connection stay as they are; other adults keep their
// passwords and passkeys, but their devices are signed out too. Sign in with it and choose your own under Settings (it keeps working until then).
// The password is replaced, never just removed: with none, the copy would be open to anyone who could reach it until
// a new one was chosen. Only someone who can already run commands on the host can run this, which is the point: it
// needs no secret.
import crypto from 'node:crypto';
import { db, setSetting } from './db.js';

if (!process.argv.includes('--yes')) {
  console.log('This replaces the Ledger password with a new one that Ledger makes, removes the first sign-in\'s passkeys and signs out every device. Your figures stay as they are.');
  console.log('To go ahead, run it again with --yes at the end.');
  process.exit(1);
}
// Easy to read from a terminal and type on a phone: three groups of four, no look-alike characters.
const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
let once = '';
while (once.length < 14) { const b = crypto.randomBytes(1)[0]; if (b < 248) once += (once.length === 4 || once.length === 9 ? '-' : '') + letters[b % letters.length]; }
// Kept as the server keeps a password (server/auth.js): a salt and the scrypt hash. Written here so the script
// loads nothing of the server but the database.
const salt = crypto.randomBytes(16).toString('hex');
setSetting('password_hash', `${salt}:${crypto.scryptSync(once, salt, 32).toString('hex')}`);
for (const key of ['reset_hash', 'reset_until']) setSetting(key, '');
const out = db.prepare('DELETE FROM sessions').run().changes;
// The passkeys table is made by the server the first time it starts with passkeys; a Ledger without it has none.
const hasKeys = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'passkeys'").get();
const hasPerson = hasKeys && db.prepare('PRAGMA table_info(passkeys)').all().some((c) => c.name === 'person');
const keys = !hasKeys ? 0 : db.prepare(`DELETE FROM passkeys${hasPerson ? ' WHERE COALESCE(person, 0) = 0' : ''}`).run().changes;
console.log(`Ended ${out} sign-in${out === 1 ? '' : 's'}.`);
if (keys) console.log(`Removed ${keys} passkey${keys === 1 ? '' : 's'} from the first sign-in. Add a new one in Settings once you've signed in.`);
console.log('');
console.log(`New password: ${once}`);
console.log('');
console.log('Sign in with it now, then choose your own password in Settings. It won\'t be shown again.');
process.exit(0);
