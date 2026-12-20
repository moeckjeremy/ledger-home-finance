// A change answered is noted before the answer leaves: if the engine is stopped the moment the answer arrives (the
// phone suspending or ending the app), the change saved on this device is still noted, so it is sent to the other
// devices or listed, never lost without a word. The engine here is slowed so that anything done after the answer has
// left would come 1.5 s late; it is then stopped as soon as each answer arrives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startLedger } from './helpers.mjs';

const late = 'data:text/javascript,' + encodeURIComponent(`
import http from 'node:http';
const emit = http.ServerResponse.prototype.emit;
http.ServerResponse.prototype.emit = function (name, ...rest) {
  if (name === 'finish') { setTimeout(() => emit.call(this, name, ...rest), 1500); return true; }
  return emit.call(this, name, ...rest);
};`);
const secret = 'z'.repeat(40);

for (const [what, method, p, body] of [
  ['a goal added', 'POST', '/api/goals', { name: 'Noted first', target: 25 }],
  ['a purchase added', 'POST', '/api/transactions', { date: '2026-12-01', merchant: 'Noted first shop', amount: 9, force: true }],
]) {
  test(`${what}, the engine stopped as the answer arrives: the change is noted`, async (t) => {
    const L = await startLedger({ LEDGER_LOCAL_SECRET: secret }, { args: ['--import', late] });
    t.after(() => L.stop());
    let send = body;
    if (p === '/api/transactions') {
      const cats = (await L.call('GET', '/api/categories')).body;
      const accts = (await L.call('GET', '/api/accounts')).body;
      send = { ...body, category_id: cats.find((c) => c.kind === 'expense').id, account_id: (accts.accounts || accts).find((a) => a.type === 'cash' || a.type === 'checking').id };
    }
    const r = await L.call(method, p, send);
    process.kill(L.pid, 'SIGKILL');
    assert.ok(r.status < 400, r.text);
    const file = path.join(L.dir, 'unsent.jsonl');
    const notes = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
    assert.ok(notes.some((n) => n.m === method && n.p === p.replace(/^\/api/, '')), `noted before the answer: ${JSON.stringify(notes.map((n) => `${n.m} ${n.p}`))}`);
    assert.ok(fs.existsSync(path.join(L.dir, 'changed-user')), 'and marked as changed, so the app sends it');
  });
}
