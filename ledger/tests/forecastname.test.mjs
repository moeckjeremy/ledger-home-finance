// The Dashboard's card is the "Ledger forecast". Its old name, "bank balance outlook", stayed for a while in the
// look-around's example CFO answers, About, the By paycheck view and the CFO's how-to after the card was renamed. Only
// the old What's new entries (src/updates.ts, kept as written) and code comments may still say it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = new URL('..', import.meta.url).pathname;

test('nothing a person reads calls the forecast by its old name', () => {
  const found = [];
  for (const dir of ['src', 'server']) {
    for (const f of fs.readdirSync(path.join(root, dir), { recursive: true }).map(String).filter((f) => /\.(tsx?|js)$/.test(f))) {
      const rel = path.join(dir, f);
      if (rel === path.join('src', 'updates.ts')) continue;
      fs.readFileSync(path.join(root, rel), 'utf8').split('\n').forEach((line, i) => {
        if (/balance outlook|outlook card|dashboard's outlook/i.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line)) found.push(`${rel}:${i + 1}`);
      });
    }
  }
  assert.deepEqual(found, []);
});
