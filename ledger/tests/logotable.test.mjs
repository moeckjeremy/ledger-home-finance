// The shop-logo table is for shops in general. Entries that only one household would need (its employer, its own
// card's name, its own car) say something about that household in a public app, so a private list of such words is
// kept beside the code, never in it, and this test refuses the table if any of them is in it. Where that list isn't
// present (a public clone), the first test is skipped.
//
// A logo a household set by hand, or one the finder found, never depended on the table, so it still shows when an
// entry is taken out; and a card named for a brand still shows its bank's logo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const table = fs.readFileSync(path.join(root, 'src/logos.ts'), 'utf8');
const listAt = process.env.LEDGER_LOGO_DENY || path.join(root, '.claude/logo-deny.txt');

test('the logo table carries no word from the private list', (t) => {
  if (!fs.existsSync(listAt)) return t.skip('no private list here');
  const words = fs.readFileSync(listAt, 'utf8').split('\n').map((w) => w.trim()).filter((w) => w && !w.startsWith('#'));
  assert.ok(words.length > 0, 'the private list is empty');
  const found = words.filter((w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`, 'i').test(table));
  assert.equal(found.length, 0, `${found.length} entr${found.length === 1 ? 'y' : 'ies'} from the private list in src/logos.ts`);
});

test('logos set by hand or found still show; a card named for a brand shows its bank', async () => {
  const logos = await import(path.join(root, 'src/logos.ts'));
  const first = (n) => logos.logoSources(n)[0] || null;

  logos.setFoundLogos({ found: {}, chosen: {} });
  // A paycheck from an employer the table doesn't know has no logo of its own (its category icon shows).
  assert.equal(first('EXAMPLE SCHOOL PAYROLL'), null);

  logos.setFoundLogos({ found: { 'northwind traders': 'northwind.example' }, chosen: { 'example school payroll': 'school.example' } });
  assert.equal(first('EXAMPLE SCHOOL PAYROLL'), '/api/logo/school.example?v=2', 'a logo set by hand');
  assert.equal(first('Northwind Traders'), '/api/logo/northwind.example?v=2', 'a logo the finder found');

  // The bank's card, whatever brand is in its name; the brand itself, alone.
  assert.equal(first('Chase Disney Visa'), '/api/logo/chase.com?v=2');
  assert.equal(first('CHASE AMAZON REWARDS CARD'), '/api/logo/chase.com?v=2');
  assert.equal(first('Disney Plus'), '/api/logo/disneyplus.com?v=2');
  assert.equal(first('CHASE CREDIT CRD AUTOPAY'), '/api/logo/chase.com?v=2');
  assert.equal(first('Toyota Financial'), '/api/logo/toyota.co.uk?v=2');
  logos.setFoundLogos({ found: {}, chosen: {} });
});
