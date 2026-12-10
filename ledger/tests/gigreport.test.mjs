// A side gig's expense report (server/gigreport.js, 2026-12-07). On the sample household with two gigs: a claim
// names its gig and kind; each gig's claims come off that gig's own profit in the estimate; miles never touch
// spending and enter the estimate only when chosen, at the rate the household typed; a claim rule carries its gig to
// later purchases; and the report is made as a PDF (with a receipt picture and the footer) and a spreadsheet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

// The smallest valid JPEG-ish picture is not needed: a 1x1 PNG is a receipt the PDF can place.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('a side gig\'s expense report: gigs, kinds, miles, the estimate and the files', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());
  const year = new Date().getFullYear();

  assert.equal((await L.call('PUT', '/api/gig', { name: 'Refereeing', match: 'league pay' })).status, 200);
  const two = await L.call('POST', '/api/gigs', { name: 'Pet sitting', match: 'rover' });
  assert.equal(two.status, 200, two.text);
  const petId = two.body.extras.find((g) => g.name === 'Pet sitting').id;

  const before = (await L.call('GET', '/api/tax')).body;
  const costOf = (est, name) => est.gigs.find((g) => g.name === name).costs;
  const spent = async () => (await L.call('GET', `/api/summary?month=${new Date().toISOString().slice(0, 7)}`)).body.spent;
  const spentBefore = await spent();

  // Two purchases this year: one claimed for each gig.
  const tx = (await L.call('GET', `/api/transactions?range=all`)).body;
  const list = (Array.isArray(tx) ? tx : tx.rows || tx.transactions).filter((r) => r.amount < 0 && r.date.startsWith(String(year)) && !r.pending);
  const [a, b] = [list[0], list.find((r) => r.merchant !== list[0].merchant)];
  assert.equal((await L.call('POST', '/api/transactions/deduct', { id: a.id, pct: 100, kind: 'vipkid' })).status, 200);
  assert.equal((await L.call('POST', '/api/transactions/deduct', { id: b.id, pct: 50, kind: 'vipkid', gig: petId })).status, 200);
  assert.equal((await L.call('PATCH', `/api/transactions/${a.id}/gig-claim`, { kind: 'equipment' })).status, 200);
  assert.equal((await L.call('PATCH', `/api/transactions/${b.id}/gig-claim`, { kind: 'meals' })).status, 200);
  assert.equal((await L.call('PATCH', `/api/transactions/${b.id}/gig-claim`, { kind: 'jewels' })).status, 400);
  assert.equal((await L.call('POST', `/api/transactions/${a.id}/receipt`, { image: PNG })).status < 300, true);

  const est = (await L.call('GET', '/api/tax')).body;
  const half = Math.round(-b.amount * 50) / 100;
  assert.equal(Math.round((costOf(est, 'Refereeing') - costOf(before, 'Refereeing')) * 100) / 100, -a.amount, 'the first gig carries its own claim');
  assert.equal(Math.round((costOf(est, 'Pet sitting') - costOf(before, 'Pet sitting')) * 100) / 100, half, 'the second gig carries its own claim, at the share claimed');

  // Miles: logged, a round trip doubled, no effect on spending, and in the estimate only when chosen.
  assert.equal((await L.call('POST', '/api/gig-miles', { gig: petId, date: `${year}-01-15`, miles: 12, round: true, note: 'Visit' })).body.miles, 24);
  assert.equal((await L.call('POST', '/api/gig-miles', { gig: petId, miles: 0 })).status, 400);
  assert.equal(await spent(), spentBefore, 'miles are not spending');
  assert.equal((await L.call('PUT', '/api/gig-miles/rate', { year, rate: 0.7 })).status, 200);
  assert.equal(costOf((await L.call('GET', '/api/tax')).body, 'Pet sitting'), costOf(est, 'Pet sitting'), 'not in the estimate until chosen');
  await L.call('PUT', '/api/gig-miles/estimate', { on: true, year });
  assert.equal(Math.round((costOf((await L.call('GET', '/api/tax')).body, 'Pet sitting') - costOf(est, 'Pet sitting')) * 100) / 100, 16.8, '24 miles at 0.70');
  await L.call('PUT', '/api/gig-miles/estimate', { on: false, year });

  const sum = (await L.call('GET', `/api/gig-report?year=${year}`)).body;
  const pet = sum.each.find((g) => g.name === 'Pet sitting');
  assert.deepEqual([pet.count, pet.claimed, pet.miles, pet.mileage], [1, half, 24, 16.8]);
  assert.deepEqual(pet.byKind.map((k) => k.id), ['meals']);

  // A claim rule carries its gig to the next purchase from that merchant.
  await L.call('POST', '/api/transactions/deduct', { pct: 100, kind: 'vipkid', gig: petId, applyToMerchant: 'Pet Supply Test' });
  const acct = list[0].account_id;
  const added = await L.call('POST', '/api/transactions', { account_id: acct, date: `${year}-02-01`, merchant: 'Pet Supply Test', amount: 20, category_id: list[0].category_id });
  assert.ok(added.status < 300, added.text);
  const again = (await L.call('GET', `/api/gig-report?year=${year}`)).body.each.find((g) => g.name === 'Pet sitting');
  assert.equal(again.count, 2, 'the rule put the new purchase on Pet sitting');

  // The files.
  const pdf = await fetch(`${L.url}/api/gig-report/file?gig=${petId}&year=${year}`);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.match(pdf.headers.get('content-disposition'), new RegExp(`Pet-sitting-expenses-${year}\\.pdf`));
  const bytes = Buffer.from(await pdf.arrayBuffer());
  assert.equal(bytes.subarray(0, 4).toString(), '%PDF');
  const ref = await fetch(`${L.url}/api/gig-report/file?gig=0&year=${year}`);
  const refBytes = Buffer.from(await ref.arrayBuffer()).toString('latin1');
  assert.ok((refBytes.match(/\/Type \/Page\b/g) || []).length >= 2, 'a page for the totals and one for the receipt picture');
  const sheet = await (await fetch(`${L.url}/api/gig-report/file?gig=all&year=${year}&as=csv`)).text();
  assert.match(sheet, /^Date,Gig,Merchant,Account,Kind,Amount/);
  assert.match(sheet, /Pet sitting/); assert.match(sheet, /Refereeing/); assert.match(sheet, /Meals/); assert.match(sheet, /Visit/);
  assert.equal(L.errors().includes('Error'), false, L.errors());
});
