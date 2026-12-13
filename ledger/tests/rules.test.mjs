// The notes' code rules, checked by machine (2026-12-08, from "Building Secure and Reliable Systems", chapter 12:
// make the safe way the default and check it, instead of trusting every session to remember). Each rule is one in
// CLAUDE.md's "Code conventions", which says why. A rule's known exceptions are counted file by file: a new use
// anywhere fails, and so does a count that changes, so an exception can't quietly grow. Comments are not code here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
const filesIn = (dirs, exts) => dirs.flatMap(function walk(d) {
  return readdirSync(path.join(root, d)).flatMap((n) => {
    const p = path.join(d, n);
    return statSync(path.join(root, p)).isDirectory() ? walk(p) : exts.some((e) => n.endsWith(e)) ? [p] : [];
  });
});

function ratchet({ dirs, exts, re, allowed = {} }) {
  const found = {};
  for (const f of filesIn(dirs, exts)) {
    const n = (strip(readFileSync(path.join(root, f), 'utf8')).match(re) || []).length;
    if (n) found[f] = n;
  }
  assert.deepEqual(found, allowed);
}

test('money on a page or from the server goes through the money helpers, never a hand-written "$"', () => {
  ratchet({
    dirs: ['src', 'server'], exts: ['.ts', '.tsx', '.js'],
    re: /'\$'|"\$"|\$\$\{|['"`]\$\d[\d.,]/g,
    allowed: {
      'src/lib.ts': 1,                 // the symbol's own fallback
      'src/AiModels.tsx': 3,           // AI prices: Anthropic bills in dollars whatever the household's currency
      'src/pages/Cfo.tsx': 2,          // the CFO's cost, in dollars for the same reason
      'src/pages/Connections.tsx': 6,  // AI and Fly.io costs, both billed in dollars
      'src/guides/player.ts': 39,      // the drawn guides' made-up figures
      'src/pages/AboutArt.tsx': 20,    // About's drawings, made-up figures
      'server/ai.js': 1,               // the included AI allowance, in dollars
      'server/money.js': 1,            // the symbol's own fallback
      'server/vipkid.js': 1,           // reads VIPKid's own emails, which are in dollars
    },
  });
});

test('no confirm() or prompt(): sure() and askText() from src/ui.tsx', () => {
  ratchet({ dirs: ['src'], exts: ['.ts', '.tsx'], re: /(?:window\.|(?<![\w.$]))(?:confirm|prompt)\(/g, allowed: { 'src/ui.tsx': 2 } });   // their fallback when no box can be shown
});

test('no location.hash = …: setPage from src/base.ts', () => {
  ratchet({ dirs: ['src'], exts: ['.ts', '.tsx'], re: /location\.hash\s*=(?!=)/g, allowed: { 'src/base.ts': 1 } });   // setPage's own fallback
});

test('no SQLite \'localtime\', and no spending total written as "not income" or "not transfer"', () => {
  ratchet({ dirs: ['server'], exts: ['.js'], re: /'localtime'/g });
  ratchet({ dirs: ['server'], exts: ['.js'], re: /kind\s*(?:!=|<>)\s*'(?:income|transfer)'|kind\s+NOT\s+IN/gi });
});

test('budget months come from server/period.js, not substr(date, 1, 7) or `${m}-01`', () => {
  ratchet({
    dirs: ['server'], exts: ['.js'], re: /substr\(\s*(?:\w+\.)?date\s*,\s*1\s*,\s*7\s*\)|\$\{m\}-01/g,
    allowed: {
      'server/index.js': 1,   // a side gig's income by calendar month for the tax year, which is a calendar year
      'server/setup.js': 3,   // setup's budget suggestion: an average of three months, where the start day barely moves it
    },
  });
});

test('only db.js imports node:sqlite outright (the phone\'s engine has none); never tool_choice', () => {
  ratchet({ dirs: ['server'], exts: ['.js'], re: /^import\s[^;]*from\s+'node:sqlite'/gm, allowed: { 'server/db.js': 1, 'server/join.js': 1 } });   // join.js: the request service, never in the phone's pack
  ratchet({ dirs: ['server'], exts: ['.js'], re: /tool_choice/g });
});

test('git never keeps .claude/, data/ or a .env file', () => {
  const kept = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.deepEqual(kept.filter((f) => /^\.claude\/|^data\/|(^|\/)[^/]*\.env$|(^|\/)\.env(\.|$)/.test(f)), []);
});

test('the scene file can be loaded from another address (Jarvis), and a household in euros is told euros', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const scene = await fetch(L.url + '/seasonal-backdrop.js');
  assert.equal(scene.headers.get('access-control-allow-origin'), '*');
  assert.equal((await L.call('PUT', '/api/settings', { currency: 'EUR' })).status, 200);
  const s = await L.call('POST', '/api/setup/budgets/suggest', {});
  assert.equal(s.status, 200, s.text);
  const said = JSON.stringify(s.body);
  assert.match(said, /€/, 'the suggestion is written in euros');
  assert.ok(!/spend about \$/.test(said), 'and not in dollars');
});
