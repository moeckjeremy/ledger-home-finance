// Whose is what on the Accounts page: someone to share money with can be added without filing taxes together. Their
// name is kept apart from the spouse's (other_name, not spouse_name), so it never reaches anything about the return,
// and a spouse's name left from before a change to single never comes back. Adding a new person, or taking one off,
// puts every account marked as the second person's back to shared, so nobody takes over someone else's accounts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startLedger } from './helpers.mjs';

const src = (p) => fs.readFileSync(path.join(import.meta.dirname, '..', p), 'utf8');

test('a single filer adds a person, marks an account, takes them off; a new person starts with nothing', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const ok = (r) => { assert.ok(r.status === 200, r.text); return r.body; };
  // Once married, now single: the old spouse's name and a card marked as theirs are still stored.
  ok(await L.call('PUT', '/api/settings', { filing_status: 'joint' }));
  ok(await L.call('PUT', '/api/paystub/names', { spouse: 'Pat' }));
  const card = ok(await L.call('GET', '/api/accounts')).accounts.find((a) => a.type === 'credit');
  ok(await L.call('PATCH', `/api/accounts/${card.id}/owner`, { owner: 'spouse' }));
  ok(await L.call('PUT', '/api/settings', { filing_status: 'single' }));

  let o = ok(await L.call('GET', '/api/owners'));
  assert.equal(o.names.two, false, 'the old spouse does not come back');
  assert.equal(o.names.spouse, '');
  assert.equal(o.groups.spouse, undefined);
  assert.ok(o.groups.joint.list.some((a) => a.id === card.id), 'their old card shows as shared');

  // Someone new to share money with: the tax side never sees them, and they don't inherit the old marks.
  ok(await L.call('PUT', '/api/owners/names', { you: 'Sam', other: 'Robin', role: 'other', was: '' }));
  o = ok(await L.call('GET', '/api/owners'));
  assert.equal(o.names.two, true);
  assert.equal(o.names.spouse, 'Robin');
  assert.equal(o.groups.spouse.accounts, 0, 'a new person starts with no accounts');
  const tax = ok(await L.call('GET', '/api/paystub'));
  assert.notEqual(tax.names?.spouse, 'Robin', 'the pay stub side never names them');

  ok(await L.call('PATCH', `/api/accounts/${card.id}/owner`, { owner: 'spouse' }));
  const theirs = ok(await L.call('GET', '/api/transactions?who=spouse&limit=500'));
  assert.ok(theirs.length > 0 && theirs.every((x) => x.account_id === card.id), 'the filter shows only their account');

  // Renaming the same person keeps their accounts.
  ok(await L.call('PUT', '/api/owners/names', { other: 'Robyn', role: 'other', was: 'Robin' }));
  assert.equal(ok(await L.call('GET', '/api/owners')).groups.spouse.accounts, 1);

  // Taken off: their accounts are shared again, and the next person starts clean.
  ok(await L.call('PUT', '/api/owners/names', { other: '', remove: true, role: 'other', was: 'Robyn' }));
  o = ok(await L.call('GET', '/api/owners'));
  assert.equal(o.names.two, false);
  assert.equal(o.marked, 0);
  assert.equal(ok(await L.call('GET', '/api/accounts')).accounts.find((a) => a.id === card.id).owner, '', 'the mark is gone');
  ok(await L.call('PUT', '/api/owners/names', { other: 'Alex', role: 'other', was: '' }));
  assert.equal(ok(await L.call('GET', '/api/owners')).groups.spouse.accounts, 0);
});

test('a joint household keeps its spouse, named or not, and the card names the spouse', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const ok = (r) => { assert.ok(r.status === 200, r.text); return r.body; };
  ok(await L.call('PUT', '/api/settings', { filing_status: 'joint' }));
  ok(await L.call('PUT', '/api/paystub/names', { spouse: '' }));
  let o = ok(await L.call('GET', '/api/owners'));
  assert.equal(o.names.two, true);
  ok(await L.call('PUT', '/api/owners/names', { other: 'Jordan', role: 'spouse', was: '' }));
  o = ok(await L.call('GET', '/api/owners'));
  assert.equal(o.names.spouse, 'Jordan');
  assert.equal(ok(await L.call('GET', '/api/paystub')).names.spouse, 'Jordan', 'with a joint return the card names the spouse');
  // A new spelling of the same person keeps their accounts, as on Taxes: only someone arriving or leaving clears marks.
  const card = ok(await L.call('GET', '/api/accounts')).accounts.find((a) => a.type === 'credit');
  ok(await L.call('PATCH', `/api/accounts/${card.id}/owner`, { owner: 'spouse' }));
  ok(await L.call('PUT', '/api/owners/names', { other: 'Jordan Lee', role: 'spouse', was: 'Jordan' }));
  assert.equal(ok(await L.call('GET', '/api/owners')).names.spouse, 'Jordan Lee');
  assert.equal(ok(await L.call('GET', '/api/accounts')).accounts.find((a) => a.id === card.id).owner, 'spouse', 'renaming a joint spouse keeps their accounts');
});

