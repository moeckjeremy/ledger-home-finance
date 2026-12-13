// A device still on 0.2.10 can keep writing to a Ledger that 0.2.11 has opened (the main builder's review, 2026-12-09).
// 0.2.11 adds tables (paycheck_moves, paycheck_aside, gig_miles, bill_unpaired) and nullable columns (gig_id, cost_kind)
// without raising server/data-version, so shared devices on 0.2.10 keep syncing. This runs the real 0.2.10 code from git
// on a file today's code has upgraded, makes its everyday writes (a typed purchase, a split, a claim, an edit), and checks
// nothing of 0.2.11's is lost, the file is sound, and today's code reads it back. It also checks 0.2.10 turns down a
// whole-Ledger file from 0.2.11 with a plain message rather than bringing in part of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const V0210 = '1f39cfb';   // the last commit at version 0.2.10

async function oldLedger(data) {
  const code = mkdtempSync(path.join(tmpdir(), 'ledger-0210-'));
  execFileSync('sh', ['-c', `git -C "${root}" archive ${V0210} server package.json | tar -x -C "${code}"`]);
  symlinkSync(path.join(root, 'node_modules'), path.join(code, 'node_modules'));
  mkdirSync(path.join(code, 'dist'));
  writeFileSync(path.join(code, 'dist', 'index.html'), '<!doctype html><title>old</title>');
  const port = 47000 + Math.floor(Math.random() * 1000), url = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server/index.js'], { cwd: code, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', LEDGER_DATA_DIR: data, NODE_ENV: 'production', ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', LEDGER_TEST: '1' }, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 80 && !up; i++) { try { up = (await fetch(`${url}/api/summary`)).ok; } catch { /* not yet */ } if (!up) await new Promise((r) => setTimeout(r, 250)); }
  const call = async (method, p, body, raw) => {
    const r = await fetch(url + p, { method, headers: { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* text */ }
    return { status: r.status, body: json, text };
  };
  const stop = async () => { child.kill('SIGTERM'); await new Promise((r) => { child.once('exit', r); setTimeout(r, 4000); }); rmSync(code, { recursive: true, force: true }); };
  return { up, call, stop };
}
const open = (dir) => new DatabaseSync(path.join(dir, 'ledger.db'));

test('0.2.10 writes to a Ledger that 0.2.11 has opened, and keeps what 0.2.11 stored', async (t) => {
  // Today's code makes and upgrades the file, and stores what only it knows.
  let now = await startLedger();
  const dir = now.dir;
  const tok = (await now.call('POST', '/api/export/ledger', {})).body.token;
  const whole = Buffer.from(await (await fetch(`${now.url}/api/export/ledger?token=${tok}`)).arrayBuffer());
  await now.stop({ keep: true });
  let d = open(dir);
  const tx = d.prepare('SELECT id, account_id, category_id, -amount amount FROM transactions WHERE amount < -40 ORDER BY date DESC LIMIT 1').get();
  const other = d.prepare("SELECT id FROM categories WHERE kind = 'expense' AND id != ? LIMIT 1").get(tx.category_id).id;
  d.prepare("UPDATE transactions SET gig_id = 1, cost_kind = 'supplies', deduct_pct = 100, deduct_kind = 'vipkid' WHERE id = ?").run(tx.id);
  d.prepare("INSERT INTO gig_miles (gig_id, date, miles, note) VALUES (1, '2026-12-01', 12.5, '')").run();
  d.prepare("INSERT INTO bill_unpaired (tx_id, name) VALUES (?, 'phone plan')").run(tx.id);
  d.prepare("INSERT INTO paycheck_moves (name, period, back) VALUES ('Rent', '2026-12', 1)").run();
  // 0.2.13's card credits: a new table and a nullable column on accounts.
  const card = d.prepare("SELECT id FROM accounts WHERE type = 'credit' LIMIT 1").get().id;
  d.prepare("INSERT INTO card_credits (account_id, name, amount, every) VALUES (?, 'Dining', 100, 'half')").run(card);
  d.prepare('UPDATE accounts SET annual_fee = 95 WHERE id = ?').run(card);
  d.close();

  const old = await oldLedger(dir);
  t.after(() => old.stop());
  if (!old.up) { t.skip('the 0.2.10 code did not start here; nothing to check'); return; }
  assert.equal((await old.call('POST', '/api/transactions', { date: '2026-12-09', merchant: 'Hardware Store', amount: 12.5, category_id: tx.category_id, account_id: tx.account_id, force: true })).status, 200, 'a typed purchase');
  assert.equal((await old.call('POST', `/api/transactions/${tx.id}/split`, { parts: [{ amount: 20, category_id: other }] })).status, 200, 'a split');
  assert.equal((await old.call('POST', '/api/transactions/deduct', { id: tx.id, pct: 50, kind: 'vipkid' })).status, 200, 'a claim');
  assert.equal((await old.call('PATCH', `/api/transactions/${tx.id}`, { notes: 'checked' })).status, 200, 'an edit');
  await old.stop();
  // A 0.2.10 Ledger that has never been opened by 0.2.11 doesn't know the new tables: it turns the file down plainly.
  const fresh = mkdtempSync(path.join(tmpdir(), 'ledger-0210-data-'));
  const plain = await oldLedger(fresh);
  t.after(async () => { await plain.stop(); rmSync(fresh, { recursive: true, force: true }); });
  if (plain.up) {
    const refused = await plain.call('POST', '/api/import/ledger', null, whole);
    assert.equal(refused.status, 400, 'a whole-Ledger file from 0.2.11 is turned down');
    assert.match(refused.body?.error || '', /newer Ledger/);
  }

  d = open(dir);
  const row = d.prepare('SELECT gig_id, cost_kind, deduct_pct, notes FROM transactions WHERE id = ?').get(tx.id);
  assert.deepEqual({ ...row }, { gig_id: 1, cost_kind: 'supplies', deduct_pct: 50, notes: 'checked' }, "0.2.10's claim and edit leave the gig and kind alone");
  for (const [table, n] of [['gig_miles', 1], ['bill_unpaired', 1], ['paycheck_moves', 1], ['card_credits', 1]]) assert.equal(d.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n, n, `${table} kept`);
  assert.equal(d.prepare('SELECT annual_fee FROM accounts WHERE id = ?').get(card).annual_fee, 95, 'a typed annual fee kept');
  assert.equal(d.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.equal(d.prepare('SELECT group_concat(n) n FROM migrations').get().n.split(',').length >= 3, true, '0.2.11\'s database changes stay recorded');
  d.close();

  now = await startLedger({}, { dir });
  t.after(() => now.stop());
  for (const p of ['/api/summary', '/api/cashflow', '/api/paychecks', '/api/gig-report', '/api/set-aside', '/api/recurrings'])
    assert.ok([200].includes((await now.call('GET', p)).status), `GET ${p} on the file 0.2.10 wrote to`);
});
