// opencode TUI plugin: binds each session id to ORCA_TERMINAL_HANDLE before the first turn.
import { existsSync, mkdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const HANDLE_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const SID_RE = /^[A-Za-z0-9_.:-]{4,128}$/;
let seq = 0;

const bankRoot = () => {
  if (process.env.MEMORY_BANK) return process.env.MEMORY_BANK;
  try { return realpathSync(join(homedir(), '.config', 'luna-bank', 'bank')); } catch {}
  return join(homedir(), 'bank');
};

function writeSessionHandle(sid, handle) {
  const bankDir = bankRoot();
  if (!bankDir || !existsSync(bankDir)) return false;
  const cache = join(bankDir, '.cache');
  const ignore = join(cache, '.gitignore');
  const dir = join(cache, 'opencode-session-handles');
  const file = join(dir, `${sid}.json`);
  const tmpFile = `${file}.${process.pid}.${++seq}.tmp`;
  try {
    mkdirSync(dir, { recursive: true });
    if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
    writeFileSync(tmpFile, JSON.stringify({ sessionId: sid, handle, writtenAt: new Date().toISOString() }, null, 1) + '\n');
    renameSync(tmpFile, file);
    return true;
  } catch (e) {
    try { rmSync(tmpFile, { force: true }); } catch {}
    console.error('bank: session-handle:', e instanceof Error ? e.message : e);
    return false;
  }
}

function setup(ctx) {
  const handle = String(process.env.ORCA_TERMINAL_HANDLE || '').trim();
  if (!handle || !HANDLE_RE.test(handle) || typeof ctx?.data?.listen !== 'function') return () => {};
  const seen = new Set();
  let disposed = false;
  try {
    const unsub = ctx.data.listen(e => {
      if (disposed) return;
      try {
        const sid = e?.details?.data?.sessionID ?? e?.data?.sessionID;
        if (typeof sid !== 'string' || !SID_RE.test(sid) || seen.has(sid)) return;
        if (writeSessionHandle(sid, handle)) seen.add(sid);
      } catch (err) {
        console.error('bank: session-handle:', err instanceof Error ? err.message : err);
      }
    });
    return () => {
      disposed = true;
      try { if (typeof unsub === 'function') unsub(); } catch {}
    };
  } catch (e) {
    console.error('bank: session-handle:', e instanceof Error ? e.message : e);
    return () => {};
  }
}

export default { id: 'bank-session-handle', setup };