// A name with no letters is refused before anything is written: it would read as no one and take the person off.
test('a name with no letters changes nothing: not the names, not the marks', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const ok = (r) => { assert.ok(r.status === 200, r.text); return r.body; };
  ok(await L.call('PUT', '/api/settings', { filing_status: 'single' }));
  ok(await L.call('PUT', '/api/owners/names', { you: 'Sam', other: 'Robin', role: 'other', was: '' }));
  const ids = ok(await L.call('GET', '/api/accounts')).accounts.filter((a) => a.type !== 'insurance').slice(0, 2).map((a) => a.id);
  for (const id of ids) ok(await L.call('PATCH', `/api/accounts/${id}/owner`, { owner: 'spouse' }));
  const same = async () => {
    const o = ok(await L.call('GET', '/api/owners'));
    assert.equal(o.names.spouse, 'Robin'); assert.equal(o.names.you, 'Sam');
    const acc = ok(await L.call('GET', '/api/accounts')).accounts;
    for (const id of ids) assert.equal(acc.find((a) => a.id === id).owner, 'spouse', 'the marks stay');
  };
  for (const body of [{ other: '🌻', role: 'other', was: 'Robin' }, { other: '123', role: 'other', was: 'Robin' }, { you: 'Max', other: '🌻', role: 'other', was: 'Robin' }, { you: '!!' }]) {
    const r = await L.call('PUT', '/api/owners/names', body);
    assert.equal(r.status, 400, JSON.stringify(body));
    await same();
  }
  // Emptied without saying it is a removal: refused too.
  assert.equal((await L.call('PUT', '/api/owners/names', { other: '', role: 'other', was: 'Robin' })).status, 400);
  await same();
  // Taken off on purpose: the marks go.
  ok(await L.call('PUT', '/api/owners/names', { other: '', remove: true, role: 'other', was: 'Robin' }));
  const acc = ok(await L.call('GET', '/api/accounts')).accounts;
  for (const id of ids) assert.equal(acc.find((a) => a.id === id).owner, '');
});

// An edit begun on one device before another changed the return or the person never lands on someone else.
test('a change made against a person who has since changed is refused, and nothing moves', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const ok = (r) => { assert.ok(r.status === 200, r.text); return r.body; };
  ok(await L.call('PUT', '/api/settings', { filing_status: 'single' }));
  ok(await L.call('PUT', '/api/owners/names', { other: 'Robin', role: 'other', was: '' }));
  const card = ok(await L.call('GET', '/api/accounts')).accounts.find((a) => a.type === 'credit');
  ok(await L.call('PATCH', `/api/accounts/${card.id}/owner`, { owner: 'spouse' }));
  const owner = async () => ok(await L.call('GET', '/api/accounts')).accounts.find((a) => a.id === card.id).owner;

  // Another device changes the return to joint with Pat; the old rename of Robin arrives after.
  ok(await L.call('PUT', '/api/settings', { filing_status: 'joint' }));
  ok(await L.call('PUT', '/api/paystub/names', { spouse: 'Pat' }));
  let r = await L.call('PUT', '/api/owners/names', { other: 'Robyn', role: 'other', was: 'Robin' });
  assert.equal(r.status, 409); assert.equal(r.body.changed, true);
  assert.equal(ok(await L.call('GET', '/api/paystub')).names.spouse, 'Pat', "the spouse's name is untouched");
  assert.equal(await owner(), 'spouse');

  // Back to single; another device renames Robin to Alex; an old removal of Robin arrives after.
  ok(await L.call('PUT', '/api/settings', { filing_status: 'single' }));
  ok(await L.call('PUT', '/api/owners/names', { other: 'Alex', role: 'other', was: 'Robin' }));
  r = await L.call('PUT', '/api/owners/names', { other: '', remove: true, role: 'other', was: 'Robin' });
  assert.equal(r.status, 409);
  assert.equal(ok(await L.call('GET', '/api/owners')).names.spouse, 'Alex');
  assert.equal(await owner(), 'spouse', "the marks stay with the person now named");

  // A request that doesn't say which person it was made against (an older page, a delayed copy) is refused too.
  assert.equal((await L.call('PUT', '/api/owners/names', { other: 'Robyn' })).status, 409);
  assert.equal((await L.call('PUT', '/api/owners/names', { other: '', remove: true })).status, 409);
  assert.equal(ok(await L.call('GET', '/api/owners')).names.spouse, 'Alex');
  assert.equal(await owner(), 'spouse');
});

test('the name kept for someone shared with is hidden from the AI like the spouse', () => {
  assert.match(src('server/hidenames.js'), /add\(getSetting\('other_name'\), 'Adult 2'\)/);
});

test('the card sits right under net worth, with one main button for one person', () => {
  const a = src('src/pages/Accounts.tsx');
  assert.ok(a.indexOf('<OwnersCard accounts=') > 0 && a.indexOf('<OwnersCard accounts=') < a.indexOf('<CushionCard />'));
  assert.ok(a.includes("t('Add a person')"));
  assert.ok(a.includes("'/api/owners/names'") && !a.includes("'/api/paystub/names'"), 'the card never writes the tax names route');
});
