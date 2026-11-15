// Guard dispatcher limits: once-per-session notice markers, dispatch deadline, env overrides. Used by: bin/feature/guard-dispatch.mjs.
import { writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cfg } from '../infra/config.mjs';

export const DISPATCH_TIMEOUT_MS = () => cfg('timeouts.guard_dispatch_ms');

const safe = v => String(v ?? '').replace(/[^A-Za-z0-9_-]/g, '');

// Once-per-session notice markers in the OS temp dir: `unclaimed` asks, `claim` marks after the reply is delivered, so a reply never sent keeps its notice.
const marker = (sid, key) => { const s = safe(sid), k = safe(key); return s && k ? join(tmpdir(), `bank-guard-error-${s}-${k}`) : ''; };
export const unclaimed = (sid, key) => { const m = marker(sid, key); return !!m && !existsSync(m); };
export function claim(sid, key) { const m = marker(sid, key); if (m) try { writeFileSync(m, '', { flag: 'wx' }); } catch {} }

export async function withDeadline(promise, ms) {
  let t; const late = new Promise(ok => { t = setTimeout(ok, ms, { timedOut: true }); });
  try { return await Promise.race([Promise.resolve(promise).then(value => ({ timedOut: false, value })), late]); } finally { clearTimeout(t); }
}
