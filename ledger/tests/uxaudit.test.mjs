// A UX audit (2026-12-12): one main button per screen, and no blank page or bare sentence while
// something loads. These read the page code, the way tests/tourlook.test.mjs does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

test('the CFO\'s look-around and the debt graph show their shape while they load', () => {
  const cfo = read('pages/Cfo.tsx');
  assert.match(cfo, /if \(!data\) return <Skeleton/, 'the look-around CFO');
  assert.doesNotMatch(cfo, /if \(!data\) return null;/);
  const debt = read('pages/DebtGraphs.tsx');
  assert.doesNotMatch(debt, /One moment\./);
  assert.match(debt, /if \(!g\) return \([\s\S]{0,200}className="debt-graph skel"/, 'the debt graph');
});

test('placeholders stand still for anyone who asks for less motion', () => {
  const css = read('styles.css');
  assert.match(css, /\.skel i \{[^}]*animation: shimmer/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation: none !important;/);
});

test('one main button: the setup guide\'s budgets and AI steps leave it to Continue; zero-based budgets have one', () => {
  const setup = read('pages/Setup.tsx');
  assert.match(setup, /<BudgetSuggest onApplied=\{reload\} quiet \/>/);
  assert.match(setup, /className=\{quiet \? undefined : 'primary'\}/, 'still the main button on the Budgets page');
  assert.match(setup, /<button type="submit" className=\{key\.trim\(\) \? 'primary' : undefined\} disabled=\{busy\}>\{busy \? 'Checking…' : 'Save key'\}/, 'Save key leads only once a key is typed');
  // A screen's own unfinished action leads and Continue steps back, so there is only ever one main button.
  for (const on of ['usePending(unsaved)', 'usePending(toConnect)', 'usePending(quiet && !!r)', 'usePending(!!key.trim())']) assert.ok(setup.includes(on), on);
  assert.match(setup, /className=\{unsaved \? 'primary' : undefined\}/, 'household Save');
  assert.match(setup, /className=\{toConnect \? 'primary' : undefined\} disabled=\{!!busy\}>Connect/, 'Connect');
  assert.match(setup, /className=\{lead \? 'primary' : undefined\} onClick=\{\(\) => go\(1\)\}/, 'Continue steps back while something is unfinished');
  assert.match(setup, /<p className="sub">When you ask, your question and the figures it needs go to Anthropic\. Ledger replaces the names it recognizes/, 'what is sent, in the open');
  const budgets = read('pages/Budgets.tsx');
  assert.match(budgets, /className="primary" disabled=\{busy\} onClick=\{\(\) => fill\('usual'\)\}/);
  assert.doesNotMatch(budgets, /className="primary"[^>]*fill\('last'\)/, 'last month stays plain');
});

test('with nothing budgeted yet, Spent says so instead of a percent of nothing ("225290% used", seen 2026-12-12)', () => {
  const budgets = read('pages/Budgets.tsx');
  assert.doesNotMatch(budgets, /s\.budget \|\| 1/);
  assert.match(budgets, /s\.budget > 0 \? t\('\{pct\}% used', \{ pct: Math\.round\(\(s\.spent \/ s\.budget\) \* 100\) \}\) : t\('nothing budgeted yet'\)/);
});

test('the tour ends on "You\'re set." with one way out, and its buttons stack on a phone', () => {
  const tour = read('Tour.tsx');
  assert.match(tour, /if \(to > STOPS\.length\) return leave\(true\);/, 'one past the last stop is the closing card');
  assert.match(tour, /<h2>You're set\.<\/h2>/);
  assert.match(tour, /\{home \? 'Start using Ledger' : 'Go to my dashboard'\}/);
  assert.match(tour, /ai \? `\$\{verb\} \+ to add a purchase, or ask the CFO anything\.` : `\$\{verb\} \+ to add a purchase\.`/, 'no CFO half without an AI');
  assert.match(tour, /\(pointer: coarse\)'\)\.matches \? 'Tap' : 'Click'/, 'the word the device has');
  assert.doesNotMatch(tour, /last \? 'Done'/, 'no bare Done');
  assert.match(tour, /className="link tour-more"/, '"Show me everything" is the quiet one');
  const css = read('styles.css');
  assert.match(css, /@media \(max-width: 760px\) \{\s*\.tour-card \.tour-acts \{ flex-direction: column-reverse; align-items: stretch;/);
});
