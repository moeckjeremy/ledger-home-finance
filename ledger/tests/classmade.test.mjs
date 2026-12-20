// The class goal card's tally of what the month has earned so far (server/vipkid.js, madeSoFar): only classes a
// pasted payment page has confirmed, at what each one paid, plus the participation incentive on the units those
// classes count for. A class pasted twice is counted once, and nothing booked or estimated is in the figure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLedger } from './helpers.mjs';

test('the class card tallies the month\'s confirmed pay and its participation incentive', async (t) => {
  const L = await startLedger();
  t.after(() => L.stop());

  const none = (await L.call('GET', '/api/vipkid')).body.marks.made;
  assert.deepEqual(none, { count: 0, classes: 0, incentive: 0, total: 0 }, 'nothing confirmed, nothing tallied');

  // The month as the payment page counts it (Beijing time).
  const ym = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
  const row = (day, hour, kind, finish, paid) => [`${ym}-${day} ${hour}:00`, 'MC-L2-U1-LC1', kind, finish, 'Label', paid].join('\n');
  const page = [
    row('01', '08', 'Major Course', 'AS_SCHEDULED', '7.00'),
    row('01', '09', 'Major Course', 'AS_SCHEDULED', '14.00'), // a 50-minute class: two units
    row('02', '08', 'Major Course', 'STUDENT_NO_SHOW', '7.00'), // a regular class is paid in full and counts
    row('02', '09', 'Trial', 'STUDENT_NO_SHOW', '3.50'), // a trial no-show is paid less and earns no incentive
  ].join('\n');

  const pasted = await L.call('POST', '/api/vipkid/schedule', { text: page });
  assert.equal(pasted.status, 200, pasted.text);
  assert.equal(pasted.body.read, 4);

  const made = (await L.call('GET', '/api/vipkid')).body.marks.made;
  assert.equal(made.count, 4);
  assert.equal(made.classes, 31.5, 'what the four classes paid');
  assert.equal(made.incentive, 3.2, 'four units at the first rate; the trial no-show adds none');
  assert.equal(made.total, 34.7);

  // Pasting the same page again changes nothing.
  assert.equal((await L.call('POST', '/api/vipkid/schedule', { text: page })).status, 200);
  assert.deepEqual((await L.call('GET', '/api/vipkid')).body.marks.made, made);

  // A class from another month is confirmed too, and stays out of this month's tally.
  const [y, m] = ym.split('-').map(Number);
  const prev = new Date(Date.UTC(y, m - 2, 15)).toISOString().slice(0, 7);
  const older = [`${prev}-15 08:00`, 'MC-L2-U1-LC1', 'Major Course', 'AS_SCHEDULED', 'Label', '7.00'].join('\n');
  assert.equal((await L.call('POST', '/api/vipkid/schedule', { text: older })).status, 200);
  assert.deepEqual((await L.call('GET', '/api/vipkid')).body.marks.made, made);
});
