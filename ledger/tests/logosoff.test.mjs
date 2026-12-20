// "Fetch shops' logos from the internet" switched off stops every logo look-up, the AI's logo finder included, and
// the summary email's subject never carries a figure (it shows on a lock screen before the email is opened).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startLedger } from './helpers.mjs';

// A stand-in for the AI that answers the logo finder's question with "no website known" for every name, so no logo
// service is ever asked. `hold()` makes the next answer wait until `release()`.
async function standInAi() {
  let asked = 0, waiting = null, held = false;
  const answer = (res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ id: 'x', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'tool_use', id: 't', name: 'record_websites', input: { merchants: [] } }], stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 } })); };
  const server = http.createServer((req, res) => { asked++; req.resume(); req.on('end', () => { if (held) { held = false; waiting = () => answer(res); } else answer(res); }); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}`, asked: () => asked, hold: () => { held = true; }, release: () => { waiting?.(); waiting = null; }, close: () => server.close() };
}
const until = async (ok, what) => { for (let i = 0; i < 200; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 25)); } assert.fail(`timed out waiting for ${what}`); };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

test('with logos switched off, the logo finder is off and sends nothing; switched back on, it runs again', async (t) => {
  const ai = await standInAi();
  const L = await startLedger({ ANTHROPIC_BASE_URL: ai.url, LEDGER_AI_KEY: 'made-up-test-key-not-real' });
  t.after(async () => { await L.stop(); ai.close(); });
  const acct = ((await L.call('GET', '/api/accounts')).body.accounts || (await L.call('GET', '/api/accounts')).body).find((a) => a.type === 'checking');
  const cat = (await L.call('GET', '/api/categories')).body.find((c) => c.kind === 'expense');
  assert.equal((await L.call('POST', '/api/transactions', { date: '2027-03-10', merchant: 'Made Up Shop', amount: 5, category_id: cat.id, account_id: acct.id, direction: 'out', force: true })).status, 200);

  assert.equal((await L.call('PUT', '/api/settings', { logos_off: '1' })).status, 200);
  const off = await L.call('GET', '/api/logos/finder');
  assert.equal(off.body.on, false, 'the finder reads as off');
  assert.equal(off.body.logosOff, true);
  const run = await L.call('POST', '/api/logos/finder/run');
  assert.equal(run.status, 400, run.text);
  assert.match(run.body.error, /switched off/);
  // A website typed in by hand is a look-up too.
  const typed = await L.call('PUT', '/api/logos/merchant', { merchant: 'made up shop', domain: 'shop.example' });
  assert.equal(typed.status, 400, typed.text);
  assert.match(typed.body.error, /switched off/);
  assert.equal(ai.asked(), 0, 'nothing was sent to the AI');

  assert.equal((await L.call('PUT', '/api/settings', { logos_off: '0' })).status, 200);
  assert.equal((await L.call('GET', '/api/logos/finder')).body.on, true, 'on again with logos');
  const again = await L.call('POST', '/api/logos/finder/run');
  assert.equal(again.status, 200, again.text);
  assert.ok(ai.asked() > 0, 'and this time the AI was asked');
});

test('logos switched off while the finder is part-way through: no further group of names is sent', { timeout: 120000 }, async (t) => {
  const ai = await standInAi();
  const L = await startLedger({ ANTHROPIC_BASE_URL: ai.url, LEDGER_AI_KEY: 'made-up-test-key-not-real' });
  t.after(async () => { await L.stop(); ai.close(); });
  const acct = ((await L.call('GET', '/api/accounts')).body.accounts || (await L.call('GET', '/api/accounts')).body).find((a) => a.type === 'checking');
  const cat = (await L.call('GET', '/api/categories')).body.find((c) => c.kind === 'expense');
  // More names than one group holds (40), so a run needs a second question.
  for (let i = 1; i <= 45; i++) assert.equal((await L.call('POST', '/api/transactions', { date: '2027-03-10', merchant: `Made Up Shop ${i}`, amount: 5, category_id: cat.id, account_id: acct.id, direction: 'out', force: true })).status, 200);
  const waitingAtStart = (await L.call('GET', '/api/logos/finder')).body.waiting;
  assert.ok(waitingAtStart >= 45, `the names are waiting (${waitingAtStart})`);

  ai.hold();
  const run = L.call('POST', '/api/logos/finder/run');
  await until(() => ai.asked() === 1, 'the first group to be sent');
  assert.equal((await L.call('PUT', '/api/settings', { logos_off: '1' })).status, 200);
  ai.release();
  await run;
  await pause(300);
  assert.equal(ai.asked(), 1, 'the second group was never sent');

  assert.equal((await L.call('PUT', '/api/settings', { logos_off: '0' })).status, 200);
  assert.equal((await L.call('GET', '/api/logos/finder')).body.waiting, waitingAtStart, 'the names cut short are still waiting, to be asked when logos are on again');
  const again = await L.call('POST', '/api/logos/finder/run');
  assert.equal(again.status, 200, again.text);
  assert.ok(ai.asked() >= 3, `switched on again, the whole run goes through (${ai.asked()} questions)`);
  assert.equal(again.body.waiting, 0);
});

test('logos switched off while kept logos are being fetched again with a new key: no further logo is asked for', { timeout: 120000 }, async (t) => {
  // A stand-in for the logo service: a plain picture for any site. `hold()` makes the next site's answer wait.
  const picture = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(900, 7)]);
  let sites = 0, held = false, waiting = null;
  const send = (res) => { res.writeHead(200, { 'content-type': 'image/png' }); res.end(picture); };
  const service = http.createServer((req, res) => {
    if (req.url.startsWith('/apple.com')) return send(res);   // the check a key gets when it is saved
    sites++;
    if (held) { held = false; waiting = () => send(res); } else send(res);
  });
  await new Promise((ok) => service.listen(0, '127.0.0.1', ok));
  const L = await startLedger({ LEDGER_LOGODEV_URL: `http://127.0.0.1:${service.address().port}` });
  t.after(async () => { waiting?.(); await L.stop(); service.close(); });
  const key = { key: 'made-up-logo-key-1' };
  const idle = async () => (await L.call('GET', '/api/logos/source')).body.refresh.running === false;

  assert.equal((await L.call('PUT', '/api/logos/key', key)).status, 200);
  await until(idle, 'the first refresh (nothing kept yet)');
  const names = ['one', 'two', 'three', 'four', 'five', 'six'].map((n) => `shop-${n}.example`);
  for (const n of names) assert.equal((await fetch(`${L.url}/api/logo/${n}`)).status, 200, `${n} is fetched and kept`);
  const kept = sites;
  assert.equal(kept, names.length);

  held = true;
  assert.equal((await L.call('PUT', '/api/logos/key', key)).status, 200);
  await until(() => sites === kept + 1, 'the refresh to ask for its first logo');
  assert.equal((await L.call('PUT', '/api/settings', { logos_off: '1' })).status, 200);
  waiting(); waiting = null;
  await until(idle, 'the refresh to stop');
  await pause(200);
  assert.equal(sites, kept + 1, 'nothing more was asked for after the switch');
  // Kept logos still show; a new one is not fetched.
  assert.equal((await fetch(`${L.url}/api/logo/${names[0]}`)).status, 200);
  assert.equal((await fetch(`${L.url}/api/logo/shop-new.example`)).status, 404);
  assert.equal(sites, kept + 1);

  assert.equal((await L.call('PUT', '/api/settings', { logos_off: '0' })).status, 200);
  assert.equal((await L.call('PUT', '/api/logos/key', key)).status, 200);
  await until(async () => (await idle()) && sites >= kept + 1 + names.length, 'the whole refresh once logos are on again');
});

test("the summary email's subject holds no figure", async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const p = await L.call('GET', '/api/mail/preview');
  assert.equal(p.status, 200, p.text);
  assert.equal(p.body.subject, 'Your Ledger summary');
  assert.doesNotMatch(p.body.subject, /\d/);
});
