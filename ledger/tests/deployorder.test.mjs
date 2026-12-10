// deploy.sh works out which household copies to restart, in order, from the folders it finds on the NAS. Once the
// family copies and the request service were closed (2026-12-08) only "trial" was left, and the last search in that
// line found nothing: under `set -euo pipefail` that ended the deploy without a word, after the owner's copy but
// before the trial copy, the deploy record and the demo (2026-12-09). This runs that exact line, as the script does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const script = readFileSync(new URL('../scripts/deploy.sh', import.meta.url), 'utf8');
const line = script.split('\n').find((l) => l.startsWith('order=$('));
const order = (found) => execFileSync('bash', ['-c', `set -euo pipefail\n${line}\necho "[$order]"`], { encoding: 'utf8', env: { ...process.env, found } }).trim();

test('the household order survives a NAS with only the trial copy, none, or all of them', () => {
  assert.ok(line, 'the order line is in deploy.sh');
  assert.equal(order('trial'), '[trial]');
  assert.equal(order(''), '[]');
  assert.equal(order('h1\nh3\njoin\ntrial\nzz'), '[trial\nh3\nh1\nzz\njoin]');
});
