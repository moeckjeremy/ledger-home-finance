// "Delete everything" on a copy someone else hosts.
//
// A household can wipe its own copy from Settings without asking the person who runs the server. The whole
// database goes: accounts, transactions, budgets, bills, goals, receipts, tax figures, the bank connection,
// passwords and sign-ins. The program then stops, the container starts it again, and it comes up as an
// empty copy, still set aside for the same household, who can start over or simply leave it.
//
// Three things are carried across, because they are the host's and not the household's: which Cloudflare
// sign-in guards the copy (team, audience tag, approved emails), and whether the host's AI was switched off
// for it. They wait in `carry.json` beside the database for the few seconds in between.
//
// Never on a copy without a setup code: that is the person's own, whose database must not be removed this way.
// What this can't reach: the nightly backups of the server, which age out by themselves (30 nights).
import fs from 'node:fs';
import path from 'node:path';
import { db, dbPath, getSetting, setSetting, newLedger } from './db.js';
import { clearLeftovers, WAITING_UNDO } from './wholeledger.js';
import { LEFT, LEFT_TMP } from './leftnames.js';

const CARRIED = ['access_team', 'access_aud', 'access_emails', 'ai_host_off'];
const carryPath = path.join(path.dirname(dbPath), 'carry.json');

// At start-up: put back what was carried over an erase, once.
try {
  if (fs.existsSync(carryPath)) {
    const kept = JSON.parse(fs.readFileSync(carryPath, 'utf8'));
    for (const k of CARRIED) if (typeof kept[k] === 'string' && kept[k] !== '') setSetting(k, kept[k]);
    fs.rmSync(carryPath);
  }
} catch (e) { console.error('carry.json could not be read:', e.message); try { fs.rmSync(carryPath, { force: true }); } catch { /* leave it */ } }

/** Tells whoever runs the copies that this one is now empty. Says nothing about what was in it. */
async function tellHost() {
  const url = process.env.LEDGER_FEEDBACK_URL, key = process.env.LEDGER_FEEDBACK_KEY;
  if (!url || !key) return;
  try {
    await fetch(`${url.replace(/\/+$/, '')}/feedback`, { method: 'POST', headers: { 'x-feedback-key': key, 'content-type': 'application/json' }, signal: AbortSignal.timeout(4000),
      body: JSON.stringify({ kind: 'problem', source: process.env.LEDGER_HOUSEHOLD || 'a family copy', text: 'The household using this copy chose "Delete everything" in Settings. The copy is now empty and still set aside for them. Nothing needs fixing; free the copy when you are sure they are done with it.' }) });
  } catch { /* the erase goes ahead whether or not the note arrives */ }
}

/** Removes the database and stops, so the container starts an empty copy. Call after the answer has been sent. */
export async function eraseEverything() {
  // From here the Ledger is going: nothing started before writes into it again (server/db.js, ledgerMark).
  newLedger();
  const kept = {};
  for (const k of CARRIED) kept[k] = getSetting(k);
  await tellHost();
  fs.writeFileSync(carryPath, JSON.stringify(kept), { mode: 0o600 });
  try { db.close(); } catch { /* already closed */ }
  // The key that seals its bank connection goes with it (server/secrets.js), and so does every other file that holds
  // any of the Ledger: the earlier Ledger set aside when a whole one was brought in (server/wholeledger.js), the notes of
  // changes not yet passed on and a replay of them under way (server/localmark.js, with their half-written copies) and
  // its markers, and any half-received file from a bring-in.
  // Matched by exact name, so files beside them that are not Ledger's (Home Assistant's own options, or a note or
  // folder someone keeps there with a similar name) stay; and only files are removed, never a folder.
  const dir = path.dirname(dbPath), main = path.basename(dbPath);
  const ours = (n) => [main, `${main}-wal`, `${main}-shm`, `${main}-journal`, 'ledger.key', 'unsent.jsonl', 'unsent.jsonl.tmp', 'unsent.replaying.json', 'unsent.replaying.json.tmp', 'held.json', 'held.json.tmp', 'held-read.json', 'held-read.json.tmp', 'unsent.elsewhere', 'unsent.elsewhere.stamp', 'unsent.elsewhere.stamp.tmp', 'unsent.damaged.txt', 'changed-user', 'changed-auto'].includes(n) || LEFT.test(n) || LEFT_TMP.test(n) || /^held\.damaged-[0-9a-f]{16}\.json(\.tmp)?$/.test(n)
    || /^ledger-before-restore\.db(-wal|-shm|-journal)?$/.test(n) || WAITING_UNDO.test(n);
  for (const n of fs.readdirSync(dir).filter(ours)) {
    const at = path.join(dir, n);
    try { if (fs.lstatSync(at).isFile()) fs.rmSync(at, { force: true }); } catch { /* already gone */ }
  }
  clearLeftovers();
  console.log('This copy was erased from Settings at its household\'s request. Stopping so it starts empty.');
  process.exit(0);
}
