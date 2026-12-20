// What reaches out from the start must be said wherever Ledger says what leaves the machine: shop logos everywhere,
// and the daily update check where it runs (the ready-made Docker image). Both are on until switched off, so the
// README, the privacy page and the setup guide name both, and the guide's last screen offers both switches.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Here the README and the public pages sit in the app's folder; in the published repository they sit one level up.
const read = (...names) => {
  for (const p of names) for (const at of [`../${p}`, `../../${p}`]) { const u = new URL(at, import.meta.url); if (fs.existsSync(u)) return fs.readFileSync(u, 'utf8'); }
  throw new Error(`${names.join(' or ')} is in neither place`);
};

// The update check is offered on Docker only (server/updatecheck.js: never inside Home Assistant, where Home Assistant
// does the updating), so every page that names it says so, and the Home Assistant app's own docs don't promise it.
test('the README never says nothing leaves unless switched on, and names both things that are on from the start', () => {
  const r = read('README.md');
  assert.doesNotMatch(r, /Nothing, unless you switch it on/);
  const principle = r.split('\n').find((l) => /^2\. \*\*Off until you turn it on\.\*\*/.test(l)) || '';
  assert.match(principle, /shop logos and \(on Docker\) the update check/, 'the second principle names both, and where the update check runs');
  assert.match(r, /Shop logos and, on Docker, the update check reach out from the start/);
  assert.match(r, /\*\*Update check\*\*/);
});

test('the privacy page names the update check as Docker only; the Home Assistant docs promise no update check', () => {
  const p = read('docs/privacy.html');
  assert.match(p, /<b>Update check \(Docker only\)\.<\/b>/);
  assert.match(p, /In Home Assistant, Home Assistant handles updates and Ledger doesn't check\./);
  assert.doesNotMatch(read('addon/DOCS.md', 'DOCS.md'), /update check/i);
  assert.match(read('server/updatecheck.js'), /process\.env\.LEDGER_INGRESS !== '1'/, 'and it is truly not offered inside Home Assistant');
});

test('the setup guide says both are on, and its last screen offers both switches', () => {
  const s = read('src/pages/Setup.tsx');
  assert.match(s, /Two things are on to begin with/);
  assert.match(s, /On to begin with[\s\S]{0,80}<LogoFetch short \/>\s*<UpdateCheckSwitch \/>/);
  assert.match(read('src/UpdateNotice.tsx'), /export function UpdateCheckSwitch[\s\S]*?if \(!u\?\.offered\) return null;/);
});
