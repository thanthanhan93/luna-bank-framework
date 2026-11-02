// Guard fix effect: runs a guard's fix command under a deadline and reports change by digest. Used by: bin/feature/guard-dispatch.mjs.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, isAbsolute, resolve } from 'node:path';

export const fixTimeoutMs = () => Number(process.env.BANK_GUARD_FIX_TIMEOUT_MS) || 3000;
const sha = s => createHash('sha256').update(s).digest('hex');

const activeGroups = new Set();

export function killActiveFixes() {
  for (const pid of activeGroups) {
    try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch {} }
  }
  activeGroups.clear();
}

function fingerprint(abs) {
  let st;
  try { st = lstatSync(abs); } catch { return 'missing'; }
  try {
    if (st.isFile()) return sha(readFileSync(abs));
    if (st.isDirectory()) return sha(readdirSync(abs).sort().map(n => `${n}\0${fingerprint(join(abs, n))}`).join('\n'));
  } catch { return 'unreadable'; }
  return 'other';
}

const digestOf = (paths, cwd) => sha(paths.map(p => { const abs = isAbsolute(p) ? p : resolve(cwd, p); return `${abs}\0${fingerprint(abs)}`; }).join('\n')).slice(0, 12);

function runCommand(command, cwd, timeoutMs) {
  return new Promise(done => {
    let child, timer, settled = false;
    const finish = v => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (child?.pid) activeGroups.delete(child.pid);
      done(v);
    };
    try {
      child = spawn('/bin/sh', ['-c', command], { cwd, detached: true, stdio: 'ignore' });
      if (child.pid) activeGroups.add(child.pid);
    } catch { return finish('spawn'); }
    child.on('error', () => finish('spawn'));
    child.on('close', code => finish(code === 0 ? 'ok' : `exit:${code}`));
    timer = setTimeout(() => {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} }
      finish('timeout');
    }, timeoutMs);
  });
}

export default async function perform(fire, ctx = {}) {
  const command = fire?.command, paths = fire?.paths;
  if (typeof command !== 'string' || !command.trim()) return { result: 'failed', digest: '', detail: 'no-command' };
  if (!Array.isArray(paths) || paths.length === 0) return { result: 'failed', digest: '', detail: 'no-paths' };
  const cwd = ctx.cwd || process.cwd();
  const before = digestOf(paths, cwd);
  const timeoutMs = typeof ctx.timeoutMs === 'number' && ctx.timeoutMs > 0 ? Math.min(fixTimeoutMs(), ctx.timeoutMs) : fixTimeoutMs();
  const outcome = await runCommand(command, cwd, timeoutMs);
  const after = digestOf(paths, cwd);
  if (outcome !== 'ok') return { result: 'failed', digest: after, detail: outcome };
  return { result: after === before ? 'unchanged' : 'changed', digest: after };
}
