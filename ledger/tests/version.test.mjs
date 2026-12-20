// A copy run from source, without the version the images and apps hand it, reads its version from package.json:
// so that file always carries the release the Home Assistant app is at, and a price service or the error log is
// never told an older one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The Home Assistant app's file is addon/config.yaml here, and config.yaml beside package.json in the published repository.
const read = (...names) => {
  for (const p of names) { const u = new URL(`../${p}`, import.meta.url); if (fs.existsSync(u)) return fs.readFileSync(u, 'utf8'); }
  throw new Error(`none of ${names.join(', ')}`);
};

test('package.json and package-lock.json carry the release addon/config.yaml is at', () => {
  const release = read('addon/config.yaml', 'config.yaml').match(/^version:\s*"?([\d.]+)"?/m)?.[1];
  assert.ok(release, 'addon/config.yaml names a version');
  assert.equal(JSON.parse(read('package.json')).version, release);
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, release);
  assert.equal(lock.packages[''].version, release);
});
