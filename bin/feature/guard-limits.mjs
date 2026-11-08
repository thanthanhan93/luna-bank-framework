// Guard dispatcher limits: first-error marker, dispatch deadline, env overrides. Used by: bin/feature/guard-dispatch.mjs.
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cfg } from '../infra/config.mjs';

export const DISPATCH_TIMEOUT_MS = () => cfg('timeouts.guard_dispatch_ms');

const safe = v => String(v ?? '').replace(/[^A-Za-z0-9_-]/g, '');

export function firstError(sid, guardId) {
  const s = safe(sid), g = safe(guardId); if (!s || !g) return false;
  try { writeFileSync(join(tmpdir(), `bank-guard-error-${s}-${g}`), '', { flag: 'wx' }); return true; } catch { return false; }
}

export async function withDeadline(promise, ms) {
  let t; const late = new Promise(ok => { t = setTimeout(ok, ms, { timedOut: true }); });
  try { return await Promise.race([Promise.resolve(promise).then(value => ({ timedOut: false, value })), late]); } finally { clearTimeout(t); }
}
