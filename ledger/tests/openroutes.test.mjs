// The routes open without a sign-in, and the Home Assistant app's one door into Home Assistant. Each test fails if
// what they hand out, or what they can reach, quietly grows: glance() and /api/glance/alerts are
// never widened, a Supervisor call never added and SENSOR_PATH never widened, without a deliberate decision.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLedger } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// An amount in any form a sentence could carry it: $12, 12.34, 1,234, or the word for a currency figure.
const AMOUNT = /[$€£¥]|\b\d{1,3}(,\d{3})+\b|\b\d+\.\d{2}\b/;

test('the widget\'s key opens three figures and their day, and nothing more; the alerts carry names and dates, never amounts', async () => {
  const ledger = await startLedger();
  try {
    const made = await ledger.call('POST', '/api/glance/keys', { name: 'Test phone' });
    assert.equal(made.status, 200);
    const key = made.body.key;
    const get = (p, k = key) => fetch(ledger.url + p, { headers: k ? { authorization: `Bearer ${k}` } : {} });

    for (const p of ['/api/glance', '/api/glance/alerts']) {
      assert.equal((await get(p, null)).status, 401, `${p} without a key`);
      assert.equal((await get(p, 'x'.repeat(43))).status, 401, `${p} with a made-up key`);
    }

    const g = await (await get('/api/glance')).json();
    assert.deepEqual(Object.keys(g).sort(), ['amount', 'asOf', 'at', 'bills', 'checking', 'currency', 'note', 'title'].sort(), 'the widget\'s answer is exactly these');
    for (const k of ['title', 'note']) assert.ok(!AMOUNT.test(g[k]), `glance ${k} carries no amount: ${g[k]}`);

    const a = await (await get('/api/glance/alerts')).json();
    assert.deepEqual(Object.keys(a).sort(), ['ahead', 'at', 'now']);
    const items = [...a.now, ...a.ahead];
    assert.ok(items.length > 0, 'the sample household has bills ahead, so the check below reads real alerts');
    for (const x of items) {
      for (const k of Object.keys(x)) assert.ok(['key', 'at', 'title', 'go', 'body'].includes(k), `alert field ${k}`);
      for (const k of ['title', 'body']) assert.ok(!AMOUNT.test(x[k]), `an alert's ${k} carries no amount: ${x[k]}`);
    }

    // The key opens only those two: everything else still needs a sign-in once a password is set.
    assert.equal((await ledger.call('POST', '/api/auth/setup', { password: 'a test password 1' })).status, 200);
    for (const p of ['/api/accounts', '/api/transactions', '/api/glance/keys', '/api/errors']) assert.equal((await get(p)).status, 401, `${p} is not opened by the widget's key`);
    assert.equal((await get('/api/glance')).status, 200, 'the key still opens the widget\'s figures after a password is set');
  } finally { await ledger.stop(); }
});

test('the Home Assistant app makes only its listed calls, and only server/haai.js holds the Supervisor\'s token', () => {
  const src = readFileSync(path.join(root, 'server', 'haai.js'), 'utf8');
  const paths = src.match(/const PATHS = new Set\(\[([^\]]*)\]\)/);
  assert.ok(paths, 'PATHS is where it was');
  assert.deepEqual(paths[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean).sort(),
    ['GET /states', 'POST /services/ai_task/generate_data?return_response'], 'no new plain call to Home Assistant');

  const sensor = src.match(/const SENSOR_PATH = (\/.*\/);/);
  assert.ok(sensor, 'SENSOR_PATH is where it was');
  const SENSOR = eval(sensor[1]);     // eslint-disable-line no-eval -- a regular expression literal read from our own file
  const six = ['binary_sensor.ledger_bill_due_tomorrow', 'binary_sensor.ledger_checking_low', 'binary_sensor.ledger_budget_over',
    'sensor.ledger_days_to_payday', 'sensor.ledger_left_before_payday', 'sensor.ledger_budget_used'];
  for (const s of six) assert.ok(SENSOR.test(`POST /states/${s}`), `Ledger's own sensor ${s}`);
  for (const s of ['lock.front_door', 'alarm_control_panel.home', 'sensor.ledger_anything_else', 'binary_sensor.ledger_bill_due_tomorrow_x', 'person.someone'])
    assert.ok(!SENSOR.test(`POST /states/${s}`), `nothing else is written: ${s}`);
  assert.ok(!SENSOR.test('GET /states/sensor.ledger_budget_used'), 'the sensor path only writes');

  const calendar = src.match(/const CALENDAR_PATH = (\/.*\/);/);
  assert.ok(calendar, 'CALENDAR_PATH is where it was');
  const CAL = eval(calendar[1]);      // eslint-disable-line no-eval
  assert.ok(CAL.test('GET /calendars/calendar.family?start=2026-12-01T06%3A00%3A00.000Z&end=2026-12-31T06%3A00%3A00.000Z'));
  assert.ok(!CAL.test('GET /calendars/calendar.family?start=2026-12-01T06%3A00%3A00.000Z&end=2026-12-31T06%3A00%3A00.000Z&x=1'), 'nothing tacked on');
  assert.ok(!CAL.test('POST /calendars/calendar.family?start=2026-12-01T06%3A00%3A00.000Z&end=2026-12-31T06%3A00%3A00.000Z'), 'calendars are only read');

  for (const f of readdirSync(path.join(root, 'server')).filter((f) => f.endsWith('.js') && f !== 'haai.js')) {
    const s = readFileSync(path.join(root, 'server', f), 'utf8');
    assert.ok(!/SUPERVISOR_TOKEN/.test(s), `${f} does not read the Supervisor's token`);
    assert.ok(!/https?:\/\/supervisor\/(core|api|addons|host|network|os)/.test(s), `${f} makes no call to the Supervisor`);
  }
});
