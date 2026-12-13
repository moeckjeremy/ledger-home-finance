// Loaded into a test's Ledger with `node --import ./tests/no-internet.mjs` (startLedger's opts.args): every connection
// that would leave this computer is refused before it starts, and noted on stderr as "no-internet: <host>", so a
// test that walks every route can never reach a real site (CLAUDE.md: the kept tests never use the internet) and
// can say what tried to. fetch, http, https and tls all open their connections through net.Socket#connect.
import net from 'node:net';

const LOCAL = /^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+|localhost)$/i;
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  // connect(options), connect([options, …]) inside node, or connect(port, host); a path is a local socket.
  const o = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = o && typeof o === 'object' ? (o.path ? 'localhost' : o.host || 'localhost') : typeof args[1] === 'string' ? args[1] : 'localhost';
  if (!LOCAL.test(String(host))) {
    process.stderr.write(`no-internet: ${host}\n`);
    const err = Object.assign(new Error(`no-internet: ${host} refused in a test`), { code: 'ECONNREFUSED' });
    process.nextTick(() => this.destroy(err));
    return this;
  }
  return connect.apply(this, args);
};
