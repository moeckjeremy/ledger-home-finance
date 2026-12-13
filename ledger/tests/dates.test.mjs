// Awkward days: month and year ends late in the evening, Feb 29, and both daylight-saving changes, in a few time
// zones. A throwaway Ledger is started with a pretend "now" (scripts/check/pretend-date.mjs, never on a real copy)
// and its sample household laid out around that day; the budget month, the forecast and the widget's day must all
// agree on what today is, and nothing may fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pretend = path.join(root, 'scripts', 'check', 'pretend-date.mjs');

// [when, in the copy's own clock; time zone; why]
const DAYS = [
  ['2027-01-31T23:40:00', 'America/Chicago', 'the last evening of a 31-day month, when UTC is already in February'],
  ['2028-02-29T12:00:00', 'America/New_York', 'Feb 29 in a leap year'],
  ['2027-02-28T22:30:00', 'America/Los_Angeles', 'the last evening of February in a year without a 29th'],
  ['2027-03-14T03:30:00', 'America/Chicago', 'the morning the clocks go forward'],
  ['2026-11-01T01:30:00', 'America/Chicago', 'the hour that happens twice when the clocks go back'],
  ['2026-12-31T23:59:00', 'Pacific/Auckland', 'New Year\'s Eve, far ahead of UTC'],
  ['2027-01-01T00:05:00', 'Pacific/Honolulu', 'New Year\'s morning, far behind UTC'],
];

const nextMonth = (d) => { const [y, m] = d.split('-').map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`; };

for (const [when, tz, why] of DAYS) {
  test(`${why} (${when}, ${tz}): one today everywhere, and nothing fails`, async (t) => {
    const L = await startLedger({ TZ: tz, LEDGER_PRETEND_DATE: when, NODE_OPTIONS: `--import ${pretend}` });
    t.after(() => L.stop());
    const today = when.slice(0, 10);

    const s = await L.call('GET', '/api/summary');
    assert.equal(s.status, 200, s.text);
    assert.equal(s.body.start, `${today.slice(0, 7)}-01`, 'the calendar month is today\'s month');
    assert.equal(s.body.end, nextMonth(today), 'and ends where the next one starts');

    const c = await L.call('GET', '/api/cashflow');
    assert.equal(c.status, 200, c.text);
    const dates = (c.body.events || []).map((e) => e.date).filter(Boolean);
    assert.deepEqual(dates, [...dates].sort(), 'events in date order');

    const key = (await L.call('POST', '/api/glance/keys', { name: 'Test phone' })).body.key;
    const g = await (await fetch(L.url + '/api/glance', { headers: { authorization: `Bearer ${key}` } })).json();
    assert.equal(g.asOf, today, 'the widget\'s day is the same today');
    const a = await (await fetch(L.url + '/api/glance/alerts', { headers: { authorization: `Bearer ${key}` } })).json();
    for (const x of a.ahead) assert.ok(x.at.slice(0, 10) >= today, `a notice is never set for a day already gone: ${x.at}`);

    // A budget month that starts on the 28th still contains today, on each of these days.
    assert.equal((await L.call('PUT', '/api/budget-month', { day: 28 })).status, 200);
    const m = (await L.call('GET', '/api/summary')).body;
    assert.ok(m.start <= today && today < m.end, `today ${today} is inside ${m.start} to ${m.end}`);

    assert.ok(!/TypeError|RangeError|Invalid time value|Invalid Date/.test(L.errors()), L.errors().slice(-600));
  });
}
