// Guard dispatcher limits: first-error marker, dispatch deadline, env overrides. Used by: bin/feature/guard-dispatch.mjs.
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const posInt = (name, dflt) => { const n = Number(process.env[name]); return Number.isInteger(n) && n > 0 ? n : dflt; };
export const DISPATCH_TIMEOUT_MS = () => posInt('BANK_GUARD_DISPATCH_TIMEOUT_MS', 4000);

const safe = v => String(v ?? '').replace(/[^A-Za-z0-9_-]/g, '');

export function firstError(sid, guardId) {
  const s = safe(sid), g = safe(guardId); if (!s || !g) return false;
  try { writeFileSync(join(tmpdir(), `bank-guard-error-${s}-${g}`), '', { flag: 'wx' }); return true; } catch { return false; }
}

export async function withDeadline(promise, ms) {
  let t; const late = new Promise(ok => { t = setTimeout(ok, ms, { timedOut: true }); });
  try { return await Promise.race([Promise.resolve(promise).then(value => ({ timedOut: false, value })), late]); } finally { clearTimeout(t); }
}
