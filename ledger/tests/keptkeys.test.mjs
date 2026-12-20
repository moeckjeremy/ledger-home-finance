// A backup of this same Ledger made before a key or password was typed holds an empty row for it. Bringing that file
// in keeps the key typed since, as for one the file doesn't mention at all; Undo still goes back exactly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample, ok, setting, backup, restore, undo } from './overlaphelp.mjs';

test('an empty row in a file of this same Ledger keeps the password typed since, and Undo goes back exactly', async (t) => {
  const L = await sample(t);
  await ok(L, 'DELETE', '/api/mail/password');
  const file = await backup(L, true);
  await ok(L, 'PUT', '/api/mail', { user: 'home@example.com', password: 'abcd efgh ijkl mnop' });
  const typed = setting(L, 'mail_password');
  assert.ok(typed);
  await restore(L, file);
  assert.equal((await ok(L, 'GET', '/api/mail')).hasPassword, true, 'the password typed since stays');
  assert.equal(setting(L, 'mail_password'), typed);
  await undo(L);
  assert.equal(setting(L, 'mail_password'), typed, 'Undo goes back to what was here, the same password');
});
