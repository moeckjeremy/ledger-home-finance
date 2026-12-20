// The widget's third figure: bills still to come out of checking before payday. It must be counted exactly as the
// forecast counts them, so the three lines on the widget fit together: what is in checking now, less those bills,
// plus or minus anything else the forecast has before payday, is what is left before payday.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

const cents = (n) => Math.round(n * 100);

test('the widget\'s bills before payday match the forecast, and the three figures add up', async () => {
  const ledger = await startLedger();
  try {
    // A payday three weeks out, so the stretch before it holds the sample household's bills.
    const today = (await ledger.call('GET', '/api/cashflow')).body.today;
    const ahead = new Date(`${today}T12:00:00Z`); ahead.setUTCDate(ahead.getUTCDate() + 21);
    const made = await ledger.call('POST', '/api/paydays', { name: 'Widget Test Pay', rule: `every:14:${ahead.toISOString().slice(0, 10)}`, amount_mode: 'fixed', amount: 1500 });
    assert.equal(made.status, 200, made.text);
    const key = (await ledger.call('POST', '/api/glance/keys', { name: 'Test phone' })).body.key;
    const g = await (await fetch(ledger.url + '/api/glance', { headers: { authorization: `Bearer ${key}` } })).json();
    const o = (await ledger.call('GET', '/api/cashflow')).body;
    assert.equal(g.title, 'Left before payday', 'a payday is ahead');
    const payday = o.nextPayday.date;
    const counted = o.events.filter((e) => e.date < payday && !e.onCard && !e.alreadyOut && !e.aside);
    const bills = counted.filter((e) => ['bill', 'card', 'transfer'].includes(e.kind) && e.amount < 0);
    assert.ok(bills.length > 0, 'the sample household has bills before payday, so the figure is tested on real ones');
    assert.equal(cents(g.bills), -bills.reduce((a, e) => a + cents(e.amount), 0), 'the same bills the forecast takes out');
    const other = counted.filter((e) => !bills.includes(e)).reduce((a, e) => a + cents(e.amount), 0);
    assert.equal(cents(g.checking) - cents(g.bills) + other, cents(g.amount), 'checking, less the bills, with anything else before payday, is what is left');
    // A bill paid with a credit card or already out of checking isn't counted again.
    for (const e of o.events.filter((x) => x.date < payday && (x.onCard || x.alreadyOut))) assert.ok(!bills.includes(e));
  } finally { await ledger.stop(); }
});

test('without a payday the widget has no bills line, only the lowest point ahead', async () => {
  const ledger = await startLedger();
  try {
    const key = (await ledger.call('POST', '/api/glance/keys', { name: 'Test phone' })).body.key;
    const g = await (await fetch(ledger.url + '/api/glance', { headers: { authorization: `Bearer ${key}` } })).json();
    assert.notEqual(g.title, 'Left before payday', 'the sample household has no payday set, so this is the case without one');
    assert.equal(g.bills, null);
  } finally { await ledger.stop(); }
});

test('on payday itself the widget says "Payday today", and shows no bills line that day', async () => {
  const ledger = await startLedger();
  try {
    const today = (await ledger.call('GET', '/api/cashflow')).body.today;
    const made = await ledger.call('POST', '/api/paydays', { name: 'Widget Test Pay', rule: `every:14:${today}`, amount_mode: 'fixed', amount: 1500 });
    assert.equal(made.status, 200, made.text);
    const o = (await ledger.call('GET', '/api/cashflow')).body;
    if (o.nextPayday?.date !== today) return assert.fail(`the payday should be today (${today}), not ${o.nextPayday?.date}, so this test proves nothing`);
    const key = (await ledger.call('POST', '/api/glance/keys', { name: 'Test phone' })).body.key;
    const g = await (await fetch(ledger.url + '/api/glance', { headers: { authorization: `Bearer ${key}` } })).json();
    assert.equal(g.note, 'Payday today');
    assert.equal(g.bills, null, 'no bills line on payday itself');
  } finally { await ledger.stop(); }
});
