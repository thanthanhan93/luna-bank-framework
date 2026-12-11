// Starts `bank ui` on a free port for dashboard-recompute and reads its JSON endpoints; the server is stopped by its own PID.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { cfg } from '../../bin/infra/config.mjs';

/** @returns {Promise<number>} */
const freePort = () => new Promise((resolve, reject) => {
  const s = createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => {
    const { port } = /** @type {import('node:net').AddressInfo} */ (s.address());
    s.close(() => resolve(port));
  });
});

/** @param {{ root: string, bank: string }} ctx @returns {Promise<{ get: (path: string) => Promise<any>, stop: () => void }>} */
export async function startUi({ root, bank }) {
  const port = await freePort();
  const child = spawn(process.execPath, [join(root, 'bin', 'bank.mjs'), 'ui', String(port), '--no-open'], { env: { ...process.env, MEMORY_BANK: bank }, stdio: ['ignore', 'pipe', 'ignore'] });
  const listening = new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', chunk => {
      out += chunk;
      if (/bank ui: http:\/\/127\.0\.0\.1:\d+/.test(out)) resolve(undefined);
    });
    child.once('exit', code => reject(new Error(`bank ui exited ${code}`)));
  });
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('bank ui did not start')), Number(cfg('timeouts.git_long_ms'))));
  try {
    await Promise.race([listening, timeout]);
  } catch (e) {
    child.kill();
    throw e;
  }
  const base = `http://127.0.0.1:${port}`;
  return {
    get: async path => (await fetch(`${base}${path}`)).json(),
    stop: () => { child.kill(); },
  };
}
