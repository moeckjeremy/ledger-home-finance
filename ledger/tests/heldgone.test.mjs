// A removal held back is never said to be still here: the row can't know (another device may have removed it too).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goneSentence, removedOne } from '../src/heldGone.ts';

test('a removal held back leads with "You removed" and never says the thing is still here', () => {
  assert.equal(removedOne('the savings goal “Trip” you removed on Dec 13 at 9:41 AM'), 'the savings goal “Trip” on Dec 13 at 9:41 AM');
  assert.equal(removedOne('a part you removed from the split purchase “Corner Market”'), 'a part from the split purchase “Corner Market”');
  assert.equal(removedOne('an odd text'), 'something');
  const one = goneSentence(['the bill “Power” you removed at 3:12 PM']);
  assert.equal(one, "You removed the bill “Power” at 3:12 PM on this device before it caught up with your others, so the removal wasn't applied. If it's still here and you want it gone, remove it again.");
  const many = goneSentence(['the bill “Power” you removed', 'a transaction you removed']);
  assert.match(many, /^You removed 2 things on this device/);
  for (const s of [one, many]) assert.doesNotMatch(s, /(?<!that )\b(is|are) still here\b/, "never says it is still here");
});

// Every heading and line of the dialog, for each mix of rows: nothing says a thing is still
// here, and nothing tells the person to enter again a change whose line couldn't be read.
test('the dialog after a catch-up claims no more than each row knows', async () => {
  const { heldDialog } = await import('../src/heldGone.ts');
  const gone = (n) => ({ key: `g${n}`, removed: true, text: `the bill “Power ${n}” you removed at 3:12 PM` });
  const lost = { key: 'l1', removed: false, text: 'the $4.00 purchase at Corner Market you added at 3:15 PM' };
  const cut = { key: 'damaged:abc', removed: false, text: "Ledger couldn't read part of its record of changes on this device. Check whether anything you entered is missing, and enter it again if it is." };
  const all = (d) => [d.title || '', ...d.lines.map((p) => `${p.label} ${p.text}`)].join(' | ');
  const stillHere = /(?<!that )(?<!if it's )\b(still here[.:]|is still here|are still here|Still here)/;
  for (const d of [heldDialog([gone(1), gone(2)]), heldDialog([gone(1), lost]), heldDialog([gone(1)]), heldDialog([gone(1), lost, cut])]) assert.doesNotMatch(all(d), stillHere, all(d));
  assert.equal(heldDialog([gone(1), gone(2)]).title, 'Removals not applied');
  assert.equal(heldDialog([cut, cut]).title, "Couldn't be read");
  for (const d of [heldDialog([cut]), heldDialog([cut, cut]), heldDialog([cut, lost]), heldDialog([cut, gone(1)])]) {
    assert.doesNotMatch(all(d), /wasn't kept|weren't kept/, all(d));
    assert.match(all(d), /[Cc]heck whether anything you entered is missing/, all(d));
  }
  assert.match(heldDialog([lost]).lines[0].text, /^One change you made on this device wasn't kept: the \$4\.00 purchase/);
  assert.equal(heldDialog([lost, lost]).title, 'Not kept');
  assert.equal(heldDialog([]).lines.length, 1);
  const three = heldDialog([gone(1), lost, cut]);
  assert.deepEqual(three.lines.map((p) => p.label), ['', 'Not kept', 'Removals not applied', "Couldn't be read"], 'each kind its own line under its name');
  const app = (await import('node:fs')).readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /'Still here'|Still here:/, 'the page uses heldDialog for every heading');
});

// What was typed is shown with a change to enter again: a row says what its note held, and nothing it did not.
import { heldDetail as detail } from '../src/heldGone.ts';
test('a row to enter again shows what was typed: a goal\'s target, saved and date, a category chosen alone, a purchase\'s amount', () => {
  const money = (n) => `$${n.toFixed(2)}`;
  const row = (more) => ({ key: 'k', text: 't', removed: false, ...more });
  const now = new Date(2026, 11, 14), heldDetail = (x, m) => detail(x, m, now);
  assert.deepEqual(heldDetail(row({ target: 500, saved: 120, due: '2027-03-15' }), money), { figure: '$500.00', under: 'target', sub: '$120.00 saved · by Mar 15, 2027', said: 'You entered a $500.00 target, $120.00 saved so far and a date of Mar 15, 2027.' });
  assert.deepEqual(heldDetail(row({ target: 500 }), money), { figure: '$500.00', under: 'target', said: 'You entered a $500.00 target.' });
  assert.deepEqual(heldDetail(row({ due: '2027-12-31' }), money), { sub: 'by Dec 31, 2027', said: 'You entered a date of Dec 31, 2027.' }, 'the last day of a year stays in its year; only this year goes without the year in a row');
  assert.deepEqual(heldDetail(row({ due: '2026-12-31' }), money), { sub: 'by Dec 31', said: 'You entered a date of Dec 31, 2026.' });
  assert.notEqual(heldDetail(row({ due: '2026-12-20' }), money).sub, heldDetail(row({ due: '2027-12-20' }), money).sub, 'the same day a year apart never reads the same');
  assert.deepEqual(heldDetail(row({ saved: 0 }), money), { sub: '$0.00 saved', said: 'You entered $0.00 saved so far.' }, 'what was saved set to 0 says 0');
  assert.deepEqual(heldDetail(row({ due: '2029-01-01' }), money), { sub: 'by Jan 1, 2029', said: 'You entered a date of Jan 1, 2029.' });
  assert.deepEqual(heldDetail(row({ follows: 'tax' }), money), { sub: 'follows your tax estimate', said: 'It followed your tax estimate.' });
  assert.deepEqual(heldDetail(row({ cat: 'Groceries' }), money), { sub: 'Groceries', said: 'The category you chose was Groceries.' });
  assert.deepEqual(heldDetail(row({ amount: 4, cat: 'Groceries' }), money), { figure: '$4.00', sub: 'Groceries', said: 'You entered $4.00 in Groceries.' }, 'one purchase on its own says its amount: the row\'s own text never does');
  assert.deepEqual(heldDetail(row({ amount: 4 }), money), { figure: '$4.00', said: 'You entered $4.00.' });
  assert.deepEqual(heldDetail(row({ amount: 4, cat: 'Groceries', maybe: true }), money), { figure: '$4.00', sub: 'check if this was saved' });
  assert.deepEqual(heldDetail(row({}), money), {});
  assert.deepEqual(heldDetail({ ...row({ target: 500 }), removed: true }, money), {}, 'a removal shows no figure');
  assert.deepEqual(heldDetail({ ...row({ amount: 4 }), key: 'damaged:1' }, money), {}, 'a line that could not be read shows none');
});
