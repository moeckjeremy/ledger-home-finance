// The first-sync categories (server/simplefin.js KEYWORDS) name national chains and kinds of shop only: names that
// would place a household in one town or region were taken out (2026-12-12). A national name still finds its
// category, and a purchase nothing matches falls to Other, where the household's own choice then becomes a rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('the first-sync categories come from national names and kinds of shop', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const dir = mkdtempSync(path.join(tmpdir(), 'ledger-categorizer-'));
  process.env.LEDGER_DATA_DIR = dir;
  process.env.LEDGER_FRESH = '1';
  try {
    const { db } = await import('../server/db.js');
    await import('../server/migrations.js').catch(() => {});
    const { makeCategorizer } = await import('../server/simplefin.js');
    const cat = makeCategorizer();
    const name = (id) => db.prepare('SELECT COALESCE(key, name) AS n FROM categories WHERE id = ?').get(id)?.n;
    const cases = [
      ['KROGER #123', -42, 'Groceries'], ['STARBUCKS STORE 9', -6, 'Dining out'], ['SHELL OIL 5544', -38, 'Gas and car'],
      ['NETFLIX.COM', -15, 'Subscriptions'], ['ENTERGY PAYMENT', -120, 'Bills and utilities'], ['CHIPOTLE 2231', -12, 'Dining out'],
      ['TARGET T-1234', -55, 'Shopping'], ['UBER EATS 8005928996', -31, 'Dining out'], ['UBER   *TRIP', -14, 'Gas and car'], ['ZETA LOCAL GROCERY SAMPLE', -20, 'Groceries'],
    ];
    for (const [shop, amount, want] of cases) assert.equal(name(cat(shop, amount, 'checking')), want, shop);
    assert.equal(name(cat('QUIET CORNER SAMPLE', -9, 'checking')), 'Other', 'nothing matches: Other');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
