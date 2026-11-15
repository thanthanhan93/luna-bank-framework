import { workerData } from 'node:worker_threads';
const { script, args, cwd, port, flag } = workerData;
let out = '', err = '', done = false;
const finish = status => {
  if (done) return; done = true;
  port.postMessage({ status, stdout: out, stderr: err });
  Atomics.store(flag, 0, 1); Atomics.notify(flag, 0);
};
const cap = which => (c, enc, cb) => { (which === 'o' ? (s => out += s) : (s => err += s))(typeof c === 'string' ? c : Buffer.from(c).toString()); if (typeof enc === 'function') enc(); else cb?.(); return true; };
process.stdout.write = cap('o'); process.stderr.write = cap('e');
process.cwd = () => cwd;
process.exit = code => { finish(code ?? 0); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); };
process.argv = [process.argv[0], script, ...args];
try { await import(script); finish(0); } catch (e) { err += (e?.stack || String(e)) + '\n'; finish(1); }
