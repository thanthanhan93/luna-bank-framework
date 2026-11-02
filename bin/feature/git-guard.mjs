// Git guard run as a PreToolUse hook. Used by: bin/bank.mjs `git-guard` (hooks/hooks.json).
import { execFileSync } from 'node:child_process';
import { envMs } from '../infra/env.mjs';
import { project, gitMs } from '../infra/git.mjs';
import { say } from '../infra/hook.mjs';
import { claimedBy } from '../entity/backlog.mjs';

// `git` plus any global options before the verb (-C <path>, -c <k=v>, --git-dir=..., --no-pager, -p, ...), then the verb.
const ARG = String.raw`(?:"[^"]*"|'[^']*'|\S+)`;
const GIT = String.raw`\bgit(?:\s+(?:-[Cc]\s+${ARG}|--(?:git-dir|work-tree|namespace|config-env)(?:=\S+|\s+${ARG})|--?[A-Za-z][\w-]*(?:=\S+)?))*\s+`;
const verb = v => new RegExp(GIT + v);

function gitGuard(input) {
  let h; try { h = JSON.parse(input); } catch { return; }
  if (!h || h.tool_name !== 'Bash' || !h.tool_input?.command) return;
  const cmd = String(h.tool_input.command);
  if (!verb('(?:push|checkout|switch|commit|worktree)\\b').test(cmd)) return;
  const cwd = h.cwd || process.cwd();
  const run = (bin, args, timeout = gitMs()) => {
    try { return execFileSync(bin, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout }).trim(); }
    catch { return null; }
  };
  const deny = reason => process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason }
  }));
  const m = cmd.match(verb('(checkout|switch)\\b'));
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
  if (verb('push\\b').test(cmd)) {
    const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
    if (branch && !['main', 'master', 'HEAD'].includes(branch)) {
      const state = run('gh', ['pr', 'view', branch, '--json', 'state', '-q', '.state'], envMs('BANK_GH_TIMEOUT_MS', 5000));
      if (state === 'MERGED') {
        return deny(`git-guard: PR for ${branch} is merged; branch a new one from updated main (git fetch && git worktree add .worktrees/<new> -b <new> origin/main).`);
      }
    }
  }
  // Reminder (not a deny): worktree branch with no open backlog item claiming it (claim file owner = branch, item still open).
  const wm = cmd.match(verb('worktree\\s+add\\b'));
  if (wm) {
    const rest = cmd.slice(wm.index + wm[0].length);
    const sep = rest.search(/[;&\n\r|]/);
    const args = (sep >= 0 ? rest.slice(0, sep) : rest).trim().split(/\s+/).filter(Boolean).map(a => a.replace(/^["']|["']$/g, ''));
    const bi = args.findIndex(a => /^-[bB]$/.test(a));
    const wtBranch = bi >= 0 ? args[bi + 1] : '';
    if (wtBranch) {
      const proj = project(cwd);
      if (proj) {
        const claimed = !!claimedBy(proj, wtBranch);
        if (!claimed) say('PreToolUse', `bank: worktree ${wtBranch} has no claimed backlog item. If it serves one, run "node bin/bank.mjs backlog claim <id>" from inside it; if it is a new topic whose Intent can state a checkable finish line, run "node bin/bank.mjs backlog add <fix|feat|discuss|spec|chore> \"<title>\" --intent \"<finish line>\"" first.`);
      }
    }
  }
}

export { gitGuard };
