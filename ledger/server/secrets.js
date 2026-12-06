// Secrets kept inside the database, sealed with a key kept outside it (2026-12-05, from the strengthening list).
//
// What this protects: a copy of ledger.db that travels without its key (a backup, a file sent to someone) holds no
// bank access. It does not protect against someone who can read the whole data folder, where the key sits too.
//
// The key is ledger.key beside the database (32 random bytes, mode 600, made once with an exclusive create and
// written to disk before the first sealed value is stored), or LEDGER_SECRET_KEY (base64) when given. A sealed value
// reads "enc:v1:" + base64(12-byte iv, 16-byte tag, ciphertext) under AES-256-GCM, with the setting's own name bound
// in as additional data, so a sealed value can't be moved to another setting.
//
// Shipped in two steps (the main builder, 2026-12-05): with SEAL_ON false every read already understands sealed
// values but nothing is sealed, so going back one version never breaks a bank connection. The next release turns
// SEAL_ON on; one version back is then still a build that can read them.
//
// A value that won't open (key missing, changed or damaged) is never cleared, overwritten or sealed again: it is
// reported as "can't be opened", and only connecting a new token replaces it.
//
// A Ledger kept inside the iPhone, iPad or Mac app never seals, on purpose: its copies to iCloud and folders are sealed
// whole already, and a key file here would not travel to the other devices that share it and update from the bank
// too. Don't "fix" that. Anything sealed that reaches one is opened on the way by the whole-Ledger export.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, dbPath, getSetting, forgetSettings } from './db.js';

export const SEAL_ON = process.env.LEDGER_SEAL_ON === '1';   // step two of the roll-out turns this on by default
/** The settings sealed. More (the Anthropic key, the mail password) follow the same way. */
export const SEALED = ['simplefin_access'];
const MARK = 'enc:v1:';
export const inApp = () => process.env.HOST === '127.0.0.1' && (process.env.LEDGER_LOCAL_SECRET || '').length >= 32;
export const keyFile = path.join(path.dirname(dbPath), 'ledger.key');

let key = null, said = false;
const note = (what) => { if (!said) { said = true; console.error(`Sealed settings: ${what}`); } };   // never the value or the key

/** The key, or null. With `make`, one is created if there is none at all; an existing file is never overwritten. */
function theKey(make) {
  if (key) return key;
  if (process.env.LEDGER_SECRET_KEY) {
    const k = Buffer.from(process.env.LEDGER_SECRET_KEY, 'base64');
    if (k.length === 32) return (key = k);
    note('LEDGER_SECRET_KEY is not 32 bytes in base64; nothing is sealed or opened with it.'); return null;
  }
  try {
    const k = fs.readFileSync(keyFile);
    if (k.length === 32) return (key = k);
    note(`${path.basename(keyFile)} is not 32 bytes; it is left as it is, and nothing is sealed or opened with it.`); return null;
  } catch (e) { if (e.code !== 'ENOENT') { note(`${path.basename(keyFile)} can't be read.`); return null; } }
  if (!make) return null;
  try {
    const k = crypto.randomBytes(32);
    const fd = fs.openSync(keyFile, 'wx', 0o600);          // never overwrites an existing key
    try { fs.writeSync(fd, k); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    return (key = k);
  } catch (e) {
    if (e.code === 'EEXIST') return theKey(false);          // made a moment ago by something else: use that one
    note(`${path.basename(keyFile)} couldn't be made; values stay plain.`); return null;
  }
}

export const isSealed = (v) => typeof v === 'string' && v.startsWith(MARK);

/** Sealed for setting `name`, or the plain value when sealing is off, in the apps, or the key can't be had. Never throws. */
export function seal(name, value) {
  if (!value || isSealed(value) || !SEAL_ON || inApp()) return value || '';
  try {
    const k = theKey(true);
    if (!k) return value;
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', k, iv);
    c.setAAD(Buffer.from(name, 'utf8'));
    const body = Buffer.concat([c.update(String(value), 'utf8'), c.final()]);
    return MARK + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
  } catch { note('a value could not be sealed; it stays plain.'); return value; }
}

/** { state: 'none' | 'plain' | 'open' | 'unopenable', value } for a stored value of setting `name`. */
export function open(name, stored) {
  if (!stored) return { state: 'none', value: '' };
  if (!isSealed(stored)) return { state: 'plain', value: stored };
  const k = theKey(false);
  if (!k) return { state: 'unopenable', value: '' };
  try {
    const raw = Buffer.from(stored.slice(MARK.length), 'base64');
    if (raw.length < 29) return { state: 'unopenable', value: '' };
    const d = crypto.createDecipheriv('aes-256-gcm', k, raw.subarray(0, 12));
    d.setAAD(Buffer.from(name, 'utf8'));
    d.setAuthTag(raw.subarray(12, 28));
    return { state: 'open', value: Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8') };
  } catch { return { state: 'unopenable', value: '' }; }
}
export const reveal = (name, stored) => open(name, stored).value;
/** A sealed setting, opened ('' when there is none or it can't be opened). */
export const secret = (name) => reveal(name, getSetting(name));
/** Whether a setting holds something this Ledger can't open (it is kept; only a new connection replaces it). */
export const unopenable = (name) => open(name, getSetting(name)).state === 'unopenable';

/** Start-up, and after a whole Ledger is brought in: seal any plain value (when SEAL_ON, on a server), or in the apps
 *  open a sealed one when it opens. A value that won't open is left exactly as it is. Never throws. */
export function sealAll() {
  try {
    const put = db.prepare('UPDATE settings SET value = ? WHERE key = ?');
    for (const name of SEALED) {
      const v = getSetting(name);
      if (!v) continue;
      if (inApp()) { const o = open(name, v); if (o.state === 'open') put.run(o.value, name); }
      else if (SEAL_ON && !isSealed(v)) { const s = seal(name, v); if (s !== v) put.run(s, name); }
    }
  } catch { note('sealing at start-up was skipped.'); }
  forgetSettings();
}
