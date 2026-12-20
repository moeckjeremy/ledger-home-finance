// Starts a throwaway Ledger with the sample household for a test, on a free port, in a temporary folder that is
// removed afterward. Never touches a real Ledger. Used by every *.test.mjs here (`npm test`).
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const freePort = () => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

// `opts.dir` starts again on a folder a stopped Ledger left (stop({ keep: true })), to test what start-up does.
// `opts.cwd` runs other code (an older Ledger unpacked from git, or the phone pack), and `opts.node`/`opts.args` another
// engine (the phone's Node 18 with --jitless), as tests/twins.test.mjs does.
export async function startLedger(env = {}, opts = {}) {
  const dir = opts.dir || mkdtempSync(path.join(tmpdir(), 'ledger-test-'));
  const port = await freePort();
  const child = spawn(opts.node || process.execPath, [...(opts.args || []), 'server/index.js'], {
    cwd: opts.cwd || root,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', LEDGER_DATA_DIR: dir, ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', LEDGER_TEST: '1', ...env },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let errors = '';
  child.stderr.on('data', (d) => { errors += d; });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(`${url}/api/auth/status`, { headers: env.LEDGER_LOCAL_SECRET ? { 'x-ledger-local': env.LEDGER_LOCAL_SECRET } : {} }); if (r.ok) break; } catch { /* not up yet */ }
    if (child.exitCode != null) throw new Error(`Ledger exited while starting: ${errors.slice(-800)}`);
    await new Promise((r) => setTimeout(r, 250));
  }
  const call = async (method, p, body) => {
    const headers = body ? { 'content-type': 'application/json' } : {};
    if (env.LEDGER_LOCAL_SECRET) headers['x-ledger-local'] = env.LEDGER_LOCAL_SECRET;   // a Ledger kept inside the apps
    const r = await fetch(url + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, body: json, text };
  };
  const stop = async ({ keep = false } = {}) => {
    child.kill('SIGTERM');
    await new Promise((r) => { if (child.exitCode != null) r(); else child.once('exit', r); setTimeout(r, 4000); });
    if (!keep) rmSync(dir, { recursive: true, force: true });
  };
  return { url, dir, call, stop, errors: () => errors, pid: child.pid };
}

// Every route the server's files declare (`app.get('/api/…', …)` and the like), read from the source, so a test that
// walks them all also walks a route added tomorrow. join.js is the separate request service and is left out unless
// asked for. A path's `:name` parts become 1, which is enough to reach the route's door.
export function serverRoutes({ files = null } = {}) {
  const dir = path.join(root, 'server');
  const out = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.js') && (files ? files.includes(f) : f !== 'join.js'))) {
    const src = readFileSync(path.join(dir, f), 'utf8');
    for (const m of src.matchAll(/app\.(get|post|put|patch|delete)\(\s*['"`](\/[^'"`]*)['"`]/g)) {
      out.push({ method: m[1].toUpperCase(), path: m[2], url: m[2].replace(/:[A-Za-z_]+\??/g, '1'), file: f });
    }
  }
  return out;
}
