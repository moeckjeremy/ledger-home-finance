// A change the phone's engine refuses (phone-shim/sqlite-phone.js, code LEDGER_JOURNAL) answers with the engine's own
// words, so "Close Ledger and open it again" reaches the person when what was saved is uncertain, never the general
// error that invites another try. A throwaway Ledger; the refusal is made up in the statement that saves a goal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

const refuse = 'data:text/javascript,' + encodeURIComponent(`
import { StatementSync } from 'node:sqlite';
const run = StatementSync.prototype.run;
StatementSync.prototype.run = function (...a) {
  if (a.some((x) => x === 'Refused goal')) throw Object.assign(new Error("Ledger can't tell whether this change was saved on this device. Close Ledger and open it again before making more changes."), { code: 'LEDGER_JOURNAL' });
  return run.apply(this, a);
};
`);

test('a change the phone engine refuses answers 503 with its own words, not the general error', async (t) => {
  const L = await startLedger({}, { args: ['--import', refuse] });
  t.after(() => L.stop());
  const r = await L.call('POST', '/api/goals', { name: 'Refused goal', target: 10 });
  assert.equal(r.status, 503, JSON.stringify(r.body));
  assert.match(r.body.error, /Close Ledger and open it again before making more changes\./);
  assert.doesNotMatch(r.body.error, /Something went wrong/);
});
