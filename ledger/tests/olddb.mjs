// A database made by an older Ledger: the real code of that version from git, run once on a throwaway folder.
// Nothing here touches a real Ledger. Used by tests/upgrade.test.mjs and tests/bringin.test.mjs.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The oldest public version a household could still be on (0.2.0, the first under Apache 2.0) and the last one before
// the strengthening work (0.2.8).
export const OLD = { '0.2.0': '4ffcaf7', '0.2.8': 'e28883c' };

export async function oldDatabase(commit) {
  const code = mkdtempSync(path.join(tmpdir(), 'ledger-old-'));
  const data = path.join(code, 'data');
  execFileSync('sh', ['-c', `git -C "${root}" archive ${commit} server package.json | tar -x -C "${code}"`]);
  symlinkSync(path.join(root, 'node_modules'), path.join(code, 'node_modules'));
  mkdirSync(data); mkdirSync(path.join(code, 'dist'));
  writeFileSync(path.join(code, 'dist', 'index.html'), '<!doctype html><title>old</title>');
  const port = 46000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['server/index.js'], { cwd: code, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', LEDGER_DATA_DIR: data, NODE_ENV: 'production', ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', LEDGER_TEST: '1' }, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 80 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${port}/api/summary`)).ok; } catch { /* not yet */ } if (!up) await new Promise((r) => setTimeout(r, 250)); }
  child.kill('SIGTERM'); await new Promise((r) => { child.once('exit', r); setTimeout(r, 4000); });
  return { code, data, up };
}
