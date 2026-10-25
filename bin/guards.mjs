import { rmSync, existsSync, writeFileSync, openSync, fstatSync, readSync, closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
const CTX_WARN = 150000, CTX_TAIL = 1 << 20;
// Warn at CTX_WARN tokens; on Stop, only warn inside /goal loop.
function contextGuard(input) {
  let h; try { h = JSON.parse(input); } catch { return; }
  const stop = h.hook_event_name === 'Stop', mark = join(tmpdir(), `bank-ctx-guard-${String(h.session_id || '').replace(/\W/g, '')}`);
  if (h.hook_event_name === 'PreCompact') { if (h.session_id) rmSync(mark, { force: true }); return; }
  const hasTok = typeof h.tokens === 'number';
  if ((!hasTok && (!h.transcript_path || !h.session_id)) || (stop && (!h.stop_hook_active || !h.session_id || existsSync(mark)))) return;
  const warn = t => {
    if (t < CTX_WARN) return;
    if (stop) writeFileSync(mark, '');
    const k = Math.round(t / 1000);
    const msg = (h.hook_event_name === 'opencode' ? 'context-guard: ' : '') + `Context ${k}k tokens. Write bank log, then ask user to run /handoff and /clear.`;
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: h.hook_event_name, additionalContext: msg } }));
  };
  if (hasTok) return warn(h.tokens);
  const fd = openSync(h.transcript_path, 'r'), size = fstatSync(fd).size, n = Math.min(size, CTX_TAIL), buf = Buffer.alloc(n);
  try { readSync(fd, buf, 0, n, size - n); } finally { closeSync(fd); }
  for (const l of buf.toString('utf8').split('\n').reverse()) {
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (o?.subtype === 'compact_boundary') return warn(o.compactMetadata?.postTokens || 0);
    const u = o.type === 'assistant' && !o.isSidechain && o.message?.usage;
    const t = u ? (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) : 0;
    if (!t) continue; // zero usage: synthetic message (interrupt, error), not a real request
    return warn(t);
  }
}

function gitGuard(input) {
  let h; try { h = JSON.parse(input); } catch { return; }
  if (!h || h.tool_name !== 'Bash' || !h.tool_input?.command) return;
  const cmd = String(h.tool_input.command);
  if (!/\bgit\s+(push|checkout|switch|commit)\b/.test(cmd)) return;
  const cwd = h.cwd || process.cwd();
  const run = (bin, args, timeout = 2000) => {
    try { return execFileSync(bin, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout }).trim(); }
    catch { return null; }
  };
  const deny = reason => process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason }
  }));
  const m = cmd.match(/\bgit\s+(checkout|switch)\b/);
  if (m) {
    // ponytail: checks hook cwd, ignores preceding cd; upgrade if needed.
    const dirs = run('git', ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir']);
    const ls = (dirs || '').split(/\r?\n/).filter(Boolean);
    if (ls.length === 2 && ls[0] === ls[1]) {
      const rest = cmd.slice(m.index + m[0].length);
      const sep = rest.search(/[;&\n\r|]/);
      const args = (sep >= 0 ? rest.slice(0, sep) : rest).trim().split(/\s+/).filter(Boolean).map(a => a.replace(/^["']|["']$/g, ''));
      if (!args.includes('--')) {
        const cur = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
        if (!cur) return;
        const hasCreate = args.some(a => /^-[bBcC]/.test(a));
        const nonFlag = args.find(a => a !== '-' && !a.startsWith('-'));
        if (!(!hasCreate && nonFlag === cur) && !(m[1] === 'checkout' && !nonFlag && !hasCreate)) {
          return deny(`git-guard: main checkout stays on ${cur} (parallel sessions share it). Use a worktree: git worktree add .worktrees/<b> -b <b>; restore files with git restore or checkout -- <file>.`);
        }
      }
    }
  }
  if (/\bgit\s+push\b/.test(cmd)) {
    const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
    if (branch && !['main', 'master', 'HEAD'].includes(branch)) {
      const state = run('gh', ['pr', 'view', branch, '--json', 'state', '-q', '.state'], 5000);
      if (state === 'MERGED') {
        return deny(`git-guard: PR for ${branch} is merged; branch a new one from updated main (git fetch && git worktree add .worktrees/<new> -b <new> origin/main).`);
      }
    }
  }
}

export { contextGuard, gitGuard };
