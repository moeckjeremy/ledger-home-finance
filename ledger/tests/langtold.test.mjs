// A Ledger in use before the pages followed the device, opened on a phone in Spanish or French, says once that it
// switched and hands back the way to English; either answer stores a choice, which ends it on that device.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Each case runs in its own process: the language is read once, when the page starts.
function run(device, before, steps) {
  const code = `
    const store = new Map(Object.entries(${JSON.stringify(before)}));
    globalThis.localStorage = { getItem: (k) => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)) };
    globalThis.document = { documentElement: {} };
    Object.defineProperty(globalThis, 'navigator', { value: { language: ${JSON.stringify(device)} }, configurable: true });
    globalThis.location = { reload() {} };
    const m = await import('./src/i18n.ts');
    const out = [m.lang(), m.toldLang()];
    ${steps}
    out.push(m.toldLang(), store.get('ledger-lang') ?? null);
    console.log(JSON.stringify(out));`;
  const r = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', code], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('a Spanish phone with no choice is told once; keeping it stores Spanish and ends the line', () => {
  assert.deepEqual(run('es-MX', {}, "m.setLang('es', false);"), ['es', 'es', null, 'es']);
});

test('"English" stores English and ends the line', () => {
  assert.deepEqual(run('fr-CA', {}, "m.setLang('en', false);"), ['fr', 'fr', null, 'en']);
});

test('never on an English device, after a choice, or where the setup guide showed the row', () => {
  assert.deepEqual(run('en-US', {}, ''), ['en', null, null, null]);
  assert.deepEqual(run('es-MX', { 'ledger-lang': 'fr' }, ''), ['fr', null, null, 'fr']);
  assert.deepEqual(run('es-MX', {}, 'm.markLangTold();'), ['es', 'es', null, null]);
});

test('a choice stored before the update is kept whatever the device says (a replaced or restored Ledger keeps it too: it lives on the device, not in the Ledger file)', () => {
  assert.deepEqual(run('es-MX', { 'ledger-lang': 'en' }, ''), ['en', null, null, 'en']);
});

test('nothing in the pages clears the stored choice (replacing, restoring or signing out of a Ledger keeps it)', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const files = readdirSync('src', { recursive: true }).filter((f) => /\.tsx?$/.test(f));
  for (const f of files) {
    const s = readFileSync(`src/${f}`, 'utf8');
    assert.ok(!/localStorage\.clear\(|removeItem\(\s*['"]ledger-lang/.test(s), f);
  }
});

test('the line names no particular device, so an iPad, a Mac or a browser on a computer reads it as true', async () => {
  const { readFileSync } = await import('node:fs');
  const s = readFileSync('src/LangTold.tsx', 'utf8');
  assert.ok(!/teléfono|iPhone|téléphone/.test(s));
  assert.match(s, /como tu dispositivo/);
  assert.match(s, /comme votre appareil/);
});
