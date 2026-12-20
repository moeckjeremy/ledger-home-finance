// Whole amounts in a language that writes 1.000,00 (src/lib.ts, signedWhole and money). They were once made by
// formatting with cents and cutting ".00" off the end, which in such a language cut nothing or the wrong thing; they
// are formatted whole by the currency's own rules. Run in a process of its own, since the language is read at start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

import { buildSync } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-money-'));
const lib = path.join(dir, 'lib.mjs');
buildSync({ entryPoints: [path.join(root, 'src/lib.ts')], bundle: true, format: 'esm', platform: 'node', outfile: lib, logLevel: 'silent' });
process.on('exit', () => { try { fs.rmSync(dir, { recursive: true }); } catch { /* gone */ } });

const inLanguage = (lang, currency, code) => execFileSync(process.execPath, ['--input-type=module', '-e', `
  globalThis.localStorage = { getItem: () => null, setItem() {} }; globalThis.location = { pathname: '/', origin: 'http://localhost', hash: '', href: 'http://localhost/' }; globalThis.window = globalThis; globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {}; globalThis.document = { documentElement: {}, addEventListener() {} };
  const { setCurrency, signedWhole, money, cents } = await import(${JSON.stringify(lib)});
  setCurrency(${JSON.stringify(currency)});
  console.log(JSON.stringify(${code}));`], { env: { ...process.env, LANG: lang, LC_ALL: lang }, encoding: 'utf8' });

test('a whole amount in a language that writes 1.000,00 keeps its thousands and has no cents', () => {
  const [up, down, plain, withCents] = JSON.parse(inLanguage('de_DE.UTF-8', 'EUR', '[signedWhole(1000), signedWhole(-2500.4), money(1234.56), cents(1234.5)]'));
  assert.match(up, /^\+1\.000\s?€$/);
  assert.match(down, /^[-−]2\.500\s?€$/);
  assert.match(plain, /^1\.235\s?€$/);
  assert.match(withCents, /^1\.234,50\s?€$/, 'and cents are still written that language\'s way');
  for (const s of [up, down, plain]) assert.doesNotMatch(s, /,\d/, s);
});

test('a US-dollar household is drawn as before, whatever the device\'s language', () => {
  assert.deepEqual(JSON.parse(inLanguage('de_DE.UTF-8', 'USD', '[signedWhole(1000), signedWhole(-250), money(1234.56)]')), ['+$1,000', '-$250', '$1,235']);
});
