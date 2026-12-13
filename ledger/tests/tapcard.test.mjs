// Tap to pay with two cards of the same name (2026-12-05, a household reported two people's cards, told apart only by the
// last four; Wallet's card name carried no digits and one person's purchase landed on the other's card). A tie is asked about, never
// guessed; the phone's remembered answer is taken only when it is one of the tied accounts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

async function setup(t) {
  const L = await startLedger();
  t.after(() => L.stop());
  const card = async (name) => {
    const r = await L.call('POST', '/api/accounts', { name, institution: 'Harbor Bank', type: 'credit', balance: 500, apr: 20, min_payment: 35 });
    assert.equal(r.status, 200, r.text);
    return r.body.id;
  };
  const his = await card('Harbor Cash Rewards (1234)');
  const hers = await card('Harbor Cash Rewards (5678)');
  const solo = await card('Zephyr Rewards Visa (1111)');
  const key = (await L.call('POST', '/api/taps', { name: 'Test phone', account_id: solo })).body.key;
  let n = 0;
  const tap = (extra = {}) => L.call('POST', '/api/tap', { key, merchant: `Corner Shop ${++n}`, amount: '12.40', at: Date.now() - n * 600_000, ...extra });
  const where = async (merchant) => {
    const b = (await L.call('GET', `/api/transactions?q=${encodeURIComponent(merchant)}`)).body;
    return (Array.isArray(b) ? b : b.transactions || b.rows || []).filter((r) => r.merchant === merchant).map((r) => r.account_id);
  };
  return { L, his, hers, solo, tap, where, last: () => `Corner Shop ${n}` };
}

test('two cards of the same name: an app that can ask is asked, and nothing is added', async (t) => {
  const { his, hers, tap, where, last } = await setup(t);
  const r = await tap({ card: 'Harbor Cash Rewards', canAsk: true });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.added, false);
  assert.equal(r.body.ask, 'account');
  assert.deepEqual(r.body.choices.map((c) => c.id).sort(), [his, hers].sort());
  assert.deepEqual(await where(last()), [], 'nothing added while the question is open');
});

test('each choice says whose card it is, where "Whose is what" marks it', async (t) => {
  const { L, hers, tap } = await setup(t);
  assert.equal((await L.call('PATCH', `/api/accounts/${hers}/owner`, { owner: 'spouse' })).status, 200);
  const r = await tap({ card: 'Harbor Cash Rewards', canAsk: true });
  assert.deepEqual(r.body.choices.map((c) => c.owner).sort(), ['', 'spouse']);
});

test('the phone\'s remembered card is used when it is one of the tied accounts', async (t) => {
  const { his, tap, where, last } = await setup(t);
  const r = await tap({ card: 'Harbor Cash Rewards', canAsk: true, account_id: his });
  assert.equal(r.body.added, true, r.text);
  assert.deepEqual(await where(last()), [his]);
});

test('a remembered card that is not among the tied accounts is ignored, and it asks', async (t) => {
  const { solo, tap, where, last } = await setup(t);
  const r = await tap({ card: 'Harbor Cash Rewards', canAsk: true, account_id: solo });
  assert.equal(r.body.ask, 'account');
  assert.deepEqual(await where(last()), []);
});

test('the last four in the card\'s name settle a tie without asking', async (t) => {
  const { his, tap, where, last } = await setup(t);
  const r = await tap({ card: 'Harbor Cash Rewards 1234', canAsk: true });
  assert.equal(r.body.added, true, r.text);
  assert.deepEqual(await where(last()), [his]);
});

test('a single clear match is unchanged, and an app that can\'t ask still gets an account on a tie', async (t) => {
  const { solo, his, hers, tap, where, last } = await setup(t);
  const one = await tap({ card: 'Zephyr Rewards', canAsk: true });
  assert.equal(one.body.added, true, one.text);
  assert.deepEqual(await where(last()), [solo]);
  const old = await tap({ card: 'Harbor Cash Rewards' });     // an older app, or the web-address shortcut
  assert.equal(old.body.added, true, old.text);
  const [landed] = await where(last());
  assert.ok([his, hers].includes(landed), 'it lands on one of the two, as before');
});

test('a purchase answered after the question lands once', async (t) => {
  const { hers, tap, where, last } = await setup(t);
  const at = Date.now() - 60_000;
  const asked = await tap({ card: 'Harbor Cash Rewards', canAsk: true, at });
  assert.equal(asked.body.ask, 'account');
  const merchant = last();
  const again = (extra) => tap({ merchant, card: 'Harbor Cash Rewards', canAsk: true, at, ...extra });
  assert.equal((await again({ account_id: hers })).body.added, true);
  assert.equal((await again({ account_id: hers })).body.added, false, 'the same purchase sent again is recognized');
  assert.deepEqual(await where(merchant), [hers]);
});
