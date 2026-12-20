// The note on a device that must update before it can share again says what happens to what is added there: it is
// listed to check and enter again after the update, as About, the how-to answers and What's new say. It must never
// promise that those changes go through by themselves, in any language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (p) => fs.readFileSync(path.join(import.meta.dirname, '..', p), 'utf8');
const KEY = "Ledger on {other} is newer, so {thisDevice} can't take in its changes until you update. What you enter here in the meantime isn't sent; after the update Ledger lists it for you to check and enter again.";

test('the update note lists what was added, in all three languages', () => {
  const app = read('src/App.tsx'), shell = read('src/lang/parts/shell.ts');
  assert.ok(app.includes(KEY), 'the English sentence is the one the page shows');
  const lines = shell.split('\n').filter((l) => l.includes(KEY));
  assert.equal(lines.length, 2, 'Spanish and French both carry it');
  assert.ok(lines.some((l) => l.includes('no se envía')), 'Spanish says it is listed');
  assert.ok(lines.some((l) => l.includes("n'est pas envoyé")), 'French says it is listed');
  for (const l of lines) assert.ok(l.includes('{other}') && l.includes('{thisDevice}'), 'blanks kept');
});

test('no update or sharing sentence promises that changes go through by themselves', () => {
  const files = ['src/App.tsx', 'src/PhoneApp.tsx', 'src/updates.ts', 'src/pages/About.tsx', 'server/howto.js',
    ...fs.readdirSync(path.join(import.meta.dirname, '..', 'src/lang/parts')).map((f) => `src/lang/parts/${f}`)];
  const bad = [/goes through after the update/i, /it can't take in changes\. Nothing/i, /pasa después de la actualización/i, /ce sera transmis après la mise à jour/i,
    // The repair note too: while nothing is made again (REPLAY is empty), it lists what was added here.
    /made again on top/i, /se vuelve a hacer encima/i, /refait par-dessus/i,
    /newer[^"\n]{0,160}nothing[^"\n]{0,40} lost/i, /más (nuevo|reciente)[^"\n]{0,200}se pierde/i, /plus récent[^"\n]{0,200}n'est perdu/i];
  for (const f of files) { const s = read(f); for (const b of bad) assert.ok(!b.test(s), `${f} matches ${b}`); }
});
