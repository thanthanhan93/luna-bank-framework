// Detached background `bank.mjs` child: the one spawn helper for sync, backlog sync and log-sweep --bg.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cfg } from './config.mjs';

const BANK_MJS = fileURLToPath(new URL('../bank.mjs', import.meta.url));

// One owner of the detached background `bank.mjs` child. Errors print `<label>: <message>` and never throw.
// wait: also sleep cfg('timeouts.bg_settle_ms') so a spawn error surfaces before the caller exits; omit on hot paths that return at once. spawnFn: test seam.
export async function spawnBankBg(args, { label, wait = false, spawnFn = spawn } = {}) {
  try {
    const c = spawnFn(process.execPath, [BANK_MJS, ...args], { detached: true, stdio: 'ignore', env: process.env });
    c.on('error', e => console.error(`${label}: ${e.message}`));
    c.unref();
  } catch (e) { console.error(`${label}: ${e.message}`); }
  if (wait) await new Promise(r => setTimeout(r, cfg('timeouts.bg_settle_ms')));
}
