// Guard dispatcher limits: continue bound per session, first-error marker, dispatch deadline, env overrides. Used by: bin/feature/guard-dispatch.mjs.
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const posInt = (name, dflt) => { const n = Number(process.env[name]); return Number.isInteger(n) && n > 0 ? n : dflt; };
export const MAX_CONTINUES = () => posInt('BANK_GUARD_MAX_CONTINUES', 3);
export const DISPATCH_TIMEOUT_MS = () => posInt('BANK_GUARD_DISPATCH_TIMEOUT_MS', 4000);

const safe = v => String(v ?? '').replace(/[^A-Za-z0-9_-]/g, '');
const counter = sid => { const s = safe(sid); return s ? join(tmpdir(), 'bank-guard-continue-' + s) : ''; };
const read = f => { try { const t = readFileSync(f, 'utf8').trim(); return /^\d+$/.test(t) ? Number(t) : 0; } catch { return 0; } };

// A write failure returns ok:false: no continue is the fail-safe, an unbounded loop is worse than a missed continue.
export function bumpContinue(sid, max = MAX_CONTINUES()) {
  const f = counter(sid); if (!f) return { ok: false, count: 0 };
  const count = read(f); if (count >= max) return { ok: false, count };
  try { writeFileSync(f, String(count + 1)); } catch { return { ok: false, count }; }
  return { ok: true, count: count + 1 };
}

export function resetContinues(sid) {
  const f = counter(sid); if (!f) return;
  try { rmSync(f, { force: true }); } catch {}
}

export function firstError(sid, guardId) {
  const s = safe(sid), g = safe(guardId); if (!s || !g) return false;
  try { writeFileSync(join(tmpdir(), `bank-guard-error-${s}-${g}`), '', { flag: 'wx' }); return true; } catch { return false; }
}

export async function withDeadline(promise, ms) {
  let t; const late = new Promise(ok => { t = setTimeout(ok, ms, { timedOut: true }); });
  try { return await Promise.race([Promise.resolve(promise).then(value => ({ timedOut: false, value })), late]); } finally { clearTimeout(t); }
}
