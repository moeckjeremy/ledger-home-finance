// The summary email's doors, tried the wrong way. Without a sign-in nothing answers. The app password is never sent
// back. An address that could smuggle a second recipient or a header (a line break, a comma inside one entry, a name
// with angle brackets, quotes) is refused, never tidied, and nothing is saved from a refused request. No more than six
// recipients. A test email goes to the sending address alone, whoever is on the list. A bill named like a tag shows
// as its letters in the email, never as a tag. A made-up Ledger and a stand-in mail server on this machine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { startLedger } from './helpers.mjs';
import { sample, dbRun } from './overlaphelp.mjs';

function mailServer(t) {
  const got = [];
  const s = net.createServer((sock) => {
    sock.write('220 stand-in\r\n');
    let buf = '', inData = false, msg = '', rcpt = [];
    sock.on('data', (c) => {
      buf += c;
      for (let i = buf.indexOf('\r\n'); i >= 0; i = buf.indexOf('\r\n')) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (inData) { if (line === '.') { inData = false; got.push({ rcpt, msg }); rcpt = []; sock.write('250 kept\r\n'); } else msg += `${line}\n`; continue; }
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO') sock.write('250-stand-in\r\n250 AUTH PLAIN\r\n');
        else if (cmd === 'AUTH') sock.write('235 fine\r\n');
        else if (cmd === 'RCPT') { rcpt.push(line.slice(8).replace(/[<>]/g, '').trim()); sock.write('250 ok\r\n'); }
        else if (cmd === 'DATA') { inData = true; msg = ''; sock.write('354 go on\r\n'); }
        else if (cmd === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
        else sock.write('250 ok\r\n');
      }
    });
    sock.on('error', () => {});
  });
  t.after(() => s.close());
  return new Promise((resolve) => s.listen(0, '127.0.0.1', () => resolve({ got, url: `smtp://127.0.0.1:${s.address().port}` })));
}
const send = (L, method, p, body, cookie) => fetch(L.url + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined })
  .then(async (r) => ({ status: r.status, cookie: (r.headers.get('set-cookie') || '').split(';')[0], text: await r.text() })).then((r) => ({ ...r, body: (() => { try { return JSON.parse(r.text); } catch { return null; } })() }));

test('the summary email: closed without a sign-in, the password never sent back, and no smuggled recipients', { timeout: 60000 }, async (t) => {
  const mail = await mailServer(t);
  const L = await startLedger({ LEDGER_SMTP_URL: mail.url });
  t.after(() => L.stop());
  const me = (await send(L, 'POST', '/api/auth/setup', { password: 'a test password 1' })).cookie;

  for (const [m, p, b] of [['GET', '/api/mail'], ['PUT', '/api/mail', { to: 'someone@example.com' }], ['DELETE', '/api/mail/password'], ['GET', '/api/mail/preview'], ['POST', '/api/mail/test', {}]]) {
    assert.equal((await send(L, m, p, b)).status, 401, `${m} ${p} without a sign-in`);
  }

  const secret = 'abcd efgh ijkl mnop';
  const saved = await send(L, 'PUT', '/api/mail', { user: 'sender@example.com', password: secret, to: ['one@example.com', 'two@example.com'] }, me);
  assert.equal(saved.status, 200, saved.text);
  assert.equal(saved.body.hasPassword, true);
  for (const r of [saved, await send(L, 'GET', '/api/mail', null, me)]) {
    assert.ok(!r.text.includes('abcdefgh') && !r.text.includes('abcd efgh'), 'the app password is never sent back');
  }

  // Recipients that could carry a second address or a header: each refused, and the saved list stays as it was.
  const bad = ['x@example.com\nBcc: thief@example.net', 'x@example.com\r\nSubject: hello', 'Friend <thief@example.net>', '"a,b"@example.com', 'x@example.com>', '<x@example.com', 'x@@example.com', 'x@example', '@example.com', 'x@example.com;thief'];
  for (const to of bad) {
    const r = await send(L, 'PUT', '/api/mail', { to: [to] }, me);
    assert.equal(r.status, 400, `refused: ${JSON.stringify(to)}`);
    assert.deepEqual((await send(L, 'GET', '/api/mail', null, me)).body.to, ['one@example.com', 'two@example.com'], `nothing saved from ${JSON.stringify(to)}`);
  }
  // The same tricks in the sending address.
  for (const user of ['sender@example.com\nBcc: thief@example.net', 'Ledger <thief@example.net>']) {
    assert.equal((await send(L, 'PUT', '/api/mail', { user }, me)).status, 400, `refused as the sender: ${JSON.stringify(user)}`);
    assert.equal((await send(L, 'GET', '/api/mail', null, me)).body.user, 'sender@example.com');
  }
  // A typed list is split on commas, spaces and line breaks into plain addresses, each checked; seven is one too many.
  const typed = await send(L, 'PUT', '/api/mail', { to: 'one@example.com,\ntwo@example.com three@example.com' }, me);
  assert.deepEqual(typed.body.to, ['one@example.com', 'two@example.com', 'three@example.com']);
  assert.equal((await send(L, 'PUT', '/api/mail', { to: Array.from({ length: 7 }, (_, i) => `p${i}@example.com`) }, me)).status, 400, 'up to six');
  // Odd shapes where a list is expected don't stop the server.
  for (const to of [{ a: 1 }, 7, [['x@example.com']], [null]]) assert.ok([200, 400].includes((await send(L, 'PUT', '/api/mail', { to }, me)).status));
  await send(L, 'PUT', '/api/mail', { to: ['one@example.com', 'two@example.com'] }, me);

  // A test goes to the sending address alone.
  const tried = await send(L, 'POST', '/api/mail/test', {}, me);
  assert.equal(tried.status, 200, tried.text);
  assert.equal(mail.got.length, 1);
  assert.deepEqual(mail.got[0].rcpt, ['sender@example.com'], 'nobody on the list gets practice runs');
  assert.ok(!/^(Bcc|Cc):/mi.test(mail.got[0].msg), 'and no copy to anyone');

  // Removing the app password turns the email off and leaves nothing to send with.
  const off = await send(L, 'DELETE', '/api/mail/password', null, me);
  assert.equal(off.body.hasPassword, false); assert.equal(off.body.on, false);
  assert.equal((await send(L, 'POST', '/api/mail/test', {}, me)).status, 400);
  assert.equal((await send(L, 'PUT', '/api/mail', { on: true }, me)).status, 400, 'it can\'t be switched on without one');
});

test('names that look like tags show as their letters in the email', { timeout: 90000 }, async (t) => {
  // A populated sample Ledger, with every category, account, recurring bill and merchant renamed to carry a tag.
  const L = await sample(t);
  const TAG = '<img src=x onerror=alert(1)>';
  await L.restart((dir) => dbRun({ dir }, (d) => {
    for (const [table, col] of [['categories', 'name'], ['accounts', 'name'], ['transactions', 'merchant'], ['recurrings', 'name'], ['goals', 'name']]) {
      try { d.prepare(`UPDATE ${table} SET ${col} = ? || ${col}`).run(TAG); } catch { /* a sample without that table or column */ }
    }
  }));
  const p = await send(L, 'GET', '/api/mail/preview');
  assert.equal(p.status, 200, p.text);
  assert.ok(p.body.html.includes('&lt;img src=x'), 'the renamed names do reach the email (so the check below means something)');
  assert.ok(!/<img src=x|onerror=alert\(1\)>(?!;)/i.test(p.body.html.replaceAll('&lt;img src=x onerror=alert(1)&gt;', '')), 'and never as a tag');
});
