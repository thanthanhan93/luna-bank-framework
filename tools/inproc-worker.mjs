import { workerData } from 'node:worker_threads';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
const { script, args, cwd, input, port, flag } = workerData;
let out = '', err = '', done = false;
const finish = status => {
  if (done) return; done = true;
  port.postMessage({ status, stdout: out, stderr: err });
  Atomics.store(flag, 0, 1); Atomics.notify(flag, 0);
};
const cap = which => (c, enc, cb) => { (which === 'o' ? (s => out += s) : (s => err += s))(typeof c === 'string' ? c : Buffer.from(c).toString()); if (typeof enc === 'function') enc(); else cb?.(); return true; };
process.stdout.write = cap('o'); process.stderr.write = cap('e');
let cur = cwd; // process.chdir is unsupported in a worker: keep the directory here; path.resolve and process.cwd() follow it, fs calls with a relative path do not
process.cwd = () => cur;
process.chdir = d => { const n = path.resolve(cur, String(d)); if (!fs.statSync(n).isDirectory()) throw Object.assign(new Error(`ENOTDIR: not a directory, chdir '${n}'`), { code: 'ENOTDIR' }); cur = n; };
const readFileSync = fs.readFileSync;
fs.readFileSync = (p, ...r) => p === 0 ? input : readFileSync(p, ...r);
os.homedir = () => process.env.HOME;
syncBuiltinESMExports();
process.exit = /** @type {typeof process.exit} */ (code => { finish(code ?? 0); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); });
process.argv = [process.argv[0], script, ...args];
try { await import(script); finish(0); } catch (e) { err += (e?.stack || String(e)) + '\n'; finish(1); }
