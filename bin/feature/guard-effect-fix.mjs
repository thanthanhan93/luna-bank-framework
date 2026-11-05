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
    let child, timer, graceTimer, settled = false;
    let stdoutBuf = '';
    const finish = (status, stdout = '') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(graceTimer);
      if (child?.pid) activeGroups.delete(child.pid);
      done({ status, stdout });
    };
    try {
      child = spawn('/bin/sh', ['-c', command], { cwd, detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
      if (child.pid) activeGroups.add(child.pid);
    } catch { return finish('spawn'); }
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (stdoutBuf.length < 2000) stdoutBuf = (stdoutBuf + chunk).slice(0, 2000);
    });
    child.on('error', () => finish('spawn'));
    // A detached grandchild holding stdout must not cause perform to hang:
    // resolve on the direct child's exit plus a short grace (100ms) for stdout flush.
    child.on('exit', code => {
      const status = code === 0 ? 'ok' : `exit:${code}`;
      graceTimer = setTimeout(() => finish(status, stdoutBuf), 100);
    });
    child.on('close', code => {
      const status = code === 0 ? 'ok' : `exit:${code}`;
      finish(status, stdoutBuf);
    });
    timer = setTimeout(() => {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} }
      finish('timeout');
    }, timeoutMs);
  });
}

export default async function perform(fire, ctx = {}) {
  const command = fire?.command, paths = fire?.paths;
  if (typeof command !== 'string' || !command.trim()) return { result: 'failed', digest: '', detail: 'no-command' };
  const hasPaths = Array.isArray(paths) && paths.length > 0;
  const cwd = ctx.cwd || process.cwd();
  const before = hasPaths ? digestOf(paths, cwd) : '';
  const timeoutMs = typeof ctx.timeoutMs === 'number' && ctx.timeoutMs > 0 ? Math.min(fixTimeoutMs(), ctx.timeoutMs) : fixTimeoutMs();
  const { status, stdout } = await runCommand(command, cwd, timeoutMs);
  const after = hasPaths ? digestOf(paths, cwd) : '';
  if (status !== 'ok') return { result: 'failed', digest: after, detail: status };
  const trimmed = stdout.trim();
  const message = trimmed ? { message: trimmed } : {};
  if (!hasPaths) return { result: 'ran', digest: '', ...message };
  return { result: after === before ? 'unchanged' : 'changed', digest: after, ...message };
}
