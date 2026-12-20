// A copy whose Ledger moved into the apps stops reading the bank, so two copies never share one connection. That is
// this copy's own decision: bringing in a file, an older backup made before the move included, never lifts it, and
// Undo doesn't either. Only "Use it here again" does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample, ok, set, setting, backup, restore, undo } from './overlaphelp.mjs';

test('the hold after a move to the apps survives a bring-in of an older backup, and its Undo', async (t) => {
  const L = await sample(t);
  set(L, { simplefin_access: 'https://127.0.0.1:9/local', simplefin_last_sync: String(Math.floor(Date.now() / 1000)) });
  const older = await backup(L, false);
  const { moved } = await ok(L, 'POST', '/api/moved', { on: true });
  assert.ok(moved);
  await restore(L, older);
  assert.ok(setting(L, 'simplefin_access'), 'the bank connection stays, as a same-Ledger file without connections leaves it');
  assert.equal(setting(L, 'moved_to_app'), moved, 'and so does the hold');
  await undo(L);
  assert.equal(setting(L, 'moved_to_app'), moved, 'Undo keeps it too');
  // Only the household's own "Use it here again" lifts it.
  await ok(L, 'POST', '/api/moved', { on: false });
  assert.equal(setting(L, 'moved_to_app') || '', '');
});

test('a file from a Ledger that had moved doesn\'t put a hold on a copy that never moved', async (t) => {
  const A = await sample(t), B = await sample(t);
  await ok(A, 'POST', '/api/moved', { on: true });
  await restore(B, await backup(A, false));
  assert.equal(setting(B, 'moved_to_app') || '', '');
});

test('a file from a different Ledger brought onto a moved copy leaves it held', async (t) => {
  const A = await sample(t), B = await sample(t);
  const { moved } = await ok(B, 'POST', '/api/moved', { on: true });
  await restore(B, await backup(A, false));
  assert.equal(setting(B, 'moved_to_app'), moved);
  await ok(B, 'POST', '/api/moved', { on: false });
  assert.equal(setting(B, 'moved_to_app') || '', '', '"Use it here again" still lifts it after a bring-in');
});
